// 把脚本嵌进说明，生成一个可以直接发给 Codex 的文件
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8"), out = new URL("../out/handoff/", import.meta.url), file = new URL("给Codex_打包6.0源码.md", out);
const script = read("pack_for_review.py").trimEnd(); if (script.includes("```")) throw new Error("脚本里有三个反引号，嵌进去会断");
mkdirSync(out, { recursive: true }); writeFileSync(file, read("codex_request.md").replace("{{SCRIPT}}", () => script)); console.log(decodeURIComponent(file.pathname));
