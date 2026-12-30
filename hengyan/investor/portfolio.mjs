// 组合体检：钱都压在哪、哪些其实是同一件事、出一次事会疼多少。只描述，不给买卖指令。
// 缺市值就写缺，不当成 0；历史回报不够长就不算相关性。
const sum = (a) => a.reduce((x, y) => x + y, 0), MIN_POINTS = 26; // 约半年的周回报

export function analyse({ positions = [], cash = 0, base = "USD" }) {
  const missing = [], held = positions.map((p) => {
    const fx = p.currency === base || !p.currency ? 1 : p.fx;
    const value = Number.isFinite(p.value) && Number.isFinite(fx) && p.value >= 0 && fx > 0 ? p.value * fx : null;
    if (value == null) missing.push({ id: p.id, why: Number.isFinite(p.value) && p.value >= 0 ? `缺 ${p.currency} 兑 ${base} 的汇率` : "缺市值" });
    return { ...p, value, themes: p.themes ?? [] };
  });
  const known = held.filter((p) => p.value != null), total = sum(known.map((p) => p.value)) + (Number.isFinite(cash) ? cash : 0);
  const pct = (v) => (total > 0 ? (v / total) * 100 : null);
  const weights = held.map((p) => ({ id: p.id, name: p.name ?? p.id, themes: p.themes, weight: p.value == null ? null : pct(p.value) })).sort((a, b) => (b.weight ?? -1) - (a.weight ?? -1));
  const w = weights.filter((x) => x.weight != null), stock = sum(w.map((x) => x.weight)), names = [...new Set(held.flatMap((p) => p.themes))];
  const hhi = stock > 0 ? sum(w.map((x) => (x.weight / stock) ** 2)) : null;
  return {
    contract: "hengyan.portfolio/1", base, total, complete: !missing.length, missing, weights, cashPct: pct(cash) ?? null,
    top1: w[0]?.weight ?? null, top3: w.length ? sum(w.slice(0, 3).map((x) => x.weight)) : null, effectiveCount: hhi ? 1 / hhi : null, // “看着有 N 只，实际相当于几只”
    themes: names.map((t) => ({ theme: t, weight: sum(w.filter((x) => x.themes.includes(t)).map((x) => x.weight)), ids: w.filter((x) => x.themes.includes(t)).map((x) => x.id) })).sort((a, b) => b.weight - a.weight),
    ...risk(known, total),
  };
}

export function correlation(a, b) {
  const n = Math.min(a?.length ?? 0, b?.length ?? 0);
  if (n < MIN_POINTS) return null;
  const x = a.slice(-n), y = b.slice(-n), mx = sum(x) / n, my = sum(y) / n;
  const sxy = sum(x.map((v, i) => (v - mx) * (y[i] - my))), sx = Math.sqrt(sum(x.map((v) => (v - mx) ** 2))), sy = Math.sqrt(sum(y.map((v) => (v - my) ** 2)));
  return sx && sy ? sxy / (sx * sy) : null;
}
// 风险贡献：谁在决定整个组合的波动。所有持仓都要有足够长的周回报才算
function risk(known, total) {
  const pairs = [];
  for (let i = 0; i < known.length; i++) for (let j = i + 1; j < known.length; j++) { const r = correlation(known[i].returns, known[j].returns); if (r != null) pairs.push({ a: known[i].id, b: known[j].id, r }); }
  const n = Math.min(...known.map((p) => p.returns?.length ?? 0));
  if (!known.length || n < MIN_POINTS || !(total > 0)) return { pairs, risk: null, riskNote: `每只都要至少 ${MIN_POINTS} 周的周回报才能算风险贡献` };
  const rs = known.map((p) => p.returns.slice(-n)), mean = rs.map((r) => sum(r) / n), w = known.map((p) => p.value / total);
  const cov = rs.map((a, i) => rs.map((b, j) => sum(a.map((v, k) => (v - mean[i]) * (b[k] - mean[j]))) / (n - 1)));
  const mrc = cov.map((row) => sum(row.map((c, j) => c * w[j]))), variance = sum(mrc.map((m, i) => m * w[i]));
  return { pairs, riskNote: null, risk: variance > 0 ? { weeks: n, annualVol: Math.sqrt(variance * 52) * 100, share: known.map((p, i) => ({ id: p.id, share: ((w[i] * mrc[i]) / variance) * 100 })).sort((a, b) => b.share - a.share) } : null };
}

// 假如发生：主题或个股跌一个幅度，整个组合掉多少。同一只股票命中多条时取跌得最狠的那条，不重复扣
export function stress(p, { name, shocks }) {
  const hit = p.weights.filter((x) => x.weight != null).map((x) => ({ id: x.id, name: x.name, shock: Math.min(0, ...shocks.filter((s) => s.id === x.id || x.themes.includes(s.theme)).map((s) => s.pct)), weight: x.weight })).filter((x) => x.shock < 0);
  return { name, loss: sum(hit.map((x) => (x.weight * x.shock) / 100)), hit: hit.map((x) => ({ id: x.id, name: x.name, loss: (x.weight * x.shock) / 100 })).sort((a, b) => a.loss - b.loss), partial: !p.complete };
}
// 超过你自己定的上限的地方
export function breaches(p, rules) {
  const out = [];
  for (const r of rules) {
    if (r.check.type === "position_max") for (const x of p.weights) if (x.weight > r.check.pct + 1e-9) out.push({ rule: r.id, title: r.title, quote: r.source.quote, id: x.id, what: `${x.name}占 ${x.weight.toFixed(1)}%，你的上限是 ${r.check.pct}%` });
    if (r.check.type === "theme_max") for (const t of p.themes) if (t.weight > r.check.pct + 1e-9) out.push({ rule: r.id, title: r.title, quote: r.source.quote, id: t.theme, what: `“${t.theme}”合计 ${t.weight.toFixed(1)}%（${t.ids.join("、")}），你的上限是 ${r.check.pct}%` });
  }
  return out;
}
// 加上这一笔之后会变成什么样
export function whatIf(input, extra) {
  const at = input.positions.findIndex((p) => p.id === extra.id), positions = at < 0 ? [...input.positions, extra] : input.positions.map((p, i) => (i === at ? { ...p, value: p.value + extra.value } : p));
  return { before: analyse(input), after: analyse({ ...input, positions, cash: (input.cash ?? 0) - extra.value * (extra.currency && extra.currency !== (input.base ?? "USD") ? extra.fx : 1) }) };
}
