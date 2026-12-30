// 画面引擎：每一帧只由时间 t 决定，拖到哪一秒都一样。HyperFrames 渲染、浏览器预览用的是同一份。
(function () {
  const TL = window.HY_TIMELINE, $ = (id) => document.getElementById(id);
  const clamp = (x) => Math.max(0, Math.min(1, x)), P = (t, at, dur) => clamp((t - at) / dur);
  const out = (x) => 1 - (1 - x) ** 4, inOut = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2), back = (x) => (x <= 0 ? 0 : 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2);
  const spring = (t) => (t <= 0 ? 0 : 1 - Math.exp(-4.2 * t) * Math.cos(8.5 * t)); // 秤杆摆一下再停住
  const el = (tag, cls, parent, css) => { const e = document.createElement(tag); if (cls) e.className = cls; Object.assign(e.style, css); parent.appendChild(e); return e; };
  const txt = (tag, cls, parent, s, css) => { const e = el(tag, cls, parent, css); e.textContent = s; return e; };
  const move = (e, x, y, s = 1, r = 0) => { e.style.transform = `translate(${x.toFixed(2)}px,${y.toFixed(2)}px) rotate(${r.toFixed(3)}deg) scale(${s.toFixed(4)})`; };
  const show = (e, o) => { e.style.opacity = o.toFixed(3); };
  // 数字：滚动时位数不变，停住后和原文逐字一致
  const number = (parent, cls, shown, css) => {
    const e = el("div", `n ${cls}`, parent, css), m = shown.match(/^([-+−]?)([\d,]*\d(?:\.\d+)?)(\s*)(.*)$/);
    if (!m) { e.textContent = shown; return () => {}; }
    const v = Number(m[2].replace(/,/g, "")), d = (m[2].split(".")[1] ?? "").length, head = document.createTextNode(""), unit = m[4] && m[4] !== "%" ? document.createElement("small") : null;
    e.appendChild(head); if (unit) { unit.textContent = m[4]; e.appendChild(unit); }
    return (p) => { const now = p >= 1 ? m[2] : (v * p).toFixed(d), sign = p >= 1 || Number(now) ? (m[1] ? (m[1] === "+" ? "+" : "−") : "") : ""; head.textContent = `${sign}${now}${m[4] === "%" ? "%" : ""}`; }; // 滚到 0 时不带正负号
  };
  const fit = (e, max) => { const w = e.scrollWidth; if (w > max) e.style.fontSize = `${Math.floor((parseFloat(getComputedStyle(e).fontSize) * max) / w)}px`; };
  const sign = (v) => (v < 0 ? "down" : "up"), label = (v, unit) => `${v < 0 ? "-" : "+"}${Math.abs(v)} ${unit}`;
  const at = (x, d) => (x.at ?? d);

  const SCENES = {
    balance(st, v) {
      st.classList.add("scale");
      const big = txt("h2", "abs", st, v.title ?? "", { fontSize: "150px", top: "-20px" }); fit(big, 936); // 第一帧就有字，封面和划走前那一眼都靠它
      const cx = 540, cy = 370, R = 285, svg = `<svg viewBox="0 0 1080 1100"><g fill="none" stroke="#e8ecee" stroke-linecap="round"><path d="M540 370V1060" stroke-width="16"/><path d="M400 1060H680" stroke-width="16"/><path class="beam" stroke-width="22"/><path class="s1" stroke-width="6"/><path class="s2" stroke-width="6"/></g><circle cx="540" cy="370" r="30" fill="#d39a2f"/></svg>`;
      st.insertAdjacentHTML("beforeend", svg);
      const q = (s) => st.querySelector(s), beam = q(".beam"), ropes = [q(".s1"), q(".s2")];
      const pans = [v.left, v.right].map((x) => { const p = el("div", "pan", st); txt("em", "", p, x.label); const set = number(p, x.show.trim().startsWith("-") ? "down" : "up", x.show); set(1); fit(p.lastChild, 410); return { p, set, a: at(x, 0.4) }; });
      return (t) => {
        const ang = (-9 * spring(t - pans[0].a) + 22 * spring(t - pans[1].a)) * (Math.PI / 180) * (1 + 0.012 * Math.sin(t * 1.7)), dx = Math.cos(ang) * R, dy = Math.sin(ang) * R;
        beam.setAttribute("d", `M${cx - dx} ${cy - dy}L${cx + dx} ${cy + dy}`);
        [[cx - dx, cy - dy], [cx + dx, cy + dy]].forEach(([x, y], i) => { const k = out(P(t, pans[i].a - 0.25, 0.5)), len = 190; ropes[i].setAttribute("d", `M${x} ${y}L${x - 120} ${y + len}M${x} ${y}L${x + 120} ${y + len}`); ropes[i].style.opacity = k; pans[i].p.style.left = `${x - 72 - 220}px`; pans[i].p.style.top = `${y + len}px`; show(pans[i].p, k); move(pans[i].p, 0, (1 - k) * -60); pans[i].set(out(P(t, pans[i].a, 0.9))); });
      };
    },
    statement(st, v) {
      const L = v.lines.map((l, i) => { const row = el("div", "say", st, { top: `${300 + i * 320}px`, fontSize: "178px" }), s = txt("span", "", row, l.text); fit(row, 936); const size = parseFloat(getComputedStyle(row).fontSize); s.textContent = ""; const chars = [...l.text].map((c) => txt("span", "", s, c)); const u = l.strike ? el("u", "", row, { top: `${size * 0.72}px`, width: `${size * [...l.text].length + 20}px` }) : null; return { row, chars, u, a: at(l, 0.3), strike: l.strike }; });
      return (t) => L.forEach((l, i) => { l.chars.forEach((c, k) => { const p = out(P(t, l.a - 0.12 + k * 0.045, 0.4)); show(c, p); move(c, 0, (1 - p) * 90, 1, (1 - p) * 6); }); if (l.u) { const next = L[i + 1]?.a ?? l.a + 1.2; const p = inOut(P(t, next - 0.45, 0.35)); l.u.style.transform = `rotate(-2deg) scaleX(${p})`; l.row.style.opacity = 1 - 0.45 * p; } });
    },
    waterfall(st, v) {
      txt("h2", "abs", st, v.title);
      const items = [...v.steps, { ...v.total, total: true }], W = 936, gap = 44, w = (W - gap * (items.length - 1)) / items.length, top = 250, H = 760;
      let run = 0; const box = items.map((s) => { const from = s.total ? 0 : run, to = s.total ? s.value : run + s.value; run = to; return { ...s, from, to }; });
      const hi = Math.max(0, ...box.flatMap((b) => [b.from, b.to])), lo = Math.min(0, ...box.flatMap((b) => [b.from, b.to])), y = (x) => top + 110 + ((hi - x) / (hi - lo)) * (H - 210);
      const zero = el("div", "zero", st, { top: `${y(0) - 2}px` });
      const B = box.map((b, i) => { const x = i * (w + gap), bar = el("div", "col", st, { left: `${x}px`, width: `${w}px`, background: b.value < 0 ? "var(--red)" : "var(--jade)" }), down = b.to < b.from, val = el("div", "abs", st, { left: `${x - 30}px`, width: `${w + 60}px`, textAlign: "center" }), set = number(val, sign(b.value), label(b.value, v.unit), { fontSize: "86px" }); set(1); fit(val.firstChild, w + 4); const tag = txt("div", "tick", st, b.label, { left: `${x - 20}px`, width: `${w + 40}px`, top: `${b.from > 0 || b.to > 0 ? y(0) + 22 : y(0) - 74}px` }); if (down && b.from > 0) tag.style.top = `${y(b.from) - 78}px`; const link = i < box.length - 1 ? el("div", "link", st, { left: `${x + w}px`, width: `${gap}px`, top: `${y(b.to) - 2}px` }) : null; return { ...b, bar, val, set, tag, link, down, a: at(b, 0.4 + i * 0.8) }; });
      return (t) => { zero.style.transform = `scaleX(${out(P(t, 0.15, 0.6))})`; B.forEach((b) => { const p = inOut(P(t, b.a, 0.75)), cur = b.from + (b.to - b.from) * p, y1 = y(Math.max(b.from, cur)), y2 = y(Math.min(b.from, cur)); b.bar.style.top = `${y1}px`; b.bar.style.height = `${Math.max(0, y2 - y1)}px`; const o = out(P(t, b.a - 0.1, 0.35)); show(b.tag, o); show(b.val, o); b.val.style.top = `${b.down ? y2 + 14 : y1 - 112}px`; b.set(p); if (b.link) show(b.link, P(t, b.a + 0.7, 0.2)); }); };
    },
    bars(st, v) {
      txt("h2", "abs", st, v.title);
      const n = v.items.length, gap = 60, w = (936 - gap * (n - 1)) / n, hi = Math.max(0, ...v.items.map((x) => x.value)), lo = Math.min(0, ...v.items.map((x) => x.value)), top = 330, H = 600, y = (x) => top + ((hi - x) / (hi - lo || 1)) * H;
      const zero = el("div", "zero", st, { top: `${y(0) - 2}px` });
      const B = v.items.map((b, i) => { const x = i * (w + gap), bar = el("div", "col", st, { left: `${x}px`, width: `${w}px`, background: b.value < 0 ? "#ff6a57" : "#35c3a4" }), val = el("div", "abs", st, { left: `${x - 28}px`, width: `${w + 56}px`, textAlign: "center" }), set = number(val, sign(b.value), label(b.value, v.unit), { fontSize: "88px" }); set(1); fit(val.firstChild, w + 20); const tag = txt("div", "tick n", st, b.label, { left: `${x}px`, width: `${w}px`, fontSize: "50px", top: `${b.value < 0 ? y(0) - 76 : y(0) + 18}px` }); return { ...b, bar, val, set, tag, a: at(b, 0.4 + i * 0.6) }; });
      return (t) => { zero.style.transform = `scaleX(${out(P(t, 0.1, 0.6))})`; B.forEach((b, i) => { const p = back(P(t, b.a - 0.05, 0.7)), h = Math.abs(y(b.value) - y(0)) * p; b.bar.style.top = `${b.value < 0 ? y(0) : y(0) - h}px`; b.bar.style.height = `${Math.max(0, h)}px`; show(b.tag, out(P(t, 0.2 + i * 0.1, 0.4))); show(b.val, out(P(t, b.a - 0.05, 0.3))); b.val.style.top = `${b.value < 0 ? y(0) + h + 12 : y(0) - h - 116}px`; b.set(out(P(t, b.a, 0.7))); }); };
    },
    gauges(st, v) {
      txt("h2", "abs", st, v.title);
      const G = v.items.map((g, i) => { const row = el("div", "gauge", st, { top: `${190 + i * 480}px` }); txt("div", "t", row, g.label); const set = number(row, "", g.show), bar = el("div", "bar", row), dot = el("div", "dot", bar), ends = el("div", "ends", row); g.ends.forEach((e) => txt("span", "", ends, e)); return { row, set, dot, a: at(g, 0.4 + i), pos: clamp((g.value - g.min) / (g.max - g.min)) }; });
      return (t) => G.forEach((g) => { const o = out(P(t, g.a - 0.3, 0.45)), p = inOut(P(t, g.a, 1)); show(g.row, o); move(g.row, 0, (1 - o) * 50); g.set(p); g.dot.style.left = `${g.pos * p * 100}%`; });
    },
    rules(st, v) {
      txt("h2", "abs", st, v.title);
      const word = { pass: "过", fail: "没过", unknown: "不知道" }, color = { pass: "#35c3a4", fail: "#ff6a57", unknown: "#d39a2f" };
      const R = v.items.map((r, i) => { const row = el("div", "rule", st, { top: `${210 + i * 260}px` }); const s = txt("span", "", row, r.text); s.style.whiteSpace = "nowrap"; fit(s, 680); const b = txt("div", "stamp", row, word[r.status], { color: color[r.status], fontSize: word[r.status].length > 2 ? "52px" : "72px" }); return { row, b, a: at(r, 0.6 + i * 0.8), k: i }; });
      return (t) => R.forEach((r) => { const o = out(P(t, 0.25 + r.k * 0.14, 0.5)); show(r.row, o); move(r.row, (1 - o) * 80, 0); const p = P(t, r.a, 0.22); show(r.b, p > 0 ? 1 : 0); move(r.b, 0, 0, 1 + 1.3 * (1 - out(p)), -7); });
    },
    verdict(st, v) {
      const seal = el("div", "seal", st), s = txt("span", "", seal, v.word, { fontSize: "300px", whiteSpace: "nowrap", letterSpacing: "0.04em" }); fit(s, 820);
      const U = v.until.map((u, i) => { const row = el("div", "until", st, { top: `${660 + i * 140}px` }); el("i", "", row); const x = txt("span", "", row, u.text); x.style.whiteSpace = "nowrap"; fit(x, 820); return { row, a: at(u, 1 + i * 0.6) }; }), a = at(v, 0.4);
      return (t) => { const p = P(t, a, 0.24); show(seal, p > 0 ? 1 : 0); const hit = t - a - 0.24, shake = hit > 0 ? Math.exp(-14 * hit) * Math.sin(70 * hit) * 10 : 0; move(seal, shake, 0, 1 + 0.9 * (1 - out(p)), -3); U.forEach((u) => { const o = out(P(t, u.a - 0.1, 0.45)); show(u.row, o); move(u.row, (1 - o) * -60, 0); }); };
    },
    end(st, v) {
      st.classList.add("fin");
      const h = txt("h1", "", st, TL.brand, { top: "150px" }), beam = el("div", "abs", st, { top: "470px", left: "0", width: "936px", height: "16px", background: "#d39a2f", borderRadius: "8px" });
      const rows = [[v.disclaimer, 58, 560], [v.asof, 48, 670], [v.note ?? "", 48, 745]].map(([s, size, top]) => { const p = txt("p", "", st, s, { top: `${top}px`, fontSize: `${size}px`, color: size > 50 ? "#fff" : "#a9b4c0", whiteSpace: "nowrap" }); fit(p, 936); return p; });
      return (t) => { const o = out(P(t, 0.15, 0.6)); show(h, o); move(h, 0, (1 - o) * 60); beam.style.transform = `scaleX(${out(P(t, 0.3, 0.8))}) rotate(${(1 - spring(t - 0.5)) * -3}deg)`; rows.forEach((r, i) => { const p = out(P(t, 0.5 + i * 0.15, 0.5)); show(r, p); }); };
    },
  };
  const THEME = { balance: "dark", statement: "", waterfall: "", bars: "dark", gauges: "", rules: "dark", end: "dark" }, VERDICT = { 优先研究: "jade", 观察: "brass", 降低优先级: "red" };

  const shots = TL.shots.map((s, i) => { const e = $(`shot-${s.id}`); e.className = `clip shot ${s.visual.kind === "verdict" ? VERDICT[s.visual.word] : THEME[s.visual.kind]}`; const stage = el("div", "stage", e); return { ...s, e, stage, draw: SCENES[s.visual.kind](stage, s.visual), i }; });
  const segs = shots.map(() => el("b", "", el("i", "", $("bars"))));
  const caps = TL.captions.map((c, i) => { const e = $(`cap-${i}`), p = el("p", "", e); const chars = [...c.text].map((ch) => txt("span", "", p, ch)); fit(p, 960); return { ...c, e, chars }; });

  function renderAt(t) {
    for (const s of shots) {
      const lt = t - s.start, on = lt >= 0 && lt < s.dur + 0.001 && t <= TL.duration + 0.05;
      s.e.style.visibility = on ? "visible" : "hidden"; if (!on) continue;
      const k = s.i ? inOut(P(lt, 0, 0.45)) : 1; // 新镜头从下往上推进来，盖住上一个
      s.e.style.clipPath = k < 1 ? `inset(${((1 - k) * 100).toFixed(3)}% 0 0 0)` : "none";
      const drift = 1 + 0.018 * clamp(lt / s.dur); s.stage.style.transform = `translateY(${((1 - k) * 120).toFixed(2)}px) scale(${drift.toFixed(5)})`;
      s.draw(lt);
    }
    const cur = shots.findLast((s) => t >= s.start + (s.i ? 0.36 : 0)) ?? shots[0]; $("head").style.color = /dark/.test(cur.e.className) ? "#a9b4c0" : /jade|red/.test(cur.e.className) ? "#fff" : "#3c4656";
    segs.forEach((b, i) => { b.style.transform = `scaleX(${clamp((t - shots[i].start) / shots[i].solo).toFixed(4)})`; });
    for (const c of caps) { const on = t >= c.start && t < c.end; c.e.style.visibility = on ? "visible" : "hidden"; if (on) c.chars.forEach((ch, i) => { ch.style.color = t >= c.marks[i] - 0.03 ? "#fff" : "#75808d"; }); }
  }
  window.HY_RENDER = renderAt;
  window.addEventListener("hf-seek", (e) => renderAt(e.detail.time));
  renderAt(0);
})();
