// src/lib/outbox.ts
function memBackend() {
  const m = /* @__PURE__ */ new Map();
  return {
    durable: false,
    async tx(_mode, fn) {
      const snap = new Map(m);
      const kv = {
        async get(k) {
          return m.has(k) ? JSON.parse(JSON.stringify(m.get(k))) : null;
        },
        async getAll() {
          return [...m.entries()].map(([key, val]) => ({ key, val: JSON.parse(JSON.stringify(val)) }));
        },
        put(k, v) {
          m.set(k, JSON.parse(JSON.stringify(v)));
        },
        del(k) {
          m.delete(k);
        }
      };
      try {
        return await fn(kv);
      } catch (e) {
        m.clear();
        for (const [k, v] of snap) m.set(k, v);
        throw e;
      }
    }
  };
}
function idbBackend() {
  const DB = "gss-outbox", STORE = "kv";
  let dbp = null;
  const open = () => dbp ||= new Promise((resolve, reject) => {
    let req;
    try {
      req = indexedDB.open(DB, 1);
    } catch (e) {
      reject(e);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("idb-open-error"));
    req.onblocked = () => reject(new Error("idb-blocked"));
  });
  return {
    durable: true,
    async tx(mode, fn) {
      const db = await open();
      return new Promise((resolve, reject) => {
        let t;
        try {
          t = db.transaction(STORE, mode);
        } catch (e) {
          reject(e);
          return;
        }
        const store = t.objectStore(STORE);
        let result;
        let failed = false;
        const req = (r) => new Promise((res, rej) => {
          r.onsuccess = () => res(r.result);
          r.onerror = () => rej(r.error);
        });
        const kv = {
          get: (k) => req(store.get(k)).then((v) => v ?? null),
          getAll: async () => {
            const keys = await req(store.getAllKeys());
            const vals = await req(store.getAll());
            return keys.map((key, i) => ({ key: String(key), val: vals[i] }));
          },
          put: (k, v) => {
            store.put(v, k);
          },
          del: (k) => {
            store.delete(k);
          }
        };
        Promise.resolve(fn(kv)).then((r) => {
          result = r;
        }).catch((e) => {
          failed = true;
          try {
            t.abort();
          } catch {
          }
          reject(e);
        });
        t.oncomplete = () => {
          if (!failed) resolve(result);
        };
        t.onabort = () => {
          if (!failed) reject(t.error || new Error("idb-abort"));
        };
        t.onerror = () => {
          if (!failed) reject(t.error || new Error("idb-error"));
        };
      });
    }
  };
}
var backend = (() => {
  try {
    return typeof indexedDB !== "undefined" ? idbBackend() : memBackend();
  } catch {
    return memBackend();
  }
})();
function __setBackend(b) {
  backend = b;
}
function durable() {
  return backend.durable;
}
var opKey = (id) => "op:" + id;
function cellMetaKey(code, env, authId, scorer, ck) {
  return `cell:${code}:${env}:${authId}:${scorer}:${ck}`;
}
function cellKeyFor(kind, player, hole, key, group) {
  if (kind === "teamScore") return `team:${group || ""}:${hole}`;
  if (kind === "stat") return `stat:${key || ""}:${player}:${hole}`;
  return `score:${player}:${hole}`;
}
async function enqueueOp(args) {
  const ck = cellKeyFor(args.kind, args.player, args.hole, args.key, args.group);
  const mk = cellMetaKey(args.code, args.env, args.authId, args.scorer, ck);
  return backend.tx("readwrite", async (s) => {
    const cell = await s.get(mk) || { seq: 0 };
    const seq = cell.seq + 1;
    const opId = `${args.code}:${args.env}:${args.authId}:${ck}:${args.scorer}:${seq}:${Math.random().toString(36).slice(2, 8)}`;
    const entry = { opId, code: args.code, env: args.env, scorer: args.scorer, authId: args.authId, kind: args.kind, player: args.player, hole: args.hole, key: args.key, group: args.group, value: args.value, seq, basis: Math.max(0, Number(args.basis) || 0), savedAt: Date.now() };
    s.put(opKey(opId), entry);
    s.put(mk, { seq });
    return entry;
  });
}
async function markAcked(opId) {
  await backend.tx("readwrite", async (s) => {
    if (await s.get(opKey(opId))) s.del(opKey(opId));
  });
}
async function markConflict(opId, serverRev, serverValue) {
  await backend.tx("readwrite", async (s) => {
    const e = await s.get(opKey(opId));
    if (!e) return;
    e.acked = true;
    e.conflict = true;
    e.serverRev = serverRev;
    e.serverValue = serverValue;
    s.put(opKey(opId), e);
  });
}
async function markRejected(opId, error) {
  await backend.tx("readwrite", async (s) => {
    const e = await s.get(opKey(opId));
    if (!e) return;
    e.acked = true;
    e.rejected = error || "rejected";
    s.put(opKey(opId), e);
  });
}
async function entries(code) {
  return backend.tx("readonly", async (s) => (await s.getAll()).filter((r) => r.key.startsWith("op:") && r.val && r.val.code === code).map((r) => r.val));
}
async function pending(code, authId) {
  if (!authId) return [];
  return (await entries(code)).filter((e) => !e.acked && e.authId === authId).sort((a, b) => a.savedAt - b.savedAt || a.seq - b.seq);
}
async function conflicts(code, authId) {
  if (!authId) return [];
  return (await entries(code)).filter((e) => e.conflict && e.serverRev != null && e.authId === authId);
}
async function pendingCount(code, authId) {
  return (await pending(code, authId)).length;
}
async function pendingRoundCodes() {
  return backend.tx("readonly", async (s) => {
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const r of await s.getAll()) {
      const e = r.val;
      if (r.key.startsWith("op:") && e && !e.acked && !e.conflict && !e.rejected && e.code && e.authId) {
        const k = e.code + "|" + e.authId;
        if (!seen.has(k)) {
          seen.add(k);
          out.push({ code: String(e.code), authId: String(e.authId) });
        }
      }
    }
    return out;
  });
}
async function unsettledRoundCodes() {
  return backend.tx("readonly", async (s) => {
    const codes = /* @__PURE__ */ new Set();
    for (const r of await s.getAll()) {
      const e = r.val;
      if (r.key.startsWith("op:") && e && e.code && (!e.acked || e.conflict || e.rejected != null)) codes.add(String(e.code));
    }
    return [...codes];
  });
}
async function rejections(code, authId) {
  if (!authId) return [];
  return (await entries(code)).filter((e) => e.rejected != null && e.authId === authId);
}
async function discardRejected(opId) {
  try {
    await backend.tx("readwrite", async (s) => {
      s.del(opKey(opId));
    });
  } catch {
  }
}
async function resolveConflict(opId) {
  try {
    await backend.tx("readwrite", async (s) => {
      s.del(opKey(opId));
    });
  } catch {
  }
}
export {
  __setBackend,
  cellKeyFor,
  conflicts,
  discardRejected,
  durable,
  enqueueOp,
  markAcked,
  markConflict,
  markRejected,
  pending,
  pendingCount,
  pendingRoundCodes,
  rejections,
  resolveConflict,
  unsettledRoundCodes
};
