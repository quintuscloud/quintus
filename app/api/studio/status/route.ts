import { NextResponse } from "next/server";
import { gate, status, StudioError } from "@/lib/studio";

export const dynamic = "force-dynamic";
const fail = (e: unknown) => NextResponse.json({ error: e instanceof Error ? e.message : "Request failed" }, { status: e instanceof StudioError ? e.status : 500, headers: { "cache-control": "no-store" } });

export async function GET(req: Request) {
  try { gate(req); return NextResponse.json(await status(), { headers: { "cache-control": "no-store" } }); } catch (e) { return fail(e); }
}
