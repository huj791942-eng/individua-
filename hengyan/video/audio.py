#!/usr/bin/env python3
"""混音：配音按时间线摆位 + 程序合成的垫乐和音效（没有版权问题）+ 说话时自动压低垫乐 + 响度归一。
用法: audio.py timeline.json --voice 配音目录 --out 输出目录 [--no-music]
"""
import argparse, json, os, re, subprocess, wave

import numpy as np

SR = 48000


def read(path):
    with wave.open(path) as w:
        x = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").astype(np.float64) / 32768
        return x, w.getframerate()


def save(path, x, channels=1):
    with wave.open(path, "wb") as w:
        w.setnchannels(channels); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(np.repeat((np.clip(x, -1, 1) * 32767).astype("<i2"), channels).tobytes())


def fade(x, a, b):
    n, m = int(a * SR), int(b * SR)
    x[:n] *= np.linspace(0, 1, n); x[-m:] *= np.linspace(1, 0, m)
    return x


def pad_music(n):
    """四个和弦慢慢换，每个 8 秒；低频和弦垫底，不抢人声的频段。"""
    chords = [(110.0, 164.81, 196.0, 246.94), (87.31, 130.81, 174.61, 220.0), (130.81, 164.81, 196.0, 293.66), (98.0, 146.83, 196.0, 220.0)]
    out, seg, t0 = np.zeros(n), 8.0, 0.0
    while t0 * SR < n:
        c = chords[int(t0 / seg) % 4]; i = int(t0 * SR); L = min(n - i, int((seg + 2) * SR)); t = np.arange(L) / SR
        x = sum(np.sin(2 * np.pi * f * h * (1 + d) * t + h) * 0.6 ** (h - 1) / h for f in c for h in (1, 2, 3) for d in (-0.0012, 0.0012))
        env = np.minimum(1, t / 2) * np.minimum(1, np.maximum(0, (seg + 2 - t) / 2))
        out[i:i + L] += x * env; t0 += seg
    return fade(out / np.abs(out).max(), 0.8, 1.5)


def thump(f=58, dur=0.5):
    t = np.arange(int(dur * SR)) / SR
    return np.sin(2 * np.pi * (f * t + 26 * (1 - np.exp(-18 * t)) / 18)) * np.exp(-9 * t) + 0.12 * np.random.default_rng(7).normal(size=len(t)) * np.exp(-90 * t)


def whoosh(dur=0.55):
    n = int(dur * SR); x = np.random.default_rng(3).normal(size=n); k = 48
    x = np.convolve(x, np.ones(k) / k, "same"); t = np.linspace(0, 1, n)
    return x / np.abs(x).max() * np.sin(np.pi * t) ** 2 * t


def add(buf, x, at, gain):
    i = max(0, int(at * SR)); L = min(len(x), len(buf) - i)
    if L > 0:
        buf[i:i + L] += x[:L] * gain


def main():
    p = argparse.ArgumentParser()
    p.add_argument("timeline"); p.add_argument("--voice", required=True); p.add_argument("--out", required=True); p.add_argument("--no-music", action="store_true")
    a = p.parse_args(); tl = json.load(open(a.timeline, encoding="utf-8")); n = int(tl["duration"] * SR)
    voice, talk = np.zeros(n), np.zeros(n)
    for c in tl["audio"]:
        x, sr = read(os.path.join(a.voice, c["wav"]))
        m = int(len(x) * SR / sr); x = np.interp(np.arange(m) * sr / SR, np.arange(len(x)), x)
        add(voice, fade(x.copy(), 0.01, 0.03), c["at"], 1.0); i = int(c["at"] * SR); talk[i:i + m] = 1
    save(os.path.join(a.out, "voice.wav"), voice)
    mix = voice.copy()
    if not a.no_music:
        k = int(0.25 * SR); duck = np.convolve(np.pad(talk, (k // 2, k // 2), "edge"), np.ones(k) / k, "same")[k // 2:k // 2 + n]
        fx = np.zeros(n)
        for s in tl["shots"][1:]:
            add(fx, whoosh(), s["start"] - 0.05, 0.10)
        for s in tl["shots"]:
            if s["visual"]["kind"] in ("rules", "verdict"):
                cues = [s["visual"]] if s["visual"]["kind"] == "verdict" else s["visual"]["items"]
                for q in cues:
                    if "at" in q:
                        add(fx, thump(), s["start"] + q["at"], 0.30)
        music = pad_music(n) * 0.075 * (1 - 0.55 * duck)
        save(os.path.join(a.out, "music.wav"), music + fx); mix = mix + music + fx
    raw = os.path.join(a.out, "mix_raw.wav"); save(raw, mix / max(1, np.abs(mix).max() / 0.98), channels=2)  # 先变双声道再量响度，否则量出来的跟观众听到的差 2～3 dB
    # 两遍响度归一：先量，再按量到的值线性调整，不压扁动态
    probe = subprocess.run(["ffmpeg", "-hide_banner", "-i", raw, "-af", "loudnorm=I=-15:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"], capture_output=True, text=True).stderr
    m = json.loads(re.search(r"\{[^{}]*\}\s*$", probe.strip()).group(0))
    af = f"loudnorm=I=-15:TP=-1.5:LRA=11:measured_I={m['input_i']}:measured_TP={m['input_tp']}:measured_LRA={m['input_lra']}:measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=true"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", raw, "-af", af, "-ar", str(SR), os.path.join(a.out, "mix.wav")], check=True); os.remove(raw)
    print(f"混音完成：{tl['duration']:.1f} 秒")


if __name__ == "__main__":
    main()
