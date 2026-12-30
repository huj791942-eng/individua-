// 投资者画像：系统“懂你”的那一份底稿。
//  - 每条规则都要有出处。你亲口说的（said）立即生效；系统从行为里猜的（inferred）只能是“待确认”，你点头之前不影响任何结论。
//  - 改规则不覆盖旧规则：旧的退役、新的接上，能查到任何一天生效的是哪一版。
import { isDay } from "../core/dates.mjs";

export const LEVELS = { veto: "一票否决", gate: "过不了就等", preference: "偏好提醒" };
export const VERDICTS = ["优先研究", "观察", "降低优先级"];
const CHECKS = ["answer", "metric", "section", "quality", "fresh", "present", "evidence", "position_max", "theme_max", "manual"];

function checkRule(r) {
  const bad = (m) => { throw new Error(`规则 ${r?.id ?? "?"}：${m}`); };
  if (!r?.id || !r.title) bad("要有编号和名称");
  if (!LEVELS[r.level]) bad(`级别要是 ${Object.keys(LEVELS).join(" / ")}`);
  if (!["said", "inferred"].includes(r.origin)) bad("要写明是你说的（said）还是系统推断的（inferred）");
  if (!r.source?.quote || !r.source?.where) bad("要有原话和出处");
  if (!CHECKS.includes(r.check?.type)) bad(`不认识的检查方式 ${r.check?.type}`);
  if (r.onFail && !VERDICTS.slice(1).includes(r.onFail)) bad("没过时的结论只能是“观察”或“降低优先级”");
  if (!isDay(r.since)) bad("要写生效日期");
  return r;
}

export function createProfile({ name = "", rules = [], voice = {}, circle = {}, at }) {
  const ids = new Set();
  const list = rules.map((r) => {
    const x = checkRule({ since: at, until: null, ...r, status: r.origin === "inferred" ? "pending" : "active" });
    if (ids.has(x.id)) throw new Error(`规则编号重复：${x.id}`);
    ids.add(x.id);
    return Object.freeze(x);
  });
  return Object.freeze({ contract: "hengyan.profile/1", name, version: 1, voice, circle, rules: Object.freeze(list), changes: Object.freeze([{ at, what: "建立画像", by: "你" }]) });
}
const bump = (p, rules, change) => Object.freeze({ ...p, version: p.version + 1, rules: Object.freeze(rules), changes: Object.freeze([...p.changes, change]) });

// 系统提出的推断规则：只进待确认区
export function propose(p, rule, at) {
  if (p.rules.some((r) => r.id === rule.id)) return p; // 提过的（包括你拒绝过的）不再重复提
  return bump(p, [...p.rules, Object.freeze(checkRule({ until: null, ...rule, origin: "inferred", status: "pending", since: at }))], { at, what: `系统提议：${rule.title}`, by: "系统" });
}
// 只有你在界面上点了才算数
export function decide(p, id, { accept, source, at }) {
  if (source !== "ui") throw new Error("规则只能由你在界面上确认");
  const cur = p.rules.find((r) => r.id === id);
  if (cur?.status !== "pending") throw new Error(`没有待确认的规则 ${id}`);
  const next = accept ? { ...cur, status: "active", since: at, confirmedAt: at } : { ...cur, status: "rejected", until: at };
  return bump(p, p.rules.map((r) => (r.id === id ? Object.freeze(next) : r)), { at, what: `${accept ? "你确认了" : "你拒绝了"}：${cur.title}`, by: "你" });
}
// 改规则 = 旧的退役 + 新的接上
export function amend(p, id, patch, { source, at }) {
  if (source !== "ui") throw new Error("规则只能由你在界面上修改");
  const cur = p.rules.find((r) => r.id === id && r.status === "active");
  if (!cur) throw new Error(`没有生效中的规则 ${id}`);
  const root = id.split("@")[0], n = 1 + p.rules.filter((r) => r.id.split("@")[0] === root).length;
  const next = Object.freeze(checkRule({ ...cur, ...patch, id: `${root}@${n}`, status: "active", since: at, until: null, supersedes: id, source: patch.source ?? { quote: `你把“${cur.title}”改成了“${patch.title ?? cur.title}”`, where: "界面修改" } }));
  return bump(p, [...p.rules.map((r) => (r === cur ? Object.freeze({ ...r, status: "retired", until: at }) : r)), next], { at, what: `修改：${cur.title}`, by: "你" });
}
// 某一天生效的规则。用来判断“当时有没有违反自己的规则”，不拿后来的规则去怪以前的你
export const activeRules = (p, day) => p.rules.filter((r) => ["active", "retired"].includes(r.status) && r.since <= day && (!r.until || r.until > day));
export const pendingRules = (p) => p.rules.filter((r) => r.status === "pending");
