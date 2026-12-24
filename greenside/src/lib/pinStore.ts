// P12R3 — a golfer's own tee / green pins are kept on the device PER IDENTITY: one namespace per account id, and a
// separate one for signed-out (guest) use. Two accounts sharing a device never see each other's pins, and a guest
// never sees an account's.
//   gs:mypins:a:<accountId>:<course key>     gs:mypins:guest:<course key>
// Earlier builds wrote gs:mypins:<course key> with no owner. Such a record is adopted by the guest namespace ONLY when
// this device has never had a sign-in or sign-out (so nobody but the guest can have written it). On any device where
// an identity has ever changed the author is unknowable, so the record is left where it is and read by nobody: it is
// never handed to whichever account happens to be signed in. (The pin was also filed with the course's administrators
// when it was made, so nothing is lost on the server.)
import { getAccount } from "./account";

const PRE = "gs:mypins:";
export function pinOwner(): string { const a = getAccount(); return a ? `a:${a.id}` : "guest"; }
export function pinStoreKey(base: string): string { return `${PRE}${pinOwner()}:${base}`; }
const everHadIdentityChange = (): boolean => { try { return (parseInt(localStorage.getItem("gs:sessionGen") || "0", 10) || 0) > 0 || !!localStorage.getItem("gs:account"); } catch { return true; } };

export function readPins(base: string): Record<string, any> {
  try {
    const key = pinStoreKey(base);
    let raw = localStorage.getItem(key);
    if (raw == null && pinOwner() === "guest" && !everHadIdentityChange()) {
      const legacy = localStorage.getItem(PRE + base);
      if (legacy != null) { localStorage.setItem(key, legacy); localStorage.removeItem(PRE + base); raw = legacy; }
    }
    const v = JSON.parse(raw || "{}"); return v && typeof v === "object" ? v : {};
  } catch { return {}; }
}
export function writePins(base: string, owner: string, pins: Record<string, any>) {
  // `owner` is the identity that was signed in when the pin was MADE; a switch in between must not move it.
  try { localStorage.setItem(`${PRE}${owner}:${base}`, JSON.stringify(pins)); } catch { /* */ }
}
