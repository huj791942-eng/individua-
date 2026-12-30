import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lint, calculate, screenText, normalize } from "../video/storyboard.mjs";
import { splitCaption, sentences, linesOf, buildTimeline, toSrt } from "../video/timeline.mjs";
import { compose } from "../video/compose.mjs";
import { draftStoryboard, publicEvidence } from "../video/from_company.mjs";
import { createGate } from "../core/gate.mjs";
import { fromProject40, advise } from "../investor/index.mjs";
import { demoProfile, project, TODAY } from "../fixtures/demo.mjs";

const demo = () => JSON.parse(readFileSync(new URL("../fixtures/video_demo.json", import.meta.url), "utf8"));
const change = (f) => { const d = demo(); f(d); return lint(d, d.evidence); };
const has = (r, re) => assert.ok(!r.ok && r.errors.some((e) => re.test(e)), r.errors.join("\n") || "居然通过了");

test("演示分镜能过核对", () => { const r = change(() => {}); assert.deepEqual(r.errors, []); });
test("改一个数就过不了：旁白、画面、算式、证据，任何一处", () => {
  has(change((d) => { d.shots[2].narration = d.shots[2].narration.replace("6.2", "7.2"); }), /7\.2.*找不到/);
  has(change((d) => { d.shots[0].visual.left.show = "+52%"; }), /52%.*找不到/);
  has(change((d) => { d.shots[0].calc[0].show = "52%"; }), /重算是 0\.4167/);
  has(change((d) => { d.shots[0].calc[1].expr = "25.8-6.2"; }), /25\.8 在证据里找不到/);
  has(change((d) => { d.evidence.evidence[1].quote = "经营活动现金流净额 6.2 亿"; }), /24\.8/);
  has(change((d) => { d.shots[2].visual.total.value = -20; }), /加起来是 -18\.6/);
  has(change((d) => { d.shots[4].visual.items[0].value = 30; }), /指针画在 30/);
});
test("私密证据、不存在的证据，都不能进视频；没写可见范围按私密算", () => {
  has(change((d) => { d.evidence.evidence[1].visibility = "private"; }), /E-0002 不是公开的/);
  has(change((d) => { delete d.evidence.evidence[1].visibility; }), /不是公开的/);
  has(change((d) => { d.shots[1].evidence_ids = ["E-9999"]; }), /不存在/);
});
test("买卖建议写在旁白里、画面上，都拦得住；结论只能用三档；片尾固定", () => {
  has(change((d) => { d.shots[6].narration = "所以结论是，观察。建议买入。等资本开支降下来，自由现金流转正，再重新看。"; }), /建议买入/);
  has(change((d) => { d.shots[6].visual.until[0].text = "目标价 90"; }), /目标价/);
  has(change((d) => { d.shots[6].visual.word = "强烈看好"; }), /结论只能是/);
  has(change((d) => { d.shots.pop(); }), /片尾要固定/);
  has(change((d) => { d.shots.at(-1).visual.asof = "研究截止日 2026-01-01"; }), /片尾要固定/);
  has(change((d) => { delete d.data_as_of; }), /研究截止日/);
});
test("算式只会四则运算，不会执行别的", () => {
  assert.equal(calculate("17.0/12.0-1").toFixed(4), "0.4167"); assert.equal(calculate("-(2+3)*4"), -20);
  for (const s of ["1/0", "process.exit()", "2**3", "1+", "(1", "1 2", ""]) assert.throws(() => calculate(s), undefined, s);
});
test("画面上的字会全部进 on_screen_text，给验收脚本检查", () => { const s = normalize(demo()).shots; assert.match(s[0].on_screen_text, /赚的钱，去哪了？.*净利润 \+42%.*-18\.6 亿/); assert.ok(!screenText({ kind: "rules", items: [{ text: "甲", status: "fail", cue: "乙" }] }).includes("乙")); });

test("字幕：不超过 16 字，不拆开数字，去掉句末标点，内容一个字不丢", () => {
  for (const s of ["比 200 周均线高出 62%，市盈率排在两年里最贵的那一头。", "经营现金流净额一百二十六亿三千四百万元人民币并且连续三年保持增长没有中断过。", "价格呢？", "FY2025 收入 1,234.5 亿，同比 +14%。"]) {
    const c = splitCaption(s); assert.ok(c.every((x) => [...x.text].reduce((n, ch) => n + (ch < "\u0080" ? 0.5 : 1), 0) <= 16), s);
    assert.equal(c.map((x) => s.slice(x.from, x.to)).join("").replace(/\s/g, ""), s.replace(/\s/g, "")); assert.ok(c.every((x) => !/[，。]$/.test(x.text)));
  }
  assert.ok(splitCaption("FY2025 收入 1,234.5 亿，同比 +14%。").some((x) => x.text.includes("1,234.5")));
});
const fakeVoice = (sb) => ({ lines: linesOf(sb).map((l) => ({ ...l, wav: `${l.id}.wav`, dur: l.text.length * 0.2, marks: [...l.text].map((_, i) => ({ i, t: i * 0.2 })) })) });
test("时间线：画面动作落在那个词说出来的时刻；字幕不重叠；镜头首尾相接", () => {
  const sb = normalize(demo()), tl = buildTimeline(sb, fakeVoice(sb)), s = tl.shots[2];
  const word = sb.shots[2].narration.indexOf("买设备"); assert.ok(Math.abs(s.visual.steps[1].at - (0.3 + word * 0.2)) < 0.01);
  tl.captions.forEach((c, i) => { assert.ok(c.end > c.start); if (i) assert.ok(c.start >= tl.captions[i - 1].end - 1e-6); });
  tl.shots.forEach((x, i) => { if (i) assert.ok(Math.abs(x.start - tl.shots[i - 1].start - tl.shots[i - 1].solo) < 0.002); }); assert.ok(Math.abs(tl.shots.at(-1).start + tl.shots.at(-1).solo - tl.duration) < 0.002);
  assert.match(toSrt(tl.captions), /^1\n00:00:00,300 --> /);
});
test("旁白改了但配音没重做、或画面等的那个词旁白里没有：报错，不将就", () => {
  const sb = normalize(demo()), v = fakeVoice(sb); sb.shots[1].narration = "换了一句。"; assert.throws(() => buildTimeline(sb, v), /没有对应的配音/);
  const s2 = normalize(demo()); s2.shots[2].visual.steps[0].cue = "没这个词"; assert.throws(() => buildTimeline(s2, fakeVoice(s2)), /画面对不上/);
});
test("公司名里带 HTML 也不会被执行", () => {
  const sb = normalize(demo()); sb.subject = `<img src=x onerror=alert(1)>`; sb.title = "</title><script>alert(1)</script>"; const h = compose(buildTimeline(sb, fakeVoice(sb)), { css: "", engine: "" });
  assert.ok(!h.includes("<img src=x")); assert.ok(!h.includes("<script>alert(1)"));
});

test("研究直接变分镜：能过核对；只用公开证据；不带出持仓和日志", () => {
  const ev = [{ id: "S1", t: "一手披露", dir: "支持", pub: "示例公司", title: "三季报", dd: "2026-11-05", loc: "第 4 页", val: "经营现金流 160；资本开支 50", url: "https://example.com/a.pdf" }];
  const mk = (e) => { const raw = project({ name: "青禾算力", tk: "DEMOA", ev: e }), company = fromProject40("k1", raw), advice = advise({ profile: demoProfile(), company, today: TODAY }), evidence = publicEvidence(company, TODAY); return { ...draftStoryboard({ company, advice, raw, evidence, unit: "亿" }), evidence }; };
  const a = mk(ev), r = lint(a.storyboard, a.evidence); assert.deepEqual(r.errors, []); assert.deepEqual(a.skipped, []); assert.ok(a.storyboard.shots.some((s) => s.visual.kind === "waterfall" && s.visual.total.value === 110));
  buildTimeline(r.storyboard, fakeVoice(r.storyboard)); // 每个画面都能对上旁白
  const b = mk(ev.map((e) => ({ ...e, url: "" }))); assert.equal(b.skipped.length, 1); assert.ok(!JSON.stringify(b.storyboard).includes("160")); assert.deepEqual(lint(b.storyboard, b.evidence).errors, []);
});
test("将来接付费生成：没有界面签发的额度单、或说过“别花钱”，一次都发不出去", async () => {
  let sent = 0; const gate = createGate({ transport: async () => { sent++; return { actualUsd: 0 }; } });
  const r = gate.openRun({ id: "v1", entry: "video_pipeline", instruction: "做个视频，别花钱" });
  await gate.issueGrant({ source: "ui", runId: "v1", kinds: ["paid"], maxUsd: 5, expiresAt: Date.now() + 6e4 });
  for (const run of [r, r.child({ id: "v2" }), gate.openRun({ id: "v3", entry: "video_pipeline", instruction: "做个视频" })]) await assert.rejects(run.request({ kind: "paid", target: "video-gen", estUsd: 0.5, dataClass: "public" }));
  assert.equal(sent, 0);
});
