// Quantum exposure scanner (server side). Reads public chain state only.
// EVM: an EOA reveals its secp256k1 public key the first time it signs a
// transaction, so nonce > 0 means the key is recoverable from chain history.
// Bitcoin: Taproot outputs carry the (tweaked) public key in the address;
// other script types reveal it when an output is spent.
import { getAddress, isAddress } from "viem";

export const EVM_CHAINS = [
  { id: 4663, name: "Robinhood Chain", rpc: "https://rpc.mainnet.chain.robinhood.com", explorer: "https://robinhoodchain.blockscout.com/address/" },
  { id: 1, name: "Ethereum", rpc: "https://ethereum-rpc.publicnode.com", explorer: "https://etherscan.io/address/" },
  { id: 8453, name: "Base", rpc: "https://mainnet.base.org", explorer: "https://basescan.org/address/" },
  { id: 42161, name: "Arbitrum One", rpc: "https://arb1.arbitrum.io/rpc", explorer: "https://arbiscan.io/address/" },
] as const;

export type ChainResult = {
  chain: string; chainId: number; explorer: string;
  ok: boolean; error?: string;
  nonce?: number; balanceWei?: string; kind?: "eoa" | "eoa-7702" | "contract";
  exposed?: boolean;
};
export type Verdict = "exposed" | "not-seen" | "contract" | "unknown";
export type ScanResult =
  | { type: "evm"; address: string; verdict: Verdict; chains: ChainResult[]; notes: string[]; checkedAt: string }
  | { type: "btc"; address: string; verdict: Verdict; script: string; txCount: number; spentOutputs: number; balanceSat: number; source: string; notes: string[]; checkedAt: string };

async function rpc(url: string, method: string, params: unknown[]) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(7000), cache: "no-store" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  if (j.error) throw new Error(j.error.message ?? "RPC error");
  return j.result as string;
}

async function scanChain(c: (typeof EVM_CHAINS)[number], addr: string): Promise<ChainResult> {
  const base = { chain: c.name, chainId: c.id, explorer: c.explorer + addr };
  try {
    const [n, b, code] = await Promise.all([rpc(c.rpc, "eth_getTransactionCount", [addr, "latest"]), rpc(c.rpc, "eth_getBalance", [addr, "latest"]), rpc(c.rpc, "eth_getCode", [addr, "latest"])]);
    const nonce = Number(BigInt(n));
    const kind = code === "0x" ? "eoa" : code.toLowerCase().startsWith("0xef0100") ? "eoa-7702" : "contract";
    return { ...base, ok: true, nonce, balanceWei: BigInt(b).toString(), kind, exposed: kind !== "contract" && nonce > 0 };
  } catch (e) {
    return { ...base, ok: false, error: e instanceof Error ? e.message : "failed" };
  }
}

export async function scanEvm(input: string): Promise<ScanResult> {
  const address = getAddress(input);
  const chains = await Promise.all(EVM_CHAINS.map((c) => scanChain(c, address)));
  const okc = chains.filter((c) => c.ok);
  const notes: string[] = [];
  let verdict: Verdict;
  if (!okc.length) verdict = "unknown";
  else if (okc.some((c) => c.exposed)) verdict = "exposed";
  else if (okc.some((c) => c.kind === "contract")) verdict = "contract";
  else verdict = "not-seen";
  if (verdict === "exposed") notes.push("This address has signed at least one transaction, so its ECDSA public key can be recovered from public chain data. A future quantum computer running Shor's algorithm could derive the private key from it.", "Move long-term holdings to a fresh key, or to a post-quantum vault once one is deployed.");
  if (verdict === "not-seen") notes.push("No outgoing transaction was found on the chains checked. The public key may still be exposed by off-chain signatures (permits, logins, messages) or activity on other chains.");
  if (verdict === "contract") notes.push(`This is a contract on ${okc.filter((c) => c.kind === "contract").map((c) => c.chain).join(", ")}, which has no private key of its own. Its safety depends on the keys that control it (owners, signers).`);
  if (okc.some((c) => c.kind === "eoa-7702")) notes.push("EIP-7702 delegation detected: the account runs contract code but the original ECDSA key can still sign for it.");
  if (chains.some((c) => !c.ok)) notes.push("Some chains did not answer; the verdict covers only the chains that did.");
  return { type: "evm", address, verdict, chains, notes, checkedAt: new Date().toISOString() };
}

const BTC_RE = /^(bc1[02-9ac-hj-np-z]{11,71}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/;
const btcScript = (a: string) => (a.startsWith("bc1p") ? "P2TR (Taproot)" : a.startsWith("bc1q") ? (a.length > 50 ? "P2WSH" : "P2WPKH") : a.startsWith("3") ? "P2SH" : "P2PKH");

export async function scanBtc(address: string): Promise<ScanResult> {
  let j: any, source = "";
  for (const host of ["https://blockstream.info/api", "https://mempool.space/api"]) {
    try {
      const r = await fetch(`${host}/address/${address}`, { signal: AbortSignal.timeout(7000), cache: "no-store" });
      if (r.ok) { j = await r.json(); source = new URL(host).host; break; }
    } catch { /* try next */ }
  }
  const script = btcScript(address);
  const checkedAt = new Date().toISOString();
  if (!j) return { type: "btc", address, verdict: "unknown", script, txCount: 0, spentOutputs: 0, balanceSat: 0, source: "none", notes: ["Bitcoin data sources did not answer. Try again later."], checkedAt };
  const cs = j.chain_stats;
  const spentOutputs = cs.spent_txo_count as number;
  const balanceSat = (cs.funded_txo_sum - cs.spent_txo_sum) as number;
  const taproot = script.startsWith("P2TR");
  const exposed = taproot ? cs.tx_count > 0 : spentOutputs > 0;
  const notes: string[] = [];
  if (taproot) notes.push("Taproot addresses encode the public key directly, so any coins received are exposed by design.");
  else if (exposed) notes.push("Coins have been spent from this address, which revealed its public key. Any balance still here is reachable by a quantum attacker.");
  else notes.push("Nothing has been spent from this address, so only its hash is public. Spend from it once and the key becomes visible.");
  if (exposed && balanceSat > 0) notes.push("This address still holds a balance while its key is exposed (address reuse). Move it to a fresh address.");
  return { type: "btc", address, verdict: exposed ? "exposed" : cs.tx_count ? "not-seen" : "not-seen", script, txCount: cs.tx_count, spentOutputs, balanceSat, source, notes, checkedAt };
}

export function detect(input: string): "evm" | "btc" | null {
  const s = input.trim();
  if (isAddress(s, { strict: false })) return "evm";
  if (BTC_RE.test(s)) return "btc";
  return null;
}
