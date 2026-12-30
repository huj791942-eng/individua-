// 指令解析（第二道防线）。解析结果只能让限制更严；真正的边界是 gate.mjs 的默认拒绝。
// 规则来自验收工具包的 policy_rules.json，内容未改；这里用 JSON 模块导入，Node 22+ 和打包后的网页都能用，不需要读文件。
import R from "./policy_rules.json" with { type: "json" };
export const HARD = ["no_cost", "no_egress", "no_network", "no_model"];
export const FORBID = {
  no_cost: ["model", "paid"], no_model: ["model", "paid"], no_egress: ["model", "paid", "egress_private"],
  no_network: ["model", "paid", "egress_private", "fetch_public"], no_private_egress: ["egress_private"],
  no_private_read: ["read_private"], no_publish: ["publish"],
};
const rx = (p) => new RegExp(p, "g");
const list = (a) => a.map(rx);
const map = (o) => Object.entries(o).map(([k, v]) => [k, list(v)]);
const C = { neutral: list(R.neutral), describe: list(R.describe), third: rx(R.third_party), targets: map(R.targets), soft: map(R.soft),
  standalone: map(R.standalone), permit: map(R.permit), strong: list(R.ask_strong), weak: list(R.ask_weak), topic: list(R.ask_topic) };
const hit = (re, s) => { re.lastIndex = 0; return re.test(s); };
const any = (res, s) => res.some((r) => hit(r, s));
const chars = [...R.t2s], T2S = new Map();
for (let i = 0; i < chars.length; i += 2) T2S.set(chars[i], chars[i + 1]);

export function normalize(text) {
  return [...String(text).normalize("NFKC").replace(/[’‘]/g, "'").toLowerCase()].map((c) => T2S.get(c) ?? c).join("");
}
export function parsePolicy(text) {
  const low = normalize(text), flags = new Set(), matches = [];
  let ambiguous = false, conflict = false;
  const strip = (s) => C.neutral.reduce((x, n) => x.replace(n, "□"), s);
  for (const raw of low.split(new RegExp(R.split))) {
    if (raw === undefined) continue;
    const clause = strip(raw.trim());
    if (!clause) continue;
    const banned = new Set([...flags].flatMap((f) => FORBID[f]));
    if (C.permit.some(([k, ps]) => banned.has(k) && any(ps, clause))) conflict = true;
    const found = new Set(C.standalone.filter(([, ps]) => any(ps, clause)).map(([f]) => f));
    if (!any(C.describe, clause)) {
      const t = C.targets.filter(([, ps]) => any(ps, clause)).map(([f]) => f);
      if (t.length && hit(C.third, clause)) ambiguous = true; else t.forEach((f) => found.add(f));
      C.soft.filter(([, ps]) => any(ps, clause)).forEach(([f]) => found.add(f));
    }
    if (found.size) matches.push({ clause: raw.trim(), flags: [...found].sort() });
    found.forEach((f) => flags.add(f));
  }
  const ask = any(C.strong, low) || (any(C.weak, low) && any(C.topic, strip(low)));
  const hard = HARD.some((f) => flags.has(f));
  const decision = conflict ? "ask" : hard ? "block" : ask || ambiguous ? "ask" : "allow";
  return { flags: [...flags].sort(), decision, matches, model_calls: 0 };
}
