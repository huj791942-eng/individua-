// 判断日志：只增不改。每条都记“当时怎么想、多大把握、什么出现就认错、哪天回头看”。
//  - 改主意 = 新写一条并注明取代哪条；旧的留着。
//  - 每条带前一条的指纹，中间被改过或删过，verify 会指出是哪一条。
//  - 记录时间由系统给，不能倒填；补记以前的想法会打上“补记”，不参与准确率统计（否则就是事后诸葛）。
import { sha256, canonical } from "../core/hash.mjs";
import { isDay, dayOf } from "../core/dates.mjs";
import { VERDICTS } from "./profile.mjs";

export const STATUS = ["有效", "已验证", "被取代", "失效"];
export const RESULTS = ["对", "错", "说不清"];
export const EMOTIONS = ["平静", "怕错过", "着急回本", "跟风", "舍不得认错"];
const fail = (m) => { throw new Error(m); };
const print = ({ hash, ...e }) => sha256(canonical(e));

const CHECK = {
  judgment(e, log) {
    if (!e.company) fail("要写是哪家公司");
    if (!VERDICTS.includes(e.verdict)) fail(`结论只能是：${VERDICTS.join("、")}`);
    if (!e.claim?.trim()) fail("要写一句能被证明对错的判断");
    if (!(e.confidence > 0 && e.confidence < 1)) fail("把握要在 0 到 1 之间，不能是百分之百或零");
    if (!e.kill?.length || e.kill.some((k) => !String(k).trim())) fail("要写证伪条件：出现什么就认错");
    if (!isDay(e.reviewAt) || e.reviewAt <= dayOf(e.at)) fail("要写一个以后的复核日期");
    if (e.emotion && !EMOTIONS.includes(e.emotion)) fail(`心情只能选：${EMOTIONS.join("、")}`);
    if (e.supersedes) {
      const old = replay(log, e.at).get(e.supersedes);
      if (!old) fail(`找不到要取代的判断 ${e.supersedes}`);
      if (old.company !== e.company) fail("只能取代同一家公司的判断");
      if (["被取代", "失效"].includes(old.status)) fail(`${e.supersedes} 已经${old.status}`);
    }
  },
  status(e, log) { need(e, log); if (!STATUS.includes(e.status) || e.status === "被取代") fail("状态只能改成：有效、已验证、失效（取代请新写一条判断）"); if (!e.reason?.trim()) fail("改状态要写原因"); },
  outcome(e, log) { need(e, log); if (!RESULTS.includes(e.result)) fail(`结果只能是：${RESULTS.join("、")}`); },
  review(e, log) { need(e, log); if (!e.note?.trim()) fail("复核要写看到了什么"); if (e.reviewAt && (!isDay(e.reviewAt) || e.reviewAt <= dayOf(e.at))) fail("下次复核要是以后的日期"); },
  action(e) { if (!e.company || !["新建", "增加", "减少", "清空"].includes(e.side)) fail("要写公司和动作（新建、增加、减少、清空）"); },
};
const need = (e, log) => { if (!log.some((x) => x.type === "judgment" && x.id === e.ref)) fail(`找不到判断 ${e.ref}`); };

export function append(log, event, now = new Date().toISOString()) {
  const last = log.at(-1);
  if (!CHECK[event.type]) fail(`不认识的记录类型 ${event.type}`);
  if (event.at || event.id || event.hash || event.prev) fail("编号、记录时间和指纹由系统填写");
  if (last && !(Date.parse(now) >= Date.parse(last.at))) fail("记录时间早于上一条，日志不能倒填");
  const { about, ...rest } = event;
  if (about && (!isDay(about) || about > dayOf(now))) fail("补记的日期不对");
  const e = { ...structuredClone(rest), id: `J-${String(log.length + 1).padStart(4, "0")}`, at: now, prev: last?.hash ?? null,
    ...(about && about < dayOf(now) ? { about, backfilled: true } : {}) };
  CHECK[e.type](e, log);
  return Object.freeze([...log, Object.freeze({ ...e, hash: print(e) })]);
}

export function verify(log) {
  for (let i = 0; i < log.length; i++) {
    const e = log[i];
    if (e.prev !== (log[i - 1]?.hash ?? null) || print(e) !== e.hash) return { ok: false, at: e.id ?? `第 ${i + 1} 条`, reason: "内容或顺序跟写入时不一样" };
  }
  return { ok: true, count: log.length, head: log.at(-1)?.hash ?? null };
}

// 回到某一天：只用那天之前已经写下的记录，还原当时的看法
export function replay(log, at = "9999") {
  // 只给日期时，按写下那一刻当地的日期算（记录时间自带时区）；给到时分秒就按绝对时间算
  const day = dayOf(at), later = at === "9999" ? () => false : String(at).length === 10 ? (e) => dayOf(e.at) > day : (e) => Date.parse(e.at) > Date.parse(at), m = new Map();
  for (const e of log) {
    if (later(e)) break;
    if (e.type === "judgment") {
      m.set(e.id, { ...e, status: "有效", statusAt: dayOf(e.at), outcome: null, reviews: [] });
      if (e.supersedes) Object.assign(m.get(e.supersedes), { status: "被取代", statusAt: dayOf(e.at), supersededBy: e.id });
    } else if (e.ref) {
      const j = m.get(e.ref);
      if (e.type === "status") Object.assign(j, { status: e.status, statusAt: dayOf(e.at), statusReason: e.reason });
      if (e.type === "outcome") { j.outcome = { result: e.result, at: dayOf(e.at), note: e.note ?? "" }; if (j.status === "有效") Object.assign(j, { status: e.result === "对" ? "已验证" : e.result === "错" ? "失效" : "有效", statusAt: dayOf(e.at), statusReason: e.note ?? "" }); }
      if (e.type === "review") { j.reviews.push({ at: dayOf(e.at), note: e.note }); if (e.reviewAt) j.reviewAt = e.reviewAt; }
    }
  }
  for (const j of m.values()) j.overdue = j.status === "有效" && j.reviewAt < day;
  return m;
}

// 新研究能用哪些旧判断（AT-12）：一律标成“历史判断”；失效和被取代的不进来，但说明为什么没用
export function forNewResearch(log, { company = null, at }) {
  const include = [], excluded = [];
  for (const j of replay(log, at).values()) {
    if (company && j.company !== company) continue;
    if (["失效", "被取代"].includes(j.status)) excluded.push({ id: j.id, why: `${j.statusAt} 起${j.status}${j.statusReason ? `：${j.statusReason}` : j.supersededBy ? `（见 ${j.supersededBy}）` : ""}` });
    else include.push({ id: j.id, label: `历史判断（${j.about ?? dayOf(j.at)}，${j.status}${j.overdue ? "，已过复核期" : ""}${j.backfilled ? "，补记" : ""}）`, company: j.company, verdict: j.verdict, claim: j.claim, confidence: j.confidence, kill: j.kill });
  }
  return { include, excluded };
}
export const latestFor = (log, company, at) => [...replay(log, at).values()].filter((j) => j.company === company && !["失效", "被取代"].includes(j.status)).at(-1) ?? null;
