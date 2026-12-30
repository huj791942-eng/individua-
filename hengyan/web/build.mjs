#!/usr/bin/env node
// 把网页打成一个 HTML 文件（不压缩，方便以后改）。用法：node web/build.mjs [--out out/web/index.html]
// 需要 esbuild：装在项目里，或用环境变量 ESBUILD 指到它的目录
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url)), i = process.argv.indexOf("--out"), out = resolve(i < 0 ? join(HERE, "../out/web/index.html") : process.argv[i + 1]);
const { buildSync } = createRequire(process.env.ESBUILD ? join(resolve(process.env.ESBUILD), "x.js") : import.meta.url)("esbuild"), read = (p) => readFileSync(join(HERE, p), "utf8");
const js = buildSync({ entryPoints: [join(HERE, "app.mjs")], bundle: true, write: false, format: "iife", target: "es2022", charset: "utf8", legalComments: "none",
  define: { __SCENES_CSS__: JSON.stringify(read("../video/scenes.css")), __ENGINE_JS__: JSON.stringify(read("../video/engine.js")), __DEMO_VIDEO__: JSON.stringify(JSON.parse(read("../fixtures/video_demo.json"))) } }).outputFiles[0].text;
const safe = (s) => s.replace(/<\/(script|style)/gi, "<\\/$1");
const html = read("page.html").replace("/*STYLE*/", () => read("style.css")).replace("/*SCRIPT*/", () => safe(js));
mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, html);
console.log(`${out}（${Math.round(html.length / 1024)} KB）`);
