"use client";
// Live Phase 01 engine panels: offline PQ vault, calldata decoder, exposure scanner.
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Check, Download, Eye, EyeOff, Fingerprint, KeyRound, Loader2, LockKeyhole, ScanLine, ShieldAlert, ShieldCheck, Trash2, TriangleAlert, Wifi, WifiOff } from "lucide-react";
import { isAddress, type Hex } from "viem";
import { deriveVault, isValidPhrase, newPhrase, normalize, short, signIntent, signRotation, wipe, type PQVault } from "@/lib/engine/keys";
import { decodeCalldata, SAMPLES, type Decoded } from "@/lib/engine/decoder";
import type { ScanResult } from "@/lib/engine/scanner";

export type Tx = { to: string; value: string; data: string };
const ZERO = "0x0000000000000000000000000000000000000000";

function useOnline() {
  const [on, setOn] = useState(true);
  useEffect(() => { const f = () => setOn(navigator.onLine); f(); addEventListener("online", f); addEventListener("offline", f); return () => { removeEventListener("online", f); removeEventListener("offline", f); }; }, []);
  return on;
}

export function VaultPanel({ tx }: { tx: Tx }) {
  const online = useOnline();
  const [phrase, setPhrase] = useState("");
  const [pass, setPass] = useState("");
  const [showWords, setShowWords] = useState(true);
  const [vault, setVault] = useState<PQVault | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [vaultAddr, setVaultAddr] = useState(ZERO);
  const [sig, setSig] = useState<ReturnType<typeof signIntent> | null>(null);
  const [rot, setRot] = useState<{ ms: number; bytes: number; ok: boolean } | null>(null);
  const words = useMemo(() => normalize(phrase).split(" ").filter(Boolean), [phrase]);
  const valid = words.length === 24 && isValidPhrase(phrase);

  useEffect(() => () => wipe(vault), [vault]);
  const reset = () => { wipe(vault); setVault(null); setSig(null); setRot(null); };

  async function derive() {
    setErr(""); setBusy(true); reset();
    try { setVault(await deriveVault(phrase, pass)); } catch (e) { setErr(e instanceof Error ? e.message : "Derivation failed"); }
    setBusy(false);
  }
  function sign() {
    if (!vault) return;
    setErr("");
    try {
      if (!isAddress(tx.to)) throw new Error("Set a valid 'to' address in the decoder first.");
      if (!isAddress(vaultAddr)) throw new Error("Vault address is not a valid address.");
      setSig(signIntent(vault, { chainId: 4663, vault: vaultAddr as Hex, nonce: 0n, policyVersion: 1n, to: tx.to as Hex, value: BigInt(tx.value || "0"), data: (tx.data || "0x") as Hex }));
    } catch (e) { setErr(e instanceof Error ? e.message : "Signing failed"); }
  }
  function testRecovery() {
    if (!vault) return;
    const t = performance.now();
    const r = signRotation(vault, (isAddress(vaultAddr) ? vaultAddr : ZERO) as Hex, vault.mlCommitment, 2n);
    setRot({ ms: Math.round(performance.now() - t), bytes: r.signatureBytes, ok: r.verified });
  }
  function exportSigned() {
    if (!vault || !sig) return;
    const body = { format: "quintus-signed-intent/v1", chainId: 4663, vault: vaultAddr, nonce: "0", policyVersion: "1", to: tx.to, value: tx.value || "0", data: tx.data || "0x", digest: sig.digest, algorithm: "ML-DSA-65", context: "QUINTUS_V1_TX", publicKey: "0x" + Array.from(vault.mlPublicKey, (b) => b.toString(16).padStart(2, "0")).join(""), signature: sig.signature };
    const url = URL.createObjectURL(new Blob([JSON.stringify(body, null, 2)], { type: "application/json" }));
    const a = document.createElement("a"); a.href = url; a.download = `quintus-signed-${sig.digest.slice(2, 10)}.json`; a.click(); URL.revokeObjectURL(url);
  }

  return <section className="dash-card vault-card">
    <div className="dash-heading"><div><div className="kicker">01 · SEAL · LIVE ENGINE</div><h2>Offline post-quantum vault</h2></div><div className={online ? "offline-pill eng-online" : "offline-pill"}>{online ? <><Wifi size={14}/> ONLINE</> : <><WifiOff size={14}/> OFFLINE</>}</div></div>
    <div className={online ? "eng-alert warn" : "eng-alert ok"}>{online ? <><TriangleAlert size={15}/><span>This browser is online. Key generation never sends data, but for real funds load the page, then disconnect the network before you generate or type a phrase.</span></> : <><ShieldCheck size={15}/><span>Network is off. Keys are derived and kept only in this tab’s memory.</span></>}</div>

    <div className="seed-head"><div><h3>24-word recovery phrase</h3><p>Real BIP-39 (256-bit entropy from your browser’s CSPRNG). Write it down on paper; nothing is stored.</p></div>
      <div className="eng-row"><button className="button button-light button-small" onClick={() => { reset(); setPhrase(newPhrase()); setShowWords(true); }}><KeyRound size={14}/> Generate</button>{phrase && <button className="button button-light button-small" onClick={() => setShowWords(!showWords)} aria-label="Toggle phrase visibility">{showWords ? <EyeOff size={14}/> : <Eye size={14}/>}</button>}</div></div>
    {showWords && words.length === 24 ? <div className="word-grid">{words.map((w, i) => <div key={i}><span>{String(i + 1).padStart(2, "0")}</span><b>{w}</b></div>)}</div> : null}
    <textarea className="eng-input eng-textarea" rows={2} spellCheck={false} autoComplete="off" placeholder="…or type an existing 24-word phrase to restore" value={showWords ? phrase : phrase.replace(/\S/g, "•")} onChange={(e) => { reset(); setPhrase(e.target.value); }} readOnly={!showWords}/>
    <div className="eng-meta">{words.length}/24 words · {phrase ? (valid ? <b className="green">checksum valid</b> : <b className="red">not a valid BIP-39 phrase</b>) : "empty"}</div>

    <label className="eng-label" htmlFor="pass25">25th word (optional passphrase)</label>
    <input id="pass25" className="eng-input" type="password" autoComplete="off" value={pass} onChange={(e) => { reset(); setPass(e.target.value); }} placeholder="Empty = main vault · any other word opens a separate decoy vault"/>
    <p className="receipt-note">Each 25th word derives a completely different vault from the same 24 words. Keep a small decoy balance under a duress word; nobody can tell which vault is the real one.</p>
    <button className="button button-dark full-button" disabled={!valid || busy} onClick={derive}>{busy ? <><Loader2 size={15} className="spin"/> Deriving ML-DSA-65 + SLH-DSA…</> : <>Derive post-quantum keys <ArrowRight size={15}/></>}</button>

    {vault && <>
      <div className="eng-fp"><Fingerprint size={16}/> VAULT FINGERPRINT <b className="mono">{vault.fingerprint}</b><span>{pass ? "25th word set" : "main (no 25th word)"}</span></div>
      <div className="key-display">
        <div><span>ML-DSA-65 · SIGNING KEY · FIPS 204</span><b className="mono">{short(vault.mlCommitment, 10, 8)}</b><small>{vault.mlPublicKey.length.toLocaleString()} B pk</small></div>
        <div><span>SLH-DSA-SHA2-128s · RECOVERY KEY · FIPS 205</span><b className="mono">{short(vault.slhCommitment, 10, 8)}</b><small>{vault.slhPublicKey.length} B pk</small></div>
      </div>
      <p className="receipt-note">Shown values are keccak256 commitments of the public keys — what a vault contract stores. Secret keys stay in memory and are zeroed when you wipe or leave.</p>

      <div className="eng-sub"><h3>Sign the decoded transaction</h3><p>Signs the intent in the decoder (chain 4663) with ML-DSA-65 and verifies it locally.</p></div>
      <label className="eng-label" htmlFor="vaultaddr">Vault contract address</label>
      <input id="vaultaddr" className="eng-input mono" value={vaultAddr} onChange={(e) => { setVaultAddr(e.target.value.trim()); setSig(null); }} spellCheck={false}/>
      <p className="receipt-note">The Quintus vault contract is not deployed yet, so the zero address is a placeholder. The signature binds chain, vault, nonce, policy version, target, value and calldata hash.</p>
      <div className="eng-row"><button className="button button-dark" onClick={sign}>Sign with ML-DSA-65 <ArrowRight size={15}/></button><button className="button button-light" onClick={testRecovery}>Test SLH-DSA recovery</button><button className="button button-light" onClick={() => { reset(); setPhrase(""); setPass(""); }}><Trash2 size={14}/> Wipe</button></div>
      {sig && <div className="receipt-result eng-block"><div><Check size={15}/> SIGNED · {sig.verified ? "VERIFIED LOCALLY" : "VERIFY FAILED"}</div><span className="mono">digest {short(sig.digest, 10, 8)} · {sig.signatureBytes.toLocaleString()} B signature</span><button className="button button-light button-small" onClick={exportSigned}><Download size={13}/> Export signed JSON</button></div>}
      {rot && <div className="receipt-result eng-block"><div><ShieldCheck size={15}/> SLH-DSA ROTATION SIGNATURE · {rot.ok ? "VERIFIED" : "FAILED"}</div><span className="mono">{rot.bytes.toLocaleString()} B · {rot.ms} ms</span></div>}
    </>}
    {err && <div className="eng-alert bad"><ShieldAlert size={15}/><span>{err}</span></div>}
    <p className="demo-warning">Unaudited Phase 01 engine. Test with small amounts only; do not move long-term savings into keys from this page until it has been independently reviewed.</p>
  </section>;
}

function DecodedView({ d }: { d: Decoded }) {
  return <>
    {d.fn && <div className="decoded"><div className="decoded-label"><Check size={13}/> DECODED · {d.fn}()</div>{d.intent.map((t, i) => <p className="eng-intent" key={i}>{t}</p>)}</div>}
    <div className="eng-findings">{d.findings.map((f, i) => <div key={i} className={`eng-finding ${f.severity}`}>{f.severity === "danger" ? <ShieldAlert size={14}/> : f.severity === "warn" ? <TriangleAlert size={14}/> : <Check size={14}/>}<span>{f.text}</span></div>)}</div>
    {d.args.length > 0 && <details className="eng-args"><summary>Raw arguments</summary>{d.args.map((a) => <div key={a.name}><span>{a.name}</span><code>{a.value}</code></div>)}</details>}
  </>;
}

export function DecoderPanel({ tx, setTx }: { tx: Tx; setTx: (t: Tx) => void }) {
  const [from, setFrom] = useState("");
  const d = useMemo(() => (tx.data.trim() ? decodeCalldata({ ...tx, from }) : null), [tx, from]);
  return <section className="dash-card calldata-card">
    <div className="dash-heading"><div><div className="kicker">OFFLINE INSPECTION · LIVE</div><h2>Calldata decoder</h2></div><span className="demo-label">NO NETWORK</span></div>
    <p className="card-description">Paste the raw transaction your wallet or a dApp wants you to sign. Decoding happens in this tab.</p>
    <div className="eng-row eng-samples">{SAMPLES.map((s) => <button key={s.label} className="provider-tab" onClick={() => setTx({ to: s.to, value: "0", data: s.data })}>{s.label}</button>)}</div>
    <label className="eng-label" htmlFor="dto">To (contract)</label>
    <input id="dto" className="eng-input mono" value={tx.to} onChange={(e) => setTx({ ...tx, to: e.target.value.trim() })} placeholder="0x…" spellCheck={false}/>
    <div className="eng-two"><div><label className="eng-label" htmlFor="dval">Value (wei)</label><input id="dval" className="eng-input mono" value={tx.value} onChange={(e) => setTx({ ...tx, value: e.target.value.trim() })} placeholder="0"/></div>
      <div><label className="eng-label" htmlFor="dfrom">Your address (optional)</label><input id="dfrom" className="eng-input mono" value={from} onChange={(e) => setFrom(e.target.value.trim())} placeholder="flags foreign recipients" spellCheck={false}/></div></div>
    <label className="eng-label" htmlFor="ddata">Calldata</label>
    <textarea id="ddata" className="eng-input eng-textarea mono" rows={4} value={tx.data} onChange={(e) => setTx({ ...tx, data: e.target.value })} placeholder="0x…" spellCheck={false}/>
    {d ? <DecodedView d={d}/> : <p className="receipt-note">Pick a sample or paste calldata to see the human-readable intent.</p>}
  </section>;
}

const VERDICT: Record<string, { label: string; cls: string }> = {
  exposed: { label: "PUBLIC KEY EXPOSED", cls: "status-amber" },
  "not-seen": { label: "NO EXPOSURE SEEN", cls: "green" },
  contract: { label: "CONTRACT ACCOUNT", cls: "green" },
  unknown: { label: "COULD NOT CHECK", cls: "red" },
};

export function useScan() {
  const [res, setRes] = useState<ScanResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function run(address: string) {
    setBusy(true); setErr(""); setRes(null);
    try {
      const r = await fetch(`/api/scan?address=${encodeURIComponent(address.trim())}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      setRes(j);
    } catch (e) { setErr(e instanceof Error ? e.message : "Scan failed"); }
    setBusy(false);
  }
  return { res, busy, err, run };
}

export function ScanResultView({ res }: { res: ScanResult }) {
  const v = VERDICT[res.verdict];
  return <div className="scan-result">
    <div className="result-row"><span>Verdict</span><b className={v.cls}><i/> {v.label}</b></div>
    {res.type === "evm" ? <div className="eng-chains">{res.chains.map((c) => <a key={c.chainId} href={c.explorer} target="_blank" rel="noreferrer" className="eng-chain"><span>{c.chain}</span>{c.ok ? <><b className={c.exposed ? "status-amber" : "green"}>{c.exposed ? "exposed" : c.kind === "contract" ? "contract" : "clean"}</b><small className="mono">nonce {c.nonce}{c.kind === "eoa-7702" ? " · 7702" : ""}</small></> : <b className="red">no answer</b>}</a>)}</div>
      : <div className="eng-chains"><div className="eng-chain"><span>Script</span><b>{res.script}</b></div><div className="eng-chain"><span>Transactions</span><b className="mono">{res.txCount.toLocaleString()}</b></div><div className="eng-chain"><span>Spent outputs</span><b className="mono">{res.spentOutputs.toLocaleString()}</b></div><div className="eng-chain"><span>Balance</span><b className="mono">{(res.balanceSat / 1e8).toLocaleString("en-US", { maximumFractionDigits: 8 })} BTC</b></div></div>}
    {res.notes.map((n, i) => <div className="result-note" key={i}>{n}</div>)}
    <div className="eng-meta">Live read · {res.type === "btc" ? `source ${res.source}` : "public RPC"} · {new Date(res.checkedAt).toLocaleString()}</div>
  </div>;
}

export function ScannerForm({ initial = "", onResult }: { initial?: string; onResult?: (r: ScanResult) => void }) {
  const [address, setAddress] = useState(initial);
  const { res, busy, err, run } = useScan();
  useEffect(() => { if (res) onResult?.(res); }, [res, onResult]);
  return <>
    <label htmlFor="address">EVM or Bitcoin address</label>
    <div className="scan-input"><input id="address" value={address} placeholder="0x… or bc1…" onChange={(e) => setAddress(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && address.trim()) run(address); }} spellCheck={false}/><button disabled={busy || !address.trim()} onClick={() => run(address)}>{busy ? <><Loader2 size={14} className="spin"/> Scanning</> : <>Scan <ScanLine size={14}/></>}</button></div>
    {err && <div className="eng-alert bad"><ShieldAlert size={15}/><span>{err}</span></div>}
    {res && <ScanResultView res={res}/>}
  </>;
}

