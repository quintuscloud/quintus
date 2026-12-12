"use client";
// "How it works": three real screen recordings of quintus.cloud, looping. They load and play only while on screen.
import { useEffect, useRef } from "react";

const STEPS = [
  { id: "scan", n: "01", title: "Scan any address", text: "Paste an EVM or Bitcoin address. Quintus reads Robinhood Chain, Ethereum, Base, Arbitrum and Bitcoin, and tells you if the public key is already exposed.", alt: "Typing an address into the Quintus scanner and getting a live exposure verdict across four chains" },
  { id: "vault", n: "02", title: "Make post-quantum keys", text: "Generate a 24-word phrase, derive ML-DSA-65 and SLH-DSA keys in your browser, and sign. The phrase in the recording is a throwaway.", alt: "Generating a recovery phrase, deriving ML-DSA-65 and SLH-DSA keys and signing a transaction in the Quintus vault" },
  { id: "decode", n: "03", title: "Read it before you sign", text: "Paste the raw transaction a site asks you to sign. The decoder shows what it really does and flags unlimited approvals and drainers.", alt: "Pasting an unlimited token approval into the decoder and seeing the danger warning" },
];

function Loop({ id, alt }: { id: string; alt: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current; if (!v) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { if (v.preload !== "auto") { v.preload = "auto"; v.load(); } if (!reduce) v.play().catch(() => {}); }
      else v.pause();
    }, { threshold: 0.35 });
    io.observe(v); return () => io.disconnect();
  }, []);
  return <video ref={ref} className="tut-video" muted loop playsInline preload="none" poster={`/tutorial/${id}.jpg`} aria-label={alt}>
    <source src={`/tutorial/${id}.webm`} type="video/webm"/><source src={`/tutorial/${id}.mp4`} type="video/mp4"/>
  </video>;
}

export function Tutorial() {
  return <section id="how" className="section tut-section">
    <div className="section-heading"><div><div className="kicker">HOW IT WORKS · REAL RECORDINGS</div><h2>Three steps.<br/><em>No wallet to connect.</em></h2></div><p>Recorded on quintus.cloud as it is today. Nothing here is a mock-up: the scan is live, the keys are real, the signature verifies.</p></div>
    <div className="tut-grid">{STEPS.map((s) => <article key={s.id} className="tut-card"><div className="tut-frame"><Loop id={s.id} alt={s.alt}/></div><div className="tut-copy"><span className="tut-n">{s.n}</span><h3>{s.title}</h3><p>{s.text}</p></div></article>)}</div>
  </section>;
}
