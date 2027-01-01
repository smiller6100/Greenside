// GAP3 — an event's branding where people watch it: the title banner and the leaderboard sponsor, on the clubhouse TV,
// the spectator page and the registration page. ALWAYS IN NORMAL FLOW: a block of its own above the board it belongs
// to, so it can never cover scoring, GPS or hole information (asserted by bounding boxes in ux/display_gap3_app_test).
// The staff sheet sets the same record the organizer sheet in a round does (validated server-side, one store).
import { useEffect, useRef, useState } from "react";
import { Camera } from "lucide-react";
import { Sheet } from "./ui/Sheet";
import { authHeaders } from "../lib/account";
import { fileToPngDataUrl, SPONSOR_ERR } from "../lib/logoFile";

export type EventBrandData = { title: string; banner: { name: string; img: string } | null };
const dataImg = (s: unknown) => typeof s === "string" && /^data:image\/(png|jpeg|webp);base64,/.test(s);

export function EventBrandBar({ brand, tv }: { brand: EventBrandData | null | undefined; tv?: boolean }) {
  if (!brand || (!brand.title && !brand.banner)) return null;
  const b = brand.banner;
  return (
    <div className={"evb" + (tv ? " tv" : "")} data-testid="evb">
      {brand.title && <div className="evb-title" data-testid="evb-title">{brand.title}</div>}
      {b && (b.name || dataImg(b.img)) && <div className="evb-sponsor" data-testid="evb-sponsor">{dataImg(b.img) && <img src={b.img} alt="" />}{b.name && <span>{b.name}</span>}</div>}
    </div>
  );
}

export async function fetchEventBrand(orgId: string, code: string): Promise<EventBrandData | null> {
  try { const d: any = await (await fetch(`/api/org/${encodeURIComponent(orgId)}/event-brand/${encodeURIComponent(code)}`, { headers: authHeaders(), cache: "no-store" })).json(); return d && d.ok ? d.brand || null : null; } catch { return null; }
}

export function EventBrandSheet({ orgId, code, onClose, onSaved }: { orgId: string; code: string; onClose: () => void; onSaved?: (b: EventBrandData | null) => void }) {
  const [title, setTitle] = useState(""); const [name, setName] = useState(""); const [img, setImg] = useState("");
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false); const [ready, setReady] = useState(false);
  const fileIn = useRef<HTMLInputElement>(null);
  // The saved branding arrives after the sheet is open and its fields are already editable. It fills only the fields
  // nobody has touched yet: on a slow connection it used to wipe a title or sponsor name typed before it arrived, and
  // Save then stored the branding without them.
  const touched = useRef({ title: false, name: false, img: false });
  useEffect(() => { let live = true; void fetchEventBrand(orgId, code).then((b) => { if (!live) return; const t = touched.current; if (!t.title) setTitle(b?.title || ""); if (!t.name) setName(b?.banner?.name || ""); if (!t.img) setImg(b?.banner?.img || ""); setReady(true); }); return () => { live = false; }; }, [orgId, code]);
  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
    try { setErr(""); const u = await fileToPngDataUrl(f); touched.current.img = true; setImg(u); } catch (er: any) { setErr(SPONSOR_ERR[er?.message] || SPONSOR_ERR["logo-type"]); }
  };
  const save = async () => {
    setBusy(true); setErr("");
    try {
      const r = await fetch(`/api/org/${encodeURIComponent(orgId)}/event-brand/${encodeURIComponent(code)}`, { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify({ title: title.trim(), banner: name.trim() || img ? { name: name.trim(), img } : null }) });
      const d: any = await r.json().catch(() => ({}));
      if (r.ok && d.ok) { onSaved?.(d.brand || null); onClose(); }
      else setErr(r.status === 403 ? "Only staff who manage events can change the event branding." : SPONSOR_ERR[d.error] || SPONSOR_ERR["bad-shape"]);
    } catch { setErr(SPONSOR_ERR.offline); }
    setBusy(false);
  };
  return (
    <Sheet title="Event branding" className="sheet sponsor-sheet" onClose={onClose} testId="evb-sheet"
      foot={<button className="primary" data-testid="evb-save" disabled={busy || !ready} onClick={save}>{busy ? "Saving…" : "Save branding"}</button>}>
      <p className="dsp-dialog-note" style={{ marginTop: 0 }}>Shown above the leaderboard on the clubhouse TV, the spectator page and the registration page. It never covers scores.</p>
      <p className="spm-err" role="alert" data-testid="evb-err">{err}</p>
      <div className="spm-sec">
        <label className="spm-lbl" htmlFor="evb-title-in">Event title banner</label>
        <input id="evb-title-in" className="admin-pw" style={{ margin: "0 0 8px" }} placeholder="e.g. Members Charity Classic" maxLength={60} value={title} onChange={(e) => { touched.current.title = true; setTitle(e.target.value); }} data-testid="evb-title-in" />
      </div>
      <div className="spm-sec">
        <label className="spm-lbl" htmlFor="evb-name-in">Leaderboard sponsor</label>
        <input id="evb-name-in" className="admin-pw" style={{ margin: "0 0 8px" }} placeholder="Sponsor name" maxLength={60} value={name} onChange={(e) => { touched.current.name = true; setName(e.target.value); }} data-testid="evb-name-in" />
        <input ref={fileIn} type="file" accept="image/png,image/jpeg,image/webp" onChange={onFile} style={{ display: "none" }} data-testid="evb-file" />
        <div className="spm-row">
          <button className="addp" onClick={() => fileIn.current?.click()}><Camera size={14} /> {img ? "Change logo" : "Add logo"}</button>
          {img && <img className="spm-prev" src={img} alt="" data-testid="evb-prev" />}
          {img && <button className="linkbtn" onClick={() => { touched.current.img = true; setImg(""); }}>Remove logo</button>}
        </div>
      </div>
    </Sheet>
  );
}
