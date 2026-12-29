// P13 I — the Smart Caddie on the hole view: one small block under the distances (plays like, club) that opens a sheet
// with the reasons, the lie and the wind. All the thinking is in src/lib/caddie.ts; this file only shows it.
import { useEffect, useMemo, useState } from "react";
import { Minus, Plus, Wind as WindIcon } from "lucide-react";
import { Sheet } from "../ui/Sheet";
import { advise, bearingOf, caddieClubs, guessLie, hazardList, hazardsOnLine, spreadOf, widthOf, windWords, ydsOf, LIE_LABEL, type Advice, type HazardRow, type Spread, type HoleShapes, type LL, type Lie, type Pick, type Wind } from "../../lib/caddie";
import { setMyWind, wxSource, type CourseWx } from "../../lib/useCourseWeather";
import { estimateBag, type Club } from "../../lib/bag";
import { offered, useMyClubs } from "../BagShots"; import { LEVEL_WORD, RELIABLE_SHOTS, sideWords, type ClubDist } from "../../lib/shotRules"; // P16-B
import { dispDist, dispUnit } from "../../lib/prefs";

export type CaddieProps = { bag: Club[]; wx: CourseWx | null; myWind: Wind | null; onOff?: () => void };
export type CaddieShot = {
  hole: HoleShapes & { ref?: number }; num: number; from: LL | null; me: { ll: LL; acc?: number } | null; target: LL | null; toGreen: boolean; green: LL | null;
  yds: number | null; front: number | null; back: number | null; fresh: boolean;
};
/** Where a golfer who cannot reach the green is really playing to: along the mapped line of the hole, `d` yards out. */
export function aimAlong(line: LL[] | undefined, from: LL, to: LL, d: number): LL {
  const pts = Array.isArray(line) && line.length >= 2 ? line : [from, to], left = ydsOf(from, to);
  for (let i = 1; i < pts.length; i++) for (let k = 0; k <= 40; k++) { const p: LL = [pts[i - 1][0] + ((pts[i][0] - pts[i - 1][0]) * k) / 40, pts[i - 1][1] + ((pts[i][1] - pts[i - 1][1]) * k) / 40]; if (ydsOf(p, to) < left && ydsOf(from, p) >= d) return p; }
  return to;
}
/** Where the shot starts, where it is played to, the green, and the spot the golfer chose (null = none). */
export type CaddieLine = { from: LL; aim: LL; green: LL | null; landing: LL | null; hole: HoleShapes; gps: boolean; fresh: boolean; mapped: boolean };
export type CaddieView = Advice & { shots?: ClubDist; stale?: boolean; line: CaddieLine } & { lie: Lie; lieSure: boolean; lieWhy: string; setLie: (l: Lie | null) => void; lieSet: boolean; wind: Wind | null; bearing: number | null };

export function useCaddie(c: CaddieProps | null | undefined, s: CaddieShot): CaddieView | null {
  const [mine, setMine] = useState<{ lie: Lie; num: number; at: LL | null } | null>(null);
  const clubs = useMemo(() => caddieClubs(c?.bag || []), [c?.bag]), dist = useMyClubs(), spread = useMemo(() => new Map([...dist].map(([k, d]) => [k, spreadOf(d)!] as [string, Spread])), [dist]);
  const guess = useMemo(() => guessLie(s.me ? s.me.ll : null, s.me ? (s.me.acc != null ? s.me.acc * 1.0936 : null) : null, s.hole), [s.me?.ll[0], s.me?.ll[1], s.me?.acc, s.hole]);
  // a lie the golfer set stays until they walk on (15 yards) or change hole
  const kept = mine && mine.num === s.num && (!mine.at || !s.me ? !mine.at === !s.me : ydsOf(mine.at, s.me.ll) < 15) ? mine : null;
  useEffect(() => { if (mine && !kept) setMine(null); }, [mine, kept]);
  const reach = clubs.length ? clubs[0].total : 0, on = !!c && s.yds != null && !!s.from && !!s.target, aim: LL = !on ? [0, 0] : s.toGreen && reach && s.yds! > reach + 20 ? aimAlong(s.hole.line, s.from!, s.target!, reach) : s.target!;
  // The mapped trouble on this line, and (B7) in each club's own width where its misses are known. Worked out again when the golfer, the target or the bag moves.
  const [hazards, hazardsBy] = useMemo(() => (on ? [hazardsOnLine(s.from!, aim, s.hole), new Map(clubs.flatMap((x) => { const w = widthOf(spread.get(x.id) || null); return w ? [[x.id, hazardsOnLine(s.from!, aim, s.hole, w)] as const] : []; }))] : [[], new Map()]), [on, s.from?.[0], s.from?.[1], aim[0], aim[1], s.hole, clubs, spread]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!c || s.yds == null || !s.from || !s.target) return null;
  const lie = kept ? kept.lie : guess.lie, lieSure = kept ? true : guess.sure;
  const rep = c.wx && !c.wx.stale ? c.wx : null; // an old report is shown, never used
  const wind: Wind | null = c.myWind || (rep && rep.windMph != null && rep.windDir != null ? { mph: rep.windMph, from: rep.windDir, gust: rep.gustMph } : rep && rep.windMph != null && rep.windMph < 3 ? { mph: 0, from: 0 } : null);
  const bearing = bearingOf(s.from, aim), known = (s.hole.hazards || []).length > 0 || (s.hole.fairways || []).length > 0;
  const line: CaddieLine = { from: s.from, aim, green: s.green, landing: s.toGreen ? null : s.target, hole: s.hole, gps: !!s.me, fresh: s.fresh, mapped: known };
  const a = advise({ yds: s.yds, clubs, spread, hazardsBy, lie, lieSure, accYds: s.me?.acc != null ? s.me.acc * 1.0936 : null, front: s.toGreen ? s.front : null, back: s.toGreen ? s.back : null, toGreen: s.toGreen, hazards, hazardsKnown: known, wind, bearing, tempF: rep?.tempF ?? null });
  if (!s.fresh) a.notes.unshift("Your GPS position is not current, so this may be off.");
  // P16-B — the golfer's own shots with the suggested club: how sure they are, and whether the bag has fallen behind them.
  const own = a.pick ? dist.get(a.pick.club.id) : undefined, inBag = a.pick ? c.bag.find((x) => x.id === a.pick!.club.id) : undefined;
  return { ...a, line, shots: own, stale: !!(own && inBag && offered(inBag, own)), lie, lieSure, lieWhy: kept ? "set by you" : guess.why, lieSet: !!kept, setLie: (l) => setMine(l ? { lie: l, num: s.num, at: s.me ? s.me.ll : null } : null), wind, bearing };
}

const KIND: Record<Pick["kind"], string> = { attack: "", layup: "Lay up", advance: "", partial: "Easy" };
/** The block on the map. Says nothing when there is nothing useful to say. */
export function CaddieBlock({ v, hasBag, onOpen }: { v: CaddieView | null; hasBag: boolean; onOpen: () => void }) {
  if (!v || v.state === "none" && !v.notes.length || v.state === "putt" || v.state === "short") return null;
  const differs = v.plays !== v.actual; const name = v.pick ? v.pick.club.name : v.state === "no-clubs" ? (hasBag ? "Add distances" : "Set up clubs") : "See advice";
  return (
    <button className="gp-club gp-caddie" data-testid="caddie-block" onClick={onOpen}>
      <span className="sr-only">Smart Caddie: </span>
      {differs && <span className="gpcl-plays" data-testid="caddie-plays">Plays <b>{dispDist(v.plays)}</b></span>}
      <span className="gpcl-hdr">{v.pick ? KIND[v.pick.kind] || "Suggested" : "Caddie"}</span>
      <span className="gpcl-name" data-testid="caddie-club">{name}</span>
      <span className="sr-only">. Open for the reasons</span>
    </button>
  );
}

const WHY: Record<string, string> = { wind: "Wind", temp: "Temperature", elevation: "Slope" };
const DIRS: [string, number][] = [["Into me", 0], ["Helping", 180], ["From the left", 270], ["From the right", 90]];
const signed = (n: number) => `${n > 0 ? "+" : "\u2212"}${dispDist(Math.abs(n))}`;

/** What the golfer has asked to see drawn on the hole. Off until they ask, and off again on the next hole. */
export type OnMap = { spread: boolean; hazards: boolean };
const HAZ = { water: "Water", bunker: "Bunker" } as const, FIRST = 5;
/** B8 — how far to each hazard, on request. Straight lines to mapped edges; the club advice above is separate. */
function Hazards({ v, shown, onShow }: { v: CaddieView; shown: boolean; onShow: () => void }) {
  const [all, setAll] = useState(false), l = v.line, u = dispUnit(), rows = useMemo(() => hazardList(l.from, l.aim, l.hole, l.green, l.landing), [l.from[0], l.from[1], l.aim[0], l.aim[1], l.landing?.[0], l.landing?.[1], l.hole]);
  if (!rows.length) return l.mapped ? <p className="cad-hz-none" data-testid="caddie-hazards" data-n="0">No water or sand is mapped ahead of you.</p> : null;
  const spot = (r: HazardRow) => (r.spot === "in" ? "Your target is in it" : r.spot === "past" ? `${dispDist(r.by)} before your target` : r.spot === "short" ? `${dispDist(r.by)} beyond your target` : r.spot === "beside" ? `${dispDist(r.by)} beside your target` : "");
  return (
    <section className="cad-hz" data-testid="caddie-hazards" data-n={rows.length}>
      <div className="cad-hz-hd"><h3>Hazards</h3><button className="ghostbtn" data-testid="hazards-map" aria-pressed={shown} onClick={onShow}>{shown ? "Hide on map" : "Show on map"}</button></div>
      <table><thead><tr><th scope="col"><span className="sr-only">Hazard</span></th><th scope="col">Reach</th><th scope="col">Clear</th><th scope="col">Then left</th></tr></thead><tbody>
        {rows.slice(0, all ? undefined : FIRST).map((r) => <tr key={r.i + ":" + r.reach} data-kind={r.kind} data-side={r.side}><th scope="row"><i className={"hzdot " + r.kind} aria-hidden /><span><b>{r.n > 1 && r.kind === "bunker" ? `${r.n} bunkers` : HAZ[r.kind]}</b> {r.behind ? "behind the green" : r.greenside ? `greenside${r.side === "across" ? "" : ` ${r.side}`}` : r.side}{r.spot && <small>{spot(r)}</small>}</span></th><td>{r.reach ? dispDist(r.reach) : "In it"}</td><td>{dispDist(r.clear)}</td><td>{r.left != null ? dispDist(r.left) : "\u2013"}</td></tr>)}
      </tbody></table>
      {rows.length > FIRST && <button className="ghostbtn cad-hz-more" aria-expanded={all} onClick={() => setAll((x) => !x)}>{all ? "Show fewer" : `Show all ${rows.length}`}</button>}
      <p className="hint left" data-testid="hazards-src">{l.gps ? (l.fresh ? `Measured in ${u} from you to the mapped edges.` : `Approximate: your GPS position is not current.`) : `Approximate: from the mapped tee, not from you.`} Clear is the far edge, not a club's carry.</p>
    </section>
  );
}
/** B4 — the numbers behind the suggested club, from the golfer's own shots. */
function MyShots({ v, shown, onShow }: { v: CaddieView; shown: boolean; onShow: () => void }) {
  const d = v.shots!, s = d.side, sure = d.level === "reliable";
  return (
    <div className="cad-shots" data-testid="caddie-shots">
      <p>Your {d.n} tracked shots usually finish {dispDist(d.lo)} to {dispDist(d.hi)}. <span className={"lvl lvl-" + d.level} data-testid="caddie-level">{LEVEL_WORD[d.level]}</span>{v.stale ? <> <a href="#/bag">Your bag says otherwise</a></> : null}</p>
      {s && <p data-testid="caddie-side">Against your target: usually {sideWords(s.lo, s.hi, dispDist)}. <span className={"lvl lvl-" + s.level}>{s.level === "learning" ? `${LEVEL_WORD.learning}, ${s.n} of ${RELIABLE_SHOTS}` : LEVEL_WORD.reliable}</span></p>}
      {sure && v.pick && <button className="ghostbtn" data-testid="spread-map" aria-pressed={shown} onClick={onShow}>{shown ? "Hide my spread" : "Show my spread on the map"}</button>}
    </div>
  );
}

export function CaddieSheet({ v, c, onClose, targetLabel, onMap, setOnMap }: { v: CaddieView; c: CaddieProps; onClose: () => void; targetLabel: string; onMap: OnMap; setOnMap: (m: OnMap) => void }) {
  const show = (k: keyof OnMap) => { setOnMap({ ...onMap, [k]: !onMap[k] }); if (!onMap[k]) onClose(); }; // asked to see it: the map is what they want next
  const [windOpen, setWindOpen] = useState(false); const [seven, setSeven] = useState(140); const u = dispUnit();
  const line = (p: Pick) => <><b>{p.club.name}</b><span>{p.why}. Carries about {dispDist(p.lands)} {u} here{p.ends - p.lands >= 4 ? `, finishes about ${dispDist(p.ends)}` : ""}.{p.club.estimated ? (p.club.fromShots ? " Its carry is an estimate." : " Its distance is an estimate.") : ""}</span></>;
  const rel = v.wind && v.bearing != null ? ((v.wind.from - v.bearing) % 360 + 360) % 360 : 0, near = DIRS.reduce((a, b) => (Math.abs(((rel - b[1] + 540) % 360) - 180) < Math.abs(((rel - a[1] + 540) % 360) - 180) ? b : a));
  const set = (mph: number, dir: number) => setMyWind({ mph, from: ((v.bearing ?? 0) + dir + 360) % 360 });
  return (
    <Sheet title="Smart Caddie" subtitle={`${dispDist(v.actual)} ${u} ${targetLabel}`} onClose={() => onClose()} testId="caddie-sheet" bodyClassName="cad">
      {v.state === "no-clubs" ? (
        <section className="cad-setup" data-testid="caddie-setup">
          <p><b>How far do you carry a 7 iron?</b> The other clubs are estimated from it. You can change any of them in My Bag.</p>
          <div className="cad-step"><button aria-label="Less" onClick={() => setSeven((x) => Math.max(60, x - 5))}><Minus size={18} /></button><output aria-live="polite">{dispDist(seven)} {u}</output><button aria-label="More" onClick={() => setSeven((x) => Math.min(230, x + 5))}><Plus size={18} /></button></div>
          <button className="primary" data-testid="caddie-setup-go" onClick={() => estimateBag(seven)}>Use this</button>
        </section>
      ) : v.pick ? (
        <section className="cad-main" data-testid="caddie-main">
          <div className="cad-club">{KIND[v.pick.kind] && <span className="cad-kind">{KIND[v.pick.kind]}</span>}<b data-testid="caddie-pick">{v.pick.club.name}</b>{v.pick.club.estimated && !v.pick.club.fromShots ? <span className="cad-est">Estimate</span> : null}</div>
          <p>{v.pick.why}. {v.pick.club.estimated && v.pick.club.fromShots ? `Finishes about ${dispDist(v.pick.ends)} ${u} here. Its carry, about ${dispDist(v.pick.lands)}, is an estimate.` : `Carries about ${dispDist(v.pick.lands)} ${u} here${v.pick.ends - v.pick.lands >= 4 ? `, finishes about ${dispDist(v.pick.ends)}` : ""}.`}</p>
          {v.shots && <MyShots v={v} shown={onMap.spread} onShow={() => show("spread")} />}
        </section>
      ) : null}
      {(v.safe || v.bold) && <ul className="cad-alt" data-testid="caddie-alt">{v.safe && <li><i>Safer</i>{line(v.safe)}</li>}{v.bold && <li><i>Bolder</i>{line(v.bold)}</li>}</ul>}
      <Hazards v={v} shown={onMap.hazards} onShow={() => show("hazards")} />
      <dl className="cad-sum" data-testid="caddie-sum">
        <div><dt>Distance</dt><dd>{dispDist(v.actual)}</dd></div>
        {v.parts.map((p) => <div key={p.k}><dt>{WHY[p.k]}{p.k === "wind" ? `: ${windWords(v.wind, v.bearing)}` : p.k === "temp" ? `: ${c.wx?.tempF}\u00b0F` : ""}</dt><dd>{signed(p.yds)}</dd></div>)}
        <div className="tot"><dt>Plays like</dt><dd>{dispDist(v.plays)} {u}</dd></div>
      </dl>
      {v.state !== "no-clubs" && <fieldset className="cad-lie"><legend>Your lie{v.lieSet ? "" : v.lie === "unknown" ? `: ${v.lieWhy}` : v.lieSure ? `: ${v.lieWhy}` : ": best guess"}</legend>
        {(["tee", "fairway", "rough", "bunker"] as Lie[]).map((l) => <button key={l} aria-pressed={v.lie === l} className={v.lie === l ? "on" : ""} onClick={() => v.setLie(v.lieSet && v.lie === l ? null : l)}>{LIE_LABEL[l]}</button>)}
      </fieldset>}
      <section className="cad-wind">
        <div className="cad-windrow"><WindIcon size={18} aria-hidden /><span><b data-testid="caddie-wind">{v.wind ? windWords(v.wind, v.bearing) : c.wx?.stale && c.wx.windMph != null ? `Not used: ${c.wx.windDir != null ? windWords({ mph: c.wx.windMph, from: c.wx.windDir }, v.bearing) : `${c.wx.windMph} mph`}` : c.wx?.windMph != null ? `${c.wx.windMph} mph, direction varies` : "No wind report"}{!c.myWind && v.wind?.gust ? `, gusts ${Math.round(v.wind.gust)}` : ""}</b><small data-testid="caddie-wx-src">{c.myWind ? "Set by you, kept for an hour" : c.wx ? wxSource(c.wx) + (c.wx.stale ? ". Too old for club advice" : "") : "Set it yourself if there is a breeze"}</small></span><button className="ghostbtn" aria-expanded={windOpen} onClick={() => setWindOpen((o) => !o)}>{windOpen ? "Done" : "Change"}</button></div>
        {!c.myWind && c.wx?.stale && c.wx.windMph != null && c.wx.windDir != null && <button className="ghostbtn" data-testid="caddie-use-old" onClick={() => setMyWind({ mph: c.wx!.windMph!, from: c.wx!.windDir! })}>Still feels right, use it</button>}
        {windOpen && <div className="cad-windset" data-testid="caddie-windset">
          <div className="cad-step"><button aria-label="Less wind" onClick={() => set(Math.max(0, Math.round(v.wind?.mph || 0) - 2), near[1])}><Minus size={18} /></button><output aria-live="polite">{Math.round(v.wind?.mph || 0)} mph</output><button aria-label="More wind" onClick={() => set(Math.min(40, Math.round(v.wind?.mph || 0) + 2), near[1])}><Plus size={18} /></button></div>
          <div className="cad-dirs" role="group" aria-label="Wind direction">{DIRS.map(([l, d]) => <button key={l} aria-pressed={!!v.wind && near[1] === d} className={v.wind && near[1] === d ? "on" : ""} onClick={() => set(Math.round(v.wind?.mph || 0) || 8, d)}>{l}</button>)}</div>
          {c.myWind && c.wx && <button className="ghostbtn" onClick={() => setMyWind(null)}>{c.wx.stale ? "Clear my wind" : "Use the report"}</button>}
        </div>}
      </section>
      {v.notes.length > 0 && <ul className="cad-notes" data-testid="caddie-notes">{v.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      <p className="hint left">Estimates from the distances in your bag. Wind where you stand can differ from the report.</p>
      <div className="cad-foot"><a className="ghostbtn" href="#/bag">My Bag</a>{c.onOff && <button className="ghostbtn" data-testid="caddie-off" onClick={() => { onClose(); c.onOff!(); }}>Turn off Smart Caddie</button>}</div>
    </Sheet>
  );
}
