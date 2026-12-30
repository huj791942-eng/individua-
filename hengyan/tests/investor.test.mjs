import test from "node:test";
import assert from "node:assert/strict";
import { createProfile, propose, decide, amend, activeRules, pendingRules } from "../investor/profile.mjs";
import { fromProject40, importAll40 } from "../investor/company.mjs";
import { checkRules, verdictOf } from "../investor/rules.mjs";
import { analyse, stress, whatIf, correlation, breaches } from "../investor/portfolio.mjs";
import { advise, brief, brokenRules } from "../investor/advisor.mjs";
import { calibration, reflect } from "../investor/mirror.mjs";
import { append } from "../investor/journal.mjs";
import { contextPack, checkAnswer } from "../investor/context.mjs";
import { demoProfile, demoExport, demoPortfolio, demoJournal, project, TODAY } from "../fixtures/demo.mjs";

const P = demoProfile(), co = (o = {}) => fromProject40("k", project({ name: "测试公司", tk: "T", ...o }));
const go = (company, extra = {}) => advise({ profile: P, company, today: TODAY, ...extra });
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);

// ---------- 画像
test("规则没有原话和出处就建不了", () => assert.throws(() => createProfile({ at: "2026-01-01", rules: [{ id: "x", title: "x", level: "gate", origin: "said", check: { type: "manual" } }] }), /原话和出处/));
test("系统猜的规则：默认待确认、不影响结论；你点头才生效；拒绝过的不再提", () => {
  const guess = { id: "p1", title: "默认不看", level: "veto", check: { type: "manual" }, source: { quote: "连续三次放弃", where: "日志" } };
  const a = propose(P, guess, "2026-12-01");
  assert.equal(pendingRules(a).length, 1);
  assert.equal(advise({ profile: a, company: co(), today: TODAY }).verdict, "优先研究");
  assert.equal(advise({ profile: a, company: co(), today: TODAY }).ifConfirmed.verdict, "观察");
  assert.throws(() => decide(a, "p1", { accept: true, source: "agent", at: "2026-12-02" }), /界面/);
  assert.ok(activeRules(decide(a, "p1", { accept: true, source: "ui", at: "2026-12-02" }), "2026-12-03").some((r) => r.id === "p1"));
  const no = decide(a, "p1", { accept: false, source: "ui", at: "2026-12-02" });
  assert.equal(propose(no, guess, "2026-12-09"), no);
});
test("改规则：旧的退役、新的接上，能查到以前那天生效的是哪条", () => {
  const b = amend(P, "odds", { title: "赔率要高于 3∶1", check: { type: "metric", metric: "odds", op: ">", value: 3 } }, { source: "ui", at: "2026-12-10" });
  const v = (d) => activeRules(b, d).filter((r) => r.id.startsWith("odds")).map((r) => r.check.value);
  assert.deepEqual([v("2026-12-09"), v("2026-12-10")], [[2], [3]]);
  const c = amend(b, "odds@2", { title: "赔率要高于 4∶1", check: { type: "metric", metric: "odds", op: ">", value: 4 } }, { source: "ui", at: "2026-12-20" });
  assert.deepEqual(activeRules(c, "2026-12-25").filter((r) => r.id.startsWith("odds")).map((r) => r.id), ["odds@3"]);
});

// ---------- 读 4.0 的数据
test("4.0 导入：手算核对赔率、加权回报、自由现金流、PE 分位", () => {
  const c = co(), m = c.metrics; // 悲观 40、基准 70、乐观 112.5；价格 50
  near(m.odds, 125 / 20); near(m.expectedReturn, ((0.25 * 40 + 0.5 * 70 + 0.25 * 112.5) / 50 - 1) * 100); near(m.requiredReturn, 25.44);
  assert.deepEqual(m.fcfSeries, [60, 80, 110]); near(m.fcfToProfit, 1.1); near(m.pePercentile, ((20 - 15) / 15) * 100); near(m.ma200Deviation, (50 / 45 - 1) * 100); near(m.shareChange, -2);
});
test("没填就是缺，不当成 0；零是零", () => {
  const c = co({ f: { cap2: "", price: "", ocf1: 0, cap1: 0 } });
  assert.equal(c.metrics.fcfLatest, null); assert.equal(c.metrics.fcfSeries[1], 0); assert.equal(c.metrics.price, null); assert.equal(c.metrics.odds, null); assert.match(c.issues.odds, /参考价格/);
});
test("导入坏文件给人话，不会崩", () => {
  for (const bad of [null, 1, [], {}, { a: 1 }, { all: {} }]) assert.throws(() => importAll40(bad), /4\.0|没有找到/);
  assert.equal(importAll40({ all: demoExport(), cur: "k1" }).length, 4);
});

// ---------- 结论
test("全部过线才给“优先研究”", () => assert.equal(go(co()).verdict, "优先研究"));
test("现金流没过：再好也先观察；护城河说不出来：降低优先级；两条都中，取更狠的", () => {
  assert.equal(go(co({ a: { "cash-1": "n" } })).verdict, "观察");
  assert.equal(go(co({ a: { "moat-0": "n" } })).verdict, "降低优先级");
  const both = go(co({ a: { "cash-1": "n", "moat-0": "n" } }));
  assert.equal(both.decidedBy.id, "moat");
});
test("不知道不等于过：缺一条一票否决的数据，就到不了“优先研究”，并且只问这一条", () => {
  const a = go(co({ a: { "cash-1": "m" } }));
  assert.equal(a.verdict, "观察"); assert.equal(a.question.rule, "cash");
  assert.equal(go(co({ a: { "cash-1": undefined } })).verdict, "观察");
});
test("价格贵：告诉你按自己的假设到什么价这条才过线，而且真的过线", () => {
  const c = co({ f: { price: 78 } }), a = go(c), odds = a.results.find((r) => r.id === "odds");
  assert.equal(odds.status, "fail"); const flip = c.flipPrice.odds(2);
  assert.ok(co({ f: { price: flip - 0.01 } }).metrics.odds > 2 && co({ f: { price: flip + 0.01 } }).metrics.odds < 2);
  const pe = c.flipPrice.expectedReturn, m = co({ f: { price: pe - 0.01 } }).metrics; assert.ok(m.expectedReturn > m.requiredReturn);
  assert.match(odds.need, /你自己填的三档假设/);
});
test("赔率刚好等于门槛不算过（严格大于）", () => {
  const c = co({ f: { price: 64.16666666666667 } }); near(c.metrics.odds, 2, 1e-6);
  assert.equal(go(c).results.find((r) => r.id === "odds").status, "fail");
});
test("旧价格、未来日期的价格都不能用", () => {
  assert.equal(go(co({ f: { pd: "2026-12-10" } })).verdict, "观察");
  assert.match(go(co({ f: { pd: "2027-01-05" } })).results.find((r) => r.id === "fresh").detail, /今天之后/);
});
test("金融企业不套自由现金流", () => assert.equal(go(co({ type: "金融", a: { "cash-1": "n" } })).results.find((r) => r.id === "cash").status, "na"));
test("没有规则就不下“优先研究”", () => assert.equal(advise({ profile: createProfile({ at: "2026-01-01" }), company: co(), today: TODAY }).verdict, "观察"));
test("你可以不听规则，但会留下破了哪几条", () => {
  const a = go(co({ a: { "cash-1": "n" }, f: { price: 78 } }));
  assert.deepEqual(brokenRules(a, "优先研究").map((x) => x.id).sort(), ["cash", "odds", "return"]);
  assert.deepEqual(brokenRules(a, "观察"), []);
});

// ---------- 组合
test("组合：主题重叠、单只超限、缺市值不当成 0", () => {
  const p = analyse(demoPortfolio()); near(p.total, 91000); near(p.themes.find((t) => t.theme === "算力").weight, (50000 / 91000) * 100);
  assert.deepEqual(breaches(p, P.rules).map((b) => b.id).sort(), ["DEMOA", "DEMOE", "算力"]);
  const q = analyse({ positions: [{ id: "A", value: 100 }, { id: "B", value: undefined }, { id: "C", value: 100, currency: "HKD" }] });
  assert.equal(q.complete, false); assert.deepEqual(q.missing.map((m) => m.id), ["B", "C"]); assert.equal(q.weights.find((w) => w.id === "B").weight, null);
});
test("压力：一只股票同时中两条，只按跌得最狠的算一次", () => {
  const p = analyse({ cash: 0, positions: [{ id: "A", value: 50, themes: ["算力", "半导体"] }, { id: "B", value: 50, themes: ["消费"] }] });
  near(stress(p, { name: "x", shocks: [{ theme: "算力", pct: -30 }, { theme: "半导体", pct: -50 }] }).loss, -25);
});
test("先算后看：加一笔之前之后，总额不变、现金减少", () => {
  const w = whatIf(demoPortfolio(), { id: "DEMOE", value: 5000, themes: [] }); near(w.before.total, w.after.total); assert.ok(w.after.cashPct < w.before.cashPct); assert.ok(w.after.weights[0].id === "DEMOE");
});
test("相关性：周数不够不算；风险贡献合计 100%", () => {
  const r = (k, s) => Array.from({ length: 60 }, (_, i) => Math.sin(i * k + s) / 50);
  assert.equal(correlation(r(1, 0).slice(0, 10), r(1, 0).slice(0, 10)), null); near(correlation(r(1, 0), r(1, 0)), 1);
  const p = analyse({ positions: [{ id: "A", value: 70, returns: r(1, 0) }, { id: "B", value: 30, returns: r(1.7, 1) }] }); near(p.risk.share.reduce((a, b) => a + b.share, 0), 100);
  assert.equal(analyse(demoPortfolio()).risk, null);
});

// ---------- 照镜子
const many = (n, hit, emotion, conf = 0.8) => Array.from({ length: n }, (_, i) => ({ hit: i < hit, emotion, conf }));
const logOf = (xs) => { let t = Date.parse("2026-01-01T00:00:00Z"), log = []; const now = () => new Date((t += 6e4)).toISOString(); for (const x of xs) { log = append(log, { type: "judgment", company: "k", verdict: "观察", claim: "c", confidence: x.conf, kill: ["k"], reviewAt: "2026-02-01", emotion: x.emotion }, now()); log = append(log, { type: "outcome", ref: log.at(-1).id, result: x.hit ? "对" : "错" }, now()); } return log; };
test("准确率：Brier 手算核对；不到 10 条不下结论；补记的不算", () => {
  const few = calibration(logOf(many(4, 3, "平静")), TODAY); near(few.brier, (3 * 0.04 + 0.64) / 4); assert.equal(few.enough, false); assert.match(few.say, /先不下结论/);
  const over = calibration(logOf(many(12, 6, "平静", 0.9)), TODAY); assert.match(over.say, /偏自信/);
  let log = append([], { type: "judgment", about: "2026-01-01", company: "k", verdict: "观察", claim: "c", confidence: 0.9, kill: ["k"], reviewAt: "2026-07-01" }, "2026-06-01T00:00:00.000Z"); log = append(log, { type: "outcome", ref: "J-0001", result: "对" }, "2026-06-02T00:00:00.000Z");
  assert.equal(calibration(log, TODAY).n, 0);
});
test("情绪代价：样本够、差距大才说，并且只提议不生效", () => {
  const r = reflect({ log: logOf([...many(6, 5, "平静"), ...many(6, 2, "怕错过")]), today: TODAY });
  assert.ok(r.findings.some((f) => f.kind === "情绪代价")); assert.ok(r.proposals.some((p) => p.title.includes("怕错过")));
  assert.equal(reflect({ log: logOf([...many(6, 5, "平静"), ...many(3, 0, "怕错过")]), today: TODAY }).findings.some((f) => f.kind === "情绪代价"), false);
});
test("说一套做一套、拖着没看、从行为里猜偏好，都带记录编号", () => {
  const r = reflect({ log: demoJournal(), today: TODAY }), kinds = r.findings.map((f) => f.kind);
  for (const k of ["破例", "拖着没看", "真正的第一关"]) assert.ok(kinds.includes(k), `${k} 不在 ${kinds}`);
  assert.ok(r.findings.every((f) => f.ids.length && f.n)); assert.ok(r.proposals.some((p) => p.title.includes("靠促销增长")));
  assert.deepEqual(reflect({ log: [], today: TODAY }).findings, []);
});

// ---------- 每日简报
test("每天最多三件事；手里拿着却没过线的排最前；什么都没有就安静", () => {
  const b = brief({ profile: P, companies: importAll40(demoExport()), log: demoJournal(), portfolio: demoPortfolio(), today: TODAY });
  assert.equal(b.top.length, 3); assert.equal(b.top[0].kind, "手里还拿着"); assert.equal(b.top[0].title, "云岫消费"); assert.ok(b.rest.length > 0);
  assert.ok(b.rest.concat(b.top).some((x) => x.kind === "价格过期" && x.title === "白塔软件"));
  assert.equal(brief({ profile: P, companies: [], today: TODAY }).quiet, true);
});

// ---------- 给 AI 的说明书与把关
const pack = () => { const c = co(); return contextPack({ profile: propose(P, { id: "g", title: "猜的规则", level: "gate", check: { type: "manual" }, source: { quote: "q", where: "w" } }, "2026-12-01"), company: c, advice: go(c, { log: demoJournal() }), question: "现金流靠得住吗", today: TODAY }); };
test("说明书：规则带原话；待确认的单列；失效判断不进来", () => {
  const t = pack(); assert.match(t, /利润能讲故事，现金不行/); assert.match(t, /不能当规则用[\s\S]*猜的规则/);
  const c = fromProject40("k2", demoExport().k2), u = contextPack({ profile: P, company: c, advice: advise({ profile: P, company: c, log: demoJournal(), today: TODAY }), question: "?", today: TODAY });
  assert.ok(!u.includes("续费率高于九成")); // J-0003 已被证明是错的
});
test("AI 回答把关：有出处的数字留下，编的换成（略※）", () => {
  const r = checkAnswer("自由现金流 110，占净利润 110%，赔率 6.3∶1 [S1]。2026 年 12 月 24 日的价格是 50。市占率 37%，明年会到 199.5。", pack());
  assert.deepEqual(r.unknown, ["37", "199.5"]); assert.match(r.text, /市占率 （略※）%/); assert.match(r.text, /赔率 6\.3∶1/);
});
test("AI 回答把关：买卖指令、目标价、收益承诺整句隐去；正常表述不误伤", () => {
  for (const s of ["现在可以买入。", "建议你加仓。", "目标价 $50。", "这票稳赚。", "应该卖出。", "不妨抄底。"]) assert.equal(checkAnswer(s, "50").cut.length, 1, s);
  for (const s of ["结论：优先研究。", "我不给买卖指令，也不给目标价。", "客户买的是算力。", "他卖的是芯片。", "风险在于无风险利率上升。"]) assert.equal(checkAnswer(s, "").cut.length, 0, s);
});
test("占比超过自己的上限时，结论里要说出来，不能写“全部过线”", () => {
  const portfolio = analyse(demoPortfolio()), k1 = fromProject40("k1", demoExport().k1), a = advise({ profile: demoProfile(), company: k1, log: [], portfolio, today: TODAY });
  assert.equal(a.verdict, "优先研究"); assert.ok(a.reminders.length >= 1); assert.doesNotMatch(a.why, /全部过线/); assert.match(a.why, /单只不超过 20%/);
});
test("持仓全缺数据：体检和今日简报都不崩，并说清楚缺什么", () => {
  const input = { base: "USD", cash: 0, positions: [{ id: "A", value: -5, currency: "USD", themes: ["算力"] }] }, a = analyse(input);
  assert.equal(a.missing.length, 1); assert.ok(brief({ profile: P, companies: [co()], log: [], portfolio: input, today: TODAY }).cards.length); assert.doesNotThrow(() => stress(a, { name: "x", shocks: [{ theme: "算力", pct: -30 }] }));
});
