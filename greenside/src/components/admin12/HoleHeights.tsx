// The ground along one hole, from the USGS elevation model, for the administrator to look at beside its distances: tee, green, the difference and the shape in
// between. Asked for only when tapped, never stored, and nothing a golfer sees is worked out from it.
import { useState } from "react";
import { geoYards } from "../../lib/holeAssoc";
type Pt = [number, number];
const N = 32;
/** N points evenly along the line. */
const along = (l: Pt[]): Pt[] => { const d = [0]; for (let i = 1; i < l.length; i++) d.push(d[i - 1] + geoYards(l[i - 1], l[i])); const all = d[d.length - 1]; return Array.from({ length: N }, (_, k) => { const at = (all * k) / (N - 1); let i = 1; while (i < l.length - 1 && d[i] < at) i++; const t = d[i] > d[i - 1] ? Math.min(1, (at - d[i - 1]) / (d[i] - d[i - 1])) : 0; return [l[i - 1][0] + (l[i][0] - l[i - 1][0]) * t, l[i - 1][1] + (l[i][1] - l[i - 1][1]) * t]; }); };
export default function HoleHeights({ line, metric, adminKey }: { line: Pt[]; metric: boolean; adminKey: string }) {
  const [m, setM] = useState<number[] | null>(null), [state, setState] = useState<"" | "busy" | "none">("");
  const ask = async () => { setState("busy"); try { const d: any = await (await fetch("/api/admin/courses/heights", { method: "POST", headers: { "x-admin-key": adminKey, "content-type": "application/json" }, body: JSON.stringify({ pts: along(line) }) })).json(); if (d.ok && d.m.every((x: unknown) => typeof x === "number")) { setM(d.m); setState(""); } else setState("none"); } catch { setState("none"); } };
  if (!m) return <div className="mw-hc-len mw-hts"><button type="button" className="mw-none" disabled={state === "busy"} onClick={() => void ask()} data-testid="mw-heights">{state === "busy" ? "Reading heights…" : state === "none" ? "No heights here. Try again" : "Show heights"}</button></div>;
  const k = metric ? 1 : 3.28084, u = metric ? "m" : "ft", a = m[0], b = m[N - 1], lo = Math.min(...m), hi = Math.max(...m), diff = Math.round((b - a) * k), y = (v: number) => 38 - ((v - lo) / Math.max(3, hi - lo)) * 32;
  return (
    <div className="mw-hc-len mw-hts" data-testid="mw-heights-out">
      <span>Tee <b>{Math.round(a * k)} {u}</b> · Green <b>{Math.round(b * k)} {u}</b> · {diff === 0 ? "level" : <b>{Math.abs(diff)} {u} {diff > 0 ? "up" : "down"}</b>}</span>
      <svg viewBox="0 0 200 44" preserveAspectRatio="none" role="img" aria-label={`The ground from tee to green, ${Math.round((hi - lo) * k)} ${u} between its lowest and highest point`}><path className="a" d={`M0 44L${m.map((v, i) => `${((i * 200) / (N - 1)).toFixed(1)} ${y(v).toFixed(1)}`).join("L")}L200 44Z`} /><path className="l" d={`M${m.map((v, i) => `${((i * 200) / (N - 1)).toFixed(1)} ${y(v).toFixed(1)}`).join("L")}`} /></svg>
    </div>
  );
}
