#!/usr/bin/env bash
# 把视频要用的工具装到 video/.tools（约 1 GB，全部开源、免费、在本机运行；不需要任何密钥）。
#   bash video/setup.sh          要求：Node 22+、Python 3.10+、ffmpeg；渲染还要一个 Chrome/Chromium
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; T="${HY_TOOLS:-$HERE/.tools}"; mkdir -p "$T/models"; cd "$T"
for c in node python3 ffmpeg ffprobe curl tar; do command -v "$c" >/dev/null || { echo "缺少 $c，先装好再来"; exit 1; }; done

echo "1/3 渲染器与字体"
[ -f package.json ] || echo '{"private":true}' > package.json
npm install --no-audit --no-fund --save-exact hyperframes@0.10.82 @fontsource/noto-sans-sc@6.0.1 @fontsource-variable/archivo@6.0.1

echo "2/3 配音与反听"
[ -x venv/bin/python ] || python3 -m venv venv
venv/bin/pip install -q "sherpa-onnx==2.0.4" "numpy==2.6.0" "soundfile==0.14.0" "pypinyin==0.56.0"

echo "3/3 模型（Kokoro 中文配音、SenseVoice 听写、Silero 断句）"
R=https://github.com/k2-fsa/sherpa-onnx/releases/download
get() { [ -e "models/$2" ] || { curl -fL --retry 3 -o dl.tar.bz2 "$1"; tar -xjf dl.tar.bz2 -C models; rm -f dl.tar.bz2; }; }
get "$R/tts-models/kokoro-int8-multi-lang-v1_1.tar.bz2" kokoro-int8-multi-lang-v1_1
get "$R/asr-models/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17.tar.bz2" sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17
[ -f models/silero_vad.onnx ] || curl -fL --retry 3 -o models/silero_vad.onnx "$R/asr-models/silero_vad.onnx"
echo "装好了：$T"
