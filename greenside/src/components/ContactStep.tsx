// The step after picking golfers for a club registration: the contact details the outing collects, one row per golfer.
// Required fields must be filled before anybody is added; optional ones can be left blank.
import { useState } from "react";
import { Sheet } from "./ui/Sheet";

export type ContactPolicy = "off" | "optional" | "required";
export type WithContact = { name: string; email?: string; phone?: string };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ContactStep({ names, email, phone, onClose, onSave }: { names: string[]; email: ContactPolicy; phone: ContactPolicy; onClose: () => void;
  onSave: (g: WithContact[]) => Promise<boolean | string> }) { // true = added; a text says why not, and what was typed stays
  const [rows, setRows] = useState<{ name: string; email: string; phone: string }[]>(() => names.map((name) => ({ name, email: "", phone: "" })));
  const [saving, setSaving] = useState(false), [err, setErr] = useState("");
  const set = (i: number, k: "email" | "phone", v: string) => setRows((rs) => rs.map((r, n) => (n === i ? { ...r, [k]: v } : r)));
  const badMail = (v: string) => !!v.trim() && !EMAIL_RE.test(v.trim());
  const missing = rows.some((r) => (email === "required" && !r.email.trim()) || (phone === "required" && !r.phone.trim()) || badMail(r.email));
  const save = async () => {
    setSaving(true); setErr("");
    const r = await onSave(rows.map((x) => ({ name: x.name, email: x.email.trim() || undefined, phone: x.phone.trim() || undefined }))).catch(() => false as const);
    setSaving(false);
    if (r === true) onClose(); else setErr(r || "Not saved. Check your connection and try again.");
  };
  return (
    <Sheet title="Contact details" className="sheet p14s cst" onClose={onClose} dirty={!saving} dirtyMessage={`Leave without adding ${rows.length === 1 ? rows[0].name : `${rows.length} golfers`}?`} focusFirst testId="contact-step"
      foot={<button className="primary" disabled={missing || saving} onClick={save}>{saving ? "Saving…" : `Add ${rows.length}`}</button>}>
      {rows.map((r, i) => (
        <fieldset className="cst-row" key={i}>
          <legend>{r.name}</legend>
          {email !== "off" && <input className={`rm-in${badMail(r.email) ? " bad" : ""}`} type="email" inputMode="email" autoCapitalize="none" maxLength={120} value={r.email} placeholder={email === "required" ? "Email" : "Email (optional)"} aria-label={`Email for ${r.name}`} aria-required={email === "required"} aria-invalid={badMail(r.email)} onChange={(e) => set(i, "email", e.target.value)} />}
          {phone !== "off" && <input className="rm-in" type="tel" maxLength={24} value={r.phone} placeholder={phone === "required" ? "Phone" : "Phone (optional)"} aria-label={`Phone for ${r.name}`} aria-required={phone === "required"} onChange={(e) => set(i, "phone", e.target.value)} />}
        </fieldset>
      ))}
      {err && <p className="err" role="alert">{err}</p>}
    </Sheet>
  );
}
