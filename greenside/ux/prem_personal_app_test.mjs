// PREMIUM (personal area) — running-app gate. Drives every History / Statistics / My Bag / handicap / Account and
// Settings / Friends / sign-in / Add-a-past-round state declared in ux/prem_personal_states.mjs through the real
// app (worker in miniflare + the built SPA, production blocked) and audits each one STRICTLY: on top of the
// premium audit's P0 rules, these screens also fail on a control under 44 px, clipped or overlapping text, text
// or a primary number under WCAG AA, a popup with no visible Close or whose scrim does not cover the screen, a
// control inside an iPhone safe-area inset (real insets are injected through the app's --sa-* properties), a
// number hidden behind an ellipsis, a screen with no way out, layout shift while loading, and a state the
// scripted journey could not reach. Defects and their evidence: docs/review/p12/final/PREMIUM_PREM_PERSONAL.md.
//
//   node ux/prem_personal_app_test.mjs                    phone light + dark + low power, landscape, tablet, desktop
//   PA_COMBOS=390:coastal node ux/prem_personal_app_test.mjs   one cell
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { freePort } from "./free_port.mjs";
const here = dirname(fileURLToPath(import.meta.url));
const env = { ...process.env, PA_PORT: String(await freePort(process.env.PA_PORT)), PA_COMBOS: process.env.PA_COMBOS || "390:coastal,390:apex,390:lowpower,land:coastal,820:coastal,1280:apex" };
const r = spawnSync(process.execPath, [join(here, "premium_audit.mjs"), "--gate", "--area=personal"], { cwd: join(here, ".."), env, stdio: "inherit" });
process.exit(r.status === null ? 1 : r.status);
