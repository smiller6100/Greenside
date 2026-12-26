// A stand-in for the vision model binding (env.AI), which cannot run on this machine. The test decides what the model
// "read": answer({ model, imageBytes, prompt }) returns the reply text, null for an empty reply, or throws.
// Everything around it (route, limits, size cap, the reader, storage) is the real worker.
export function withAi(main, answer) {
  const { durableObjectsPersist, ...worker } = main;
  const seen = [];
  const stub = async (request) => {
    const { model, body } = await request.json(); const url = body.image && typeof body.image === "string" ? body.image : body.messages?.[0]?.content?.find((c) => c.type === "image_url")?.image_url?.url || "";
    const bytes = Array.isArray(body.image) ? Buffer.from(body.image) : Buffer.from(url.split(",")[1] || "", "base64");
    const prompt = body.prompt || body.question || body.messages?.[0]?.content?.find((c) => c.type === "text")?.text || ""; seen.push({ model, prompt, size: bytes.length, mime: url.slice(5, url.indexOf(";")) });
    try { return Response.json({ reply: await answer({ model, imageBytes: bytes, prompt }) }); } catch (e) { return new Response(String(e), { status: 500 }); }
  };
  const script = `export default function (env) { return { run: async (model, body) => { const r = await env.TEST.fetch("http://ai/", { method: "POST", body: JSON.stringify({ model, body }) }); if (!r.ok) throw new Error("model failed"); const { reply } = await r.json(); return { response: reply, answer: reply }; } }; }`;
  return { seen, options: { ...(durableObjectsPersist ? { durableObjectsPersist } : {}), workers: [{ name: "gs2", ...worker, wrappedBindings: { AI: { scriptName: "ai-stub" } } }, { name: "ai-stub", modules: [{ type: "ESModule", path: "ai-stub.mjs", contents: script }], serviceBindings: { TEST: stub } }] } };
}
