// 额度单账本。memoryStore 只适合单进程和测试；上线用 d1Store（Cloudflare D1 / SQLite 写法），
// 因为并行任务可能跑在不同进程里，内存账本会各记各的，合起来就超支。
export function memoryStore() {
  const g = new Map(), claims = new Set();
  return {
    async insert(x) { g.set(x.id, { ...x, usedUsd: 0, calls: 0, revoked: false }); },
    async candidates(rootId) { return [...g.values()].filter((x) => x.runId === null || x.runId === rootId).map((x) => ({ ...x })); },
    async reserve(id, cost, now) { const x = g.get(id); if (!x || x.revoked || now >= x.expiresAt || x.calls + 1 > x.maxCalls || x.usedUsd + cost > x.maxUsd + 1e-9) return false; x.usedUsd += cost; x.calls += 1; return true; },
    async settle(id, delta) { g.get(id).usedUsd += delta; },
    async revoke(id) { const x = g.get(id); if (x) x.revoked = true; },
    async get(id) { return { ...g.get(id) }; },
    async claim(key) { return claims.has(key) ? false : !!claims.add(key); },
    async release(key) { claims.delete(key); },
  };
}
// 只新增两张表，不动旧表；回退：DROP TABLE gate_grants; DROP TABLE gate_claims;
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS gate_grants (id TEXT PRIMARY KEY, run_id TEXT, kinds TEXT NOT NULL, targets TEXT, max_usd REAL NOT NULL, max_calls INTEGER,
    expires_at INTEGER NOT NULL, used_usd REAL NOT NULL DEFAULT 0, calls INTEGER NOT NULL DEFAULT 0, revoked INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS gate_claims (key TEXT PRIMARY KEY)`];
export function d1Store(db) {
  const run = (sql, ...a) => db.prepare(sql).bind(...a).run(), changed = (r) => (r.meta?.changes ?? 0) === 1;
  const row = (x) => x && { id: x.id, runId: x.run_id, kinds: JSON.parse(x.kinds), targets: x.targets ? JSON.parse(x.targets) : null, maxUsd: x.max_usd,
    maxCalls: x.max_calls ?? Infinity, expiresAt: x.expires_at, usedUsd: x.used_usd, calls: x.calls, revoked: !!x.revoked };
  return {
    async insert(x) { await run("INSERT INTO gate_grants (id, run_id, kinds, targets, max_usd, max_calls, expires_at) VALUES (?,?,?,?,?,?,?)", x.id, x.runId, JSON.stringify(x.kinds), x.targets ? JSON.stringify(x.targets) : null, x.maxUsd, Number.isFinite(x.maxCalls) ? x.maxCalls : null, x.expiresAt); },
    async candidates(rootId) { return (await db.prepare("SELECT * FROM gate_grants WHERE run_id IS NULL OR run_id = ?").bind(rootId).all()).results.map(row); },
    // 检查和扣减在同一条语句里完成，两个进程同时抢也只有额度够的那个成功
    async reserve(id, cost, now) { return changed(await run("UPDATE gate_grants SET used_usd = used_usd + ?1, calls = calls + 1 WHERE id = ?2 AND revoked = 0 AND expires_at > ?3 AND used_usd + ?1 <= max_usd + 1e-9 AND (max_calls IS NULL OR calls < max_calls)", cost, id, now)); },
    async settle(id, delta) { await run("UPDATE gate_grants SET used_usd = used_usd + ? WHERE id = ?", delta, id); },
    async revoke(id) { await run("UPDATE gate_grants SET revoked = 1 WHERE id = ?", id); },
    async get(id) { return row(await db.prepare("SELECT * FROM gate_grants WHERE id = ?").bind(id).first()); },
    async claim(key) { return changed(await run("INSERT OR IGNORE INTO gate_claims (key) VALUES (?)", key)); },
    async release(key) { await run("DELETE FROM gate_claims WHERE key = ?", key); },
  };
}
