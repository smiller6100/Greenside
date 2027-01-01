// P18 M6 — an outing held again. The days are shown before anything is made; the server makes each day once (worker/repeatOuting.ts).
import { useState } from "react";
import { Check } from "lucide-react";
import { Sheet } from "./ui/Sheet";
import { authHeaders } from "../lib/account";
import { EVERY, MOST, repeatStarts, type Every } from "../lib/repeat";
import { datetimeLocalToUtc, deviceTz, toDatetimeLocalInTz, wallClockExists } from "../lib/tz";

const SAY: Record<string, string> = { forbidden: "Your role can't create events for this club.", past: "Choose a day that is still to come.", "invalid-startsAt": "That time isn't valid.", "course-not-in-catalog": "This course is no longer in the course database." };
export default function RepeatOuting({ orgId, code, name, startsAt, tz, onClose, onList }: { orgId: string; code: string; name: string; startsAt: number | null; tz: string | null; onClose: () => void; onList: () => void }) {
  const zone = tz || deviceTz(), dated = !!(startsAt && tz), base = startsAt || Date.now(), first = toDatetimeLocalInTz(base > Date.now() ? base + 7 * 86400000 : Date.now() + 7 * 86400000, zone).slice(0, 11) + (startsAt ? toDatetimeLocalInTz(startsAt, zone).slice(11) : "09:00");
  const [every, setEvery] = useState<Every | "once">(dated ? "week" : "once"), [times, setTimes] = useState(4), [at, setAt] = useState(first), [busy, setBusy] = useState(false), [bad, setBad] = useState(""), [done, setDone] = useState<{ made: number; had: number; missed: number } | null>(null);
  const all = every === "once" ? (wallClockExists(at, zone) ? [datetimeLocalToUtc(at, zone)!] : []) : repeatStarts(startsAt!, tz!, every, times), days = all.every((t) => t > Date.now()) ? all : [];
  const say = (t: number) => new Intl.DateTimeFormat(undefined, { timeZone: zone, weekday: "short", month: "short", day: "numeric", year: new Date(t).getFullYear() !== new Date().getFullYear() ? "numeric" : undefined, hour: "numeric", minute: "2-digit" }).format(t);
  const go = async () => {
    setBusy(true); setBad("");
    try {
      const r = await fetch(`/api/org/${encodeURIComponent(orgId)}/outing/${encodeURIComponent(code)}/repeat`, { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify(every === "once" ? { at, tz: zone } : { every, times }) }), d: any = await r.json().catch(() => ({}));
      if (d.ok) { setDone({ made: d.made.length, had: d.had || 0, missed: d.missed || 0 }); } else setBad(SAY[d.error] || d.message || "Nothing was added. Try again.");
    } catch { setBad("No connection. Press it again when you are online: no day is made twice."); }
    setBusy(false);
  };
  if (done) return (
    <Sheet title="Repeat" subtitle={name} onClose={onClose} testId="rep-sheet" foot={<button className="primary" onClick={onList}>See all outings</button>}>
      <p className="rep-done" role="status"><Check size={20} aria-hidden="true" /> {done.made === 0 ? "These days were there already." : done.made === 1 ? "1 outing added." : `${done.made} outings added.`}{done.made > 0 && done.had > 0 ? ` ${done.had} ${done.had === 1 ? "was" : "were"} there already.` : ""}{done.missed > 0 ? ` ${done.missed} could not be added. Repeat once more to add ${done.missed === 1 ? "it" : "them"}.` : ""}</p>
    </Sheet>
  );
  return (
    <Sheet title="Repeat" subtitle={name} onClose={onClose} testId="rep-sheet" foot={<><p className="form-err" role="alert">{bad}</p><button className="primary" data-testid="rep-go" disabled={busy || !days.length} onClick={go}>{busy ? "Adding…" : days.length === 1 ? "Add 1 outing" : `Add ${days.length} outings`}</button></>}>
      <div className="rep-row">
        <label>When<select className="cm-input" value={every} onChange={(e) => setEvery(e.target.value as Every | "once")}>{dated && EVERY.map((x) => <option key={x.k} value={x.k}>{x.label}</option>)}<option value="once">On another day</option></select></label>
        {every === "once" ? <label>Day and time<input className="cm-input" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /></label>
          : <label>How many<select className="cm-input" value={times} onChange={(e) => setTimes(Number(e.target.value))}>{Array.from({ length: MOST }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select></label>}
      </div>
      {days.length ? <ol className="rep-days" data-testid="rep-days">{days.map((t) => <li key={t}>{say(t)}</li>)}</ol> : <p className="cm-help">{all.length ? "Choose a day that is still to come." : "Choose a day and a time."}</p>}
      <p className="cm-help">Same course, scoring, groups and sign-up rules. Golfers sign up for each day.</p>
    </Sheet>
  );
}
