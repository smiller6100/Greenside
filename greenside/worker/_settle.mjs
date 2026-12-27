// Shared by the older live-round suites, which used to guess with waits of 15 to 90 ms: a busy machine answers later.
// settle: time for a message that must be REFUSED or merely applied to show its effect. At least 250 ms, and again if this
//         process itself was starved meanwhile, so a stalled machine never counts as "nothing happened".
// soon:   the truth of something that must HAPPEN: asked again for up to 5 s, and false only if it never came true.
const raw = (ms) => new Promise((r) => setTimeout(r, ms));
export const settle = async (ms) => { const want = Math.max(ms, 250); for (let i = 0; i < 10; i++) { const t = Date.now(); await raw(want); if (Date.now() - t < want + 60) return; } };
export const soon = async (f, ms = 5000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await raw(20); } };
