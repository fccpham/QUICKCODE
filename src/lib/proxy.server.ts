import { ProxyAgent } from "undici";

/**
 * Normalizes common proxy string formats into a valid HTTP/HTTPS proxy URL:
 * - `http://user:pass@host:port`
 * - `https://user:pass@host:port`
 * - `http://host:port`
 * - `host:port:user:pass`
 * - `host:port`
 */
export function normalizeProxyUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Already has http:// or https:// scheme
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      return parsed.toString();
    } catch {
      return null;
    }
  }

  // Format: host:port:user:pass (password itself may contain colons)
  const parts = trimmed.split(":");
  if (parts.length >= 4) {
    const host = parts[0].trim();
    const port = parts[1].trim();
    const user = parts[2].trim();
    const pass = parts.slice(3).join(":").trim();
    if (!host || !/^\d+$/.test(port)) return null;
    const auth = `${encodeURIComponent(user)}:${encodeURIComponent(pass)}`;
    return `http://${auth}@${host}:${port}`;
  }

  // Format: host:port
  if (parts.length === 2) {
    const host = parts[0].trim();
    const port = parts[1].trim();
    if (!host || !/^\d+$/.test(port)) return null;
    return `http://${host}:${port}`;
  }

  return null;
}

/**
 * Parses one or more proxy entries (separated by newline, comma, or semicolon).
 */
export function parseProxyList(raw?: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(/[\r\n,;]+/)
    .map((entry) => normalizeProxyUrl(entry))
    .filter((u): u is string => Boolean(u));
}

const agentCache = new Map<string, ProxyAgent>();

export function getProxyAgent(proxyUrl: string): ProxyAgent {
  let agent = agentCache.get(proxyUrl);
  if (!agent) {
    agent = new ProxyAgent({
      uri: proxyUrl,
      connectTimeout: 15_000,
    });
    // Keep cache bounded
    if (agentCache.size > 32) {
      const oldestKey = agentCache.keys().next().value;
      if (oldestKey) {
        const oldAgent = agentCache.get(oldestKey);
        agentCache.delete(oldestKey);
        void oldAgent?.close();
      }
    }
    agentCache.set(proxyUrl, agent);
  }
  return agent;
}
