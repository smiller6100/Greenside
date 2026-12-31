// GAP-4i — "Claim this course": a course representative asks GS2 to confirm they speak for a course. The claim is
// only RECORDED, with the evidence they describe, for the platform owner to review in Course Data Admin. Sending it
// changes no access. After approving it GS2 can link the course to the club it was sent from (Course Data Admin, the course's
// "Club access"), and that club's owner and administrators can then keep its scorecard (facility/CmCourse).
import { useState } from "react";
import { authHeaders } from "../lib/account";
import { Sheet } from "./ui/Sheet";

export type MyClaim = { id: string; status: string; created: number; course: string };
export const CLAIM_STATUS: Record<string, string> = { requested: "Waiting for GS2 to review", approved: "Confirmed by GS2. We will contact you about access.", declined: "Not confirmed", withdrawn: "Withdrawn" };
export async function myClaims(): Promise<MyClaim[]> {
  try { const d: any = await (await fetch("/api/course-claims", { headers: authHeaders(), cache: "no-store" })).json(); return d && d.ok ? d.claims || [] : []; } catch { return []; }
}

export default function ClaimCourse({ onClose, onSent, orgId }: { orgId?: string; onClose: () => void; onSent: () => void }) {
  const [f, setF] = useState({ courseName: "", where: "", role: "", contact: "", evidence: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(false);
  const set = (k: keyof typeof f) => (e: any) => setF((x) => ({ ...x, [k]: e.target.value }));
  const ready = f.courseName.trim().length >= 3 && f.role.trim().length >= 2 && f.contact.trim().length >= 5 && f.evidence.trim().length >= 20;
  const dirty = !done && Object.values(f).some((v) => v.trim());
  const send = async () => {
    if (!ready || busy) return;
    setBusy(true); setErr("");
    try {
      const r = await fetch("/api/course-claims", { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify({ ...f, ...(orgId ? { orgId } : {}) }) });
      const d: any = await r.json().catch(() => null);
      if (r.ok && d && d.ok) { setDone(true); onSent(); }
      else setErr((d && d.message) || (r.status === 401 ? "Sign in to your GS2 account to send a claim." : "Your claim could not be recorded just now. Try again in a moment."));
    } catch { setErr("You appear to be offline. Nothing was sent."); }
    finally { setBusy(false); }
  };
  return (
    <Sheet title="Claim this course" subtitle="GS2 reviews every claim. This does not change your access." onClose={onClose} dirty={dirty} testId="claim-course">
      {done ? (
        <div className="clm" data-testid="claim-sent">
          <p className="clm-ok">Your claim is recorded.</p>
          <p className="clm-note">A person at GS2 will review it and contact you.</p>
          <button className="primary" onClick={onClose}>Done</button>
        </div>
      ) : (
        <form className="clm" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <label className="clm-f"><span>Course name</span><input value={f.courseName} onChange={set("courseName")} maxLength={100} data-testid="claim-course-name" autoComplete="organization" /></label>
          <label className="clm-f"><span>Town or city</span><input value={f.where} onChange={set("where")} maxLength={100} data-testid="claim-where" /></label>
          <label className="clm-f"><span>Your role at the course</span><input value={f.role} onChange={set("role")} maxLength={80} placeholder="e.g. Head professional" data-testid="claim-role" /></label>
          <label className="clm-f"><span>How to reach you at the course</span><input value={f.contact} onChange={set("contact")} maxLength={160} placeholder="Course email or pro shop phone" data-testid="claim-contact" /></label>
          <label className="clm-f"><span>How can GS2 confirm this?</span><textarea value={f.evidence} onChange={set("evidence")} maxLength={2000} rows={4} placeholder="For example: your name on the course website, a course email address we can write to, or who to ask for at the pro shop." data-testid="claim-evidence" /></label>
          {/* Why Send is not available yet: the button used to stay grey with no reason once every box had something in it. */}
          {!ready && dirty && <p className="clm-note" data-testid="claim-need">{f.courseName.trim().length < 3 ? "Enter the course name." : f.role.trim().length < 2 ? "Enter your role at the course." : f.contact.trim().length < 5 ? "Enter how GS2 can reach you at the course." : "Say a little more about how GS2 can confirm this (at least 20 characters)."}</p>}
          {err && <p className="err" role="alert" data-testid="claim-err">{err}</p>}
          <button type="submit" className="primary" disabled={!ready || busy} data-testid="claim-send">{busy ? "Sending" : "Send claim"}</button>
        </form>
      )}
    </Sheet>
  );
}
