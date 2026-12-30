#!/usr/bin/env python3
"""把成片或素材的声音重新听写一遍。按静音切段再识别，输出每段文字；--json 时带每个字的时间。"""
import argparse, json, os, subprocess, sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tts as T  # noqa: E402


def decode(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32)


def segments(x, models, silence=0.35):
    import sherpa_onnx
    c = sherpa_onnx.VadModelConfig(); c.silero_vad.model = os.path.join(models, "silero_vad.onnx"); c.silero_vad.min_silence_duration = silence; c.silero_vad.max_speech_duration = 25; c.silero_vad.threshold = 0.4; c.sample_rate = 16000
    v = sherpa_onnx.VoiceActivityDetector(c, buffer_size_in_seconds=600); out = []; w = c.silero_vad.window_size
    for i in range(0, len(x), w):
        v.accept_waveform(x[i:i + w] if len(x) - i >= w else np.pad(x[i:], (0, w - len(x) + i)))
        while not v.empty():
            out.append((v.front.start / 16000, np.array(v.front.samples, dtype=np.float32))); v.pop()
    v.flush()
    while not v.empty():
        out.append((v.front.start / 16000, np.array(v.front.samples, dtype=np.float32))); v.pop()
    return out


def main():
    p = argparse.ArgumentParser(); p.add_argument("media"); p.add_argument("--models", required=True); p.add_argument("--json")
    a = p.parse_args(); asr = T.load_asr(a.models); x = decode(a.media); res = []
    for start, s in segments(x, a.models):
        text, chars = T.listen(asr, np.pad(s, (1600, 4800)), 16000)
        res.append(dict(start=round(start, 3), end=round(start + len(s) / 16000, 3), text=text, chars=[[c, round(start - 0.1 + t, 3)] for c, t in chars]))
        print("TEXT " + text)
    if a.json:
        json.dump(dict(duration=len(x) / 16000, segments=res), open(a.json, "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
