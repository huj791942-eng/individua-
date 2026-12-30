// 演示数据：投资者、公司和数字全部虚构，不代表任何真实的人或公司。规则也是编的，换成你自己的才有意义。
import { createProfile } from "../investor/profile.mjs";
import { append } from "../investor/journal.mjs";

const said = (quote) => ({ quote, where: "示例访谈" });
export const demoProfile = () => createProfile({
  name: "示例投资者", at: "2026-06-01", voice: { style: "先说结论，再说依据，不要套话。" },
  rules: [
    { id: "cash", title: "现金流不转正不碰", level: "veto", origin: "said", onFail: "观察", source: said("利润能讲故事，现金不行。"), check: { type: "answer", key: "fcf_recent", skipFinance: true, need: "补最近四个季度的自由现金流", turn: "等自由现金流转正并站稳四个季度" } },
    { id: "moat", title: "一个词说不出护城河就算没有", level: "veto", origin: "said", source: said("说不出来，就是没有。"), check: { type: "answer", key: "moat_word", need: "用一个词写出护城河" } },
    { id: "odds", title: "赔率要高于 2∶1", level: "gate", origin: "said", source: said("亏一块要有机会赚两块以上。"), check: { type: "metric", metric: "odds", op: ">", value: 2 } },
    { id: "return", title: "加权回报要高于要求回报", level: "gate", origin: "said", source: said("不够我的要求，就放着。"), check: { type: "metric", metric: "expectedReturn", op: ">", value: "requiredReturn" } },
    { id: "fresh", title: "价格不能超过 10 天", level: "gate", origin: "said", source: said("旧价格算出来的都不算数。"), check: { type: "fresh", maxDays: 10 } },
    { id: "size", title: "单只不超过 20%", level: "preference", origin: "said", source: said("再看好也不压身家。"), check: { type: "position_max", pct: 20 } },
    { id: "theme", title: "同一主题不超过 40%", level: "preference", origin: "said", source: said("别把同一件事买三遍。"), check: { type: "theme_max", pct: 40 } },
  ],
});

// 4.0 导出格式的项目。answers 里没列的题默认“是”
export const project = ({ name, tk = "", type = "通用", f = {}, a = {}, ev = [], trk = [], cyc = false }) => ({
  m: { name, tk, dt: "2026-12-20", ccy: "USD", type, cyc },
  a: { ...Object.fromEntries(Object.entries({ era: 4, cash: 7, model: 6, moat: 6, var: 5, risk: 5 }).flatMap(([k, n]) => Array.from({ length: n }, (_, i) => [`${k}-${i}`, "y"]))), ...a },
  f: { ocf0: 90, cap0: 30, ocf1: 120, cap1: 40, ocf2: 160, cap2: -50, ni2: 100, sh0: 1000, sh2: 980, cash: 300, debt: 200, ebitda: 150, price: 50, pd: "2026-12-24", ps: "示例行情", e0: 2.5, ma: 45, lo: 15, hi: 30, eps: 3.5, n: 2, r: 12,
    s0p: 25, s0e: 2.5, s0m: 16, s1p: 50, s1e: 3.5, s1m: 20, s2p: 25, s2e: 4.5, s2m: 25, kill: "连续两季自由现金流为负", bear: "大客户自研替代", q: "2027 年自由现金流能否超过 150", ...f },
  n: {}, trk, hist: [], ev: ev.length ? ev : [
    { id: "S1", t: "一手披露", dir: "支持", pub: "示例公司", title: "2026 三季报", dd: "2026-11-05", loc: "第 4 页", val: "经营现金流 160" },
    { id: "S2", t: "一手披露", dir: "反证", pub: "示例客户", title: "年度采购说明", dd: "2026-10-12", loc: "第 9 页", val: "自研比例 15%", resp: "占比仍低，盯住年报" }],
});
export const demoExport = () => ({
  k1: project({ name: "青禾算力", tk: "DEMOA", trk: [{ day: "2026-12-28", what: "看第四季度预付款", trig: "预付款环比下降", act: "重算情景" }] }),
  k2: project({ name: "白塔软件", tk: "DEMOB", f: { price: 78, pd: "2026-12-02" } }),
  k3: project({ name: "南浦生物", tk: "DEMOC", a: { "cash-1": "n" }, f: { ocf2: -80, cap2: 20, ni2: 60 } }),
  k4: project({ name: "云岫消费", tk: "DEMOD", a: { "moat-0": "n" } }),
});
export const demoPortfolio = () => ({ base: "USD", cash: 20000, positions: [
  { id: "DEMOA", name: "青禾算力", value: 26000, themes: ["算力"] }, { id: "DEMOC", name: "南浦生物", value: 9000, themes: ["医药"] },
  { id: "DEMOD", name: "云岫消费", value: 12000, themes: ["消费"] }, { id: "DEMOE", name: "星港芯片", value: 24000, themes: ["算力", "半导体"] }] });

export function demoJournal() {
  const NAMES = { k1: "青禾算力", k2: "白塔软件", k3: "南浦生物", k4: "云岫消费", k5: "松果咖啡", k6: "蓝鲸零售" };
  const J = (company, verdict, claim, confidence, extra = {}) => ({ type: "judgment", company, name: NAMES[company], verdict, claim, confidence, kill: ["关键假设连续两季不成立"], reviewAt: "2026-11-30", emotion: "平静", ...extra });
  const steps = [
    ["2026-07-02", J("k1", "观察", "三季度自由现金流为正", 0.7)],
    ["2026-07-20", J("k4", "降低优先级", "毛利率守不住", 0.8, { decidedBy: { id: "moat", title: "一个词说不出护城河就算没有" }, tags: ["靠促销增长"] })],
    ["2026-08-03", J("k2", "优先研究", "续费率高于九成", 0.85, { emotion: "怕错过", broke: [{ id: "odds", title: "赔率要高于 2∶1" }] })],
    ["2026-08-18", J("k5", "降低优先级", "新店回本超过三年", 0.75, { decidedBy: { id: "moat", title: "一个词说不出护城河就算没有" }, tags: ["靠促销增长"] })],
    ["2026-09-09", J("k3", "优先研究", "新药年内获批", 0.8, { emotion: "怕错过", broke: [{ id: "cash", title: "现金流不转正不碰" }] })],
    ["2026-09-28", J("k6", "降低优先级", "复购率继续下滑", 0.7, { decidedBy: { id: "moat", title: "一个词说不出护城河就算没有" }, tags: ["靠促销增长"] })],
    ["2026-10-15", J("k1", "优先研究", "第四季度预付款继续增加", 0.7, { supersedes: "J-0001", reviewAt: "2026-12-20", basis: ["S1"] })],
    ["2026-11-29", { type: "outcome", ref: "J-0003", result: "错", note: "续费率只有八成二" }],
    ["2026-12-01", { type: "outcome", ref: "J-0002", result: "对", note: "毛利率降了三个点" }],
  ];
  return steps.reduce((log, [d, e]) => append(log, e, `${d}T09:00:00.000Z`), []);
}
export const TODAY = "2026-12-30";
