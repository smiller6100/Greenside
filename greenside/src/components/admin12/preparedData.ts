// Unpublished course data: asked of the server with the administrator's sign-in, never a file of the app (worker/preparedData.ts).
export type Kind = "cards" | "auto" | "ground" | "list";
/** null = there is none for that state. A refusal or a lost connection throws: it is not "none". */
export async function preparedData<T>(adminKey: string, kind: Kind, state: string): Promise<T | null> {
  const r = await fetch(`/api/admin/courses/prepared?kind=${kind}&state=${encodeURIComponent(state)}`, { headers: { "x-admin-key": adminKey } }), j: any = r.ok ? await r.json() : null;
  if (!j?.ok) throw new Error("prepared"); return j.data ?? null;
}
