import { NextRequest, NextResponse } from "next/server";
import { listMemories } from "../../../lib/store";

export async function GET(req: NextRequest) {
  const userId = req.nextUrl.searchParams.get("user_id");

  if (!userId) {
    return NextResponse.json({ error: "user_id query param is required" }, { status: 400 });
  }

  return NextResponse.json(listMemories(userId));
}
