// 发送前授权闸门（P0-1 的边界）。原则：默认拒绝。
//  - 除了抓公开网页，任何出站和敏感动作都要有“额度单”(grant)；额度单只能由界面上的用户操作签发，文本不能签发。
//  - 指令解析、父任务限制、界面开关只会让限制更严；限制永远压过额度单。
//  - 未标注的数据按私密处理；没有报价的付费请求拒绝；未知类型拒绝。
//  - 子任务、重试、并行员工共用同一本账：先在账本里占额度再发送，发完按实际费用结算。上线用 d1Store，不要用内存账本。
//  - source:"ui" 只是防误用；接入时，签发和确认的接口必须只接受登录用户的界面请求，员工和模型的代码里拿不到。
//  - 真实 transport 只交给 createGate，别处拿不到；用 checkers/scan_direct_calls.py 查有没有绕过。
import { parsePolicy, FORBID } from "./policy.mjs";
import { memoryStore } from "./grant-store.mjs";
export const KINDS = ["fetch_public", "model", "paid", "egress_private", "read_private", "publish", "permission", "delete"];
const COSTS = new Set(["model", "paid"]), good = (x) => Number.isFinite(x) && x >= 0;
export class GateDenied extends Error {
  constructor(d) { super(d.reason); this.name = "GateDenied"; this.decision = d; }
}

export function createGate({ transport, now = () => Date.now(), parse = parsePolicy, log = [], store = memoryStore(), newId = () => crypto.randomUUID() }) {
  const done = new Map(), state = new WeakMap(); // 限制放在闭包里，外面拿到的都是副本
  // 只从界面的确认按钮调用。runId 为 null 表示长期额度（如“每天 0.5 美元”），也必须有上限和到期时间
  async function issueGrant({ source, runId = null, kinds, targets = null, maxUsd = 0, maxCalls = Infinity, expiresAt }) {
    if (source !== "ui") throw new Error("额度单只能由界面上的用户操作签发");
    if (!kinds?.length || kinds.some((k) => !KINDS.includes(k))) throw new Error("额度单要写明允许的类型");
    if (!good(maxUsd) || !Number.isFinite(expiresAt) || !(maxCalls > 0)) throw new Error("额度单要有金额上限和到期时间");
    const id = newId();
    await store.insert({ id, runId, kinds: [...kinds], targets, maxUsd, maxCalls, expiresAt });
    return id;
  }
  function make({ id, entry, parentId, parsed, st }) {
    const run = { id, entry, parentId, parsed, get flags() { return new Set([...st.inherited, ...st.own]); },
      child: (o) => openRun({ entry, ...o, parent: run }), request: (r) => request(run, r),
      // 交给另一个进程接着跑：快照只存服务端数据库，不经过浏览器
      snapshot: () => ({ id, entry, parentId, rootId: st.rootId, flags: [...st.inherited, ...st.own], hold: st.hold }),
      // 界面确认。lift 只能解除这条指令自己带来的限制，继承来的要到父任务上解除
      confirm({ source, lift = [] }) { if (source !== "ui") throw new Error("只能在界面上确认"); st.hold = false; lift.forEach((f) => st.own.delete(f)); } };
    state.set(run, st);
    return Object.freeze(run);
  }
  function openRun({ id, entry, instruction = "", restrictions = [], parent = null }) {
    const parsed = parse(instruction), up = parent ? state.get(parent) : null;
    if (parent && !up) throw new Error("父任务不是这个闸门开的");
    return make({ id, entry, parentId: parent?.id ?? null, parsed, st: { rootId: up?.rootId ?? id,
      inherited: new Set(up ? [...up.inherited, ...up.own] : []), own: new Set([...parsed.flags, ...restrictions]),
      hold: (up?.hold ?? false) || parsed.decision === "ask" } }); // 需要先问的指令：确认前什么都不发；子任务继承
  }
  const resumeRun = (s) => make({ ...s, parsed: null, st: { rootId: s.rootId, inherited: new Set(s.flags), own: new Set(), hold: s.hold } });

  async function authorize(st, r) {
    const no = (reason) => ({ ok: false, reason });
    if (!KINDS.includes(r.kind)) return no(`未知类型 ${r.kind}`);
    const need = new Set([r.kind]);
    if (r.dataClass !== "public" && r.kind !== "read_private") need.add("egress_private");
    for (const f of [...st.inherited, ...st.own]) for (const k of need) if ((FORBID[f] ?? []).includes(k)) return no(`policy:${f}`);
    if (st.hold) return no("needs_confirmation");
    if (need.size === 1 && r.kind === "fetch_public") return { ok: true, grant: null };
    if (r.estUsd === undefined ? COSTS.has(r.kind) : !good(r.estUsd)) return no("no_quote");
    const cost = r.estUsd ?? 0;
    let why = "no_grant";
    for (const g of await store.candidates(st.rootId)) {
      if ([...need].some((k) => !g.kinds.includes(k)) || (g.targets && !g.targets.includes(r.target))) continue;
      if (g.revoked || now() >= g.expiresAt) { why = "grant_expired"; continue; }
      if (await store.reserve(g.id, cost, now())) return { ok: true, grant: g.id, cost };
      why = "over_budget";
    }
    return no(why);
  }

  async function send(run, r, key) {
    if (key && !(await store.claim(key))) return refuse(run, r, "duplicate_request"); // 另一个进程正在发或已发过
    try {
      const d = await authorize(state.get(run), r);
      if (!d.ok) return refuse(run, r, d.reason);
      record(run, r, { blocked: false, blocked_by: null, reason: null, grant_id: d.grant });
      const res = await transport(r); // 失败时额度不退：对方可能已经计费，由对账流程处理
      if (d.grant && good(res?.actualUsd)) await store.settle(d.grant, res.actualUsd - d.cost);
      return res;
    } catch (e) { if (key) { done.delete(key); if (e.decision?.reason !== "duplicate_request") await store.release(key); } throw e; }
  }
  const record = (run, r, x) => { const rec = { at: now(), run: run.id, entry: run.entry, kind: r.kind, target: r.target, ...x }; log.push(rec); return rec; }; // 不记正文
  const refuse = (run, r, reason) => { throw new GateDenied(record(run, r, { blocked: true, blocked_by: "gate", reason, grant_id: null })); };
  function request(run, r) {
    r = Object.freeze({ ...r }); // 过闸之后内容不能再改
    // 重试不重复扣费；键里带上任务、类型和目标，别的任务拿不到这份结果
    const key = r.idempotencyKey ? JSON.stringify([state.get(run).rootId, r.kind, r.target, r.idempotencyKey]) : null;
    if (key && done.has(key)) return done.get(key);
    const p = send(run, r, key);
    if (key) done.set(key, p);
    return p;
  }
  return { issueGrant, revokeGrant: (id) => store.revoke(id), openRun, resumeRun, log, grant: (id) => store.get(id) };
}
