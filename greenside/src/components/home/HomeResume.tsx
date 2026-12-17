// ROUND8 (PREMIUM #27) — Home's "Resume round". One prominent action for the round being played; when the golfer
// has more than one round in progress (local AND synced history), the others are listed under it as a clear
// chooser (course, format, date, thru N). Resuming opens the EXISTING round code (never a new round) and lands on
// the next unscored hole or the assigned starting hole; a complete, unfiled league card opens on its results with
// Submit to league. The list itself is src/lib/homeResume.ts (pure, unit-tested).
import { Play, Trophy, ChevronRight } from "lucide-react";
import { openResume, progressText, type ResumeItem } from "../../lib/homeResume";

function metaParts(it: ResumeItem): string[] {
  return [it.format, it.date, progressText(it)].filter(Boolean);
}
// Each part stays on one line ("Thru 3", "Not started"); the line wraps between parts at 320 / large text.
function Meta({ it }: { it: ResumeItem }) {
  const parts = metaParts(it);
  if (!parts.length) return null;
  return <span className="r8-res-meta">{parts.map((p, i) => <span key={i}>{i ? " · " : ""}<span className="r8-nb">{p}</span></span>)}</span>;
}

export default function HomeResume({ items, editCode }: { items: ResumeItem[]; editCode?: string }) {
  if (!items.length) return null;
  const [first, ...rest] = items;
  const submit = first.kind === "submit";
  return (
    <section className="r8-resume" aria-label={items.length > 1 ? `${items.length} rounds in progress` : "Round in progress"}>
      <button type="button" className={`resume r8-res-primary${submit ? " r8-submit" : ""}`} data-code={first.code} onClick={() => openResume(first)}>
        <span className="r8-res-ic" aria-hidden="true">{submit ? <Trophy size={20} /> : <Play size={20} />}</span>
        <span className="r8-res-txt">
          <b>{submit ? "Submit to league" : "Resume round"}</b>
          <span className="r8-res-title">{first.title}</span>
          <Meta it={first} />
        </span>
        <ChevronRight size={20} aria-hidden="true" />
      </button>
      {!submit && editCode && editCode === first.code && rest.length === 0 && (
        <button type="button" className="resume-edit" onClick={() => { sessionStorage.setItem("gs:editOnOpen", first.code); location.hash = `#/r/${first.code}`; }}>Edit round settings</button>
      )}
      {rest.length > 0 && (
        <div className="r8-res-more">
          <div className="r8-res-h">Also in progress</div>
          <ul>
            {rest.map((it) => (
              <li key={it.code}>
                <button type="button" className="r8-res-row" data-code={it.code} onClick={() => openResume(it)}>
                  <span className="r8-res-txt">
                    <span className="r8-res-title">{it.title}</span>
                    <Meta it={it} />
                  </span>
                  <span className="r8-res-go">{it.kind === "submit" ? "Submit" : "Resume"}<ChevronRight size={16} aria-hidden="true" /></span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
