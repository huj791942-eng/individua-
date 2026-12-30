// SHA-256（同步、零依赖）。判断日志的指纹链用它；浏览器自带的 crypto.subtle 是异步的，放进只增不改的写入里不方便。
const K = new Uint32Array(64), H0 = new Uint32Array(8);
{ // 常量由前 64 个质数的立方根 / 前 8 个质数的平方根的小数部分得出
  let n = 0;
  for (let p = 2; n < 64; p++) {
    let prime = true;
    for (let d = 2; d * d <= p; d++) if (p % d === 0) { prime = false; break; }
    if (!prime) continue;
    if (n < 8) H0[n] = (Math.sqrt(p) % 1) * 2 ** 32;
    K[n++] = (Math.cbrt(p) % 1) * 2 ** 32;
  }
}
const rotr = (x, n) => (x >>> n) | (x << (32 - n));

export function sha256(text) {
  const src = new TextEncoder().encode(text), len = src.length;
  const buf = new Uint8Array((((len + 8) >> 6) + 1) * 64), dv = new DataView(buf.buffer);
  buf.set(src); buf[len] = 0x80;
  dv.setUint32(buf.length - 8, Math.floor((len * 8) / 2 ** 32)); dv.setUint32(buf.length - 4, (len * 8) >>> 0);
  const h = H0.slice(), w = new Uint32Array(64);
  for (let o = 0; o < buf.length; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15], b = w[i - 2];
      w[i] = w[i - 16] + (rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3)) + w[i - 7] + (rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10));
    }
    let [a, b, c, d, e, f, g, k] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (k + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      k = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    [a, b, c, d, e, f, g, k].forEach((v, i) => { h[i] += v; });
  }
  return [...h].map((x) => x.toString(16).padStart(8, "0")).join("");
}
// 键排序后再算指纹，字段顺序不同不影响结果
export const canonical = (v) => Array.isArray(v) ? `[${v.map(canonical).join(",")}]`
  : v && typeof v === "object" ? `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`
  : JSON.stringify(v ?? null);
