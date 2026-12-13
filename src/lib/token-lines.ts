/**
 * Line parsers for Mail.tm tokens/accounts and Hotmail/Outlook account records.
 */

const JWT_REGEX = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const EMAIL_CHECK = /^[^\s@|]+@[^\s@|]+\.[^\s@|]+$/;

export type MailtmLineInput = {
  token: string;
  address?: string;
  password?: string;
};

/**
 * Parses a Mail.tm input line supporting:
 * - Raw JWT token: `eyJ...` or `Bearer eyJ...`
 * - 5-field pipe record: `user|pass|email|passmail|token`
 * - 2-field pipe record: `email|passmail` (auto-login via POST /token)
 * - Any pipe record ending with a JWT token (e.g. `email|passmail|token`)
 */
export function parseMailtmLine(line: string): MailtmLineInput {
  const trimmed = line.trim();
  if (!trimmed) return { token: "" };

  if (!trimmed.includes("|")) {
    return { token: trimmed.replace(/^Bearer\s+/i, "").trim() };
  }

  const parts = trimmed.split("|").map((p) => p.trim());

  // 2-field: email|password (no JWT token -> backend calls POST /token)
  if (parts.length === 2 && EMAIL_CHECK.test(parts[0]) && parts[1]) {
    if (JWT_REGEX.test(parts[1])) {
      return { token: parts[1], address: parts[0] };
    }
    return { token: "", address: parts[0], password: parts[1] };
  }

  // Standard 5-field record: user|pass|email|passmail|token
  if (parts.length === 5) {
    const address = EMAIL_CHECK.test(parts[2]) ? parts[2] : undefined;
    const password = address && parts[3] ? parts[3] : undefined;
    const candidate = parts[4].replace(/^Bearer\s+/i, "").trim();
    const token =
      candidate && (JWT_REGEX.test(candidate) || !candidate.includes("@"))
        ? candidate
        : "";
    return { token, address, password };
  }

  // Generic pipe record: check if last field is JWT token, and extract email/password if present
  const last = parts[parts.length - 1].replace(/^Bearer\s+/i, "").trim();
  const emailIdx = parts.findIndex((p) => EMAIL_CHECK.test(p));
  const address = emailIdx !== -1 ? parts[emailIdx] : undefined;
  const password =
    emailIdx !== -1 && emailIdx + 1 < parts.length - 1
      ? parts[emailIdx + 1]
      : undefined;

  if (JWT_REGEX.test(last)) {
    return { token: last, address, password };
  }

  if (address && emailIdx + 1 < parts.length && parts[emailIdx + 1]) {
    return { token: "", address, password: parts[emailIdx + 1] };
  }

  return { token: "" };
}

/**
 * Extracts a Mail.tm Bearer JWT token from a raw token line or pipe-separated record.
 */
export function extractMailtmToken(line: string): string {
  return parseMailtmLine(line).token;
}

export type ParsedHotmailAccount =
  | {
      valid: true;
      input: string;
      email: string;
      mode: "oauth_graph" | "roundcube" | "emailfake";
      /** Formatted line expected by smail1s.com `/get_messages` */
      smailDataLine: string;
    }
  | {
      valid: false;
      input: string;
      email: string;
      error: string;
    };

/**
 * Parses a Hotmail/Outlook input line into the normalized format required by smail1s.com:
 * Supports:
 * - `email|passmail|refresh_token|client_id` (4 fields)
 * - `user|pass|email|passmail|refresh_token|client_id` (6 fields)
 * - `email|passmail|refresh_token|client_id|recovery...` (5+ fields starting with email)
 * - `email|refresh_token|client_id` (3 fields without password)
 * - `email|passmail` (2 fields -> Roundcube wmhotmail.com)
 * - `email` (1 field -> Gmail Edu / emailfake)
 */
export function parseHotmailLine(rawLine: string): ParsedHotmailAccount {
  const input = rawLine.trim();
  const parts = input.split("|").map((p) => p.trim());

  // Locate the first field that looks like an email address
  const emailIdx = parts.findIndex((p) => EMAIL_CHECK.test(p));
  if (emailIdx === -1) {
    return {
      valid: false,
      input,
      email: parts[0] || "",
      error: "Không tìm thấy địa chỉ email hợp lệ trong dòng dữ liệu",
    };
  }

  const email = parts[emailIdx];
  const remaining = parts.slice(emailIdx + 1);

  // Case 1: Only `email` (1 column after emailIdx -> 0 remaining)
  if (remaining.length === 0) {
    return {
      valid: true,
      input,
      email,
      mode: "emailfake",
      smailDataLine: email,
    };
  }

  // Case 2: `email|passmail` (1 remaining field -> Roundcube / wmhotmail.com)
  if (remaining.length === 1) {
    const passmail = remaining[0];
    if (!passmail) {
      return {
        valid: false,
        input,
        email,
        error: "Thiếu mật khẩu hoặc refresh_token|client_id",
      };
    }
    return {
      valid: true,
      input,
      email,
      mode: "roundcube",
      smailDataLine: `${email}|${passmail}`,
    };
  }

  // Case 3: `email|refresh_token|client_id` (2 remaining fields)
  if (remaining.length === 2) {
    const [refreshToken, clientId] = remaining;
    if (!refreshToken || !clientId) {
      return {
        valid: false,
        input,
        email,
        error: "Thiếu refresh_token hoặc client_id",
      };
    }
    // smail1s expects 4 columns: email|pass|refresh_token|client_id
    return {
      valid: true,
      input,
      email,
      mode: "oauth_graph",
      smailDataLine: `${email}|nopass|${refreshToken}|${clientId}`,
    };
  }

  // Case 4: Standard `email|passmail|refresh_token|client_id` (or 6-field / recovery trailing)
  const passmail = remaining[0] || "nopass";
  const refreshToken = remaining[1];
  const clientId = remaining[2];

  if (!refreshToken || !clientId) {
    return {
      valid: false,
      input,
      email,
      error: "Định dạng không hợp lệ (cần email|passmail|refresh_token|client_id)",
    };
  }

  return {
    valid: true,
    input,
    email,
    mode: "oauth_graph",
    smailDataLine: `${email}|${passmail}|${refreshToken}|${clientId}`,
  };
}
