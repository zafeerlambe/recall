import { NextRequest, NextResponse } from "next/server";
import { handleMessage } from "../../../lib/handleMessage";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const userId = body?.user_id;
  const text = body?.text;

  if (typeof userId !== "string" || !userId || typeof text !== "string" || !text) {
    return NextResponse.json({ error: "user_id and text are required" }, { status: 400 });
  }

  const { reply, used_memory_ids } = handleMessage(userId, text);
  return NextResponse.json({ reply, used_memory_ids });
}
