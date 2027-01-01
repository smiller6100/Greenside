/// <reference types="@cloudflare/workers-types" />
// SPECT — Durable Object request meter for benchmarks (TEST_MODE + DO_METER=1 only; inert otherwise).
// Wraps every DurableObjectNamespace binding on `env` so each stub.fetch() made by the Worker is counted by binding
// and by DO path (the billed unit: one DO request per fetch, WebSocket upgrades included). DO -> DO calls made from
// inside an object are NOT counted (they use the object's own env), so the meter is a lower bound; on the spectator
// paths measured by worker/spect_bench.mjs no DO -> DO calls happen (single-round event).
//   GET  /__dometer          -> { total, byBinding, byPath }
//   POST /__dometer/reset    -> zeroes the counters
const counts = { total: 0, byBinding: {} as Record<string, number>, byPath: {} as Record<string, number> };

function wrapNs(name: string, ns: any): any {
  return new Proxy(ns, {
    get(target, prop) {
      const v = target[prop];
      if (prop !== "get" || typeof v !== "function") return typeof v === "function" ? v.bind(target) : v;
      return (id: any, ...rest: any[]) => {
        const stub = v.call(target, id, ...rest);
        return new Proxy(stub, {
          get(s, p) {
            const f = s[p];
            if (p !== "fetch" || typeof f !== "function") return typeof f === "function" ? f.bind(s) : f;
            return (input: any, init?: any) => {
              let path = "?";
              try { path = new URL(typeof input === "string" ? input : input.url).pathname.replace(/[A-Z0-9]{5,}/g, ":c"); } catch { /* */ }
              counts.total++; counts.byBinding[name] = (counts.byBinding[name] || 0) + 1;
              const k = name + " " + path; counts.byPath[k] = (counts.byPath[k] || 0) + 1;
              return f.call(s, input, init);
            };
          },
        });
      };
    },
  });
}

export function meterEnv<E>(env: E): E {
  const out: any = { ...(env as any) };
  for (const [k, v] of Object.entries(env as any)) if (v && typeof (v as any).idFromName === "function" && typeof (v as any).get === "function") out[k] = wrapNs(k, v);
  return out;
}

export function meterRoute(path: string, method: string): Response | null {
  if (path === "/__dometer" && method === "GET") return Response.json(counts);
  if (path === "/__dometer/reset" && method === "POST") { counts.total = 0; counts.byBinding = {}; counts.byPath = {}; return Response.json({ ok: true }); }
  return null;
}
