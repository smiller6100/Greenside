// LOAD9 (Package 9 §4) — deep-link route preloading, written into index.html at build time.
//
// PERF8's route splitting made the cold load of a deep-linked screen one step longer: the screen's chunk was only
// requested after the entry chunk had downloaded AND evaluated (main.tsx -> React.lazy). On a fast network that extra
// serial request showed up as +6..27% (BENCH_COMPARE "fast network, 4x CPU"); on a slow phone the hole map's ~210 kB
// maplibre chunk was only requested once the round's first state had arrived.
//
// This plugin emits a tiny inline script ahead of the entry: from the URL hash it picks the route and adds
// <link rel="modulepreload"> for that route's chunk(s) (and preload for their CSS), so they download IN PARALLEL with
// the entry. Nothing is evaluated early (modulepreload only fetches + parses; React.lazy still evaluates the chunk when
// the route renders, which PERF8 showed matters on a slow CPU). A round deep link that opens on Play (the
// gs:openScore flag Resume / tournament start set) also preloads the hole map's chunks at LOW fetch priority; a round
// opening on the Leaderboard does not (measured: competing for a slow link delayed the leaderboard). The map's file list
// is left on window.__gsPreload so the round can fetch it later without evaluating it (lib/mapWarm.ts).
// Home (no hash) preloads nothing.
import type { Plugin } from "vite";

// hash test (as written in main.tsx/App.tsx) -> the screen modules whose chunks that route needs first
const ROUTES: [string, string, RegExp][] = [
  ["round", "^#\\/r\\/[A-Za-z0-9]", /src\/screens\/Round\.tsx$/],
  ["org", "^#\\/(org|outing|clubhouse)", /src\/screens\/CourseMgmt\.tsx$/],
  ["cup", "^#\\/cup", /src\/screens\/Cup\.tsx$/],
  ["leagues", "^#\\/leagues", /src\/screens\/Leagues\.tsx$/],
  ["tour", "^#\\/(tournaments|t\\/)", /src\/screens\/Tournament\.tsx$/],
  ["stats", "^#\\/stats", /src\/screens\/Stats\.tsx$/],
  ["profile", "^#\\/profile", /src\/screens\/Profile\.tsx$/],
  ["watch", "^#\\/watch\\/", /src\/screens\/TourWatch\.tsx$/],
  ["tv", "^#\\/tv\\/", /src\/screens\/ClubTv\.tsx$/],
];
const HOLEMAP = /src\/components\/HoleMapGL\.tsx$/;

export default function routePreload(): Plugin {
  return {
    name: "gs-route-preload",
    apply: "build",
    enforce: "post",
    generateBundle(_o, bundle) {
      const chunks = Object.values(bundle).filter((c: any) => c.type === "chunk") as any[];
      const entry = chunks.find((c) => c.isEntry);
      if (!entry) return;
      // everything the entry already loads statically is never preloaded again
      const have = new Set<string>();
      const walk = (f: string) => { if (have.has(f)) return; have.add(f); const c: any = bundle[f]; if (c && c.type === "chunk") c.imports.forEach(walk); };
      walk(entry.fileName);
      const filesFor = (re: RegExp): string[] => {
        const c = chunks.find((x) => x.facadeModuleId && re.test(x.facadeModuleId.replace(/\\/g, "/")));
        if (!c) return [];
        const out: string[] = []; const seen = new Set<string>();
        const add = (f: string) => {
          if (seen.has(f) || have.has(f)) return; seen.add(f);
          const k: any = bundle[f]; if (!k || k.type !== "chunk") return;
          out.push("/" + f);
          for (const css of (k.viteMetadata?.importedCss || [])) if (!out.includes("/" + css)) out.push("/" + css);
          k.imports.forEach(add);
        };
        add(c.fileName);
        return out;
      };
      const map: Record<string, string[]> = {};
      for (const [k, , re] of ROUTES) { const f = filesFor(re); if (f.length) map[k] = f; }
      const hm = filesFor(HOLEMAP); if (hm.length) map.holemap = hm;
      const tests = ROUTES.map(([k, src]) => `[${JSON.stringify(k)},/${src}/]`).join(",");
      const script = `<script>/* LOAD9 route preload */(function(){try{var M=window.__gsPreload=${JSON.stringify(map)},T=[${tests}],h=location.hash||"",k=null,i;for(i=0;i<T.length;i++)if(T[i][1].test(h)){k=T[i][0];break}if(!k||!M[k])return;var a=function(u,low){var l=document.createElement("link");if(/\\.css$/.test(u)){l.rel="preload";l.as="style"}else l.rel="modulepreload";l.href=u;l.crossOrigin="";if(low)l.setAttribute("fetchpriority","low");document.head.appendChild(l)};M[k].forEach(function(u){a(u)});if(k==="round"&&M.holemap){var c=(h.match(/^#\\/r\\/([A-Za-z0-9]+)/)||[])[1];if(c&&sessionStorage.getItem("gs:openScore:"+c.toUpperCase()))M.holemap.forEach(function(u){a(u,1)})}}catch(e){}})()</script>`;
      const html: any = bundle["index.html"];
      if (html && typeof html.source === "string") html.source = html.source.replace(/(<script type="module"[^>]*><\/script>)/, script + "\n    $1");
    },
  };
}
