// Package 13 (K) — planned rounds: #/play (what is ahead), #/play/new (invite to play), #/play/<id> (one plan).
// A plan is a proposed time between golfers. It never books a tee time, and the screen says so.
import { useRefresh } from "../lib/refresh"; // [P15-REFRESH]
import { useCallback, useEffect, useState } from "react";
import { CalendarPlus, Check, ChevronLeft, CloudSun, Download, Flag, MapPin, Pencil, Play as PlayIcon, Plus, RotateCcw, Search, Send, UserMinus, X } from "lucide-react";
import { getAccount, golfName } from "../lib/account";
import { AccountRequired } from "../components/AccountRequired";
import HomeLink from "../components/ui/HomeLink";
import { Sheet } from "../components/ui/Sheet";
import { askConfirm, askText } from "../components/ui/ask9";
import AddGolfers, { useGolferSources, acctKey, nameKey, type PickedGolfer } from "../components/AddGolfers";
import InviteSheet from "../components/invite/InvitePanel";
import PlayForm, { type PlayFields } from "../components/play/PlayForm";
import { PlayRow, InviteRow, beginPlay } from "../components/play/PlayUpcoming";
import { InstalledHint } from "./Invite";
import { mintInvite, sendInvite } from "../lib/invites";
import { upcoming, isPast, bySoonest, playGet, playMake, playReply, playEdit, playPeople, playCancel, playOutlook, playErr, keepGuestPlay, takeDraft, invitePlay, type Play as Plan, type PlayPerson, type Seed, type WaitingInvite, type Suggestion } from "../lib/plays";
import { inviteText, whenText, dateText, timeText, googleCalendarUrl, REPLY_LABEL, type Reply } from "../lib/playPlan";

const Head = ({ title, back }: { title: string; back: () => void }) => <header className="dash-head"><button className="backbtn" onClick={back} aria-label="Back"><ChevronLeft size={20} /></button><h2>{title}</h2><span /></header>;
const Frame = ({ title, back, children }: { title: string; back: () => void; children: React.ReactNode }) => <div className="gs"><main className="frame home pl"><Head title={title} back={back} />{children}</main></div>;
const goBack = () => { if (history.length > 1) history.back(); else location.hash = "#/"; };

export default function Play() {
  const h = location.hash, id = (h.match(/^#\/play\/([A-Z0-9]{10})$/) || [])[1];
  return id ? <OnePlan id={id} /> : /^#\/play\/new/.test(h) ? <NewPlan /> : getAccount() ? <ToSchedule /> : <AllPlans />;
}

// ---- what is ahead: Friends, Schedule for a signed-in golfer; a guest sees the plans this phone answered ----
function ToSchedule() { useEffect(() => { location.replace("#/friends/schedule"); }, []); return null; }
function AllPlans() {
  const [d, setD] = useState<{ plans: Plan[]; invites: WaitingInvite[]; failed?: boolean } | null>(null);
  const load = useCallback(() => { setD(null); void upcoming().then(setD); }, []);
  useEffect(load, [load]);
  useRefresh(async () => { const r = await upcoming(); if (!r.failed) setD(r); return !r.failed; }); // a failed refresh keeps the list
  const next = (d?.plans || []).filter((p) => !isPast(p)).sort(bySoonest), past = (d?.plans || []).filter(isPast).sort((a, b) => bySoonest(b, a));
  return (
    <Frame title="Upcoming rounds" back={goBack}><div className="panel">
      <button className="primary" onClick={() => invitePlay()} data-testid="pl-new"><Plus size={18} aria-hidden="true" /> Invite to play</button>
      {!d ? <p className="hint">Loading…</p> : d.failed ? <><p className="hint">Couldn't load your rounds.</p><button className="ghostbtn" onClick={load}>Try again</button></> : (<>
        {d.invites.map((x) => <InviteRow key={x.token} x={x} onGone={() => setD({ ...d, invites: d.invites.filter((y) => y.token !== x.token) })} />)}
        {next.map((p) => <PlayRow key={p.id} p={p} />)}
        {!next.length && !d.invites.length && <p className="hint" data-testid="pl-none">Nothing planned yet.</p>}
        {past.length > 0 && <><h3 className="pl-h">Earlier</h3>{past.map((p) => <PlayRow key={p.id} p={p} />)}</>}
      </>)}
    </div></Frame>
  );
}

// ---- propose a round ----
const seedOf = (p: PickedGolfer): Seed => (p.acctId ? { name: p.name, friend: p.acctId } : { name: p.name }); // the server ties a golfer to their account only while they are an accepted friend
function NewPlan() {
  const [draft] = useState(takeDraft);
  const [v, setV] = useState<PlayFields>({ course: draft.course || null, date: "", time: "", holes: draft.holes || 18 });
  const [people, setPeople] = useState<Seed[]>(draft.people || []);
  const [more, setMore] = useState(false), [title, setTitle] = useState(""), [note, setNote] = useState(""), [booked, setBooked] = useState(false);
  const [pick, setPick] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const src = useGolferSources(!!getAccount());
  const keys = new Set([nameKey(golfName() || ""), ...people.map((p) => (p.friend ? acctKey(p.friend) : nameKey(p.name)))]);
  if (!getAccount()) return <Frame title="Plan a Round" back={goBack}><div className="panel"><AccountRequired title="Sign in to plan a round" body="Your friends can answer without an account." returnTo="#/play/new" /></div></Frame>;
  const go = async () => {
    setBusy(true); setErr("");
    const r = await playMake({ ...v, date: v.date || null, time: v.time || null, title, note, booked, people, again: draft.again });
    if (!r.ok) { setBusy(false); setErr(playErr(r.error)); return; }
    if (r.friends.length) { const t = await mintInvite(`#/play/${r.plan.id}`); if (t) await sendInvite(t.token, r.friends); }
    try { sessionStorage.setItem("gs:playShare", r.plan.id); } catch { /* */ }
    location.replace(`${location.pathname}${location.search}#/play/${r.plan.id}`);
  };
  return (
    <Frame title="Plan a Round" back={goBack}><div className="panel" data-testid="pl-form">
      <label className="field"><span>Name</span><input className="pl-in" value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} placeholder="Golf" data-testid="pl-name-in" /></label>
      <PlayForm v={v} set={setV} />
      <div className="field"><span>Golfers</span>
        {draft.again && <p className="hint left" data-testid="pl-again">Everyone from last time is invited.</p>}
        {people.map((p, i) => <div className="selp" key={(p.friend || "") + p.name}><span className="ag-av sm" aria-hidden="true">{p.name.slice(0, 1).toUpperCase()}</span><span className="selp-nm">{p.name}</span><button className="rm" aria-label={`Remove ${p.name}`} onClick={() => setPeople(people.filter((_, k) => k !== i))}><X size={15} /></button></div>)}
        <button className="addgolfers" onClick={() => setPick(true)}><Search size={16} /> Add golfers</button>
      </div>
      <button className={`disclose ${more ? "open" : ""}`} aria-expanded={more} onClick={() => setMore(!more)}><span>Note, tee time</span><span className="dl-r">optional</span></button>
      {more && <div className="pl-more">
        <label className="field"><span>Note</span><input className="pl-in" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Meet at the range at 8" /></label>
        <label className="fr-toggle"><span><b>I have booked this tee time</b></span><input type="checkbox" className="gs-switch" checked={booked} onChange={(e) => setBooked(e.target.checked)} /></label>
      </div>}
      {err && <p className="err" role="alert">{err}</p>}
      <button className="primary" disabled={busy} onClick={go} data-testid="pl-create">{busy ? "Creating…" : "Create and invite"}</button>
      <p className="hint">Doesn't book a tee time.</p>
      <AddGolfers open={pick} onClose={() => setPick(false)} friends={src.friends} recent={src.recent} signedIn={src.signedIn} existingKeys={keys} maxAdd={Math.max(0, 23 - people.length)} fullNote="That's the most for one plan."
        onConfirm={(ps) => setPeople([...people, ...ps.map((p) => seedOf(p))])} />
    </div></Frame>
  );
}

// ---- one plan ----
const sugText = (s: Suggestion) => [s.date && s.time ? `${dateText(s.date)} at ${timeText(s.time)}` : s.date ? dateText(s.date) : s.time ? timeText(s.time) : "", s.course?.name].filter(Boolean).join(", ");
const GROUPS: { r: Reply | null; label: string }[] = [{ r: "in", label: "In" }, { r: "maybe", label: "Maybe" }, { r: "out", label: "Can't make it" }, { r: null, label: "No answer yet" }];

function OnePlan({ id }: { id: string }) {
  const [p, setP] = useState<Plan | null>(null), [err, setErr] = useState(""), [gone, setGone] = useState("");
  const [busy, setBusy] = useState(""), [name, setName] = useState(""), [pid, setPid] = useState<string | undefined>();
  const [sheet, setSheet] = useState<"" | "invite" | "edit" | "suggest" | "people">("");
  const [f, setF] = useState<PlayFields>({ course: null, date: "", time: "", holes: 18 });
  const [wx, setWx] = useState<{ lowF: number; highF: number; rainPct: number | null; windMph: number; by?: string } | null>(null);
  const src = useGolferSources(sheet === "people");
  const load = useCallback(async () => { const r = await playGet(id); if (r.ok) { setP(r.plan); setGone(""); } else setGone(r.error); }, [id]);
  useRefresh(async () => { const r = await playGet(id); if (r.ok) { setP(r.plan); setGone(""); } else if (r.error === "gone" || r.error === "cancelled") setGone(r.error); return !!r.ok; });
  useEffect(() => { void load(); }, [load]);
  // Someone else's answer shows up when the golfer comes back to the page.
  useEffect(() => { const on = () => { if (document.visibilityState === "visible") void load(); }; document.addEventListener("visibilitychange", on); return () => document.removeEventListener("visibilitychange", on); }, [load]);
  useEffect(() => { try { if (p?.organizer && sessionStorage.getItem("gs:playShare") === id) { sessionStorage.removeItem("gs:playShare"); setSheet("invite"); } } catch { /* */ } }, [p?.organizer, id]);
  const spot = p ? [p.date, p.time, p.course?.lat].join() : "";
  useEffect(() => { setWx(null); if (!p?.date || p.course?.lat == null || p.cancelled || isPast(p)) return; let on = true; void playOutlook(id).then((r) => { if (on && r.ok) setWx(r); }); return () => { on = false; }; }, [id, spot, p?.cancelled]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!p) return <Frame title="Planned round" back={goBack}><div className="panel">{!gone ? <p className="hint">Loading…</p> : <><p className="hint" role="alert" data-testid="pl-gone">{playErr(gone)}</p>{gone === "gone" || gone === "cancelled" ? <HomeLink /> : <button className="ghostbtn" onClick={load}>Try again</button>}</>}</div></Frame>;

  const me = p.people.find((x) => x.pid === p.me), past = isPast(p), org = p.organizer, open = !p.cancelled && !past;
  const run = async (key: string, q: Promise<any>) => { setBusy(key); setErr(""); const r = await q; setBusy(""); if (r.ok) setP(r.plan); else { setErr(playErr(r.error)); if (r.error === "cancelled") void load(); } return r.ok as boolean; };
  const listed = !me ? p.people.filter((x) => x.open) : [];
  const reply = async (r: Reply, sug?: Suggestion | null) => {
    if (!me && !getAccount() && !pid && !name.trim()) { setErr(playErr("name")); return false; }
    const ok = await run(r, playReply(id, { reply: r, name: name.trim() || undefined, pid, ...(sug !== undefined ? { sug } : {}) }));
    if (ok && !getAccount()) keepGuestPlay(id);
    return ok;
  };
  const link = `${location.origin}/#/play/${id}`, gcal = googleCalendarUrl({ ...p, title: p.named ? p.title : "" }, link);
  const editing = () => { setF({ course: p.course, date: p.date || "", time: p.time || "", holes: p.holes }); setSheet("edit"); };
  const begin = () => beginPlay(p);
  const row = (x: PlayPerson) => (
    <li key={x.pid} data-person={x.name}><span className="ag-av sm" aria-hidden="true">{x.name.slice(0, 1).toUpperCase()}</span>
      <span className="pl-pn"><b>{x.name}{x.pid === p.me ? " (you)" : ""}</b>{x.org && <small>Organizer</small>}{x.old && open && <small>Answered before the change</small>}{x.sug && <small className="pl-sug">Suggests {sugText(x.sug)}</small>}</span>
      {org && open && x.sug && <button className="fr-btn" disabled={!!busy} onClick={() => run("use", playEdit(id, x.sug))} data-testid="pl-use">Use this</button>}</li>
  );
  return (
    <Frame title="Planned round" back={goBack}><div className="panel" data-testid="pl-plan" data-rev={p.rev}>
      <h1 className="pl-title">{p.title}{org && open && <button className="pl-rename" aria-label="Rename this round" disabled={!!busy} onClick={async () => { const t = await askText("Everyone's answers stay as they are.", { title: "Name this round", initial: p.named ? p.title : "", placeholder: "Golf", confirmLabel: "Save", line: 60 }); if (t !== null) void run("title", playEdit(id, { title: t.trim() })); }} data-testid="pl-rename"><Pencil size={17} aria-hidden="true" /></button>}</h1>
      <p className="pl-by">{org ? "You are organizing" : `From ${p.by}`}</p>
      <dl className="pl-facts">
        <div><CalendarPlus size={18} aria-hidden="true" /><dt className="sr-only">When</dt><dd data-testid="pl-when">{whenText(p)}</dd></div>
        <div><MapPin size={18} aria-hidden="true" /><dt className="sr-only">Where</dt><dd data-testid="pl-where">{p.course ? <>{p.course.name}{p.course.where && <small>{p.course.where}</small>}</> : "Course to be decided"}</dd></div>
        <div><Flag size={18} aria-hidden="true" /><dt className="sr-only">Holes</dt><dd>{p.holes} holes</dd></div>
        {wx && <div data-testid="pl-wx"><CloudSun size={18} aria-hidden="true" /><dt className="sr-only">Forecast</dt><dd>{wx.lowF === wx.highF ? wx.lowF : `${wx.lowF} to ${wx.highF}`}°F, {wx.rainPct != null ? `${wx.rainPct}% chance of rain, ` : ""}wind to {wx.windMph} mph<small>Forecast by {wx.by === "nws" ? <a href="https://www.weather.gov/" target="_blank" rel="noreferrer">the National Weather Service</a> : <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>}</small></dd></div>}
      </dl>
      {p.note && <p className="pl-note">{p.note}</p>}
      <p className={"pl-state" + (p.booked && open ? " on" : "")} data-testid="pl-state">{p.cancelled ? "This round was cancelled." : p.booked ? `Tee time booked by ${org ? "you" : p.by}.` : `${p.final ? "Final plan. " : ""}Proposed time, no tee time booked.`}</p>

      {p.started ? (
        <div className="pl-start"><b>The round has started.</b>{p.code ? <button className="primary" data-testid="pl-open" onClick={() => { try { localStorage.removeItem(`gs:ended:${p.code}`); } catch { /* */ } location.hash = `#/r/${p.code}`; }}><PlayIcon size={17} aria-hidden="true" /> Open the round</button> : <span data-testid="pl-nocode">{p.late ? `You answered after it began. Ask ${p.by} to share the round with you.` : me?.reply === "in" ? "The plan changed since you answered. Say you're in again to join it." : "Say you're in to join it."}</span>}</div>
      ) : org && open ? <button className="primary" onClick={begin} data-testid="pl-begin"><PlayIcon size={17} aria-hidden="true" /> Start this round</button> : null}

      {!org && open && (
        <section className="pl-reply" aria-label="Your answer">
          <h3 className="pl-q">{me?.reply ? (me.old ? "The plan changed. Still in?" : "Your answer") : "Can you make it?"}</h3>
          {!me && !getAccount() && (<>
            {listed.length > 0 && <div className="pl-names" role="group" aria-label="Which one are you?">{listed.map((x) => <button key={x.pid} className={pid === x.pid ? "on" : ""} aria-pressed={pid === x.pid} onClick={() => { setPid(pid === x.pid ? undefined : x.pid); setName(""); }}>{x.name}</button>)}</div>}
            {!pid && <label className="field"><span>{listed.length ? "Or your name" : "Your name"}</span><input className="pl-in" value={name} maxLength={40} autoComplete="name" onChange={(e) => { setName(e.target.value); setErr(""); }} data-testid="pl-name" /></label>}
          </>)}
          <div className="pl-answers" role="group" aria-label="Your answer">{(["in", "maybe", "out"] as const).map((r) => { const on = me?.reply === r && !me.old; return <button key={r} className={on ? "on" : ""} aria-pressed={on} disabled={!!busy} data-testid={`pl-r-${r}`} onClick={() => reply(r)}>{on && <Check size={16} aria-hidden="true" />}{REPLY_LABEL[r]}</button>; })}</div>
          {me?.sug ? <p className="pl-mine">You suggested {sugText(me.sug)}. <button className="linkbtn" onClick={() => reply(me.reply || "maybe", null)}>Take it back</button></p>
            : <button className="linkbtn pl-suggest" onClick={() => { setF({ course: null, date: "", time: "", holes: p.holes }); setSheet("suggest"); }} data-testid="pl-suggest">Suggest another time or course</button>}
        </section>
      )}
      {err && <p className="err" role="alert">{err}</p>}

      <section aria-label="Golfers">
        {GROUPS.map((g) => { const xs = p.people.filter((x) => x.reply === g.r); return xs.length ? <div key={g.label}><h3 className="pl-h">{g.label} <i>{xs.length}</i></h3><ul className="pl-people" data-group={g.r || "none"}>{xs.map(row)}</ul></div> : null; })}
      </section>

      {open && (<>
        {org && <div className="pl-acts">
          <button className="fr-btn" onClick={() => setSheet("invite")} data-testid="pl-invite"><Send size={16} aria-hidden="true" /> Invite</button>
          <button className="fr-btn" onClick={editing} data-testid="pl-edit"><Pencil size={16} aria-hidden="true" /> Change</button>
          <button className="fr-btn" onClick={() => setSheet("people")} data-testid="pl-people"><UserMinus size={16} aria-hidden="true" /> Golfers</button>
        </div>}
        {p.date && <><h3 className="pl-h">Add to your calendar</h3><div className="pl-acts" data-testid="pl-cal">
          <a className="fr-btn" href={`/api/play/${id}?format=ics`} download={`golf-${p.date}.ics`} data-testid="pl-ics"><Download size={16} aria-hidden="true" /> Phone calendar</a>
          <a className="fr-btn" href={gcal!} target="_blank" rel="noreferrer" data-testid="pl-gcal"><CalendarPlus size={16} aria-hidden="true" /> Google Calendar</a></div>
          <p className="hint left">If the plan changes, add it again.</p></>}
        {org && (<>
          {p.date && p.course && <label className="fr-toggle"><span><b>This is the final plan</b></span><input type="checkbox" className="gs-switch" checked={p.final} disabled={!!busy} onChange={(e) => run("final", playEdit(id, { final: e.target.checked }))} data-testid="pl-final" /></label>}
          <label className="fr-toggle"><span><b>I have booked this tee time</b></span><input type="checkbox" className="gs-switch" checked={!!p.booked} disabled={!!busy} onChange={(e) => run("booked", playEdit(id, { booked: e.target.checked }))} data-testid="pl-booked" /></label>
          <button className="ghostbtn" data-testid="pl-cancel" onClick={async () => { if (await askConfirm("Everyone who opens it will see that it is off.", { title: "Cancel this round?", confirmLabel: "Cancel round", danger: true })) void run("cancel", playCancel(id)); }}>Cancel this round</button>
        </>)}
      </>)}
      {org && !open && <button className="primary" data-testid="pl-again-btn" onClick={() => invitePlay({ again: id, course: p.course, holes: p.holes })}><RotateCcw size={17} aria-hidden="true" /> Invite the same group again</button>}
      {!org && <InviteHint />}

      {sheet === "invite" && <InviteSheet heading="Invite to play" to={`#/play/${id}`} title={p.title} text={inviteText({ ...p, title: p.named ? p.title : "" })} caption="Scan to answer" onClose={() => setSheet("")} />}
      {(sheet === "edit" || sheet === "suggest") && (
        <Sheet title={sheet === "edit" ? "Change the plan" : "Suggest a change"} onClose={() => setSheet("")} testId="pl-sheet"
          foot={<button className="primary" disabled={!!busy || (sheet === "suggest" && !f.course && !f.date && !f.time)} data-testid="pl-save" onClick={async () => {
            const b = { course: f.course, date: f.date || null, time: f.time || null };
            if (await (sheet === "edit" ? run("edit", playEdit(id, { ...b, holes: f.holes })) : reply(me?.reply || "maybe", b))) setSheet("");
          }}>{sheet === "edit" ? "Save" : "Send suggestion"}</button>}>
          {sheet === "suggest" && !me && !getAccount() && !pid && <label className="field"><span>Your name</span><input className="pl-in" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>}
          <PlayForm v={f} set={setF} suggest={sheet === "suggest"} />
          {err && <p className="err" role="alert">{err}</p>}
        </Sheet>
      )}
      {org && <PeopleSheet open={sheet === "people"} p={p} src={src} busy={!!busy} onClose={() => setSheet("")} run={run} />}
    </div></Frame>
  );
}
function InviteHint() { const [c] = useState(() => { try { return sessionStorage.getItem("gs:inviteCode") || ""; } catch { return ""; } }); return c ? <InstalledHint code={c} /> : null; }

function PeopleSheet({ open, p, src, busy, onClose, run }: { open: boolean; p: Plan; src: ReturnType<typeof useGolferSources>; busy: boolean; onClose: () => void; run: (k: string, q: Promise<any>) => Promise<boolean> }) {
  const [pick, setPick] = useState(false);
  if (!open) return null;
  const add = async (ps: PickedGolfer[]) => {
    const seeds = ps.map((x) => seedOf(x)); if (!(await run("people", playPeople(p.id, { add: seeds })))) return "That didn't go through. Try again.";
    const fr = seeds.flatMap((s) => (s.friend ? [s.friend] : [])); if (fr.length) { const t = await mintInvite(`#/play/${p.id}`); if (t) await sendInvite(t.token, fr); }
    return true;
  };
  return (<>
    {!pick && <Sheet title="Golfers" onClose={onClose} testId="pl-people-sheet">
      <ul className="pl-people">{p.people.map((x) => <li key={x.pid}><span className="pl-pn"><b>{x.name}</b><small>{x.reply ? REPLY_LABEL[x.reply] : "No answer yet"}</small></span>{!x.org && <button className="fr-btn" disabled={busy} onClick={() => run("people", playPeople(p.id, { remove: x.pid }))} aria-label={`Remove ${x.name}`}>Remove</button>}</li>)}</ul>
      <button className="addgolfers" onClick={() => setPick(true)}><Search size={16} /> Add golfers</button>
    </Sheet>}
    <AddGolfers open={pick} onClose={() => setPick(false)} friends={src.friends} recent={src.recent} signedIn={src.signedIn} existingKeys={new Set(p.people.map((x) => nameKey(x.name)))} maxAdd={Math.max(0, 24 - p.people.length)} fullNote="That's the most for one plan." onConfirm={add} />
  </>);
}
