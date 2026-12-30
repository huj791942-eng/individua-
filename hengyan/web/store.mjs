// 存数据：能用 Claude 的私有数据库就用它（只有你自己读得到，换设备也在），不行就存在这台设备的浏览器里。
// 每家公司、每条日志各存一份，互不覆盖。
const KEY = "hengyan-pm-v1";
const plain = (x) => JSON.parse(JSON.stringify(x));

function localStore() {
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } };
  return { kind: "local", open(cb) { cb(read(), true); addEventListener("storage", (e) => e.key === KEY && cb(read(), true)); },
    async has(id) { return id in read(); },
    async put(id, body) { localStorage.setItem(KEY, JSON.stringify({ ...read(), [id]: plain(body) })); },
    async del(id) { const all = read(); delete all[id]; localStorage.setItem(KEY, JSON.stringify(all)); } };
}
function dbStore(db, uid) {
  const col = db.collection(`data/users/${uid}`); let chain = Promise.resolve();
  const queue = (f) => { const p = chain.then(f); chain = p.catch(() => {}); return p; }; // 一次只写一件
  return { kind: "db",
    open(cb, fail) {
      const timer = setTimeout(() => fail("slow"), 10000);
      col.onSnapshot((s) => { if (!s.metadata.fromCache) clearTimeout(timer); cb(Object.fromEntries(s.docs.map((d) => [d.id, plain(d.data())])), !s.metadata.fromCache); }, (e) => { clearTimeout(timer); fail(e?.code ?? "unavailable"); });
    },
    async has(id) { return (await col.doc(id).get()).exists; },
    put: (id, body) => queue(() => col.doc(id).set(plain(body))), del: (id) => queue(() => col.doc(id).delete()) };
}
export const memoryStore = () => ({ kind: "demo", open() {}, async has() { return false; }, async put() {}, async del() {} });
export async function openStore() {
  try {
    const [db, user] = await Promise.all([globalThis.claude?.use?.("db"), globalThis.claude?.use?.("user")]), uid = db && (await user?.id());
    if (uid) return dbStore(db, uid);
  } catch { /* 用不了就退回本机 */ }
  return localStore();
}
// 文档编号只留字母、数字、减号，其余写成 _十六进制，不同的名字不会撞到一起
export const docId = (prefix, id) => `${prefix}-${[...new TextEncoder().encode(id)].map((b) => (/[A-Za-z0-9-]/.test(String.fromCharCode(b)) ? String.fromCharCode(b) : `_${b.toString(16).padStart(2, "0")}`)).join("")}`;
// 一份文档最多 256 KB。底稿太大时，从最旧的历史备忘录删起；删完还大就不存，告诉你
const size = (o) => new TextEncoder().encode(JSON.stringify(o)).length;
export function fit(raw, max = 240000) {
  if (size(raw) <= max) return { raw, cut: 0 };
  const b = plain(raw); let cut = 0; for (const h of Array.isArray(b.hist) ? b.hist : []) { if (size(b) <= max) break; if (h?.memo) { delete h.memo; cut++; } }
  return size(b) <= max ? { raw: b, cut } : null;
}
