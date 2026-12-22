// P11 — course alias key. Two listings are the same physical course when their alias keys match and
// their towns agree (or one is blank). "The Legends of Brandybrook" and "The Legend At Brandybrook"
// both key to "legend brandybrook". Distinct courses at one facility keep distinct words
// ("Blackwolf Run River" vs "Blackwolf Run Meadow Valleys"), so they stay separate.
// Shared by the worker search dedupe and the app's recently-searched list.

const FILLER = new Set(["the", "at", "of", "and", "golf", "club", "course", "courses", "links", "country", "cc", "gc", "g", "c", "llc", "inc"]);

export function courseAliasKey(name: unknown): string {
  const words = String(name ?? "").toLowerCase().replace(/&/g, " and ").replace(/['\u2019]/g, "").replace(/[^a-z0-9]+/g, " ").trim().split(" ");
  const kept = words.filter((w) => w && !FILLER.has(w)).map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
  return kept.join(" ");
}

export function townKey(where: unknown): string {
  return String(where ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Same physical course? Alias keys equal and towns compatible (equal, or either unknown). */
export function sameCourseListing(a: { name?: unknown; where?: unknown }, b: { name?: unknown; where?: unknown }): boolean {
  const ka = courseAliasKey(a.name), kb = courseAliasKey(b.name);
  if (!ka || ka !== kb) return false;
  const ta = townKey(a.where), tb = townKey(b.where);
  return !ta || !tb || ta === tb;
}
