import { build } from "esbuild";
await build({ entryPoints: ["runtime/index.tsx"], outfile: "public/runtime.js", bundle: true, minify: true, format: "iife", target: "es2020", define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "text" } });
