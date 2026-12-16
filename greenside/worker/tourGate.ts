/// <reference types="@cloudflare/workers-types" />
// Tournaments — the authoritative scoring gate, called from GolfRound's score write paths. Dependency-free on
// purpose (GolfRound imports it statically; the full tournament engine is loaded only for /tour/* requests).
// Returns null when the op may proceed, or a machine-readable refusal. Casual/outing rounds have no "tour" key and
// are never affected. A score is accepted only while the event is live (in progress / resumed), only for an
// entered, non-waitlisted, ACTIVE golfer (WD/DQ/NC refused), and only on a hole of the frozen course.
const OPEN = new Set(["in_progress", "resumed"]);
export async function tourScoreGate(storage: DurableObjectStorage, pid: string, hole: number): Promise<string | null> {
  const t: any = await storage.get("tour");
  if (!t) return null;
  if (!OPEN.has(String(t.status))) return `tournament-${t.status}`;
  const e = t.entries?.[pid];
  if (!e || e.wait) return "not-entered";
  if (e.status !== "active") return `entry-${e.status}`;
  const nums: number[] = (t.frozen?.course || t.cfg?.course)?.holeNums || [];
  if (nums.length && !nums.includes(hole)) return "bad-hole";
  return null;
}
