// Package 16 — Report an issue. One sheet over whatever is open, so a round is never left and the screen it is about is
// known. Opened from Settings, the hole tools and the Course Management menu (lib/diag openReport).
import { useEffect, useRef, useState } from "react";
import { Camera, Check, ChevronRight, X } from "lucide-react";
import { Sheet } from "./ui/Sheet";
import { fileToJpeg } from "../lib/imageFile";
import { guessCat, onOpenReport, readDiag, sendReport } from "../lib/diag";
import { diagRows, ISSUE_CATS, type IssueDiag } from "../lib/issueShape";

const asUrl = (b: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
async function shrink(f: File): Promise<string> { for (const [px, q] of [[1400, 0.72], [1100, 0.6], [800, 0.5]] as const) { const b = await fileToJpeg(f, px, q); if (b.size <= 440_000) return asUrl(b); } throw new Error("too-large"); }

export default function ReportIssue() {
  const [diag, setDiag] = useState<IssueDiag | null>(null), [cat, setCat] = useState(""), [text, setText] = useState(""), [shot, setShot] = useState(""), [busy, setBusy] = useState(false), [msg, setMsg] = useState(""), [done, setDone] = useState("");
  const pick = useRef<HTMLInputElement>(null);
  useEffect(() => onOpenReport(() => { const d = readDiag(); setDiag(d); setCat(guessCat(d)); setText(""); setShot(""); setMsg(""); setDone(""); setBusy(false); }), []);
  if (!diag) return null;
  const close = () => setDiag(null);
  const add = async (f?: File) => { if (!f) return; setMsg(""); try { setShot(await shrink(f)); } catch { setMsg("That picture could not be used. Choose another."); } };
  const send = async () => {
    if (!cat) return setMsg("Choose what it is about."); if (text.trim().length < 3) return setMsg("Say what happened.");
    setBusy(true); setMsg(""); const r = await sendReport({ cat, text, diag, shot: shot || null }); setBusy(false);
    if (r.ok) setDone(r.ref || "sent"); else setMsg(r.message || "");
  };
  if (done) return <Sheet title="Report sent" onClose={close} testId="report-sheet" foot={<button className="primary" onClick={close}>Done</button>}><p className="ri-done" role="status"><Check size={20} aria-hidden /> Thank you.{done !== "sent" && <> Reference <b>{done}</b></>}</p></Sheet>;
  return (
    <Sheet title="Report an issue" onClose={close} dirty={!!text.trim() || !!shot} testId="report-sheet" foot={<button className="primary" disabled={busy} data-testid="ri-send" onClick={() => void send()}>{busy ? "Sending…" : "Send"}</button>}>
      <div className="ri-cats" role="radiogroup" aria-label="What is it about?">{ISSUE_CATS.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={cat === k} className={cat === k ? "on" : ""} onClick={() => { setCat(k); setMsg(""); }}>{l}</button>)}</div>
      <label className="ri-text"><span>What happened?</span><textarea rows={4} maxLength={1000} value={text} onChange={(e) => { setText(e.target.value); setMsg(""); }} /></label>
      <input ref={pick} type="file" accept="image/*" hidden data-testid="ri-file" onChange={(e) => { void add(e.target.files?.[0]); e.target.value = ""; }} />
      {shot ? <div className="ri-shot"><img src={shot} alt="Your screenshot" /><span data-testid="ri-shot-note">It shows everything that was on your screen: names, scores, messages, a map of where you were. GS2 administrators can open it, for up to 45 days.</span><button type="button" onClick={() => setShot("")} aria-label="Remove the screenshot"><X size={18} /></button></div>
        : <button type="button" className="ri-add" onClick={() => pick.current?.click()}><Camera size={18} aria-hidden /> Add a screenshot</button>}
      <details className="ri-what" data-testid="ri-what"><summary>Sent with it<ChevronRight size={16} aria-hidden /></summary><dl>{diagRows(diag).map(([l, v]) => <div key={l}><dt>{l}</dt><dd>{v}</dd></div>)}</dl><p>Not your name, location or round code. To count people once, GS2 keeps a one-way code made from your account, or from your connection when you are signed out.</p></details>
      {msg && <p className="err" role="alert">{msg}</p>}
    </Sheet>
  );
}
