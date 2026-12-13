import { extractOtpFromEmail } from "@/lib/otp";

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

const MAILTM_API_BASE = "https://api.mail.tm";
const REQUEST_TIMEOUT_MS = 20_000;
const MIN_REQUEST_INTERVAL_MS = 160;
const CONCURRENCY_LIMIT = 4;
const MAX_RETRIES_ON_429 = 4;

const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

let nextAllowedSlot = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Pacer so concurrent workers stay within Mail.tm's per-IP rate limit.
 */
async function acquireRateLimitSlot(): Promise<void> {
  const now = Date.now();
  const scheduled = Math.max(now, nextAllowedSlot);
  nextAllowedSlot = scheduled + MIN_REQUEST_INTERVAL_MS;
  const waitMs = scheduled - now;
  if (waitMs > 0) {
    await sleep(waitMs);
  }
}

async function mailtmFetch(path: string, token: string): Promise<Response> {
  let attempt = 0;

  while (true) {
    await acquireRateLimitSlot();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const res = await fetch(`${MAILTM_API_BASE}${path}`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json, application/ld+json",
          "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
          Origin: "https://mail.tm",
          Referer: "https://mail.tm/",
          "User-Agent": BROWSER_USER_AGENT,
        },
        signal: controller.signal,
        cache: "no-store",
      });

      if (res.status === 429 && attempt < MAX_RETRIES_ON_429) {
        attempt++;
        const retryAfterHeader = res.headers.get("retry-after");
        const retryAfterSec = retryAfterHeader ? Number(retryAfterHeader) : NaN;
        const backoffMs =
          Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? retryAfterSec * 1000
            : 900 * Math.pow(1.8, attempt - 1) + Math.random() * 300;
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

async function parseMailtmError(res: Response): Promise<string> {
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
      /* non-JSON body (e.g. WAF / Caddy / Cloudflare HTML) */
    }
  }

  if (res.status === 401) {
    return "Token không hợp lệ hoặc đã hết hạn (401)";
  }

  if (res.status === 403) {
    if (apiMsg) {
      return `Tài khoản Mail.tm bị từ chối quyền / đã bị khóa (403: ${apiMsg})`;
    }
    return "Mail.tm chặn truy cập từ IP máy chủ hoặc tài khoản đã bị xóa/khóa (HTTP 403)";
  }

  if (res.status === 404) {
    return "Tài khoản hoặc hộp thư Mail.tm không còn tồn tại (404)";
  }

  if (res.status === 429) {
    return "Quá giới hạn tốc độ Mail.tm (429), vui lòng chờ vài giây rồi thử lại";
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

async function getCodeForSingleToken(
  rawToken: string | null | undefined,
  filter: string
): Promise<MailRow> {
  const token = (rawToken ?? "").trim().replace(/^Bearer\s+/i, "").trim();

  if (!token) {
    return {
      code: null,
      error: "Token trống hoặc sai định dạng dòng",
    };
  }

  try {
    // 1. GET /messages (https://docs.mail.tm/api/messages#get-messages)
    const listRes = await mailtmFetch("/messages?page=1", token);

    if (!listRes.ok) {
      return {
        code: null,
        error: await parseMailtmError(listRes),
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

    // Sort newest first by createdAt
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

    // Fast-path: if the newest message's subject already clearly contains an OTP,
    // we still check GET /messages/{id} first for full body accuracy, with list intro as fallback.
    for (const item of candidates.slice(0, 3)) {
      const detailRes = await mailtmFetch(
        `/messages/${encodeURIComponent(item.id)}`,
        token
      );

      if (detailRes.ok) {
        const detail = (await detailRes.json()) as MailtmMessageDetail;
        const code = extractOtpFromEmail({
          subject: detail.subject ?? item.subject,
          text: detail.text,
          html: detail.html,
          intro: item.intro,
        });
        if (code) {
          return { code, error: null };
        }
      } else {
        const fallbackCode = extractOtpFromEmail({
          subject: item.subject,
          intro: item.intro,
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
        error: "Quá thời gian chờ phản hồi từ Mail.tm",
      };
    }
    return {
      code: null,
      error: err instanceof Error ? err.message : "Lỗi kết nối Mail.tm",
    };
  }
}

/**
 * Bulk fetches OTP codes for up to 100 Mail.tm tokens while strictly preserving 1-to-1 array order.
 */
export async function getMailtmCodeBulk(
  tokens: Array<string | null | undefined>,
  filter = ""
): Promise<MailRow[]> {
  if (tokens.length === 0) return [];
  if (tokens.length > 100) {
    throw new Error("Tối đa 100 dòng mỗi lần đọc.");
  }

  const results: MailRow[] = new Array(tokens.length);
  let cursor = 0;

  async function worker() {
    while (true) {
      const idx = cursor++;
      if (idx >= tokens.length) break;
      results[idx] = await getCodeForSingleToken(tokens[idx], filter);
    }
  }

  const workerCount = Math.min(CONCURRENCY_LIMIT, tokens.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  return results;
}
