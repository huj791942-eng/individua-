// 公司底稿：把衡研 4.0 导出的项目换算成统一格式。只做口径换算，不下结论。
// 没填的就是 null（缺），不当成 0；算不出来的写明原因。
import { daysBetween, isDay } from "../core/dates.mjs";
import { VERDICTS } from "./profile.mjs";

// 4.0 的问答编号 → 含义（只列规则会用到的；其余按关卡计分）
export const ANSWER_KEYS = { ai_stress: "era-0", fcf_recent: "cash-1", moat_word: "moat-0" };
const SECTIONS = { era: 4, cash: 7, model: 6, moat: 6, var: 5, risk: 5 }, WEIGHT = { era: 10, cash: 30, model: 20, moat: 25, var: 5, risk: 10 };
export const SECTION_NAMES = { era: "时代过滤器", cash: "现金流", model: "商业模式", moat: "护城河", var: "预期差", risk: "风险" };
const num = (v) => { if (v == null || String(v).trim() === "") return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const text = (v) => String(v ?? "").trim();
const sum = (a) => a.reduce((x, y) => x + y, 0);

function section(a, id, extra) {
  const ans = [...Array.from({ length: SECTIONS[id] }, (_, i) => a[`${id}-${i}`]), ...extra];
  const c = (k) => ans.filter((v) => v === k).length, live = ans.length - c("x");
  return { live, min: live ? (c("y") / live) * 5 : 0, max: live ? ((live - c("n")) / live) * 5 : 0, open: ans.filter((v) => !v || v === "m").length, total: ans.length };
}
function quality(sections) {
  const on = Object.entries(sections).filter(([, s]) => s.live), w = sum(on.map(([k]) => WEIGHT[k])) || 1;
  const score = (f) => (sum(on.map(([k, s]) => WEIGHT[k] * s[f])) / w / 5) * 100;
  return { min: score("min"), max: score("max") };
}

// 赔率、加权回报、以及“价格到多少时某条规则才会过线”，全部只用你自己填的三档假设
export function valuation(f) {
  const price = num(f.price), years = num(f.n) || 2, need = num(f.r), div = num(f.div) ?? 0, direct = f.vk === "direct";
  const cases = [0, 1, 2].map((j) => {
    const eps = num(f[`s${j}e`]), pe = num(f[`s${j}m`]), t = num(f[`s${j}t`]);
    return { p: num(f[`s${j}p`]), end: direct ? (t != null && t >= 0 ? t + div : null) : eps > 0 && pe > 0 ? eps * pe + div : null };
  });
  const [lo, mid, hi] = cases, full = cases.every((c) => c.end != null), ordered = full && lo.end <= mid.end && mid.end <= hi.end;
  const probOk = cases.every((c) => c.p != null && c.p >= 0 && c.p <= 100) && Math.abs(sum(cases.map((c) => c.p)) - 100) < 1e-6;
  const why = !full ? "三档情景没填全" : !ordered ? "三档终值顺序不对" : null;
  const ret = (c) => (c.end / price - 1) * 100;
  const usable = price > 0 && ordered;
  const odds = usable && ret(lo) < 0 && ret(hi) > 0 ? ret(hi) / -ret(lo) : null;
  const required = need != null && need > -100 ? ((1 + need / 100) ** years - 1) * 100 : null;
  const avgEnd = ordered && probOk ? sum(cases.map((c) => (c.p * c.end) / 100)) : null;
  return {
    price, years, odds, required, expected: usable && avgEnd != null ? ret({ end: avgEnd }) : null,
    issue: price > 0 ? why : "没填参考价格", probIssue: probOk ? null : "三档概率要填满，合计 100%",
    priceForOdds: (k) => (ordered ? (hi.end + k * lo.end) / (1 + k) : null),
    priceForExpected: avgEnd != null && required != null ? avgEnd / (1 + required / 100) : null,
  };
}

export function fromProject40(id, p) {
  const f = p?.f ?? {}, a = p?.a ?? {}, m = p?.m ?? {}, finance = m.type === "金融";
  const industry = Object.entries(a).filter(([k]) => k.startsWith(`ind-${m.type}-`)).map(([, v]) => v);
  const sections = Object.fromEntries(Object.keys(SECTIONS).map((k) => [k, section(a, k, k === "model" ? industry : [])]));
  const fcf = [0, 1, 2].map((i) => { const o = num(f[`ocf${i}`]), c = num(f[`cap${i}`]); return o == null || c == null ? null : o - Math.abs(c); });
  const v = valuation(f), eps = num(f.e0), eps2 = num(f.eps), pe = v.price > 0 && eps > 0 ? v.price / eps : null, lo = num(f.lo), hi = num(f.hi), ma = num(f.ma);
  const cash = num(f.cash), debt = num(f.debt), ebitda = num(f.ebitda), sh0 = num(f.sh0), sh2 = num(f.sh2), ni = num(f.ni2);
  const ev = (p?.ev ?? []).map((e) => ({ id: e.id, firstHand: e.t === "一手披露", against: e.dir === "反证", publisher: text(e.pub), title: text(e.title), disclosed: e.dd || null, locator: text(e.loc), value: text(e.val), url: text(e.url), response: text(e.resp) }));
  const last = (p?.hist ?? []).at(-1);
  return {
    contract: "hengyan.company/1", id, name: text(m.name) || id, ticker: text(m.tk), industry: m.type || "", currency: text(m.ccy), cyclical: !!m.cyc, finance, asOf: m.dt || null,
    answers: Object.fromEntries(Object.entries(ANSWER_KEYS).map(([k, q]) => [k, a[q] ?? null])), sections, quality: quality(sections),
    answered: 1 - sum(Object.values(sections).map((s) => s.open)) / sum(Object.values(sections).map((s) => s.total)),
    metrics: {
      fcfLatest: fcf[2], fcfSeries: fcf, fcfToProfit: fcf[2] != null && ni > 0 ? fcf[2] / ni : null, netDebtToEbitda: cash != null && debt != null && ebitda > 0 ? (debt - cash) / ebitda : null,
      shareChange: sh0 && sh2 ? (sh2 / sh0 - 1) * 100 : null, price: v.price, ma200Deviation: v.price > 0 && ma > 0 ? (v.price / ma - 1) * 100 : null, pe,
      pePercentile: pe && lo != null && hi > lo && !m.cyc ? Math.max(0, Math.min(100, ((pe - lo) / (hi - lo)) * 100)) : null, forwardPe: v.price > 0 && eps2 > 0 ? v.price / eps2 : null,
      odds: v.odds, expectedReturn: v.expected, requiredReturn: v.required,
    },
    issues: { odds: v.issue ?? (v.odds == null ? "三档里要同时有涨和跌" : null), expectedReturn: v.issue ?? v.probIssue ?? (v.required == null ? "没填年化要求回报" : null) },
    flipPrice: { odds: v.priceForOdds, expectedReturn: v.priceForExpected },
    priceDate: isDay(f.pd) ? f.pd : null, priceSource: text(f.ps), moatWord: text(f.moatw), evidence: ev,
    texts: { question: text(f.q), pitch: text(f.pitch), kill: text(f.kill), bear: text(f.bear), premortem: text(f.pm), view: text(f.view), consensus: text(f.cons), source: text(f.src) },
    nodes: (p?.trk ?? []).filter((t) => t.day).map((t) => ({ day: t.day, what: text(t.what), trigger: text(t.trig), action: text(t.act), result: text(t.res) })),
    lastSnapshot: last ? { at: last.dt || last.at, verdict: VERDICTS.find((x) => String(last.sum?.t ?? "").startsWith(x)) ?? null } : null,
  };
}
export function importAll40(json) {
  const all = json?.all ?? json; // 兼容“导出全部”和 localStorage 里的整包
  if (!all || typeof all !== "object" || Array.isArray(all)) throw new Error("这不是衡研 4.0 导出的文件");
  const ok = Object.entries(all).filter(([, p]) => p && typeof p === "object" && p.m && p.f && p.a);
  if (!ok.length) throw new Error("文件里没有找到公司项目");
  return ok.map(([k, p]) => fromProject40(k, p));
}
export const firstHandPublishers = (c) => new Set(c.evidence.filter((e) => e.firstHand && e.publisher && e.locator && e.disclosed && (!c.asOf || e.disclosed <= c.asOf)).map((e) => e.publisher)).size;
export const openNodes = (c) => c.nodes.filter((n) => !n.result).sort((a, b) => a.day.localeCompare(b.day));
export const priceAge = (c, today) => (c.priceDate ? daysBetween(c.priceDate, today) : null);
