// WS-T5 (T3) — manual pairing board for the organizer (Manage tab). Tap a golfer, then tap another golfer to SWAP
// them or a group's "Move here" to MOVE them; on a desktop golfers can also be dragged onto a golfer or a group.
// Each group can be locked so a redraw keeps it and nobody is moved in or out. Every change is a server action
// (swap / move / lockGroup) that the server validates (locks, scores already entered, permissions) and records in
// the event history. In team events the board shows the teams each group forms (first seats = team A).
import { plural } from "../../lib/spectStatus";
import { useState } from "react";
import { Lock, Unlock, ArrowRightLeft, MoveRight, Plus, GripVertical, X } from "lucide-react";
import type { TourView } from "../../lib/tournamentApi";
import { fmtWhen } from "../../lib/tournamentApi";
import { isOfficial } from "../../lib/tournament";
import { EventGroup, useOpenGroups } from "../ui/EventGroup"; // P14-J: collapsed until opened; a golfer can be moved to a closed group

type Act = (b: Record<string, unknown>, k?: string) => Promise<string | null>;

export default function PairingBoard({ v, act, busy, startText }: { v: TourView; act: Act; busy: string | null; startText: (label: string) => string }) {
  const [sel, setSel] = useState<string | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const groups = useOpenGroups();
  const locks = new Set(v.locks || []);
  const editable = !isOfficial(v.status) && v.status !== "cancelled";
  const groupOf = (pid: string) => v.groups.find((g) => g.players.some((p) => p.pid === pid))?.group || null;
  const nameOf = (pid: string) => v.field.find((f) => f.pid === pid)?.name || "";
  const nextGroup = String(Math.max(0, ...v.groups.map((g) => Number(g.group) || 0)) + 1);
  const selG = sel ? groupOf(sel) : null;
  const doSwap = async (a: string, b: string) => { setSel(null); await act({ action: "swap", pid: a, with: b }, "swap"); };
  const doMove = async (a: string, g: string) => { setSel(null); await act({ action: "move", pid: a, group: g }, "move"); };
  const tapGolfer = (pid: string) => {
    if (!editable) return;
    if (!sel) { setSel(pid); return; }
    if (sel === pid) { setSel(null); return; }
    if (groupOf(pid) === selG) { setSel(pid); return; }
    void doSwap(sel, pid);
  };
  const dropOn = (target: { pid?: string; group?: string }) => {
    const src = drag; setDrag(null); setOver(null);
    if (!src || !editable) return;
    if (target.pid && target.pid !== src && groupOf(target.pid) !== groupOf(src)) void doSwap(src, target.pid);
    else if (target.group && target.group !== groupOf(src)) void doMove(src, target.group);
  };
  const teamOf = (g: TourView["groups"][number], pid: string) => g.teams?.find((t) => t.pids.includes(pid))?.id || null;

  return (
    <section className="tn-card t5-pair" aria-label="Pairings">
      <div className="tn-card-head"><h3>Pairings <small>{plural(v.groups.length, "group")}</small></h3>
        {sel && <button className="tn-btn ghost sm" onClick={() => setSel(null)}><X size={14} /> Cancel</button>}</div>
      <p className="tn-muted small t5-pair-help" role="status" aria-live="polite">
        {sel ? <><b>{nameOf(sel)}</b> selected — tap a golfer in another group to swap, or <b>Move here</b> on a group.</> : editable ? "Open a group and tap a golfer to move or swap them. Lock a group to keep it when you redraw." : "Pairings are final."}
      </p>
      <div className="t5-pair-grid">
        {v.groups.map((g) => {
          const locked = locks.has(g.group);
          const canMoveHere = !!sel && selG !== g.group && !locked && !(selG && locks.has(selG));
          return (
            <EventGroup key={g.group} id={g.group} className={"t5-pg" + (locked ? " locked" : "") + (over === "g" + g.group ? " over" : "")} name={`Group ${g.group}`}
              note={g.teeTime ? fmtWhen(g.teeTime, { date: false }) : undefined} start={g.start ? startText(g.start) : null} count={g.players.length} open={groups.isOpen(g.group)} onToggle={() => groups.toggle(g.group)}
              box={{ onDragOver: (e) => { if (drag && !locked) { e.preventDefault(); setOver("g" + g.group); } }, onDragLeave: () => setOver(null), onDrop: (e) => { e.preventDefault(); dropOn({ group: g.group }); } }}
              aside={canMoveHere ? <button className="tn-btn ghost sm t5-movehere" disabled={!!busy} onClick={() => doMove(sel!, g.group)}><MoveRight size={14} /> Move here</button>
                : editable && <button className={"t5-lock" + (locked ? " on" : "")} aria-pressed={locked} aria-label={`${locked ? "Unlock" : "Lock"} group ${g.group}`} disabled={!!busy} onClick={() => act({ action: "lockGroup", group: g.group, on: !locked }, "lock:" + g.group)}>
                  {locked ? <Lock size={14} /> : <Unlock size={14} />}<span>{locked ? "Locked" : "Lock"}</span></button>}>
              <ul>
                {g.players.map((p, i) => {
                  const tm = teamOf(g, p.pid); const prevTm = i > 0 ? teamOf(g, g.players[i - 1].pid) : null;
                  return (
                    <li key={p.pid} className={(tm && tm !== prevTm ? "t5-team-start" : "")}>
                      {tm && tm !== prevTm && <span className="t5-team-tag">Team {tm}</span>}
                      <button className={"t5-golfer" + (sel === p.pid ? " sel" : "") + (over === "p" + p.pid ? " over" : "")} disabled={!editable || locked || !!busy} aria-pressed={sel === p.pid}
                        draggable={editable && !locked} onDragStart={(e) => { setDrag(p.pid); e.dataTransfer.setData("text/plain", p.pid); e.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => { setDrag(null); setOver(null); }}
                        onDragOver={(e) => { if (drag && drag !== p.pid && !locked) { e.preventDefault(); setOver("p" + p.pid); } }} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); dropOn({ pid: p.pid }); }}
                        onClick={() => tapGolfer(p.pid)}>
                        <GripVertical size={14} className="t5-grip" aria-hidden="true" />
                        <span className="t5-gname">{p.name}</span>
                        {sel && sel !== p.pid && selG !== g.group && !locked ? <ArrowRightLeft size={14} aria-label="Swap" /> : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </EventGroup>
          );
        })}
        {editable && (sel || drag) && !(selG && locks.has(selG)) && (
          <div className={"t5-pg t5-pg-new" + (over === "gnew" ? " over" : "")} onDragOver={(e) => { if (drag) { e.preventDefault(); setOver("gnew"); } }} onDragLeave={() => setOver(null)} onDrop={(e) => { e.preventDefault(); dropOn({ group: nextGroup }); }}>
            <button className="tn-btn ghost sm" disabled={!!busy || !sel} onClick={() => sel && doMove(sel, nextGroup)}><Plus size={14} /> New group {nextGroup}</button>
          </div>
        )}
      </div>
    </section>
  );
}
