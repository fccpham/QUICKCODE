"use client";

import { useEffect, useState } from "react";
import {
  ArrowRight,
  CheckCheck,
  Clipboard,
  Globe,
  LoaderCircle,
  Mail,
  ScanLine,
  ShieldCheck,
  Zap,
} from "lucide-react";
import { parseMailtmLine } from "@/lib/token-lines";

type Mode = "hotmail" | "mailtm";

export default function IndexPage() {
  const [mode, setMode] = useState<Mode>("hotmail");

  return (
    <main className="relative min-h-screen overflow-hidden bg-background text-foreground">
      <div className="grid-bg pointer-events-none absolute inset-0 opacity-60" />
      <div
        className="pointer-events-none absolute -top-40 -left-40 h-96 w-96 rounded-full opacity-40 blur-[120px]"
        style={{ background: "oklch(0.78 0.16 210 / 40%)" }}
      />
      <div
        className="pointer-events-none absolute -bottom-40 -right-40 h-96 w-96 rounded-full opacity-40 blur-[120px]"
        style={{ background: "oklch(0.72 0.19 310 / 40%)" }}
      />

      <div className="relative mx-auto max-w-6xl px-4 py-8 sm:px-8 sm:py-12">
        <header className="mb-10 flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="mb-3 flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.25em] text-primary">
              <span className="inline-block size-1.5 animate-pulse rounded-full bg-primary shadow-[0_0_8px_currentColor]" />
              System online
              <span className="text-border">/</span>
              v2.0
            </div>
            <h1 className="font-display text-3xl font-bold tracking-tight sm:text-5xl">
              Quick{" "}
              <span
                className="bg-gradient-to-r bg-clip-text text-transparent"
                style={{
                  backgroundImage:
                    "linear-gradient(90deg, oklch(0.78 0.16 210), oklch(0.72 0.19 310))",
                }}
              >
                Code
              </span>
            </h1>
            <p className="mt-3 max-w-xl text-sm text-muted-foreground sm:text-base">
              Bảng điều khiển thống nhất — lấy Hotmail/Outlook OTP code và đọc OTP Mail.tm
              hàng loạt, giữ nguyên thứ tự từng dòng.
            </p>
          </div>
          <div className="flex gap-4 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
            <StatusDot label="Hotmail/Outlook" ok />
            <StatusDot label="Mail.tm" ok />
          </div>
        </header>

        {/* Segmented mode switch */}
        <div
          role="tablist"
          aria-label="Chế độ xử lý"
          className="mb-6 inline-flex rounded-xl border border-border bg-card/60 p-1 backdrop-blur"
        >
          <ModeTab
            active={mode === "hotmail"}
            onClick={() => setMode("hotmail")}
            icon={<Zap className="size-4" />}
            label="Hotmail/Outlook OTP"
          />
          <ModeTab
            active={mode === "mailtm"}
            onClick={() => setMode("mailtm")}
            icon={<Mail className="size-4" />}
            label="Mail.tm OTP"
          />
        </div>

        {mode === "hotmail" ? <HotmailPanel /> : <MailtmPanel />}

        <footer className="mt-10 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-5 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
          <span>© All Copyrights Reserved by CHISSHOP247</span>
          <span>One line in · One result out</span>
        </footer>
      </div>
    </main>
  );
}

function StatusDot({ label, ok }: { label: string; ok?: boolean }) {
  return (
    <span className="flex items-center gap-1.5">
      <span
        className={`size-1.5 rounded-full ${
          ok
            ? "bg-primary text-primary shadow-[0_0_8px_currentColor]"
            : "bg-muted-foreground"
        }`}
      />
      {label}
    </span>
  );
}

function ModeTab({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-all ${
        active
          ? "bg-primary text-primary-foreground shadow-[0_0_20px_-4px_oklch(0.78_0.16_210_/_60%)]"
          : "text-muted-foreground hover:text-foreground"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

/* ============ Panel: Hotmail/Outlook OTP ============ */

type HotmailRow = {
  input: string;
  email: string;
  status: "ok" | "error";
  code: string;
  message: string;
};

const HOTMAIL_CHUNK_SIZE = 20;

function HotmailPanel() {
  const [input, setInput] = useState("");
  const [rows, setRows] = useState<HotmailRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string>("");

  const nonEmptyLines = input
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const onRun = async () => {
    if (loading || nonEmptyLines.length === 0) return;
    setLoading(true);
    setError(null);
    setRows([]);

    try {
      const aggregated: HotmailRow[] = [];

      for (let i = 0; i < nonEmptyLines.length; i += HOTMAIL_CHUNK_SIZE) {
        const chunk = nonEmptyLines.slice(i, i + HOTMAIL_CHUNK_SIZE);
        const res = await fetch("/api/hotmail", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lines: chunk }),
        });

        const data = (await res.json()) as {
          results?: HotmailRow[];
          error?: string;
        };

        if (!res.ok) {
          throw new Error(data.error || `Lỗi máy chủ (HTTP ${res.status})`);
        }

        if (Array.isArray(data.results)) {
          aggregated.push(
            ...data.results.filter((r) => r.input && r.input.trim().length > 0)
          );
        }
      }

      setRows(aggregated);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Có lỗi xảy ra");
    } finally {
      setLoading(false);
    }
  };

  const codesOnly = rows
    .filter((r) => r.status === "ok")
    .map((r) => r.code)
    .join("\n");
  const emailPipeCode = rows
    .filter((r) => r.status === "ok")
    .map((r) => `${r.email}|${r.code}`)
    .join("\n");
  const okCount = rows.filter((r) => r.status === "ok").length;
  const errCount = rows.length - okCount;

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(""), 1500);
    } catch {
      /* noop */
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[1.05fr_0.95fr]">
      <Panel index="01" title="Dữ liệu Hotmail/Outlook" tag="INPUT">
        <div className="mb-3 flex items-start gap-2 text-xs text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" />
          <p>
            Mỗi dòng một tài khoản. Hỗ trợ{" "}
            <code className="rounded bg-muted px-1 font-mono">
              email|passmail|refresh_token|client_id
            </code>{" "}
            hoặc{" "}
            <code className="rounded bg-muted px-1 font-mono">
              user|pass|email|passmail|refresh_token|client_id
            </code>
            .
          </p>
        </div>
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          spellCheck={false}
          placeholder={"email|passmail|refresh_token|client_id"}
          className="h-64 w-full resize-y rounded-lg border border-input bg-background/60 p-4 font-mono text-xs leading-6 outline-none transition-colors focus:border-primary focus:ring-1 focus:ring-primary"
        />
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            onClick={onRun}
            disabled={loading || nonEmptyLines.length === 0}
            className="glow-primary inline-flex h-11 items-center justify-between gap-3 rounded-lg bg-primary px-5 font-display text-sm font-semibold text-primary-foreground transition-all hover:opacity-90 active:scale-[0.98] disabled:opacity-50"
          >
            <span className="flex items-center gap-2">
              {loading ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Zap className="size-4" />
              )}
              {loading ? "Đang xử lý..." : "Lấy code"}
            </span>
            <ArrowRight className="size-4" />
          </button>
          <button
            onClick={() => {
              setInput("");
              setRows([]);
              setError(null);
            }}
            className="inline-flex h-11 items-center justify-center rounded-lg border border-input bg-background/40 px-4 text-sm font-medium hover:bg-accent/20"
          >
            Xóa
          </button>
        </div>
        {error && (
          <div className="mt-4 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </div>
        )}
      </Panel>

      <Panel index="02" title="Kết quả" tag="OUTPUT">
        {loading ? (
          <LoadingState label={`Đang lấy ${nonEmptyLines.length} code...`} />
        ) : rows.length === 0 ? (
          <EmptyState label="Kết quả sẽ xuất hiện tại đây" />
        ) : (
          <div className="flex flex-col gap-4">
            <StatBar ok={okCount} err={errCount} total={rows.length} />
            <div className="grid gap-3 sm:grid-cols-2">
              <ResultBox
                title="Chỉ code"
                value={codesOnly}
                copied={copied === "codes"}
                onCopy={() => copy("codes", codesOnly)}
              />
              <ResultBox
                title="email|code"
                value={emailPipeCode}
                copied={copied === "pairs"}
                onCopy={() => copy("pairs", emailPipeCode)}
              />
            </div>
            <div className="max-h-[380px] overflow-auto rounded-lg border border-border">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 text-left font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">#</th>
                    <th className="px-3 py-2">Email</th>
                    <th className="px-3 py-2">Code</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i} className="border-t border-border/60">
                      <td className="px-3 py-2 font-mono text-xs text-muted-foreground">
                        {String(i + 1).padStart(2, "0")}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs">
                        {r.email || <span className="text-muted-foreground">—</span>}
                      </td>
                      <td className="px-3 py-2">
                        {r.status === "ok" ? (
                          <span className="break-all font-mono text-xs text-primary">
                            {r.code}
                          </span>
                        ) : (
                          <span className="text-xs text-destructive">❌ {r.message}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
}

/* ============ Panel: Mail.tm OTP ============ */

type MailRow = { code: string | null; error: string | null };

const MAILTM_CHUNK_SIZE = 15;
const MAILTM_PROXY_STORAGE_KEY = "quickcode.mailtmProxy";

function MailtmPanel() {
  const [tokensText, setTokensText] = useState("");
  const [proxyText, setProxyText] = useState("");
  const [results, setResults] = useState<MailRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(MAILTM_PROXY_STORAGE_KEY);
      if (saved) setProxyText(saved);
    } catch {
      /* noop */
    }
  }, []);

  const onProxyChange = (val: string) => {
    setProxyText(val);
    try {
      if (val.trim()) {
        window.localStorage.setItem(MAILTM_PROXY_STORAGE_KEY, val);
      } else {
        window.localStorage.removeItem(MAILTM_PROXY_STORAGE_KEY);
      }
    } catch {
      /* noop */
    }
  };

  const lines = tokensText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const tokenCount = lines.length;
  const okCount = results.filter((r) => r.code).length;
  const errCount = results.length - okCount;
  const codesOnly = results
    .filter((r) => r.code)
    .map((r) => r.code)
    .join("\n");

  const onRun = async () => {
    if (!tokenCount || tokenCount > 100 || loading) return;
    setLoading(true);
    setError(null);
    setResults([]);
    setCopied("");

    try {
      const parsedItems = lines.map(parseMailtmLine);
      const aggregated: MailRow[] = [];

      for (let i = 0; i < parsedItems.length; i += MAILTM_CHUNK_SIZE) {
        const chunk = parsedItems.slice(i, i + MAILTM_CHUNK_SIZE);
        const res = await fetch("/api/mailtm", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            items: chunk,
            filter: "",
            proxy: proxyText.trim() || undefined,
          }),
        });

        const data = (await res.json()) as {
          results?: MailRow[];
          error?: string;
        };

        if (!res.ok) {
          throw new Error(data.error || `Lỗi máy chủ (HTTP ${res.status})`);
        }

        if (Array.isArray(data.results)) {
          aggregated.push(...data.results);
        }
      }

      setResults(aggregated);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Có lỗi xảy ra");
    } finally {
      setLoading(false);
    }
  };

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(""), 1500);
    } catch {
      /* noop */
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[1.05fr_0.95fr]">
      <Panel index="01" title="Dữ liệu Mail.tm" tag="INPUT">
        <div className="mb-3 flex items-center justify-between text-xs">
          <div className="flex items-start gap-2 text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" />
            <span>Token thô, hoặc bản ghi 5 trường — token ở cột cuối.</span>
          </div>
          <span className="font-mono text-[10px] text-muted-foreground">
            {tokenCount} / 100
          </span>
        </div>
        <textarea
          value={tokensText}
          onChange={(e) => setTokensText(e.target.value)}
          spellCheck={false}
          placeholder={"token-mail.tm\ntên|mật-khẩu|email|mật-khẩu-email|token-mail.tm"}
          className="h-52 w-full resize-y rounded-lg border border-input bg-background/60 p-4 font-mono text-xs leading-6 outline-none transition-colors focus:border-primary focus:ring-1 focus:ring-primary"
        />
        {tokenCount > 100 && (
          <p className="mt-2 text-xs text-destructive" role="alert">
            Tối đa 100 dòng mỗi lần đọc.
          </p>
        )}

        <div className="mt-4">
          <label
            htmlFor="mailtm-proxy"
            className="mb-1.5 flex items-center justify-between text-xs text-muted-foreground"
          >
            <span className="flex items-center gap-1.5">
              <Globe className="size-3.5 text-primary" />
              Proxy riêng (tùy chọn — bỏ trống nếu đã cài{" "}
              <code className="rounded bg-muted px-1 font-mono text-[11px]">
                MAILTM_PROXY_URL
              </code>
              )
            </span>
          </label>
          <input
            id="mailtm-proxy"
            type="text"
            value={proxyText}
            onChange={(e) => onProxyChange(e.target.value)}
            spellCheck={false}
            placeholder="ip:port:user:pass hoặc http://user:pass@ip:port (nhiều proxy cách nhau dấu phẩy)"
            className="h-10 w-full rounded-lg border border-input bg-background/60 px-3 font-mono text-xs outline-none transition-colors focus:border-primary focus:ring-1 focus:ring-primary"
          />
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          <button
            onClick={onRun}
            disabled={!tokenCount || tokenCount > 100 || loading}
            className="glow-primary inline-flex h-11 items-center justify-between gap-3 rounded-lg bg-primary px-5 font-display text-sm font-semibold text-primary-foreground transition-all hover:opacity-90 active:scale-[0.98] disabled:opacity-50"
          >
            <span className="flex items-center gap-2">
              {loading ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <ScanLine className="size-4" />
              )}
              {loading ? "Đang xử lý..." : "Lấy code"}
            </span>
            <ArrowRight className="size-4" />
          </button>
          <button
            onClick={() => {
              setTokensText("");
              setResults([]);
              setError(null);
            }}
            className="inline-flex h-11 items-center justify-center rounded-lg border border-input bg-background/40 px-4 text-sm font-medium hover:bg-accent/20"
          >
            Xóa
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </div>
        )}
      </Panel>

      <Panel index="02" title="Kết quả" tag="OUTPUT">
        {loading ? (
          <LoadingState label={`Đang lấy ${tokenCount} code...`} />
        ) : results.length === 0 ? (
          <EmptyState label="Kết quả sẽ xuất hiện tại đây" />
        ) : (
          <div className="flex flex-col gap-4">
            <StatBar ok={okCount} err={errCount} total={results.length} />
            <ResultBox
              title="Chỉ code"
              value={codesOnly}
              copied={copied === "codes"}
              onCopy={() => copy("codes", codesOnly)}
            />
            <div className="max-h-[380px] overflow-auto rounded-lg border border-border">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 text-left font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">#</th>
                    <th className="px-3 py-2">Trạng thái</th>
                    <th className="px-3 py-2">Code</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((r, i) => (
                    <tr key={i} className="border-t border-border/60">
                      <td className="px-3 py-2 font-mono text-xs text-muted-foreground">
                        {String(i + 1).padStart(2, "0")}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs">
                        {r.code ? (
                          <span className="text-primary">Đã tìm thấy</span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {r.code ? (
                          <span className="break-all font-mono text-xs text-primary">
                            {r.code}
                          </span>
                        ) : (
                          <span className="text-xs text-destructive">❌ {r.error}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
}

/* ============ Shared UI ============ */

function Panel({
  index,
  title,
  tag,
  children,
}: {
  index: string;
  title: string;
  tag: string;
  children: React.ReactNode;
}) {
  return (
    <section className="min-w-0 rounded-xl border border-border bg-card/60 backdrop-blur">
      <div className="flex items-center justify-between border-b border-border px-5 py-3">
        <div className="flex items-center gap-3">
          <span className="font-mono text-xs text-primary">{index}</span>
          <h2 className="font-display text-sm font-medium">{title}</h2>
        </div>
        <span className="font-mono text-[10px] tracking-widest text-muted-foreground">
          {tag}
        </span>
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

function EmptyState({ label }: { label: string }) {
  return (
    <div className="flex min-h-[400px] flex-col items-center justify-center text-center">
      <div className="relative flex size-28 items-center justify-center rounded-full border border-dashed border-primary/30">
        <div className="flex size-20 items-center justify-center rounded-full border border-primary/20 bg-primary/5 text-primary/70">
          <ScanLine size={30} strokeWidth={1} />
        </div>
      </div>
      <p className="mt-6 text-sm text-muted-foreground">{label}</p>
      <div className="mt-6 flex items-center gap-2 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
        <span className="h-px w-8 bg-border" /> Sẵn sàng <span className="h-px w-8 bg-border" />
      </div>
    </div>
  );
}

function LoadingState({ label }: { label: string }) {
  return (
    <div
      className="flex min-h-[400px] flex-col items-center justify-center text-center"
      role="status"
    >
      <div className="relative flex size-24 items-center justify-center rounded-full border border-primary/40 text-primary">
        <span className="absolute inset-1 animate-ping rounded-full border border-primary/30" />
        <ScanLine size={32} strokeWidth={1} />
      </div>
      <p className="mt-6 font-display text-base font-medium">Đang xử lý</p>
      <p className="mt-1 text-sm text-muted-foreground">{label}</p>
    </div>
  );
}

function StatBar({ ok, err, total }: { ok: number; err: number; total: number }) {
  return (
    <div className="flex items-center justify-between rounded-lg border border-border bg-background/40 px-4 py-3 text-xs">
      <div className="flex gap-4">
        <span>
          <span className="font-mono text-primary">{ok}</span>{" "}
          <span className="text-muted-foreground">thành công</span>
        </span>
        <span>
          <span className="font-mono text-destructive">{err}</span>{" "}
          <span className="text-muted-foreground">lỗi</span>
        </span>
      </div>
      <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
        {total} dòng
      </span>
    </div>
  );
}

function ResultBox({
  title,
  value,
  copied,
  onCopy,
}: {
  title: string;
  value: string;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <div className="rounded-lg border border-border bg-background/40">
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
          {title}
        </span>
        <button
          onClick={onCopy}
          disabled={!value}
          className="inline-flex items-center gap-1 rounded-md border border-input bg-background/40 px-2 py-1 text-[11px] hover:bg-accent/20 disabled:opacity-50"
        >
          {copied ? <CheckCheck className="size-3" /> : <Clipboard className="size-3" />}
          {copied ? "Đã copy" : "Copy"}
        </button>
      </div>
      <textarea
        readOnly
        value={value}
        className="h-32 w-full resize-y bg-transparent p-3 font-mono text-xs outline-none"
      />
    </div>
  );
}
