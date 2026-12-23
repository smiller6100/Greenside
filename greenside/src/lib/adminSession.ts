// P12 §3 — the platform admin key for the Course Data Admin workspace. Held in memory only for the life of the tab:
// never written to localStorage / sessionStorage, never put in a URL, cleared on Exit. The server checks it on every
// /api/admin/* request; this module only carries it between the workspace's screens.
let KEY = "";
export const adminKeyGet = () => KEY;
export const adminKeySet = (k: string) => { KEY = k; };
export const adminKeyClear = () => { KEY = ""; };
