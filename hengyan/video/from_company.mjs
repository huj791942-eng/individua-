// 研究 → 分镜：把一家公司的底稿和规则对照结果，自动写成一条竖屏解读。
//  - 只用公开证据：一手披露并且有 https 链接的才算公开；其余一律按私密处理，数字不进视频。
//  - 数字要能在证据原文里找到，或写出算式；凑不齐的镜头直接不做，不拿估算补位。
//  - 视频里只说“我的规则”和三档结论，不提持仓、日志和仓位。
import { DISCLAIMER } from "./storyboard.mjs";

const isPublic = (e) => e.firstHand && /^https:\/\//.test(e.url);
export function publicEvidence(company, exportedAt) {
  return { contract: "hengyan.evidence/1", exported_at: exportedAt, evidence: company.evidence.map((e) => ({ id: e.id, version: 1, supersedes: null, title: e.title, tier: e.firstHand ? "A" : "C", publisher: e.publisher, url: e.url, published_at: e.disclosed, locator: e.locator, quote: e.value, visibility: isPublic(e) ? "public" : "private" })) };
}
const has = (e, n) => new RegExp(`(?<![\\d.])${String(Math.abs(n)).replace(".", "\\.")}(?![\\d.]*\\d)`).test(e.quote ?? "");
const round = (x) => Number(x.toFixed(1));

export function draftStoryboard({ company, advice, raw, evidence, brand = "衡研", unit = "" }) {
  const pub = evidence.evidence.filter((e) => e.visibility === "public"), cite = (...ns) => { const ids = ns.map((n) => pub.find((e) => has(e, n))?.id); return ids.includes(undefined) ? null : [...new Set(ids)]; };
  const f = (k) => { const v = raw?.f?.[k]; return v == null || String(v).trim() === "" ? null : Number(v); }, shots = [], skipped = [], add = (s) => shots.push({ id: `S${shots.length + 1}`, evidence_ids: [], ...s });
  const [o, c] = [f("ocf2"), f("cap2") == null ? null : Math.abs(f("cap2"))], ids = o != null && c != null ? cite(o, c) : null, unknownSay = { pass: "过了", fail: "没过", unknown: "还不知道" };
  const fcf = o != null && c != null ? round(o - c) : null, u = unit ? ` ${unit}` : "";
  add({ narration: `${company.name}，值不值得花时间研究？先看现金流。`, visual: { kind: "statement", lines: [{ text: company.name, cue: company.name }, { text: "先看现金流", cue: "先看现金流" }] } });
  if (ids) add({ narration: `最近十二个月，经营进账 ${o}${u}。资本开支花掉 ${c}${u}。${fcf >= 0 ? "剩下" : "倒贴"} ${Math.abs(fcf)}${u}。`, evidence_ids: ids, calc: [{ show: String(Math.abs(fcf)), expr: fcf >= 0 ? `${o}-${c}` : `${c}-${o}` }],
    visual: { kind: "waterfall", title: "钱进来，钱出去", unit, steps: [{ label: "经营现金流", value: o, cue: "经营进账" }, { label: "资本开支", value: -c, cue: "资本开支" }], total: { label: "自由现金流", value: fcf, cue: fcf >= 0 ? "剩下" : "倒贴" } } });
  else skipped.push("现金流：经营现金流和资本开支没有都写进公开证据");
  const shown = advice.results.filter((r) => r.level !== "preference" && r.status !== "na").sort((a, b) => (a.level === "veto" ? 0 : 1) - (b.level === "veto" ? 0 : 1)).slice(0, 4);
  // 规则名里的数字（如“3∶1”“7 天”）是规则本身，不是公司数据
  const nums = shown.flatMap((r) => r.title.match(/\d+(?:\.\d+)?%?/g) ?? []);
  if (shown.length) add({ narration: `对照我自己的规则。${shown.map((r, i) => `第${"一二三四"[i]}条，${unknownSay[r.status]}。`).join("")}`, not_data: nums, visual: { kind: "rules", title: "对照我的规则", items: shown.map((r, i) => ({ text: r.title, status: r.status, cue: `第${"一二三四"[i]}条` })) } });
  const wait = advice.results.filter((r) => r.level !== "preference" && ["fail", "unknown"].includes(r.status)).slice(0, 2);
  add({ narration: `结论是，${advice.verdict}。${wait.length ? `还差${["", "一", "两"][wait.length]}条。` : "下决定前，再看一遍原始材料。"}`, not_data: wait.flatMap((r) => r.title.match(/\d+(?:\.\d+)?%?/g) ?? []), visual: { kind: "verdict", word: advice.verdict, cue: advice.verdict, until: wait.length ? wait.map((r) => ({ text: r.title, cue: "还差" })) : [{ text: "再看一遍原始材料", cue: "下决定前" }] } });
  add({ narration: "仅为研究记录，不构成投资建议。", visual: { kind: "end", disclaimer: DISCLAIMER, asof: `研究截止日 ${company.asOf ?? "缺"}`, note: pub.length ? `来源：${[...new Set(pub.map((e) => e.publisher))].slice(0, 2).join("、")}` : "" } });
  return { storyboard: { contract: "hengyan.storyboard/1", title: `${company.name}：${advice.verdict}`, subject: company.name, badge: "", brand, data_as_of: company.asOf, disclaimer: DISCLAIMER, voice: { sid: 58, speed: 1.05 }, shots }, skipped };
}
