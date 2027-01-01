// P18 M6 — joining a league by its link or code, as the league wants it: at once, after a yes, or from a waiting list.
import { useEffect, useState } from "react";
import { askConfirm, askNotice } from "../ui/ask9";
import { fmtIndex } from "../../lib/golf";
import { joinLook, joinLeave, joinLeagueByCode, fileWithAccount, type JoinLook, type JoinView, type MyLeague } from "../../lib/leagues";

const nth = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th"}`;
export const joinSay = (l: { mine?: string; place?: number }) => l.mine === "asked" ? "You asked to join. The league will answer." : l.mine ? `You are ${nth(l.place || 1)} on the waiting list.` : "";

/** The page behind `#/leagues/CODE` for a golfer who is not in the league. */
export function LeagueJoinCard({ code, name, hcp, say, onJoined, onState }: { code: string; name: string; hcp: number | null; say: (error: string) => string; onJoined: (l: MyLeague) => void; onState: (there: boolean) => void }) {
  const [l, setL] = useState<JoinLook | null>(null), [busy, setBusy] = useState(false), [msg, setMsg] = useState("");
  const look = async (live = () => true) => { const r = await joinLook(code); if (!live()) return; setL(r); onState(!!r); if (r?.mine) fileWithAccount(code, r.name); }; // (so that it opens by itself once there is a place)
  useEffect(() => { let on = true; void look(() => on); return () => { on = false; }; }, [code]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!l) return null;
  const go = async () => { setBusy(true); setMsg(""); const r = await joinLeagueByCode(code, name, hcp); if (r && "code" in r) return onJoined(r); const e = r && "error" in r ? r.error : "offline"; await look(); setBusy(false); if (e !== "asked" && e !== "waiting") setMsg(say(e)); };
  const leave = async () => { setBusy(true); await joinLeave(code); await look(); setBusy(false); };
  return (
    <section className="lgx-card" data-testid="league-join">
      <h3 className="lgx-h">{l.name}</h3>
      {l.mine ? <><p className="lgx-empty" role="status">{joinSay(l)}</p><button className="lgx-btn" disabled={busy} onClick={leave}>{l.mine === "asked" ? "Take back" : "Leave the list"}</button></>
        : l.how === "closed" ? <p className="lgx-empty" role="status">This league is not taking new golfers.</p>
        : <>{l.how === "open" && l.full && <p className="lgx-empty">Every place is taken.</p>}<button className="lgx-btn primary-ish" disabled={busy} onClick={go}>{l.how === "ask" ? "Ask to join" : l.full ? "Join the waiting list" : "Join"}</button>
          <p className="lgx-help">As <b>{name}</b>{hcp != null ? <>, index <b>{fmtIndex(hcp)}</b></> : null}</p></>}
      {msg && <p className="err" role="alert">{msg}</p>}
    </section>
  );
}

/** For those who run the league, above its roster: who waits for an answer. */
export function LeagueWaiting({ join, members, act }: { join: JoinView; members: number; act: (op: string, b: any) => Promise<string> }) {
  const [busy, setBusy] = useState(""); if (!join.waiting.length) return null;
  const answer = async (id: string, yes: boolean, who: string) => { if (!yes && !(await askConfirm("They can ask again.", { title: `Decline ${who}?`, confirmLabel: "Decline" }))) return; setBusy(id); const e = await act("join.answer", { id, yes }); setBusy(""); if (e) void askNotice(e); };
  return (
    <section className="lgx-col" data-testid="league-waiting">
      <h3 className="lgx-h">{join.how === "ask" ? "Asked to join" : "Waiting list"} <span className="lgx-count">{join.waiting.length}</span></h3>
      {join.waiting.map((w) => <div className="lgx-subrow lgj-row" key={w.id}><span><b>{w.name}</b><em>{w.hcp != null ? `Index ${fmtIndex(w.hcp)} · ` : ""}{new Date(w.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</em></span>
        <div><button className="lgx-btn sm" disabled={!!busy} onClick={() => answer(w.id, false, w.name)} aria-label={`Decline ${w.name}`}>Decline</button><button className="lgx-btn sm primary-ish" disabled={!!busy} onClick={() => answer(w.id, true, w.name)} aria-label={`Accept ${w.name}`}>Accept</button></div></div>)}
      {join.cap != null && members >= join.cap && <p className="lgx-note">{members} of {join.cap} places taken</p>}
    </section>
  );
}

const HOW: [JoinView["how"], string][] = [["open", "Open"], ["ask", "Ask first"], ["closed", "Closed"]];
/** In the league's invite sheet: who may join by the code, and how many places. */
export function LeagueJoinRule({ join, act }: { join: JoinView; act: (op: string, b: any) => Promise<string> }) {
  const [cap, setCap] = useState(join.cap == null ? "" : String(join.cap)), [bad, setBad] = useState("");
  const set = async (how: string, places: string) => setBad(await act("join.set", { how, cap: places === "" ? null : Number(places) }));
  return (
    <div className="lgj-rule" data-testid="league-join-rule">
      <div className="seg" role="group" aria-label="Joining with the code">{HOW.map(([k, s]) => <button key={k} className={`seg-btn${join.how === k ? " on" : ""}`} aria-pressed={join.how === k} onClick={() => { if (join.how !== k) void set(k, cap); }}>{s}</button>)}</div>
      {join.how !== "closed" && <label className="lgj-cap">Places<input className="lgx-in" inputMode="numeric" placeholder="Any" value={cap} maxLength={3} onChange={(e) => setCap(e.target.value.replace(/\D/g, ""))} onBlur={() => { if (cap !== (join.cap == null ? "" : String(join.cap))) void set(join.how, cap); }} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} /></label>}
      {bad && <p className="err" role="alert">{bad}</p>}
    </div>
  );
}
