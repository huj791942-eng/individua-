// 期间清单（P0-2）：把“季报和年报都要”拆成逐个期间；collect 逐个取数，清单里每个期间都要有结论才算完成。
import { normalize } from "./policy.mjs";
const CN = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
const N = "[0-9]{1,2}|[一二两三四五六七八九十]", EN = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, eight: 8 };
const toN = (s) => (s == null || s === "" ? 1 : CN[s] ?? EN[s] ?? Number(s));
const add = ([y, m], k) => { const t = y * 12 + m - 1 + k; return [Math.floor(t / 12), (t % 12) + 1]; };
const ym = ([y, m]) => `${y}-${String(m).padStart(2, "0")}`;
export const typeOf = (f) => (/^TTM@/.test(f) ? "ttm" : /Q\d$/.test(f) ? "quarter" : /H\d$/.test(f) ? "half" : /M$/.test(f) ? "ytd" : "annual");

export function range(fiscal, endM) {
  const y = Number(fiscal.match(/FY(\d{4})/)[1]), k = Number((fiscal.match(/(?:Q|H|-)(\d)M?$/) ?? [])[1]);
  const s = endM === 12 ? [y, 1] : [y - 1, endM + 1];
  switch (typeOf(fiscal)) {
    case "annual": return [ym(s), ym([y, endM])];
    case "quarter": return [ym(add(s, 3 * k - 3)), ym(add(s, 3 * k - 1))];
    case "half": return [ym(add(s, 6 * k - 6)), ym(add(s, 6 * k - 1))];
    case "ytd": return [ym(s), ym(add(s, k - 1))];
    default: { const e = add(s, 3 * k - 1); return [ym(add(e, -11)), ym(e)]; }
  }
}
const backQ = (f, k) => { const [, y, q] = f.match(/FY(\d{4})Q(\d)/).map(Number); const t = y * 4 + q - 1 - k; return `FY${Math.floor(t / 4)}Q${(t % 4) + 1}`; };
const lastYear = (f) => f.replace(/FY(\d{4})/, (_, y) => `FY${y - 1}`);

// 记号表：先长后短。annual/quarter/... 可以继承前面或紧跟其后的年份
const TOK = [
  ["ttm", /ttm|滚动(?:四季|十二个?月|12 ?个?月)|(?:过去|近|最近)(?:十二|12) ?个月|(?:last|trailing) (?:twelve|12) months/g],
  ["relq", new RegExp(`(?:最近|近|过去)(${N})个?(?:单季|季度)|(?:last|past|latest) (\\d{1,2}|two|three|four|five|six|eight) quarters`, "g")],
  ["rely", new RegExp(`(?:最近|近|过去)(${N})(?:个|份)?(?:年报|财年|年度|年)(?:年?报)?|(?:last|past|latest) (\\d{1,2}|two|three|four|five) (?:fiscal )?years`, "g")],
  ["q0", /最近(?:一个|1个)?(?:季度|单季|季报)|最新(?:的|一期)?(?:季报|季度)|上(?:一|个|一个)季度?|(?:latest|last|most recent) (?:quarter|10-q)/g],
  ["y0", /最近(?:一年|一份年报|一个财年)|最新(?:的|一期)?年报|去年(?:全年|年报)?|上(?:一|个|一个)(?:财年|年度)|(?:latest|last|most recent) (?:fiscal year|full year|annual report|10-k|year)/g],
  ["ytd", /前(?:三|3)个?季度?|前(?:9|九)个?月|1 ?[-—~至到] ?9 ?月|九个月|9m|年初至今|ytd|year[- ]to[- ]date|累计/g],
  ["half1", /上半年|中报|半年报|h1|interim|first half/g], ["half2", /下半年|h2|second half/g],
  ["qrange", /q([1-4]) ?[-—~至到] ?q?([1-4])/g],
  ["q", /q([1-4])|第?([一二三四])季度?报?|第([1-4])季度?/g],
  ["qany", /季报|季度报告|10-q|quarterly report/g],
  ["yrange", /(20\d\d) ?年? ?(?:[-—~至到]|to) ?(20\d\d) ?年?/g],
  ["year", /(?:fy ?)?(20\d\d)(?: ?财年| ?年度?| ?fiscal year)?|今年|本年/g],
  ["annual", /年报|全年|年度|财年|annual(?: reports?)?|full[- ]year|fiscal year|10-k/g],
];
const NEGATED = /(?:不要|别|不看|不用|不含|not|exclude|without) ?$/;

export function parsePeriods(text, ctx) {
  const { fyEndMonth = 12, latestQuarter: lq, latestAnnual = null } = ctx;
  const la = latestAnnual ?? (lq ? (lq.endsWith("Q4") ? lq.slice(0, 6) : lastYear(lq).slice(0, 6)) : null);
  let s = normalize(text);
  const toks = [];
  for (const [k, re] of TOK) s = s.replace(re, (m, ...a) => {
    const at = a[a.length - 2], g = a.slice(0, -2).filter((x) => x !== undefined);
    toks.push({ k, at, end: at + m.length, g, m, neg: NEGATED.test(s.slice(0, at)) });
    return "\u0001".repeat(m.length);
  });
  toks.sort((a, b) => a.at - b.at);
  const years = toks.filter((t) => t.k === "year"), used = new Set(), out = [], bad = new Set();
  const Y = (t) => (/今年|本年/.test(t.m) ? Number((lq ?? la).slice(2, 6)) : Number(t.g[0]));
  const yearFor = (t) => {
    const prev = [...years].reverse().find((y) => y.end <= t.at), next = years.find((y) => y.at >= t.end);
    const pick = prev && t.at - prev.end <= 1 ? prev : next && next.at - t.end <= 5 && /^\s*(?:for |of |in )?\s*$/.test(s.slice(t.end, next.at)) ? next : prev;
    if (pick) used.add(pick);
    return pick ? Y(pick) : null;
  };
  const push = (t, f) => (t.neg ? bad.add(f) : out.push(f));
  const recent = (q) => { for (let i = 0; i < 4; i++) { const f = backQ(lq, i); if (f.endsWith(`Q${q}`)) return f; } };
  for (const t of toks) {
    if (t.k === "ttm") push(t, `TTM@${lq}`);
    else if (t.k === "relq") for (let i = toN(t.g[0]) - 1; i >= 0; i--) push(t, backQ(lq, i));
    else if (t.k === "rely") for (let i = toN(t.g[0]) - 1; i >= 0; i--) push(t, `FY${Number(la.slice(2)) - i}`);
    else if (t.k === "q0") push(t, lq);
    else if (t.k === "y0") push(t, la);
    else if (t.k === "yrange") for (let y = Number(t.g[0]); y <= Number(t.g[1]); y++) push(t, `FY${y}`);
    else if (t.k === "qrange") { const y = yearFor(t) ?? Number(lq.slice(2, 6)); for (let q = +t.g[0]; q <= +t.g[1]; q++) push(t, `FY${y}Q${q}`); }
    else if (t.k === "q") { const q = CN[t.g[0]] ?? Number(t.g[0]), y = yearFor(t); push(t, y ? `FY${y}Q${q}` : recent(q)); }
    else if (t.k === "ytd") { const y = yearFor(t) ?? Number(lq.slice(2, 6)); const q = y === Number(lq.slice(2, 6)) && /今|ytd|year/.test(t.m) ? Number(lq.slice(-1)) : 3; if (q < 4) push(t, `FY${y}-${q * 3}M`); else push(t, `FY${y}`); }
    else if (t.k === "half1" || t.k === "half2") push(t, `FY${yearFor(t) ?? Number(lq.slice(2, 6))}H${t.k.slice(-1)}`);
    else if (t.k === "qany") { if (!toks.some((x) => ["q", "relq", "q0", "qrange"].includes(x.k) && Math.abs(x.at - t.at) < 8)) push(t, lq); }
    else if (t.k === "annual") {
      // “2024 和 2025 两个年报”：前面一串没被其他期间占用的年份都算
      const i = toks.indexOf(t), ys = [];
      for (let j = i - 1; j >= 0 && toks[j].k === "year" && !used.has(toks[j]); j--) ys.unshift(toks[j]);
      const next = toks[i + 1];
      if (ys.length) ys.forEach((y) => { used.add(y); push(t, `FY${Y(y)}`); });
      else if (next?.k === "year" && /^\s*(?:for |of |in )?\s*$/.test(s.slice(t.end, next.at))) { used.add(next); push(t, `FY${Y(next)}`); }
      else if (["rely", "y0", "yrange"].includes(toks[i - 1]?.k) && t.at - toks[i - 1].end <= 2) { /* 已由前一个记号覆盖 */ }
      else { const prev = [...toks.slice(0, i)].reverse().find((x) => x.k === "year"); push(t, prev ? `FY${Y(prev)}` : la); }
    }
  }
  for (const y of years) if (!used.has(y) && !y.neg) out.push(`FY${Y(y)}`); // 只写了年份
  let fs = [...new Set(out)].filter((f) => f && !bad.has(f));
  const comparisons = [];
  const cmp = (kind, base) => fs.filter((f) => (kind === "yoy" ? typeOf(f) !== "ttm" : typeOf(f) === "quarter")).forEach((f) => { comparisons.push({ kind, current: f, base: base(f) }); });
  if (/同比|yoy|year[- ]over[- ]year/.test(s)) cmp("yoy", lastYear);
  if (/环比|qoq|quarter[- ]over[- ]quarter/.test(s)) cmp("qoq", (f) => backQ(f, 1));
  fs = [...new Set([...fs, ...comparisons.map((c) => c.base)])];
  return { plan: fs.map((f) => { const [start, end] = range(f, fyEndMonth); return { type: typeOf(f), fiscal: f, start, end }; }), comparisons };
}

// 逐期取数：某一期失败或缺数不影响其他期；返回的 coverage 与 plan 等长，才叫完成
export async function collect(plan, fetchOne) {
  const coverage = [], data = {};
  for (const p of plan) {
    const label = `${p.fiscal}（${p.start} 至 ${p.end}）`;
    try {
      const r = await fetchOne(p);
      if (r?.data !== undefined && r.data !== null) { data[p.fiscal] = r.data; coverage.push({ type: p.type, fiscal: p.fiscal, status: "ok", reason: null, label }); }
      else coverage.push({ type: p.type, fiscal: p.fiscal, status: "missing", reason: r?.reason || "来源没有返回这个期间", label });
    } catch (e) { coverage.push({ type: p.type, fiscal: p.fiscal, status: "missing", reason: `取数失败：${e.message}`, label }); }
  }
  return { coverage, data, columns: coverage.filter((c) => c.status === "ok").map(({ type, fiscal }) => ({ type, fiscal })), complete: coverage.length === plan.length };
}
