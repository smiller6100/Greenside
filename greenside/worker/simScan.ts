// Simulator golf — reading a photo or screenshot of a simulator's scorecard.
// Same vision models, limits and size cap as the finished-card scan (POST /api/scorecard/scan, `kind=sim`): no new service.
// The model only copies the table; src/lib/simCard.ts works out what the cells mean. The picture is held in memory for
// this request and nothing of it (or of the text read from it) is stored, logged or offered to the course catalog.
import { parseSimCard, simScanScore, type SimScan } from "../src/lib/simCard.ts";

export const SIM_PROMPT =
  `You copy scorecards from golf simulators: a photo of a screen or printout, or a screenshot. Return STRICT JSON only, no prose, no code fences, in exactly this shape: ` +
  `{"course":"<course name shown, or empty>","system":"<simulator product name if it is written on the picture, or empty>","date":"<date shown, or empty>",` +
  `"tables":[{"title":"<heading or golfer name above the table, or empty>","header":["Hole","1","2"],"rows":[["Par","4","3"],["<golfer>","5","4"]]}],"lines":["<any other line that shows a score, a par or a number of holes>"]}. ` +
  `Copy every table cell by cell, left to right, keeping the first (label) cell and every OUT, IN and TOTAL column. Every row must have as many cells as its header. ` +
  `Use "" for an empty cell and "?" for a cell you cannot read. Never calculate, correct or fill in a number. If there is no table of holes, return "tables":[] and copy the result lines into "lines".`;
const SCHEMA = { type: "object", properties: {
  course: { type: "string" }, system: { type: "string" }, date: { type: "string" },
  tables: { type: "array", items: { type: "object", properties: { title: { type: "string" }, header: { type: "array", items: { type: "string" } }, rows: { type: "array", items: { type: "array", items: { type: "string" } } } }, required: ["header", "rows"] } },
  lines: { type: "array", items: { type: "string" } },
}, required: ["tables"] };

/** A model's reply (JSON in any wrapping, or plain text) as a read card. */
export function readSimReply(reply: unknown): SimScan | null {
  if (!reply) return null;
  let obj: any = reply;
  if (typeof reply === "string") {
    const fenced = reply.match(/```(?:json)?\s*([\s\S]*?)```/); const body = fenced ? fenced[1] : reply; const a = body.indexOf("{"), b = body.lastIndexOf("}");
    obj = null; if (a >= 0 && b > a) { try { obj = JSON.parse(body.slice(a, b + 1)); } catch { /* not JSON: read it as text */ } }
    if (!obj || typeof obj !== "object") obj = body;
  }
  try { return parseSimCard(obj); } catch { return null; }
}
const mimeOf = (b: Uint8Array) => (b[0] === 0x89 && b[1] === 0x50 ? "image/png" : b[0] === 0x52 && b[8] === 0x57 ? "image/webp" : "image/jpeg");

export async function scanSimCard(ai: any, bytes: Uint8Array): Promise<Response> {
  let bin = ""; for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const dataUrl = `data:${mimeOf(bytes)};base64,${btoa(bin)}`;
  const runs: (() => Promise<unknown>)[] = [
    async () => (await ai.run("@cf/meta/llama-4-scout-17b-16e-instruct", { messages: [{ role: "user", content: [{ type: "text", text: SIM_PROMPT }, { type: "image_url", image_url: { url: dataUrl } }] }], max_tokens: 2400, temperature: 0.1, guided_json: SCHEMA }))?.response,
    async () => (await ai.run("@cf/moondream/moondream3.1-9B-A2B", { task: "query", image: dataUrl, question: SIM_PROMPT, max_tokens: 2400, temperature: 0.1 }))?.answer,
    async () => (await ai.run("@cf/meta/llama-3.2-11b-vision-instruct", { image: [...bytes], prompt: SIM_PROMPT }))?.response,
  ];
  let best: SimScan | null = null;
  for (const run of runs) {
    let r: SimScan | null = null; try { r = readSimReply(await run()); } catch { continue; }
    if (simScanScore(r) > simScanScore(best)) best = r;
    // Good enough to show for review: most of a nine read with certainty, or a results screen that only has totals.
    if (best && (simScanScore(best) >= 15 || (!best.holeNums.length && best.players.some((p) => p.total != null)))) break;
  }
  if (!best) return Response.json({ error: "unreadable" }, { status: 422, headers: { "cache-control": "no-store" } });
  return Response.json(best, { headers: { "cache-control": "no-store" } });
}
