// P11 — course alias key and identity EVIDENCE. A name match only makes two listings CANDIDATES for being the same
// physical course; it never proves it (ChatGPT P11 review C). Persistent association needs corroboration.
//   aliasKey:   "The Legends of Brandybrook" and "The Legend At Brandybrook" -> "legend brandybrook".
//               Distinct courses at one facility keep distinct words ("Blackwolf Run River" / "... Meadow Valleys").
//   candidates: alias keys equal AND towns compatible (equal, or one unknown).
//   sameForDisplay (search shows one listing): candidates AND ((same known town AND coordinates do not conflict)
//               OR both coordinates within CORROBORATE_KM).
//   corroborated (catalog may associate the records persistently): candidates AND the same known town AND both
//               coordinates known and within CORROBORATE_KM. A blank town or a missing coordinate never associates;
//               the catalog further requires both coordinates to be independent (provider/admin/geometry).
// Shared by the worker (search, catalog) and the app (recently-searched list).

const FILLER = new Set(["the", "at", "of", "and", "golf", "club", "course", "courses", "links", "country", "cc", "gc", "g", "c", "llc", "inc"]);
export const CORROBORATE_KM = 3;

const partKey = (s: string) => s.toLowerCase().replace(/&/g, " and ").replace(/['\u2019]/g, "").split(/[^a-z0-9]+/).filter((w) => w && !FILLER.has(w)).join(" ");
/** "Western Lakes — Western Lakes" is one name written twice (a provider's club name and course name): the first is
 *  kept. Names whose parts differ ("Whistling Straits — Irish") are untouched. Display and matching only: a stored
 *  record keeps the name it has. */
export function tidyCourseName(name: unknown): string {
  const s = String(name ?? "").trim(); const parts = s.split(/\s+[\u2014\u2013-]\s+/); if (parts.length < 2) return s;
  const out: string[] = []; for (const p of parts) if (!out.some((o) => partKey(o) !== "" && partKey(o) === partKey(p))) out.push(p);
  return out.length === parts.length ? s : out.join(" \u2014 ");
}

export function courseAliasKey(name: unknown): string {
  const words = tidyCourseName(name).toLowerCase().replace(/&/g, " and ").replace(/['\u2019]/g, "").replace(/[^a-z0-9]+/g, " ").trim().split(" ");
  const kept = words.filter((w) => w && !FILLER.has(w)).map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
  // "Lawsonia — Links" is one course of a facility, not the facility: a named part keeps the word that names it.
  const part = kept.length ? tidyCourseName(name).split(/\s+[\u2014\u2013-]\s+/).slice(1).filter((p) => !partKey(p)).flatMap((p) => p.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w === "links" || w === "country")) : [];
  return [...kept, ...part].join(" ");
}

export function townKey(where: unknown): string {
  return String(where ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

type L = { name?: unknown; where?: unknown; lat?: unknown; lng?: unknown };
const coord = (x: L): [number, number] | null => {
  const la = Number(x.lat), ln = Number(x.lng);
  if (x.lat == null || x.lng == null || x.lat === "" || x.lng === "" || !Number.isFinite(la) || !Number.isFinite(ln)) return null;
  if (Math.abs(la) > 90 || Math.abs(ln) > 180 || (la === 0 && ln === 0)) return null;
  return [la, ln];
};
export function kmApart(a: L, b: L): number | null {
  const p = coord(a), q = coord(b); if (!p || !q) return null;
  const R = 6371, r = Math.PI / 180, dLa = (q[0] - p[0]) * r, dLn = (q[1] - p[1]) * r;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(p[0] * r) * Math.cos(q[0] * r) * Math.sin(dLn / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Name evidence only: alias keys equal and towns compatible. Generates candidates; proves nothing. */
export function aliasCandidates(a: L, b: L): boolean {
  const ka = courseAliasKey(a.name), kb = courseAliasKey(b.name);
  if (!ka || ka !== kb) return false;
  const ta = townKey(a.where), tb = townKey(b.where);
  return !ta || !tb || ta === tb;
}

/** Search may show one listing for both. */
export function sameForDisplay(a: L, b: L): boolean {
  if (!aliasCandidates(a, b)) return false;
  const d = kmApart(a, b);
  if (d != null) return d <= CORROBORATE_KM;
  const ta = townKey(a.where), tb = townKey(b.where);
  return !!ta && ta === tb;
}

/** Persistent association is allowed: name candidates in the SAME KNOWN town, corroborated by both coordinates (the
 *  catalog additionally requires both coordinates to come from independent sources). A blank town never associates. */
export function corroborated(a: L, b: L): boolean {
  if (!aliasCandidates(a, b)) return false;
  const ta = townKey(a.where), tb = townKey(b.where);
  if (!ta || !tb || ta !== tb) return false;
  const d = kmApart(a, b);
  return d != null && d <= CORROBORATE_KM;
}

