import { NextResponse } from "next/server";
import { gate, saveConfig, StudioError } from "@/lib/studio";

export const dynamic = "force-dynamic";
const fail = (e: unknown) => NextResponse.json({ error: e instanceof Error ? e.message : "Request failed" }, { status: e instanceof StudioError ? e.status : 500, headers: { "cache-control": "no-store" } });

export async function POST(req: Request) {
  try {
    gate(req);
    const text = await req.text();
    if (text.length > 4096) throw new StudioError("Request too large.", 413);
    let body: Record<string, unknown> = {};
    try { body = text ? JSON.parse(text) : {}; } catch { throw new StudioError("Bad request."); }
    return NextResponse.json({ config: saveConfig(body) }, { headers: { "cache-control": "no-store" } });
  } catch (e) { return fail(e); }
}
