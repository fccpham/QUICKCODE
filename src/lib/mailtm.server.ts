import { fetch as undiciFetch, type Response as UndiciResponse } from "undici";
import { extractOtpFromEmail } from "@/lib/otp";
import { getProxyAgent, parseProxyList } from "@/lib/proxy.server";
import type { MailtmLineInput } from "@/lib/token-lines";

export type MailRow = {
  code: string | null;
  error: string | null;
};

type MailtmAddress = {
  name?: string;
  address?: string;
};

type MailtmListItem = {
  id: string;
  from?: MailtmAddress;
  subject?: string;
  intro?: string;
  createdAt?: string;
};

type MailtmListResponse = {
  "hydra:member"?: MailtmListItem[];
  member?: MailtmListItem[];
  "hydra:totalItems"?: number;
  totalItems?: number;
  "hydra:description"?: string;
  message?: string;
  detail?: string;
};

type MailtmMessageDetail = {
  id: string;
  from?: MailtmAddress;
  subject?: string;
  text?: string;
  html?: string[] | string;
  verifications?: string[];
  createdAt?: string;
};

const MAILTM_API_BASE = (
  process.env.MAILTM_API_BASE || "https://api.mail.tm"
).replace(/\/+$/, "");

const REQUEST_TIMEOUT_MS = 20_000;
// Mail.tm enforces 8 QPS per IP (https://docs.mail.tm/getting-started/error-handling)
const MIN_REQUEST_INTERVAL_MS = 150;
const CONCURRENCY_LIMIT = 4;
const MAX_RETRIES_ON_429 = 4;

const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

let nextAllowedSlot = 0;
let proxyRoundRobin = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function acquireRateLimitSlot(proxyCount: number): Promise<void> {
  const effectiveInterval =
    proxyCount > 1
      ? Math.max(40, Math.floor(MIN_REQUEST_INTERVAL_MS / proxyCount))
      : MIN_REQUEST_INTERVAL_MS;
  const now = Date.now();
  const scheduled = Math.max(now, nextAllowedSlot);
  nextAllowedSlot = scheduled + effectiveInterval;
  const waitMs = scheduled - now;
  if (waitMs > 0) {
    await sleep(waitMs);
  }
}

async function mailtmRequest(
  path: string,
  options: {
    method?: "GET" | "POST";
    token?: string;
    body?: Record<string, unknown>;
    proxies?: string[];
  } = {}
): Promise<UndiciResponse> {
  const { method = "GET", token, body, proxies = [] } = options;
  let attempt = 0;

  while (true) {
    await acquireRateLimitSlot(proxies.length);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const headers: Record<string, string> = {
        Accept: "application/ld+json, application/json",
        "Accept-Language": "en-US,en;q=0.9",
        "User-Agent": BROWSER_USER_AGENT,
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      if (body) {
        headers["Content-Type"] = "application/json";
      }

      const proxyUrl =
        proxies.length > 0
          ? proxies[proxyRoundRobin++ % proxies.length]
          : undefined;
      const dispatcher = proxyUrl ? getProxyAgent(proxyUrl) : undefined;

      const res = await undiciFetch(`${MAILTM_API_BASE}${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
        dispatcher,
      });

      if (res.status === 429 && attempt < MAX_RETRIES_ON_429) {
        attempt++;
        const retryAfterHeader = res.headers.get("retry-after");
        const retryAfterSec = retryAfterHeader ? Number(retryAfterHeader) : NaN;
        const backoffMs =
          Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? retryAfterSec * 1000
            : 1000 * Math.pow(1.6, attempt - 1) + Math.random() * 250;
        await sleep(backoffMs);
        continue;
      }

      if (res.status >= 500 && attempt < 2) {
        attempt++;
        await sleep(500 * attempt);
        continue;
      }

      return res;
    } catch (err) {
      if (attempt < 2) {
        attempt++;
        await sleep(400 * attempt);
        continue;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
}

async function obtainMailtmToken(
  address: string,
  password: string,
  proxies: string[]
): Promise<{ token: string | null; error: string | null }> {
  const res = await mailtmRequest("/token", {
    method: "POST",
    body: { address, password },
    proxies,
  });

  if (!res.ok) {
    return { token: null, error: await parseMailtmError(res, proxies.length > 0) };
  }

  const data = (await res.json()) as { token?: string };
  if (!data?.token) {
    return { token: null, error: "Không nhận được token từ Mail.tm (/token)" };
  }

  return { token: data.token, error: null };
}

async function parseMailtmError(
  res: UndiciResponse,
  usedProxy: boolean
): Promise<string> {
  let raw = "";
  try {
    raw = await res.text();
  } catch {
    /* ignore */
  }

  let apiMsg = "";
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as {
        message?: string;
        detail?: string;
        "hydra:description"?: string;
      };
      apiMsg =
        parsed["hydra:description"] || parsed.detail || parsed.message || "";
    } catch {
      /* non-JSON body */
    }
  }

  if (res.status === 401) {
    return "Token không hợp lệ hoặc đã hết hạn (401)";
  }

  if (res.status === 403) {
    if (apiMsg) {
      return `Mail.tm từ chối quyền truy cập (403: ${apiMsg})`;
    }
    return usedProxy
      ? "IP Proxy hiện tại bị Mail.tm chặn (HTTP 403) — hãy đổi Proxy IP sạch khác"
      : "IP máy chủ Vercel bị Mail.tm chặn (HTTP 403) — hãy cấu hình Proxy riêng (MAILTM_PROXY_URL hoặc ô Proxy)";
  }

  if (res.status === 404) {
    return "Tài khoản hoặc thư Mail.tm không tồn tại (404)";
  }

  if (res.status === 407) {
    return "Proxy yêu cầu xác thực hoặc sai user:pass Proxy (HTTP 407)";
  }

  if (res.status === 422) {
    return apiMsg
      ? `Dữ liệu Mail.tm không hợp lệ (422: ${apiMsg})`
      : "Dữ liệu Mail.tm không hợp lệ (422)";
  }

  if (res.status === 429) {
    return "Quá giới hạn tốc độ 8 req/s của Mail.tm (429), vui lòng thử lại";
  }

  return apiMsg
    ? `Lỗi API Mail.tm (${res.status}: ${apiMsg})`
    : `Lỗi API Mail.tm (HTTP ${res.status})`;
}

function matchesFilter(msg: MailtmListItem, filter: string): boolean {
  const q = filter.trim().toLowerCase();
  if (!q) return true;
  const hay = [
    msg.subject ?? "",
    msg.intro ?? "",
    msg.from?.name ?? "",
    msg.from?.address ?? "",
  ]
    .join(" ")
    .toLowerCase();
  return hay.includes(q);
}

async function getCodeForSingleItem(
  item: MailtmLineInput,
  filter: string,
  proxies: string[]
): Promise<MailRow> {
  let token = (item.token ?? "").trim().replace(/^Bearer\s+/i, "").trim();

  try {
    if (!token && item.address && item.password) {
      const auth = await obtainMailtmToken(item.address, item.password, proxies);
      if (!auth.token) {
        return { code: null, error: auth.error || "Đăng nhập Mail.tm thất bại" };
      }
      token = auth.token;
    }

    if (!token) {
      return {
        code: null,
        error: "Token trống hoặc sai định dạng dòng",
      };
    }

    // 1. GET /messages (https://docs.mail.tm/api/messages#get-messages)
    let listRes = await mailtmRequest("/messages?page=1", { token, proxies });

    if (listRes.status === 401 && item.address && item.password) {
      const refreshed = await obtainMailtmToken(
        item.address,
        item.password,
        proxies
      );
      if (refreshed.token) {
        token = refreshed.token;
        listRes = await mailtmRequest("/messages?page=1", { token, proxies });
      }
    }

    if (!listRes.ok) {
      return {
        code: null,
        error: await parseMailtmError(listRes, proxies.length > 0),
      };
    }

    const listData = (await listRes.json()) as
      | MailtmListResponse
      | MailtmListItem[];
    const rawItems: MailtmListItem[] = Array.isArray(listData)
      ? listData
      : listData["hydra:member"] ?? listData.member ?? [];

    if (rawItems.length === 0) {
      return {
        code: null,
        error: "Chưa có thư nào trong hộp thư",
      };
    }

    const sorted = [...rawItems].sort((a, b) => {
      const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
      const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
      return tb - ta;
    });

    const candidates = filter
      ? sorted.filter((m) => matchesFilter(m, filter))
      : sorted;

    if (candidates.length === 0) {
      return {
        code: null,
        error: "Không có thư phù hợp bộ lọc",
      };
    }

    // 2. GET /messages/{id} (https://docs.mail.tm/api/messages#get-messagesid)
    for (const msg of candidates.slice(0, 3)) {
      const detailRes = await mailtmRequest(
        `/messages/${encodeURIComponent(msg.id)}`,
        { token, proxies }
      );

      if (detailRes.ok) {
        const detail = (await detailRes.json()) as MailtmMessageDetail;
        const code = extractOtpFromEmail({
          subject: detail.subject ?? msg.subject,
          text: detail.text,
          html: detail.html,
          intro: msg.intro,
        });
        if (code) {
          return { code, error: null };
        }
      } else {
        const fallbackCode = extractOtpFromEmail({
          subject: msg.subject,
          intro: msg.intro,
        });
        if (fallbackCode) {
          return { code: fallbackCode, error: null };
        }
      }
    }

    return {
      code: null,
      error: "Không tìm thấy mã OTP trong email",
    };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return {
        code: null,
        error:
          proxies.length > 0
            ? "Quá thời gian chờ kết nối qua Proxy (kiểm tra lại Proxy có đang hoạt động không)"
            : "Quá thời gian chờ phản hồi từ Mail.tm",
      };
    }
    const msg = err instanceof Error ? err.message : "Lỗi kết nối Mail.tm";
    return {
      code: null,
      error:
        proxies.length > 0 && /fetch failed|ECONN|ENOTFOUND|proxy/i.test(msg)
          ? `Không kết nối được Proxy (${msg})`
          : msg,
    };
  }
}

/**
 * Bulk fetches OTP codes for up to 100 Mail.tm items while strictly preserving 1-to-1 array order.
 * Uses user-provided `proxyOverride` if set, otherwise falls back to `process.env.MAILTM_PROXY_URL`.
 */
export async function getMailtmCodeBulk(
  items: MailtmLineInput[],
  filter = "",
  proxyOverride?: string
): Promise<MailRow[]> {
  if (items.length === 0) return [];
  if (items.length > 100) {
    throw new Error("Tối đa 100 dòng mỗi lần đọc.");
  }

  const rawProxySource =
    proxyOverride && proxyOverride.trim().length > 0
      ? proxyOverride
      : process.env.MAILTM_PROXY_URL || "";

  const proxies = parseProxyList(rawProxySource);
  if (rawProxySource.trim().length > 0 && proxies.length === 0) {
    throw new Error(
      "Định dạng Proxy không hợp lệ. Dùng: ip:port:user:pass hoặc http://user:pass@ip:port"
    );
  }

  const results: MailRow[] = new Array(items.length);
  let cursor = 0;

  async function worker() {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) break;
      results[idx] = await getCodeForSingleItem(items[idx], filter, proxies);
    }
  }

  const workerCount = Math.min(CONCURRENCY_LIMIT, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  return results;
}
