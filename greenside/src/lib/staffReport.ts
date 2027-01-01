// Package 16 (review) — one way to read a club report on a staff screen. The figures on screen belong to one signed-in
// person, one club and one question; they never outlive any of the three.
//   Refused (signed out, role removed, no such club)      cleared at once: nothing read before stays.
//   Another account or another club                       cleared at once, before the new answer arrives.
//   No connection, or the server had a fault              the last answer to the SAME question stays, marked as not updated.
//   Other filters                                         the last answer stays only while the new one is being read.
import { useEffect, useRef, useState } from "react";
import { getAccount } from "./account";
import { useRefresh } from "./refresh";

type Answer = { ok: boolean; status?: number; error?: string };
type Held<R> = { who: string; ask: string; r: R; stale: boolean };
const whoNow = (orgId: string) => `${getAccount()?.id || ""}|${orgId}`;
/** A fault that says nothing about whether the person may still read the report. */
const passing = (r: Answer) => !r.ok && (!r.status || r.status >= 500);

export function nextHeld<R extends Answer>(cur: Held<R> | null, who: string, ask: string, r: R): Held<R> {
  return passing(r) && cur && cur.r.ok && cur.who === who && cur.ask === ask ? { ...cur, stale: true } : { who, ask, r, stale: false };
}

export function useStaffReport<R extends Answer>(orgId: string, ask: string, read: () => Promise<R>): { res: R | null; stale: boolean; busy: boolean; again: () => void } {
  const [who, setWho] = useState(() => whoNow(orgId)), [held, setHeld] = useState<Held<R> | null>(null), [busy, setBusy] = useState(true), [n, setN] = useState(0);
  const now = whoNow(orgId), want = useRef(""); want.current = `${now}|${ask}`;
  useEffect(() => { const f = () => setWho(whoNow(orgId)); f(); window.addEventListener("gs-account", f); window.addEventListener("storage", f); return () => { window.removeEventListener("gs-account", f); window.removeEventListener("storage", f); }; }, [orgId]);
  const run = async (): Promise<boolean> => { const at = whoNow(orgId), key = `${at}|${ask}`, r = await read(); if (want.current !== key || whoNow(orgId) !== at) return true; setHeld((cur) => nextHeld(cur, at, ask, r)); return r.ok; };
  useEffect(() => { let live = true; setBusy(true); void run().finally(() => { if (live) setBusy(false); }); return () => { live = false; }; }, [now, who, ask, n]); // eslint-disable-line react-hooks/exhaustive-deps
  useRefresh(run);
  const mine = held && held.who === now ? held : null;
  return { res: mine?.r || null, stale: !!mine?.stale, busy, again: () => { setHeld(null); setN((x) => x + 1); } };
}
