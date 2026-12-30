// 分镜与事实闸门。分镜格式沿用 hengyan.storyboard/1，多了 visual（画面数据）和 calc（算出来的数怎么来的）。
//  - 画面上出现的每个字都会自动写进 on_screen_text，合规检查看得到画面，不只看旁白。
//  - 旁白和画面里的每个数字，要么在引用的证据原文里，要么有 calc 写明算式，而且程序重算一遍要对得上。
//  - 引用私密证据、没有免责语、没有研究截止日、出现买卖指令，都不出片。
import { RED_LINE } from "../investor/context.mjs";
import { isDay } from "../core/dates.mjs";

export const DISCLAIMER = "仅为研究记录，不构成投资建议";
export const KINDS = ["balance", "statement", "waterfall", "bars", "gauges", "rules", "verdict", "end"];
const VERDICT_WORDS = ["优先研究", "观察", "降低优先级"];
const DATE = /\d{4}\s*年(?:\s*\d{1,2}\s*月)?(?:\s*\d{1,2}\s*日)?|\d{4}-\d{2}-\d{2}|\d{1,2}\s*月\s*\d{1,2}\s*日|\bFY\d{2,4}(?:Q[1-4]|H[12])?\b|\b(?:19|20)\d{2}\b(?!\s*(?:亿|万|%))|\bQ[1-4]\b/gi;
const NUM = /[-+−]?\d[\d,]*(?:\.\d+)?\s*%?/g;
const tidy = (s) => s.replace(/[\s,+]/g, "").replace("−", "-");

// 画面数据里所有会显示出来的字
export function screenText(v) {
  const out = [], skip = new Set(["kind", "cue", "status", "min", "max", "at", "strike", ...(v?.kind === "gauges" ? ["value"] : [])]); // 仪表的 value 只决定指针位置，不显示
  const fmt = (x) => String(x);
  (function walk(x, k) { if (skip.has(k)) return; if (typeof x === "string") out.push(x); else if (typeof x === "number") out.push(fmt(x)); else if (Array.isArray(x)) x.forEach((y) => walk(y)); else if (x && typeof x === "object") Object.entries(x).forEach(([kk, y]) => walk(y, kk)); })(v);
  return out.join(" ");
}
export const normalize = (sb) => ({ ...sb, contract: "hengyan.storyboard/1", disclaimer: sb.disclaimer ?? DISCLAIMER, shots: sb.shots.map((s) => ({ evidence_ids: [], ...s, on_screen_text: screenText(s.visual) })) });

// 四则运算，不用 eval。只认数字、+ - * / 和括号
export function calculate(expr) {
  const tk = expr.match(/\d+(?:\.\d+)?|[()+\-*/]|\S/g) ?? []; let i = 0;
  const bad = () => { throw new Error(`算式看不懂：${expr}`); };
  const atom = () => { const t = tk[i++]; if (t === "(") { const v = add(); if (tk[i++] !== ")") bad(); return v; } if (t === "-") return -atom(); if (!/^\d/.test(t ?? "")) bad(); return Number(t); };
  const mul = () => { let v = atom(); while (tk[i] === "*" || tk[i] === "/") { const op = tk[i++], r = atom(); if (op === "/" && r === 0) throw new Error(`算式除以 0：${expr}`); v = op === "*" ? v * r : v / r; } return v; };
  const add = () => { let v = mul(); while (tk[i] === "+" || tk[i] === "-") { const op = tk[i++], r = mul(); v = op === "+" ? v + r : v - r; } return v; };
  const v = add(); if (i !== tk.length) bad(); return v;
}
const decimals = (s) => (s.replace("%", "").split(".")[1] ?? "").length;
const same = (shown, v) => { const pct = shown.endsWith("%"), d = decimals(shown); return Math.abs(Number(shown.replace("%", ""))).toFixed(d) === Math.abs(pct ? v * 100 : v).toFixed(d); };

export function lint(storyboard, evidence) {
  const sb = normalize(storyboard), errors = [], warnings = [], ev = new Map();
  for (const e of evidence?.evidence ?? []) { ev.set(e.id, e); ev.set(`${e.id}@${e.version}`, e); }
  if (!isDay(sb.data_as_of)) errors.push("没写研究截止日（data_as_of）");
  if (!sb.disclaimer.includes("不构成投资建议")) errors.push("免责语要包含“不构成投资建议”");
  if (!sb.shots.length) errors.push("没有镜头");
  const last = sb.shots.at(-1);
  if (last && (last.visual?.kind !== "end" || !last.on_screen_text.includes(DISCLAIMER) || !last.on_screen_text.includes(sb.data_as_of))) errors.push(`片尾要固定写“${DISCLAIMER}”和研究截止日`);
  if (new Set(sb.shots.map((s) => s.id)).size !== sb.shots.length) errors.push("镜头编号重复");
  for (const s of sb.shots) {
    const tag = `镜头 ${s.id}`, bad = (m) => errors.push(`${tag}：${m}`);
    if (!KINDS.includes(s.visual?.kind)) { bad(`不认识的画面类型 ${s.visual?.kind}`); continue; }
    if (!s.narration?.trim()) bad("没有旁白");
    const all = `${s.narration} ${s.on_screen_text}`;
    if (RED_LINE.test(all)) bad(`出现“${all.match(RED_LINE)[0]}”，属于买卖建议或收益承诺`);
    if (s.visual.kind === "verdict" && !VERDICT_WORDS.includes(s.visual.word)) bad(`结论只能是：${VERDICT_WORDS.join("、")}`);
    if (/[一二三四五六七八九]成(?![为立熟长果本])/.test(all)) warnings.push(`${tag}：用了“几成”这种约数，写成数字更好核对`);
    for (const g of s.visual.kind === "gauges" ? s.visual.items : []) if (Math.abs(parseFloat(tidy(g.show)) - g.value) > 0.5) bad(`指针画在 ${g.value}，写的却是 ${g.show}`);
    if (s.visual.kind === "waterfall") { const t = s.visual.steps.reduce((a, x) => a + x.value, 0); if (Math.abs(t - s.visual.total.value) > 0.051) bad(`几步加起来是 ${t.toFixed(1)}，合计写的是 ${s.visual.total.value}`); }
    const cited = [];
    for (const id of s.evidence_ids) { const e = ev.get(id); if (!e) bad(`证据 ${id} 不存在`); else if (e.visibility !== "public") bad(`证据 ${id} 不是公开的，不能进视频`); else cited.push(e); }
    const source = cited.map((e) => `${e.title ?? ""} ${e.quote ?? ""} ${e.locator ?? ""}`).join(" "), known = new Set([...source.replace(DATE, " ").matchAll(NUM)].map((m) => tidy(m[0]).replace("-", "")));
    const calc = new Map();
    for (const c of s.calc ?? []) {
      try {
        const inputs = c.expr.match(/\d+(?:\.\d+)?/g) ?? [], lost = inputs.filter((x) => !known.has(x) && !known.has(`${x}%`) && x !== "1" && x !== "100");
        if (lost.length) bad(`算式 ${c.expr} 里的 ${lost.join("、")} 在证据里找不到`);
        else if (!same(tidy(c.show), calculate(c.expr))) bad(`写的是 ${c.show}，按 ${c.expr} 重算是 ${Number(calculate(c.expr).toFixed(4))}`);
        else calc.set(tidy(c.show).replace("-", ""), c.expr);
      } catch (e) { bad(e.message); }
    }
    const free = new Set((s.not_data ?? []).map((x) => tidy(String(x)))); // “200 周均线”这类指标名里的数
    for (const m of all.replace(DATE, " ").matchAll(NUM)) { const x = tidy(m[0]).replace("-", ""); if (!known.has(x) && !calc.has(x) && !free.has(x)) bad(`数字 ${m[0].trim()} 在引用的证据里找不到，也没有写算式`); }
  }
  return { ok: !errors.length, errors: [...new Set(errors)], warnings: [...new Set(warnings)], storyboard: sb };
}
