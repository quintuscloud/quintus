// Offline anti-phishing calldata decoder. Pure function: no network, no RPC.
import { decodeFunctionData, formatUnits, toFunctionSelector, getAddress, isAddress, isHex, maxUint256, parseAbi, type Hex } from "viem";

export const KNOWN_TOKENS: Record<string, { symbol: string; decimals: number }> = {
  "0x5fc5360d0400a0fd4f2af552add042d716f1d168": { symbol: "USDG", decimals: 6 }, // Robinhood Chain 4663
};

const ABI = parseAbi([
  "function transfer(address to, uint256 amount)",
  "function approve(address spender, uint256 amount)",
  "function transferFrom(address from, address to, uint256 amount)",
  "function increaseAllowance(address spender, uint256 addedValue)",
  "function permit(address owner, address spender, uint256 value, uint256 deadline, uint8 v, bytes32 r, bytes32 s)",
  "function setApprovalForAll(address operator, bool approved)",
  "function safeTransferFrom(address from, address to, uint256 tokenId)",
  "function safeTransferFrom(address from, address to, uint256 id, uint256 amount, bytes data)",
  "function deposit()",
  "function withdraw(uint256 amount)",
  "function swapExactTokensForTokens(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline)",
  "function swapExactETHForTokens(uint256 amountOutMin, address[] path, address to, uint256 deadline)",
  "function swapExactTokensForETH(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline)",
  "struct ExactInputSingleParams { address tokenIn; address tokenOut; uint24 fee; address recipient; uint256 deadline; uint256 amountIn; uint256 amountOutMinimum; uint160 sqrtPriceLimitX96; }",
  "function exactInputSingle(ExactInputSingleParams params)",
  "function multicall(bytes[] data)",
  "function multicall(uint256 deadline, bytes[] data)",
  "function execute(bytes commands, bytes[] inputs, uint256 deadline)",
  "function execute(bytes commands, bytes[] inputs)",
  "function approve(address token, address spender, uint160 amount, uint48 expiration)",
]);

// Uniswap Universal Router command bytes (low 6 bits). Source: Universal Router Commands.sol.
const UR: Record<number, string> = {
  0x00: "V3 swap exact in", 0x01: "V3 swap exact out", 0x02: "Permit2 transferFrom", 0x03: "Permit2 permit batch",
  0x04: "Sweep", 0x05: "Transfer", 0x06: "Pay portion", 0x08: "V2 swap exact in", 0x09: "V2 swap exact out",
  0x0a: "Permit2 permit", 0x0b: "Wrap ETH", 0x0c: "Unwrap WETH", 0x0d: "Permit2 transferFrom batch",
  0x0e: "Balance check", 0x10: "V4 swap", 0x11: "V3 position call", 0x12: "V4 initialize pool", 0x13: "V4 position call",
};
const MAX160 = (1n << 160n) - 1n;

export type Severity = "info" | "warn" | "danger";
export type Finding = { severity: Severity; text: string };
export type Decoded = {
  ok: boolean;
  selector: Hex | null;
  fn: string | null;
  args: { name: string; value: string }[];
  intent: string[];
  findings: Finding[];
  inner?: Decoded[];
};

const tok = (addr?: string) => (addr ? KNOWN_TOKENS[addr.toLowerCase()] : undefined);
const amt = (v: bigint, token?: string) => {
  const t = tok(token);
  if (v === maxUint256) return `UNLIMITED${t ? " " + t.symbol : ""}`;
  return t ? `${Number(formatUnits(v, t.decimals)).toLocaleString("en-US", { maximumFractionDigits: 6 })} ${t.symbol}` : `${v.toString()} base units`;
};
const label = (a: string) => { const t = tok(a); return t ? `${t.symbol} (${short(a)})` : short(a); };
const when = (secs: bigint | number, full = false) => {
  const ms = Number(secs) * 1000;
  if (!Number.isFinite(ms) || ms > 8.64e15) return "never (no expiry)";
  const iso = new Date(ms).toISOString();
  return full ? iso.replace("T", " ").slice(0, 16) + " UTC" : iso.slice(0, 10);
};
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const show = (v: unknown): string =>
  typeof v === "bigint" ? v.toString() : Array.isArray(v) ? `[${v.map(show).join(", ")}]` : v && typeof v === "object" ? JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x)) : String(v);

export function decodeCalldata(input: { data: string; to?: string; value?: string; from?: string }, depth = 0): Decoded {
  try { return decodeInner(input, depth); }
  catch (e) { return { ok: false, selector: null, fn: null, args: [], intent: [], findings: [{ severity: "danger", text: `Decoder error (${e instanceof Error ? e.message : "unknown"}). Do not sign until you can read this transaction.` }] }; }
}

function decodeInner(input: { data: string; to?: string; value?: string; from?: string }, depth: number): Decoded {
  const data = input.data.trim().replace(/\s+/g, "");
  const out: Decoded = { ok: false, selector: null, fn: null, args: [], intent: [], findings: [] };
  const to = input.to && isAddress(input.to) ? getAddress(input.to) : undefined;
  const from = input.from && isAddress(input.from) ? input.from.toLowerCase() : undefined;
  let value = 0n;
  try { value = input.value ? BigInt(input.value) : 0n; } catch { out.findings.push({ severity: "warn", text: "Value is not an integer (wei); ignored." }); }

  if (data === "" || data === "0x") {
    out.ok = true;
    out.intent.push(value > 0n ? `Send ${formatUnits(value, 18)} native ETH to ${to ? short(to) : "an unknown address"}` : "Empty call with no value");
    return out;
  }
  if (!isHex(data) || data.length < 10 || (data.length - 2) % 2) {
    out.findings.push({ severity: "danger", text: "Not valid hex calldata. Do not sign." });
    return out;
  }
  out.selector = data.slice(0, 10) as Hex;
  let d: ReturnType<typeof decodeFunctionData<typeof ABI>>;
  try { d = decodeFunctionData({ abi: ABI, data: data as Hex }); }
  catch {
    const known = ABI.some((x) => x.type === "function" && toFunctionSelector(x) === out.selector);
    out.findings.push({ severity: "danger", text: known ? `Selector ${out.selector} is a known function, but its arguments are malformed or truncated. Do not sign.` : `Unknown function selector ${out.selector}. The decoder cannot show what this does — do not blind-sign it.` });
    return out;
  }
  out.ok = true;
  out.fn = d.functionName;
  const item = ABI.find((x) => x.type === "function" && x.name === d.functionName && x.inputs.length === (d.args?.length ?? 0)) as { inputs: readonly { name?: string }[] } | undefined;
  (d.args ?? []).forEach((v, i) => out.args.push({ name: item?.inputs[i]?.name ?? `arg${i}`, value: show(v) }));
  const a = (d.args ?? []) as readonly any[];
  const recipientCheck = (r: string) => { if (from && r.toLowerCase() !== from) out.findings.push({ severity: "danger", text: `Output goes to ${short(r)}, not to your address. Common phishing pattern.` }); };

  switch (d.functionName) {
    case "transfer":
      out.intent.push(`−${amt(a[1], to)} from you → ${short(a[0])}`);
      if (!tok(to)) out.findings.push({ severity: "info", text: `Token ${to ? short(to) : "(no 'to' given)"} is not in the known list; amount shown in base units.` });
      break;
    case "approve":
      if (a.length === 4) { // Permit2 approve(token, spender, amount, expiration)
        out.fn = "Permit2.approve";
        out.intent.push(`Permit2: allow ${short(a[1])} to spend ${a[2] === MAX160 ? "UNLIMITED" : amt(a[2], a[0])} of ${label(a[0])} until ${when(a[3])}`);
        if (a[2] === MAX160) out.findings.push({ severity: "danger", text: "Unlimited Permit2 allowance. Approve an exact amount instead." });
        else out.findings.push({ severity: "warn", text: "Permit2 allowance stays valid until the expiration date. Check the spender." });
        break;
      }
    // fallthrough
    case "increaseAllowance":
      out.intent.push(`Allow ${short(a[0])} to spend ${amt(a[1], to)}${to && !tok(to) ? ` of token ${short(to)}` : ""}`);
      if (a[1] === maxUint256) out.findings.push({ severity: "danger", text: "Unlimited approval. The spender can take every token of this type you hold, now or later. Approve an exact amount instead." });
      else if (a[1] > 0n) out.findings.push({ severity: "warn", text: "Approval grants spending rights until revoked. Check the spender address." });
      break;
    case "permit":
      out.intent.push(`Signature-based approval: ${short(a[1])} may spend ${amt(a[2], to)} until ${when(a[3])}`);
      if (a[2] === maxUint256) out.findings.push({ severity: "danger", text: "Unlimited permit. Same risk as an unlimited approval, granted by signature." });
      break;
    case "transferFrom":
      out.intent.push(`Move ${amt(a[2], to)} from ${short(a[0])} → ${short(a[1])}`);
      if (from && a[0].toLowerCase() === from && a[1].toLowerCase() !== from) out.findings.push({ severity: "warn", text: "Pulls tokens out of your address to someone else." });
      break;
    case "setApprovalForAll":
      out.intent.push(`${a[1] ? "GRANT" : "Revoke"} control of ALL NFTs in ${to ? short(to) : "this collection"} ${a[1] ? "to" : "from"} ${short(a[0])}`);
      if (a[1]) out.findings.push({ severity: "danger", text: "setApprovalForAll(true) hands over every NFT in the collection. Classic drainer call." });
      break;
    case "safeTransferFrom":
      out.intent.push(`Transfer NFT/1155 id ${show(a[2])} from ${short(a[0])} → ${short(a[1])}`);
      break;
    case "deposit": out.intent.push(`Wrap ${formatUnits(value, 18)} native ETH`); break;
    case "withdraw": out.intent.push(`Unwrap / withdraw ${a[0].toString()} base units`); break;
    case "swapExactTokensForTokens":
    case "swapExactTokensForETH": {
      const path = a[2] as string[];
      out.intent.push(`Swap −${amt(a[0], path[0])} → at least ${amt(a[1], path[path.length - 1])}`, `Recipient ${short(a[3])} · route ${path.map(label).join(" → ")}`);
      if (a[1] === 0n) out.findings.push({ severity: "warn", text: "Minimum output is 0 — no slippage protection (sandwich risk)." });
      recipientCheck(a[3]);
      break;
    }
    case "swapExactETHForTokens": {
      const path = a[1] as string[];
      out.intent.push(`Swap −${formatUnits(value, 18)} ETH → at least ${amt(a[0], path[path.length - 1])}`, `Recipient ${short(a[2])}`);
      if (a[0] === 0n) out.findings.push({ severity: "warn", text: "Minimum output is 0 — no slippage protection." });
      recipientCheck(a[2]);
      break;
    }
    case "exactInputSingle": {
      const p = a[0];
      out.intent.push(`Swap −${amt(p.amountIn, p.tokenIn)} → at least ${amt(p.amountOutMinimum, p.tokenOut)}`, `Recipient ${short(p.recipient)}`);
      if (p.amountOutMinimum === 0n) out.findings.push({ severity: "warn", text: "Minimum output is 0 — no slippage protection." });
      recipientCheck(p.recipient);
      break;
    }
    case "execute": {
      const cmds = (a[0] as string).slice(2).match(/../g) ?? [];
      const names = cmds.map((h) => { const n = parseInt(h, 16); return (UR[n & 0x3f] ?? `command 0x${(n & 0x3f).toString(16)}`) + (n & 0x80 ? " (may revert)" : ""); });
      out.fn = "UniversalRouter.execute";
      out.intent.push(`Uniswap Universal Router: ${names.join(" → ")}`);
      if (a.length === 3) out.intent.push(`Deadline ${when(a[2], true)}`);
      if (names.some((n) => n.startsWith("Permit2 permit"))) out.findings.push({ severity: "warn", text: "Includes a Permit2 signature approval. Check the amount and spender in your wallet's signing prompt." });
      if (names.some((n) => n.startsWith("Transfer") || n.startsWith("Sweep") || n.startsWith("Pay portion"))) out.findings.push({ severity: "warn", text: "Includes a token transfer/sweep step. Make sure the recipient is you." });
      out.findings.push({ severity: "info", text: "Router step names are decoded; per-step amounts are not shown yet. Compare with your wallet's simulation." });
      break;
    }
    case "multicall": {
      const calls = (a.length === 2 ? a[1] : a[0]) as Hex[];
      out.intent.push(`Batch of ${calls.length} call(s) to ${to ? short(to) : "the target"}`);
      if (depth < 2) out.inner = calls.map((c) => decodeCalldata({ data: c, to: input.to, from: input.from }, depth + 1));
      out.inner?.forEach((x) => x.findings.forEach((f) => out.findings.push({ severity: f.severity, text: `Inner call: ${f.text}` })));
      break;
    }
  }
  if (value > 0n && !["deposit", "swapExactETHForTokens", "multicall"].includes(d.functionName)) out.findings.push({ severity: "warn", text: `Also sends ${formatUnits(value, 18)} native ETH with a ${d.functionName} call.` });
  if (!out.findings.length) out.findings.push({ severity: "info", text: "No risk pattern matched. Still confirm the addresses yourself." });
  return out;
}

export const SAMPLES: { label: string; to: string; data: string }[] = [
  { label: "USDG transfer", to: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168", data: "0xa9059cbb0000000000000000000000008a9424745056eb399fd19a0ec26a14316684e2740000000000000000000000000000000000000000000000000000000005f5e100" },
  { label: "Unlimited approve", to: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168", data: "0x095ea7b30000000000000000000000008a9424745056eb399fd19a0ec26a14316684e274ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff" },
  { label: "NFT drainer", to: "0x0000000000000000000000000000000000000abc", data: "0xa22cb4650000000000000000000000008a9424745056eb399fd19a0ec26a14316684e2740000000000000000000000000000000000000000000000000000000000000001" },
];
