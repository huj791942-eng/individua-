#!/usr/bin/env python3
"""造一段“乱糟糟的口播”来测粗剪：有长停顿、口头语、说错重来、只差一个数字的相似句。声音是合成的，不是真人。"""
import json, os, subprocess, sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../video"))
import tts as T  # noqa: E402

# (文字, 这段之后停多久, 应该留吗)
TAKE = [("大家好，今天聊一聊现金流。", 1.6, True), ("嗯。", 0.9, False), ("去年这家公司利润，", 0.8, False), ("去年这家公司利润涨了 42%。", 1.4, True), ("那个，", 1.0, False),
        ("可是现金流出了 18.6 亿。", 0.5, False), ("可是现金流出了 18.6 亿。", 2.2, True), ("前年收入是 84 亿。", 0.7, True), ("去年收入是 126 亿。", 1.2, True), ("所以先看现金流，再看利润。", 0.8, True)]


def main():
    models, out = sys.argv[1], sys.argv[2]
    os.makedirs(out, exist_ok=True)
    tts, _ = T.load(models); parts, truth, sr, rng = [], [], 24000, np.random.default_rng(1)
    at = 0.7; parts.append(np.zeros(int(0.7 * sr)))
    for text, pause, keep in TAKE:
        g = tts.generate(T.speakable(text), sid=58, speed=1.0); x = T.trim(np.asarray(g.samples, dtype=np.float32), sr); x = x / np.abs(x).max() * 0.6
        truth.append(dict(text=text, start=round(at, 3), end=round(at + len(x) / sr, 3), keep=keep)); parts += [x, np.zeros(int(pause * sr), dtype=np.float32)]; at += len(x) / sr + pause
    y = np.concatenate(parts); y = y + rng.normal(size=len(y)) * 0.0012  # 一点底噪，像真的录音
    T.save(os.path.join(out, "take.wav"), y, sr)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"testsrc2=s=720x1280:r=30:d={len(y) / sr:.3f}", "-i", os.path.join(out, "take.wav"), "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", os.path.join(out, "take.mp4")], check=True)
    json.dump(truth, open(os.path.join(out, "truth.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
