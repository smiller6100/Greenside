// GAMES9 — a game's rules and its variant settings (point tables, quota base, skins carry-over / validation, Nassau
// overall points, handicap allowance with its WHS / GS2 label, teams). Edits a draft: "Done" applies it, Close (X)
// discards it — closing never changes the round.
import { useEffect, useState } from "react";
import { Minus, Plus, ShieldCheck } from "lucide-react";
import GameSheet from "./GameSheet";
import { gameDef, cleanConfig, allowanceBadge, type GameConfig, type Context } from "../../lib/games/catalog";

export default function GameSettings({ open, gameId, config, onSave, onClose, players, context, onRemove }: {
  open: boolean; gameId: string; config: GameConfig; onSave: (cfg: GameConfig) => void; onClose: () => void;
  players: { id: string; name: string }[]; context: Context; onRemove?: () => void;
}) {
  const g = gameDef(gameId);
  const [d, setD] = useState<GameConfig>(() => cleanConfig(gameId, config, context));
  useEffect(() => { if (open) setD(cleanConfig(gameId, config, context)); }, [open, gameId]);
  if (!g) return null;
  const set = (k: string, v: any) => setD((x) => ({ ...x, [k]: v }));
  const size = gameId === "aggregate" ? (d.size === "4" ? 4 : 2) : (g.variants.find((v) => v.kind === "teams") as any)?.size || 2;
  const nTeams = Math.max(2, Math.ceil(players.length / size));
  const teams: string[][] = (() => {
    const ids = players.map((p) => p.id);
    const t = Array.isArray(d.teams) ? d.teams.map((x: string[]) => x.filter((p) => ids.includes(p))) : [];
    const used = new Set(t.flat());
    if (t.length && used.size === ids.length) return t;
    return Array.from({ length: nTeams }, (_, k) => ids.slice(k * size, k * size + size));
  })();
  const teamOf = (pid: string) => teams.findIndex((t) => t.includes(pid));
  const moveTo = (pid: string, k: number) => { const next = teams.map((t) => t.filter((p) => p !== pid)); while (next.length <= k) next.push([]); next[k].push(pid); set("teams", next.filter((t) => t.length)); };
  const hasTeams = g.variants.some((v) => v.kind === "teams") && players.length >= size * 2;
  const unbalanced = hasTeams && teams.some((t) => t.length !== size);
  const isGross = d.competition === "gross";
  return (
    <GameSheet open={open} title={g.name} onClose={onClose} label={`${g.name} rules and settings`}
      footer={<>
        {onRemove && <button className="gp-remove" onClick={onRemove}>Remove</button>}
        <button className="primary gp-done" disabled={unbalanced} onClick={() => onSave(cleanConfig(gameId, d, context))}>Done</button>
      </>}>
      <ul className="gs-rules">{g.rules.map((r, i) => <li key={i}>{r}</li>)}</ul>
      <p className="gs-meta"><span>{g.players.label}</span><span>Ties: {g.tie}</span></p>
      {g.variants.map((v) => {
        if (v.kind === "choice") return (
          <div className="gs-var" key={v.key}>
            <label id={`gsv-${v.key}`}>{v.label}</label>
            <div className="gs-seg" role="radiogroup" aria-labelledby={`gsv-${v.key}`}>
              {v.options.map((o) => <button key={o.value} role="radio" aria-checked={d[v.key] === o.value} className={d[v.key] === o.value ? "on" : ""} onClick={() => set(v.key, o.value)}>{o.label}</button>)}
            </div>
          </div>
        );
        if (v.kind === "allowance") {
          if (isGross) return null;
          const cur = Array.isArray(d.allowance) ? d.allowance[0] : null;
          const badge = cur == null ? g.allowance.auto || "" : allowanceBadge(gameId, cur, context);
          return (
            <div className="gs-var" key="allowance">
              <label id="gsv-allow">{v.label}</label>
              <div className="gs-seg" role="radiogroup" aria-labelledby="gsv-allow">
                {g.allowance.auto && <button role="radio" aria-checked={cur == null} className={cur == null ? "on" : ""} onClick={() => setD((x) => { const { allowance, ...rest } = x; return rest; })}>Auto</button>}
                {v.options.map((p) => <button key={p} role="radio" aria-checked={cur === p} className={cur === p ? "on" : ""} onClick={() => set("allowance", [p])}>{p}%</button>)}
              </div>
              {badge && <p className={`gs-badge${/WHS recommended|match-play/.test(badge) ? " whs" : ""}`}>{/WHS recommended|match-play/.test(badge) && <ShieldCheck size={14} aria-hidden="true" />}{badge}</p>}
            </div>
          );
        }
        if (v.kind === "table") {
          const t = d[v.key] || v.default;
          return (
            <div className="gs-var" key={v.key}>
              <label>{v.label}</label>
              {v.presets && <div className="gs-seg sm">{v.presets.map((p) => { const on = v.rows.every((r) => t[r.key] === p.value[r.key]); return <button key={p.label} className={on ? "on" : ""} aria-pressed={on} onClick={() => set(v.key, { ...p.value })}>{p.label}</button>; })}</div>}
              <div className="gs-table">
                {v.rows.map((r) => (
                  <div className="gs-trow" key={r.key}>
                    <span>{r.label}</span>
                    <button onClick={() => set(v.key, { ...t, [r.key]: Math.max(-20, (t[r.key] ?? 0) - 1) })} aria-label={`${r.label}: one point less`}><Minus size={16} /></button>
                    <b aria-live="polite">{t[r.key] > 0 ? `+${t[r.key]}` : t[r.key]}</b>
                    <button onClick={() => set(v.key, { ...t, [r.key]: Math.min(20, (t[r.key] ?? 0) + 1) })} aria-label={`${r.label}: one point more`}><Plus size={16} /></button>
                  </div>
                ))}
              </div>
            </div>
          );
        }
        if (v.kind === "teams") {
          if (players.length < size * 2) return <p className="gs-note" key="teams">Teams are formed from the golfers in the round ({size} per team).</p>;
          return (
            <div className="gs-var" key="teams">
              <label>{v.label}</label>
              {players.map((p) => (
                <div className="gs-team" key={p.id}>
                  <span>{p.name}</span>
                  <div className="gs-seg sm" role="radiogroup" aria-label={`${p.name}'s team`}>
                    {Array.from({ length: nTeams }, (_, k) => <button key={k} role="radio" aria-checked={teamOf(p.id) === k} className={teamOf(p.id) === k ? "on" : ""} onClick={() => moveTo(p.id, k)}>Team {k + 1}</button>)}
                  </div>
                </div>
              ))}
              {unbalanced && <p className="gs-warn">Each team needs {size} golfers.</p>}
            </div>
          );
        }
        return null;
      })}
      {!g.variants.some((v) => v.kind === "allowance") && g.allowance.source !== "none" && <p className="gs-badge">{g.allowance.label}</p>}
    </GameSheet>
  );
}
