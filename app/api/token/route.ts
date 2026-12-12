import { NextResponse } from "next/server";
import { publicView } from "@/lib/studio";

export const dynamic = "force-dynamic";

// Public and read-only: what the top bar shows (the CA once the owner sets it in /studio, the links, the burn tracker).
export async function GET() {
  return NextResponse.json(await publicView(), { headers: { "cache-control": "public, max-age=20" } });
}
