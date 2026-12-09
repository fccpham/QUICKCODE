/**
 * Smart OTP extraction utility for email subject, plain text, and HTML content.
 * Prioritizes contextual codes in subject and body while avoiding false positives
 * such as CSS hex colors, URLs, years, and HTML entity numbers.
 */

function stripHtmlToText(html: string): string {
  if (!html) return "";
  return html
    // Remove style, script, head, title, svg blocks completely
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<head[\s\S]*?<\/head>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    // Remove href/src attribute URLs so tracking IDs inside attributes aren't matched
    .replace(/\b(?:href|src|background)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, " ")
    // Preserve line breaks on block elements so standalone OTP boxes stay on their own line
    .replace(/<\/?(?:br|p|div|tr|td|th|li|h[1-6]|section|article|table|span)\b[^>]*>/gi, "\n")
    // Remove remaining tags
    .replace(/<[^>]+>/g, " ")
    // Decode common HTML entities
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : " ";
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : " ";
    });
}

function sanitizeSearchText(raw: string): string {
  if (!raw) return "";
  return raw
    // Strip URLs
    .replace(/https?:\/\/[^\s<>"')]+/gi, " ")
    // Strip email addresses so digits in user123456@hotmail.com aren't matched as OTPs
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, " ")
    // Strip CSS hex colors like #183312
    .replace(/#[0-9a-fA-F]{3,8}\b/g, " ");
}

function isLikelyYearOrNoise(code: string): boolean {
  if (code.length === 4) {
    const n = Number(code);
    // Years like 1990..2035 are very commonly present in email footers ("© 2026")
    if (n >= 1990 && n <= 2035) return true;
  }
  return false;
}

const CONTEXT_BEFORE_REGEXES: RegExp[] = [
  // e.g. "verification code: 123456", "Mã xác minh của bạn là 123456", "OTP is 123 456", "G-123456", "FB-123456"
  /\b(?:G|FB|T|MS)-\s*(\d{4,8})\b/i,
  /(?:verification\s*code|security\s*code|confirmation\s*code|login\s*code|access\s*code|one[-\s]*time\s*(?:password|code|passcode)|passcode|otp|pin\s*code|mã\s*xác\s*(?:minh|nhận|thực)|mã\s*bảo\s*mật|mã\s*đăng\s*nhập|mã\s*otp|mã\s*code|code|mã)\s*(?:is|là|:|-|=|\s)\s*(?:is\s*|là\s*|:|-|\s)*(\d{4,8})\b/i,
  /(?:verification\s*code|security\s*code|confirmation\s*code|passcode|otp|mã\s*xác\s*(?:minh|nhận|thực)|mã\s*bảo\s*mật|code)[^\d\n]{0,30}\b(\d{3}[\s-]\d{3})\b/i,
];

const CONTEXT_AFTER_REGEXES: RegExp[] = [
  // e.g. "123456 is your verification code", "97530 là mã xác nhận của bạn"
  /\b(\d{4,8})\s+(?:is\s+your|là\s+mã|is\s+the\s+(?:verification|security|confirmation|login|one-time)|verification\s+code|security\s+code|confirmation\s+code)/i,
];

function matchContextual(text: string): string | null {
  if (!text) return null;
  for (const rx of CONTEXT_BEFORE_REGEXES) {
    const m = text.match(rx);
    if (m?.[1]) {
      return m[1].replace(/[\s-]+/g, "");
    }
  }
  for (const rx of CONTEXT_AFTER_REGEXES) {
    const m = text.match(rx);
    if (m?.[1]) {
      return m[1].replace(/[\s-]+/g, "");
    }
  }
  return null;
}

/**
 * Extracts an OTP code from email fields (subject, plain text, HTML).
 */
export function extractOtpFromEmail(params: {
  subject?: string | null;
  text?: string | null;
  html?: string | string[] | null;
  intro?: string | null;
}): string | null {
  const subjectRaw = params.subject ?? "";
  const introRaw = params.intro ?? "";
  const textRaw = params.text ?? "";
  const htmlCombined = Array.isArray(params.html)
    ? params.html.join("\n")
    : params.html ?? "";

  const cleanSubject = sanitizeSearchText(stripHtmlToText(subjectRaw));
  const cleanIntro = sanitizeSearchText(stripHtmlToText(introRaw));
  const cleanText = sanitizeSearchText(
    textRaw.trim().startsWith("<") ? stripHtmlToText(textRaw) : textRaw
  );
  const cleanHtml = sanitizeSearchText(stripHtmlToText(htmlCombined));

  // 1. Contextual match in Subject
  const subjCtx = matchContextual(cleanSubject);
  if (subjCtx) return subjCtx;

  // 2. Standalone 4-8 digit code in Subject (excluding years like 2026)
  const subjDigits = cleanSubject.match(/(?<![.\d-])\b(\d{4,8})\b(?![.\d-])/g);
  if (subjDigits) {
    // Prefer 6-digit first, then other non-year lengths
    const six = subjDigits.find((d) => d.length === 6);
    if (six) return six;
    const nonYear = subjDigits.find((d) => !isLikelyYearOrNoise(d));
    if (nonYear) return nonYear;
  }

  // 3. Contextual match in Text / HTML / Intro
  for (const source of [cleanText, cleanHtml, cleanIntro]) {
    const ctx = matchContextual(source);
    if (ctx) return ctx;
  }

  // 4. Highlighted standalone line in HTML or Text (e.g. a centered box containing solely "482910")
  for (const source of [cleanHtml, cleanText]) {
    if (!source) continue;
    const lines = source
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    for (const line of lines) {
      const m6 = line.match(/^(\d{5,8})$/);
      if (m6?.[1]) return m6[1];
      const mSpaced = line.match(/^(\d{3})\s+(\d{3})$/);
      if (mSpaced) return `${mSpaced[1]}${mSpaced[2]}`;
    }
    for (const line of lines) {
      const m4 = line.match(/^(\d{4})$/);
      if (m4?.[1] && !isLikelyYearOrNoise(m4[1])) return m4[1];
    }
  }

  // 5. Fallback: 6-digit number anywhere in body, then 5-8 digit, then non-year 4-digit
  for (const source of [cleanText, cleanHtml, cleanIntro]) {
    if (!source) continue;
    const allDigits = source.match(/(?<![.\d/:-])\b(\d{4,8})\b(?![.\d/:-])/g);
    if (!allDigits) continue;
    const six = allDigits.find((d) => d.length === 6);
    if (six) return six;
    const fiveToEight = allDigits.find((d) => d.length >= 5 && d.length <= 8);
    if (fiveToEight) return fiveToEight;
    const four = allDigits.find((d) => d.length === 4 && !isLikelyYearOrNoise(d));
    if (four) return four;
  }

  return null;
}
