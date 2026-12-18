// GAMES9 — the Format + Side games fields of round setup and Edit round. Net / Gross stay one tap (the everyday
// defaults); every other format is one search away in the picker; the chosen format's rule, allowance and settings
// read in one line under the chips. Side games (skins, Wolf, Nassau...) are added and removed as chips.
import { useState } from "react";
import { Search, Plus, X, SlidersHorizontal, AlertCircle } from "lucide-react";
import FormatPicker from "./FormatPicker";
import GameSettings from "./GameSettings";
import { gameDef, defaultConfig, configSummary, playersProblem, type Context } from "../../lib/games/catalog";
import { legacyName, type RoundGames, type GameSel } from "../../lib/games/round";

const CLASSIC = ["stroke-net", "stroke-gross"];

export default function GamesField({ value, onChange, players, context = "everyday", sides = true, allowed }: {
  value: RoundGames; onChange: (v: RoundGames) => void; players: { id: string; name: string }[];
  context?: Context; sides?: boolean; allowed?: string[];
}) {
  const [pick, setPick] = useState<null | "main" | "side">(null);
  const [edit, setEdit] = useState<null | { which: "main" | number }>(null);
  const main = value.main, def = gameDef(main.gameId);
  const classicOnly = !!allowed && allowed.every((id) => CLASSIC.includes(id));
  const setMain = (id: string) => onChange({ main: { gameId: id, gameConfig: id === main.gameId ? main.gameConfig : defaultConfig(id, context) }, sides: value.sides.filter((s) => s.gameId !== id) });
  const n = players.length;
  const mainWarn = def ? playersProblem(def, n) : null;
  const sum = def ? configSummary(main.gameId, main.gameConfig) : "";
  const editing: GameSel | null = edit ? (edit.which === "main" ? main : value.sides[edit.which] || null) : null;
  return (
    <>
      <div className="field gf" data-games9="format">
        <span>Format</span>
        <div className="chips">
          <button className={`chip ${main.gameId === "stroke-net" ? "on" : ""}`} aria-pressed={main.gameId === "stroke-net"} onClick={() => setMain("stroke-net")}>Net</button>
          <button className={`chip ${main.gameId === "stroke-gross" ? "on" : ""}`} aria-pressed={main.gameId === "stroke-gross"} onClick={() => setMain("stroke-gross")}>Gross</button>
          {!classicOnly && (
            <button className={`chip gf-more ${!CLASSIC.includes(main.gameId) ? "on" : ""}`} aria-haspopup="dialog" onClick={() => setPick("main")}>
              <Search size={15} strokeWidth={2.4} aria-hidden="true" />{!CLASSIC.includes(main.gameId) && def ? def.name : "More formats"}
            </button>
          )}
        </div>
        {def && (
          <button className="gf-sum" onClick={() => setEdit({ which: "main" })}>
            <span><b>{def.short}</b>{sum && <em>{sum}</em>}<span className="sr-only">{` ${def.name} rules and settings`}</span></span>
            <SlidersHorizontal size={17} aria-hidden="true" />
          </button>
        )}
        {mainWarn && <p className="gf-warn"><AlertCircle size={14} aria-hidden="true" />{mainWarn}</p>}
      </div>
      {sides && (
        <div className="field gf" data-games9="sides">
          <span>Side games <em className="opt">optional</em></span>
          <div className="chips">
            {value.sides.map((s, i) => {
              const sd = gameDef(s.gameId);
              const name = sd ? sd.name : legacyName[s.gameId.slice(7)] || s.gameId;
              const warn = sd ? playersProblem(sd, n) : null;
              return (
                <span className={`gf-side${warn ? " warn" : ""}`} key={s.gameId}>
                  <button className="gf-side-n" disabled={!sd} onClick={() => setEdit({ which: i })} >{name}{sd && <span className="sr-only"> rules and settings</span>}{warn && <AlertCircle size={13} aria-hidden="true" />}</button>
                  <button className="gf-side-x" onClick={() => onChange({ ...value, sides: value.sides.filter((_, k) => k !== i) })} aria-label={`Remove ${name}`}><X size={15} /></button>
                </span>
              );
            })}
            {value.sides.length < 4 && <button className="chip gf-add" aria-haspopup="dialog" onClick={() => setPick("side")}><Plus size={15} strokeWidth={2.6} aria-hidden="true" />{value.sides.length ? "Add" : "Add side game"}</button>}
          </div>
          {value.sides.map((s) => { const sd = gameDef(s.gameId); const w = sd ? playersProblem(sd, n) : null; return w ? <p className="gf-warn" key={s.gameId}><AlertCircle size={14} aria-hidden="true" />{sd!.name}: {w}</p> : null; })}
        </div>
      )}
      <FormatPicker open={pick === "main"} onClose={() => setPick(null)} context={context} allowed={allowed} players={n}
        selected={[main.gameId]} exclude={["skins-gross", "skins-net", "wolf", "bbb", "ctp", "longest-drive"]}
        onPick={(id) => { setPick(null); setMain(id); }} />
      <FormatPicker open={pick === "side"} onClose={() => setPick(null)} context={context} players={n} title="Add a side game" family="side"
        selected={value.sides.map((s) => s.gameId)} exclude={[main.gameId, "stroke-net", "stroke-gross"]}
        onPick={(id) => { setPick(null); if (!value.sides.some((s) => s.gameId === id)) onChange({ ...value, sides: [...value.sides, { gameId: id, gameConfig: defaultConfig(id, context) }].slice(0, 4) }); }} />
      {editing && gameDef(editing.gameId) && (
        <GameSettings open={!!edit} gameId={editing.gameId} config={editing.gameConfig} players={players} context={context}
          onClose={() => setEdit(null)}
          onRemove={edit && edit.which !== "main" ? () => { const i = edit.which as number; setEdit(null); onChange({ ...value, sides: value.sides.filter((_, k) => k !== i) }); } : undefined}
          onSave={(cfg) => { const w = edit!.which; setEdit(null); if (w === "main") onChange({ ...value, main: { ...main, gameConfig: cfg } }); else onChange({ ...value, sides: value.sides.map((s, k) => (k === w ? { ...s, gameConfig: cfg } : s)) }); }} />
      )}
    </>
  );
}
