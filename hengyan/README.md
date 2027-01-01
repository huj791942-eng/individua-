# 衡研：私人投资经理 + 视频流水线

两件事：

- **私人投资经理**：记住你的规则和判断，每天告诉你最多三件该管的事，还会指出你哪次没守规则。
- **视频流水线**：把研究变成竖屏短视频，每个数字都要有出处。配音、听写、渲染都在本机，不花钱。

这里只有代码和虚构示例。你的规则、持仓、研究不在仓库里，也不要放进来。

## 网页

平时用网页就够了，不需要装东西。九个页面：今天、公司、组合、日志、照镜子、我的规则、问它、做视频、数据。

第一次用：

1. 到“我的规则”，看一遍它从 4.0 读出来的规则，对的点“对”。
2. 到“数据”，把 4.0 的“全部公司 JSON”粘进来。
3. 到“组合”，录入持仓。不录也能用，只是看不到集中度。
4. 每研究完一家，到“公司”页写一条判断。写得越多，“照镜子”越准。

自己打包：`ESBUILD=esbuild所在目录 node web/build.mjs`，得到 `out/web/index.html`。

## 做视频

```bash
bash video/setup.sh
```

```bash
node video/cli.mjs make 分镜.json --out out/我的视频
```

分镜从网页“做视频”下载。成片、封面、字幕、质检结果都在 `out/我的视频`。任何一个数字找不到出处，或者写了买卖建议，都不会出片。

## 口播粗剪

去掉长停顿、口头语、说错重来的句子。原素材不会动。

```bash
video/.tools/venv/bin/python video/roughcut.py plan 素材.mp4 --models video/.tools/models --out out/粗剪
```

看一眼 `out/粗剪/edl.json`，每一刀都写了原因，可以手改。然后出片：

```bash
video/.tools/venv/bin/python video/roughcut.py render 素材.mp4 --edl out/粗剪/edl.json --models video/.tools/models --out out/粗剪
```

## 检查

```bash
npm test
```

```bash
npm run acceptance -- --kit 验收工具包目录 --out out/acc
```

```bash
npm run build:web && npm run check:web
```

## 目录

| 目录 | 内容 |
| --- | --- |
| `core/` | 发送前授权、逐期间取数、数值口径。没有额度单，什么都发不出去 |
| `investor/` | 规则、日志、公司、组合、照镜子、每日简报。网页和命令行共用 |
| `video/` | 分镜检查、配音、时间轴、画面、混音、质检、粗剪 |
| `web/` | 网页 |
| `handoff/` | 让 Codex 把 6.0 源码打包的说明和脚本。`node handoff/build_request.mjs` 生成一个可以直接发的文件 |
| `docs/` | GitHub 资源报告、核查回执 |

## 底线

- 不下单，不给目标价。结论只有三种：优先研究、观察、降低优先级。
- 系统猜的规则，你点头才生效。改规则不会删掉旧的。
- 日志只能往后写，改过会被发现。
- 问 Claude 要你点了才发，默认不带持仓。
