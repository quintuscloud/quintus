// quintus-cli: the Quintus Phase 01 engine on the command line.
//   quintus scan <address>                 live public-key exposure check (EVM x4 chains, Bitcoin)
//   quintus decode <calldata> [--to a] [--value wei] [--from a]
//   quintus verify <signed.json>           check a file exported from quintus.cloud
//   quintus keygen [--passphrase w]        new 24-word phrase + ML-DSA-65 / SLH-DSA commitments (offline)
//   quintus derive [--passphrase w]        read a phrase from stdin, print its commitments (offline)
import fs from "node:fs";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { hexToBytes, isHex, type Hex } from "viem";
import { deriveVault, intentDigest, isValidPhrase, newPhrase, wipe } from "./engine/keys.js";
import { decodeCalldata } from "./engine/decoder.js";
import { detect, scanBtc, scanEvm } from "./engine/scanner.js";

const VERSION = "0.1.0";
const c = process.stdout.isTTY ? { r: "\x1b[31m", y: "\x1b[33m", g: "\x1b[32m", d: "\x1b[2m", b: "\x1b[1m", x: "\x1b[0m" } : { r: "", y: "", g: "", d: "", b: "", x: "" };
const flag = (args: string[], name: string) => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const die = (m: string): never => { console.error(`${c.r}error${c.x} ${m}`); process.exit(1); };
const HELP = `quintus ${VERSION} · post-quantum tools for Robinhood Chain · https://quintus.cloud

  quintus scan <address>                    is this address's public key already on-chain? (EVM: Robinhood, Ethereum, Base, Arbitrum · Bitcoin)
  quintus decode <calldata> [--to <addr>] [--value <wei>] [--from <your addr>]
  quintus verify <signed.json>              verify an ML-DSA-65 signed intent exported from quintus.cloud
  quintus keygen [--passphrase <25th word>] new 24-word phrase and its post-quantum key commitments
  quintus derive [--passphrase <25th word>] read an existing phrase from stdin, print its commitments

  Add --json for machine-readable output. keygen/derive never touch the network.`;

async function main() {
  const args = process.argv.slice(2);
  const json = args.includes("--json"); if (json) args.splice(args.indexOf("--json"), 1);
  const cmd = args.shift();
  const out = (o: unknown, human: () => void) => (json ? console.log(JSON.stringify(o, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2)) : human());

  switch (cmd) {
    case "scan": {
      const a = args[0] ?? die("usage: quintus scan <address>");
      const kind = detect(a) ?? die("not an EVM (0x…) or Bitcoin (1…, 3…, bc1…) address");
      const r = kind === "evm" ? await scanEvm(a) : await scanBtc(a);
      return out(r, () => {
        const col = r.verdict === "exposed" ? c.y : r.verdict === "unknown" ? c.r : c.g;
        console.log(`${c.b}${r.address}${c.x}\nverdict  ${col}${r.verdict.toUpperCase()}${c.x}`);
        if (r.type === "evm") for (const ch of r.chains) console.log(`  ${ch.chain.padEnd(16)} ${ch.ok ? `${ch.exposed ? c.y + "exposed" : ch.kind === "contract" ? c.g + "contract" : c.g + "clean"}${c.x}  nonce ${ch.nonce}${ch.kind === "eoa-7702" ? " · 7702" : ""}` : c.r + "no answer" + c.x}`);
        else console.log(`  script ${r.script} · ${r.txCount} txs · ${r.spentOutputs} spent outputs · ${(r.balanceSat / 1e8).toFixed(8)} BTC ${c.d}(${r.source})${c.x}`);
        for (const n of r.notes) console.log(`${c.d}· ${n}${c.x}`);
      });
    }
    case "decode": {
      const to = flag(args, "--to"), value = flag(args, "--value"), from = flag(args, "--from");
      const data = args[0] ?? die("usage: quintus decode <calldata> [--to a] [--value wei] [--from a]");
      const r = decodeCalldata({ data, to, value, from });
      process.exitCode = r.findings.some((f) => f.severity === "danger") ? 2 : 0;
      return out(r, () => {
        console.log(r.fn ? `${c.b}${r.fn}()${c.x}` : `${c.r}not decoded${c.x}`);
        for (const i of r.intent) console.log(`  ${i}`);
        for (const f of r.findings) console.log(`${f.severity === "danger" ? c.r + "DANGER" : f.severity === "warn" ? c.y + "WARN  " : c.g + "ok    "}${c.x} ${f.text}`);
      });
    }
    case "verify": {
      const file = args[0] ?? die("usage: quintus verify <signed.json>");
      let j: any; try { j = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { die(`cannot read ${file}: ${(e as Error).message}`); }
      if (j.format !== "quintus-signed-intent/v1") die(`unknown format ${j.format}`);
      for (const k of ["publicKey", "signature", "digest", "data"]) if (!isHex(j[k])) die(`${k} is not hex`);
      const digest = intentDigest({ chainId: Number(j.chainId), vault: j.vault, nonce: BigInt(j.nonce), policyVersion: BigInt(j.policyVersion), to: j.to, value: BigInt(j.value), data: j.data as Hex });
      const digestOk = digest === j.digest;
      const sigOk = ml_dsa65.verify(hexToBytes(j.signature), hexToBytes(digest), hexToBytes(j.publicKey), { context: new TextEncoder().encode(j.context) });
      const r = { digestMatches: digestOk, signatureValid: sigOk, chainId: j.chainId, to: j.to, value: j.value, signatureBytes: hexToBytes(j.signature).length };
      process.exitCode = digestOk && sigOk ? 0 : 1;
      return out(r, () => {
        console.log(`digest recomputed from the tx fields  ${digestOk ? c.g + "matches" : c.r + "DOES NOT MATCH"}${c.x}`);
        console.log(`ML-DSA-65 signature (${r.signatureBytes} B)    ${sigOk ? c.g + "valid" : c.r + "INVALID"}${c.x}`);
        const d = decodeCalldata({ data: j.data, to: j.to, value: j.value });
        if (d.intent.length) console.log(`${c.d}intent: ${d.intent.join(" · ")}${c.x}`);
      });
    }
    case "keygen":
    case "derive": {
      const pass = flag(args, "--passphrase") ?? "";
      let phrase: string;
      if (cmd === "keygen") phrase = newPhrase();
      else { phrase = fs.readFileSync(0, "utf8").trim(); if (!isValidPhrase(phrase)) die("stdin is not a valid 24-word BIP-39 phrase"); }
      const v = await deriveVault(phrase, pass);
      const r = { ...(cmd === "keygen" ? { phrase } : {}), passphraseSet: !!pass, fingerprint: v.fingerprint, mlDsa65Commitment: v.mlCommitment, slhDsaCommitment: v.slhCommitment, mlDsa65PublicKeyBytes: v.mlPublicKey.length };
      wipe(v);
      return out(r, () => {
        if (cmd === "keygen") { console.log(`${c.y}Write these 24 words on paper. Anyone who sees them controls the vault.${c.x}\n`); phrase.split(" ").forEach((w, i) => process.stdout.write(`${String(i + 1).padStart(2, "0")} ${w.padEnd(10)}${(i + 1) % 6 ? " " : "\n"}`)); console.log(""); }
        console.log(`fingerprint   ${c.b}${v.fingerprint}${c.x}${pass ? "  (25th word set)" : ""}\nML-DSA-65     ${v.mlCommitment}\nSLH-DSA-128s  ${v.slhCommitment}`);
      });
    }
    case "-v": case "--version": case "version": return console.log(VERSION);
    default: console.log(HELP); if (cmd && !["-h", "--help", "help"].includes(cmd)) process.exitCode = 1;
  }
}
main().catch((e) => die(e instanceof Error ? e.message : String(e)));
