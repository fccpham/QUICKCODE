import { NextResponse } from "next/server";
import { getMailtmCodeBulk } from "@/lib/mailtm.server";
import type { MailtmLineInput } from "@/lib/token-lines";

export const runtime = "nodejs";
export const preferredRegion = ["sin1", "hnd1"];
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      items?: unknown;
      tokens?: unknown;
      filter?: unknown;
      proxy?: unknown;
    };

    let items: MailtmLineInput[] = [];

    if (body && Array.isArray(body.items)) {
      items = body.items.map((raw) => {
        if (raw && typeof raw === "object") {
          const obj = raw as Record<string, unknown>;
          return {
            token: typeof obj.token === "string" ? obj.token : "",
            address: typeof obj.address === "string" ? obj.address : undefined,
            password:
              typeof obj.password === "string" ? obj.password : undefined,
          };
        }
        return { token: typeof raw === "string" ? raw : "" };
      });
    } else if (body && Array.isArray(body.tokens)) {
      items = body.tokens.map((t) => ({
        token: typeof t === "string" ? t : t == null ? "" : String(t),
      }));
    } else {
      return NextResponse.json(
        { error: "Dữ liệu đầu vào không hợp lệ (thiếu danh sách token)." },
        { status: 400 }
      );
    }

    if (items.length > 100) {
      return NextResponse.json(
        { error: "Tối đa 100 dòng mỗi lần đọc." },
        { status: 400 }
      );
    }

    const filter = typeof body.filter === "string" ? body.filter : "";
    const proxy = typeof body.proxy === "string" ? body.proxy : "";

    const results = await getMailtmCodeBulk(items, filter, proxy);
    return NextResponse.json({ results });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Có lỗi xảy ra khi đọc Mail.tm",
      },
      { status: 500 }
    );
  }
}
