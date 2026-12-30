#!/usr/bin/env node
// 一条命令从分镜到成片：node video/cli.mjs make 分镜.json --out 输出目录 [--instruction "别花钱"] [--no-music] [--stop-after check|voice|compose] [--quality looks]
// 全程在本机：不调用付费模型，不上传任何内容。每一步都留下文件，改一处只重跑后面的。
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { lint } from "./storyboard.mjs";
import { buildTimeline, linesOf, toSrt } from "./timeline.mjs";
import { compose, FONTS } from "./compose.mjs";
import { inspect } from "./qc.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), TOOLS = process.env.HY_TOOLS ? resolve(process.env.HY_TOOLS) : join(HERE, ".tools");
const QUIET = { HYPERFRAMES_NO_TELEMETRY: "1", DO_NOT_TRACK: "1", HYPERFRAMES_NO_UPDATE_CHECK: "1" }; // 渲染器不许回传数据
const opt = (name, d = null) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? d : process.argv[i + 1]?.startsWith("--") || process.argv[i + 1] === undefined ? true : process.argv[i + 1]; };
export const tool = (p) => join(TOOLS, p);
export function run(cmd, args, { env = {}, show = true, filter = () => true } = {}) {
  return new Promise((ok, no) => {
    const p = spawn(cmd, args, { env: { ...process.env, ...QUIET, ...env } }); let log = "";
    const take = (b) => { log += b; if (show) String(b).split("\n").filter((l) => l.trim() && filter(l)).forEach((l) => console.log(`   ${l}`)); };
    p.stdout.on("data", take); p.stderr.on("data", take); p.on("error", no);
    p.on("close", (c) => (c === 0 ? ok(log) : no(new Error(`${cmd.split("/").at(-1)} 退出码 ${c}\n${log.slice(-1500)}`))));
  });
}
const step = (n, s) => console.log(`\n【${n}】${s}`), save = (p, x) => writeFileSync(p, typeof x === "string" ? x : JSON.stringify(x, null, 1));

export async function make(file, out, o = {}) {
  const src = JSON.parse(readFileSync(file, "utf8")), evidence = o.evidence ? JSON.parse(readFileSync(o.evidence, "utf8")) : src.evidence ?? { evidence: [] }, T0 = Date.now();
  mkdirSync(join(out, "project/assets"), { recursive: true });
  step("1/6 核对", "数字出处、买卖指令、免责语、私密证据");
  const r = lint(src, evidence); r.warnings.forEach((w) => console.log(`   提示：${w}`));
  if (!r.ok) { r.errors.forEach((e) => console.log(`   ✗ ${e}`)); throw new Error("没过核对，不出片"); }
  const { evidence: _, ...board } = r.storyboard; save(join(out, "storyboard.json"), board); save(join(out, "evidence.json"), evidence); console.log("   ✓ 通过");
  if (o.stopAfter === "check") return;

  step("2/6 配音", `本地合成，音色 ${src.voice?.sid ?? 58}`);
  const cache = join(out, "voice"); mkdirSync(cache, { recursive: true });
  save(join(cache, "lines.json"), { voice: src.voice?.sid ?? 58, speed: src.voice?.speed ?? 1.05, lines: linesOf(board).map((l) => ({ ...l, say: src.say?.[l.text] })) });
  await run(tool("venv/bin/python"), ["-I", join(HERE, "tts.py"), join(cache, "lines.json"), "--out", cache, "--models", tool("models")], { filter: (l) => /反听/.test(l) });
  const voice = JSON.parse(readFileSync(join(cache, "voice.json"), "utf8")), misread = voice.lines.filter((l) => !l.ok);
  if (misread.length) throw new Error(`配音读错了，不出片：${misread.map((l) => `${l.id} 原文“${l.text}”听成“${l.heard}”`).join("；")}`);
  if (o.stopAfter === "voice") return;

  step("3/6 时间线", "镜头、字幕、画面动作都对齐到真实语音");
  const tl = buildTimeline(board, voice); save(join(out, "timeline.json"), tl); save(join(out, "subtitles.srt"), toSrt(tl.captions)); console.log(`   ${tl.shots.length} 个镜头，${tl.captions.length} 条字幕，共 ${tl.duration} 秒`);
  step("4/6 混音", o.music === false ? "只有人声" : "人声 + 程序合成的垫乐和音效");
  await run(tool("venv/bin/python"), ["-I", join(HERE, "audio.py"), join(out, "timeline.json"), "--voice", cache, "--out", out, ...(o.music === false ? ["--no-music"] : [])]);

  step("5/6 渲染", "1080×1920，30 帧");
  const A = join(out, "project/assets"), F = { "noto-sc-700.woff2": "@fontsource/noto-sans-sc/files/noto-sans-sc-chinese-simplified-700-normal.woff2", "noto-sc-900.woff2": "@fontsource/noto-sans-sc/files/noto-sans-sc-chinese-simplified-900-normal.woff2", "archivo.woff2": "@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2" };
  for (const [, , f] of FONTS) copyFileSync(tool(`node_modules/${F[f]}`), join(A, f));
  copyFileSync(join(out, "mix.wav"), join(A, "mix.wav"));
  save(join(out, "project/index.html"), compose(tl, { css: readFileSync(join(HERE, "scenes.css"), "utf8"), engine: readFileSync(join(HERE, "engine.js"), "utf8"), audio: [{ id: "mix", src: "assets/mix.wav", volume: 1 }] }));
  if (o.stopAfter === "compose") return tl;
  const video = join(out, "video.mp4"), browser = process.env.HYPERFRAMES_BROWSER_PATH ?? ["/opt/pw-browsers/chromium_headless_shell"].find(existsSync);
  await run(tool("node_modules/.bin/hyperframes"), ["render", join(out, "project"), "-o", video, "--fps", "30", "-q", o.quality ?? "looks"], { env: browser ? { HYPERFRAMES_BROWSER_PATH: browser } : {}, filter: (l) => /rendered in|WARN|ERROR/.test(l) });

  step("6/6 质检", "时长、响度、黑帧、画面溢出、反听成片");
  const q = await inspect({ out, tl, run, tool, here: HERE, browser }); save(join(out, "qc.json"), q);
  q.checks.forEach((c) => console.log(`   ${c.ok ? "✓" : "✗"} ${c.name}：${c.detail}`));
  console.log(`\n${q.ok ? "成片" : "有问题，先别发"}：${video}（用时 ${Math.round((Date.now() - T0) / 1000)} 秒，花费 0）`);
  if (!q.ok) process.exitCode = 1;
  return tl;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , cmd, file] = process.argv;
  if (cmd !== "make" || !file) { console.log("用法：node video/cli.mjs make 分镜.json --out 输出目录 [--no-music] [--stop-after check|voice|compose] [--quality draft|looks|high]"); process.exit(2); }
  make(resolve(file), resolve(opt("out", "out/video")), { evidence: opt("evidence"), music: opt("no-music") ? false : undefined, stopAfter: opt("stop-after"), quality: opt("quality") ?? undefined }).catch((e) => { console.error(`\n停下：${e.message}`); process.exit(1); });
}
