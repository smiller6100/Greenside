// R-SHARED-1 (S3) — the Ryder Cup's HoleFormatAdapter pieces. Rules only: match status, handicap strokes
// ("pops") per score entity, team-ball vs individual-ball entities. Everything personal (map, GPS, distances,
// target, club rec, shots, dock) comes from the shared <HoleExperience>. All match maths reuse lib/cup.ts —
// nothing here re-derives a result.
import { allocateStrokes, foursomesTeamHcp, scrambleTeamHcp, type MatchResult, type HcpMethod } from "../../lib/cup";

export type Side = "A" | "B";
type Team = { name: string; color: string };
export const isTeamBallFormat = (f: string) => f === "foursomes" || f === "scramble";
export const shortTeamName = (n: string): string => {
  const w = String(n || "").trim().split(/\s+/);
  return w[0]?.toLowerCase() === "team" && w.length > 1 ? w.slice(1).join(" ") : (w[0] || "");
};

export interface MatchStatusView {
  headline: string;          // "2 UP", "1 DOWN", "AS", "Won 3&2", "Lost 2 UP", "Halved", "USA 2 UP"
  detail: string;            // "thru 10 · 8 to play", "Dormie · 3 to play", "Match complete"
  tone: "up" | "down" | "even" | "won" | "lost" | "halved" | "neutral";
  leader: Side | null;       // for the accent colour
  toPlay: number;
  dormie: boolean;
  final: boolean;
}

// Viewer-relative when the viewer plays in the match ("2 UP" / "2 DOWN"); team-named for spectators.
export function cupMatchStatus(r: MatchResult, mySide: Side | null, teams: { A: Team; B: Team }): MatchStatusView {
  const n = r.holesTotal, p = r.holesPlayed, toPlay = Math.max(0, n - p);
  const name = (s: Side) => shortTeamName(teams[s].name);
  const base = { toPlay, dormie: !!r.dormie, final: !!r.final };
  if (r.scoring === "nassau") {
    const txt = r.statusShort.replace(/^A\b/, name("A")).replace(/^B\b/, name("B"));
    return { ...base, headline: r.final ? "Final" : p ? `Nassau · ${r.label}` : "Not started", detail: p ? txt : `${n} holes to play`, tone: "neutral", leader: r.leader };
  }
  if (!p) return { ...base, headline: "AS", detail: `Not started · ${n} to play`, tone: "even", leader: null };
  const live = (lead: number, leader: Side) => mySide ? (leader === mySide ? `${lead} UP` : `${lead} DOWN`) : `${name(leader)} ${lead} UP`;
  if (r.final) {
    if (r.decided && r.leader) {
      let margin = r.label.replace(/^[AB]\s*/, "");          // "3&2"
      if (/&0$/.test(margin)) margin = `${margin.split("&")[0]} UP`; // won on the last hole: "1 UP", not "1&0"
      if (mySide) return { ...base, headline: `${r.leader === mySide ? "Won" : "Lost"} ${margin}`, detail: "Match complete", tone: r.leader === mySide ? "won" : "lost", leader: r.leader };
      return { ...base, headline: `${name(r.leader)} won ${margin}`, detail: "Match complete", tone: "neutral", leader: r.leader };
    }
    if (r.up === 0) return { ...base, headline: "Halved", detail: "Match complete · all square", tone: "halved", leader: null };
    const leader: Side = r.up > 0 ? "A" : "B", lead = Math.abs(r.up);
    if (mySide) return { ...base, headline: `${leader === mySide ? "Won" : "Lost"} ${lead} UP`, detail: "Match complete", tone: leader === mySide ? "won" : "lost", leader };
    return { ...base, headline: `${name(leader)} won ${lead} UP`, detail: "Match complete", tone: "neutral", leader };
  }
  if (r.up === 0) return { ...base, headline: "AS", detail: `All square · thru ${p} · ${toPlay} to play`, tone: "even", leader: null };
  const leader: Side = r.up > 0 ? "A" : "B", lead = Math.abs(r.up);
  const tone = mySide ? (leader === mySide ? "up" : "down") : "neutral";
  return { ...base, headline: live(lead, leader), detail: r.dormie ? `Dormie · ${toPlay} to play` : `thru ${p} · ${toPlay} to play`, tone, leader };
}

// Handicap strokes received on hole index h by each score entity — EXACTLY the allocation computeMatch uses
// (cup.ts sideNets): per-player formats allocate each golfer's strokes (low-man relative to the lowest in the
// match, full, or none for gross); team-ball formats allocate the side's team allowance (foursomes 50% combined,
// scramble 35/15), low-man relative to the lower side.
export function cupHolePops(opts: { format: string; method: HcpMethod; sideA: { id: string; hcp: number }[]; sideB: { id: string; hcp: number }[]; sis: number[]; h: number }): Record<string, number> {
  const { format, method, sideA, sideB, sis, h } = opts;
  const out: Record<string, number> = {};
  if (isTeamBallFormat(format)) {
    const team = (side: { hcp: number }[]) => format === "foursomes" ? foursomesTeamHcp(side.map((p) => p.hcp)) : scrambleTeamHcp(side.map((p) => p.hcp));
    const hA = team(sideA), hB = team(sideB);
    const base = method === "low" ? Math.min(hA, hB) : 0;
    out.A = method === "gross" ? 0 : allocateStrokes(hA - base, sis)[h] || 0;
    out.B = method === "gross" ? 0 : allocateStrokes(hB - base, sis)[h] || 0;
    return out;
  }
  const everyone = [...sideA, ...sideB];
  const minH = everyone.length ? Math.min(...everyone.map((p) => p.hcp)) : 0;
  for (const p of everyone) out[p.id] = allocateStrokes(method === "gross" ? 0 : method === "low" ? p.hcp - minH : p.hcp, sis)[h] || 0;
  return out;
}

// The Cup's match-status header — rendered in the shared hole experience's status slot (and atop the
// Matches/Scorecard tabs). Team identity is carried by colour SWATCHES with ink text (team colours are not
// used as small-text colours, which failed contrast on the owner's device), the status is the headline.
export function CupMatchStatus({ view, teams, sideANames, sideBNames, mySide, standings, sub }: {
  view: MatchStatusView; teams: { A: Team; B: Team }; sideANames: string; sideBNames: string; mySide: Side | null;
  standings?: { A: number; B: number } | null; sub?: string;
}) {
  const pts = (x: number) => { const w = Math.floor(x); return x - w >= 0.5 ? `${w || ""}½` : String(w); };
  const accent = view.leader ? teams[view.leader].color : "var(--line)";
  return (
    <section className={`hx-mstat t-${view.tone}`} aria-label="Match status" style={{ ["--hx-accent" as any]: accent }}>
      <div className="hx-ms-main">
        <div className="hx-ms-head" role="status" aria-live="polite">
          <b className="hx-ms-hl">{view.headline}</b>
          <span className="hx-ms-dt">{view.detail}</span>
        </div>
        {standings && (
          <div className="hx-ms-cup" aria-label={`Cup score ${teams.A.name} ${pts(standings.A)}, ${teams.B.name} ${pts(standings.B)}`}>
            <span className="hx-ms-sw" style={{ background: teams.A.color }} /><b>{pts(standings.A)}</b>
            <span className="hx-ms-dash">–</span>
            <b>{pts(standings.B)}</b><span className="hx-ms-sw" style={{ background: teams.B.color }} />
          </div>
        )}
      </div>
      <div className="hx-ms-sides">
        {(["A", "B"] as const).map((s) => (
          <div key={s} className={`hx-ms-side ${mySide === s ? "me" : ""}`}>
            <span className="hx-ms-sw" style={{ background: teams[s].color }} />
            <span className="hx-ms-team">{shortTeamName(teams[s].name)}</span>
            <span className="hx-ms-names">{s === "A" ? sideANames : sideBNames}</span>
          </div>
        ))}
      </div>
      {sub && <div className="hx-ms-sub">{sub}</div>}
    </section>
  );
}
