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
function isFinalized(r) {
  const managed = sourceOf(r) !== "casual";
  if (managed) return r.lifecycle === "finalized" || r.lifecycle === "corrected";
  return !!r.endedAt || r.lifecycle === "finalized" || r.lifecycle === "corrected";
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
function isCasual(r) {
  return sourceOf(r) === "casual";
}
function unassociatedGuestCasual(rounds) {
  return (rounds || []).filter((r) => r && r.code && !r.acct && isCasual(r));
}
function isolateForAccount(rounds, acctId) {
  return (rounds || []).filter((r) => !r.acct || r.acct === acctId);
}
function guestRoundsOnly(rounds) {
  return (rounds || []).filter((r) => !r.acct);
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

// src/lib/account.ts
function pushPrefs(prefs) {
  const ctx = opCtx();
  if (!ctx) return;
  fetch("/api/account/prefs", { method: "PUT", headers: { ...headersFor(ctx), "content-type": "application/json" }, body: JSON.stringify(prefs) }).catch(() => {
  });
}
setCoursePusher((courses) => pushPrefs({ courses }));
function sessionGen() {
  try {
    return parseInt(localStorage.getItem("gs:sessionGen") || "0", 10) || 0;
  } catch {
    return 0;
  }
}
function bumpSessionGen() {
  try {
    localStorage.setItem("gs:sessionGen", String(sessionGen() + 1));
  } catch {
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
function setAccount(a) {
  writeAccount(a);
  bumpSessionGen();
}
function stashKey(id) {
  return "gs:acctstash:" + id;
}
function seedStashKey(id) {
  return "gs:seedstash:" + id;
}
function clearAccount() {
  const a = getAccount();
  try {
    const all = loadLocalRounds();
    if (a) {
      const owned = all.filter((r) => r && r.acct === a.id);
      if (owned.length) {
        let prior = [];
        try {
          prior = JSON.parse(localStorage.getItem(stashKey(a.id)) || "[]");
        } catch {
          prior = [];
        }
        localStorage.setItem(stashKey(a.id), JSON.stringify(mergeRecords(prior, owned, 2e3)));
      }
      try {
        const seed = localStorage.getItem("gs:hcpSeed");
        if (seed) localStorage.setItem(seedStashKey(a.id), seed);
      } catch {
      }
      try {
        const cups = loadLocalCups();
        const ownedCups = cups.filter((c) => c && c.acct === a.id);
        if (ownedCups.length) {
          let pc = [];
          try {
            pc = JSON.parse(localStorage.getItem(cupStashKey(a.id)) || "[]");
          } catch {
            pc = [];
          }
          localStorage.setItem(cupStashKey(a.id), JSON.stringify(mergeCups(pc, ownedCups)));
        }
        saveLocalCups(guestCupsOnly(cups));
      } catch {
      }
    }
    saveLocalRounds(guestRoundsOnly(all));
  } catch {
  }
  try {
    localStorage.removeItem("gs:hcpSeed");
  } catch {
  }
  try {
    localStorage.removeItem("gs:account");
  } catch {
  }
  bumpSessionGen();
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
function unassociatedGuestCount() {
  return getAccount() ? unassociatedGuestCasual(loadLocalRounds()).length : 0;
}
function migrationCandidates() {
  return getAccount() ? unassociatedGuestCasual(loadLocalRounds()) : [];
}
function pendKey(id) {
  return "gs:migpend:" + id;
}
function loadPending(id) {
  try {
    return JSON.parse(localStorage.getItem(pendKey(id)) || "[]");
  } catch {
    return [];
  }
}
function savePending(id, codes) {
  try {
    localStorage.setItem(pendKey(id), JSON.stringify(Array.from(new Set(codes))));
  } catch {
  }
}
function pendingMigrationCount() {
  const a = getAccount();
  return a ? loadPending(a.id).length : 0;
}
async function associateGuestRounds(codes) {
  const ctx = opCtx();
  if (!ctx) return { confirmed: 0, pending: 0 };
  const a = { id: ctx.id };
  const cands = unassociatedGuestCasual(loadLocalRounds());
  const want = codes && codes.length ? new Set(codes) : new Set(cands.map((r) => r.code));
  const prevPending = new Set(loadPending(a.id));
  const targets = cands.filter((r) => want.has(r.code) || prevPending.has(r.code));
  if (!targets.length) {
    savePending(a.id, []);
    return { confirmed: 0, pending: 0 };
  }
  savePending(a.id, targets.map((r) => r.code));
  let confirmed = 0;
  const stillPending = [];
  for (const r of targets) {
    if (!ctxValid(ctx)) {
      stillPending.push(r.code);
      continue;
    }
    const ok = await pushRoundConfirmed({ ...r, acct: a.id }, ctx);
    if (ok && ctxValid(ctx)) {
      const cur = loadLocalRounds();
      saveLocalRounds(cur.map((x) => x && x.code === r.code ? { ...x, acct: a.id } : x));
      confirmed++;
    } else {
      stillPending.push(r.code);
    }
  }
  savePending(a.id, stillPending);
  return { confirmed, pending: stillPending.length };
}
function authHeaders() {
  const a = getAccount();
  return a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {};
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
function saveLocalRounds(rs) {
  try {
    localStorage.setItem("gs:rounds", JSON.stringify(rs));
  } catch {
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
function addTombstone(idOrCode) {
  try {
    const k = tombKey();
    const t = JSON.parse(localStorage.getItem(k) || "[]");
    if (!t.includes(idOrCode)) {
      t.push(idOrCode);
      localStorage.setItem(k, JSON.stringify(t.slice(-400)));
    }
  } catch {
  }
}
function basisKey() {
  const a = getAccount();
  return a ? "gs:tombbasis:" + a.id : "gs:tombbasis:guest";
}
function recordDeleteBasis(code, savedAt) {
  try {
    const k = basisKey();
    const m = JSON.parse(localStorage.getItem(k) || "{}");
    m[code] = savedAt ?? null;
    localStorage.setItem(k, JSON.stringify(m));
  } catch {
  }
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
function deleteRound(code) {
  const ctx = opCtx();
  const all = loadLocalRounds();
  const target = all.find((r) => r && r.code === code);
  addTombstone(target ? recordId(target) : code);
  if (target) addTombstone(String(code));
  saveLocalRounds(all.filter((r) => r && r.code !== code));
  const basis = target ? target.savedAt ?? null : null;
  recordDeleteBasis(code, basis);
  if (ctx) fetch("/api/account/round", { method: "DELETE", headers: { ...headersFor(ctx), "content-type": "application/json" }, body: JSON.stringify({ code, basis }) }).catch(() => {
  });
}
function mergeRounds(local, cloud) {
  return mergeRecords(local || [], cloud || [], 2e3);
}
function mergeRoundsByCode(local, cloud) {
  const map = {};
  for (const r of [...cloud || [], ...local || []]) {
    if (!r || !r.code) continue;
    const cur = map[r.code];
    const newer = !cur || (r.savedAt || 0) > (cur.savedAt || 0) || (r.savedAt || 0) === (cur.savedAt || 0) && (r.endedAt || 0) >= (cur.endedAt || 0);
    if (newer) map[r.code] = r;
  }
  return Object.values(map).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0)).slice(0, 60);
}
function pushRound(snap) {
  if (!getAccount() || !snap || !snap.code) return;
  fetch("/api/account/round", { method: "PUT", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify(snap) }).catch(() => {
  });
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
function guestCupsOnly(cs) {
  return (cs || []).filter((c) => c && !c.acct);
}
function isolateCupsForAccount(cs, id) {
  return (cs || []).filter((c) => c && (!c.acct || c.acct === id));
}
function addAccountCup(code, name) {
  const ctx = opCtx();
  if (!ctx || !code) return;
  fetch("/api/account/cup", { method: "PUT", headers: { ...headersFor(ctx), "content-type": "application/json" }, body: JSON.stringify({ code, name }) }).catch(() => {
  });
}
function removeAccountCup(code) {
  const ctx = opCtx();
  if (!ctx || !code) return;
  fetch("/api/account/cup", { method: "DELETE", headers: { ...headersFor(ctx), "content-type": "application/json" }, body: JSON.stringify({ code }) }).catch(() => {
  });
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
async function createAccount(name) {
  try {
    const r = await fetch("/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) });
    const d = await r.json();
    if (!d.ok) return null;
    const acc = { id: d.accountId, secret: d.secret, name: d.name || name };
    setAccount(acc);
    return acc;
  } catch {
    return null;
  }
}
async function usernameAvailable(u) {
  try {
    const r = await fetch("/api/account/username-available?u=" + encodeURIComponent(u));
    return await r.json();
  } catch {
    return { valid: false, available: false };
  }
}
async function signup(username, password, name) {
  try {
    const r = await fetch("/api/account/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username, password, name }) });
    const d = await r.json();
    if (!d.ok) return { ok: false, error: d.error || "Couldn't create that account." };
    setAccount({ id: d.accountId, secret: d.secret, name: d.name || name || "", username: d.username });
    return { ok: true };
  } catch {
    return { ok: false, error: "Couldn't reach the server." };
  }
}
async function login(username, password) {
  try {
    const r = await fetch("/api/account/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username, password }) });
    const d = await r.json();
    if (!d.ok) return { ok: false, error: d.error || "Wrong username or password." };
    setAccount({ id: d.accountId, secret: d.secret, name: "", username: d.username });
    await syncDown();
    return { ok: true };
  } catch {
    return { ok: false, error: "Couldn't reach the server." };
  }
}
async function setCredentials(username, password) {
  const a = getAccount();
  if (!a) return { ok: false, error: "Not signed in." };
  try {
    const r = await fetch("/api/account/set-credentials", { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify({ username, password }) });
    const d = await r.json();
    if (!d.ok) return { ok: false, error: d.error || "Couldn't set that username." };
    setAccount({ ...a, username: d.username });
    return { ok: true };
  } catch {
    return { ok: false, error: "Couldn't reach the server." };
  }
}
async function claimAccount(code) {
  try {
    const r = await fetch("/api/account/claim", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) });
    const d = await r.json();
    if (!d.ok || !d.accountId) return false;
    setAccount({ id: d.accountId, secret: d.secret, name: "" });
    await syncDown();
    return true;
  } catch {
    return false;
  }
}
async function mintLinkCode() {
  try {
    const r = await fetch("/api/account/link", { method: "POST", headers: authHeaders() });
    const d = await r.json();
    return d.ok ? d.code : null;
  } catch {
    return null;
  }
}
async function generateRecoveryCodes() {
  try {
    const r = await fetch("/api/account/recovery/generate", { method: "POST", headers: authHeaders() });
    return await r.json();
  } catch {
    return { ok: false, error: "Couldn't reach the server." };
  }
}
async function rotateSecret() {
  const a = getAccount();
  if (!a) return { ok: false, error: "Not signed in." };
  try {
    const r = await fetch("/api/account/rotate-secret", { method: "POST", headers: authHeaders() });
    const d = await r.json();
    if (!d.ok || !d.secret) return { ok: false, error: d.error || "Couldn't sign out other devices." };
    setAccount({ ...a, secret: d.secret });
    return { ok: true };
  } catch {
    return { ok: false, error: "Couldn't reach the server." };
  }
}
async function setAccountName(name) {
  const ctx = opCtx();
  if (!ctx) return;
  const cur = getAccount();
  if (cur) writeAccount({ ...cur, name });
  try {
    await fetch("/api/account/name", { method: "POST", headers: { ...headersFor(ctx), "content-type": "application/json" }, body: JSON.stringify({ name }) });
  } catch {
  }
}
async function addFriend(id, name) {
  try {
    const r = await fetch("/api/account/friends", { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify({ add: { id, name } }) });
    const d = await r.json();
    return d.friends || [];
  } catch {
    return [];
  }
}
async function removeFriend(id) {
  try {
    const r = await fetch("/api/account/friends", { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify({ removeId: id }) });
    const d = await r.json();
    return d.friends || [];
  } catch {
    return [];
  }
}
async function friendCard(id) {
  try {
    const r = await fetch(`/api/account/card/${encodeURIComponent(id)}`, { headers: authHeaders() });
    if (!r.ok) return null;
    const d = await r.json();
    return d.ok ? { name: d.name, rounds: d.rounds || [] } : null;
  } catch {
    return null;
  }
}
export {
  addAccountCup,
  addFriend,
  associateGuestRounds,
  authHeaders,
  claimAccount,
  clearAccount,
  createAccount,
  deleteRound,
  friendCard,
  generateRecoveryCodes,
  getAccount,
  getHcpSeed,
  login,
  mergeRounds,
  mergeRoundsByCode,
  migrationCandidates,
  mintLinkCode,
  pendingMigrationCount,
  pushPrefs,
  pushRound,
  pushRoundConfirmed,
  removeAccountCup,
  removeFriend,
  rotateSecret,
  setAccount,
  setAccountName,
  setCredentials,
  setHcpSeed,
  signup,
  syncDown,
  unassociatedGuestCount,
  usernameAvailable
};
