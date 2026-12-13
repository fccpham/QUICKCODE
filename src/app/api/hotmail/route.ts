import { NextResponse } from "next/server";
import { processHotmailLines } from "@/lib/hotmail.server";

export const runtime = "nodejs";
export const preferredRegion = ["sin1", "hnd1"];
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { lines?: unknown };
    if (!body || !Array.isArray(body.lines)) {
      return NextResponse.json(
        { error: "Dữ liệu đầu vào không hợp lệ (thiếu danh sách dòng)." },
        { status: 400 }
      );
    }

    const lines = body.lines.map((l) => (typeof l === "string" ? l : String(l ?? "")));
    const data = await processHotmailLines(lines);
    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Có lỗi xảy ra khi đọc Hotmail/Outlook",
      },
      { status: 500 }
    );
  }
}
