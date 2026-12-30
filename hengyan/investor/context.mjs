// 给 AI 的“懂你说明书”，以及对 AI 回答的把关。
//  - 说明书只装：你确认过的规则、标了日期和状态的历史判断、这家公司的数字和证据编号。待确认的推断单独列，写明不能当规则用。
//  - AI 的回答回来以后逐个核对数字：材料里找不到的，换成“（略※）”；出现买卖指令、目标价、收益承诺的句子整句隐去。
import { activeRules, pendingRules, LEVELS } from "./profile.mjs";

export const RED_LINE = /稳赚|保本|零风险|无风险(?!利率|收益率)|必涨|必跌|翻倍股|十倍股|闭眼买|满仓|梭哈|保证收益|收益(?:保证|承诺)|承诺收益|(?:赶紧|立即|立刻|马上|现在|可以|应该|应当|不妨)(?:就)?(?:买入|卖出|买|卖|上车|清仓|加仓|减仓|建仓|抄底)|建议(?:你)?(?:买入|卖出|买|卖|加仓|减仓|清仓|增持|减持|建仓)|强烈推荐|目标价\s*(?:是|为|在|[:：])?\s*[$¥￥]?\s*\d|荐股|内幕消息|guaranteed (?:return|profit)|strong buy|price target|buy now|sell now/i;

const n = (v, d = 2) => (v == null ? "缺" : String(Number(v.toFixed(d))));
export function contextPack({ profile, advice, company, portfolio = null, question, today }) {
  const m = company.metrics, L = [];
  L.push(`# 你在替谁工作`, `你是${profile.name || "这位投资者"}的私人投研助手。今天是 ${today}。用中文短句回答，先说结论。`);
  if (profile.voice?.style) L.push(`说话方式：${profile.voice.style}`);
  L.push(``, `## 他确认过的规则（原话在引号里，必须照这个判断，不要换成你自己的标准）`, ...activeRules(profile, today).map((r) => `- [${r.id}] ${LEVELS[r.level]}｜${r.title}｜“${r.source.quote}”`));
  const pend = pendingRules(profile); if (pend.length) L.push(``, `## 系统猜的、他还没确认的（不能当规则用，只能反问）`, ...pend.map((r) => `- ${r.title}（依据：${r.source.quote}）`));
  L.push(``, `## 公司：${company.name}${company.ticker ? `（${company.ticker}）` : ""}`, `研究截止日 ${company.asOf ?? "缺"}；参考价 ${n(m.price)} ${company.currency}，日期 ${company.priceDate ?? "缺"}，来源 ${company.priceSource || "缺"}`,
    `自由现金流（前前年 / 上一财年 / 最近 12 个月）：${m.fcfSeries.map((x) => n(x)).join(" / ")}；自由现金流占净利润 ${m.fcfToProfit == null ? "缺" : `${n(m.fcfToProfit * 100, 1)}%`}`,
    `偏离 200 周均线 ${m.ma200Deviation == null ? "缺" : `${n(m.ma200Deviation, 1)}%`}；2 年 PE 分位 ${m.pePercentile == null ? "缺" : `${n(m.pePercentile, 0)}%`}；2 年远期 PE ${n(m.forwardPe, 1)}`,
    `赔率 ${m.odds == null ? "缺" : `${n(m.odds, 1)}∶1`}；加权回报 ${m.expectedReturn == null ? "缺" : `${n(m.expectedReturn, 1)}%`}；同期要求回报 ${m.requiredReturn == null ? "缺" : `${n(m.requiredReturn, 1)}%`}`);
  L.push(``, `## 按他的规则对照的结果（程序算的，不要改）：${advice.verdict}`, advice.why, ...advice.results.map((r) => `- [${r.id}] ${{ pass: "过", fail: "没过", unknown: "不知道", na: "不适用" }[r.status]}｜${r.title}｜${r.detail}`));
  if (company.evidence.length) L.push(``, `## 证据`, ...company.evidence.map((e) => `- [${e.id}] ${e.firstHand ? "一手" : "待核"}${e.against ? "·反证" : ""}｜${e.publisher}｜${e.title}｜${e.disclosed ?? "缺披露日"}｜${e.value}${e.response ? `｜他的回应：${e.response}` : ""}`));
  if (advice.history.include.length) L.push(``, `## 历史判断（只能当历史引用，要带日期）`, ...advice.history.include.map((h) => `- [${h.id}] ${h.label}：${h.verdict}｜${h.claim}｜把握 ${n(h.confidence * 100, 0)}%｜认错条件：${h.kill.join("；")}`));
  if (portfolio) L.push(``, `## 组合`, portfolio.weights.map((w) => `${w.name} ${w.weight == null ? "缺" : `${n(w.weight, 1)}%`}`).join("；"));
  L.push(``, `## 回答要求`, `- 数字只能用上面出现过的，并写编号；上面没有的，直说“缺”，不要估。`, `- 结论只用：优先研究、观察、降低优先级。不给买卖指令、目标价、仓位比例。`, `- 最后只问他一个问题，问能改变结论的那个。`, ``, `## 他的问题`, question);
  return L.join("\n");
}

const NUM = /(?<![A-Za-z\d.\-])[-+−]?\d[\d,]*(?:\.\d+)?/g;
const SKIP = [/\d{4}-\d{2}-\d{2}/g, /\d{4}\s*年(?:\s*\d{1,2}\s*月)?(?:\s*\d{1,2}\s*日)?/g, /\d{1,2}\s*月\s*\d{1,2}\s*日/g, /\bFY\d{2,4}(?:Q[1-4]|H[12])?\b/gi, /\b[QH][1-4]\b/gi, /\[[^\]]*\]/g, /^\s*\d+[.、)）]\s/gm, /第\s*\d+\s*(?:步|条|关|季|档|点)/g, /[一二三]档|\d\s*(?:件事|个问题|句话)/g];
const val = (s) => Math.abs(Number(s.replace(/[,+]/g, "").replace("−", "-")));
const digits = (s) => (s.split(".")[1] ?? "").length;
const blank = (s) => SKIP.reduce((x, re) => x.replace(re, (m) => "\u0001".repeat(m.length)), s);

// 材料里的每个数都算“有出处”；回答里的数允许按显示位数四舍五入，不允许换算出新数
export function checkAnswer(answer, pack) {
  const known = [...pack.matchAll(NUM)].map((m) => val(m[0])), masked = blank(answer), unknown = [], cut = [];
  let out = "", at = 0;
  for (const m of masked.matchAll(NUM)) {
    const v = val(m[0]), d = digits(m[0]);
    if (known.some((k) => Math.abs(k - v) < 1e-9 || Number(k.toFixed(d)) === v)) continue;
    unknown.push(answer.slice(m.index, m.index + m[0].length)); out += `${answer.slice(at, m.index)}（略※）`; at = m.index + m[0].length;
  }
  out += answer.slice(at);
  const text = out.split(/(?<=[。！？!?\n])/).map((s) => { if (!RED_LINE.test(s) || /(?:不|别|不要|不会|不能|没有|不给)[^。]{0,6}(?:买卖指令|目标价|收益承诺)/.test(s)) return s; cut.push(s.trim()); return "（这句像在指挥买卖，按你的红线隐去了。）"; }).join("");
  return { text, unknown, cut, clean: !unknown.length && !cut.length };
}
