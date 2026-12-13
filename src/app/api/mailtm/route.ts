import { NextResponse } from "next/server";
import { getMailtmCodeBulk } from "@/lib/mailtm.server";

export const runtime = "nodejs";
export const preferredRegion = ["sin1", "hnd1"];
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      tokens?: unknown;
      filter?: unknown;
    };

    if (!body || !Array.isArray(body.tokens)) {
      return NextResponse.json(
        { error: "Dữ liệu đầu vào không hợp lệ (thiếu danh sách token)." },
        { status: 400 }
      );
    }

    if (body.tokens.length > 100) {
      return NextResponse.json(
        { error: "Tối đa 100 dòng mỗi lần đọc." },
        { status: 400 }
      );
    }

    const tokens = body.tokens.map((t) =>
      typeof t === "string" ? t : t == null ? "" : String(t)
    );
    const filter = typeof body.filter === "string" ? body.filter : "";

    const results = await getMailtmCodeBulk(tokens, filter);
    return NextResponse.json({ results });
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Có lỗi xảy ra khi đọc Mail.tm",
      },
      { status: 500 }
    );
  }
}
