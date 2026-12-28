import { build } from "esbuild";
await build({ entryPoints: ["runtime/index.tsx"], outfile: "public/runtime.js", bundle: true, minify: true, format: "iife", target: "es2020", define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "text" } });

// The examples Claude studies are real apps from this folder, so they can never drift away from what works.
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
const walk = (d, at = "") => readdirSync(d + at).sort().flatMap((f) => (statSync(d + at + f).isDirectory() ? walk(d, `${at}${f}/`) : /\.tsx?$/.test(f) ? [at + f] : []));
const book = (D) => {
  const d = JSON.parse(readFileSync(D + "description.json", "utf8"));
  for (const k of Object.keys(d.samples)) d.samples[k] = d.samples[k].slice(0, 2);
  for (const [k, v] of Object.entries(d.service_samples)) d.service_samples[k] = Array.isArray(v) ? [JSON.stringify(v[0]).length > 600 ? "(full examples)" : v[0]] : Array.isArray(v.items) ? { items: v.items.slice(0, 1), next: null } : JSON.stringify(v).length > 600 ? "(one full example)" : v;
  return [...walk(D).map((n) => `## ${n}\n${readFileSync(D + n, "utf8").trim()}`), `## The description file\n${JSON.stringify(d)}`].join("\n\n");
};
writeFileSync("worker/example.ts", `// Made by scripts/build-runtime.mjs from the examples folder\nexport const EXAMPLE = ${JSON.stringify(book("examples/shop/"))};\nexport const DRIVING = ${JSON.stringify(book("examples/drive/"))};\n`);
