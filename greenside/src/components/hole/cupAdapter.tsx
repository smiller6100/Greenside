// R-SHARED-1 (S3) — the Ryder Cup's HoleFormatAdapter pieces. Rules only: match status, handicap strokes
// ("pops") per score entity, team-ball vs individual-ball entities. Everything personal (map, GPS, distances,
// target, club rec, shots, dock) comes from the shared <HoleExperience>. All match maths reuse lib/cup.ts —
// nothing here re-derives a result.
import { useState } from "react";
import { ChevronLeft, ChevronDown, ChevronUp } from "lucide-react";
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
    // OWNER-3 — Nassau POINTS for this match (never Cup points, never holes-up), shown once: viewer-relative
    // "mine–theirs" for a player, A–B for a spectator. Segments live in the header's tap-to-expand disclosure.
    const pts = r.final ? r.points : (r.projected || r.points);
    const nf = (x: number) => (Number.isInteger(x) ? `${x}` : `${Math.floor(x) || ""}½`);
    const mine = mySide ? pts[mySide] : pts.A, theirs = mySide ? pts[mySide === "A" ? "B" : "A"] : pts.B;
    if (!p) return { ...base, headline: "Nassau", detail: `Not started · ${n} to play`, tone: "neutral", leader: null };
    return { ...base, headline: `Nassau ${nf(mine)}–${nf(theirs)}`, detail: r.final ? "Final · match points" : `thru ${p} · ${toPlay} to play`, tone: "neutral", leader: r.leader };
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

// OWNER-3 — the Cup's COMPACT match header (one block, never pushes the map down):
//   row 1: back · match status (viewer-relative headline + thru/to-play) · Cup standing, labelled "Cup"
//   row 2: the two sides — team swatch + golfers, the viewer's side emphasised
// Tapping the status opens the details INSIDE the header: full team names, format · session · course · tee, and
// (Nassau) the Front / Back / Total segments — no separate full-width rows. Each number
// appears once: match status (holes up / Nassau match points) ≠ Cup points (the standing pill).
export function CupMatchStatus({ view, teams, sideANames, sideBNames, mySide, standings, sub, onBack, segments }: {
  view: MatchStatusView; teams: { A: Team; B: Team }; sideANames: string; sideBNames: string; mySide: Side | null;
  standings?: { A: number; B: number } | null; sub?: string; onBack?: () => void;
  segments?: { key: string; label: string; result: { winner: Side | null; played: number; complete: boolean; tiedBySI?: boolean } }[] | null;
}) {
  const [open, setOpen] = useState(false);
  const pts = (x: number) => { const w = Math.floor(x); return x - w >= 0.5 ? `${w || ""}½` : String(w); };
  const accent = view.leader ? teams[view.leader].color : "var(--line)";
  const hasSeg = !!segments && segments.length > 0;
  // One-line detail beside the status — never truncated (OWNER-4: "Nassau 2–0 thru…" was cut off). A long
  // headline (Nassau points, a spectator's "USA 2 UP") is set a size smaller so "thru N · M left" always fits.
  const compactDetail = view.detail.replace(/^All square · /, "").replace(/ to play$/, " left").replace(/^Match complete$/, "Final");
  const longHl = view.headline.length > 6;
  // OWNER5-HOLE — team names ride in the Cup pill only when both are short ("USA", "Europe"); long names made the pill
  // wider than the space beside the status and it ran over the headline. The swatches still say which team is which.
  const pillNames = shortTeamName(teams.A.name).length <= 8 && shortTeamName(teams.B.name).length <= 8;
  return (
    <section className={`hx-mstat compact t-${view.tone}${longHl ? " long" : ""}`} aria-label="Match status" style={{ ["--hx-accent" as any]: accent }}>
      <div className="hx-ms-main">
        {onBack && <button className="hx-ms-back backbtn" onClick={onBack} aria-label="back to the Cup"><ChevronLeft size={22} /></button>}
        <button className="hx-ms-head hx-ms-tap" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{/* STATS-CI a11y: the name is the visible text plus a hidden action hint */}
          <span className="hx-ms-l1" role="status" aria-live="polite">
            <b className="hx-ms-hl">{view.headline}</b>
            {/* OWNER5-HOLE — the detail and its disclosure chevron wrap together (never a lone chevron line) */}
            <span className="hx-ms-dtg">
              <span className="hx-ms-dt">{compactDetail}</span>
              <span className="hx-ms-segtap" aria-hidden="true">{open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}</span>
            </span>
          </span>
          <span className="hx-ms-sides">
            {(["A", "B"] as const).map((s, i) => (
              <span key={s} className={`hx-ms-side ${mySide === s ? "me" : ""}`}>
                {i === 1 && <span className="hx-ms-v" aria-hidden="true">v</span>}
                <span className="hx-ms-sw" style={{ background: teams[s].color }} />
                <span className="hx-ms-names">{s === "A" ? sideANames : sideBNames}</span>
              </span>
            ))}
          </span>
          <span className="sr-only">{`. ${open ? "Hide" : "Show"} match details`}</span>
        </button>
        {standings && (
          <div className="hx-ms-cup" aria-label={`Cup score: ${teams.A.name} ${pts(standings.A)}, ${teams.B.name} ${pts(standings.B)}`}>
            <span className="hx-ms-cuplbl">Cup</span>
            <span className="hx-ms-cupsc">
              <span className="hx-ms-sw" style={{ background: teams.A.color }} />{pillNames && <span className="hx-ms-cupnm">{shortTeamName(teams.A.name)}</span>}<b>{pts(standings.A)}</b>
              <span className="hx-ms-dash">–</span>
              <b>{pts(standings.B)}</b>{pillNames && <span className="hx-ms-cupnm">{shortTeamName(teams.B.name)}</span>}<span className="hx-ms-sw" style={{ background: teams.B.color }} />
            </span>
          </div>
        )}
      </div>
      {open && (
        <div className="hx-ms-more">
          <div className="hx-ms-teams">
            {(["A", "B"] as const).map((s) => (
              <span key={s} className={`hx-ms-tm ${mySide === s ? "me" : ""}`}><span className="hx-ms-sw" style={{ background: teams[s].color }} /><b>{teams[s].name}</b> {s === "A" ? sideANames : sideBNames}{mySide === s ? " (you)" : ""}</span>
            ))}
          </div>
          <div className="hx-ms-sub"><b>{view.detail}</b>{sub ? ` · ${sub}` : ""}</div>
          {hasSeg && (
            <div className="hx-ms-segs" role="group" aria-label="Nassau segments">
              {segments!.map((g) => {
                const r = g.result; const lead = r.winner;
                return (
                  <div key={g.key} className={`hx-ms-seg ${r.complete ? "done" : r.played ? "live" : ""}`}>
                    <span className="hx-ms-seglbl">{g.label}</span>
                    <span className="hx-ms-segval">{lead && <span className="hx-ms-sw" style={{ background: teams[lead].color }} />}
                      {r.played === 0 ? "—" : lead ? shortTeamName(teams[lead].name) : "AS"}{r.complete ? "" : r.played ? " · live" : ""}{r.tiedBySI && lead ? " (SI)" : ""}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
