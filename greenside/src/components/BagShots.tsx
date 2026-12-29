// P16-B — what a golfer's tracked shots add to My Bag: one line under a club, the numbers behind it in the club's own form,
// and one closed line at the foot of the bag for the shots themselves. The rules are in src/lib/shotRules.ts.
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ChevronDown, X } from "lucide-react";
import type { Club } from "../lib/bag";
import { bagEnd, carryOf } from "../lib/caddie";
import { fromYards, unitLabel, type DistUnit } from "../lib/prefs";
import { LEVEL_WORD, levelWhy, worthOffering, type ClubDist, type ShotRow, MIN_SHOTS, sideWords } from "../lib/shotRules";
import { claimable, claimShots, countEarly, deleteAllShots, deleteEarly, deleteShot, early, deleteStrays, myClubs, refuseClaim, shotTotal, shotsVersion, strays, subscribeShots, syncShots } from "../lib/shotStore";
import { askConfirm, askNotice } from "./ui/ask9";

export const useShotsVersion = () => useSyncExternalStore(subscribeShots, shotsVersion, shotsVersion);
export function useMyClubs(): Map<string, ClubDist> { const v = useShotsVersion(); return useMemo(myClubs, [v]); }
const FULL = "Not deleted. This phone's storage is full.";
const shots = (n: number) => `${n} shot${n === 1 ? "" : "s"}`;
export const offered = (c: Club, d: ClubDist | undefined) => worthOffering(d, bagEnd(c), !c.carryEst || !!c.fromShots, c.kept);

/** Under the club's name. */
export function TrackedLine({ c, d, unit, onUse }: { c: Club; d: ClubDist | undefined; unit: DistUnit; onUse: () => void }) {
  if (!d || c.type === "putter") return null;
  return (
    <div className="bagrow-meta bag-tracked" data-testid="bag-tracked">
      <span>Tracked {fromYards(d.mid, unit)}</span><span className={"lvl lvl-" + d.level}>{LEVEL_WORD[d.level]}</span>
      {offered(c, d) && <button type="button" className="bag-use" data-testid="bag-use" onClick={onUse} aria-label={`Use ${fromYards(d.mid, unit)} ${unitLabel(unit)} for ${c.name}`}>Use {fromYards(d.mid, unit)}?</button>}
    </div>
  );
}

/** In the club's form: what the shots say, how sure that is, and the shots themselves. */
export function ShotsPanel({ c, d, unit, taken, onTake, onKeep }: { c: Club; d: ClubDist; unit: DistUnit; taken: boolean; onTake: () => void; onKeep: () => void }) {
  const u = unitLabel(unit), y = (n: number) => fromYards(n, unit), day = (t: number) => new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  const tooFar = !!c.fromShots && !c.carryEst && Number(c.carry) > Number(c.total);
  const list = [...d.used.map((x) => ({ x, out: false })), ...d.left.map((x) => ({ x, out: true }))].sort((a, b) => b.x.at - a.x.at);
  const drop = async (x: ShotRow) => { if ((await askConfirm(`Delete this ${y(x.d)} ${u} shot from ${day(x.at)}?`, { confirmLabel: "Delete", danger: true })) && !deleteShot(x)) await askNotice(FULL); };
  return (
    <section className="bagf-shots" data-testid="club-shots" aria-label="From your shots">
      <div className="bagf-shots-hd"><b>{y(d.mid)} {u}</b><span>where your shots finish, roll included. Usually {y(d.lo)} to {y(d.hi)}.</span></div>
      <p><span className={"lvl lvl-" + d.level}>{LEVEL_WORD[d.level]}</span> {levelWhy(d)}</p>
      {d.side ? <p data-testid="club-side"><span className={"lvl lvl-" + d.side.level}>{LEVEL_WORD[d.side.level]}</span> Against your target, usually {sideWords(d.side.lo, d.side.hi, y)}. {levelWhy(d.side).replace(" shots ", " shots with a target ")}</p>
        : <p data-testid="club-side-none">Left and right needs {MIN_SHOTS} shots with a target set on the map before you hit. You have {d.aimed}.</p>}
      {tooFar && <p data-testid="club-carry-long">You carry it {y(Number(c.carry))} in your bag, farther than your shots finish. The caddie uses about {y(carryOf(c, Number(c.total)))}.</p>}
      {offered(c, d) && !taken && <div className="bagf-shots-go"><button type="button" className="ghostbtn" data-testid="club-shots-use" onClick={onTake}>Use {y(d.mid)}</button><button type="button" className="ghostbtn" data-testid="club-shots-keep" onClick={onKeep}>Keep mine</button></div>}
      <details><summary>{shots(list.length)}<ChevronDown size={18} aria-hidden="true" /></summary>
        <ul>{list.map(({ x, out }) => <li key={x.r + x.id} className={out ? "out" : ""}><b>{y(x.d)}</b><span>{day(x.at)}, hole {x.h}{x.s != null ? `, ${x.s ? `${y(Math.abs(x.s))} ${x.s > 0 ? "right" : "left"}` : "on line"}` : ""}{out ? ". Not counted" : ""}</span><button type="button" onClick={() => void drop(x)} aria-label={`Delete the ${y(x.d)} ${u} shot from ${day(x.at)}`}><X size={16} aria-hidden="true" /></button></li>)}</ul>
        {d.left.length > 0 && <p className="hint left">Part swings, mishits and missed marks are not counted.</p>}
      </details>
    </section>
  );
}

/** At the foot of the bag: the shots as a whole. Nothing is shown to a golfer who has none. */
export function ShotsFoot() {
  const v = useShotsVersion(), [busy, setBusy] = useState(false); const { total, offer, lost, before } = useMemo(() => ({ total: shotTotal(), offer: claimable(), lost: strays(), before: early() }), [v]);
  useEffect(() => { void syncShots(); }, []); // shots marked on their other phone
  const all = async () => { if (!(await askConfirm(`Delete all ${shots(total)} you have tracked? The distances in your bag stay as they are.`, { confirmLabel: "Delete", danger: true }))) return; setBusy(true); const r = await deleteAllShots(); setBusy(false); if (r === "failed") await askNotice(FULL); else if (r === "pending") await askNotice("Deleted on this phone. Your account and other phones follow when you have signal.", { title: "Deleted" }); };
  const loose = async () => { if (await askConfirm(`Delete ${shots(lost)} that are not counted?`, { confirmLabel: "Delete", danger: true })) deleteStrays(); };
  const dropEarly = async () => { if (await askConfirm(`Delete ${shots(before)} that are not counted?`, { confirmLabel: "Delete", danger: true })) deleteEarly(); };
  return (<>
    {offer.shots > 0 && <div className="bag-claim" data-testid="bag-claim"><p><b>{shots(offer.shots)} marked while you were signed out,</b> in {offer.rounds === 1 ? "a round" : `${offer.rounds} rounds`} saved to your account. Are they yours?</p><div><button className="ghostbtn" onClick={refuseClaim}>Not mine</button><button className="primary" data-testid="bag-claim-yes" onClick={() => claimShots()}>Add them</button></div></div>}
    {(total > 0 || lost > 0 || before > 0) && <details className="bag-shots" data-testid="bag-shots"><summary>Tracked shots<ChevronDown size={18} aria-hidden="true" /></summary>
      {total > 0 && <div><span>{shots(total)}, seen only by you</span><button className="ghostbtn" disabled={busy} onClick={() => void all()}>Delete all</button></div>}
      {before > 0 && <div className="bag-early" data-testid="bag-early"><span>{shots(before)} on this phone may be from before you deleted all. Not counted.</span><button className="ghostbtn" onClick={() => { if (!countEarly()) void askNotice("Not changed. This phone's storage is full."); }}>Count {before === 1 ? "it" : "them"}</button><button className="ghostbtn" onClick={() => void dropEarly()}>Delete</button></div>}
      {lost > 0 && <div data-testid="bag-strays"><span>{shots(lost)} on this phone could not be matched to your golf. Not counted.</span><button className="ghostbtn" onClick={() => void loose()}>Delete</button></div>}
    </details>}
  </>);
}
