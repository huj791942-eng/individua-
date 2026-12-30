import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { sha256, canonical } from "../core/hash.mjs";
import { append, verify, replay, forNewResearch, latestFor } from "../investor/journal.mjs";

const J = (o = {}) => ({ type: "judgment", company: "DEMOA", verdict: "观察", claim: "三季报自由现金流转正", confidence: 0.7, kill: ["连续两季自由现金流为负"], reviewAt: "2026-11-15", ...o });
const day = (d) => `${d}T10:00:00.000Z`;
const build = (...xs) => xs.reduce((log, [e, d]) => append(log, e, day(d)), []);

test("指纹算法与 Node 自带的一致（中文、空串、长文本、边界长度）", () => {
  for (const s of ["", "abc", "现金流·商业模式·护城河", "x".repeat(55), "x".repeat(56), "x".repeat(64), "衡".repeat(5000)])
    assert.equal(sha256(s), createHash("sha256").update(s).digest("hex"));
  assert.equal(canonical({ b: 1, a: [2, { d: 3, c: null }] }), canonical({ a: [2, { c: null, d: 3 }], b: 1 }));
});
test("缺关键内容就不让写：没证伪条件、把握 100%、复核日在过去、结论不在三档里", () => {
  for (const bad of [{ kill: [] }, { kill: [" "] }, { confidence: 1 }, { confidence: 0 }, { reviewAt: "2026-01-01" }, { verdict: "买入" }, { claim: " " }, { company: "" }, { emotion: "开心" }])
    assert.throws(() => append([], J(bad), day("2026-10-01")));
});
test("不能倒填时间，也不能自己写编号和指纹", () => {
  const log = build([J(), "2026-10-05"]);
  assert.throws(() => append(log, J(), day("2026-10-04")), /倒填/);
  assert.throws(() => append(log, J({ at: day("2026-01-01") }), day("2026-10-06")), /系统填写/);
  const b = append(log, J({ about: "2026-08-01" }), day("2026-10-06"));
  assert.equal(b[1].backfilled, true);
});
test("改过、删过、调换过任何一条都查得出来", () => {
  const log = build([J(), "2026-10-01"], [J({ company: "DEMOB" }), "2026-10-02"], [{ type: "status", ref: "J-0001", status: "失效", reason: "现金流又转负" }, "2026-10-03"]);
  assert.deepEqual(verify(log), { ok: true, count: 3, head: log[2].hash });
  assert.equal(verify(log.map((e, i) => (i === 0 ? { ...e, confidence: 0.5 } : e))).at, "J-0001");
  assert.equal(verify([log[0], log[2]]).ok, false);
  assert.equal(verify([log[1], log[0], log[2]]).ok, false);
  assert.throws(() => { log[0].confidence = 0.1; }, TypeError);
  assert.deepEqual(verify(JSON.parse(JSON.stringify(log))).ok, true); // 存盘再读回来仍然对得上
});
test("回放：能看到那一天的看法，看不到之后才知道的事", () => {
  const log = build([J(), "2026-10-01"], [J({ verdict: "优先研究", supersedes: "J-0001" }), "2026-10-20"], [{ type: "outcome", ref: "J-0002", result: "错", note: "现金流没转正" }, "2026-11-16"]);
  assert.equal(replay(log, "2026-10-10").get("J-0001").status, "有效");
  assert.equal(replay(log, "2026-10-10").has("J-0002"), false);
  assert.equal(replay(log, "2026-10-25").get("J-0001").status, "被取代");
  assert.equal(replay(log, "2026-11-30").get("J-0002").status, "失效");
  assert.equal(replay(log, "2026-11-15").get("J-0002").overdue, false);
});
test("AT-12：新研究只引用标了日期和状态的历史判断；失效和被取代的不进来，并说明原因", () => {
  const log = build([J(), "2026-10-01"], [J({ verdict: "优先研究", supersedes: "J-0001" }), "2026-10-20"], [J({ company: "DEMOB", claim: "毛利率守住四成" }), "2026-10-21"], [{ type: "status", ref: "J-0003", status: "失效", reason: "毛利率掉到三成" }, "2026-10-22"]);
  const a = forNewResearch(log, { company: "DEMOA", at: "2026-10-30" });
  assert.deepEqual(a.include.map((x) => [x.id, x.label]), [["J-0002", "历史判断（2026-10-20，有效）"]]);
  assert.match(a.excluded[0].why, /被取代.*J-0002/);
  const b = forNewResearch(log, { company: "DEMOB", at: "2026-10-30" });
  assert.equal(b.include.length, 0);
  assert.match(b.excluded[0].why, /失效：毛利率掉到三成/);
  assert.equal(forNewResearch(log, { company: "DEMOB", at: "2026-10-21" }).include.length, 1); // 当时它还有效
  assert.equal(latestFor(log, "DEMOB", "2026-10-30"), null);
});
test("只能取代同一家公司、还有效的判断", () => {
  const log = build([J(), "2026-10-01"], [J({ supersedes: "J-0001" }), "2026-10-02"]);
  assert.throws(() => append(log, J({ supersedes: "J-0001" }), day("2026-10-03")), /已经被取代/);
  assert.throws(() => append(log, J({ company: "DEMOB", supersedes: "J-0002" }), day("2026-10-03")), /同一家公司/);
  assert.throws(() => append(log, { type: "outcome", ref: "J-0009", result: "对" }, day("2026-10-03")), /找不到/);
});
test("时区：西半球晚上写的判断当天就能看到；换时区后不会被当成倒填", () => {
  const j = { type: "judgment", company: "k1", verdict: "观察", claim: "三季度自由现金流为正", confidence: 0.7, kill: ["连续两季为负"], reviewAt: "2027-03-01" };
  const a = append([], j, "2026-12-30T20:00:00.000-05:00"); // 世界时已经是 31 日
  assert.equal(replay(a, "2026-12-30").size, 1); assert.equal(replay(a, "2026-12-29").size, 0);
  const b = append(a, { ...j, company: "k2" }, "2026-12-30T17:30:00.000-08:00"); assert.equal(b.length, 2); // 钟面更早，实际晚半小时
  assert.equal(replay(b, "2026-12-30").size, 2); assert.ok(verify(b).ok);
  assert.throws(() => append(b, { ...j, company: "k3" }, "2026-12-30T17:00:00.000-08:00"), /倒填/);
});
