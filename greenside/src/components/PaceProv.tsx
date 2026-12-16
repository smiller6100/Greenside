import { PROV_LABEL, PROV_TAG, PROV_ORDER, type Prov } from "../lib/pace";

// WS-F — provenance tags + legend and sample/confidence chips, shared by the live staff views (ranger list,
// Live Course) and Reports. A tag is a short word whose full meaning is its tooltip and the legend, so staff
// read where a figure came from without paragraphs of disclaimers. Estimates are visibly distinct (dashed).
const EST = new Set<Prov>(["est-position", "est-wait", "none"]);

export function ProvTag({ p, lead }: { p: Prov; lead?: string }) {
  return (
    <span className={"pv-tag pv-" + p + (EST.has(p) ? " pv-est" : "")} data-prov={p} title={PROV_LABEL[p]}>
      {lead ? <span className="pv-lead">{lead}</span> : null}{PROV_TAG[p]}
    </span>
  );
}

export function ProvTags({ list }: { list: Prov | Prov[] | undefined | null }) {
  const xs = (Array.isArray(list) ? list : list ? [list] : []);
  return <span className="pv-tags">{xs.map((p) => <ProvTag key={p} p={p} />)}</span>;
}

// Legend: only the sources that actually appear on the screen (or all, when `only` is absent).
export function ProvLegend({ only, note }: { only?: Prov[]; note?: string }) {
  const set = only ? new Set(only) : null;
  const xs = PROV_ORDER.filter((p) => !set || set.has(p));
  if (!xs.length) return null;
  return (
    <div className="pv-legend" role="note" aria-label="Where figures come from">
      <span className="pv-legend-h">Sources</span>
      {xs.map((p) => <span key={p} className="pv-legend-i"><ProvTag p={p} /> <span className="pv-legend-t">{PROV_LABEL[p]}</span></span>)}
      {note ? <span className="pv-legend-i pv-legend-t">{note}</span> : null}
    </div>
  );
}

export type ConfLevel = "good" | "partial" | "low" | "none";
const CONF_WORD: Record<ConfLevel, string> = { good: "Good", partial: "Indicative", low: "Low", none: "No data" };
// Sample count + confidence, e.g. "n=12 · Indicative".
export function ConfChip({ n, conf, unit }: { n: number; conf: ConfLevel | undefined; unit?: string }) {
  const c: ConfLevel = conf || (n > 0 ? "low" : "none");
  return <span className={"pv-conf pv-conf-" + c} data-conf={c} title={`${n} ${unit || "samples"}; confidence ${CONF_WORD[c].toLowerCase()}`}>n={n} · {CONF_WORD[c]}</span>;
}
