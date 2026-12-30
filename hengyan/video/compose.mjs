// 把时间线拼成 HyperFrames 工程（一个 HTML）。同一份 HTML：渲染成 MP4、浏览器里预览、导入 HyperFrames 继续改，都用它。
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const FONTS = [["Noto Sans SC", 700, "noto-sc-700.woff2"], ["Noto Sans SC", 900, "noto-sc-900.woff2"], ["Archivo", "100 900", "archivo.woff2"]];

export function compose(tl, { css, engine, fontBase = "assets/", audio = [], preview = false, fontCss = null }) {
  const face = fontCss ? "" : FONTS.map(([f, w, file]) => `@font-face{font-family:"${f}";font-weight:${w};${f === "Archivo" ? "font-stretch:62% 125%;" : ""}src:url("${fontBase}${file}") format("woff2");font-display:block}`).join("\n");
  const clip = (id, start, dur, track, cls, z) => `<section id="${id}" class="clip ${cls}" data-start="${start}" data-duration="${dur}" data-track-index="${track}"${z ? ` style="z-index:${z}"` : ""}></section>`;
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>${esc(tl.title)}</title>${fontCss ? `<link rel="stylesheet" href="${esc(fontCss)}">` : ""}
<style>${face}
${css}</style></head><body>
<div id="root" data-composition-id="root" data-width="1080" data-height="1920" data-start="0" data-duration="${tl.duration}" data-fps="30" data-no-timeline>
${tl.shots.map((s, i) => clip(`shot-${s.id}`, s.start, s.dur, i % 2, "shot", i + 1)).join("\n")}
${tl.captions.map((c, i) => clip(`cap-${i}`, c.start, Number((c.end - c.start).toFixed(3)), 2, "cap")).join("\n")}
<div id="head"><div id="bars"></div><div id="who"><span>${esc(tl.brand)}${tl.subject ? `　${esc(tl.subject)}` : ""}</span>${tl.badge ? `<span>${esc(tl.badge)}</span>` : ""}</div></div>
${audio.map((a, i) => `<audio id="${esc(a.id)}" src="${esc(a.src)}" data-start="0" data-duration="${tl.duration}" data-track-index="${3 + i}" data-volume="${a.volume}"></audio>`).join("\n")}
</div>
<script>window.HY_TIMELINE=${JSON.stringify(tl).replace(/</g, "\\u003c")};</script>
<script>${preview ? `document.fonts.ready.then(()=>{${engine}\n${PLAYER}});` : `${engine}`}</script>
</body></html>`;
}
// 浏览器预览：按窗口缩放，点一下播放或暂停
const PLAYER = `(function(){const r=document.getElementById("root"),fit=()=>{const k=Math.min(innerWidth/1080,innerHeight/1920);r.style.transformOrigin="0 0";r.style.transform="translate("+(innerWidth-1080*k)/2+"px,"+(innerHeight-1920*k)/2+"px) scale("+k+")"};document.body.style.overflow="hidden";addEventListener("resize",fit);fit();let on=true,base=performance.now(),t=0;const step=(now)=>{if(on){t=(now-base)/1000;if(t>=HY_TIMELINE.duration){t=0;base=now}HY_RENDER(t)}requestAnimationFrame(step)};addEventListener("click",()=>{on=!on;base=performance.now()-t*1000});requestAnimationFrame(step)})();`;
