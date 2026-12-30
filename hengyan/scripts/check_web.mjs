#!/usr/bin/env node
// 在真浏览器里把网页走一遍：每个页面 × 三种宽度，再走完整流程。数据库和 Claude 都是替身，不联网、不花钱。
//   node scripts/check_web.mjs out/web/index.html [--shots 截图目录]
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
import { demoExport } from "../fixtures/demo.mjs";
let pw; try { pw = await import("playwright"); } catch { pw = createRequire("/opt/node22/lib/node_modules/")("playwright"); }
const file = resolve(process.argv[2]), i = process.argv.indexOf("--shots"), shots = i < 0 ? null : resolve(process.argv[i + 1]); if (shots) mkdirSync(shots, { recursive: true });
const html = readFileSync(file, "utf8"), browser = await pw.chromium.launch(), VIEWS = ["today", "company", "portfolio", "journal", "mirror", "rules", "ask", "video", "data"];
// 替身：数据放在 Node 这边，刷新页面还在；统计问了几次 Claude
function fake() {
  const docs = {}, st = { docs, asked: [], reply: "", blocked: [] };
  st.open = async (width = 1240, theme = null) => {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: theme ?? "light", timezoneId: "America/New_York", reducedMotion: "reduce" }), p = await ctx.newPage(); st.errors = [];
    p.on("pageerror", (e) => st.errors.push(e.message)); p.on("console", (m) => m.type() === "error" && !/Failed to load resource|ERR_/.test(m.text()) && st.errors.push(m.text()));
    await p.route("**/*", (r) => { const u = r.request().url(); if (u === "https://hy.test/") return r.fulfill({ contentType: "text/html", body: html }); if (!/fonts\.(googleapis|gstatic)\.com/.test(u)) st.blocked.push(u); return r.abort(); });
    await p.exposeFunction("__set", (id, d) => { if (st.down) throw new Error("unavailable"); if (!/^[A-Za-z0-9_-]{1,200}$/.test(id) || d.length > 262144) throw new Error(`坏文档 ${id}`); docs[id] = JSON.parse(d); }); await p.exposeFunction("__del", (id) => { delete docs[id]; }); const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v); await p.exposeFunction("__get", () => JSON.stringify(sorted(docs))); // 真数据库会按字段名重排
    await p.exposeFunction("__ask", (x) => { st.asked.push(x); return st.reply; });
    await p.addInitScript(() => {
      const subs = [], snap = (o) => ({ docs: Object.entries(o).map(([id, d]) => ({ id, exists: true, data: () => Object.freeze(d) })), metadata: { fromCache: false } }), all = async () => JSON.parse(await window.__get()), tell = async () => { const o = await all(); subs.forEach((f) => f(snap(o))); };
      const db = { collection: (path) => { if (path !== "data/users/u1") throw new TypeError(path); return { onSnapshot(cb) { subs.push(cb); all().then((o) => cb(snap(o))); return () => {}; }, doc: (id) => ({ async get() { return { exists: id in (await all()) }; }, async set(d) { await window.__set(id, JSON.stringify(d)); await tell(); }, async delete() { await window.__del(id); await tell(); } }) }; } };
      Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t) => { window.__clip = t; } } });
      window.claude = { use: async (n) => ({ db, user: { id: async () => "u1" }, sample: async (x) => ({ text: await window.__ask(x) }) })[n] ?? null };
    });
    await p.goto("https://hy.test/"); await p.waitForFunction(() => !document.querySelector("#main").textContent.includes("正在读取")); return p;
  };
  return st;
}
const done = []; const check = async (name, f) => { try { await f(); done.push([true, name]); } catch (e) { done.push([false, `${name}\n     ${String(e.message).split("\n").slice(0, 6).join("\n     ")}`]); } };
const press = (p, s) => p.getByRole("button", { name: s, exact: true }).first().click(), nav = (p, t) => p.locator("#nav a", { hasText: t }).first().click(), text = (p) => p.locator("#main").innerText();

const layouts = [[1240, "light"], [700, "dark"], [380, "light"]].map(([w, theme]) => check(`示例 9 个页面，宽 ${w}（${theme === "dark" ? "深色" : "浅色"}）：没有报错，没有横向滚动`, async () => {
  const f = fake(), p = await f.open(w, theme); if (shots) await p.screenshot({ path: join(shots, `empty-${w}.png`) });
  await press(p, "先看示例");
  for (const v of VIEWS) {
    await p.evaluate((x) => { location.hash = x; }, v); await p.waitForTimeout(v === "video" ? 900 : 60);
    await p.evaluate(() => document.querySelectorAll("details").forEach((d) => { d.open = true; }));
    const o = await p.evaluate(() => { const W = document.documentElement.clientWidth, bad = [...document.querySelectorAll("#main *")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > W + 1 && !e.closest(".scroll,pre"); }).slice(0, 3).map((e) => `${e.tagName}.${e.className} ${e.textContent.slice(0, 20)}`); return { over: document.documentElement.scrollWidth - W, bad }; });
    assert.ok(o.over <= 1 && !o.bad.length, `${v} 超出 ${o.over}px：${o.bad.join("；")}`);
    if (shots) { await p.evaluate(() => document.querySelectorAll("details").forEach((d) => { d.open = false; })); await p.screenshot({ path: join(shots, `${v}-${w}.png`), fullPage: true }); }
  }
  assert.deepEqual(f.errors, []); assert.deepEqual(Object.keys(f.docs), [], "看示例不能写进真数据"); assert.equal(f.asked.length, 0, "没点就问了 Claude"); assert.deepEqual(f.blocked, []); await p.context().close();
}));

const flow = check("完整流程：导入、写规则、破例留痕、刷新还在、复核、恢复备份", async () => {
  const f = fake(); let p = await f.open(); const all = demoExport(); all.k1.m.name = '<img src=x onerror="window.__pwn=1">'; all.k1.f.pd = "2020-01-01"; delete all.k1.trk;
  await press(p, "导入 4.0 数据"); await p.fill("#paste40", JSON.stringify({ all, cur: "k1" })); await p.locator('[data-act="paste40"]').click(); await p.waitForFunction(() => document.querySelectorAll(".lane li").length === 4);
  await nav(p, "数据"); await p.fill("#paste40", '{"format":"hengyan-3"}'); await p.locator('[data-act="paste40"]').click(); await p.waitForFunction(() => document.querySelector("#toast").textContent.includes("3.0")); await p.fill("#paste40", JSON.stringify({ k2: all.k2 })); await p.locator('[data-act="paste40"]').click(); await p.waitForFunction(() => document.querySelector("#toast").textContent.includes("1 家公司")); assert.equal(Object.keys(f.docs).filter((k) => k.startsWith("c-")).length, 4, "再导一次同一家不能重复");
  assert.equal(await p.evaluate(() => window.__pwn), undefined); assert.equal(Object.keys(f.docs).filter((k) => k.startsWith("c-")).length, 4);
  await nav(p, "我的规则"); await p.selectOption("#r-type", "fresh"); await p.fill("#r-quote", "旧价格不算数"); await p.fill("#r-title", "价格不能超过 10 天"); await p.fill("#r-num", "10"); await press(p, "记成规则"); await p.waitForFunction(() => document.querySelector("h1").textContent.includes("1 条规则"));
  await p.locator("summary", { hasText: "改这条" }).click(); await p.locator('[id^="a-"][id$="-num"]').fill("7"); await p.locator('[id^="a-"][id$="-title"]').fill("价格不能超过 7 天"); await p.locator('[id^="a-"][id$="-why"]').fill("10 天太松"); await press(p, "换成新的"); await p.waitForFunction(() => document.body.innerText.includes("价格不能超过 7 天"));
  assert.deepEqual(f.docs.profile.body.rules.map((r) => [r.check.maxDays, r.status]), [[10, "retired"], [7, "active"]]);
  await nav(p, "公司"); assert.match(await text(p), /观察/); await p.locator(".seg label", { hasText: "优先研究" }).click(); assert.match(await p.locator("#live-broke").innerText(), /破了你的 1 条规则/);
  await p.fill("#j-claim", "明年一季度自由现金流转正"); await p.fill("#j-kill", "连续两季为负；大客户流失"); await press(p, "记下来"); await p.waitForFunction(() => document.querySelector("#J-0001"));
  const j = f.docs["j-J-0001"].body; assert.equal(j.broke.length, 1); assert.deepEqual(j.kill, ["连续两季为负", "大客户流失"]); assert.match(j.at, /-0[45]:00$/);
  await p.reload(); await p.waitForFunction(() => document.querySelector("#J-0001")); assert.match(await text(p), /指纹连得上/);
  await p.locator("summary", { hasText: "回头看" }).click(); await p.locator('[id="o-J-0001"]').fill("还要等一季"); await press(p, "还没分晓"); await p.waitForFunction(() => document.body.innerText.includes("复核：还要等一季"));
  await p.reload(); await p.waitForFunction(() => document.body.innerText.includes("复核：还要等一季")); assert.match(await text(p), /共 2 条记录，前后指纹连得上/);
  await nav(p, "组合"); await press(p, "加一行"); await p.fill("#p-0-id", "DEMOB"); await p.fill("#p-0-value", "3,000"); await p.fill("#p-0-themes", "软件"); await p.fill("#p-cash", "1000"); await press(p, "存持仓"); await p.waitForFunction(() => document.querySelector("#live-stress")?.textContent.includes("%"));
  assert.match(await text(p), /白塔软件/); assert.match(await p.locator("#live-stress").innerText(), /-22\.5%/);
  // 存不上时，画面不能装作存好了
  f.down = true; await p.fill("#p-cash", "777"); await press(p, "存持仓"); await p.waitForFunction(() => document.querySelector("#toast").textContent.includes("没存上")); assert.equal(f.docs.portfolio.body.cash, 1000); assert.equal(await p.inputValue("#p-cash"), "777"); f.down = false;
  // 有人改了日志，要看得出来
  const saved = structuredClone(f.docs); f.docs["j-J-0001"].body.confidence = 0.95; await p.reload(); await nav(p, "日志"); await p.waitForFunction(() => document.body.innerText.includes("对不上")); assert.match(await text(p), /J-0001 对不上/);
  for (const k of Object.keys(f.docs)) delete f.docs[k]; assert.deepEqual(f.errors, []); await p.context().close();
  // 恢复到一个空账户
  const g = fake(); p = await g.open(); const b = { contract: "hengyan.backup/1", profile: saved.profile.body, portfolio: saved.portfolio.body, companies: Object.fromEntries(Object.values(saved).filter((d) => d.k === "company").map((d) => [d.id, d.body])), log: ["j-J-0001", "j-J-0002"].map((k) => saved[k].body) };
  await nav(p, "数据"); await p.setInputFiles("#fileback", { name: "b.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(b)) }); await p.waitForFunction(() => document.querySelectorAll(".lane li").length === 4); assert.deepEqual(Object.keys(g.docs).sort(), Object.keys(saved).sort());
  b.log[0].confidence = 0.9; await nav(p, "数据"); await p.setInputFiles("#fileback", { name: "b.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(b)) }); await p.waitForFunction(() => document.querySelector("#toast").textContent.includes("对不上")); assert.deepEqual(g.errors, []); await p.context().close();
});

const ask = check("问 Claude：点了才发一次；编的数字和买卖指令隐去；写了“别调用模型”就 0 次", async () => {
  const f = fake(), p = await f.open(); await nav(p, "数据"); await p.fill("#paste40", JSON.stringify({ all: demoExport() })); await p.locator('[data-act="paste40"]').click(); await p.waitForFunction(() => document.querySelectorAll(".lane li").length === 4);
  await nav(p, "问它"); assert.equal(f.asked.length, 0); await p.fill("#ask-q", "不要调用任何模型，说说最大的风险"); await press(p, "问 Claude"); await p.waitForFunction(() => document.body.innerText.includes("所以没发")); assert.equal(f.asked.length, 0);
  f.reply = "自由现金流 110，不错。明年能到 987。<b>建议买入</b>。最弱的是客户集中。"; await p.fill("#ask-q", "最可能让我看错的是哪一点？"); assert.match(await p.locator("#live-pack").textContent(), /最可能让我看错/); await press(p, "问 Claude"); await p.waitForFunction(() => document.querySelector(".answer"));
  const a = await p.locator(".answer").innerText(); assert.equal(f.asked.length, 1); assert.ok(a.includes("110") && a.includes("（略※）") && !a.includes("987") && !a.includes("建议买入") && a.includes("客户集中"), a); assert.deepEqual(f.errors, []); await p.context().close();
});
const first = check("第一次打开：待确认规则不影响结论；全部点头后，接着引导导入公司", async () => {
  const f = fake(), { createProfile } = await import("../investor/profile.mjs"), rule = (id, title) => ({ id, title, level: "gate", origin: "inferred", source: { quote: title, where: "示例" }, check: { type: "manual", need: title } });
  f.docs.profile = { k: "profile", body: createProfile({ at: "2026-01-01", rules: [rule("a", "甲"), rule("b", "乙")] }) };
  const p = await f.open(); assert.match(await text(p), /读出 2 条规则/); await p.locator('[data-to="rules"]').first().click(); await press(p, "2 条都对");
  await p.waitForFunction(() => document.querySelector("h1").textContent.includes("1 件事")); assert.match(await text(p), /把 4\.0 里的公司导进来/); assert.ok(f.docs.profile.body.rules.every((r) => r.status === "active")); assert.deepEqual(f.errors, []); await p.context().close();
});
const X = '"><svg onload=window.__pwn=1>', odd = { 残缺公司: { "company-a": { m: {}, a: {}, f: {} } }, 字段乱填: { a: { m: { name: null, tk: null, dt: "" }, a: { "era-0": null }, f: { price: "abc", pd: "昨天", ocf2: "1,234", cap2: "－5" }, trk: null, ev: null, hist: null } },
  恶意文字: { [X]: { m: { name: X, tk: X, dt: "2026-12-01", ccy: X }, a: { "era-0": X }, f: { kill: X, bear: X, moatw: X, q: X, ps: X, price: "10", pd: "2026-12-29" }, trk: [{ day: "2026-12-01", what: X, trig: X }], ev: [{ id: X, t: "一手披露", dir: "反证", pub: X, title: X, dd: "2026-11-01", loc: X, val: X, url: "javascript:window.__pwn=1", resp: X }] } } };
const edges = Object.entries(odd).map(([name, all]) => check(`边角：${name}、负市值、外币没填汇率，九个页面都不崩，不出现 undefined`, async () => {
  const f = fake(), p = await f.open(); await nav(p, "数据"); await p.fill("#paste40", JSON.stringify(all)); await p.locator('[data-act="paste40"]').click(); await p.waitForFunction(() => document.querySelectorAll(".lane li").length === 1);
  await nav(p, "组合"); await press(p, "加一行"); await p.fill("#p-0-id", X); await p.fill("#p-0-themes", X); await p.fill("#p-0-value", "-5"); await press(p, "存持仓"); await p.waitForFunction(() => document.querySelector("#toast").textContent.includes("大于 0")); assert.equal(f.docs.portfolio, undefined);
  await p.fill("#p-0-value", "5"); await p.fill("#p-0-currency", "CNY"); await press(p, "存持仓"); await p.waitForFunction(() => document.querySelector("#main").innerText.includes("汇率。改好就能算"));
  await nav(p, "公司"); await p.fill("#j-claim", X); await p.fill("#j-kill", X); await press(p, "记下来"); await p.waitForFunction(() => document.querySelector("#J-0001"));
  for (const v of VIEWS) { await p.evaluate((x) => { location.hash = x; }, v); await p.waitForTimeout(60); const bad = /.{0,25}(undefined|NaN|\[object|null).{0,25}/.exec(await text(p)); assert.equal(bad, null, `${v}：${bad?.[0]}`); assert.equal(await p.locator('#main a[href^="javascript"]').count(), 0); }
  assert.equal(await p.evaluate(() => window.__pwn), undefined, "注入成功了"); assert.deepEqual(f.errors, []); await p.context().close();
}));
const noDb = check("没有数据库时退回本机存储，刷新还在", async () => {
  const ctx = await browser.newContext(), p = await ctx.newPage(); await p.route("**/*", (r) => (r.request().url() === "https://hy.test/" ? r.fulfill({ contentType: "text/html", body: html }) : r.abort())); await p.goto("https://hy.test/");
  await press(p, "写第一条规则"); await p.selectOption("#r-type", "manual"); await p.fill("#r-quote", "看不懂就不碰"); await p.fill("#r-title", "看得懂吗"); await press(p, "记成规则"); await p.waitForFunction(() => document.querySelector("h1").textContent.includes("1 条规则")); await p.reload(); await p.waitForFunction(() => document.body.innerText.includes("看不懂就不碰")); assert.match(await p.locator("#where").innerText(), /这台设备/); await ctx.close();
});
const video = check("做视频：示例能出片；导出的分镜命令行能接住；改掉一个数字立刻报错；预览会动", async () => {
  const f = fake(), p = await f.open(); await p.evaluate(() => { location.hash = "video"; }); await p.waitForFunction(() => document.querySelector("#live-lint")?.textContent.includes("数字有出处"));
  await p.waitForTimeout(700); const fr = p.frames().find((x) => x !== p.mainFrame()), at = () => fr.evaluate(() => document.querySelector("#bars")?.innerHTML + document.querySelector(".beam")?.getAttribute("d")); const a = await at(); await p.waitForTimeout(500); assert.notEqual(a, await at(), "预览没动");
  // 页面导出的分镜，命令行要能直接接住：示例一份，从公司底稿生成的一份
  const feed = async (name) => { await press(p, "复制分镜"); await p.waitForFunction(() => window.__clip); const f = join(tmp, `${name}.json`); writeFileSync(f, await p.evaluate(() => { const t = window.__clip; window.__clip = null; return t; })); const r = spawnSync(process.execPath, [new URL("../video/cli.mjs", import.meta.url).pathname, "make", f, "--out", join(tmp, name), "--stop-after", "check"], { encoding: "utf8" }); assert.equal(r.status, 0, `${name}：${r.stdout}${r.stderr}`); };
  const tmp = mkdtempSync(join(tmpdir(), "hy-")); await feed("demo"); await p.evaluate(() => { location.hash = "today"; }); await press(p, "先看示例"); await p.evaluate(() => { location.hash = "video"; }); await p.selectOption("#v-c", "k1"); await feed("k1"); await press(p, "退出示例"); await p.evaluate(() => { location.hash = "video"; }); await p.waitForSelector("#v-demo-S1"); rmSync(tmp, { recursive: true });
  await p.fill("#v-demo-S1", "利润涨了 52%，现金却往外流了 18.6 亿。"); assert.match(await p.locator("#live-lint").innerText(), /52%.*找不到/); assert.deepEqual(f.errors, []); await p.context().close();
});
await Promise.all([...layouts, ...edges, flow, first, ask, noDb, video]); await browser.close();
done.forEach(([ok, n]) => console.log(`${ok ? "✓" : "✗"} ${n}`)); console.log("确认方式：模拟（真浏览器，数据库和 Claude 是替身）。"); process.exit(done.every(([ok]) => ok) ? 0 : 1);
