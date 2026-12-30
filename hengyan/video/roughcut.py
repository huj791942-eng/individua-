#!/usr/bin/env python3
"""口播粗剪：去掉长停顿、口头语、说错重来的句子，自动出字幕。全程本机，不上传素材，不改原文件。

  python3 roughcut.py plan  素材.mp4 --models 模型目录 --out 目录    先出剪辑清单 edl.json（每一刀都写原因，可以手改）
  python3 roughcut.py render 素材.mp4 --edl 目录/edl.json --models 模型目录 --out 目录   按清单出片，并把成片重新听一遍核对

思路参考 browser-use/video-use（MIT）：先听写，再定剪辑清单，再渲染，最后检查每个切点。这里换成本地模型，不需要 API 密钥。
"""
import argparse, difflib, json, os, re, subprocess, sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import listen as L  # noqa: E402
import tts as T  # noqa: E402

KEEP_PAUSE, EDGE, FADE = 0.22, 0.09, 0.03   # 停顿最多留 0.22 秒；每句两边留 0.09 秒；切点 30 毫秒淡入淡出
FILLER = re.compile(r"^(嗯+|呃+|额+|啊+|唔+|那个|那一个|这个|就是说|这个那个|然后|em+|um+|uh+)[，。,.、!！?？\s]*$", re.I)


def plain(s):
    return "".join(c for c, _ in T.norm(s))


def tighten(x, a, b, sr=16000, hop=160):
    """把语音段的边界收到真正有声的位置，避免把前后的静音也算进来。"""
    i, j = int(a * sr), int(b * sr)
    e = np.sqrt(np.convolve(x[i:j] ** 2, np.ones(400) / 400, "same") + 1e-12)[::hop]
    if not len(e):
        return a, b
    on = np.flatnonzero(e > max(0.004, np.percentile(e, 95) * 0.06))
    return (a + on[0] * hop / sr, a + (on[-1] + 1) * hop / sr) if len(on) else (a, b)


def plan(media, models, out):
    asr, x = T.load_asr(models), L.decode(media)
    segs = []
    for start, s in L.segments(x, models, silence=0.25):
        a, b = tighten(x, max(0, start - 0.05), min(len(x) / 16000, start + len(s) / 16000 + 0.05))
        text, _ = T.listen(asr, np.pad(x[int(a * 16000):int(b * 16000)], (1600, 4800)), 16000)
        segs.append(dict(start=a, end=b, text=text.strip()))
    for i, s in enumerate(segs):
        p = plain(s["text"])
        s["keep"], s["why"] = True, ""
        if not p:
            s["keep"], s["why"] = False, "没有内容（杂音或气口）"
        elif FILLER.match(s["text"]):
            s["keep"], s["why"] = False, f"口头语“{s['text'].strip('，。 ')}”"
        else:  # 说错重来：后面 3 段里有一段几乎一样，或者完整包含这半句，就留后面那次
            for t in segs[i + 1:i + 4]:
                q = plain(t["text"])
                if len(p) < 3 or len(q) < len(p) * 0.8:
                    continue
                head = difflib.SequenceMatcher(None, p, q[:len(p) + 2], autojunk=False).ratio()
                same = difflib.SequenceMatcher(None, p, q, autojunk=False).ratio()
                if same < 0.85 and not (head >= 0.85 and len(q) > len(p)):
                    continue
                if T.numbers(s["text"]) and T.numbers(s["text"]) != T.numbers(t["text"])[:len(T.numbers(s["text"]))]:
                    s["note"] = f"跟“{t['text']}”很像，但数字不一样，没敢删，请你看一眼"
                    continue
                s["keep"], s["why"] = False, f"重说过，留后面那句“{t['text']}”"
                break
            left, right = s["start"] - (segs[i - 1]["end"] if i else 0), (segs[i + 1]["start"] if i + 1 < len(segs) else len(x) / 16000) - s["end"]
            if s["keep"] and s["end"] - s["start"] < 0.7 and min(left, right) > 0.5:
                s["note"] = "很短、前后都停了，可能是口头语，没敢删，请你听一下"
    dur = len(x) / 16000
    edl = dict(contract="hengyan.edl/1", source=os.path.abspath(media), duration=round(dur, 3), segments=[dict(id=i + 1, start=round(s["start"], 3), end=round(s["end"], 3), keep=s["keep"], text=s["text"], why=s["why"], **({"note": s["note"]} if s.get("note") else {})) for i, s in enumerate(segs)])
    json.dump(edl, open(os.path.join(out, "edl.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    kept = sum(s["end"] - s["start"] for s in segs if s["keep"])
    print(f"素材 {dur:.1f} 秒，有声 {len(segs)} 段，留 {sum(s['keep'] for s in segs)} 段，约 {kept:.1f} 秒")
    for s in edl["segments"]:
        print(f"  {'留' if s['keep'] else '剪'} {s['start']:7.2f}–{s['end']:7.2f}  {s['text']}{'   ← ' + s['why'] if s['why'] else ''}{'   ⚠ ' + s['note'] if s.get('note') else ''}")


def cuts(edl):
    """清单 → 实际区间。每句两边留一点气口；相邻两句的停顿最多留 KEEP_PAUSE；区间不重叠。"""
    keep, dur, out = [s for s in edl["segments"] if s["keep"]], edl["duration"], []
    dropped = [s for s in edl["segments"] if not s["keep"]]
    for s in keep:
        a, b = max(0, s["start"] - EDGE), min(dur, s["end"] + EDGE)
        for d in dropped:  # 气口不能把剪掉的那段带进来
            if d["end"] <= s["start"] + 1e-6:
                a = max(a, d["end"] + 0.01)
            if d["start"] >= s["end"] - 1e-6:
                b = min(b, d["start"] - 0.01)
        if out and s["start"] - out[-1]["e"] <= KEEP_PAUSE and not any(out[-1]["e"] <= d["start"] < s["start"] for d in dropped):
            out[-1].update(b=b, e=s["end"]); out[-1]["ids"].append(s["id"])  # 本来就连着说的，不切
        else:
            out.append(dict(a=max(a, out[-1]["b"] if out else 0), b=b, e=s["end"], ids=[s["id"]]))
    return out


def render(media, edl, models, out):
    c = cuts(edl)
    if not c:
        sys.exit("清单里没有要留的内容")
    info = json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_streams", "-of", "json", media], capture_output=True, text=True, check=True).stdout)
    v = next((s for s in info["streams"] if s["codec_type"] == "video"), None)
    fps, f = None, []
    if v:
        n, d = map(int, v["avg_frame_rate"].split("/")); fps = n / d if d and n else 30
        for z in c:  # 对齐到整帧，声音和画面切在同一个位置
            z["a"], z["b"] = np.floor(z["a"] * fps) / fps, np.ceil(z["b"] * fps) / fps
    for i, z in enumerate(c):
        L_ = z["b"] - z["a"]
        if v:
            f.append(f"[0:v]trim={z['a']:.6f}:{z['b']:.6f},setpts=PTS-STARTPTS[v{i}]")
        f.append(f"[0:a]atrim={z['a']:.6f}:{z['b']:.6f},asetpts=PTS-STARTPTS,afade=t=in:d={FADE},afade=t=out:st={max(0, L_ - FADE):.6f}:d={FADE}[a{i}]")
    f.append("".join((f"[v{i}]" if v else "") + f"[a{i}]" for i in range(len(c))) + f"concat=n={len(c)}:v={1 if v else 0}:a=1" + ("[v]" if v else "") + "[ac]")
    f.append("[ac]loudnorm=I=-15:TP=-1.5:LRA=11[a]")
    dst = os.path.join(out, "cut.mp4" if v else "cut.wav")
    if os.path.exists(dst) and os.path.samefile(dst, media):
        sys.exit("输出会盖掉原素材，换个目录")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", media, "-filter_complex", ";".join(f), *(["-map", "[v]", "-c:v", "libx264", "-crf", "18", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k"] if v else []), "-map", "[a]", "-ar", "48000", dst], check=True)
    # 成片重新听一遍，字幕用成片的真实时间，不靠推算
    asr, x, cues, heard = T.load_asr(models), L.decode(dst), [], ""
    for start, s in L.segments(x, models, silence=0.2):
        text, chars = T.listen(asr, np.pad(s, (1600, 4800)), 16000)
        marks = T.align(text, [(ch, max(0.0, t - 0.1)) for ch, t in chars], len(s) / 16000)
        heard += text; cues.append(dict(text=text, at=start, dur=len(s) / 16000, marks=marks))
    want = "".join(s["text"] for s in edl["segments"] if s["keep"])
    match, ok = T.compare(want, heard)
    gone = [s["text"] for s in edl["segments"] if not s["keep"] and FILLER.match(s["text"]) and len(plain(s["text"])) > 1 and plain(s["text"]) in plain(heard)]
    # 切点检查：切口两侧 10 毫秒应该是安静的，切在字中间会很响
    loud, pos = [], 0.0
    ref = float(np.sqrt((x ** 2).mean()) + 1e-9)
    for z in c[:-1]:
        pos += z["b"] - z["a"]; i = int(pos * 16000); w = x[max(0, i - 160):i + 160]
        if len(w) and float(np.sqrt((w ** 2).mean())) > ref * 0.7:
            loud.append(round(pos, 2))
    rep = dict(contract="hengyan.roughcut-qc/1", ok=bool(ok and not loud and not gone), cuts=len(c) - 1, before=round(edl["duration"], 2), after=round(len(x) / 16000, 2), match=match, numbers_ok=T.numbers(want) == T.numbers(heard), loud_cuts=loud, leftover=gone, want=want, heard=heard, cues=cues, output=dst)
    json.dump(rep, open(os.path.join(out, "roughcut.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"{'成片' if rep['ok'] else '有问题，请听一下'}：{dst}")
    print(f"  {rep['before']} 秒 → {rep['after']} 秒，{rep['cuts']} 刀；内容吻合 {match:.0%}；数字{'一致' if rep['numbers_ok'] else '不一致'}；切在字上的刀 {len(loud)} 处")
    return rep


def main():
    p = argparse.ArgumentParser(description="口播粗剪"); p.add_argument("cmd", choices=["plan", "render"]); p.add_argument("media"); p.add_argument("--models", required=True); p.add_argument("--out", required=True); p.add_argument("--edl")
    a = p.parse_args(); os.makedirs(a.out, exist_ok=True)
    if a.cmd == "plan":
        plan(a.media, a.models, a.out)
    else:
        rep = render(a.media, json.load(open(a.edl or os.path.join(a.out, "edl.json"), encoding="utf-8")), a.models, a.out)
        sys.exit(0 if rep["ok"] else 1)


if __name__ == "__main__":
    main()
