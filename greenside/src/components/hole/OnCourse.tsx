// Package 16 B-2: the frame of every on-course screen, the same for everyday golf, leagues, tournaments, outings and the
// Ryder Cup. The course fills the screen; what the golfer needs floats over it:
//   OnCourseHead   the GS2 mark, Share, Chat and Settings, a status only when something needs the golfer, and any notice
//   OnCourseNav    Leave, Scorecard, Hole
//   SectionBar     Scorecard, Net, Gross, Games: only the ones that mean something in this format
//   WolfTray, BbbTray  what a game asks on this hole, one or two lines above the score bar
// On the hole the page's own header and navigation take no room from the map: their measured sizes are handed to the map
// (--oc-top, --oc-nav-h, --oc-nav-r on the frame), which places its panels and frames the hole between them.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { ClipboardList, Flag, LogOut, MessageCircle, Settings, Share2 } from "lucide-react";
import { LogoMark } from "../Logo";

/** Keep a size of `ref` on the frame it stands in, as CSS lengths. */
function useFrameVars(ref: RefObject<HTMLElement>, read: (el: HTMLElement, frame: HTMLElement) => Record<string, number>) {
  useLayoutEffect(() => {
    const el = ref.current, frame = el?.closest(".frame") as HTMLElement | null; if (!el || !frame) return;
    const set = () => { for (const [k, v] of Object.entries(read(el, frame))) frame.style.setProperty(k, `${Math.round(v)}px`); };
    set(); if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(set); ro.observe(el); ro.observe(frame); return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

export type HeadStatus = { tone: "wait" | "dev" | "warn" | "err"; text: string; title?: string } | null;
export function OnCourseHead({ onShare, chat, onSettings, settingsLabel = "Settings", shareLabel = "Share", status, sync = "live", children }: {
  onShare: () => void; chat: { open: () => void; unread: number } | null; onSettings: (() => void) | null; settingsLabel?: string; shareLabel?: string;
  status: HeadStatus; /** what the round's connection is doing, for tests and support: never drawn */ sync?: string; children?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useFrameVars(ref, (el) => ({ "--oc-top": el.offsetTop + el.offsetHeight }));
  return (
    <div className="oc-head" ref={ref}>
      <div className="topbar" data-sync={sync}>
        <div className="mark"><LogoMark size={22} /><span>GS2</span></div>
        {status && <div className={`live sync ${status.tone}`} role="status" title={status.title}><span className="dot" />{status.text}</div>}
        <div className="topbar-right">
          <button className="gearbtn" onClick={onShare} aria-label={shareLabel}><Share2 size={18} /></button>
          {chat && <button className="gearbtn chatbtn" onClick={chat.open} aria-label={chat.unread > 0 ? `Group chat, ${chat.unread} new` : "Group chat"}><MessageCircle size={18} />{chat.unread > 0 && <span className="chatbadge">{chat.unread > 9 ? "9+" : chat.unread}</span>}</button>}
          {/* over the map this place belongs to the map's own Settings button, which holds these settings too: one gear */}
          {onSettings && <button className="gearbtn oc-set" onClick={onSettings} aria-label={settingsLabel}><Settings size={18} /></button>}
        </div>
      </div>
      {children && <div className="oc-notices">{children}</div>}
    </div>
  );
}

/** Nothing for a connection that is there, or only just gone; "Offline" once it has been away long enough to matter. */
export function useAway(connected: boolean, ms = 2500): boolean {
  const [away, setAway] = useState(false);
  useEffect(() => { if (connected) { setAway(false); return; } const t = setTimeout(() => setAway(true), ms); return () => clearTimeout(t); }, [connected, ms]);
  return away && !connected;
}

export type Dest = "hole" | "card";
export function OnCourseNav({ at, onLeave, leaveLabel = "Leave round", onCard, onHole }: { at: Dest; onLeave: () => void; leaveLabel?: string; onCard: () => void; onHole: () => void }) {
  const ref = useRef<HTMLElement>(null);
  useFrameVars(ref, (el) => ({ "--oc-nav-h": el.offsetHeight, "--oc-nav-w": el.offsetWidth }));
  return (
    <nav className="tabs oc-nav" aria-label="Round" ref={ref}>
      <button onClick={onLeave} aria-label={leaveLabel}><LogOut size={17} aria-hidden /><span>Leave</span></button>
      <button className={at === "card" ? "on" : ""} aria-current={at === "card" ? "page" : undefined} onClick={onCard}><ClipboardList size={17} aria-hidden /><span>Scorecard</span></button>
      <button className={at === "hole" ? "on" : ""} aria-current={at === "hole" ? "page" : undefined} onClick={onHole}><Flag size={17} aria-hidden /><span>Hole</span></button>
    </nav>
  );
}

export type Section = "card" | "net" | "gross" | "games";
const SECTION: Record<Section, string> = { card: "Scorecard", net: "Net", gross: "Gross", games: "Games" };
/** `has`: the sections that mean something in this round. A format without net or gross standings does not offer them. */
export function SectionBar({ has, at, onPick }: { has: Section[]; at: Section; onPick: (s: Section) => void }) {
  if (has.length < 2) return null;
  return <div className="seg wrap oc-seg" role="group" aria-label="Scorecard sections">{has.map((s) => <button key={s} className={`seg-btn ${at === s ? "on" : ""}`} aria-pressed={at === s} data-sec={s} onClick={() => onPick(s)}>{SECTION[s]}</button>)}</div>;
}

type Who = { id: string; name: string };
/** The wolf's choice on this hole: one row, one tap. */
export function WolfTray({ wolf, others, pick, onPick, short }: { wolf: Who; others: Who[]; pick: string | null | undefined; onPick: (id: string | null) => void; short: (id: string) => string }) {
  return (
    <div className="wolfbar oc-tray" role="group" aria-label={`Wolf this hole: ${wolf.name}. Pick a partner or go lone`}>
      <div className="oc-tray-l"><span>Wolf</span><b>{short(wolf.id)}</b></div>
      <div className="wolf-picks">
        {others.map((p) => <button key={p.id} className={pick === p.id ? "on" : ""} aria-pressed={pick === p.id} aria-label={p.name} onClick={() => onPick(pick === p.id ? null : p.id)}>{short(p.id)}</button>)}
        <button className={`lone ${pick === "lone" ? "on" : ""}`} aria-pressed={pick === "lone"} aria-label="Lone Wolf" onClick={() => onPick(pick === "lone" ? null : "lone")}>Lone</button>
      </div>
    </div>
  );
}
const BBB = [["bingo", "Bingo", "first on the green"], ["bango", "Bango", "closest once all are on"], ["bongo", "Bongo", "first in the hole"]] as const;
export type BbbKey = (typeof BBB)[number][0];
/** Bingo Bango Bongo on this hole. The first point nobody has yet is the one being asked, so three points are three taps. */
export function BbbTray({ hole, players, cur, onPick, short }: { hole: number; players: Who[]; cur: Partial<Record<BbbKey, string | null>>; onPick: (k: BbbKey, id: string | null) => void; short: (id: string) => string }) {
  const [asked, setAsked] = useState<BbbKey | null | undefined>(undefined); useEffect(() => setAsked(undefined), [hole]);
  const open = asked === undefined ? BBB.find(([k]) => !cur[k])?.[0] ?? null : asked, row = BBB.find(([k]) => k === open);
  return (
    <div className="bbbbar oc-tray" role="group" aria-label={`Bingo Bango Bongo, hole ${hole}`}>
      {row && <div className="bbbrow"><div className="wolf-picks" role="group" aria-label={`${row[1]}: ${row[2]}`}>
        {players.map((p) => <button key={p.id} className={cur[row[0]] === p.id ? "on" : ""} aria-pressed={cur[row[0]] === p.id} aria-label={p.name} onClick={() => { const off = cur[row[0]] === p.id; onPick(row[0], off ? null : p.id); setAsked(off ? row[0] : undefined); }}>{short(p.id)}</button>)}
      </div></div>}
      <div className="bbb-keys">{BBB.map(([k, l, note]) => <button key={k} data-bbb={k} className={open === k ? "on" : ""} aria-expanded={open === k} aria-label={`${l}, ${note}: ${cur[k] ? players.find((p) => p.id === cur[k])?.name || "set" : "nobody yet"}`} onClick={() => setAsked(open === k ? null : k)}><span>{l}</span><b>{cur[k] ? short(cur[k]!) : "\u2013"}</b></button>)}</div>
    </div>
  );
}
