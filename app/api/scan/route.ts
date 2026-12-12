import { NextResponse } from "next/server";
import { detect, scanBtc, scanEvm } from "@/lib/engine/scanner";

export const dynamic = "force-dynamic";

// Simple per-IP limit so nobody can burn the public RPCs (and get this server's IP banned).
const WINDOW_MS = 60_000, MAX_PER_WINDOW = 20;
const hits = new Map<string, number[]>();
function limited(ip: string) {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now); hits.set(ip, recent);
  if (hits.size > 5000) for (const [k, v] of hits) if (now - v[v.length - 1] > WINDOW_MS) hits.delete(k);
  return recent.length > MAX_PER_WINDOW;
}

export async function GET(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  if (limited(ip)) return NextResponse.json({ error: "Too many scans from your connection. Wait a minute and try again." }, { status: 429, headers: { "retry-after": "60" } });
  const address = new URL(req.url).searchParams.get("address")?.trim() ?? "";
  const kind = detect(address);
  if (!kind) return NextResponse.json({ error: "Enter an EVM address (0x…, 40 hex characters) or a Bitcoin address (1…, 3… or bc1…)." }, { status: 400 });
  const result = kind === "evm" ? await scanEvm(address) : await scanBtc(address);
  return NextResponse.json(result, { headers: { "cache-control": "no-store" } });
}
