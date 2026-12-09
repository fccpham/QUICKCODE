import { extractOtpFromEmail } from "@/lib/otp";
import { parseHotmailLine } from "@/lib/token-lines";

export type HotmailRow = {
  input: string;
  email: string;
  status: "ok" | "error";
  code: string;
  message: string;
};

type SmailMessage = {
  uid?: string;
  from?: unknown;
  subject?: string;
  date?: string;
  message?: string | { content?: string; html?: string };
  body?: string;
  content?: string;
  code?: string | null;
};

type SmailAccountResult = {
  email?: string | null;
  error?: string | null;
  mailSource?: string;
  messages?: SmailMessage[];
};

type SmailResponse = {
  data?: SmailAccountResult[];
  error?: string;
  message?: string;
};

const SMAIL_BASE_URL = "https://smail1s.com";
const REQUEST_TIMEOUT_MS = 35_000;
const CONCURRENCY_LIMIT = 6;

async function callSmailGetMessages(
  mode: "graphmail" | "oauth" | "graph" | "roundcube" | "emailfake",
  dataLine: string
): Promise<SmailAccountResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const body: Record<string, string> = {
      mode,
      data: dataLine,
    };
    if (mode === "roundcube") {
      body.roundcubeBaseUrl = "http://mail.wmhotmail.com";
    }

    const res = await fetch(`${SMAIL_BASE_URL}/get_messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": "QuickCode/2.0",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
      cache: "no-store",
    });

    const text = await res.text();
    let json: SmailResponse | null = null;
    try {
      json = JSON.parse(text) as SmailResponse;
    } catch {
      throw new Error(
        res.ok
          ? "Phản hồi từ smail1s.com không đúng định dạng JSON"
          : `Lỗi máy chủ đọc mail (HTTP ${res.status})`
      );
    }

    const first = json?.data?.[0];
    if (first) {
      return first;
    }

    if (!res.ok) {
      return {
        error: json?.error || json?.message || `Lỗi HTTP ${res.status}`,
        messages: [],
      };
    }

    return {
      error: "Không nhận được dữ liệu phản hồi từ smail1s.com",
      messages: [],
    };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return {
        error: "Quá thời gian chờ phản hồi từ smail1s.com",
        messages: [],
      };
    }
    return {
      error: err instanceof Error ? err.message : "Lỗi kết nối tới smail1s.com",
      messages: [],
    };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchEmailfakeDetailOtp(
  email: string,
  msg: SmailMessage
): Promise<string | null> {
  if (!msg.uid) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(`${SMAIL_BASE_URL}/api/emailfake/detail`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        email,
        uid: msg.uid,
        subject: msg.subject ?? "",
        from: typeof msg.from === "string" ? msg.from : "",
      }),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      success?: boolean;
      detail?: {
        code?: string | null;
        subject?: string;
        bodyText?: string;
        bodyHtml?: string;
      };
    };
    const detail = json?.detail;
    if (!detail) return null;
    if (detail.code && String(detail.code).trim()) {
      return String(detail.code).trim();
    }
    return extractOtpFromEmail({
      subject: detail.subject ?? msg.subject,
      text: detail.bodyText,
      html: detail.bodyHtml,
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function extractMessageRawContent(msg: SmailMessage): string {
  const raw = msg.message ?? msg.body ?? msg.content ?? "";
  if (typeof raw === "string") return raw;
  if (raw && typeof raw === "object") {
    return raw.html || raw.content || "";
  }
  return "";
}

async function extractCodeFromSmailAccount(
  email: string,
  account: SmailAccountResult,
  isEmailfake: boolean
): Promise<{ code: string | null; emptyInbox: boolean }> {
  const messages = account.messages ?? [];
  if (messages.length === 0) {
    return { code: null, emptyInbox: true };
  }

  // 1. Check direct `code` returned by smail1s.com from newest message to oldest
  for (const msg of messages) {
    if (msg.code && String(msg.code).trim().length > 0) {
      return { code: String(msg.code).trim(), emptyInbox: false };
    }
  }

  // 2. Fallback: parse OTP from subject & body content (newest first, up to 5 messages)
  for (const msg of messages.slice(0, 5)) {
    const rawBody = extractMessageRawContent(msg);
    const isHtml = rawBody.trim().startsWith("<");
    const extracted = extractOtpFromEmail({
      subject: msg.subject,
      text: isHtml ? null : rawBody,
      html: isHtml ? rawBody : null,
    });
    if (extracted) {
      return { code: extracted, emptyInbox: false };
    }

    if (isEmailfake && !rawBody && msg.uid) {
      const detailCode = await fetchEmailfakeDetailOtp(email, msg);
      if (detailCode) {
        return { code: detailCode, emptyInbox: false };
      }
    }
  }

  return { code: null, emptyInbox: false };
}

async function processSingleHotmailLine(rawLine: string): Promise<HotmailRow> {
  const parsed = parseHotmailLine(rawLine);
  if (!parsed.valid) {
    return {
      input: parsed.input,
      email: parsed.email,
      status: "error",
      code: "",
      message: parsed.error,
    };
  }

  const { input, email, mode, smailDataLine } = parsed;
  let accountResult: SmailAccountResult;

  if (mode === "roundcube") {
    accountResult = await callSmailGetMessages("roundcube", smailDataLine);
  } else if (mode === "emailfake") {
    accountResult = await callSmailGetMessages("emailfake", smailDataLine);
  } else {
    // OAuth2 Hotmail/Outlook via smail1s.com:
    // Try unified `graphmail` first (Graph + IMAP/POP3). If it returns an error (e.g. token only has IMAP scope or Graph scope),
    // fallback to `oauth` (IMAP/POP3) and `graph` so both Thunderbird IMAP tokens and Graph tokens succeed reliably.
    accountResult = await callSmailGetMessages("graphmail", smailDataLine);

    if (
      accountResult.error &&
      (!accountResult.messages || accountResult.messages.length === 0)
    ) {
      const oauthFallback = await callSmailGetMessages("oauth", smailDataLine);
      if (!oauthFallback.error || (oauthFallback.messages?.length ?? 0) > 0) {
        accountResult = oauthFallback;
      } else if (!accountResult.error.toLowerCase().includes("graph")) {
        const graphFallback = await callSmailGetMessages("graph", smailDataLine);
        if (!graphFallback.error || (graphFallback.messages?.length ?? 0) > 0) {
          accountResult = graphFallback;
        }
      }
    }
  }

  const resolvedEmail = accountResult.email?.trim() || email;

  if (
    accountResult.error &&
    (!accountResult.messages || accountResult.messages.length === 0)
  ) {
    return {
      input,
      email: resolvedEmail,
      status: "error",
      code: "",
      message: accountResult.error,
    };
  }

  const { code, emptyInbox } = await extractCodeFromSmailAccount(
    resolvedEmail,
    accountResult,
    mode === "emailfake"
  );

  if (code) {
    return {
      input,
      email: resolvedEmail,
      status: "ok",
      code,
      message: "OK",
    };
  }

  return {
    input,
    email: resolvedEmail,
    status: "error",
    code: "",
    message: emptyInbox
      ? "Chưa có thư nào trong hộp thư"
      : "Không tìm thấy mã OTP trong hộp thư",
  };
}

/**
 * Processes an array of Hotmail/Outlook lines via smail1s.com while preserving exact input order.
 */
export async function processHotmailLines(
  lines: string[]
): Promise<{ results: HotmailRow[] }> {
  const nonEmptyLines = lines
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (nonEmptyLines.length === 0) {
    return { results: [] };
  }

  const results: HotmailRow[] = new Array(nonEmptyLines.length);
  let cursor = 0;

  async function worker() {
    while (true) {
      const idx = cursor++;
      if (idx >= nonEmptyLines.length) break;
      results[idx] = await processSingleHotmailLine(nonEmptyLines[idx]);
    }
  }

  const workerCount = Math.min(CONCURRENCY_LIMIT, nonEmptyLines.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  return { results };
}
