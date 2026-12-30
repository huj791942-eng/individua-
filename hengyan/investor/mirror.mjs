// 照镜子：拿你说过的规则，对照你真正做过的事。每条发现都带样本数和记录编号，能点回原文。
// 样本少就只列事实、不下结论；猜出来的偏好只会变成“待确认”的提议，不会自动改你的规则。
import { replay, EMOTIONS } from "./journal.mjs";
import { dayOf, daysBetween } from "../core/dates.mjs";

const MIN = { calibration: 10, bin: 5, emotion: 5, pattern: 3 };
const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;

// 准确率：说七成把握的事，是不是真有七成发生。补记的、说不清的不算
export function calibration(log, today) {
  const done = [...replay(log, today).values()].filter((j) => j.outcome && j.outcome.result !== "说不清" && !j.backfilled).map((j) => ({ id: j.id, p: j.confidence, hit: j.outcome.result === "对" ? 1 : 0, emotion: j.emotion ?? null }));
  if (!done.length) return { n: 0, brier: null, enough: false, bins: [], say: "还没有判断出结果，先积累。" };
  const brier = avg(done.map((x) => (x.p - x.hit) ** 2)), said = avg(done.map((x) => x.p)), got = avg(done.map((x) => x.hit));
  const bins = [[0, 0.6, "六成以下"], [0.6, 0.75, "六成到七成五"], [0.75, 0.9, "七成五到九成"], [0.9, 1, "九成以上"]].map(([lo, hi, name]) => { const g = done.filter((x) => x.p >= lo && x.p < hi); return { name, n: g.length, said: g.length ? avg(g.map((x) => x.p)) : null, got: g.length ? avg(g.map((x) => x.hit)) : null, enough: g.length >= MIN.bin }; }).filter((b) => b.n);
  const enough = done.length >= MIN.calibration, gap = said - got, pc = (x) => `${Math.round(x * 100)}%`;
  const say = !enough ? `才 ${done.length} 条有结果，不到 ${MIN.calibration} 条，先不下结论。` : gap > 0.1 ? `你平均说 ${pc(said)} 的把握，实际对了 ${pc(got)}：偏自信。` : gap < -0.1 ? `你平均说 ${pc(said)} 的把握，实际对了 ${pc(got)}：偏保守。` : `你说的把握（${pc(said)}）和实际（${pc(got)}）差不多。`;
  return { n: done.length, brier, said, got, enough, bins, say, ids: done.map((x) => x.id), done };
}

export function reflect({ log, today }) {
  const all = [...replay(log, today).values()], findings = [], proposals = [];
  const add = (kind, say, ids, n, of, enough = true) => findings.push({ kind, say, ids, n, of, enough });

  // 1 说一套做一套：写判断时就已经违反了自己的规则（记录里带着当时的对照结果）
  const top = all.filter((j) => j.verdict === "优先研究"), broke = top.filter((j) => j.broke?.length);
  if (broke.length) {
    const by = new Map(); broke.forEach((j) => j.broke.forEach((b) => by.set(b.id, { title: b.title, ids: [...(by.get(b.id)?.ids ?? []), j.id] })));
    for (const { title, ids } of [...by.values()].sort((a, b) => b.ids.length - a.ids.length)) add("破例", `你定过“${title}”，但给“优先研究”的 ${top.length} 次里有 ${ids.length} 次没守。`, ids, ids.length, top.length, top.length >= MIN.pattern);
  }
  // 2 该回头看却没看
  const due = all.filter((j) => !j.backfilled && (j.overdue || j.reviews.length || j.outcome)), late = all.filter((j) => j.overdue);
  if (late.length) add("拖着没看", `${late.length} 条判断过了复核日还没回头看，最久的拖了 ${Math.max(...late.map((j) => daysBetween(j.reviewAt, today)))} 天。`, late.map((j) => j.id), late.length, due.length);
  // 3 认错慢：结果是“错”，离复核日拖了多久
  const wrong = all.filter((j) => j.outcome?.result === "错"), slow = wrong.filter((j) => daysBetween(j.reviewAt, j.outcome.at) > 30);
  if (slow.length) add("认错慢", `${wrong.length} 次看错里，有 ${slow.length} 次在复核日之后拖了一个月以上才承认。`, slow.map((j) => j.id), slow.length, wrong.length, wrong.length >= MIN.pattern);
  // 4 反复改口：30 天内同一家公司改结论，又没写新证据
  const flips = all.filter((j) => { const old = j.supersedes && all.find((x) => x.id === j.supersedes); return old && old.verdict !== j.verdict && daysBetween(dayOf(old.at), dayOf(j.at)) <= 30 && !(j.basis ?? []).some((b) => !(old.basis ?? []).includes(b)); });
  if (flips.length) add("反复改口", `有 ${flips.length} 次一个月内改了结论，却没有新证据。`, flips.map((j) => j.id), flips.length, all.filter((j) => j.supersedes).length);
  // 5 情绪的代价
  const cal = calibration(log, today), calm = (cal.done ?? []).filter((x) => x.emotion === "平静");
  for (const m of EMOTIONS.slice(1)) {
    const g = (cal.done ?? []).filter((x) => x.emotion === m);
    if (g.length < MIN.emotion || calm.length < MIN.emotion) continue;
    const a = avg(g.map((x) => x.hit)), b = avg(calm.map((x) => x.hit));
    if (b - a >= 0.2) {
      add("情绪代价", `“${m}”的时候你对了 ${Math.round(a * 100)}%，平静的时候是 ${Math.round(b * 100)}%。`, g.map((x) => x.id), g.length, cal.n);
      proposals.push({ id: `p-emotion-${EMOTIONS.indexOf(m)}`, title: `“${m}”的时候先放 48 小时再写结论`, level: "preference", check: { type: "manual", need: "今天是什么心情？" }, source: { quote: `“${m}”时写的 ${g.length} 条判断，准确率比平静时低 ${Math.round((b - a) * 100)} 个百分点`, where: `判断日志 ${g.map((x) => x.id).join("、")}` } });
    }
  }
  // 6 总在同一关放弃：可能是你没说出口的规则
  const gate = new Map(); all.filter((j) => j.verdict === "降低优先级" && j.decidedBy).forEach((j) => gate.set(j.decidedBy.title, [...(gate.get(j.decidedBy.title) ?? []), j.id]));
  for (const [title, ids] of [...gate].sort((a, b) => b[1].length - a[1].length).slice(0, 1)) if (ids.length >= MIN.pattern) add("真正的第一关", `你放弃的公司里，最常因为“${title}”（${ids.length} 次）。`, ids, ids.length, all.filter((j) => j.verdict === "降低优先级").length);
  // 7 从行为里猜偏好：同一个理由标签反复出现，但规则里没有
  const tags = new Map(); all.filter((j) => j.verdict === "降低优先级").forEach((j) => (j.tags ?? []).forEach((t) => tags.set(t, [...(tags.get(t) ?? []), j.id])));
  for (const [t, ids] of tags) if (ids.length >= MIN.pattern) proposals.push({ id: `p-tag-${t}`, title: `碰到“${t}”，默认降低优先级`, level: "preference", check: { type: "manual", need: `这家公司属于“${t}”吗？` }, source: { quote: `你连续 ${ids.length} 次因为“${t}”放弃`, where: `判断日志 ${ids.join("、")}` } });
  return { findings, proposals, calibration: cal };
}
