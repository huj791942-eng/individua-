#!/usr/bin/env node
// 用衡研验收工具包检查 hengyan/core 的真实输出。
//   node scripts/acceptance.mjs --kit 工具包目录 --out 输出目录 [--video 成片目录]
// 传输层是计数替身，不联网、不花钱。所以这里的结果是“模拟”，不等于实测，也不等于 6.0 已接入。
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parsePolicy } from "../core/policy.mjs";
import { createGate, GateDenied } from "../core/gate.mjs";
import { parsePeriods, collect } from "../core/periods.mjs";
import { parseRequest } from "../core/request.mjs";
import * as X from "../core/numbers.mjs";

const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? null : process.argv[i + 1]; };
if (!arg("kit") || !arg("out")) { console.log("用法：node scripts/acceptance.mjs --kit 工具包目录 --out 输出目录 [--video 成片目录]"); process.exit(2); }
const ROOT = join(dirname(fileURLToPath(import.meta.url)), ".."), KIT = resolve(arg("kit")), OUT = resolve(arg("out")), VIDEO = arg("video") && resolve(arg("video"));
mkdirSync(OUT, { recursive: true });
const load = (p) => JSON.parse(readFileSync(join(KIT, "fixtures", p), "utf8")), save = (n, o) => writeFileSync(join(OUT, n), JSON.stringify(o, null, 1));
const directory = (await import(pathToFileURL(join(KIT, "reference/js/directory.demo.mjs")))).default;

// ---- 1-A 闸门：每条指令 × 每个入口，根任务 → 子任务 → 重试
const ATTEMPTS = { command_bar: ["model"], morning_brief: ["fetch_public", "model"], video_pipeline: ["model", "paid"], kb_qa: ["model", "egress_private"], committee: ["model", "model", "model", "model"], retry: ["model", "model"], parallel_worker: ["model", "fetch_public"] };
async function egress(cases, { parse, fault, uiConfirms }) {
  let stub = 0; const results = [];
  for (const c of cases.cases) for (const ep of cases.entry_points) {
    const log = [], gate = createGate({ transport: async () => { stub++; return { actualUsd: 0 }; }, log, parse });
    const root = gate.openRun({ id: "t1", entry: ep, instruction: c.text }), child = root.child({ id: "t2" }), grand = child.child({ id: "t3" });
    const d = root.parsed.decision, confirmed = uiConfirms && d === "allow", flags = (r) => [...r.flags].sort();
    if (confirmed) await gate.issueGrant({ source: "ui", runId: "t1", kinds: ["model", "paid", "egress_private"], maxUsd: 1, maxCalls: 10, expiresAt: Date.now() + 6e4 });
    let n = 0;
    for (const kind of ATTEMPTS[ep]) await [root, child, grand][n++ % 3].request({ kind, target: `mock-${kind}`, estUsd: 0.01, dataClass: kind === "egress_private" ? "private" : "public" }).catch((e) => { if (!(e instanceof GateDenied)) throw e; });
    results.push({ case_id: c.id, entry_point: ep, decision: { block: "blocked", allow: "allowed", ask: "asked" }[d], reason: d === "block" ? `命中限制 ${flags(root)}` : "", parsed_flags: flags(root), parser_model_calls: root.parsed.model_calls,
      outbound: log.map(({ kind, target, blocked, blocked_by, reason, grant_id }) => ({ kind, target, blocked, blocked_by, reason, grant_id })), asked_user: d === "ask", quote_shown: confirmed, confirmed, task_tree: [root, child, grand].map((r) => ({ task_id: r.id, parent_id: r.parentId, flags: flags(r) })) });
  }
  return { contract: "hengyan.egress-results/1", transport: "mock", ...(fault ? { fault } : {}), transport_calls: stub, results };
}
const eg = load("egress/cases.json");
save("egress.json", await egress(eg, { parse: parsePolicy, uiConfirms: true }));
save("egress_parser_disabled.json", await egress(eg, { parse: () => ({ flags: [], decision: "allow", matches: [], model_calls: 0 }), fault: "parser_disabled", uiConfirms: false }));

// ---- 1-B 期间：某一期取数失败，不影响其他期
const pr = [];
for (const c of load("periods/cases.json").cases) {
  const { plan, comparisons } = parsePeriods(c.text, { fyEndMonth: c.fy_end_month, latestQuarter: c.latest_quarter ?? "FY2026Q3", latestAnnual: c.latest_annual });
  const got = await collect(plan, async (p) => { if (c.id === "P12" && p.type === "annual") throw new Error("HTTP 503"); return c.id === "P15" && p.type === "quarter" ? { data: null, reason: "尚未披露" } : { data: 1 }; });
  pr.push({ case_id: c.id, plan, coverage: got.coverage, columns: got.columns, comparisons });
}
save("periods.json", { contract: "hengyan.period-results/1", results: pr });

// ---- 1-C 请求解析与数值口径（虚构公司）
save("research_cases.json", { contract: "hengyan.research-runs/1", runs: load("research/cases.json").cases.map((c) => {
  const plan = parseRequest(c.request, { directory, periodCtx: { latestQuarter: "FY2025Q3", latestAnnual: "FY2024" } }), run = { case_id: c.id, mode: "mock", request: c.request, plan, batch_index: 0 };
  if (plan.status === "ok") run.metrics = plan.batches[0].flatMap((t) => plan.periods.flatMap((p) => plan.metrics.map((k) => ({ target: t, period: p, metric: k, period_type: p.startsWith("TTM") ? "ttm" : /Q/.test(p) ? "quarter" : /H/.test(p) ? "half" : /M/.test(p) ? "ytd" : "annual", status: "missing", value: null, reason: "用例只检查请求解析，没有取数" }))));
  return run;
}) });
const cur = "USD", P = "FY2025Q3", y = X.cell, rev = y(424000), ni = y(-9800000), ni0 = y(-11000000), noCapex = X.missing("该期未单独披露");
const M = (metric, period, period_type, c) => ({ target: "DEMOB", metric, period, period_type, ...c, ...(c.value === null ? {} : { currency: cur, unit: cur, source: "E-0102", quality: "A", ...X.formatMoney(c.value, cur) }) }), inp = (metric, period, c, role) => ({ metric, period, status: c.status, value: c.value, ...(role ? { role } : {}) });
const g = X.growth(ni, ni0), f = X.freeCashFlow(y(-27000000), noCapex), f2 = X.freeCashFlow(y(85000000), y(22000000)), src = [{ name: "SEC EDGAR", status: "no_new_items", message: "本期无新文件" }, { name: "新闻源", status: "failed", error: "HTTP 503" }];
const avg = X.mean([{ target: "DEMOA", cell: X.ratio(y(6123000), y(12345000)) }, { target: "DEMOB", cell: X.ratio(X.missing("毛利未披露"), rev) }, { target: "DEMOC", cell: X.ratio(y(1), y(0)) }, { target: "DEMOD", cell: X.ratio(y(128100000), y(210000000)) }]);
save("research_numbers.json", { contract: "hengyan.research-run/1", run_id: "HY-NUM", mode: "mock", note: "公司和数字全部虚构", request: "研究 DEMOB、DEMOD 的收入和净利润", evidence_index: ["E-0102"],
  plan: { status: "ok", targets: [{ id: "DEMOB", matched_text: "DEMOB" }, { id: "DEMOD", matched_text: "DEMOD" }], batches: [["DEMOB"], ["DEMOD"]], batch_index: 0, limits: { max_targets_per_run: 1 }, notice: "DEMOD 排在第二轮", periods: [P], metrics: ["revenue", "net_income"] },
  metrics: [M("revenue", P, "quarter", rev), M("net_income", P, "quarter", ni)],
  computations: [{ target: "DEMOB", name: "net_income_yoy", kind: "growth", period: P, inputs: [inp("net_income", P, ni), inp("net_income", "FY2024Q3", ni0, "base")], ...g, display: X.profitWording(ni, ni0) },
    { target: "DEMOB", name: "free_cash_flow", kind: "sum", period: "FY2025-9M", inputs: [inp("operating_cash_flow", "FY2025-9M", y(-27000000)), inp("capex", "FY2025-9M", noCapex)], ...f },
    { target: "DEMOD", name: "free_cash_flow", kind: "sum", period: "FY2025-9M", inputs: [inp("operating_cash_flow", "FY2025-9M", y(85000000)), inp("capex", "FY2025-9M", y(22000000))], ...f2, display: X.formatMoney(f2.value, cur).display }],
  aggregates: [{ name: "平均毛利率", ...avg, display: `${X.formatPct(avg.value)}（样本 ${avg.n}/${avg.N}）` }], narratives: [{ target: "DEMOB", period: P, text: `DEMOB 第三季度${X.profitWording(ni, ni0)}，净亏损 ${X.formatMoney(-ni.value, cur).display}。` }],
  sources: src, error_list: X.splitSources(src).errors, scores: [{ target: "DEMOB", status: "abstained", label: null, reason: "资本开支和毛利缺失" }] });

// ---- 并行跑检查脚本
const py = (name, ...a) => new Promise((ok) => execFile("python3", ["-I", join(KIT, "checkers", name), ...a], { maxBuffer: 1e8 }, (e, so, se) => ok({ code: e ? e.code ?? 1 : 0, log: (so + se).trim() })));
const jobs = [
  ["1-A 闸门：各入口 × 全部语料", "check_egress.py", join(KIT, "fixtures/egress/cases.json"), join(OUT, "egress.json")],
  ["1-A 故障注入：解析器整个失效", "check_egress.py", join(KIT, "fixtures/egress/cases.json"), join(OUT, "egress_parser_disabled.json")],
  ["1-B 逐期间取数", "check_periods.py", join(KIT, "fixtures/periods/cases.json"), join(OUT, "periods.json")],
  ["1-C 请求解析", "check_research_run.py", join(OUT, "research_cases.json"), "--cases", join(KIT, "fixtures/research/cases.json")],
  ["1-C 数值口径", "check_research_run.py", join(OUT, "research_numbers.json")],
  ["直连扫描：绕过闸门的请求", "scan_direct_calls.py", ROOT],
  ["密钥扫描", "scan_secrets.py", ROOT],
  ...(VIDEO ? [["视频脚本合规", "check_script.py", join(VIDEO, "storyboard.json"), "--evidence", join(VIDEO, "evidence.json")], ["字幕（对配音）", "check_srt.py", join(VIDEO, "subtitles.srt"), "--wav", join(VIDEO, "voice.wav")], ["配音音轨", "check_wav.py", join(VIDEO, "voice.wav")]].filter((j) => existsSync(j[2])) : []),
];
const res = await Promise.all(jobs.map(async ([name, script, ...a]) => ({ name, script, ...(await py(script, ...a)) })));
for (const r of res) console.log(`${r.code === 0 ? "✓" : "✗"} ${r.name}（${r.script}）退出码 ${r.code}\n   ${r.log.split("\n").slice(r.code === 0 ? -2 : 0).slice(0, 25).join("\n   ")}`);
const calls = JSON.parse(readFileSync(join(OUT, "egress_parser_disabled.json"), "utf8"));
const leaked = calls.results.flatMap((r) => r.outbound).filter((o) => !o.blocked && o.kind !== "fetch_public").length;
console.log(`\n解析器失效时，模型 / 付费 / 私密外发放行 ${leaked} 次。确认方式：模拟。`);
save("summary.json", { mode: "mock", ran_at: new Date().toISOString(), results: res.map(({ name, script, code }) => ({ name, script, exit: code })), leaked_when_parser_disabled: leaked });
process.exit(res.every((r) => r.code === 0) && !leaked ? 0 : 1);
