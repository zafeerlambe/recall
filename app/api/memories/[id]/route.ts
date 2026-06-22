import { NextRequest, NextResponse } from "next/server";
import { editMemory, deleteMemory } from "../../../../lib/store";

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const body = await req.json().catch(() => null);
  const value = body?.value;

  if (typeof value !== "string" || !value) {
    return NextResponse.json({ error: "value is required" }, { status: 400 });
  }

  const updated = editMemory(params.id, value, Date.now());
  if (!updated) {
    return NextResponse.json({ error: "memory not found" }, { status: 404 });
  }

  return NextResponse.json(updated);
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const ok = deleteMemory(params.id);
  if (!ok) {
    return NextResponse.json({ error: "memory not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
