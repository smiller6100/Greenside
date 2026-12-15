// worker/_mock_react.mjs
function useRef(init) {
  return { current: init };
}
function useState(init) {
  const box = { v: init };
  const set = (x) => {
    box.v = typeof x === "function" ? x(box.v) : x;
  };
  return [init, set];
}
function useEffect(fn) {
  try {
    const c = fn();
    if (typeof c === "function") useEffect._cleanups.push(c);
  } catch (e) {
  }
}
useEffect._cleanups = [];
function useMemo(fn) {
  return fn();
}

// src/lib/golf.ts
function roundDiffs(raw) {
  const out = [];
  for (const r of raw || []) {
    const course = r.course || [];
    const sc = (r.scores || {})[r.me] || {};
    let gross = 0, par = 0, hp = 0;
    for (const h of course) {
      const s = sc[h.num];
      if (s != null) {
        gross += s;
        par += h.par;
        hp++;
      }
    }
    if (hp >= 9) out.push({ date: r.endedAt || r.savedAt || 0, diff: (gross - par) * (18 / hp) });
  }
  return out.sort((a, b) => b.date - a.date);
}
function estimateHandicap(diffs) {
  const last = diffs.slice(0, 20);
  const n = last.length;
  if (n < 3) return null;
  const pick = (m) => {
    if (m >= 20) return [8, 0];
    if (m >= 19) return [7, 0];
    if (m >= 17) return [6, 0];
    if (m >= 15) return [5, 0];
    if (m >= 12) return [4, 0];
    if (m >= 9) return [3, 0];
    if (m >= 7) return [2, 0];
    if (m >= 6) return [2, -1];
    if (m === 5) return [1, 0];
    if (m === 4) return [1, -1];
    return [1, -2];
  };
  const [cnt, adj] = pick(n);
  const lowest = [...last].sort((a, b) => a.diff - b.diff).slice(0, cnt);
  const index = lowest.reduce((s, d) => s + d.diff, 0) / lowest.length + adj;
  return { index: Math.round(index * 10) / 10, n, used: cnt };
}

// src/lib/history.ts
function sourceOf(r) {
  if (r.source) return r.source;
  return r.outing ? "outing" : "casual";
}
function envOf(r) {
  return r.env === "test" ? "test" : "prod";
}
function participantOf(r) {
  return String(r.me || "-");
}
function recordId(r) {
  return `${envOf(r)}:${String(r.code || "-")}:${participantOf(r)}`;
}
function authorityTier(r) {
  return typeof r.rev === "number" ? 1 : 0;
}
function revisionOf(r) {
  return typeof r.rev === "number" ? r.rev : typeof r.savedAt === "number" ? r.savedAt : 0;
}
var OWN_BALL = /* @__PURE__ */ new Set(["", "individual", "singles", "stroke", "bestball", "best-ball", "best2"]);
var SHARED_BALL = /* @__PURE__ */ new Set(["scramble", "altshot", "alternate", "alternateshot", "foursomes"]);
function isIndividualEligible(r) {
  const tm = String(r.teamMode || "").toLowerCase();
  if (SHARED_BALL.has(tm)) return false;
  if (OWN_BALL.has(tm)) return true;
  return false;
}
function hasUsablePar(r) {
  const course = r.course || [];
  if (!course.length) return true;
  const sc = (r.scores || {})[String(r.me)] || {};
  let anyPar = false, anyScored = false;
  for (const h of course) {
    const par = Number(h.par);
    const scored = sc[h.num] != null;
    if (scored) anyScored = true;
    if (par >= 3 && par <= 6) anyPar = true;
    else if (scored) return false;
  }
  return anyScored ? anyPar : true;
}
function isCompleteRound(r) {
  if (!isFinalized(r)) return false;
  try {
    const sc = (r.scores || {})[String(r.me)] || {};
    const played = Object.values(sc).filter((v) => v != null && v !== "").length;
    return played >= 9;
  } catch {
    return false;
  }
}
function eligibleForHandicap(r) {
  return !r.hidden && !isProvisional(r) && isActive(r) && isIndividualEligible(r) && isCompleteRound(r) && hasUsablePar(r);
}
function isFinalized(r) {
  const managed = sourceOf(r) !== "casual";
  if (managed) return r.lifecycle === "finalized" || r.lifecycle === "corrected";
  return !!r.endedAt || r.lifecycle === "finalized" || r.lifecycle === "corrected";
}
function isActive(r) {
  return !r.cancelled && r.lifecycle !== "cancelled" && r.lifecycle !== "superseded";
}
function mergeRecords(a, b, cap = 200) {
  const map = /* @__PURE__ */ new Map();
  for (const r of [...a || [], ...b || []]) {
    if (!r || !r.code) continue;
    const id = recordId(r);
    const cur = map.get(id);
    if (!cur) {
      map.set(id, r);
      continue;
    }
    const rt = authorityTier(r), ct = authorityTier(cur);
    if (rt > ct) {
      map.set(id, r);
      continue;
    }
    if (rt < ct) {
      continue;
    }
    if (rt === 1) {
      if (r.rev > cur.rev) map.set(id, r);
    } else {
      if ((r.savedAt || 0) > (cur.savedAt || 0) || (r.savedAt || 0) === (cur.savedAt || 0) && (r.endedAt || 0) > (cur.endedAt || 0)) map.set(id, r);
    }
  }
  return Array.from(map.values()).sort((x, y) => revisionOf(y) - revisionOf(x)).slice(0, cap);
}
function isProvisional(r) {
  return r.provisional === true;
}
function eligibleForHandicapInput(rounds, env = "prod") {
  return (rounds || []).filter((r) => envOf(r) === env && eligibleForHandicap(r));
}
function isolateForAccount(rounds, acctId) {
  return (rounds || []).filter((r) => !r.acct || r.acct === acctId);
}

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

// src/lib/courses.ts
function currentAcctId() {
  try {
    return JSON.parse(localStorage.getItem("gs:account") || "null")?.id || null;
  } catch {
    return null;
  }
}
var GUEST_KEY = "gs:courses";
function keyFor(acctId) {
  return acctId ? `gs:courses:${acctId}` : GUEST_KEY;
}
function readFrom(key) {
  try {
    const a = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(a) ? a : [];
  } catch {
    return [];
  }
}
function writeTo(key, list) {
  try {
    localStorage.setItem(key, JSON.stringify(list.slice(0, 80)));
  } catch {
  }
}
var _pusher = null;
function setCoursePusher(fn) {
  _pusher = fn;
}
function mergeLists(a, b) {
  const by = /* @__PURE__ */ new Map();
  for (const c of [...a, ...b]) {
    if (!c || !c.name) continue;
    const k = courseKey(c);
    const prev = by.get(k);
    if (!prev) {
      by.set(k, { ...c });
      continue;
    }
    const pa = prev.favAt || 0, ca = c.favAt || 0;
    const fav = ca > pa ? !!c.fav : ca < pa ? !!prev.fav : !!(prev.fav || c.fav);
    by.set(k, {
      ...prev,
      ...c,
      fav,
      favAt: Math.max(pa, ca),
      played: Math.max(prev.played || 0, c.played || 0),
      where: c.where || prev.where,
      lat: c.lat ?? prev.lat ?? null,
      lng: c.lng ?? prev.lng ?? null
    });
  }
  return [...by.values()].sort((x, y) => (y.played || 0) - (x.played || 0)).slice(0, 80);
}
function applyRemoteCourses(remote) {
  const id = currentAcctId();
  if (!id || !Array.isArray(remote)) return;
  const key = keyFor(id);
  writeTo(key, mergeLists(readFrom(key), remote.filter((c) => c && c.name)));
}
function courseKey(c) {
  if (c.id) return String(c.id);
  return `${(c.name || "").trim().toLowerCase()}::${(c.where || "").trim().toLowerCase()}`;
}

// src/lib/bag.ts
function currentAcctId2() {
  try {
    return JSON.parse(localStorage.getItem("gs:account") || "null")?.id || null;
  } catch {
    return null;
  }
}
var GUEST_KEY2 = "gs:bag";
function keyFor2(acctId) {
  return acctId ? `gs:bag:${acctId}` : GUEST_KEY2;
}
function readFrom2(key) {
  try {
    const a = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(a) ? a : [];
  } catch {
    return [];
  }
}
function writeTo2(key, list) {
  try {
    localStorage.setItem(key, JSON.stringify(list.slice(0, 60)));
  } catch {
  }
}
var _pusher2 = null;
function setBagPusher(fn) {
  _pusher2 = fn;
}
function mergeBags(a, b) {
  const by = /* @__PURE__ */ new Map();
  for (const c of [...a, ...b]) {
    if (!c || !c.id) continue;
    const prev = by.get(c.id);
    if (!prev) {
      by.set(c.id, { ...c });
      continue;
    }
    const pt = Math.max(prev.updatedAt || 0, prev.removedAt || 0);
    const ct = Math.max(c.updatedAt || 0, c.removedAt || 0);
    by.set(c.id, ct >= pt ? { ...prev, ...c } : { ...c, ...prev });
  }
  return [...by.values()].sort((x, y) => (x.order || 0) - (y.order || 0)).slice(0, 60);
}
function applyRemoteBag(remote) {
  const id = currentAcctId2();
  if (!id || !Array.isArray(remote)) return;
  const key = keyFor2(id);
  writeTo2(key, mergeBags(readFrom2(key), remote.filter((c) => c && c.id && c.name)));
}

// src/lib/account.ts
function pushPrefs(prefs) {
  const ctx = opCtx();
  if (!ctx) return;
  fetch("/api/account/prefs", { method: "PUT", headers: { ...headersFor(ctx), "content-type": "application/json" }, body: JSON.stringify(prefs) }).catch(() => {
  });
}
setCoursePusher((courses) => pushPrefs({ courses }));
setBagPusher((bag) => pushPrefs({ bag }));
function sessionGen() {
  try {
    return parseInt(localStorage.getItem("gs:sessionGen") || "0", 10) || 0;
  } catch {
    return 0;
  }
}
function getAccount() {
  try {
    const a = JSON.parse(localStorage.getItem("gs:account") || "null");
    return a && a.id && a.secret ? a : null;
  } catch {
    return null;
  }
}
function writeAccount(a) {
  try {
    localStorage.setItem("gs:account", JSON.stringify(a));
  } catch {
  }
}
function stashKey(id) {
  return "gs:acctstash:" + id;
}
function seedStashKey(id) {
  return "gs:seedstash:" + id;
}
function getHcpSeed() {
  try {
    return JSON.parse(localStorage.getItem("gs:hcpSeed") || "null");
  } catch {
    return null;
  }
}
async function setHcpSeed(index) {
  if (index == null || typeof index !== "number" || !isFinite(index) || index < -10 || index > 54) return null;
  const seed = { index: Math.round(index * 10) / 10, enteredAt: Date.now(), source: "entered", synced: false };
  try {
    localStorage.setItem("gs:hcpSeed", JSON.stringify(seed));
  } catch {
  }
  const ctx = opCtx();
  if (ctx) {
    try {
      const r = await fetch("/api/account/hcp", { method: "PUT", headers: { ...headersFor(ctx), "content-type": "application/json" }, body: JSON.stringify({ index: seed.index }) });
      if (ctxValid(ctx) && r.ok) {
        const d = await r.json().catch(() => null);
        if (d && d.ok !== false) {
          const cur = getHcpSeed();
          const confirmed = d.hcpSeed ? { ...d.hcpSeed, synced: true } : { ...seed, synced: true };
          if (!cur || cur.synced === false || (cur.enteredAt || 0) <= (confirmed.enteredAt || 0)) {
            try {
              localStorage.setItem("gs:hcpSeed", JSON.stringify(confirmed));
            } catch {
            }
            return confirmed;
          }
        }
      }
    } catch {
    }
  }
  return getHcpSeed() || seed;
}
function opCtx() {
  const a = getAccount();
  return a ? { id: a.id, secret: a.secret, gen: sessionGen() } : null;
}
function headersFor(ctx) {
  return { "x-account-id": ctx.id, "x-account-secret": ctx.secret };
}
function ctxValid(ctx) {
  return !!ctx && sessionGen() === ctx.gen && getAccount()?.id === ctx.id;
}
var syncSeq = 0;
var lastAppliedSync = 0;
function loadLocalRounds() {
  try {
    return JSON.parse(localStorage.getItem("gs:rounds") || "[]");
  } catch {
    return [];
  }
}
function saveLocalRoundsSafe(rs) {
  try {
    localStorage.setItem("gs:rounds", JSON.stringify(rs));
    return true;
  } catch {
    return false;
  }
}
function tombKey() {
  const a = getAccount();
  return a ? "gs:deleted:" + a.id : "gs:deleted:guest";
}
function loadScopedTombstones() {
  try {
    return JSON.parse(localStorage.getItem(tombKey()) || "[]");
  } catch {
    return [];
  }
}
function loadLegacyTombstones() {
  try {
    return JSON.parse(localStorage.getItem("gs:deleted") || "[]");
  } catch {
    return [];
  }
}
function basisKey() {
  const a = getAccount();
  return a ? "gs:tombbasis:" + a.id : "gs:tombbasis:guest";
}
function getDeleteBasis(code) {
  try {
    return JSON.parse(localStorage.getItem(basisKey()) || "{}")[code] ?? null;
  } catch {
    return null;
  }
}
function codeOfTomb(t) {
  const parts = String(t).split(":");
  return parts.length >= 3 ? parts[1] : String(t);
}
function isTombstoned(r, scoped, legacy) {
  if (scoped.has(recordId(r)) || r && r.code != null && scoped.has(String(r.code))) return true;
  if (r && !r.acct && r.code != null && legacy.has(String(r.code))) return true;
  return false;
}
async function pushRoundConfirmed(snap, ctx = opCtx()) {
  if (!ctx || !snap || !snap.code) return false;
  try {
    const r = await fetch("/api/account/round", { method: "PUT", headers: { ...headersFor(ctx), "content-type": "application/json" }, body: JSON.stringify(snap) });
    if (!ctxValid(ctx)) return false;
    if (!r.ok) return false;
    try {
      const d = await r.json();
      return d && d.ok !== false;
    } catch {
      return true;
    }
  } catch {
    return false;
  }
}
function loadLocalCups() {
  try {
    return JSON.parse(localStorage.getItem("gs:cups") || "[]");
  } catch {
    return [];
  }
}
function saveLocalCups(cs) {
  try {
    localStorage.setItem("gs:cups", JSON.stringify(cs.slice(0, 60)));
  } catch {
  }
}
function cupStashKey(id) {
  return "gs:cupstash:" + id;
}
function isolateCupsForAccount(cs, id) {
  return (cs || []).filter((c) => c && (!c.acct || c.acct === id));
}
function mergeCups(local, cloud) {
  const map = {};
  for (const c of [...cloud || [], ...local || []]) {
    if (!c || !c.code) continue;
    const cur = map[c.code];
    if (!cur || (c.ts || 0) >= (cur.ts || 0)) map[c.code] = { code: String(c.code), name: c.name || cur?.name || "Ryder Cup", ts: c.ts || cur?.ts || Date.now(), acct: c.acct ?? cur?.acct };
  }
  return Object.values(map).sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 60);
}
async function syncDown() {
  const ctx = opCtx();
  if (!ctx) return null;
  const myId = ctx.id;
  const mySeq = ++syncSeq;
  try {
    const stash = JSON.parse(localStorage.getItem(stashKey(myId)) || "[]");
    if (stash && stash.length) {
      const restored = mergeRecords(loadLocalRounds(), stash.map((x) => ({ ...x, acct: myId })), 2e3);
      if (saveLocalRoundsSafe(restored)) {
        const after = loadLocalRounds();
        if (stash.every((s) => after.some((r) => recordId(r) === recordId({ ...s, acct: myId })))) localStorage.removeItem(stashKey(myId));
      }
    }
    const curSeed = getHcpSeed();
    if (!curSeed) {
      const ss = localStorage.getItem(seedStashKey(myId));
      if (ss) localStorage.setItem("gs:hcpSeed", ss);
    }
    localStorage.removeItem(seedStashKey(myId));
  } catch {
  }
  try {
    const r = await fetch("/api/account/me", { headers: headersFor(ctx) });
    if (!r.ok) return null;
    const d = await r.json();
    if (!ctxValid(ctx) || mySeq < lastAppliedSync) return null;
    lastAppliedSync = mySeq;
    const scopedList = loadScopedTombstones();
    const legacy = new Set(loadLegacyTombstones());
    const cloudByCodeRec = Object.fromEntries((d.rounds || []).map((x) => [String(x.code), x]));
    const keptScoped = [];
    let tombChanged = false;
    for (const t of scopedList) {
      const code = codeOfTomb(t);
      const cloud2 = cloudByCodeRec[code];
      const basis = getDeleteBasis(code);
      if (cloud2 && basis != null && (cloud2.savedAt || 0) > basis) {
        tombChanged = true;
        continue;
      }
      keptScoped.push(t);
    }
    if (tombChanged) {
      try {
        localStorage.setItem(tombKey(), JSON.stringify(keptScoped));
      } catch {
      }
    }
    const scoped = new Set(keptScoped);
    const localIso = isolateForAccount(loadLocalRounds(), myId);
    const cloud = (d.rounds || []).map((x) => ({ ...x, acct: myId }));
    const merged = mergeRecords(localIso, cloud, 2e3).filter((rr) => !isTombstoned(rr, scoped, legacy));
    saveLocalRoundsSafe(merged);
    const cloudById = Object.fromEntries((d.rounds || []).map((x) => [recordId({ ...x, acct: myId }), x]));
    const cloudCodes = new Set((d.rounds || []).map((x) => String(x.code)));
    for (const rr of merged) {
      if (rr.acct !== myId) continue;
      const c = cloudById[recordId(rr)];
      const sameTier = authorityTier(rr) === authorityTier({ ...c, acct: myId });
      const higher = !c || authorityTier(rr) > authorityTier({ ...c, acct: myId }) || sameTier && revisionOf(rr) > revisionOf(c) || // A FINALIZED local round always pushes over a non-finalized cloud copy at the same tier — so a round
      // finished offline reliably synchronizes its completed record on reconnect, even if an earlier
      // in-progress/empty snapshot was pushed first at a similar timestamp.
      sameTier && isFinalized(rr) && !isFinalized({ ...c, acct: myId });
      if (higher) pushRoundConfirmed(rr, ctx);
    }
    for (const t of keptScoped) {
      const code = codeOfTomb(t);
      if (cloudCodes.has(code)) fetch("/api/account/round", { method: "DELETE", headers: { ...headersFor(ctx), "content-type": "application/json" }, body: JSON.stringify({ code, basis: getDeleteBasis(code) }) }).catch(() => {
      });
    }
    const cupStash = (() => {
      try {
        return JSON.parse(localStorage.getItem(cupStashKey(myId)) || "[]");
      } catch {
        return [];
      }
    })();
    const localCupsIso = isolateCupsForAccount(loadLocalCups(), myId);
    const cloudCups = (d.cups || []).map((c) => ({ ...c, acct: myId }));
    saveLocalCups(mergeCups(mergeCups(localCupsIso, cupStash), cloudCups));
    try {
      localStorage.removeItem(cupStashKey(myId));
    } catch {
    }
    try {
      const local = getHcpSeed();
      if (d.hcpSeed) {
        const serverNewer = !local || local.synced !== false || (d.hcpSeed.enteredAt || 0) >= (local.enteredAt || 0);
        if (serverNewer) localStorage.setItem("gs:hcpSeed", JSON.stringify({ ...d.hcpSeed, synced: true }));
      } else if (local && local.synced !== false) {
        localStorage.removeItem("gs:hcpSeed");
      }
    } catch {
    }
    if (d.name && d.name !== getAccount()?.name) {
      const cur = getAccount();
      if (cur) writeAccount({ ...cur, name: d.name });
    }
    try {
      const prefs = d.prefs || null;
      if (prefs && typeof prefs === "object") {
        if (Array.isArray(prefs.courses)) applyRemoteCourses(prefs.courses);
        if (Array.isArray(prefs.bag)) applyRemoteBag(prefs.bag);
        const pkey = `gs:profile:${myId}`;
        const prof = JSON.parse(localStorage.getItem(pkey) || "{}");
        if (prefs.formats && typeof prefs.formats === "object" && !prof.formats) prof.formats = prefs.formats;
        if (typeof prefs.hcpMode === "string" && !prof.hcpMode) prof.hcpMode = prefs.hcpMode;
        if (Array.isArray(prefs.recentPlayers) && !(Array.isArray(prof.recent) && prof.recent.length)) prof.recent = prefs.recentPlayers;
        localStorage.setItem(pkey, JSON.stringify(prof));
      }
    } catch {
    }
    return { name: d.name || getAccount()?.name || "", friends: d.friends || [], prefs: d.prefs || null };
  } catch {
    return null;
  }
}

// src/lib/handicap.ts
function loadRawRounds() {
  try {
    return JSON.parse(localStorage.getItem("gs:rounds") || "[]");
  } catch {
    return [];
  }
}
function settledRounds(rounds, unsettled) {
  return (rounds || []).filter((r) => !unsettled.has(String(r && r.code)));
}
function estimatedHandicap(rounds, unsettled, env = "prod") {
  try {
    return estimateHandicap(roundDiffs(eligibleForHandicapInput(settledRounds(rounds, unsettled), env)));
  } catch {
    return null;
  }
}
function parseSeedInput(raw) {
  const t = (raw || "").trim();
  if (t === "" || t === "-" || t === "." || t === "-." || t === "+" || t === "+.") return { ok: false, error: "Enter your index, e.g. 12.4" };
  let v = Number(t);
  if (t[0] === "+") v = -Math.abs(Number(t.slice(1)));
  if (!isFinite(v)) return { ok: false, error: "Enter a number, e.g. 12.4" };
  if (v < -10 || v > 54) return { ok: false, error: "Index must be between -10 and 54" };
  return { ok: true, value: Math.round(v * 10) / 10 };
}
async function saveSeedInput(raw) {
  const p = parseSeedInput(raw);
  if (!p.ok) return { ok: false, error: p.error };
  const s = await setHcpSeed(p.value);
  if (!s) return { ok: false, error: "Couldn't save that index." };
  return { ok: true, seed: s, synced: s.synced !== false };
}
function useHandicap(env = "prod") {
  const [syncing, setSyncing] = useState(() => !!getAccount());
  const [dataRev, setDataRev] = useState(0);
  const [seed, setSeed] = useState(getHcpSeed());
  const [unsettled, setUnsettled] = useState(() => /* @__PURE__ */ new Set());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!getAccount()) {
      setSyncing(false);
      return;
    }
    let done = false;
    syncDown().finally(() => {
      if (!mounted.current || done) return;
      done = true;
      setSyncing(false);
      setSeed(getHcpSeed());
      setDataRev((v) => v + 1);
    });
  }, []);
  useEffect(() => {
    let alive = true;
    const scan = async () => {
      try {
        const codes = await unsettledRoundCodes();
        if (alive) setUnsettled(new Set(codes.map((c) => String(c))));
      } catch {
      }
    };
    scan();
    const iv = setInterval(scan, 4e3);
    return () => {
      alive = false;
      clearInterval(iv);
    };
  }, [dataRev]);
  const rawRounds = useMemo(() => loadRawRounds(), [dataRev, syncing]);
  const settled = useMemo(() => settledRounds(rawRounds, unsettled), [rawRounds, unsettled]);
  const hcp = useMemo(() => estimatedHandicap(rawRounds, unsettled, env), [rawRounds, unsettled, env]);
  const refresh = () => setDataRev((v) => v + 1);
  return { hcp, seed, setSeed, syncing, rawRounds, settled, unsettled, dataRev, refresh };
}
export {
  estimatedHandicap,
  parseSeedInput,
  saveSeedInput,
  settledRounds,
  useHandicap
};
