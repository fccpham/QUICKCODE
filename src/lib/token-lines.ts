/**
 * Line parsers for Mail.tm tokens and Hotmail/Outlook account records.
 */

const JWT_REGEX = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

/**
 * Extracts a Mail.tm Bearer JWT token from:
 * - Raw token line: `eyJ...` or `Bearer eyJ...`
 * - 5-field pipe record: `user|pass|email|passmail|token`
 * - Any pipe-separated record where the last column is the Mail.tm token
 */
export function extractMailtmToken(line: string): string {
  const trimmed = line.trim();
  if (!trimmed) return "";

  if (!trimmed.includes("|")) {
    return trimmed.replace(/^Bearer\s+/i, "").trim();
  }

  const parts = trimmed.split("|");
  // Standard 5-field record (token at index 4) or any pipe record ending with token
  const candidate = (parts.length === 5 ? parts[4] : parts[parts.length - 1])
    ?.trim()
    .replace(/^Bearer\s+/i, "")
    .trim();

  if (!candidate) return "";
  if (JWT_REGEX.test(candidate)) return candidate;
  // If 5 fields and non-empty token column, pass it through so server validates and reports cleanly
  if (parts.length === 5 && !candidate.includes("@")) return candidate;

  return "";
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

const EMAIL_CHECK = /^[^\s@|]+@[^\s@|]+\.[^\s@|]+$/;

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

  // Case 3: `email|refresh_token|client_id` (2 remaining fields, where remaining[0] is long refresh_token)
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

  // Case 4: Standard `email|passmail|refresh_token|client_id` (or `user|pass|email|passmail|refresh_token|client_id`, or trailing recovery fields)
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
