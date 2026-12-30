// 时间线：一切以真实配音为准。镜头长度、字幕起止、画面动作都由“这个字是第几秒说出来的”决定，不靠估算。
const LEAD = 0.3, GAP = 0.24, TAIL = 0.5, OVERLAP = 0.45, MAX_WIDTH = 16, MIN_CUE = 0.85;
export const sentences = (text) => (text.match(/[^。！？!?]+[。！？!?]*/g) ?? []).map((s) => s.trim()).filter(Boolean);
export const linesOf = (sb) => sb.shots.flatMap((s) => sentences(s.narration).map((text, k) => ({ id: `${s.id}-${k + 1}`, text })));
const width = (s) => [...s].reduce((n, c) => n + (c.codePointAt(0) < 128 ? 0.5 : 1), 0);

// 切字幕：先按标点，再合并太短的，最后切太长的；数字和英文不从中间断开
export function splitCaption(text) {
  const units = [...text.matchAll(/[A-Za-z0-9.%+\-−,∶:]+|\s+|[\s\S]/gu)].map((m) => ({ s: m[0], i: m.index }));
  const parts = [[]];
  for (const u of units) { parts.at(-1).push(u); if (/[，。！？；：、,!?;]/.test(u.s)) parts.push([]); }
  const w = (p) => width(p.map((u) => u.s).join("").replace(/[，。！？；：、,!?;]+$/u, "").trim());
  const fit = parts.filter((p) => p.length).flatMap((p) => { // 太长的从中间附近断
    const out = []; let cur = p;
    while (w(cur) > MAX_WIDTH) { const target = Math.min(MAX_WIDTH, Math.ceil(w(cur) / 2) + 1); let n = 0, k = 0; while (k < cur.length && n + width(cur[k].s) <= target) n += width(cur[k++].s); out.push(cur.slice(0, k)); cur = cur.slice(k); }
    return [...out, cur];
  });
  const merged = [];
  for (const p of fit) { const prev = merged.at(-1); if (prev && (w(p) < 5 || w(prev) < 5) && w([...prev, ...p]) <= MAX_WIDTH) prev.push(...p); else merged.push([...p]); }
  return merged.map((p) => ({ from: p[0].i, to: p.at(-1).i + p.at(-1).s.length, text: p.map((u) => u.s).join("").trim().replace(/[，。；：、,;]+$/u, "") })).filter((c) => c.text);
}

export function buildTimeline(sb, voice) {
  const byId = new Map(voice.lines.map((l) => [l.id, l])), shots = [], captions = [], audio = [];
  let at = 0;
  for (const s of sb.shots) {
    const start = at, said = [];
    let t = start + LEAD;
    sentences(s.narration).forEach((text, k) => {
      const v = byId.get(`${s.id}-${k + 1}`);
      if (!v || v.text !== text) throw new Error(`镜头 ${s.id} 第 ${k + 1} 句没有对应的配音`);
      audio.push({ id: v.id, wav: v.wav, at: t, dur: v.dur });
      const time = (i) => { const m = v.marks.find((x) => x.i >= i); return m ? m.t : v.dur; };
      said.push({ text, at: t, dur: v.dur, time });
      for (const c of splitCaption(text)) captions.push({ text: c.text, start: t + time(c.from), end: t + time(c.to), marks: [...c.text].reduce((a, ch) => { const i = text.indexOf(ch, a.pos); a.list.push(t + time(i < 0 ? a.pos : i)); a.pos = i < 0 ? a.pos : i + 1; return a; }, { pos: c.from, list: [] }).list });
      t += v.dur + GAP;
    });
    at = t - GAP + TAIL;
    // 画面动作对齐到某个词被说出来的那一刻
    const cue = (word) => { for (const x of said) { const i = x.text.indexOf(word); if (i >= 0) return x.at + x.time(i) - start; } throw new Error(`镜头 ${s.id}：旁白里没有“${word}”，画面对不上`); };
    const place = (x) => Array.isArray(x) ? x.map(place) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).flatMap(([k, y]) => (k === "cue" ? [["cue", y], ["at", Number(cue(y).toFixed(3))]] : [[k, place(y)]]))) : x;
    shots.push({ id: s.id, start, dur: at - start, visual: place(s.visual), evidence: s.evidence_ids ?? [] });
  }
  // 字幕：最短显示时间不够就往后借，借不到就往前借；相邻两条不重叠
  captions.forEach((c, i) => { const next = captions[i + 1]?.start ?? at; c.end = Math.min(next, Math.max(c.end + 0.12, c.start + MIN_CUE)); });
  const r = (x) => Number(x.toFixed(3));
  return { contract: "hengyan.timeline/1", title: sb.title, asOf: sb.data_as_of, disclaimer: sb.disclaimer, brand: sb.brand ?? "衡研", subject: sb.subject ?? "", badge: sb.badge ?? "", duration: r(at),
    shots: shots.map((s, i) => ({ ...s, start: r(s.start), dur: r(s.dur + (i < shots.length - 1 ? OVERLAP : 0)), solo: r(s.dur) })),
    captions: captions.map((c) => ({ text: c.text, start: r(c.start), end: r(c.end), marks: c.marks.map(r) })), audio: audio.map((a) => ({ ...a, at: r(a.at) })) };
}
const stamp = (t) => { const ms = Math.round(t * 1000), p = (x, n = 2) => String(x).padStart(n, "0"); return `${p(Math.floor(ms / 36e5))}:${p(Math.floor(ms / 6e4) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
export const toSrt = (captions) => `${captions.map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text}\n`).join("\n")}`;
