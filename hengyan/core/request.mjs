// 请求解析（P0-8）：只把点名的公司当标的；描述里提到的、明确排除的只记“提及”；超量排队并告知；拿不准就问。
import { normalize } from "./policy.mjs";
import { parsePeriods, typeOf } from "./periods.mjs";
const STOP = new Set("SEC FDA EMA NMPA CSRC MAS HKEX SSE SZSE NASDAQ NYSE EDGAR XBRL AI AGI LLM API SAAS ESG IPO ETF CEO CFO CTO GAAP IFRS EPS PE PB PS EV EBITDA FCF TTM YTD YOY QOQ FY USD RMB CNY HKD PDF BLA NDA IND GLP MRNA DNA RNA CAR ADC PDUFA ROE ROI DCF NAV CASH AND THE FOR WITH LOOK".split(" "));
const DESC_START = /[:：(（]|[,，;；]\s*(?:它|他们|其|该公司|这家|一家|是一家|前高管|which|who|it )/;
const EXCLUDE = /(?:不要|别|不用|不看|不分析|除了|除|排除|不含|except|exclude|not)\s*(?:分析|研究|看|包括|including)?\s*$/;
const RELATED = /^\s*(?:的|'s)?\s*(?:供应链|产业链|概念股|供应商|客户|竞争对手|同行|suppl)/;
const METRICS = [["revenue", /收入|营收|revenue|sales/], ["net_income", /净利润?|净亏损|亏损|net (?:income|loss)/], ["gross_margin", /毛利率|gross margin/],
  ["operating_cash_flow", /经营现金流|operating cash/], ["capex", /资本开支|资本支出|capex/], ["free_cash_flow", /自由现金流|free cash flow|fcf/],
  ["cash_runway", /现金跑道|能撑多久|runway/], ["cash_and_equivalents", /现金(?!流|跑道)|cash (?:and|balance|position)/], ["dilution", /稀释|增发|dilution/],
  ["shares_outstanding", /股本|总股数|shares outstanding/], ["rd_expense", /研发(?:费用|投入|支出)|r&d/], ["catalysts", /催化剂|catalyst/]];
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// directory: [{id, names}]，来自本地证券列表；不联网、不调用模型
export function parseRequest(text, { directory, max = 4, periodCtx = null }) {
  const src = String(text).normalize("NFKC"), low = normalize(src), found = [];
  for (const d of directory) for (const n of [d.id, ...d.names]) {
    const re = new RegExp(`(?<![a-z0-9])${esc(normalize(n))}(?![a-z0-9])`, "g");
    for (let m; (m = re.exec(low)); ) found.push({ id: d.id, name: d.names[0] ?? d.id, at: m.index, end: m.index + m[0].length, text: src.slice(m.index, m.index + m[0].length), known: true });
  }
  for (const m of src.matchAll(/(?<![A-Za-z0-9&-])[A-Z]{2,5}(?![A-Za-z0-9&-])/g)) // 目录里没有、但写成代码样子的
    if (!STOP.has(m[0]) && !found.some((f) => m.index >= f.at && m.index < f.end)) found.push({ id: m[0], name: m[0], at: m.index, end: m.index + m[0].length, text: m[0], known: false });
  found.sort((a, b) => a.at - b.at);
  const targets = new Map(), mentioned = new Map(), anchor = found.length ? found[0] : null;
  let related = false;
  const desc = anchor ? src.slice(anchor.end).search(DESC_START) : -1; // 第一家公司之后的描述段
  const descAt = desc < 0 ? Infinity : anchor.end + desc;
  for (const f of found) {
    const before = src.slice(Math.max(0, f.at - 14), f.at), after = src.slice(f.end);
    const listed = /[:：]\s*(?:[A-Z]{2,5}[、,， ]*(?:和|and)?\s*)*$/.test(src.slice(0, f.at)) && /^[A-Z]{2,5}$/.test(f.text); // “四家都看：NAUT、RXRX”
    const asked = /(?:研究|分析|对比|看看|look at|analy[sz]e)\s*$/i.test(before);
    let why = null;
    if (EXCLUDE.test(before)) why = "被明确排除";
    else if (RELATED.test(after) && !targets.has(f.id)) {
      if (/^\s*(?:的|'s)?\s*(?:竞争对手|同行|客户|供应商)\s*(?:是|为|包括)/.test(after)) why = null; // “NAUT 的竞争对手是 X”：NAUT 仍是标的
      else { why = "只是范围描述"; related = true; }
    } else if (!asked && !listed && f.at > descAt) why = "在公司描述里提到";
    else if (!asked && /(?:竞争对手|合作方|合作伙伴|客户|供应商|来自|partner|competitor)[^,，。]{0,6}(?:是|为|包括|有)?\s*$/.test(before)) why = "在公司描述里提到";
    if (why) { if (!targets.has(f.id)) mentioned.set(f.id, { name: f.text, context: why }); }
    else { targets.set(f.id, targets.get(f.id) ?? { id: f.id, name: f.name, matched_text: f.text, known: f.known }); mentioned.delete(f.id); }
  }
  for (const m of src.matchAll(/(?<![A-Za-z])(?:SEC|FDA|AI)(?![A-Za-z])/g)) mentioned.set(m[0], { name: m[0], context: "机构名或业务词" });
  if (!targets.size) return { status: "ask", question: related ? "你指的是哪几家公司？请给出代码或名称。" : "想研究哪家公司？请给出代码或名称。", targets: [], mentioned: [...mentioned.values()] };
  const ids = [...targets.keys()], batches = [];
  for (let i = 0; i < ids.length; i += max) batches.push(ids.slice(i, i + max));
  const p = periodCtx ? parsePeriods(text, periodCtx).plan.map((x) => x.fiscal) : [];
  const metrics = METRICS.filter(([, re]) => re.test(low)).map(([k]) => k);
  if (/占收入比|收入占比/.test(low) && !metrics.includes("revenue")) metrics.push("revenue");
  return { status: "ok", targets: [...targets.values()], mentioned: [...mentioned.values()], limits: { max_targets_per_run: max }, batches,
    notice: batches.length > 1 ? `单次最多分析 ${max} 家：${ids.slice(max).join("、")} 排在后面 ${batches.length - 1} 轮，会自动接着跑。` : null,
    periods: p, period_types: [...new Set(p.map(typeOf))], metrics };
}
