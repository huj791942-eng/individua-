// 成片质检：不看“命令跑完了”，看文件本身。任何一项不过就不算成片。
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export async function inspect({ out, tl, run, tool, here, browser }) {
  const video = join(out, "video.mp4"), checks = [], add = (name, ok, detail) => checks.push({ name, ok: !!ok, detail }), q = (cmd, args) => run(cmd, args, { show: false });
  const info = JSON.parse(await q("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", video])), v = info.streams.find((s) => s.codec_type === "video"), a = info.streams.find((s) => s.codec_type === "audio");
  add("画幅", v?.width === 1080 && v?.height === 1920, `${v?.width}×${v?.height}，${v?.r_frame_rate}`);
  add("时长", Math.abs(Number(info.format.duration) - tl.duration) < 0.15, `${Number(info.format.duration).toFixed(2)} 秒，时间线 ${tl.duration} 秒`);
  add("有声音", !!a, a ? `${a.codec_name} ${a.sample_rate}Hz` : "没有音轨");
  const [loud, black, heard, over] = await Promise.all([
    q("ffmpeg", ["-hide_banner", "-nostats", "-i", video, "-af", "ebur128=peak=true", "-f", "null", "-"]),
    q("ffmpeg", ["-hide_banner", "-nostats", "-i", video, "-vf", "blackdetect=d=0.2:pix_th=0.06:pic_th=0.98", "-an", "-f", "null", "-"]),
    q(tool("venv/bin/python"), ["-I", join(here, "listen.py"), video, "--models", tool("models")]),
    overflow({ out, tl, browser }),
  ]);
  const I = Number([...loud.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].at(-1)?.[1]), TP = Number([...loud.matchAll(/Peak:\s+(-?[\d.]+) dBFS/g)].at(-1)?.[1]);
  add("响度", I > -17 && I < -13 && TP < -0.5, `${I} LUFS，峰值 ${TP} dB`);
  add("黑帧", !/black_start/.test(black), /black_start/.test(black) ? black.match(/black_start.*/)[0] : "没有");
  const clean = (s) => [...s.toLowerCase().replace(/[^0-9a-z\u4e00-\u9fff.%]/g, "")], want = clean(tl.captions.map((c) => c.text).join("")), got = clean(heard.split("\n").filter((l) => l.startsWith("TEXT ")).map((l) => l.slice(5)).join("")), r = ratio(want, got);
  const nums = (s) => (s.match(/\d+(?:\.\d+)?%?/g) ?? []).join(" "), n1 = nums(tl.captions.map((c) => c.text).join("，")), n2 = nums(heard.split("\n").filter((l) => l.startsWith("TEXT ")).join("，"));
  add("反听成片", r > 0.88, `跟字幕吻合 ${(r * 100).toFixed(0)}%`); add("数字听得回来", n1 === n2, n1 === n2 ? `${n1.split(" ").length} 个数字全部一致` : `字幕 ${n1}｜听到 ${n2}`);
  add("画面溢出", !over.length, over.length ? over.join("；") : "没有文字超出安全区");
  const cps = Math.max(...tl.captions.map((c) => [...c.text.replace(/\s/g, "")].reduce((x, ch) => x + (ch < "\u0080" ? 0.5 : 1), 0) / (c.end - c.start)));
  add("字幕速度", cps <= 9, `最快每秒 ${cps.toFixed(1)} 字`);
  return { contract: "hengyan.video-qc/1", ok: checks.every((c) => c.ok), checks, note: "由程序检查。好不好看、声音自然不自然，要人来判断。" };
}
function ratio(a, b) { // 最长公共子序列占比
  let p = new Uint16Array(b.length + 1);
  for (const x of a) { const c = new Uint16Array(b.length + 1); for (let j = 1; j <= b.length; j++) c[j] = x === b[j - 1] ? p[j - 1] + 1 : Math.max(p[j], c[j - 1]); p = c; }
  return (2 * p[b.length]) / (a.length + b.length || 1);
}
// 在浏览器里逐镜头量：文字有没有跑出画面左右 40px、有没有压到字幕区
async function overflow({ out, tl, browser }) {
  let pw; try { pw = await import("playwright"); } catch { try { const { createRequire } = await import("node:module"); pw = createRequire("/opt/node22/lib/node_modules/")("playwright"); } catch { return ["没装 Playwright，没检查"]; } }
  const b = await pw.chromium.launch(browser ? { executablePath: browser } : {});
  try {
    const p = await b.newPage({ viewport: { width: 1080, height: 1920 } }); await p.goto(`file://${join(out, "project/index.html")}`); await p.evaluate(() => document.fonts.ready); await p.reload(); await p.evaluate(() => document.fonts.ready);
    const bad = [], first = tl.shots[0];
    await p.evaluate((x) => window.HY_RENDER(x), first.start + first.solo * 0.97); await p.screenshot({ path: join(out, "cover.png") }); // 封面：第一个镜头讲完那一刻
    for (const [i, s] of tl.shots.entries()) for (const f of [0.55, 0.96]) {
      const t = s.start + 0.5 + (s.solo - 0.5) * f; await p.evaluate((x) => window.HY_RENDER(x), t);
      bad.push(...await p.evaluate((id) => { const cap = 1400, res = [], w = document.createTreeWalker(document.getElementById(id), NodeFilter.SHOW_TEXT); while (w.nextNode()) { const n = w.currentNode; if (!n.textContent.trim() || Number(getComputedStyle(n.parentElement).opacity) < 0.5) continue; const r = document.createRange(); r.selectNodeContents(n); const q = r.getBoundingClientRect(); if (q.width && (q.left < 36 || q.right > 1044 || q.bottom > cap)) res.push(`${id} “${n.textContent.slice(0, 8)}” 左${Math.round(q.left)} 右${Math.round(q.right)} 下${Math.round(q.bottom)}`); } return res; }, `shot-${s.id}`));
      if (process.env.HY_STILLS) await p.screenshot({ path: join(out, `still-${i + 1}-${f}.png`) });
    }
    return [...new Set(bad)];
  } finally { await b.close(); }
}
