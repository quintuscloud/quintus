"use client";

// The owner's studio: sets the $QNTS contract address and the links the top bar shows. Owner only, by the studio key.
// No wallet key is ever entered here and nothing here sends a transaction.
import { useCallback, useEffect, useState } from "react";
import { QuintusMark } from "@/components/quintus-mark";

type Config = { ca: string; symbol: string; buy: string; chart: string; x: string; github: string; npm: string };
type Status = {
  config: Config; npmPublished: boolean; dataDir: string;
  public: { live: boolean; explorer: string; burn: { dead: string; supply: string; pct: number; deadUrl: string } | null };
};
const FIELDS: [keyof Config, string, string][] = [
  ["buy", "Buy link (optional)", "https://…"],
  ["chart", "Chart link (optional)", "https://dexscreener.com/…"],
  ["x", "X", "https://x.com/…"],
  ["github", "GitHub", "https://github.com/…"],
  ["npm", "npm", "https://www.npmjs.com/package/…"],
];
const short = (a: string) => a.slice(0, 6) + "…" + a.slice(-4);
const num = (v: string | number, d = 0) => Number(v).toLocaleString("en-US", { maximumFractionDigits: d });

export function Studio() {
  const [key, setKey] = useState("");
  const [s, setS] = useState<Status | null>(null);
  const [form, setForm] = useState<Config | null>(null);
  const [gateMsg, setGateMsg] = useState("");
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const api = useCallback(async (path: string, k: string, body?: unknown) => {
    const r = await fetch("/api/studio" + path, { method: body ? "POST" : "GET", headers: { "x-studio-key": k, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Request failed");
    return j;
  }, []);
  const load = useCallback(async (k: string) => { const j: Status = await api("/status", k); setS(j); setForm((f) => f ?? j.config); return j; }, [api]);

  const unlock = useCallback(async (k: string) => {
    try { await load(k); setKey(k); try { sessionStorage.quintusStudioKey = k; } catch {} setGateMsg(""); }
    catch (e) { try { sessionStorage.removeItem("quintusStudioKey"); } catch {} setGateMsg((e as Error).message); }
  }, [load]);
  useEffect(() => { let k = ""; try { k = sessionStorage.quintusStudioKey || ""; } catch {} if (k) unlock(k); }, [unlock]);
  useEffect(() => { if (!key) return; const t = setInterval(() => load(key).catch(() => {}), 30_000); return () => clearInterval(t); }, [key, load]);

  async function save(e: React.FormEvent) {
    e.preventDefault(); if (!form) return; setBusy(true); setMsg(null);
    try {
      const r = await api("/token", key, form); setForm(r.config); await load(key);
      setMsg({ ok: true, text: r.config.ca ? "Saved. The CA shows in the top bar of quintus.cloud within a minute." : "Saved. The top bar shows “CA · Coming soon”." });
    } catch (x) { setMsg({ ok: false, text: (x as Error).message }); } finally { setBusy(false); }
  }
  function lock() { try { sessionStorage.removeItem("quintusStudioKey"); } catch {} setKey(""); setS(null); setForm(null); }

  const caOk = !!form && /^0x[0-9a-fA-F]{40}$/.test(form.ca.trim());
  return (
    <main className="studio">
      <header className="studio-head">
        <a href="/" className="studio-logo"><QuintusMark size={26} /> QUINTUS</a>
        <span className="studio-tag">studio · owner only</span>
        {key && <button className="studio-btn ghost small" onClick={lock}>Lock</button>}
      </header>

      {!key && (
        <section className="studio-card studio-gate">
          <h2>Studio</h2>
          <p className="sub">Owner only. The key is in <code>/opt/quintus/data/secrets.json</code> on the server. Read it over ssh.</p>
          <form onSubmit={(e) => { e.preventDefault(); unlock((new FormData(e.currentTarget).get("k") as string || "").trim()); }}>
            <label htmlFor="k">Studio key</label>
            <input id="k" name="k" type="password" autoComplete="current-password" />
            <button className="studio-btn">Unlock</button>
            <p className="msg bad" role="alert">{gateMsg}</p>
          </form>
        </section>
      )}

      {key && form && s && (
        <>
          <section className="studio-card">
            <h2>Token</h2>
            <p className="sub">Save the ${form.symbol || "QNTS"} contract address once it is posted. It appears in the top bar of quintus.cloud with a copy button. Leave it empty and the top bar says “CA · Coming soon”.</p>
            <form onSubmit={save}>
              <div className="row">
                <div className="grow"><label htmlFor="ca">Contract address</label><input id="ca" value={form.ca} spellCheck={false} placeholder="0x…" onChange={(e) => setForm({ ...form, ca: e.target.value })} /></div>
                <div><label htmlFor="sym">Ticker</label><input id="sym" value={form.symbol} maxLength={13} onChange={(e) => setForm({ ...form, symbol: e.target.value })} /></div>
              </div>
              <div className="preview" aria-hidden="true"><small>Top bar preview</small><span className="ca-pill"><i>CA</i>{caOk ? short(form.ca.trim()) : "Coming soon"}</span></div>
              <h3>Links</h3>
              <p className="sub">Shown as icons in the top bar. Empty hides one. npm appears only once the package is live on the registry{s.npmPublished ? " (it is)" : " (it is not yet)"}.</p>
              {FIELDS.map(([k, label, ph]) => (
                <div key={k}><label htmlFor={k}>{label}</label><input id={k} value={form[k]} spellCheck={false} placeholder={ph} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></div>
              ))}
              <button className="studio-btn" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
              {msg && <p className={msg.ok ? "msg ok" : "msg bad"} role="status">{msg.text}</p>}
            </form>
          </section>

          <section className="studio-card">
            <h2>Burn tracker</h2>
            <p className="sub">Read live from Robinhood Chain: how much of the supply sits at the dead address. Read-only. Burns are sent from your own wallet, not from here.</p>
            {s.public.burn ? (
              <div className="kv">
                <div><b>{num(s.public.burn.dead)}</b><span>${form.symbol} at 0x…dEaD</span></div>
                <div><b>{s.public.burn.pct}%</b><span>of supply burned</span></div>
                <div><b>{num(s.public.burn.supply)}</b><span>total supply</span></div>
                <div><b><a href={s.public.burn.deadUrl} target="_blank" rel="noopener noreferrer">Explorer ↗</a></b><span>holders on Blockscout</span></div>
              </div>
            ) : <p className="sub">{s.public.live ? "The chain did not answer. Refreshes every 30 seconds." : "Appears once the CA is saved."}</p>}
          </section>
        </>
      )}
    </main>
  );
}
