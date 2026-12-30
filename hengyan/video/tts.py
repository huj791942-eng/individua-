#!/usr/bin/env python3
"""本地中文配音 + 反听对齐。不联网、不花钱：语音合成用 Kokoro，反听用 SenseVoice，都跑在本机 CPU 上（sherpa-onnx）。

输入 JSON：{"voice": 编号, "speed": 1.0, "lines": [{"id": "S1-1", "text": "……", "say": "可选：读法"}]}
输出：每句一个 WAV，和 voice.json（时长、每个字的起止时间、反听文字、相似度）。
同一句话 + 同一音色会用缓存，改一句只重配一句。
"""
import argparse, difflib, hashlib, json, os, re, subprocess, sys, wave

import numpy as np
import sherpa_onnx

KEEP = re.compile(r"[0-9a-z\u4e00-\u9fff.%]")


def norm(s):
    """只留下读得出来的字符，返回 [(字符, 在原文里的位置)]。"""
    s = s.lower().replace("％", "%")
    out = []
    for i, c in enumerate(s):
        if not KEEP.match(c):
            continue
        if c == "." and not (0 < i < len(s) - 1 and s[i - 1].isdigit() and s[i + 1].isdigit()):
            continue
        out.append((c, i))
    return out


def speakable(s):
    """把符号换成读法。引擎遇到 % 会直接跳过，“42%”会读成“42”，所以必须先换。"""
    s = s.replace("％", "%").replace("−", "-")
    s = re.sub(r"([-+]?)(\d[\d,]*(?:\.\d+)?)\s*%", lambda m: {"-": "负", "+": "正", "": ""}[m[1]] + "百分之" + m[2].replace(",", ""), s)
    s = re.sub(r"(\d(?:\.\d+)?)\s*[∶:：]\s*(\d)", r"\1比\2", s)
    s = re.sub(r"(?<![\w])-(?=\d)", "负", s)
    s = re.sub(r"(?<=\d),(?=\d{3})", "", s)
    return s


NUMBER = re.compile(r"\d[\d,]*(?:\.\d+)?\s*%?")


def numbers(s):
    s = speakable_inverse(s.replace("％", "%"))
    return [re.sub(r"[\s,]", "", m) for m in NUMBER.findall(s)]


def speakable_inverse(s):
    return re.sub(r"百分之\s*(\d[\d.]*)", r"\1%", s)


NEGATIVE = {"bu", "mei", "wei", "wu", "fei", "fu", "bie"}  # 不 没 未 无 非 负 别


def compare(text, heard):
    """按拼音比对（同音字不算错），返回 (吻合度, 能不能用)。
    能用的条件：数字全对；否定词一个不多一个不少；其余最多错一成，短句最多错一个音。"""
    from pypinyin import lazy_pinyin
    py = lambda s: [p for c, _ in norm(s) for p in lazy_pinyin(c)]
    a, b = py(text), py(heard)
    m = difflib.SequenceMatcher(None, a, b, autojunk=False)
    diff = [(a[i1:i2], b[j1:j2]) for op, i1, i2, j1, j2 in m.get_opcodes() if op != "equal"]
    flipped = any(NEGATIVE & set(x) != NEGATIVE & set(y) for x, y in diff)
    wrong = sum(max(len(x), len(y)) for x, y in diff)
    return round(m.ratio(), 4), numbers(text) == numbers(heard) and not flipped and wrong <= max(1, len(a) // 10)


def load(models, threads=4):
    k = os.path.join(models, "kokoro-int8-multi-lang-v1_1")
    j = lambda n: os.path.join(k, n)
    tts = sherpa_onnx.OfflineTts(sherpa_onnx.OfflineTtsConfig(
        model=sherpa_onnx.OfflineTtsModelConfig(kokoro=sherpa_onnx.OfflineTtsKokoroModelConfig(
            model=j("model.int8.onnx"), voices=j("voices.bin"), tokens=j("tokens.txt"), data_dir=j("espeak-ng-data"),
            dict_dir=j("dict"), lexicon=f"{j('lexicon-us-en.txt')},{j('lexicon-zh.txt')}"), num_threads=threads),
        rule_fsts=",".join(j(n) for n in ("phone-zh.fst", "date-zh.fst", "number-zh.fst"))))
    return tts, load_asr(models, threads)


def load_asr(models, threads=4):
    a = os.path.join(models, "sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17")
    return sherpa_onnx.OfflineRecognizer.from_sense_voice(model=os.path.join(a, "model.int8.onnx"), tokens=os.path.join(a, "tokens.txt"), use_itn=True, num_threads=threads, language="zh")


def listen(asr, x, sr):
    """反听：返回识别文字和每个字符的开始时间。喂进去之前先换成 16k。"""
    if sr != 16000:
        n = int(len(x) * 16000 / sr)
        x = np.interp(np.linspace(0, len(x) - 1, n), np.arange(len(x)), np.convolve(x, np.ones(2) / 2, "same")).astype(np.float32)
    s = asr.create_stream()
    s.accept_waveform(16000, x)
    asr.decode_stream(s)
    chars = []
    for tok, t in zip(s.result.tokens, s.result.timestamps):
        for c in tok.strip():
            chars.append((c.lower(), float(t)))
    return s.result.text, chars


def align(text, chars, dur):
    """把原文每个字对到识别结果的时间上；对不上的按前后插值。返回每个原文位置的开始时间。"""
    ref = norm(text)
    hyp = [(c, t) for c, t in chars if KEEP.match(c)]
    a, b = "".join(c for c, _ in ref), "".join(c for c, _ in hyp)
    m = difflib.SequenceMatcher(None, a, b, autojunk=False)
    known = {0: 0.0, len(ref): dur}
    for i, j, n in m.get_matching_blocks():
        for k in range(n):
            known[i + k] = hyp[j + k][1]
    keys = sorted(known)
    at = np.maximum.accumulate(np.interp(range(len(ref) + 1), keys, [known[k] for k in keys]))
    return [{"i": ref[k][1], "t": round(float(at[k]), 3)} for k in range(len(ref))]


def trim(x, sr, floor=0.004, pad=0.06):
    loud = np.flatnonzero(np.abs(x) > floor)
    if not len(loud):
        return x
    p = int(pad * sr)
    return x[max(0, loud[0] - p):loud[-1] + p]


def save(path, x, sr):
    with wave.open(path, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype("<i2").tobytes())


def voice_one(tts, asr, ln, job, wav, meta):
    """合成一句并反听。听不清或数字不对，就换几个语速重来，留最清楚的那次。"""
    best = None
    for k in (1.0, 0.92, 1.1, 0.85):
        g = tts.generate(speakable(ln.get("say") or ln["text"]), sid=job["voice"], speed=job["speed"] * k)
        x = trim(np.asarray(g.samples, dtype=np.float32), g.sample_rate)
        if not len(x):
            continue
        x = x / max(1e-6, np.abs(x).max()) * 0.8
        heard, chars = listen(asr, np.pad(x, (int(0.1 * g.sample_rate), int(0.3 * g.sample_rate))), g.sample_rate)
        chars = [(c, max(0.0, t - 0.1)) for c, t in chars]
        dur = len(x) / g.sample_rate
        marks = align(ln["text"], chars, dur)
        ratio, ok = compare(ln["text"], heard)
        if best is None or (ok, ratio) > (best[1]["ok"], best[1]["match"]):
            best = (x, dict(rate=g.sample_rate, dur=round(dur, 4), heard=heard, match=ratio, ok=ok, marks=marks, tempo=k))
        if ok:
            break
    if best is None:
        sys.exit(f"{ln['id']} 没有合成出声音")
    save(wav, best[0], best[1]["rate"])
    json.dump(best[1], open(meta, "w", encoding="utf-8"), ensure_ascii=False)


def main():
    p = argparse.ArgumentParser(description="本地中文配音与反听对齐")
    p.add_argument("lines"); p.add_argument("--out", required=True); p.add_argument("--models", required=True); p.add_argument("--part", help="内部用：第几份/共几份")
    a = p.parse_args()
    job = json.load(open(a.lines, encoding="utf-8"))
    os.makedirs(a.out, exist_ok=True)

    def paths(ln):
        key = hashlib.sha256(json.dumps(["v4", speakable(ln.get("say") or ln["text"]), ln["text"], job["voice"], job["speed"]], ensure_ascii=False).encode()).hexdigest()[:16]
        return os.path.join(a.out, f"{key}.wav"), os.path.join(a.out, f"{key}.json")

    todo = [ln for ln in {paths(ln)[0]: ln for ln in job["lines"]}.values() if not all(map(os.path.exists, paths(ln)))]
    if a.part:
        i, n = map(int, a.part.split("/"))
        mine = sorted(todo, key=lambda ln: -len(ln["text"]))[i::n]
        if mine:
            tts, asr = load(a.models, threads=max(1, (os.cpu_count() or 2) // n))
            for ln in mine:
                voice_one(tts, asr, ln, job, *paths(ln))
        return
    if todo:
        n = min(len(todo), max(1, (os.cpu_count() or 2) - 1), 3)
        ps = [subprocess.Popen([sys.executable, "-I", os.path.abspath(__file__), a.lines, "--out", a.out, "--models", a.models, "--part", f"{i}/{n}"]) for i in range(n)]
        if any([q.wait() for q in ps]):
            sys.exit("配音进程失败")
    res = [dict(id=ln["id"], text=ln["text"], wav=os.path.basename(paths(ln)[0]), **json.load(open(paths(ln)[1], encoding="utf-8"))) for ln in job["lines"]]
    json.dump(dict(voice=job["voice"], speed=job["speed"], lines=res), open(os.path.join(a.out, "voice.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    for r in res:
        print(f"{r['id']}  {r['dur']:.2f}s  反听 {r['match']:.0%}  {'可用' if r['ok'] else '读错'}{'' if r['tempo'] == 1 else '（换语速重配过）'}  {r['heard']}")


if __name__ == "__main__":
    main()
