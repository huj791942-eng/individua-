// 拿你自己的规则逐条对照一家公司。每条都给：过 / 没过 / 不知道 / 不适用，加上理由和“怎样才会变”。
// 不知道就是不知道：缺数据不算过，也不算没过，但一票否决和过线类规则只要有一条不知道，就不能给“优先研究”。
import { activeRules, pendingRules } from "./profile.mjs";
import { firstHandPublishers, priceAge, SECTION_NAMES } from "./company.mjs";

const f1 = (x) => (Math.abs(x) >= 1000 ? Math.round(x).toLocaleString("en-US") : String(Number(x.toFixed(Math.abs(x) < 10 ? 2 : 1))));
const METRIC = {
  odds: { name: "赔率", show: (v) => `${v.toFixed(1)}∶1` }, expectedReturn: { name: "加权回报", show: (v) => `${f1(v)}%` }, requiredReturn: { name: "同期要求回报", show: (v) => `${f1(v)}%` },
  fcfLatest: { name: "最近 12 个月自由现金流", show: f1 }, fcfToProfit: { name: "自由现金流 / 净利润", show: (v) => `${f1(v * 100)}%` }, netDebtToEbitda: { name: "净负债 / EBITDA", show: f1 },
  shareChange: { name: "两年股本变化", show: (v) => `${f1(v)}%` }, ma200Deviation: { name: "偏离 200 周均线", show: (v) => `${f1(v)}%` }, pePercentile: { name: "2 年 PE 分位", show: (v) => `${f1(v)}%` }, forwardPe: { name: "2 年远期 PE", show: f1 },
};
const OPS = { ">": (a, b) => a > b + 1e-9, ">=": (a, b) => a >= b - 1e-9, "<": (a, b) => a < b - 1e-9, "<=": (a, b) => a <= b + 1e-9 };
const OP_WORD = { ">": "高于", ">=": "不低于", "<": "低于", "<=": "不高于" };
const R = (status, detail, need = null) => ({ status, detail, need });

const RUN = {
  answer(k, c) {
    const v = c.answers[k.key] ?? null;
    if (c.finance && k.skipFinance) return R("na", "金融企业不看这一项");
    return v === "y" ? R("pass", "你答了“是”") : v === "n" ? R("fail", "你答了“否”", k.turn ?? null) : v === "x" ? R("na", "你标了不适用") : R("unknown", v === "m" ? "你标了缺数据" : "还没答", k.need);
  },
  metric(k, c) {
    const m = METRIC[k.metric], v = c.metrics[k.metric];
    if (c.finance && k.skipFinance) return R("na", "金融企业不看这一项");
    if (c.cyclical && k.skipCyclical) return R("na", "周期股不看这一项");
    if (v == null) return R("unknown", `${m.name}算不出来：${c.issues[k.metric] ?? "缺数据"}`, `补齐${m.name}要用的数`);
    const than = typeof k.value === "number" ? k.value : c.metrics[k.value];
    if (than == null) return R("unknown", `缺${METRIC[k.value].name}`, `补齐${METRIC[k.value].name}`);
    const show = typeof k.value === "number" ? ` ${m.show(k.value)}` : `${METRIC[k.value].name} ${METRIC[k.value].show(than)}`;
    if (OPS[k.op](v, than)) return R("pass", `${m.name} ${m.show(v)}，${OP_WORD[k.op]}${show}`);
    const flip = k.metric === "odds" ? c.flipPrice.odds(than) : k.metric === "expectedReturn" && k.value === "requiredReturn" ? c.flipPrice.expectedReturn : null;
    return R("fail", `${m.name} ${m.show(v)}，要${OP_WORD[k.op]}${show}`, flip > 0 ? `按你自己填的三档假设，价格低于 ${f1(flip)} 这条才过线（现在 ${f1(c.metrics.price)}）` : `${m.name}要${OP_WORD[k.op]}${show}`);
  },
  section(k, c) {
    const s = c.sections[k.id], n = SECTION_NAMES[k.id];
    if (!s.live || (c.finance && k.skipFinance)) return R("na", `${n}这一关不适用`);
    if (s.min >= k.min) return R("pass", `${n} ${s.min.toFixed(1)} / 5`);
    if (s.max < k.min) return R("fail", `${n}就算没答的全算“是”，也只有 ${s.max.toFixed(1)} / 5`, `${n}要到 ${k.min} / 5`);
    return R("unknown", `${n}现在 ${s.min.toFixed(1)}，补齐后最高 ${s.max.toFixed(1)}，还有 ${s.open} 项没答`, `先答完${n}剩下的 ${s.open} 项`);
  },
  quality(k, c) {
    const { min, max } = c.quality;
    if (min >= k.min) return R("pass", `质量分 ${min.toFixed(0)}`);
    if (max < k.min) return R("fail", `质量分最高只能到 ${max.toFixed(0)}，要 ${k.min}`, "生意本身有硬伤，补数据也没用");
    return R("unknown", `质量分 ${min.toFixed(0)}，补齐后最高 ${max.toFixed(0)}`, "把没答的题答完");
  },
  fresh(k, c, { today }) {
    const d = priceAge(c, today);
    if (d == null) return R("unknown", "没写价格日期", "填上价格和日期");
    if (d < 0) return R("fail", "价格日期在今天之后", "检查价格日期");
    return d <= k.maxDays ? R("pass", `价格是 ${d} 天前的`) : R("fail", `价格已经 ${d} 天没更新，你要求 ${k.maxDays} 天内`, "更新价格");
  },
  present(k, c) {
    const miss = k.fields.filter((x) => (c.texts[x.key] ?? c.metrics[x.key] ?? c[x.key] ?? "") === "");
    return miss.length ? R("unknown", `还没写：${miss.map((x) => x.name).join("、")}`, `写上${miss.map((x) => x.name).join("、")}`) : R("pass", `${k.fields.map((x) => x.name).join("、")}都有`);
  },
  evidence(k, c) {
    const n = firstHandPublishers(c), open = c.evidence.filter((e) => e.against && !e.response), hasBear = !!c.texts.bear || c.evidence.some((e) => e.against);
    if (n < k.publishers) return R("unknown", `一手材料来自 ${n} 个独立发布方，你要求 ${k.publishers} 个`, "补一份别家发布的一手材料");
    if (k.counter && !hasBear) return R("unknown", "还没记过反面证据", "写下最强的反对理由");
    if (open.length) return R("unknown", `${open.map((e) => e.id).join("、")} 这几条反证还没回应`, "逐条回应反证");
    return R("pass", `一手材料 ${n} 个发布方，反证都回应了`);
  },
  position_max(k, c, { portfolio }) {
    const w = portfolio?.weights?.find((x) => x.id === c.id || (c.ticker && x.id === c.ticker));
    if (!portfolio) return R("na", "还没录持仓");
    if (!w) return R("na", "没有持有");
    if (w.weight == null) return R("unknown", "这笔持仓缺市值", "补上市值");
    return w.weight <= k.pct + 1e-9 ? R("pass", `占组合 ${f1(w.weight)}%`) : R("fail", `占组合 ${f1(w.weight)}%，你给自己定的上限是 ${k.pct}%`, "这笔已经超过你自己定的上限，回头看一次");
  },
  theme_max(k, c, { portfolio }) {
    if (!portfolio) return R("na", "还没录持仓");
    const mine = portfolio.weights.find((x) => x.id === c.id || (c.ticker && x.id === c.ticker))?.themes ?? c.themes ?? [];
    const over = portfolio.themes.filter((t) => mine.includes(t.theme) && t.weight > k.pct + 1e-9);
    return over.length ? R("fail", over.map((t) => `“${t.theme}”合计 ${f1(t.weight)}%，上限 ${k.pct}%`).join("；"), "同一个主题押太多了，它们会一起涨一起跌") : R("pass", "主题没有超限");
  },
  manual(k) { return R("unknown", "这条要你自己看", k.need ?? "你来判断"); },
};

export function checkRules({ profile, company, portfolio = null, today, include = "active" }) {
  const rules = include === "pending" ? pendingRules(profile) : activeRules(profile, today);
  return rules.map((r) => ({ id: r.id, title: r.title, level: r.level, quote: r.source.quote, where: r.source.where, onFail: r.onFail ?? (r.level === "veto" ? "降低优先级" : "观察"), ...RUN[r.check.type](r.check, company, { portfolio, today }) }));
}

// 三档结论：先看一票否决，再看过线规则。偏好只提醒，不影响结论
export function verdictOf(results) {
  const hard = results.filter((r) => r.level !== "preference"), fails = hard.filter((r) => r.status === "fail"), unknown = hard.filter((r) => r.status === "unknown");
  const stop = fails.find((r) => r.level === "veto" && r.onFail === "降低优先级") ?? fails.find((r) => r.onFail === "降低优先级") ?? fails.find((r) => r.level === "veto") ?? null;
  if (stop?.onFail === "降低优先级") return { verdict: "降低优先级", decidedBy: stop, fails, unknown };
  if (stop || fails.length) return { verdict: "观察", decidedBy: stop ?? fails[0], fails, unknown };
  if (unknown.length) return { verdict: "观察", decidedBy: unknown.find((r) => r.level === "veto") ?? unknown[0], fails, unknown };
  return hard.length ? { verdict: "优先研究", decidedBy: null, fails, unknown } : { verdict: "观察", decidedBy: null, fails, unknown };
}
