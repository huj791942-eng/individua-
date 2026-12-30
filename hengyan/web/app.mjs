// 衡研·私人投资经理 网页。界面只负责显示和收集你的点击；规则、对照、统计都在 investor/ 里，跟命令行用的是同一份。
import * as I from "../investor/index.mjs";
import { createGate, GateDenied } from "../core/gate.mjs";
import { addDays, dayOf } from "../core/dates.mjs";
import { lint, normalize } from "../video/storyboard.mjs";
import { buildTimeline, linesOf } from "../video/timeline.mjs";
import { compose } from "../video/compose.mjs";
import { draftStoryboard, publicEvidence } from "../video/from_company.mjs";
import { demoProfile, demoExport, demoPortfolio, demoJournal, TODAY } from "../fixtures/demo.mjs";
import { canonical } from "../core/hash.mjs";
import { openStore, memoryStore, docId, fit } from "./store.mjs";

const $ = (id) => document.getElementById(id), esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const VIEWS = [["today", "今天"], ["company", "公司"], ["portfolio", "组合"], ["journal", "日志"], ["mirror", "照镜子"], ["rules", "我的规则"], ["ask", "问它"], ["video", "做视频"], ["data", "数据"]];
const TONE = { 优先研究: "g", 观察: "a", 降低优先级: "r" }, ST = { pass: "过了", fail: "没过", unknown: "还不知道", na: "不适用" };
const EMPTY = () => ({ profile: null, raws: {}, portfolio: null, log: [] });
const S = { ...EMPTY(), view: "today", cid: null, draft: {}, ready: false, sure: false, demo: false, store: null, ask: null, asOf: null, busy: false, late: "" };
let mine = null; // 看示例时，把真数据先放一边

// ---------- 时间：都用你当地的
const pad = (n) => String(n).padStart(2, "0");
const localDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localIso = (d = new Date()) => { const o = -d.getTimezoneOffset(), a = Math.abs(o); return `${localDay(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, "0")}${o < 0 ? "-" : "+"}${pad(a / 60 | 0)}:${pad(a % 60)}`; };
const today = () => (S.demo ? TODAY : localDay()), stamp = () => (S.demo ? `${TODAY}T${localIso().slice(11)}` : localIso());

// ---------- 状态换算
const profile = () => S.profile ?? (blank ??= I.createProfile({ at: "2000-01-01" })); let blank = null;
const companies = () => Object.entries(S.raws).map(([id, raw]) => I.fromProject40(id, raw));
const held = () => (S.portfolio?.positions?.length ? S.portfolio : null);
const brief = () => I.brief({ profile: profile(), companies: companies(), log: S.log, portfolio: held(), today: today() });
const adviceFor = (company) => I.advise({ profile: profile(), company, log: S.log, portfolio: held() ? I.analyse(held()) : null, today: today() });
const pct = (x, d = 1) => (x == null ? "缺" : `${x.toFixed(d)}%`), num = (s) => { const t = String(s ?? "").replace(/,/g, "").trim(); return t === "" || !Number.isFinite(Number(t)) ? null : Number(t); };

function fromDocs(docs) {
  const log = Object.entries(docs).filter(([, d]) => d.k === "journal").map(([, d]) => d.body).sort((a, b) => a.id.localeCompare(b.id));
  return { profile: docs.profile?.body ?? null, portfolio: docs.portfolio?.body ?? null, raws: Object.fromEntries(Object.values(docs).filter((d) => d.k === "company").map((d) => [d.id, d.body])), log };
}
async function save(id, body) {
  if (!S.demo && !S.sure) { toast("还在跟你的私有空间同步，等几秒再点。"); return false; }
  try { await S.store.put(id, body); return true; }
  catch (e) { toast(`没存上（${e?.code ?? e?.name ?? "未知"}）。先去“数据”页导出备份，再刷新试试。`, 7000); return false; }
}
// 存成功了画面才变，不会出现“看着存了其实没存”
const saveProfile = async (p) => { const ok = await save("profile", { k: "profile", body: p }); if (ok) S.profile = p; return ok; };
const savePortfolio = async (p) => { const ok = await save("portfolio", { k: "portfolio", body: p }); if (ok) S.portfolio = p; return ok; };
async function saveCompany(id, raw) {
  const f = fit(raw); if (!f) { toast(`“${raw.m?.name}”的底稿太大，存不下。`, 6000); return false; }
  const ok = await save(docId("c", id), { k: "company", id, body: f.raw }); if (ok) S.raws = { ...S.raws, [id]: f.raw }; return ok;
}
async function record(event) {
  if (!S.demo && !S.sure) { toast("还在跟你的私有空间同步，等几秒再点。"); return null; }
  const next = I.append(S.log, JSON.parse(JSON.stringify(event)), stamp()), e = next.at(-1), id = docId("j", e.id);
  if (await S.store.has(id)) { toast("另一台设备刚写过一条，已经同步过来，请再点一次。"); return null; }
  if (!(await save(id, { k: "journal", body: e }))) return null;
  S.log = next; return e;
}

// ---------- 小零件
const V = (id, cur) => S.draft[id] ?? cur ?? "";
const F = (id, label, cur, o = {}) => `<div class="${o.w ? `w${o.w}` : ""}"><label for="${id}">${esc(label)}${o.hint ? ` <small>${esc(o.hint)}</small>` : ""}</label>${o.opts ? `<select id="${id}">${o.opts.map((x) => { const [v, t] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(v)}"${String(V(id, cur)) === String(v) ? " selected" : ""}>${esc(t)}</option>`; }).join("")}</select>`
  : o.area ? `<textarea id="${id}" placeholder="${esc(o.ph)}">${esc(V(id, cur))}</textarea>` : `<input id="${id}" type="${o.type ?? "text"}"${o.num ? ' inputmode="decimal"' : ""} placeholder="${esc(o.ph)}" value="${esc(V(id, cur))}" autocomplete="off">`}</div>`;
const seg = (name, cur, opts) => `<fieldset class="seg">${opts.map(([v, t], i) => `<label><input type="radio" id="${name}__${i}" name="${name}" value="${esc(v)}"${V(name, cur) === v ? " checked" : ""}>${esc(t)}</label>`).join("")}</fieldset>`;
const btn = (act, label, data = {}, cls = "") => `<button type="button" class="${cls}" data-act="${act}"${Object.entries(data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join("")}>${esc(label)}</button>`;
const sec = (title, body, cls = "") => `<section class="b ${cls}"><div class="wrap">${title ? `<h2>${esc(title)}</h2>` : ""}${body}</div></section>`;
const hero = (body) => `<section class="hero"><div class="wrap">${body}</div></section>`;
const nameOf = (id) => S.raws[id]?.m?.name || S.log.find((e) => e.company === id && e.name)?.name || id;
let toastTimer; function toast(s, ms = 3600) { const t = $("toast"); t.textContent = s; t.classList.add("on"); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("on"), ms); }
const drop = (prefix) => { for (const k of Object.keys(S.draft)) if (k.startsWith(prefix)) delete S.draft[k]; };
const pickCompany = () => { const l = companies(); return l.find((c) => c.id === S.cid) ?? l[0] ?? null; };

// ---------- 今天
function viewToday() {
  const pend = I.pendingRules(profile()), list = companies();
  if (!S.profile && !list.length && !S.log.length) return hero(`<div class="two"><div><h1>先让它认识你</h1><p>写下你的规则，导入你在 4.0 里研究过的公司。之后每天打开，它只告诉你最该管的三件事。</p><div class="row">${btn("go", "导入 4.0 数据", { to: "data" }, "pri")}${btn("go", "写第一条规则", { to: "rules" })}${btn("demo", "先看示例")}</div></div>${lanes([], true)}</div>`);
  const b = brief();
  const first = pend.length && !I.activeRules(profile(), today()).length;
  const none = list.length ? [] : [{ kind: "还没有公司", title: "把 4.0 里的公司导进来", say: "在 4.0 点“导出 / 导入”里的“全部公司 JSON”，再点“复制当前内容”，回来粘贴。", go: { page: "data" } }];
  const items = first ? [{ kind: "先确认规则", title: `我从你的 4.0 里读出 ${pend.length} 条规则`, say: "对不对，你说了算。你点头之前，它们不影响任何结论。", go: { page: "rules" } }, ...none] : [...none, ...b.top].slice(0, 3);
  return hero(`<div class="two"><div><h1>${items.length ? `今天先管 ${items.length} 件事` : "今天没有要管的事"}</h1>${items.length ? `<ul class="todo">${items.map((x) => `<li><div><span class="k">${esc(x.kind)}</span><b>${esc(x.title)}</b><p>${esc(x.say)}</p></div>${x.go ? btn("go", "去处理", { to: x.go.page, id: x.go.id ?? "" }) : ""}</li>`).join("")}</ul>` : `<p>规则都在线，没有到期的判断。没事做，也是一种决定。</p>`}${list.length ? "" : `<div class="row">${btn("demo", "看看有数据时的样子")}</div>`}</div>${lanes(b.cards)}</div>`)
    + (!first && b.rest.length ? sec("", `<details><summary>其余 ${b.rest.length} 件，不急</summary><div><ul class="j">${b.rest.map((x) => `<li class="e"><span class="tag m">${esc(x.kind)}</span><b>${esc(x.title)}</b><p>${esc(x.say)}</p></li>`).join("")}</ul></div></details>`) : "")
    + (list.length ? sec("它从你的记录里看到的", b.mirror.findings.length ? `<ul class="j">${b.mirror.findings.slice(0, 2).map(finding).join("")}</ul>${btn("go", "照镜子", { to: "mirror" })}` : `<p class="mut">判断还不多，先记着，满几条它就能看出你的习惯。</p>`, "pan") : "");
}
function lanes(cards, ghost) {
  return `<div class="lanes">${I.VERDICTS.map((v) => { const l = cards.filter((c) => c.verdict === v); return `<div class="lane ${TONE[v]}"><h3><span>${v}</span><span>${ghost ? "" : `${l.length} 家`}</span></h3>${l.length ? `<ul>${l.map((c) => `<li><button type="button" data-act="go" data-to="company" data-id="${esc(c.company.id)}">${esc(c.company.name)}</button><small>${esc(c.decidedBy ? `${c.decidedBy.title}：${ST[c.decidedBy.status]}` : v === "优先研究" ? (c.reminders.length ? `过线了，但 ${c.reminders.length} 条提醒没过` : "规则全过") : "还没定规则")}</small></li>`).join("")}</ul>` : `<small>${ghost ? { 优先研究: "你的规则全部过线", 观察: "有一条没过，或者还不知道", 降低优先级: "踩了你的一票否决" }[v] : "没有"}</small>`}</div>`; }).join("")}</div>`;
}

// ---------- 公司
const ANS = [["", "还没答"], ["y", "是"], ["n", "否"], ["m", "缺数据"], ["x", "不适用"]];
function viewCompany() {
  const list = companies(), c = pickCompany();
  const picker = list.length ? `<div class="row" style="margin-bottom:22px"><select id="pick" aria-label="选择公司" style="max-width:280px">${list.map((x) => `<option value="${esc(x.id)}"${x.id === c.id ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select>${btn("new-company", "加一家")}</div>` : "";
  if (!c) return hero(`<h1>还没有公司</h1><p>从 4.0 导入，或者先手工加一家。</p><div class="row">${btn("go", "导入 4.0 数据", { to: "data" }, "pri")}${btn("new-company", "加一家")}</div>`);
  const a = adviceFor(c), raw = S.raws[c.id], tone = TONE[a.verdict];
  const row = (r) => `<li><span class="st ${r.status}">${ST[r.status]}</span><b>${esc(r.title)}</b><p>${esc(r.detail)}</p>${["fail", "unknown"].includes(r.status) && r.need ? `<p class="q">${esc(r.need)}。</p>` : ""}</li>`;
  const hard = a.results.filter((r) => r.level !== "preference"), soft = a.results.filter((r) => r.level === "preference");
  return hero(`${picker}<div class="two"><div><p class="mut" style="margin:0">${esc(c.name)}${c.ticker ? `（${esc(c.ticker)}）` : ""}，研究截止 ${esc(c.asOf ?? "没写")}</p><p class="big v-${tone}">${a.verdict}</p><p style="font-size:18px">${esc(a.why)}</p>${a.ifConfirmed ? `<p class="mut">你还没确认的规则如果生效，结论会变成“${a.ifConfirmed.verdict}”。</p>` : ""}</div>
    <div><dl class="kpi" style="grid-template-columns:repeat(2,minmax(0,1fr))">${[["赔率", c.metrics.odds == null ? "缺" : `${c.metrics.odds.toFixed(1)}∶1`], ["加权回报", pct(c.metrics.expectedReturn)], ["自由现金流", c.metrics.fcfLatest == null ? "缺" : c.metrics.fcfLatest.toLocaleString("en-US")], ["比 200 周均线", c.metrics.ma200Deviation == null ? "缺" : `${c.metrics.ma200Deviation > 0 ? "+" : ""}${pct(c.metrics.ma200Deviation, 0)}`]].map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl><div class="ask1"><p>${esc(a.question.ask)}</p></div></div></div>`)
    + (a.tension.length ? sec("先看这个", `<ul class="j">${a.tension.map((t) => `<li class="e"><span class="tag r">${esc(t.kind)}</span><p style="margin-top:6px">${esc(t.say)}</p></li>`).join("")}</ul>`, "pan") : "")
    + sec("拿你的规则一条条对", hard.length || soft.length ? `<ul class="rules">${hard.map(row).join("")}${soft.map(row).join("")}</ul>` : `<p>你还没有生效的规则。</p>${btn("go", "去写规则", { to: "rules" })}`)
    + sec("写下我的判断", judgeForm(c, a), "pan")
    + sec("更新底稿", workForm(c, raw))
    + sec("", `<div class="row">${btn("go", "把它做成视频", { to: "video", id: c.id }, "pri")}${btn("go", "拿它去问 Claude", { to: "ask", id: c.id })}${btn("del-company", S.draft["sure-del"] === c.id ? "再点一次，真的删掉" : "删掉这家", { id: c.id }, "quiet right")}</div>`);
}
function judgeForm(c, a) {
  const past = I.latestFor(S.log, c.id, today()), p = "j-";
  return `<form data-form="judge" data-id="${esc(c.id)}"><div class="grid">
    <div class="w4"><label>结论</label>${seg("j-verdict", a.verdict, I.VERDICTS.map((v) => [v, v]))}<div id="live-broke"></div></div>
    ${F(p + "claim", "一句能证明对错的话", "", { w: 2, ph: c.texts.question ? `你要验证的是：${c.texts.question}` : "例：明年一季度自由现金流转正" })}${F(p + "kill", "出现什么就认错", c.texts.kill, { w: 2, ph: "例：连续两季自由现金流为负" })}
    <div class="w2"><label for="j-conf">把握 <span id="live-conf">${esc(V(p + "conf", "60"))}</span>%</label><input id="j-conf" type="range" min="5" max="95" step="5" value="${esc(V(p + "conf", "60"))}"></div>
    ${F(p + "review", "哪天回头看", addDays(today(), 90), { type: "date" })}${F(p + "tags", "标签", "", { hint: "用顿号分开", ph: "例：靠促销增长" })}
    <div class="w4"><label>现在的心情</label>${seg("j-emotion", "平静", I.EMOTIONS.map((x) => [x, x]))}</div></div>
    <div class="row" style="margin-top:16px"><button class="pri">记下来</button><span class="mut small">${past ? `会取代 ${past.at.slice(0, 10)} 写的“${esc(past.verdict)}”，旧的那条留着。` : "写下就不能改，只能再写一条。"}</span></div></form>`;
}
function liveBroke() {
  const box = $("live-broke"), c = pickCompany(); if (!box || !c) return;
  const v = document.querySelector('[name="j-verdict"]:checked')?.value, b = v ? I.brokenRules(adviceFor(c), v) : [];
  box.innerHTML = b.length ? `<p class="err" style="margin:10px 0 0">这么写，等于破了你的 ${b.length} 条规则：${b.map((x) => esc(x.title)).join("、")}。可以记，但会留痕。</p>` : "";
}
function workForm(c, raw) {
  const f = raw.f, a = raw.a, direct = f.vk === "direct", p = "w-", q = (k, l) => F(p + "a:" + k, l, a[k] ?? "", { opts: ANS, w: 2 });
  const N = (k, l, o = {}) => F(p + "f:" + k, l, f[k], { num: true, ...o });
  return `<form data-form="work" data-id="${esc(c.id)}">
  <details open><summary>价格</summary><div class="grid">${N("price", `参考价（${c.currency || "币种没写"}）`)}${F(p + "f:pd", "价格日期", f.pd, { type: "date" })}${F(p + "f:ps", "来源", f.ps)}${N("ma", "200 周均线")}</div></details>
  <details><summary>现金流和基本信息</summary><div class="grid">${F(p + "m:name", "名称", raw.m.name)}${F(p + "m:tk", "代码", raw.m.tk)}${F(p + "m:ccy", "币种", raw.m.ccy)}${F(p + "m:dt", "研究截止日", raw.m.dt, { type: "date" })}
    ${N("ocf0", "经营现金流，前年")}${N("cap0", "资本开支，前年")}${N("ocf1", "经营现金流，去年")}${N("cap1", "资本开支，去年")}${N("ocf2", "经营现金流，近 12 个月")}${N("cap2", "资本开支，近 12 个月")}${N("ni2", "净利润，近 12 个月")}</div></details>
  <details><summary>三档假设</summary><div class="grid">${["悲观", "中性", "乐观"].map((t, j) => `${N(`s${j}p`, `${t}概率 %`)}${direct ? N(`s${j}t`, `${t}终值`, { hint: "每股" }) : `${N(`s${j}e`, `${t} EPS`)}${N(`s${j}m`, `${t} PE`)}`}`).join("")}${N("n", "看几年")}${N("r", "每年要求回报 %")}</div></details>
  <details><summary>三个关键问题</summary><div class="grid">${q("era-0", "AI 压力测试：壁垒不会被 AI 归零")}${q("cash-1", "最近四个季度自由现金流为正")}${q("moat-0", "能用一个词说出护城河")}${F(p + "f:moatw", "那个词", f.moatw, { w: 2 })}${F(p + "f:q", "要验证的问题", f.q, { w: 2 })}${F(p + "f:kill", "出现什么就认错", f.kill, { w: 2 })}${F(p + "f:bear", "最强的反对理由", f.bear, { w: 4, area: true })}<p class="w4 mut small">其余问题在 4.0 里答，答完重新导入，这里自动更新。现在答了 ${Math.round(c.answered * 100)}%。</p></div></details>
  <div class="row" style="margin:14px 0"><button class="pri">存底稿</button></div></form>
  <details><summary>证据 ${c.evidence.length} 条</summary><div>${c.evidence.length ? `<ul class="j">${c.evidence.map((e) => `<li class="e"><span class="tag ${e.firstHand ? "g" : "m"}">${e.firstHand ? "一手" : "待核"}</span>${e.against ? '<span class="tag r">反证</span>' : ""}<b>${esc(e.title)}</b><p>${esc(e.publisher)}，${esc(e.disclosed ?? "没写日期")}，${esc(e.locator)}。${esc(e.value)}${e.response ? `。回应：${esc(e.response)}` : ""}${/^https:\/\//.test(e.url) ? ` <a href="${esc(e.url)}" target="_blank" rel="noopener">原文</a>` : ""}</p></li>`).join("")}</ul>` : ""}
    <form data-form="evidence" data-id="${esc(c.id)}"><div class="grid" style="margin-top:10px">${F("e-pub", "谁发布的", "")}${F("e-title", "标题", "")}${F("e-dd", "披露日期", "", { type: "date" })}${F("e-loc", "第几页", "")}${F("e-val", "原文里的数字或原句", "", { w: 2 })}${F("e-url", "网址", "", { w: 2, ph: "https://" })}${F("e-t", "类型", "一手披露", { opts: ["一手披露", "媒体转述"] })}${F("e-dir", "方向", "支持", { opts: ["支持", "反证"] })}${F("e-resp", "反证怎么回应", "", { w: 2 })}</div><button style="margin-top:12px">加一条证据</button></form></div></details>
  <details><summary>要盯的日子 ${I.openNodes(c).length} 个</summary><div><ul class="j">${raw.trk?.map((t, i) => t.day ? `<li class="e"><b>${esc(t.day)}</b> ${esc(t.what)}${t.trig ? `<p class="q">触发条件：${esc(t.trig)}</p>` : ""}${t.res ? `<p>结果：${esc(t.res)}</p>` : `<form class="row" data-form="node-done" data-id="${esc(c.id)}" data-i="${i}" style="margin-top:8px"><input id="nd-${i}" aria-label="看到了什么" placeholder="看到了什么" value="${esc(V(`nd-${i}`))}" style="flex:1 1 220px;width:auto"><button>记结果</button></form>`}</li>` : "").join("") ?? ""}</ul>
    <form data-form="node" data-id="${esc(c.id)}"><div class="grid" style="margin-top:10px">${F("n-day", "哪天", "", { type: "date" })}${F("n-what", "看什么", "")}${F("n-trig", "出现什么要行动", "", { w: 2 })}</div><button style="margin-top:12px">加一个日子</button></form></div></details>`;
}

// ---------- 组合
function viewPortfolio() {
  const p = S.portfolio ?? { base: "USD", cash: 0, positions: [] }, has = !!held(), a0 = has ? I.analyse(p) : null, a = a0?.effectiveCount != null ? a0 : null, over = a ? I.breaches(a, I.activeRules(profile(), today())) : [];
  const cap = (t) => I.activeRules(profile(), today()).find((r) => r.check.type === t)?.check.pct ?? null, single = cap("position_max"), theme = cap("theme_max");
  const bar = (name, w, lim) => `<li><span>${esc(name)}</span><i><s class="${lim != null && w > lim ? "over" : ""}" style="width:${Math.min(100, w ?? 0)}%"></s>${lim != null ? `<u style="left:${lim}%"></u>` : ""}</i><span>${pct(w)}</span></li>`;
  const rows = [...p.positions, ...(S.draft["p-add"] ? [{}] : [])];
  return hero(a ? `<h1>${over.length ? `有 ${over.length} 处超过你自己的上限` : a.effectiveCount < a.weights.length * 0.6 ? `看着 ${a.weights.length} 只，实际像 ${a.effectiveCount.toFixed(1)} 只` : "没有超过你的上限"}</h1>${over.length ? `<ul class="todo">${over.map((b) => `<li><div><b>${esc(b.what)}</b><p>你的原话：“${esc(b.quote)}”</p></div></li>`).join("")}</ul>` : ""}<dl class="kpi">${[["持有", `${a.weights.length} 只`], ["实际像", `${a.effectiveCount?.toFixed(1) ?? "缺"} 只`], ["前三合计", pct(a.top3)], ["现金", pct(a.cashPct)]].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>` : `<h1>钱都压在哪</h1>${a0?.missing.length ? `<p style="color:#ff7a70;font-weight:600">${a0.missing.map((m) => `${esc(m.id)}：${esc(m.why)}`).join("；")}。改好就能算。</p>` : ""}<p>录入持仓，它会告诉你哪几只其实是同一件事，出一次事会疼多少。只存在你自己的私有空间。</p>`)
    + (a ? sec("", `<div class="two"><div><h2>每只占多少</h2><ul class="bars">${a.weights.map((w) => bar(w.name, w.weight, single)).join("")}</ul></div><div><h2>每个主题占多少</h2><ul class="bars">${a.themes.map((t) => bar(t.theme, t.weight, theme)).join("") || "<li>还没写主题</li>"}</ul></div></div>${single != null || theme != null ? '<p class="mut small" style="margin-top:10px">蓝线是你自己定的上限。</p>' : ""}${a.missing.length ? `<p class="err">${a.missing.map((m) => `${esc(m.id)}：${esc(m.why)}`).join("；")}，没有算进去。</p>` : ""}`)
      + sec("假如出事", `<div class="grid">${F("s-theme", "哪个主题", a.themes[0]?.theme, { opts: a.themes.map((t) => t.theme), w: 2 })}<div class="w2"><label for="s-pct">跌多少 <span id="live-spct"></span></label><input id="s-pct" type="range" min="5" max="80" step="5" value="${esc(V("s-pct", "30"))}"></div></div><div id="live-stress" style="margin-top:14px"></div>`, "pan") : "")
    + sec("持仓", `<form data-form="portfolio"><div class="grid">${F("p-base", "本位币", p.base, { ph: "USD" })}${F("p-cash", "现金", p.cash, { num: true })}</div>
      ${rows.map((x, i) => `<div class="pos">${F(`p-${i}-id`, "代码或名称", x.id)}${F(`p-${i}-value`, "市值", x.value, { num: true })}${F(`p-${i}-currency`, "币种", x.currency ?? p.base)}${F(`p-${i}-fx`, "汇率", x.fx, { num: true, hint: "同币种不填" })}${F(`p-${i}-themes`, "主题", x.themes?.join("、"), { ph: "算力、半导体" })}${x.id ? btn("del-pos", "删", { i }, "quiet") : "<span></span>"}</div>`).join("")}
      <div class="row" style="margin-top:14px"><button class="pri">存持仓</button>${S.draft["p-add"] ? "" : btn("add-pos", "加一行")}</div></form>`);
}
function liveStress() {
  if (!held() || !$("live-stress")) return;
  const theme = $("s-theme").value, k = Number($("s-pct").value), r = I.stress(I.analyse(held()), { name: theme, shocks: [{ theme, pct: -k }] });
  $("live-spct").textContent = `${k}%`; if (r.loss == null) { $("live-stress").innerHTML = "<p>持仓数据不够，算不出来。</p>"; return; }
  $("live-stress").innerHTML = `<p class="big" style="font-size:clamp(32px,5vw,48px)">${r.loss.toFixed(1)}%</p><p>“${esc(theme)}”跌 ${k}%，整个组合大约这么多。${r.hit.length ? `主要来自 ${r.hit.slice(0, 3).map((h) => `${esc(h.name)}（${h.loss.toFixed(1)}%）`).join("、")}。` : ""}${r.partial ? "有持仓缺数据，实际可能更多。" : ""}</p>`;
}

// ---------- 日志
function viewJournal() {
  const ok = I.verify(S.log), day = S.asOf || today(), all = [...I.replay(S.log, day).values()].reverse(), due = all.filter((j) => j.overdue);
  const card = (j) => { const act = !S.asOf && !["失效", "被取代"].includes(j.status) && !j.outcome; return `<li class="e" id="${j.id}"><div class="row"><span class="tag ${TONE[j.verdict]}">${j.verdict}</span><b>${esc(j.name ?? nameOf(j.company))}</b><span class="mut small">${j.about ? `补记 ${j.about}` : j.at.slice(0, 10)}，把握 ${Math.round(j.confidence * 100)}%${j.emotion ? `，${j.emotion}` : ""}</span><span class="right small ${j.overdue ? "err" : "mut"}">${j.overdue ? `该复核了（${j.reviewAt}）` : j.status}</span></div>
    <p style="margin:8px 0 2px;font-weight:600">${esc(j.claim)}</p><p class="q">认错条件：${j.kill.map(esc).join("；")}。${j.status === "有效" && !j.overdue ? `${j.reviewAt} 回头看。` : ""}</p>${j.broke?.length ? `<p class="small err">当时破了：${j.broke.map((b) => esc(b.title)).join("、")}</p>` : ""}${j.reviews.map((r) => `<p class="small">${r.at} 复核：${esc(r.note)}</p>`).join("")}${j.outcome ? `<p class="small"><span class="${j.outcome.result === "对" ? "ok" : j.outcome.result === "错" ? "err" : "mut"}">结果：${j.outcome.result}</span> ${esc(j.outcome.note)}</p>` : j.statusReason ? `<p class="small mut">${esc(j.statusReason)}</p>` : ""}
    ${act ? `<details${j.overdue ? " open" : ""}><summary class="small">回头看</summary><form data-form="outcome" data-id="${j.id}"><div class="grid">${F(`o-${j.id}`, "看到了什么", "", { w: 2 })}${F(`o2-${j.id}`, "还没分晓的话，下次哪天看", "", { type: "date", w: 2 })}</div><div class="row" style="margin-top:10px"><button name="r" value="对" class="pri">我对了</button><button name="r" value="错">我错了</button><button name="r" value="说不清" class="quiet">说不清</button><button name="r" value="" class="quiet">还没分晓</button></div></form></details>` : ""}</li>`; };
  return hero(`<h1>${S.asOf ? `${S.asOf} 那天你是这么想的` : due.length ? `${due.length} 条判断该回头看了` : S.log.length ? "没有拖着的判断" : "还没写过判断"}</h1><p class="mut">${S.log.length ? (ok.ok ? `共 ${ok.count} 条记录，前后指纹连得上，没人动过。` : "") : "到“公司”页写下第一条：判断、把握、出现什么就认错。"}</p>${ok.ok ? "" : `<p style="color:#ff7a70;font-weight:600">${esc(ok.at)} 对不上：${esc(ok.reason)}。可能被改过，或两台设备同时写过。</p>`}<div class="row"><label for="asof" style="margin:0">回到哪天看</label><input id="asof" type="date" max="${today()}" value="${esc(S.asOf ?? "")}" style="width:auto">${S.asOf ? btn("asof-clear", "回到今天") : ""}</div>`)
    + sec("", `<ul class="j">${all.map(card).join("") || '<li class="mut">这天之前没有记录。</li>'}</ul>`);
}

// ---------- 照镜子
const finding = (f) => `<li class="e"><span class="tag ${f.enough ? "r" : "m"}">${esc(f.kind)}</span>${f.enough ? "" : '<span class="small mut">次数还少，先只列事实</span>'}<p style="margin:8px 0 4px;font-size:18px;font-weight:600">${esc(f.say)}</p><p class="small mut">依据：${f.ids.map((id) => `<a href="#journal" data-act="go" data-to="journal" data-id="${esc(id)}">${esc(id)}</a>`).join("、")}</p></li>`;
function viewMirror() {
  const m = I.reflect({ log: S.log, today: today() }), c = m.calibration, props = m.proposals.filter((p) => !profile().rules.some((r) => r.id === p.id));
  return hero(`<h1>${esc(m.findings[0]?.enough ? m.findings[0].say : c.n ? c.say : "你说的和你做的，对得上吗")}</h1><p class="mut">这里只拿你自己写的记录比，不拿别人的标准。${m.findings[0]?.enough || !c.n ? "" : ""}</p>`)
    + sec("它看到的", m.findings.length ? `<ul class="j">${m.findings.map(finding).join("")}</ul>` : `<p class="mut">还没看出什么。判断写得越具体，它看得越准。</p>`)
    + (props.length ? sec("要不要变成规则", `<ul class="j">${props.map((p) => `<li class="e"><h3>${esc(p.title)}</h3><p>${esc(p.source.quote)}</p><div class="row">${btn("take", "对，记成规则", { id: p.id }, "pri")}${btn("leave", "不用，别再提", { id: p.id }, "quiet")}</div></li>`).join("")}</ul>`, "pan") : "")
    + sec("你说的把握，准不准", c.n ? `<p>${esc(c.say)}</p><ul class="bars">${c.bins.map((b) => `<li><span>${b.name}，${b.n} 条</span><i><s style="width:${b.got * 100}%"></s><u style="left:${b.said * 100}%"></u></i><span>${Math.round(b.got * 100)}%</span></li>`).join("")}</ul><p class="mut small">黑条是实际对了多少，蓝线是你当时说的把握。两个挨得越近越好。</p>` : `<p class="mut">${esc(c.say)}</p>`, props.length ? "" : "pan");
}

// ---------- 规则
const NUMS = { metric: ["value", "数字"], fresh: ["maxDays", "天数"], position_max: ["pct", "上限 %"], theme_max: ["pct", "上限 %"], quality: ["min", "最低分"], section: ["min", "最低分（满分 5）"], evidence: ["publishers", "几个独立发布方"] };
const MET = [["odds", "赔率"], ["expectedReturn", "加权回报 %"], ["fcfToProfit", "自由现金流 ÷ 净利润"], ["netDebtToEbitda", "净负债 ÷ EBITDA"], ["shareChange", "两年股本变化 %"], ["ma200Deviation", "偏离 200 周均线 %"], ["pePercentile", "2 年 PE 分位 %"], ["forwardPe", "2 年远期 PE"]];
function viewRules() {
  const p = profile(), act = I.activeRules(p, today()), pend = I.pendingRules(p), k = V("r-type", "metric");
  const card = (r) => { const n = NUMS[r.check.type], editable = n && typeof r.check[n[0]] === "number"; return `<li class="e"><span class="tag ${r.level === "veto" ? "r" : r.level === "gate" ? "a" : "m"}">${I.LEVELS[r.level]}</span><b style="font-size:18px">${esc(r.title)}</b><p style="margin-top:6px">“${esc(r.source.quote)}” <span class="mut small">${esc(r.source.where)}，${r.since} 起</span></p><details><summary class="small">改这条</summary><form data-form="amend" data-id="${esc(r.id)}"><div class="grid">${F(`a-${r.id}-title`, "规则", r.title, { w: 2 })}${editable ? F(`a-${r.id}-num`, n[1], r.check[n[0]], { num: true }) : ""}${F(`a-${r.id}-why`, "为什么改", "", { w: 4, ph: "写一句，以后回头看得懂" })}</div><button style="margin-top:10px">换成新的</button><p class="mut small" style="margin-top:8px">旧的会退役，不会消失。以前的判断还按旧规则看。</p></form></details></li>`; };
  return hero(`<h1>${act.length ? `你有 ${act.length} 条规则在管事` : pend.length ? "这些是你的规则吗" : "先写两三条"}</h1><p class="mut">你说过的才算数。它猜的，要你点头。</p>`)
    + (pend.length ? sec("等你确认", `${pend.length > 1 ? `<div class="row" style="margin-bottom:8px">${btn("accept-all", `${pend.length} 条都对`, {}, "pri")}<span class="mut small">也可以一条条看。</span></div>` : ""}<ul class="j">${pend.map((r) => `<li class="e"><span class="tag ${r.level === "veto" ? "r" : r.level === "gate" ? "a" : "m"}">${I.LEVELS[r.level]}</span><b style="font-size:18px">${esc(r.title)}</b><p style="margin-top:6px">“${esc(r.source.quote)}” <span class="mut small">${esc(r.source.where)}</span></p><div class="row">${btn("accept", "对", { id: r.id }, "pri")}${btn("reject", "不是我的意思", { id: r.id }, "quiet")}</div></li>`).join("")}</ul>`, "pan") : "")
    + (act.length ? sec("生效中", `<ul class="j">${["veto", "gate", "preference"].flatMap((l) => act.filter((r) => r.level === l)).map(card).join("")}</ul>`) : "")
    + sec("加一条", `<form data-form="rule"><div class="grid">${F("r-quote", "用你自己的话说", "", { w: 2, ph: "例：旧价格算出来的都不算数" })}${F("r-title", "规则名", "", { w: 2, ph: "例：价格不能超过 10 天" })}${F("r-level", "多严", "gate", { opts: Object.entries(I.LEVELS), w: 2 })}${F("r-fail", "没过就", "观察", { opts: ["观察", "降低优先级"], w: 2 })}
      ${F("r-type", "怎么查", k, { opts: [["metric", "比数字"], ["fresh", "价格多少天内"], ["position_max", "单只上限"], ["theme_max", "同一主题上限"], ["manual", "提醒我自己看"]], w: 2 })}${k === "metric" ? F("r-metric", "哪个数", "odds", { opts: MET, w: 2 }) + F("r-op", "要", ">", { opts: [[">", "高于"], [">=", "不低于"], ["<", "低于"], ["<=", "不高于"]] }) : ""}${k === "manual" ? "" : F("r-num", k === "metric" ? "多少" : NUMS[k][1], "", { num: true })}</div><button class="pri" style="margin-top:14px">记成规则</button></form>`, act.length ? "pan" : "")
    + (p.changes.length > 1 ? sec("", `<details><summary>改动记录 ${p.changes.length} 条</summary><div><ul class="j">${[...p.changes].reverse().map((c) => `<li class="e">${esc(c.at)}，${esc(c.what)}</li>`).join("")}</ul></div></details>`) : "");
}

// ---------- 问它
function askPack() {
  const c = pickCompany(), q = V("ask-q", "").trim(); if (!c) return null;
  return I.contextPack({ profile: profile(), advice: adviceFor(c), company: c, portfolio: S.draft["ask-port"] && held() ? I.analyse(held()) : null, question: q || "（还没写）", today: today() });
}
function viewAsk() {
  const list = companies(), c = pickCompany(), r = S.ask;
  if (!c) return hero(`<h1>先有公司，才有得问</h1><div class="row">${btn("go", "导入 4.0 数据", { to: "data" }, "pri")}${btn("demo", "先看示例")}</div>`);
  return hero(`<h1>带着你的规则去问</h1><p>它会先读你的规则、这家公司的数字和你以前的判断，再回答。数字没有出处就隐去，像在指挥买卖的话也隐去。</p>`)
    + sec("", `<div class="two"><form data-form="ask"><div class="grid">${F("ask-c", "哪家公司", c.id, { opts: list.map((x) => [x.id, x.name]), w: 4 })}${F("ask-q", "你想问什么", "", { area: true, w: 4, ph: "例：最可能让我看错的是哪一点？" })}</div>${held() ? `<div class="seg" style="margin-top:12px"><label><input type="checkbox" id="ask-port"${S.draft["ask-port"] ? " checked" : ""}>带上我的持仓比例</label></div>` : ""}<div class="row" style="margin-top:14px"><button class="pri"${S.busy ? " disabled" : ""}>${S.busy ? "正在想" : "问 Claude"}</button>${r?.hold ? btn("ask-confirm", "确认，发出去") : ""}</div><p class="mut small" style="margin-top:10px">点了才发。用的是你自己的 Claude 额度，只发下面这些内容。</p><details><summary class="small">看看会发什么</summary><div><pre id="live-pack">${esc(askPack())}</pre></div></details></form>
    <div aria-live="polite">${r ? `${r.err ? `<p class="err">${esc(r.err)}</p>` : ""}${r.text ? `<div class="answer">${esc(r.text)}</div>${r.unknown?.length || r.cut?.length ? `<div class="note"><p>${r.unknown.length ? `有 ${r.unknown.length} 个数字在材料里找不到，已经隐去。` : ""}${r.cut.length ? `有 ${r.cut.length} 句像在指挥买卖，已经隐去。` : ""}</p></div>` : `<p class="mut small" style="margin-top:12px">数字都在材料里出现过。意思对不对，还要你自己看。</p>`}` : ""}` : `<p class="mut">回答会出现在这里。</p>`}</div></div>`);
}
async function doAsk(confirmed) {
  const q = V("ask-q", "").trim(); if (!q) return toast("先写问题。");
  if (S.demo) { S.ask = { err: "示例模式不发请求。退出示例后，用你自己的公司来问。" }; return render(); }
  const pack = askPack(), sample = await Promise.race([Promise.resolve(globalThis.claude?.use?.("sample")), new Promise((ok) => setTimeout(() => ok(null), 8000))]);
  if (!sample) { S.ask = { err: "这里连不上 Claude。展开“看看会发什么”，复制到任意对话里也能用。" }; return render(); }
  const gate = createGate({ transport: async (r) => ({ text: (await sample(r.body, { cache: false })).text, actualUsd: 0 }) }), run = gate.openRun({ id: `ask-${Date.now()}`, entry: "web_ask", instruction: q });
  if (run.parsed.decision === "ask" && !confirmed) { S.ask = { hold: true, err: "这句话里提到花钱或外发，先确认一下再发。" }; return render(); }
  if (confirmed) run.confirm({ source: "ui" });
  await gate.issueGrant({ source: "ui", runId: run.id, kinds: ["model", "egress_private"], targets: ["claude"], maxUsd: 0, maxCalls: 1, expiresAt: Date.now() + 12e4 });
  S.busy = true; S.ask = null; render();
  try { const res = await run.request({ kind: "model", target: "claude", estUsd: 0, dataClass: "private", body: pack }), c = I.checkAnswer(res.text, pack); S.ask = c; }
  catch (e) { S.ask = { err: e instanceof GateDenied ? "你这句话里写了不要联网或不要调用模型，所以没发。去掉那句再问。" : e?.code === "rate_limited" ? "问得太快了，过一会儿再试。" : e?.code === "not_granted" ? "你没有允许这个页面使用 Claude，所以没发。" : "没拿到回答，再试一次。" }; }
  S.busy = false; render();
}

// ---------- 做视频
const mkVideo = () => {
  const c = S.cid === "__demo" ? null : pickCompany(); let src, ev, skipped = [];
  if (!c) { src = structuredClone(__DEMO_VIDEO__); ev = src.evidence; delete src.evidence; }
  else { ev = publicEvidence(c, today()); const d = draftStoryboard({ company: c, advice: adviceFor(c), raw: S.raws[c.id], evidence: ev, unit: V("v-unit", "") }); src = d.storyboard; skipped = d.skipped; }
  const key = c?.id ?? "demo"; for (const s of src.shots) { const t = S.draft[`v-${key}-${s.id}`]; if (t != null) s.narration = t; }
  const r = lint(src, ev); let tl = null, err = null;
  try { const sb = normalize(src); tl = buildTimeline(sb, { lines: linesOf(sb).map((l) => ({ ...l, wav: "", dur: Math.max(0.6, [...l.text].length * 0.2), marks: [...l.text].map((_, i) => ({ i, t: i * 0.2 })) })) }); } catch (e) { err = e.message; }
  return { c, key, src, ev, skipped, r, tl, err };
};
function viewVideo() {
  const x = mkVideo(), list = companies(), bad = [...x.r.errors, ...(x.err ? [x.err] : [])];
  return hero(`<h1>${bad.length ? `还差 ${bad.length} 处，改完才能出片` : "这条可以出片了"}</h1><p>每个数字都要能在公开证据里找到。找不到、像买卖建议、引用了私人材料，都不出片。</p>`)
    + sec("", `<div class="two"><div><div class="grid">${F("v-c", "哪家公司", x.key, { opts: [["__demo", "示例：云杉存储（虚构）"], ...list.map((c) => [c.id, c.name])], w: 2 })}${x.c ? F("v-unit", "数字单位", "", { ph: "例：亿美元" }) : ""}</div><div id="live-lint" style="margin-top:14px">${lintBox(x, bad)}</div>
      ${x.src.shots.map((s, i) => `<div class="shot">${F(`v-${x.key}-${s.id}`, `第 ${i + 1} 个镜头`, s.narration, { area: true })}</div>`).join("")}
      <div class="row">${btn("v-play", "更新预览", {}, "pri")}${btn("v-save", "下载分镜", {}, "")}${btn("v-copy", "复制分镜")}</div></div>
      <div><iframe class="phone" id="phone" title="画面预览" sandbox="allow-scripts"></iframe><p class="mut small" style="margin-top:10px">这是无声预览，节奏是估的，点画面可暂停。下载分镜后发给 Claude，说“用衡研视频流水线出片”，会配音、对字幕、做质检，不花钱。</p></div></div>`);
}
const lintBox = (x, bad) => `${bad.length ? `<ul class="j">${bad.map((e) => `<li class="err">${esc(e)}</li>`).join("")}</ul>` : '<p class="ok">数字有出处，没有买卖建议，片尾齐全。</p>'}${x.skipped.map((s) => `<p class="mut small">没做的镜头：${esc(s)}。</p>`).join("")}`;
function play() {
  const f = $("phone"); if (!f) return; const x = mkVideo(); if (!x.tl) return;
  f.srcdoc = compose(x.tl, { css: __SCENES_CSS__, engine: __ENGINE_JS__, preview: true, fontCss: "https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,100..900&family=Noto+Sans+SC:wght@700;900&display=swap" });
}
const videoFile = () => { const x = mkVideo(); return { x, json: JSON.stringify({ ...x.src, evidence: { ...x.ev, evidence: x.ev.evidence.filter((e) => e.visibility === "public") } }, null, 1) }; };

// ---------- 数据
const backup = () => JSON.stringify({ contract: "hengyan.backup/1", at: stamp(), profile: S.profile, portfolio: S.portfolio, companies: S.raws, log: S.log }, null, 1);
function viewData() {
  return hero(`<h1>数据都在你手里</h1><p>${S.demo ? "现在看的是示例。" : S.store?.kind === "db" ? "存在你的私有空间，只有你自己读得到，换设备登录也在。" : "现在只存在这台设备的浏览器里。清缓存会丢，记得导出备份。"}</p>`)
    + sec("", `<div class="two"><div><h2>从 4.0 导入</h2><p>在衡研 4.0 打开“导出 / 导入”，点“全部公司 JSON”，再点“复制当前内容”，粘到这里。同一家公司会更新，不会重复。</p>${F("paste40", "粘贴 4.0 的内容", "", { area: true })}<button type="button" class="pri" data-act="paste40" style="margin-top:10px">导入</button><details style="margin-top:14px"><summary class="small">我存成了文件</summary><div><input id="file40" type="file" accept=".json,.txt,application/json" aria-label="选择 4.0 导出的文件"></div></details></div>
      <div><h2>备份</h2><p>规则、公司、持仓、日志，全在一个文件里。里面有你的私人信息，别发给别人。</p><div class="row">${btn("backup", "导出备份", {}, "pri")}${btn("backup-copy", "复制备份")}</div><details><summary class="small">从备份恢复</summary><div><input id="fileback" type="file" accept=".json,application/json" aria-label="选择备份文件"><p class="mut small" style="margin-top:8px">日志只能往后接，不能用旧备份覆盖新记录。</p></div></details></div></div>`)
    + (S.demo ? "" : sec("", `<h2>示例</h2><p>四家虚构公司，看看每个页面有数据时的样子。不会动你的数据。</p>${btn("demo", "看示例")}`, "pan"));
}
async function import40(text) {
  let json; try { json = JSON.parse(text); } catch { return toast("格式不对，请粘贴完整的导出内容。"); }
  if (json?.format === "hengyan-3") return toast("这是 3.0 的备份。先导进 4.0，再从 4.0 导过来。", 6000);
  try { I.importAll40(json); } catch (e) { return toast(e.message); }
  if (S.demo) leaveDemo();
  const all = Object.entries(json.all ?? json).filter(([, p]) => p && typeof p === "object" && p.m && p.f && p.a); let n = 0;
  for (const [id, raw] of all) if (await saveCompany(id, raw)) n++;
  if (!n) return; // 原因已经提示过了
  S.cid = all[0][0]; delete S.draft.paste40; toast(`导入了 ${n} 家公司。`); go("today");
}
async function restore(text) {
  let b; try { b = JSON.parse(text); } catch { return toast("这不是备份文件。"); }
  if (b?.contract !== "hengyan.backup/1") return toast("这不是衡研投资经理的备份文件。");
  const v = I.verify(b.log ?? []); if (!v.ok) return toast(`备份里的日志对不上：${v.at}。没有恢复。`, 6000);
  if (S.log.some((e, i) => b.log[i]?.hash !== e.hash)) return toast("现在的日志比备份新，或者不是同一份，没有恢复。", 6000);
  if (S.demo) leaveDemo();
  if (b.profile) await saveProfile(b.profile); if (b.portfolio) await savePortfolio(b.portfolio);
  for (const [id, raw] of Object.entries(b.companies ?? {})) await saveCompany(id, raw);
  for (const e of b.log.slice(S.log.length)) { if (!(await save(docId("j", e.id), { k: "journal", body: e }))) return; S.log = [...S.log, e]; }
  toast("恢复好了。"); go("today");
}
async function offer(filename, data) {
  const d = await Promise.race([Promise.resolve(globalThis.claude?.use?.("downloads")).catch(() => null), new Promise((ok) => setTimeout(() => ok(null), 4000))]);
  if (!d) return copy(data, "这里不能下载，已经复制到剪贴板。");
  try { await d.save({ filename, data }); toast("已保存。"); } catch { toast("没有保存。也可以用旁边的“复制”。"); }
}
async function copy(s, msg = "已复制。") { try { await navigator.clipboard.writeText(s); toast(msg); } catch { toast("浏览器不让复制。"); } }

// ---------- 画面
const DRAW = { today: viewToday, company: viewCompany, portfolio: viewPortfolio, journal: viewJournal, mirror: viewMirror, rules: viewRules, ask: viewAsk, video: viewVideo, data: viewData };
function live() { liveBroke(); liveStress(); if ($("live-conf")) $("live-conf").textContent = $("j-conf").value; const p = $("live-pack"); if (p) p.textContent = askPack(); }
function render() {
  $("nav").innerHTML = VIEWS.map(([k, t]) => `<a href="#${k}"${S.view === k ? ' aria-current="page"' : ""}>${t}</a>`).join("");
  $("bar").hidden = !S.demo && !S.late; $("bar").innerHTML = S.demo ? `示例：投资者、公司和数字都是虚构的。${btn("undemo", "退出示例")}` : esc(S.late);
  if (S.ready || S.demo) $("main").innerHTML = DRAW[S.view]();
  $("where").textContent = S.demo ? "" : S.store?.kind === "db" ? "数据存在你的私有空间。" : S.store ? "数据只存在这台设备。" : "";
  live(); if (S.view === "video") play();
}
let waiting = false; // 有新数据但你正在打字：等你停手再刷新画面
const typing = () => { const e = document.activeElement; return e && $("main").contains(e) && /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName); };
function go(view, id) { if (id && S.raws[id]) S.cid = id; S.view = view; S.asOf = null; if (location.hash.slice(1) !== view) location.hash = view; render(); if (view === "journal" && /^J-/.test(id ?? "")) $(id)?.scrollIntoView({ block: "center" }); else scrollTo(0, 0); }
function enterDemo() { if (S.demo) return; mine = { profile: S.profile, raws: S.raws, portfolio: S.portfolio, log: S.log, store: S.store, cid: S.cid }; Object.assign(S, { demo: true, profile: demoProfile(), raws: demoExport(), portfolio: demoPortfolio(), log: demoJournal(), store: memoryStore(), cid: "k1", draft: {}, ask: null }); go("today"); }
function leaveDemo() { if (!S.demo) return; Object.assign(S, { demo: false, ...mine, draft: {}, ask: null }); }

const ui = { source: "ui" };
const ACT = {
  go: (d) => go(d.to, d.id), demo: enterDemo, undemo: () => { leaveDemo(); go("today"); },
  "new-company": async () => { const id = `n${Date.now().toString(36)}`; if (!await saveCompany(id, { m: { name: "新公司", tk: "", dt: today(), ccy: "USD", type: "通用", cyc: false }, a: {}, f: { vk: "direct" }, n: {}, trk: [], hist: [], ev: [] })) return; S.cid = id; go("company"); toast("先在“更新底稿”里写名称。"); },
  "del-company": async (d) => { if (S.draft["sure-del"] !== d.id) { S.draft["sure-del"] = d.id; return render(); } delete S.draft["sure-del"]; const { [d.id]: _, ...rest } = S.raws; try { await S.store.del(docId("c", d.id)); S.raws = rest; S.cid = null; toast("删掉了。日志还留着。"); } catch { toast("没删掉，再试一次。"); } render(); },
  "add-pos": () => { S.draft["p-add"] = true; render(); $(`p-${(S.portfolio?.positions ?? []).length}-id`)?.focus(); },
  "del-pos": async (d) => { if (await savePortfolio({ ...S.portfolio, positions: S.portfolio.positions.filter((_, i) => i !== Number(d.i)) })) { drop("p-"); render(); } },
  accept: async (d) => { if (await saveProfile(I.decide(profile(), d.id, { ...ui, accept: true, at: today() }))) toast("生效了。"); render(); },
  reject: async (d) => { if (await saveProfile(I.decide(profile(), d.id, { ...ui, accept: false, at: today() }))) toast("好，不会再提。"); render(); },
  "accept-all": async () => { if (await saveProfile(I.pendingRules(profile()).reduce((p, r) => I.decide(p, r.id, { ...ui, accept: true, at: today() }), profile()))) { toast("都生效了。"); go("today"); } },
  take: (d) => settle(d.id, true), leave: (d) => settle(d.id, false), "asof-clear": () => { S.asOf = null; render(); }, "ask-confirm": () => doAsk(true),
  "v-play": render, "v-save": () => { const { x, json } = videoFile(); if (!x.r.ok || x.err) return toast("还有没过的地方，先改好。"); offer(`分镜-${x.src.subject}.json`, json); }, "v-copy": () => { const { x, json } = videoFile(); if (!x.r.ok || x.err) return toast("还有没过的地方，先改好。"); copy(json); },
  paste40: () => import40(V("paste40", "")), backup: () => offer(`衡研备份-${today()}.json`, backup()), "backup-copy": () => copy(backup()),
};
async function settle(id, accept) { const p = I.reflect({ log: S.log, today: today() }).proposals.find((x) => x.id === id); if (await saveProfile(I.decide(I.propose(profile(), p, today()), id, { ...ui, accept, at: today() }))) toast(accept ? "记成规则了。" : "好，不会再提。"); render(); }
const edit = (id, f) => { const raw = structuredClone(S.raws[id]); f(raw); return saveCompany(id, raw); };
const FORM = {
  async judge(d) {
    const c = pickCompany(), a = adviceFor(c), verdict = V("j-verdict", a.verdict), past = I.latestFor(S.log, c.id, today());
    const e = await record({ type: "judgment", company: c.id, name: c.name, verdict, claim: $("j-claim").value.trim(), kill: $("j-kill").value.split(/[；;\n]/).map((s) => s.trim()).filter(Boolean), confidence: Number($("j-conf").value) / 100, reviewAt: $("j-review").value, emotion: V("j-emotion", "平静"),
      tags: $("j-tags").value.split(/[、,，]/).map((s) => s.trim()).filter(Boolean), basis: c.evidence.map((x) => x.id), broke: I.brokenRules(a, verdict), decidedBy: a.draft.decidedBy, ...(past ? { supersedes: past.id } : {}) });
    if (e) { drop("j-"); toast(`记下了，编号 ${e.id}。`); go("journal", e.id); }
  },
  async work(d) { if (await edit(d.id, (raw) => { for (const el of document.querySelectorAll('[id^="w-"]')) { const [g, k] = el.id.slice(2).split(":"), v = el.value.trim(); if (v === "" && raw[g][k] == null) continue; raw[g][k] = v; } })) { drop("w-"); toast("存好了。"); render(); } },
  async evidence(d) { const g = (k) => $(`e-${k}`).value.trim(); if (!g("pub") || !g("title")) return toast("至少写谁发布的、标题。"); if (g("url") && !/^https:\/\//.test(g("url"))) return toast("网址要以 https:// 开头。"); if (await edit(d.id, (raw) => { raw.ev ??= []; const n = Math.max(0, ...raw.ev.map((e) => Number(/\d+$/.exec(e.id ?? "")?.[0] ?? 0))) + 1; raw.ev.push({ id: `S${n}`, t: g("t"), dir: g("dir"), pub: g("pub"), title: g("title"), dd: g("dd"), loc: g("loc"), val: g("val"), url: g("url"), resp: g("resp") }); })) { drop("e-"); toast("加上了。"); render(); } },
  async node(d) { const g = (k) => $(`n-${k}`).value.trim(); if (!g("day") || !g("what")) return toast("写上哪天、看什么。"); if (await edit(d.id, (raw) => { (raw.trk ??= []).push({ day: g("day"), what: g("what"), trig: g("trig") }); })) { drop("n-"); render(); } },
  async "node-done"(d) { const v = $(`nd-${d.i}`).value.trim(); if (!v) return toast("写一句看到了什么。"); if (await edit(d.id, (raw) => { raw.trk[d.i].res = v; })) { drop("nd-"); toast("记下了。"); render(); } },
  async portfolio() {
    const n = document.querySelectorAll(".pos").length, g = (i, k) => $(`p-${i}-${k}`).value.trim(), base = $("p-base").value.trim().toUpperCase() || "USD";
    const positions = Array.from({ length: n }, (_, i) => ({ id: g(i, "id"), name: S.portfolio?.positions?.[i]?.id === g(i, "id") ? S.portfolio.positions[i].name ?? g(i, "id") : companies().find((c) => c.ticker && c.ticker === g(i, "id"))?.name ?? g(i, "id"), value: num(g(i, "value")), currency: g(i, "currency").toUpperCase() || base, fx: num(g(i, "fx")), themes: g(i, "themes").split(/[、,，]/).map((s) => s.trim()).filter(Boolean) })).filter((p) => p.id);
    const wrong = positions.find((p) => !(p.value > 0)); if (wrong) return toast(`${wrong.id} 的市值没写对，要大于 0。`);
    if (new Set(positions.map((p) => p.id)).size !== positions.length) return toast("有两行写了同一只，合成一行再存。");
    if (await savePortfolio({ base, cash: num($("p-cash").value) ?? 0, positions })) { drop("p-"); toast("存好了。"); render(); }
  },
  async outcome(d, by) {
    const note = $(`o-${d.id}`).value.trim(), next = $(`o2-${d.id}`).value, r = by?.value;
    const e = await record(r ? { type: "outcome", ref: d.id, result: r, note } : { type: "review", ref: d.id, note, reviewAt: next || undefined });
    if (e) { drop("o-"); drop("o2-"); toast("记下了。"); render(); }
  },
  async amend(d) {
    const cur = profile().rules.find((r) => r.id === d.id), n = NUMS[cur.check.type], el = $(`a-${d.id}-num`), v = el ? num(el.value) : null, why = $(`a-${d.id}-why`).value.trim();
    if (!why) return toast("写一句为什么改。"); if (el && v == null) return toast("数字没写对。");
    if (await saveProfile(I.amend(profile(), d.id, { title: $(`a-${d.id}-title`).value.trim(), check: el ? { ...cur.check, [n[0]]: v } : cur.check, source: { quote: why, where: "界面修改" } }, { ...ui, at: today() }))) { drop("a-"); toast("换好了。"); render(); }
  },
  async rule() {
    const type = V("r-type", "metric"), title = $("r-title").value.trim(), quote = $("r-quote").value.trim(), n = type === "manual" ? null : num($("r-num").value);
    if (!title || !quote) return toast("规则名和你的原话都要写。"); if (type !== "manual" && n == null) return toast("数字没写对。");
    const check = type === "manual" ? { type, need: title } : type === "metric" ? { type, metric: V("r-metric", "odds"), op: V("r-op", ">"), value: n } : { type, [NUMS[type][0]]: n };
    const id = `u-${Date.now().toString(36)}`, one = I.createProfile({ at: today(), rules: [{ id, title, level: V("r-level", "gate"), origin: "said", onFail: V("r-fail", "观察"), source: { quote, where: "你在这里写的" }, check }] }).rules[0], p = profile();
    if (await saveProfile({ ...p, version: p.version + 1, rules: [...p.rules, one], changes: [...p.changes, { at: today(), what: `你新加了：${title}`, by: "你" }] })) { drop("r-"); toast("生效了。"); render(); }
  },
  ask: () => doAsk(false),
};
const guard = async (f) => { try { await f(); } catch (e) { toast(e?.message ?? "出错了，再试一次。", 5000); } };

document.addEventListener("click", (e) => { const b = e.target.closest("[data-act]"); if (b) { e.preventDefault(); guard(() => ACT[b.dataset.act]({ ...b.dataset })); } });
document.addEventListener("submit", (e) => { const f = e.target.closest("[data-form]"); if (f) { e.preventDefault(); guard(() => FORM[f.dataset.form]({ ...f.dataset }, e.submitter)); } });
document.addEventListener("input", (e) => { const t = e.target; if (t.type === "file") return; S.draft[t.type === "radio" ? t.name : t.id] = t.type === "checkbox" ? t.checked : t.value; live(); if (t.id.startsWith("v-")) { const x = mkVideo(); $("live-lint").innerHTML = lintBox(x, [...x.r.errors, ...(x.err ? [x.err] : [])]); } });
document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.id === "pick" || t.id === "ask-c" || t.id === "v-c") { S.cid = t.value; for (const k of ["pick", "ask-c", "v-c"]) delete S.draft[k]; drop("j-"); drop("w-"); S.ask = null; render(); }
  if (t.id === "r-type") render(); if (t.id === "asof") { S.asOf = t.value && t.value < today() ? t.value : null; delete S.draft.asof; render(); }
  if (t.id === "file40" && t.files[0]) t.files[0].text().then((s) => guard(() => import40(s))); if (t.id === "fileback" && t.files[0]) t.files[0].text().then((s) => guard(() => restore(s)));
});
document.addEventListener("focusout", () => setTimeout(() => { if (waiting && !typing()) { waiting = false; render(); } }, 500));
addEventListener("hashchange", () => { const v = location.hash.slice(1); if (DRAW[v] && v !== S.view) { S.view = v; S.asOf = null; render(); scrollTo(0, 0); } });

function start(kept) {
  if (kept?.draft) Object.assign(S, { draft: kept.draft, cid: kept.cid });
  const v = location.hash.slice(1); if (DRAW[v]) S.view = v;
  globalThis.claude?.hot?.snapshot?.(() => ({ draft: S.draft, cid: S.cid }));
  render();
  const slow = setTimeout(() => { S.late = "还没连上你的私有空间。等一会儿，或者刷新页面。"; render(); }, 10000);
  openStore().then((store) => {
    clearTimeout(slow); S.late = "";
    if (S.demo) mine.store = store; else S.store = store;
    store.open((docs, sure) => {
      const next = fromDocs(docs); if (!sure && !Object.keys(docs).length) return; // 还没跟服务器对上，先不当成“什么都没有”
      if (sure) { S.late = ""; S.sure = true; } if (S.demo) { Object.assign(mine, next); return; }
      const changed = !S.ready || canonical([S.profile, S.portfolio, S.raws, S.log]) !== canonical([next.profile, next.portfolio, next.raws, next.log]);
      Object.assign(S, next, { ready: true }); if (changed) { if (typing()) waiting = true; else render(); }
    }, (why) => { S.sure = false; S.late = why === "slow" ? "网络有点慢，还没读到你的数据。先别写新东西。" : "现在读不到你的数据，刷新页面再试。"; render(); });
  });
}
const hot = globalThis.claude?.hot; if (hot?.ready) hot.ready(start); else start(hot?.data);
