// STORE2 — release registry and downgrade barrier for the journaled round storage (worker/roundStore.ts).
//
// Why: in journal mode (STORE_JOURNAL="on") a round's newest writes can live in journal records and per-op ledger
// keys that a pre-STORE build does not read. Durable Objects cannot be enumerated, so before a round writes anything
// in that layout it registers its code here (`storereg:<code>` in the course catalog's key-value storage; no new
// classes, no migrations). The drain below, run on a LEGACY-mode deployment, folds every registered round back to the
// exact pre-STORE layout, verifies it from the raw keys, and only then removes it from the registry. An empty
// registry on a legacy-mode deployment is the verifiable "safe to roll back" condition.
//
// Admin routes (x-admin-key, inside the existing /api/admin/ gate in index.ts):
//   GET  /api/admin/store-status            mode of this deployment + registered rounds (count and a sample)
//   POST /api/admin/store-drain {limit?}    legacy mode only: fold + verify + deregister up to `limit` rounds
//   GET  /api/admin/store-round?code=X      one round's physical layout (any mode)

type AnyEnv = { COURSE_CATALOG: DurableObjectNamespace; GOLF_ROUND: DurableObjectNamespace; STORE_JOURNAL?: string };
const catalog = (env: AnyEnv) => env.COURSE_CATALOG.get(env.COURSE_CATALOG.idFromName("global"));
const json = (b: any) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
export const journalEnabled = (env: { STORE_JOURNAL?: string }) => String(env?.STORE_JOURNAL || "").trim().toLowerCase() === "on";

// GolfRound -> catalog: record that this round may hold journal-layout data. True only once durably stored.
export async function storeRegister(env: AnyEnv, code: string): Promise<boolean> {
  if (!code || !env?.COURSE_CATALOG) return false;
  try { const r = await catalog(env).fetch("https://do/storereg-put", json({ code })); return r.ok && !!((await r.json()) as any)?.ok; } catch { return false; }
}

// CourseCatalog side (key-value API of its storage). Paths chosen not to collide with the catalog's suffix routes.
export async function catalogStoreReg(storage: any, url: URL, request: Request): Promise<Response | null> {
  const p = url.pathname;
  if (p.endsWith("/storereg-put") && request.method === "POST") {
    const b: any = await request.json().catch(() => ({}));
    const code = String(b?.code || "").toUpperCase().slice(0, 40); if (!code) return Response.json({ ok: false });
    if ((await storage.get("storereg:" + code)) == null) await storage.put("storereg:" + code, { at: Date.now() });
    return Response.json({ ok: true });
  }
  if (p.endsWith("/storereg-del") && request.method === "POST") {
    const b: any = await request.json().catch(() => ({}));
    const code = String(b?.code || "").toUpperCase().slice(0, 40); if (!code) return Response.json({ ok: false });
    await storage.delete("storereg:" + code);
    return Response.json({ ok: true });
  }
  if (p.endsWith("/storereg-scan")) {
    const limit = Math.max(1, Math.min(1000, Number(url.searchParams.get("limit")) || 1000));
    const m: Map<string, any> = await storage.list({ prefix: "storereg:" });
    const codes = [...m.keys()].map((k) => k.slice(9));
    return Response.json({ total: codes.length, codes: codes.slice(0, limit) });
  }
  return null;
}

async function scan(env: AnyEnv, limit: number): Promise<{ total: number; codes: string[] }> {
  const r = await catalog(env).fetch("https://do/storereg-scan?limit=" + limit);
  return (await r.json()) as any;
}
const roundRelease = async (env: AnyEnv, code: string, action: "status" | "fold") => {
  const r = await env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(code)).fetch("https://do/__store-release", json({ action }));
  return (await r.json()) as any;
};

// Admin routes. Returns null for any other path. The caller has already checked the admin key.
export async function handleStoreAdmin(path: string, request: Request, env: AnyEnv): Promise<Response | null> {
  const url = new URL(request.url);
  const mode = journalEnabled(env) ? "journal" : "legacy";
  if (path === "/api/admin/store-status" && request.method === "GET") {
    const s = await scan(env, 50);
    return Response.json({ ok: true, mode, registered: s.total, sample: s.codes, safeToRollback: mode === "legacy" && s.total === 0 }, { headers: { "cache-control": "no-store" } });
  }
  if (path === "/api/admin/store-round" && request.method === "GET") {
    const code = String(url.searchParams.get("code") || "").toUpperCase();
    if (!code) return Response.json({ ok: false, error: "code" }, { status: 400 });
    return Response.json({ ok: true, mode, code, round: await roundRelease(env, code, "status") }, { headers: { "cache-control": "no-store" } });
  }
  if (path === "/api/admin/store-drain" && request.method === "POST") {
    if (mode !== "legacy") return Response.json({ ok: false, error: "journal-enabled", detail: "Set STORE_JOURNAL to anything but \"on\" (or remove it) and let the new deployment go live before draining." }, { status: 409 });
    const b: any = await request.json().catch(() => ({}));
    const limit = Math.max(1, Math.min(500, Number(b?.limit) || 100));
    const { codes } = await scan(env, limit);
    const failures: any[] = []; let cleaned = 0;
    const work = codes.slice();
    const worker = async () => {
      for (let code = work.shift(); code; code = work.shift()) {
        try {
          const res = await roundRelease(env, code, "fold");
          if (res?.ok && res.status?.clean) { await catalog(env).fetch("https://do/storereg-del", json({ code })); cleaned++; }
          else failures.push({ code, error: res?.error || "not-clean", status: res?.status || null });
        } catch (e: any) { failures.push({ code, error: String(e?.message || e).slice(0, 200) }); }
      }
    };
    await Promise.all(Array.from({ length: Math.min(8, codes.length) }, worker));
    const after = await scan(env, 50);
    return Response.json({ ok: after.total === 0 && failures.length === 0, mode, visited: codes.length, cleaned, failures, remaining: after.total, safeToRollback: after.total === 0 }, { headers: { "cache-control": "no-store" } });
  }
  return null;
}
