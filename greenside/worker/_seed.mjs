// A course that a golfer's round or photo put on record before course authority (such records exist, and stay unverified until a person checks them).
// Golfers can no longer make one through the app, so a test that needs one writes it straight to the catalog.
export async function seedCourse(mf, c) {
  const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG");
  const r = await (await ns.get(ns.idFromName("global")).fetch("https://do/upsert", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ source: "scan-user", ...c }) })).json();
  if (!r.id) throw new Error("the course was not put on record: " + JSON.stringify(r));
  return r;
}
