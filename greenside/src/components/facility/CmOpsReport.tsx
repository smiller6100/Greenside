// Course Management > Intelligence > Report: one day, week or month on one page, to read, print or keep. The lines are made in lib/opsReport.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Download, Printer } from "lucide-react";
import { fetchOpsReport } from "../../lib/org";
import { fmtDuration } from "../../lib/pace";
import { useStaffReport } from "../../lib/staffReport";
import { deviceTz, toDatetimeLocalInTz } from "../../lib/tz";
import { besideOf, buildOps, opsCsv, spanOf, step, type Line, type Ops, type Span } from "../../lib/opsReport";

const SPANS: [Span, string][] = [["day", "Day"], ["week", "Week"], ["month", "Month"]];
let last: { span: Span; at: Date } | null = null;
const Tiles = ({ l }: { l: Line[] }) => <div className="opr-tiles">{l.map((x) => <div key={x.label}><span>{x.label}</span><b className={x.value == null ? "none" : ""}>{x.value ?? "\u2014"}{x.value == null && <span className="sr-only">Not enough yet</span>}</b><small>{x.note}</small></div>)}</div>;
const when = (t: number, span: Span, tz: string) => new Date(t).toLocaleString(undefined, span === "day" ? { timeZone: tz, hour: "numeric", minute: "2-digit" } : { timeZone: tz, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function Body({ o, span, tz }: { o: Ops; span: Span; tz: string }) {
  return <>
    <Tiles l={o.facts} />
    {o.events.length > 0 && <section><h3>Pace</h3><Tiles l={o.pace} />{o.slow.length > 0 && <ul className="opr-l">{o.slow.map((h) => <li key={h.label}><b>{h.label}</b><span>{h.note}</span><em>{h.value}</em></li>)}</ul>}{o.basis && <p className="opr-miss" data-testid="opr-basis">{o.basis}</p>}</section>}
    {o.events.length > 0 && <section><h3>Events</h3><ul className="opr-l">{o.events.map((e, i) => <li key={i}><b>{e.name}</b><span>{e.at ? when(e.at, span, tz) + " \u00b7 " : ""}{e.kind} · {e.played ? `${e.finished} of ${e.played} groups finished` : "No scores recorded"}{e.than ? ` · ${e.than}` : ""}</span><em>{e.round != null ? fmtDuration(e.round) : ""}</em></li>)}</ul></section>}
    {o.setup && o.setup.length > 0 && <section><h3>Course setup</h3><ul className="opr-l">{o.setup.map((s, i) => <li key={i}><b>{s.text}</b><span>{when(s.at, span, tz)}{s.course ? ` · ${s.course}` : ""}</span></li>)}</ul></section>}
    {o.missing.length > 0 && <p className="opr-miss" data-testid="opr-missing">{o.missing.join(" ")}</p>}
  </>;
}

export default function CmOpsReport({ orgId, club, tz: home }: { orgId: string; club: string; /** where the club is */ tz?: string | null }) {
  const [span, setSpan] = useState<Span>(last?.span || "day"), [at, setAt] = useState(last?.at || new Date()), [paper, setPaper] = useState(false);
  const tz = home || deviceTz(), s = spanOf(span, at, tz), now = new Date(), go = (sp: Span, d: Date) => { last = { span: sp, at: d }; setSpan(sp); setAt(d); };
  const b = besideOf(span, at, now.getTime(), tz);
  const { res, stale } = useStaffReport(orgId, `${span}|${s.from.getTime()}`, () => fetchOpsReport(orgId, s.from.getTime(), s.to.getTime(), b));
  const mine = res?.ok && res.report && Math.abs((res.from || 0) - s.from.getTime()) < 1000 ? res : null, o = mine ? buildOps(mine.report, mine.setup, mine.capped, { tz, unsure: mine.dedup?.uncertain, both: mine.dedup?.both, span, before: mine.before, beside: b.words }) : null, empty = !!o && !o.events.length && !o.setup?.length && o.facts.every((f) => f.value === "0");
  const err = !res || res.ok ? (stale ? "Not updated: the last reading is shown." : "") : res.status === 403 ? "Your role cannot view reports for this club." : res.status === 401 ? "Sign in again to view this club\u2019s reports." : "The report could not be loaded.";
  useEffect(() => { if (!paper) return; const off = () => setPaper(false); window.addEventListener("afterprint", off); const t = setTimeout(() => window.print(), 60); return () => { clearTimeout(t); window.removeEventListener("afterprint", off); }; }, [paper]);
  const save = async () => { if (!o) return; const iso = (d: Date) => toDatetimeLocalInTz(d.getTime(), tz).slice(0, 10), name = `${club || "Club"} ${iso(s.from)}${span === "day" ? "" : ` to ${iso(s.to)}`}.csv`.replace(/[\\/:*?"<>|]+/g, " "), f = new File([opsCsv(club, s.label, o, tz)], name, { type: "text/csv" });
    if (window.matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); return; } catch (e: any) { if (e?.name === "AbortError") return; } }
    const u = URL.createObjectURL(f), a = document.createElement("a"); a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 4000); };
  return <div className="opr" data-testid="ops-report">
    <div className="opr-top">
      <div className="coi-seg" role="group" aria-label="Period">{SPANS.map(([k, l]) => <button key={k} className={span === k ? "on" : ""} aria-pressed={span === k} onClick={() => go(k, at > now ? now : at)}>{l}</button>)}</div>
      <div className="opr-when"><button aria-label={`Previous ${span}`} onClick={() => go(span, step(span, at, -1, tz))}><ChevronLeft size={20} /></button><b data-testid="opr-label">{s.label}</b><button aria-label={`Next ${span}`} disabled={s.to >= now} onClick={() => go(span, step(span, at, 1, tz))}><ChevronRight size={20} /></button></div>
      <div className="opr-acts"><button className="cm-btn ghost" disabled={!o || empty} onClick={() => setPaper(true)}><Printer size={16} aria-hidden /> Print</button><button className="cm-btn ghost" disabled={!o || empty} onClick={() => void save()}><Download size={16} aria-hidden /> Export</button></div>
    </div>
    {err && <p className="cm-help" role="alert">{err}</p>}
    {!o && !err && <p className="cm-help"><span className="spin xs" /> Loading…</p>}
    {o && (empty ? <p className="opr-empty" data-testid="opr-empty">Nothing recorded in GS2 {span === "day" ? "on this day" : `in this ${span}`}.</p> : <Body o={o} span={span} tz={tz} />)}
    {paper && o && createPortal(<div className="opr-paper"><h1>{club}</h1><h2>{s.label}</h2><Body o={o} span={span} tz={tz} /></div>, document.body)}
  </div>;
}
