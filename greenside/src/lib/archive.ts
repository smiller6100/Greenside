// P15 — finished competitions this person has put away: out of the lists, nothing lost. The club's list and a golfer's
// account list say so (worker/compDelete.ts); this device remembers it so every list and button agrees at once.
type Kind = "league" | "cup" | "outing" | "tournament";
const KEY = "gs:archived", id = (k: Kind, code: string) => k + ":" + String(code).toUpperCase();
const all = (): string[] => { try { const l = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(l) ? l : []; } catch { return []; } };
export const isArchived = (k: Kind, code: string): boolean => all().includes(id(k, code));
export function setArchived(k: Kind, code: string, on: boolean): void {
  const l = all(), x = id(k, code); if (l.includes(x) === on) return;
  try { localStorage.setItem(KEY, JSON.stringify(on ? [x, ...l].slice(0, 300) : l.filter((y) => y !== x))); } catch { /* */ }
}
/** What a list from the server says about each of its entries. */
export function learnArchived(k: Kind | null, list: { type?: string; code: string; archived?: boolean; archivedAt?: number }[]): void {
  for (const e of list || []) if (e?.code && (k || e.type)) setArchived((k || e.type) as Kind, e.code, !!(e.archived || e.archivedAt));
}

// A club's lists are shown from memory until the server answers again. What this device has archived, restored or deleted
// since a list was read (`read`: the version it was read at) already holds in it, so nothing just put away shows for a moment.
let ver = 0;
const did = new Map<string, { ver: number; what: "archived" | "restored" | "deleted" }>();
export const listsVersion = () => ver;
export const staleLists = () => { ver++; };
export function noteList(k: Kind, code: string, what: "archived" | "restored" | "deleted"): void { did.set(id(k, code), { ver: ++ver, what }); }
export function sinceRead<T extends { type: string; code: string; archivedAt?: number | null }>(list: T[], read: number): T[] {
  return list.flatMap((e) => { const d = did.get(id(e.type as Kind, e.code)); return !d || d.ver <= read ? [e] : d.what === "deleted" ? [] : [{ ...e, archivedAt: d.what === "archived" ? e.archivedAt || Date.now() : undefined }]; });
}
