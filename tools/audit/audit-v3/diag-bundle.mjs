import { build } from "esbuild"
const r = await build({
  entryPoints: ["src/main.tsx"], bundle: true, write: false, metafile: true,
  platform: "browser", format: "esm", target: "es2020", minify: true,
  jsx: "automatic", define: { __BUILD_ID__: "\"x\"", __BUILD_TIME__: "\"x\"" },
  loader: { ".css": "empty" }, logLevel: "error",
})
const out = Object.values(r.metafile.outputs)[0]
const by = {}
for (const [k, v] of Object.entries(out.inputs)) {
  const bytes = v.bytesInOutput
  let group = "app"
  if (k.includes("node_modules")) {
    const m = k.match(/node_modules\/(.+?)\//)
    group = "npm:" + (m ? (m[1].startsWith("@") ? m[1].split("/").slice(0,2).join("/") : m[1]) : "?")
  }
  by[group] = (by[group] || 0) + bytes
}
const top = Object.entries(by).sort((a,b)=>b[1]-a[1]).slice(0,12).map(([k,v])=>({k, kb:+(v/1024).toFixed(1)}))
console.log(JSON.stringify({ totalKB: +(out.bytes/1024).toFixed(1), top }, null, 2))
