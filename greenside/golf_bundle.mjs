// src/lib/golf.ts
var DEFAULT_COURSE = [
  { num: 1, par: 4, yards: 380, si: 5 },
  { num: 2, par: 5, yards: 540, si: 1 },
  { num: 3, par: 4, yards: 415, si: 11 },
  { num: 4, par: 3, yards: 175, si: 17 },
  { num: 5, par: 4, yards: 405, si: 7 },
  { num: 6, par: 4, yards: 360, si: 13 },
  { num: 7, par: 5, yards: 525, si: 3 },
  { num: 8, par: 3, yards: 195, si: 15 },
  { num: 9, par: 4, yards: 430, si: 9 },
  { num: 10, par: 4, yards: 400, si: 6 },
  { num: 11, par: 4, yards: 350, si: 12 },
  { num: 12, par: 3, yards: 165, si: 18 },
  { num: 13, par: 5, yards: 555, si: 2 },
  { num: 14, par: 4, yards: 420, si: 8 },
  { num: 15, par: 4, yards: 390, si: 14 },
  { num: 16, par: 4, yards: 370, si: 10 },
  { num: 17, par: 3, yards: 185, si: 16 },
  { num: 18, par: 5, yards: 535, si: 4 }
];
var strokesOn = (hcp, si) => Math.floor(hcp / 18) + (si <= hcp % 18 ? 1 : 0);
var fmtToPar = (n) => n === 0 ? "E" : n > 0 ? `+${n}` : `${n}`;
var toParClass = (n) => n < 0 ? "under" : n > 0 ? "over" : "even";
var scoreTone = (rel) => rel <= -2 ? "sc-eagle" : rel === -1 ? "sc-bird" : rel === 0 ? "sc-par" : rel === 1 ? "sc-bog" : "sc-dbl";
function chicagoPts(toPar) {
  if (toPar <= -2) return 8;
  if (toPar === -1) return 4;
  if (toPar === 0) return 2;
  if (toPar === 1) return 1;
  return 0;
}
function computeStandings(state, format) {
  const useHcp = state.handicapMode !== "gross";
  const course = state.course || [];
  const players = state.players || [];
  const scores = state.scores || {};
  const rows = players.map((p) => {
    const sc = scores[p.id] || {};
    const played = course.filter((h) => sc[h.num] != null);
    let gross = 0, net = 0, par = 0, points = 0, chi = 0;
    played.forEach((h) => {
      const g = sc[h.num];
      const rec = useHcp ? strokesOn(p.hcp, h.si) : 0;
      gross += g;
      par += h.par;
      net += g - rec;
      points += Math.max(0, 2 - (g - rec - h.par));
      chi += chicagoPts(g - h.par);
    });
    return {
      id: p.id,
      name: p.name,
      hcp: p.hcp,
      thru: played.length,
      gross,
      net,
      toParGross: gross - par,
      toParNet: net - par,
      points,
      chicago: p.hcp - 39 + chi,
      skins: 0,
      hcpSet: p.hcpSet !== false
      // undefined (legacy) counts as set; only an explicit false is provisional
    };
  });
  course.forEach((h) => {
    const entries = players.filter((p) => (scores[p.id] || {})[h.num] != null).map((p) => ({
      id: p.id,
      net: (scores[p.id] || {})[h.num] - (useHcp ? strokesOn(p.hcp, h.si) : 0)
    }));
    if (entries.length !== players.length || entries.length === 0) return;
    const min = Math.min(...entries.map((e) => e.net));
    const low = entries.filter((e) => e.net === min);
    if (low.length === 1) {
      const r = rows.find((x) => x.id === low[0].id);
      if (r) r.skins += 1;
    }
  });
  const key = { net: "toParNet", gross: "toParGross", stableford: "points", chicago: "chicago", skins: "skins" }[format] || "toParNet";
  const asc = format === "net" || format === "gross";
  return [...rows].sort((a, b) => asc ? a[key] - b[key] : b[key] - a[key]);
}
function rawNet(state, player, h) {
  const g = (state.scores[player.id] || {})[h.num];
  if (g == null) return null;
  const rec = state.handicapMode !== "gross" ? strokesOn(player.hcp, h.si) : 0;
  return g - rec;
}
function teamBest(state, team, h) {
  const vals = team.map((p) => rawNet(state, p, h)).filter((v) => v != null);
  return vals.length ? Math.min(...vals) : null;
}
function holesUp(state, a, b, lo, hi) {
  let up = 0;
  state.course.filter((h) => h.num >= lo && h.num <= hi).forEach((h) => {
    const ba = teamBest(state, a, h), bb = teamBest(state, b, h);
    if (ba == null || bb == null) return;
    if (ba < bb) up++;
    else if (bb < ba) up--;
  });
  return up;
}
function sixesSegs(P) {
  return [
    { lo: 1, hi: 6, a: [P[0], P[1]], b: [P[2], P[3]] },
    { lo: 7, hi: 12, a: [P[0], P[2]], b: [P[1], P[3]] },
    { lo: 13, hi: 18, a: [P[0], P[3]], b: [P[1], P[2]] }
  ];
}
function vegasNum(state, team, h) {
  const vals = team.map((p) => rawNet(state, p, h)).filter((v) => v != null).sort((x, y) => x - y);
  if (vals.length < 2) return null;
  return Number(`${vals[0]}${vals[1]}`);
}
function pairTeams(state) {
  const P = state.players;
  const t = state.teams;
  if (Array.isArray(t) && t.length === 2) {
    const a = P.filter((p) => t.includes(p.id));
    const b = P.filter((p) => !t.includes(p.id));
    if (a.length === 2 && b.length === 2) return [a, b];
  }
  return [[P[0], P[1]], [P[2], P[3]]];
}
function computeGames(state) {
  const P = state.players;
  const n = P.length;
  const g = state.games || {};
  const out = { n, anyOn: !!(g.sixes || g.wolf || g.vegas || g.nassau || g.nines || g.bbb || g.bestball) };
  const course = state.course;
  const [t1, t2] = pairTeams(state);
  const nm = (team) => team.map((p) => p.name).join("/");
  const matchStatus = (u, a, b) => u === 0 ? "All square" : u > 0 ? `${nm(a)} ${u} up` : `${nm(b)} ${-u} up`;
  if (g.sixes && n === 4) {
    const pts = {};
    P.forEach((p) => pts[p.id] = 0);
    const segs = sixesSegs(P);
    course.forEach((h) => {
      const seg = segs.find((s) => h.num >= s.lo && h.num <= s.hi);
      if (!seg) return;
      const ba = teamBest(state, seg.a, h), bb = teamBest(state, seg.b, h);
      if (ba == null || bb == null) return;
      if (ba < bb) seg.a.forEach((p) => pts[p.id]++);
      else if (bb < ba) seg.b.forEach((p) => pts[p.id]++);
    });
    const prs = state.presses?.sixes || [];
    out.sixes = { mode: state.sixesMode || "points", points: pts, segments: segs.map((s) => {
      const presses = prs.filter((h) => h >= s.lo && h <= s.hi).sort((x, y) => x - y).map((start) => ({ start, status: matchStatus(holesUp(state, s.a, s.b, start, s.hi), s.a, s.b) }));
      return { lo: s.lo, hi: s.hi, label: `Holes ${s.lo}\u2013${s.hi}`, a: s.a.map((p) => p.id), b: s.b.map((p) => p.id), status: matchStatus(holesUp(state, s.a, s.b, s.lo, s.hi), s.a, s.b), presses };
    }) };
  }
  if (g.wolf && (n === 3 || n === 4)) {
    const pts = {};
    P.forEach((p) => pts[p.id] = 0);
    const picks = state.wolf || {};
    course.forEach((h) => {
      const wolf = P[(h.num - 1) % n];
      const pick = picks[h.num];
      if (!pick) return;
      if (pick === "lone") {
        const wn = rawNet(state, wolf, h);
        const others = P.filter((p) => p.id !== wolf.id);
        const ob = teamBest(state, others, h);
        if (wn == null || ob == null) return;
        if (wn < ob) pts[wolf.id] += 3;
        else if (ob < wn) others.forEach((p) => pts[p.id]++);
      } else {
        const partner = P.find((p) => p.id === pick);
        if (!partner) return;
        const team = [wolf, partner], opp = P.filter((p) => p.id !== wolf.id && p.id !== partner.id);
        const tb = teamBest(state, team, h), ob = teamBest(state, opp, h);
        if (tb == null || ob == null) return;
        if (tb < ob) team.forEach((p) => pts[p.id]++);
        else if (ob < tb) opp.forEach((p) => pts[p.id]++);
      }
    });
    out.wolf = { points: pts, order: P.map((p) => p.id) };
  }
  if (g.nines && n === 3) {
    const pts = {};
    P.forEach((p) => pts[p.id] = 0);
    const award = [5, 3, 1];
    course.forEach((h) => {
      const arr = P.map((p) => ({ id: p.id, s: rawNet(state, p, h) })).filter((x) => x.s != null);
      if (arr.length < 3) return;
      arr.sort((a, b) => a.s - b.s);
      let i = 0;
      while (i < 3) {
        let j = i;
        while (j + 1 < 3 && arr[j + 1].s === arr[i].s) j++;
        const share = award.slice(i, j + 1).reduce((a, b) => a + b, 0) / (j - i + 1);
        for (let k = i; k <= j; k++) pts[arr[k].id] += share;
        i = j + 1;
      }
    });
    out.nines = { points: pts };
  }
  if (g.vegas && n === 4) {
    let a = 0, b = 0;
    course.forEach((h) => {
      const na = vegasNum(state, t1, h), nb = vegasNum(state, t2, h);
      if (na == null || nb == null) return;
      if (na < nb) a += nb - na;
      else if (nb < na) b += na - nb;
    });
    out.vegas = { teams: [t1.map((p) => p.id), t2.map((p) => p.id)], pts: [a, b] };
  }
  if (g.nassau && n === 4) {
    const prs = state.presses?.nassau || [];
    const frontP = prs.filter((h) => h <= 9).sort((x, y) => x - y).map((start) => ({ label: `Front press \xB7 from ${start}`, status: matchStatus(holesUp(state, t1, t2, start, 9), t1, t2) }));
    const backP = prs.filter((h) => h >= 10).sort((x, y) => x - y).map((start) => ({ label: `Back press \xB7 from ${start}`, status: matchStatus(holesUp(state, t1, t2, start, 18), t1, t2) }));
    out.nassau = { teams: [t1.map((p) => p.id), t2.map((p) => p.id)], lines: [
      { label: "Front 9", status: matchStatus(holesUp(state, t1, t2, 1, 9), t1, t2) },
      { label: "Back 9", status: matchStatus(holesUp(state, t1, t2, 10, 18), t1, t2) },
      { label: "Overall", status: matchStatus(holesUp(state, t1, t2, 1, 18), t1, t2) }
    ], presses: [...frontP, ...backP] };
  }
  if (g.bestball && n === 4) {
    const tally = (team) => {
      let toPar = 0, thru = 0;
      course.forEach((h) => {
        const b = teamBest(state, team, h);
        if (b == null) return;
        toPar += b - h.par;
        thru++;
      });
      return { toPar, thru };
    };
    out.bestball = { teams: [t1.map((p) => p.id), t2.map((p) => p.id)], a: tally(t1), b: tally(t2) };
  }
  if (g.bbb) {
    const pts = {};
    P.forEach((p) => pts[p.id] = 0);
    const picks = state.bbb || {};
    course.forEach((h) => {
      const hp = picks[h.num];
      if (!hp) return;
      ["bingo", "bango", "bongo"].forEach((w) => {
        const id = hp[w];
        if (id && pts[id] != null) pts[id]++;
      });
    });
    out.bbb = { points: pts };
  }
  return out;
}
function computeTeams(state) {
  const useHcp = state.handicapMode !== "gross";
  const mode = state.teamMode || "best2";
  const groups = {};
  state.players.forEach((p) => {
    const g = p.group || "1";
    (groups[g] = groups[g] || []).push(p);
  });
  const rows = Object.keys(groups).map((g) => {
    const members = groups[g];
    let toPar = 0, thru = 0;
    state.course.forEach((h) => {
      if (mode === "scramble") {
        const ts = (state.teamScores?.[g] || {})[h.num];
        if (ts == null) return;
        toPar += ts - h.par;
        thru++;
      } else {
        const nets = members.map((p) => {
          const v = (state.scores[p.id] || {})[h.num];
          return v == null ? null : v - (useHcp ? strokesOn(p.hcp, h.si) : 0);
        }).filter((v) => v != null).sort((a, b) => a - b);
        const need = mode === "bestball" ? 1 : 2;
        if (nets.length < need) return;
        toPar += nets.slice(0, need).reduce((a, b) => a + b, 0) - need * h.par;
        thru++;
      }
    });
    return { group: g, names: members.map((p) => p.name), toPar, thru, count: members.length };
  });
  rows.sort((a, b) => (a.thru === 0 ? 1 : 0) - (b.thru === 0 ? 1 : 0) || a.toPar - b.toPar);
  return rows;
}
var FORMAT_DEFS = [
  { id: "net", label: "Net" },
  { id: "gross", label: "Gross" },
  { id: "stableford", label: "Stableford" },
  { id: "chicago", label: "Chicago" },
  { id: "skins", label: "Skins" }
];
var HCP_DEFS = [
  { id: "perHole", label: "Per-hole" },
  { id: "course", label: "Course" },
  { id: "gross", label: "Off" }
];
var GAME_DEFS = [
  { id: "wolf", label: "Wolf" },
  { id: "nines", label: "Nines" },
  { id: "sixes", label: "Sixes" },
  { id: "vegas", label: "Vegas" },
  { id: "nassau", label: "Nassau" },
  { id: "bestball", label: "Best Ball" },
  { id: "bbb", label: "Bingo Bango Bongo" }
];
var GAME_HELP = {
  wolf: "3\u20134 players. A different \u201Cwolf\u201D each hole picks a partner after the tee shots, or goes solo for triple. Set the pick on the Scorecard tab.",
  nines: "3 players. Each hole splits 9 points: 5 to the low score, 3 to the middle, 1 to the high (ties split). Most points wins.",
  sixes: "4 players. Teams of two, partners rotate every 6 holes. Low team score wins the hole \u2014 1 point per win.",
  vegas: "4 players. Two fixed teams. Each hole your pair\u2019s two scores make a number (low one first); the lower number wins the difference.",
  nassau: "4 players. Two fixed teams, best-ball match play. Three bets in one: front 9, back 9, and the overall 18.",
  bestball: "4 players. Two fixed teams; each hole counts only the better score of the pair. Lowest team total over 18 wins.",
  bbb: "Any size. 3 points a hole \u2014 Bingo (first on the green), Bango (closest once everyone\u2019s on), Bongo (first in the hole). You award them on the Scorecard tab. Most points wins."
};
function ninesFromHoles(holes) {
  const map = /* @__PURE__ */ new Map();
  const order = [];
  holes.forEach((h) => {
    const k = h.nine || "";
    if (!map.has(k)) {
      map.set(k, []);
      order.push(k);
    }
    map.get(k).push(h);
  });
  return order.map((k) => ({ name: k, holes: map.get(k) }));
}
function hasMultipleNines(holes) {
  const labels = new Set(holes.map((h) => h.nine || ""));
  return labels.size >= 2 || holes.length > 18;
}
function composeNines(nines) {
  const k = nines.length;
  if (!k) return [];
  const rankMaps = nines.map((n) => {
    const idx = n.holes.map((h, i) => ({ h, i }));
    const haveSi = idx.some((x) => x.h.si > 0);
    const ordered = [...idx].sort((a, b) => (haveSi ? a.h.si - b.h.si : b.h.par - a.h.par) || a.i - b.i);
    const rank = /* @__PURE__ */ new Map();
    ordered.forEach((x, r) => rank.set(x.i, r + 1));
    return rank;
  });
  const out = [];
  let num = 0;
  nines.forEach((n, j) => {
    n.holes.forEach((h, i) => {
      num += 1;
      const r = rankMaps[j].get(i) || i + 1;
      out.push({ ...h, num, si: (r - 1) * k + j + 1, nine: n.name });
    });
  });
  return out;
}
function ninePresets(nines) {
  if (nines.length < 2) return [];
  const combos = [];
  for (let a = 0; a < nines.length; a++) for (let b = a + 1; b < nines.length; b++) {
    combos.push({ label: `${nines[a].name} + ${nines[b].name}`, pick: [a, b] });
  }
  if (nines.length >= 3) combos.push({ label: "All " + nines.length * 9 + " holes", pick: nines.map((_, i) => i) });
  return combos;
}
function netFromGames(games) {
  const net = {};
  for (const g of Object.values(games)) for (const [pid, amt] of Object.entries(g)) net[pid] = (net[pid] || 0) + amt;
  return net;
}
function settleUp(net) {
  const bal = Object.entries(net).map(([id, v]) => ({ id, c: Math.round(v * 100) })).filter((x) => x.c !== 0);
  const debt = bal.filter((x) => x.c < 0).map((x) => ({ id: x.id, c: -x.c })).sort((a, b) => b.c - a.c);
  const cred = bal.filter((x) => x.c > 0).map((x) => ({ ...x })).sort((a, b) => b.c - a.c);
  const tx = [];
  let i = 0, j = 0;
  while (i < debt.length && j < cred.length) {
    const m = Math.min(debt[i].c, cred[j].c);
    if (m > 0) tx.push({ from: debt[i].id, to: cred[j].id, amount: m / 100 });
    debt[i].c -= m;
    cred[j].c -= m;
    if (debt[i].c === 0) i++;
    if (cred[j].c === 0) j++;
  }
  return tx;
}
function computeMoney(state, stakes) {
  const P = state.players, n = P.length;
  const g = state.games || {};
  const f = state.formats || {};
  const course = state.course;
  const [t1, t2] = pairTeams(state);
  const zero = () => Object.fromEntries(P.map((p) => [p.id, 0]));
  const games = {};
  const add = (label, m) => {
    if (Object.values(m).some((v) => Math.abs(v) > 1e-9)) games[label] = m;
  };
  const gm = computeGames(state);
  const ptsMoney = (pts, stake) => {
    const ids = P.map((p) => p.id);
    const mean = ids.reduce((a, id) => a + (pts[id] || 0), 0) / (ids.length || 1);
    const m = zero();
    ids.forEach((id) => {
      m[id] = ((pts[id] || 0) - mean) * stake;
    });
    return m;
  };
  if (f.skins && stakes.skins) {
    const m = zero();
    let carry = 0;
    course.forEach((h) => {
      const e = P.map((p) => ({ id: p.id, net: rawNet(state, p, h) })).filter((x) => x.net != null);
      if (e.length !== n || n < 2) return;
      const min = Math.min(...e.map((x) => x.net));
      const low = e.filter((x) => x.net === min);
      if (low.length === 1) {
        const sk = carry + 1, w = low[0].id;
        P.forEach((p) => {
          if (p.id === w) m[p.id] += sk * stakes.skins * (n - 1);
          else m[p.id] -= sk * stakes.skins;
        });
        carry = 0;
      } else carry++;
    });
    add("Skins", m);
  }
  if (g.wolf && (n === 3 || n === 4) && stakes.wolf && gm.wolf) add("Wolf", ptsMoney(gm.wolf.points, stakes.wolf));
  if (g.nines && n === 3 && stakes.nines && gm.nines) add("Nines", ptsMoney(gm.nines.points, stakes.nines));
  if (g.sixes && n === 4 && stakes.sixes && gm.sixes) add("Sixes", ptsMoney(gm.sixes.points, stakes.sixes));
  if (g.vegas && n === 4 && stakes.vegas && gm.vegas) {
    const diff = ((gm.vegas.pts[0] || 0) - (gm.vegas.pts[1] || 0)) * stakes.vegas;
    const m = zero();
    t1.forEach((p) => m[p.id] = diff / 2);
    t2.forEach((p) => m[p.id] = -diff / 2);
    add("Vegas", m);
  }
  if (g.nassau && n === 4 && stakes.nassau) {
    const m = zero();
    const S = stakes.nassau;
    const seg = (lo, hi) => {
      const u = holesUp(state, t1, t2, lo, hi);
      if (u > 0) {
        t1.forEach((p) => m[p.id] += S);
        t2.forEach((p) => m[p.id] -= S);
      } else if (u < 0) {
        t1.forEach((p) => m[p.id] -= S);
        t2.forEach((p) => m[p.id] += S);
      }
    };
    seg(1, 9);
    seg(10, 18);
    seg(1, 18);
    (state.presses?.nassau || []).forEach((start) => {
      if (start <= 9) seg(start, 9);
      else seg(start, 18);
    });
    add("Nassau", m);
  }
  if (g.bestball && n === 4 && stakes.bestball && gm.bestball) {
    const m = zero();
    const S = stakes.bestball, at = gm.bestball.a.toPar, bt = gm.bestball.b.toPar;
    if (at < bt) {
      t1.forEach((p) => m[p.id] += S);
      t2.forEach((p) => m[p.id] -= S);
    } else if (bt < at) {
      t1.forEach((p) => m[p.id] -= S);
      t2.forEach((p) => m[p.id] += S);
    }
    add("Best Ball", m);
  }
  return games;
}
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
var fmtIndex = (i) => i < 0 ? `+${Math.abs(i).toFixed(1)}` : i.toFixed(1);
function courseIntegrityReport(course) {
  const issues = [];
  for (const h of course || []) {
    const par = Number(h.par) || 0;
    const yds = Number(h.yards) || 0;
    const num = h.num;
    if (par < 3 || par > 6) {
      issues.push({ num, reason: `par ${par || "\u2014"} is out of range (3\u20136)` });
      continue;
    }
    if (yds > 0) {
      if (par === 5 && yds < 350) issues.push({ num, reason: `par 5 but only ${yds} yds \u2014 looks like a par 3/4` });
      else if (par === 4 && yds < 200) issues.push({ num, reason: `par 4 but only ${yds} yds \u2014 check the par` });
      else if (par === 3 && yds > 300) issues.push({ num, reason: `par 3 but ${yds} yds \u2014 looks like a par 4/5` });
      else if (par === 6 && yds < 550) issues.push({ num, reason: `par 6 but only ${yds} yds \u2014 check the par` });
    }
  }
  const n = (course || []).length;
  const total = (course || []).reduce((s, h) => s + (Number(h.par) || 0), 0);
  let totalNote = "";
  if (n === 18 && (total < 66 || total > 76)) totalNote = `Total par ${total} is unusual for 18 holes (typically 68\u201373) \u2014 double-check the pars.`;
  else if (n === 9 && (total < 32 || total > 38)) totalNote = `Total par ${total} is unusual for 9 holes (typically 34\u201337) \u2014 double-check the pars.`;
  return { issues, totalNote };
}
function computeFieldSkins(state, useNet) {
  const players = state.players || [];
  const scores = state.scores || {};
  const course = state.course || [];
  const skins = {};
  players.forEach((p) => skins[p.id] = 0);
  let carry = 0, settled = 0;
  const log = [];
  for (const h of course) {
    const entries = players.map((p) => {
      const s = (scores[p.id] || {})[h.num];
      if (s == null) return null;
      const val = useNet ? s - strokesOn(p.hcp, h.si) : s;
      return { id: p.id, val };
    }).filter(Boolean);
    if (entries.length < players.length || players.length < 2) break;
    settled++;
    const lo = Math.min(...entries.map((e) => e.val));
    const winners = entries.filter((e) => e.val === lo);
    if (winners.length === 1) {
      const won = carry + 1;
      skins[winners[0].id] += won;
      log.push({ hole: h.num, winner: winners[0].id, skins: won });
      carry = 0;
    } else {
      carry += 1;
      log.push({ hole: h.num, winner: null, skins: 0, carried: carry });
    }
  }
  return { skins, carry, settled, log };
}
export {
  DEFAULT_COURSE,
  FORMAT_DEFS,
  GAME_DEFS,
  GAME_HELP,
  HCP_DEFS,
  composeNines,
  computeFieldSkins,
  computeGames,
  computeMoney,
  computeStandings,
  computeTeams,
  courseIntegrityReport,
  estimateHandicap,
  fmtIndex,
  fmtToPar,
  hasMultipleNines,
  holesUp,
  netFromGames,
  ninePresets,
  ninesFromHoles,
  pairTeams,
  roundDiffs,
  scoreTone,
  settleUp,
  sixesSegs,
  strokesOn,
  toParClass
};
