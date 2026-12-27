/// <reference types="@cloudflare/workers-types" />
// Package 14 (A) — finding golfers by name and by part of a username.
//
// A golfer is listed only after saying so: "find me by name" and "show me while a username is typed" are two separate
// choices, both off until made (finding someone by their COMPLETE username keeps its own, older switch). The list itself
// is one object of the existing UserProfile class, named dir_golfers. It is only an index: every match is asked again at
// the golfer's own account before it is shown, so a changed mind, a new name, or a block counts at once, even if the
// index is behind. An earlier build neither reads nor writes any of this.
import type { Env } from "./GolfRound";

const DIR = "dir_golfers";
export const FIND_MIN = 3;
const J = (b: any, status = 200) => Response.json(b, { status });
/** "Zoë O'Neil-Smith" -> ["zoe", "oneil", "smith"]: lower case, no accents, no punctuation. */
export const nameWords = (v: unknown): string[] => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f'’.]/g, "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 6);
export const userPart = (v: unknown): string => { const s = String(v ?? "").trim().toLowerCase().replace(/^@+/, ""); return /^[a-z0-9_]{1,20}$/.test(s) ? s : ""; };
/** Every typed word begins a word of the name ("jo sm" finds Jo Smith, and so does "smith jo"). */
export const nameHit = (name: unknown, q: unknown): boolean => { const w = nameWords(name), t = nameWords(q); return t.length > 0 && t.every((x) => w.some((y) => y.startsWith(x))); };
export const userHit = (user: unknown, q: unknown): boolean => { const p = userPart(q); return !!p && String(user || "").toLowerCase().includes(p); };

export async function dirObject(ctx: DurableObjectState, request: Request, path: string, url: URL): Promise<Response | null> {
  if (url.hostname !== "do" || !path.startsWith("/dir/")) return null;
  if (await ctx.storage.get("secret")) return J({ ok: false }, 404); // never on an account
  const sql = ctx.storage.sql;
  sql.exec("CREATE TABLE IF NOT EXISTS seek (tok TEXT NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL, PRIMARY KEY (tok, id, kind)) WITHOUT ROWID");
  sql.exec("CREATE INDEX IF NOT EXISTS seek_id ON seek(id)");
  const b = await request.json<any>().catch(() => ({}));
  if (path === "/dir/put") {
    const id = String(b.id || ""); if (!id) return J({ ok: false }, 400);
    const u = b.username ? userPart(b.username) : "";
    // Endings of the username are stored, so a part from the middle is still found at the start of one of them.
    const rows = [...(b.name ? nameWords(b.name).map((t) => [t.slice(0, 40), "n"]) : []), ...(u ? Array.from({ length: Math.max(1, u.length - FIND_MIN + 1) }, (_, i) => [u.slice(i), "u"]) : [])];
    const had = new Set(sql.exec("SELECT tok,kind FROM seek WHERE id=?1", id).toArray().map((x: any) => x.kind + x.tok)), want = new Set(rows.map(([t, k]) => k + t)); if (had.size === want.size && [...want].every((x) => had.has(x))) return J({ ok: true });
    ctx.storage.transactionSync(() => { sql.exec("DELETE FROM seek WHERE id=?1", id); for (const [t, k] of rows) sql.exec("INSERT OR IGNORE INTO seek (tok,id,kind) VALUES (?1,?2,?3)", t, id, k); });
    return J({ ok: true });
  }
  if (path === "/dir/find") {
    const at = (t: string, k: string) => sql.exec("SELECT DISTINCT id FROM seek WHERE tok>=?1 AND tok<?2 AND kind=?3 LIMIT 200", t, t + "\uffff", k).toArray().map((r) => String(r.id));
    const words = nameWords(b.q).filter((t) => t.length > 1).sort((x, y) => y.length - x.length), u = userPart(b.q); // the longest word narrows it most
    const names = words.length ? at(words[0], "n") : [], users = u.length >= FIND_MIN ? at(u, "u") : [];
    return J({ ok: true, ids: Array.from(new Set([...users, ...names])).slice(0, 60) });
  }
  return J({ ok: false }, 404);
}
const dir = (env: Env) => env.USER_PROFILE.get(env.USER_PROFILE.idFromName(DIR));
const post = (path: string, b: any) => new Request("https://do" + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
export async function dirFind(env: Env, q: string): Promise<string[]> { try { return (await (await dir(env).fetch(post("/dir/find", { q }))).json<any>()).ids || []; } catch { return []; } }
/** Bring the list in step with what the account says now. Called after a name, a username or a choice changes. */
export async function dirSync(env: Env, a: { id: string; secret: string; stub: DurableObjectStub }): Promise<void> {
  try {
    const r = await (await a.stub.fetch("https://do/fr/listing", { headers: { "x-secret": a.secret } })).json<any>();
    if (r?.ok && r.chosen) await dir(env).fetch(post("/dir/put", { id: a.id, name: r.name || null, username: r.username || null }));
  } catch { /* every match is checked at the account, so a list that is behind shows nobody who should not be shown */ }
}
