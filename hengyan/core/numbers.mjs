// 数值与口径（P0-9）、来源状态（P0-10）。单元格：{status, value, reason}
export const cell = (v) => (v === 0 ? { status: "zero", value: 0 } : { status: "value", value: v });
export const missing = (reason) => ({ status: "missing", value: null, reason });
export const nc = (reason) => ({ status: "not_computable", value: null, reason });
const num = (c) => c && (c.status === "value" || c.status === "zero");
const CUR = { USD: "美元", HKD: "港元", CNY: "元", SGD: "新元", EUR: "欧元", GBP: "英镑", JPY: "日元" };
const trim = (x) => { const a = Math.abs(x); return x.toFixed(a >= 100 ? 1 : 2).replace(/\.?0+$/, ""); };

// 非零值永远不显示成 0：按量级选单位，并保留到至少 3 位有效数字
export function formatMoney(v, currency) {
  const u = CUR[currency]; if (!u) throw new Error(`没有登记的币种 ${currency}`);
  if (v === 0) return { display: `0 ${u}`, precision: `${u}，整数` };
  const a = Math.abs(v);
  const [d, name] = a >= 1e12 ? [1e12, "万亿"] : a >= 1e8 ? [1e8, "亿"] : a >= 1e4 ? [1e4, "万"] : [1, ""];
  let x = v / d;
  // 99,999,999 之类四舍五入后会变成“10000 万”，进一位更清楚
  if (name === "万" && Math.abs(Number(trim(x))) >= 1e4) return { display: `${trim(v / 1e8)} 亿${u}`, precision: `亿${u}，2 位小数` };
  const s = a < 1 ? String(Number(v.toPrecision(3))) : trim(x);
  return { display: `${s} ${name}${u}`, precision: `${name}${u}，最多 2 位小数` };
}
export const formatPct = (v) => { const p = v * 100; return `${p !== 0 && Math.abs(p) < 0.05 ? Number(p.toPrecision(2)) : p.toFixed(1)}%`; };

export function ratio(n, d) {
  if (!num(n) || !num(d)) return nc(`输入缺失：${(!num(n) ? n : d)?.reason ?? "没有数据"}`);
  return d.value === 0 ? nc("分母为 0") : cell(n.value / d.value);
}
export function growth(cur, base) {
  if (!num(cur) || !num(base)) return nc(`输入缺失：${(!num(cur) ? cur : base)?.reason ?? "没有数据"}`);
  return base.value <= 0 ? nc(base.value === 0 ? "增长基数为 0" : "增长基数为负") : cell(cur.value / base.value - 1);
}
// 注意：XBRL 的 PaymentsToAcquirePropertyPlantAndEquipment 是正数，现金流量表里常写成负数；一律按支出额相减
export function freeCashFlow(ocf, capex) {
  if (!num(ocf) || !num(capex)) return nc(!num(capex) ? `缺资本开支：${capex?.reason ?? "未披露"}` : "缺经营现金流");
  return cell(ocf.value - Math.abs(capex.value));
}
export function profitWording(cur, base) {
  if (!num(cur) || !num(base)) return "同比无法比较（缺数）";
  const c = cur.value, b = base.value;
  if (c < 0 && b < 0) return c > b ? "亏损收窄" : c < b ? "亏损扩大" : "亏损持平";
  if (c >= 0 && b < 0) return "扭亏";
  if (c < 0 && b >= 0) return "由盈转亏";
  return c > b ? "利润增长" : c < b ? "利润下降" : "利润持平";
}
export function mean(members) { // [{target, cell}]
  const ok = members.filter((m) => num(m.cell)), bad = members.filter((m) => !num(m.cell));
  return { method: "mean", n: ok.length, N: members.length, value: ok.length ? ok.reduce((s, m) => s + m.cell.value, 0) / ok.length : null,
    members: ok.map((m) => ({ target: m.target, value: m.cell.value })), excluded: bad.map((m) => ({ target: m.target, reason: m.cell?.reason ?? "没有数据" })) };
}
// 现金跑道（月）：现金 ÷ 月均消耗；months 是这笔现金流覆盖的月数（单季 3、前三季度 9、全年 12）
export function cashRunwayMonths(cash, ocf, months) {
  if (!num(cash) || !num(ocf)) return nc("缺现金或经营现金流");
  return ocf.value >= 0 ? { status: "not_applicable", value: null, reason: "经营现金流不为负" } : cell(cash.value / (-ocf.value / months));
}
export function splitSources(sources) {
  return { errors: sources.filter((s) => s.status === "failed").map((s) => ({ source: s.name, message: s.error || s.message || "未写原因" })),
    notices: sources.filter((s) => s.status !== "failed" && s.status !== "ok").map((s) => ({ source: s.name, status: s.status, message: s.message ?? "" })) };
}
