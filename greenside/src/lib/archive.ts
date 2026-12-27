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
