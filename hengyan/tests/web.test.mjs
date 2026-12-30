import test from "node:test";
import assert from "node:assert/strict";
import { docId, fit } from "../web/store.mjs";
test("文档编号：只有字母数字减号下划线，不同名字不撞", () => {
  const ids = ["DEMOA", "0700.HK", "0700_HK", "0700/HK", "青禾", "青_禾", "a_2eb", "a.b"].map((x) => docId("c", x));
  assert.equal(new Set(ids).size, ids.length); ids.forEach((x) => assert.match(x, /^[A-Za-z0-9_-]+$/));
});
test("底稿太大：先删最旧的历史备忘录，实在存不下就说存不下", () => {
  const raw = { m: { name: "x" }, hist: Array.from({ length: 5 }, (_, i) => ({ d: `2026-0${i + 1}-01`, memo: "字".repeat(30000) })) }, r = fit(raw);
  assert.ok(r.cut > 0 && r.cut < 5); assert.equal(r.raw.hist[0].memo, undefined); assert.ok(r.raw.hist[4].memo); assert.equal(raw.hist[0].memo.length, 30000, "不能改动原件"); assert.equal(fit({ m: {}, n: "字".repeat(100000) }), null);
});
