// Quintus studio: the owner's settings for what the top bar shows (the $QNTS contract address, buy link, X / GitHub / npm links)
// and a read-only burn tracker. Server only. Nothing here holds a wallet key or sends a transaction.
// Data lives in QUINTUS_DATA (/opt/quintus/data on the server, ./.data locally): token.json and secrets.json (0600).
// The studio key is generated once into secrets.json; the owner reads it over ssh. It is never sent to the browser by the server.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createPublicClient, getAddress, http, isAddress, formatUnits, parseAbi } from "viem";

const DIR = path.resolve(/*turbopackIgnore: true*/ process.env.QUINTUS_DATA || ".data");
const read = <T,>(f: string, d: T): T => { try { return JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ path.join(DIR, f), "utf8")); } catch { return d; } };
function write(f: string, v: unknown) {
  fs.mkdirSync(/*turbopackIgnore: true*/ DIR, { recursive: true, mode: 0o700 });
  const p = path.join(/*turbopackIgnore: true*/ DIR, f), tmp = `${p}.${process.pid}.tmp`;
  fs.writeFileSync(/*turbopackIgnore: true*/ tmp, JSON.stringify(v, null, 1), { mode: 0o600 }); fs.renameSync(/*turbopackIgnore: true*/ tmp, p);
}

let KEY = "";
function studioKey() {
  if (KEY) return KEY;
  if (process.env.STUDIO_KEY) return (KEY = process.env.STUDIO_KEY.trim());
  const s = read<{ studioKey?: string }>("secrets.json", {});
  if (!s.studioKey) { s.studioKey = crypto.randomBytes(24).toString("hex"); write("secrets.json", s); }
  return (KEY = s.studioKey);
}

// ---------- the gate: 10 wrong keys lock an address out for 10 minutes ----------
const misses = new Map<string, number[]>();
const digest = (x: string) => crypto.createHash("sha256").update(x).digest();
export class StudioError extends Error { constructor(msg: string, public status = 400) { super(msg); } }
export function gate(req: Request) {
  const origin = req.headers.get("origin");
  if (origin && origin !== "https://quintus.cloud" && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) throw new StudioError("Forbidden.", 403);
  const who = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local", now = Date.now();
  const m = (misses.get(who) ?? []).filter((t) => now - t < 600_000);
  if (m.length >= 10) throw new StudioError("Too many wrong keys. Wait 10 minutes.", 429);
  if (!crypto.timingSafeEqual(digest(req.headers.get("x-studio-key") || ""), digest(studioKey()))) {
    misses.set(who, [...m, now]); if (misses.size > 5000) misses.clear();
    throw new StudioError("Wrong studio key.", 401);
  }
}

// ---------- settings ----------
export type TokenConfig = { ca: string; symbol: string; buy: string; chart: string; x: string; github: string; npm: string };
const DEFAULTS: TokenConfig = {
  ca: "", symbol: "QNTS", buy: "", chart: "",
  x: "https://x.com/quintusvault", github: "https://github.com/quintuscloud/quintus", npm: "https://www.npmjs.com/package/quintus-cli",
};
export const config = (): TokenConfig => ({ ...DEFAULTS, ...read<Partial<TokenConfig>>("token.json", {}) });
const link = (v: unknown, label: string) => {
  const s = String(v ?? "").trim();
  if (s && !/^https:\/\/[^\s"'<>]{4,300}$/.test(s)) throw new StudioError(`${label}: an https:// address, or leave it empty to hide it.`);
  return s;
};
export function saveConfig(b: Partial<Record<keyof TokenConfig, unknown>>) {
  const out = config();
  if (b.ca !== undefined) {
    const c = String(b.ca).trim();
    if (c && !isAddress(c)) throw new StudioError("That is not a contract address (0x followed by 40 hex characters).");
    out.ca = c ? getAddress(c) : "";
  }
  if (b.symbol !== undefined) {
    const s = String(b.symbol).trim().replace(/^\$/, "").toUpperCase();
    if (!/^[A-Z0-9]{1,12}$/.test(s)) throw new StudioError("Ticker: 1 to 12 letters or digits.");
    out.symbol = s;
  }
  for (const [k, label] of [["buy", "Buy link"], ["chart", "Chart link"], ["x", "X link"], ["github", "GitHub link"], ["npm", "npm link"]] as const)
    if (b[k] !== undefined) out[k] = link(b[k], label);
  write("token.json", out); cache = null;
  return out;
}

// ---------- chain reads (Robinhood Chain), read-only ----------
export const EXPLORER = "https://robinhoodchain.blockscout.com";
const DEAD = "0x000000000000000000000000000000000000dEaD";
const client = createPublicClient({ transport: http(process.env.QUINTUS_RPC || "https://rpc.mainnet.chain.robinhood.com", { timeout: 8000 }) });
const ERC20 = parseAbi(["function balanceOf(address) view returns (uint256)", "function totalSupply() view returns (uint256)", "function decimals() view returns (uint8)"]);
async function burnView(ca: `0x${string}`) {
  const [dead, supply, dec] = await Promise.all([
    client.readContract({ address: ca, abi: ERC20, functionName: "balanceOf", args: [DEAD] }),
    client.readContract({ address: ca, abi: ERC20, functionName: "totalSupply" }),
    client.readContract({ address: ca, abi: ERC20, functionName: "decimals" }).catch(() => 18),
  ]);
  const d = Number(dec);
  return { dead: formatUnits(dead, d), supply: formatUnits(supply, d), pct: supply > 0n ? Number((dead * 1_000_000n) / supply) / 10_000 : 0, deadUrl: `${EXPLORER}/token/${ca}?tab=holders` };
}

// npm shows in the top bar only once the package exists on the registry, so the link never 404s
let npmCache = { at: 0, ok: false };
async function npmLive(url: string) {
  const name = url.match(/npmjs\.com\/package\/((?:@[^/]+\/)?[^/?#]+)/)?.[1];
  if (!name) return !!url;
  if (Date.now() - npmCache.at < 600_000) return npmCache.ok;
  try { const r = await fetch(`https://registry.npmjs.org/${name}`, { signal: AbortSignal.timeout(5000), cache: "no-store" }); npmCache = { at: Date.now(), ok: r.ok }; }
  catch { npmCache = { at: Date.now(), ok: npmCache.ok }; }
  return npmCache.ok;
}

export type PublicToken = {
  live: boolean; ca: string | null; symbol: string; buy: string | null; chart: string | null; explorer: string;
  links: { x: string | null; github: string | null; npm: string | null };
  burn: { dead: string; supply: string; pct: number; deadUrl: string } | null;
};
let cache: { at: number; v: PublicToken } | null = null, lastBurn: { ca: string; v: PublicToken["burn"] } | null = null;
export async function publicView(): Promise<PublicToken> {
  if (cache && Date.now() - cache.at < 30_000) return cache.v;
  studioKey();   // the first request creates the studio key on the server, so the owner can read it right after deploy
  const c = config();
  let burn: PublicToken["burn"] = null;
  if (c.ca) {
    try { burn = await burnView(c.ca as `0x${string}`); lastBurn = { ca: c.ca, v: burn }; }
    catch { if (lastBurn?.ca === c.ca) burn = lastBurn.v; }   // a busy RPC keeps the last read instead of nothing
  }
  const v: PublicToken = {
    live: !!c.ca, ca: c.ca || null, symbol: c.symbol, buy: c.ca && c.buy ? c.buy : null, chart: c.ca && c.chart ? c.chart : null, explorer: EXPLORER,
    links: { x: c.x || null, github: c.github || null, npm: c.npm && (await npmLive(c.npm)) ? c.npm : null },
    burn,
  };
  cache = { at: Date.now(), v }; return v;
}
export async function status() {
  return { config: config(), public: await publicView(), npmPublished: await npmLive(config().npm), dataDir: DIR };
}
