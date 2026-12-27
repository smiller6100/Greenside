// A simulator round in progress exactly as the Package 14 app stored it the moment it was started from Home (Package 15
// removed that way in; the rounds stay). Built by the live release's own recordFromDraft and frozen here by hand.
export const openSimP14 = ({ code, name = "", player = "Me", at, acct, holes = [], courseId, layout, tee, scores = {} }) => ({
  code, savedAt: at, playedAt: at, endedAt: at, me: "ip1", name: name || "Simulator round", courseName: name, players: [{ id: "ip1", name: player }],
  course: [], scores: {}, stats: {}, formats: { gross: true }, handicapMode: "gross", teamMode: "individual", outing: false, eventId: "-", env: "prod", source: "import", imported: true, handicapExcluded: true,
  sim: { v: 1, holes: holes.length === 9 ? 9 : 18, course: (holes.length ? holes : Array.from({ length: 18 }, (_, i) => ({ num: i + 1 }))).map((h) => ({ num: h.num, par: h.par ?? null, si: h.si ?? null, yards: h.yards ?? null })), scores, stats: {}, ...(Object.keys(scores).length ? { at: Object.fromEntries(Object.keys(scores).map((n) => [n, at])) } : {}), open: true },
  ...(courseId ? { courseId } : {}), ...(layout ? { courseLayout: layout } : {}), ...(tee ? { teeName: tee } : {}), ...(acct ? { acct } : {}),
});
