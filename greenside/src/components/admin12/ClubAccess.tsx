// Which clubs may change this course's scorecard themselves. A club is linked only from a claim GS2 has approved, and unlinked here at once.
import { useEffect, useState } from "react";
import { Sheet } from "../ui/Sheet";
import { askConfirm } from "../ui/ask9";

export default function ClubAccess({ id, adminKey, onClose }: { id: string; adminKey: string; onClose: () => void }) {
  const [d, setD] = useState<any>(null), [msg, setMsg] = useState(""), [busy, setBusy] = useState(false);
  const H = { "x-admin-key": adminKey, "content-type": "application/json" };
  const load = async () => { const r: any = await fetch(`/api/admin/courses/access?id=${encodeURIComponent(id)}`, { headers: H }).then((x) => x.json()).catch(() => null); setD(r?.ok ? r : { bad: true }); };
  useEffect(() => { void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [id]);
  const act = async (body: any, title: string, text: string, label: string) => {
    if (!(await askConfirm(text, { title, confirmLabel: label }))) return; setBusy(true); setMsg("");
    const send = (x: any) => fetch("/api/admin/courses/access", { method: "POST", headers: H, body: JSON.stringify({ id, ...x }) }).then((y) => y.json()).catch(() => null);
    let r: any = await send(body), more = {}; // a claim for another course, or a course another club keeps, is said and asked, never assumed
    for (const [e, title2, add] of [["claim-by-name", "Same course?", () => ({ sure: r.sure })], ["claim-names-another", "Different course", () => ({ sure: r.sure })], ["other-club", "Another club has access", () => ({ also: true })]] as const)
      if (r?.error === e) { if (!(await askConfirm(r.message, { title: title2, confirmLabel: "Link club" }))) { setBusy(false); return; } more = { ...more, ...add() }; r = await send({ ...body, ...more }); }
    setBusy(false); if (!r?.ok) setMsg(r?.message || "That could not be saved. Try again."); void load();
  };
  return <Sheet title="Course access" onClose={onClose} testId="club-access">
    {!d ? <p className="hint left"><span className="spin xs" /> Loading…</p> : d.bad ? <p className="err" role="alert">That could not be loaded. <button className="cda-link tap" onClick={() => void load()}>Try again</button></p> : <div className="sys-reqs">
      {d.clubs.map((c: any) => <div className="sys-req" key={c.org} data-testid="ca-club"><div className="sys-req-h"><b>{c.name}</b><span className="cda-chip ok">Linked</span></div>
        <div className="sys-acts"><button className="ghostbtn" disabled={busy} onClick={() => void act({ op: "end", org: c.org }, "End access", `${c.name} can no longer change this scorecard. What it changed stays, and is in the history.`, "End access")}>End access</button></div></div>)}
      {d.claims.map((c: any) => <div className="sys-req" key={c.id} data-testid="ca-claim"><div className="sys-req-h"><b>{c.course}{c.where ? `, ${c.where}` : ""}</b><span className={c.match === "same" ? "cda-chip" : "cda-chip warn"}>{c.match === "same" ? "Claim approved" : c.match === "name" ? "Check the place" : "Names another course"}</span></div><p className="sys-meta">{c.role}</p>
        <div className="sys-acts"><button className="primary" disabled={busy} onClick={() => void act({ op: "grant", claim: c.id }, "Link this club", "The owner and administrators of the club this claim came from can then change and verify this course's scorecard.", "Link club")}>Link club</button></div></div>)}
      {!d.clubs.length && !d.claims.length && <p className="hint left" data-testid="ca-none">No club is linked, and no approved claim is waiting.</p>}
    </div>}
    {msg && <p className="err" role="alert">{msg}</p>}
  </Sheet>;
}
