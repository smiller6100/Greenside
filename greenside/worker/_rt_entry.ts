// Minimal entry worker for runtime tests: routes every request to the GolfRound DO keyed by the
// first path segment, so a real workerd instance (via miniflare) runs the actual DO code.
export { GolfRound } from "./GolfRound";
export default {
  async fetch(req: Request, env: any): Promise<Response> {
    const url = new URL(req.url);
    const code = url.pathname.split("/").filter(Boolean)[0] || "R";
    const stub = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(code));
    return stub.fetch(req);
  },
};
