// 私人投资经理：把画像、日志、组合和公司底稿放在一起，回答三件事——
//  今天该管什么；这家公司按“你的”规则是什么结论、凭哪一条；还差哪一个问题就能定。
// 只给三档结论，不下单，不给目标价。每句话都能点回你的原话或记录编号。
import { checkRules, verdictOf } from "./rules.mjs";
import { analyse, breaches } from "./portfolio.mjs";
import { latestFor, replay, forNewResearch } from "./journal.mjs";
import { reflect } from "./mirror.mjs";
import { activeRules, pendingRules } from "./profile.mjs";
import { openNodes, priceAge } from "./company.mjs";
import { daysBetween, addDays } from "../core/dates.mjs";

export function advise({ profile, company, log = [], portfolio = null, today }) {
  const results = checkRules({ profile, company, portfolio, today }), v = verdictOf(results);
  const reminders = results.filter((r) => r.level === "preference" && r.status === "fail");
  const past = latestFor(log, company.id, today), history = forNewResearch(log, { company: company.id, at: today });
  // 假如你点头确认了系统的推断，结论会不会变
  const pending = checkRules({ profile, company, portfolio, today, include: "pending" }), withPending = verdictOf([...results, ...pending]);
  const tension = [];
  if (past && past.verdict !== v.verdict) tension.push({ kind: "跟上次不一样", say: `${past.at.slice(0, 10)} 你写的是“${past.verdict}”，现在按规则是“${v.verdict}”。是事实变了，还是标准松了？`, ref: past.id });
  const holding = portfolio?.weights.find((x) => x.id === company.id || (company.ticker && x.id === company.ticker));
  if (holding && v.verdict === "降低优先级") tension.push({ kind: "手里还拿着", say: `你持有它${holding.weight == null ? "" : `（${holding.weight.toFixed(1)}%）`}，但它没过你的“${v.decidedBy.title}”。如果今天没有持仓，你还会从头研究它吗？`, ref: v.decidedBy.id });
  for (const n of openNodes(company).filter((n) => n.day <= today)) tension.push({ kind: "验证节点到期", say: `${n.day}：${n.what}${n.trigger ? `。你说过的触发条件是“${n.trigger}”` : ""}`, ref: n.day });
  return {
    contract: "hengyan.advice/1", company: { id: company.id, name: company.name, ticker: company.ticker, asOf: company.asOf }, today, profileVersion: profile.version,
    verdict: v.verdict, why: explain(v, reminders), decidedBy: v.decidedBy, results, reminders, tension, history,
    change: [...v.fails, ...v.unknown].filter((r) => r.need).map((r) => ({ rule: r.id, title: r.title, need: r.need, status: r.status })),
    question: nextQuestion(v, company, reminders), ifConfirmed: withPending.verdict !== v.verdict ? { verdict: withPending.verdict, rules: pending.filter((r) => r.status !== "pass").map((r) => r.title) } : null,
    draft: { company: company.id, verdict: v.verdict, broke: [], decidedBy: v.decidedBy ? { id: v.decidedBy.id, title: v.decidedBy.title } : null, kill: company.texts.kill ? [company.texts.kill] : [], basis: company.evidence.map((e) => e.id), claim: company.texts.question },
  };
}
function explain(v, reminders) {
  if (v.verdict === "优先研究" && reminders.length) return `过线规则都过了，但你给自己的提醒有 ${reminders.length} 条没过：${reminders.map((r) => `“${r.title}”`).join("、")}。`;
  if (v.verdict === "优先研究") return "你定的规则全部过线。下决定前，你自己再看一遍原始材料。";
  if (!v.decidedBy) return "你还没定过线规则，先写两三条再来。";
  const d = v.decidedBy, tail = v.verdict === "观察" && d.status === "unknown" ? `这条还不知道：${d.detail}。` : `${d.detail}。`;
  return `${d.level === "veto" ? "你的一票否决" : "你的过线规则"}“${d.title}”：${tail}`;
}
// 只问一个问题：先问能翻盘的。一票否决里的未知 > 过线规则里的未知 > 没过但能改变的
function nextQuestion(v, c, reminders) {
  if (v.verdict === "降低优先级") return { ask: `要让你改主意，“${v.decidedBy.title}”得变成什么样？写不出来，就把它从清单上拿掉。`, rule: v.decidedBy.id };
  const u = v.unknown.find((r) => r.level === "veto") ?? (v.fails.length ? null : v.unknown[0]);
  if (u) return { ask: `${u.need ?? u.detail}。这一条定不下来，别的都不用看。`, rule: u.id };
  if (v.fails[0]) return { ask: `${v.fails[0].need ?? v.fails[0].detail}。你愿意等吗，等到哪天？`, rule: v.fails[0].id };
  if (!c.texts.kill) return { ask: "出现什么你就认错？先写下来。", rule: null };
  return { ask: reminders[0] ? `${reminders[0].detail}。这次为什么例外？` : "如果一年后亏了一半，最可能是因为什么？", rule: reminders[0]?.id ?? null };
}
// 你要写的结论如果跟规则不一致，会记下破了哪几条；不拦你，但会留痕
export function brokenRules(advice, verdict) {
  const rank = { 降低优先级: 0, 观察: 1, 优先研究: 2 };
  return rank[verdict] > rank[advice.verdict] ? advice.results.filter((r) => r.level !== "preference" && ["fail", "unknown"].includes(r.status)).map((r) => ({ id: r.id, title: r.title, status: r.status })) : [];
}

// 每天打开先看这个：最多三件事，按“不处理会出什么事”排序，其余收起来
export function brief({ profile, companies = [], log = [], portfolio: input = null, today, max = 3 }) {
  const portfolio = input ? analyse(input) : null, cards = companies.map((company) => advise({ profile, company, log, portfolio, today })), items = [];
  const add = (rank, kind, title, say, ref, go) => items.push({ rank, kind, title, say, ref, go });
  const name = (id) => companies.find((c) => c.id === id || c.ticker === id)?.name ?? id;
  for (const a of cards) for (const t of a.tension) add({ 手里还拿着: 95, 验证节点到期: 90, 跟上次不一样: 60 }[t.kind], t.kind, a.company.name, t.say, t.ref, { page: "company", id: a.company.id });
  const label = (j) => j.name ?? name(j.company), late = [...replay(log, today).values()].filter((x) => x.overdue).sort((x, y) => x.reviewAt.localeCompare(y.reviewAt));
  if (late[0]) add(85, "判断该复核了", late.length > 1 ? `${label(late[0])}等 ${late.length} 条` : label(late[0]), `${late[0].at.slice(0, 10)} 你判断${label(late[0])}“${late[0].claim}”，说好 ${late[0].reviewAt} 回头看。当时写的认错条件：${late[0].kill.join("；")}${late.length > 1 ? `。还有：${late.slice(1).map(label).join("、")}` : ""}`, late[0].id, { page: "journal", id: late[0].id });
  if (portfolio) {
    const over = breaches(portfolio, activeRules(profile, today));
    if (over[0]) add(80, "超过你自己的上限", over.length > 1 ? `${over.length} 处` : over[0].title, `${over.map((b) => b.what).join("；")}。你的原话：${[...new Set(over.map((b) => `“${b.quote}”`))].join("")}`, over[0].rule, { page: "portfolio" });
    if (!portfolio.complete) add(30, "持仓缺数据", "组合", portfolio.missing.map((m) => `${m.id} ${m.why}`).join("；"), null, { page: "portfolio" });
  }
  const staleRule = activeRules(profile, today).find((r) => r.check.type === "fresh");
  if (staleRule) { const old = companies.filter((c) => priceAge(c, today) > staleRule.check.maxDays); if (old.length) add(50, "价格过期", old.length === 1 ? old[0].name : `${old.length} 家公司`, `${old.map((c) => c.name).join("、")}的价格超过 ${staleRule.check.maxDays} 天没更新，赔率和回报都不能用。`, staleRule.id, { page: "company", id: old[0].id }); }
  const mirror = reflect({ log, today });
  if (mirror.findings[0]?.enough) add(45, "照镜子", mirror.findings[0].kind, mirror.findings[0].say, mirror.findings[0].ids[0], { page: "mirror" });
  const p = pendingRules(profile)[0];
  if (p) add(40, "我猜对了吗", p.title, `${p.source.quote}（${p.source.where}）。确认了才会生效。`, p.id, { page: "rules", id: p.id });
  for (const c of companies) { const n = openNodes(c).find((x) => x.day > today && x.day <= addDays(today, 14)); if (n) add(35, "两周内要看", c.name, `${n.day}：${n.what}`, n.day, { page: "company", id: c.id }); }
  items.sort((a, b) => b.rank - a.rank);
  return { contract: "hengyan.brief/1", today, top: items.slice(0, max), rest: items.slice(max), cards, portfolio, mirror, quiet: !items.length };
}
