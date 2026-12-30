# GitHub 资源报告：金融与视频

查询日期：2026-12-30。星数、许可证、最近推送都来自 GitHub 接口当天返回的结果（日期没写年份的都是 2026 年）。
其中 14 个项目下载到本地看过；其余只看了仓库信息，没有运行。没有一个项目是照搬进来的。

## 结论

1. **没有一个现成项目能直接当你的投资经理。** 大多数在做“多个 AI 角色讨论一只股票，然后给买卖点位”。它们不认识你，也跟你“不给买卖建议和目标价”的底线冲突。
2. **所以“懂你”这一层是自己写的**：你的规则、你的判断日志、你有没有守规则。别人的项目只借鉴做法。
3. **视频可以直接用现成的好工具**：HyperFrames 负责画面，sherpa-onnx 和 Kokoro 负责配音，全在本机跑，不花钱。
4. **AI 生成实拍画面要另说**：开源模型要好显卡，商用服务要付费。现在的流水线做的是动态图形，不是实拍感画面。

## 金融

| 项目 | 星数 | 许可证 | 最近推送 | 怎么处理 | 理由 |
| --- | ---: | --- | --- | --- | --- |
| [simonlin1212/Vibe-Research](https://github.com/simonlin1212/Vibe-Research) | 4,402 | MIT | 12-26 | **借鉴做法** | 最接近你的需求：论点到期提醒、数字逐个核对出处、记录防篡改、不给目标价 |
| [TauricResearch/TradingAgents](https://github.com/TauricResearch/TradingAgents) | 127,921 | Apache-2.0 | 12-29 | 借鉴做法 | 每个数字标来源值得学；多角色讨论要反复调用付费模型 |
| [wbh604/UZI-Skill](https://github.com/wbh604/UZI-Skill) | 7,891 | MIT | 12-21 | 借鉴做法 | “缺证据就弃票，缺数据不等于 0” |
| [virattt/dexter](https://github.com/virattt/dexter) | 28,120 | 说明里写了，但没有许可证文件 | 09-23 | 不用代码 | 许可证不清楚；还要付费数据密钥 |
| [ZhuLinsen/daily_stock_analysis](https://github.com/ZhuLinsen/daily_stock_analysis) | 78,969 | MIT | 12-28 | 不用 | 数据和推送做得好，但输出买卖点位，跟你的底线冲突 |
| [virattt/ai-hedge-fund](https://github.com/virattt/ai-hedge-fund) | 65,335 | MIT | 12-08 | 不用 | 模拟名人投资者，不是你 |
| [OpenBB](https://github.com/openbq-org/OpenBB) | 77,202 | 接口认不出，用前要细看 | 11-29 | 以后再看 | 数据源最全，适合接行情时评估 |
| [dgunning/edgartools](https://github.com/dgunning/edgartools) | 3,132 | MIT | 12-30 | **下一步首选** | 直接读美国证监会财报；第一次抓取要填联系人，得你决定 |
| [akfamily/akshare](https://github.com/akfamily/akshare) | 24,013 | MIT | 12-30 | 下一步备选 | A 股、港股公开数据 |
| [ranaroussi/yfinance](https://github.com/ranaroussi/yfinance) | 26,298 | Apache-2.0 | 12-29 | 下一步备选 | 行情方便，但不是官方接口，不能当一手证据 |
| [anthropics/financial-services](https://github.com/anthropics/financial-services) | 42,365 | Apache-2.0 | 11-30 | 以后再看 | 机构研究流程模板 |
| [PyPortfolioOpt](https://github.com/PyPortfolio/PyPortfolioOpt)、[Riskfolio-Lib](https://github.com/dcajasn/Riskfolio-Lib)、[skfolio](https://github.com/skfolio/skfolio) | 6,290、4,733、2,845 | MIT、BSD-3、BSD-3 | 07-07、12-26、12-27 | 暂不需要 | 算“最优比例”。你现在更需要看清集中度，已自己实现 |
| [wealthfolio](https://github.com/wealthfolio/wealthfolio)、[ghostfolio](https://github.com/ghostfolio/ghostfolio) | 10,123、9,925 | AGPL-3.0 | 12-29、12-30 | 不用代码 | 记账好用；但许可证要求联网提供服务时公开源码 |
| [microsoft/qlib](https://github.com/microsoft/qlib)、[Kronos](https://github.com/shiyu-coder/Kronos) | 51,720、50,788 | MIT | 12-09、04-13 | 不用 | 量化预测价格，不是你的方法 |

记忆类项目（mem0 71,159、graphiti 34,049、letta 25,871，都是 Apache-2.0）也看了。它们擅长记聊天内容。投资规则需要的是“谁说的、哪天生效、改过几次”，用一份看得懂、改得动的规则表更可靠，所以没用。

## 视频生成与剪辑

| 项目 | 星数 | 许可证 | 最近推送 | 怎么处理 | 理由 |
| --- | ---: | --- | --- | --- | --- |
| [heygen-com/hyperframes](https://github.com/heygen-com/hyperframes) | 116,626 | Apache-2.0 | 12-30 | **直接用** | 网页做动画，本机渲染成 MP4，每次结果一致 |
| [k2-fsa/sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) | 17,021 | Apache-2.0 | 12-30 | **直接用** | 本机配音和听写，不联网、不要密钥 |
| [hexgrad/kokoro](https://github.com/hexgrad/kokoro) | 11,244 | Apache-2.0 | 2025-08-06 | **直接用模型** | 中文配音。仓库一年多没更新，但模型文件固定不变，不受影响 |
| [browser-use/video-use](https://github.com/browser-use/video-use) | 32,902 | MIT | 10-08 | **借鉴做法** | 先听写、再定剪辑清单、再渲染、最后查每个切点。原版要付费语音服务并上传素材，这里换成本机模型 |
| [MoneyPrinterTurbo](https://github.com/harry0703/MoneyPrinterTurbo) | 151,399 | MIT | 12-30 | 不用 | 一键拼素材，画面和内容对不上，也不核对数字 |
| [OpenMontage](https://github.com/OpenMontageInc/OpenMontage) | 91,965 | **AGPL-3.0** | 12-28 | 不用代码 | 功能全，但许可证风险大 |
| [remotion](https://github.com/remotion-dev/remotion) | 82,439 | 特殊许可 | 12-30 | 不用 | 4 人以上的公司要付费 |
| [video-spec-builder](https://github.com/feicaiclub/video-spec-builder) | 1,119 | MIT | 05-18 | 借鉴做法 | 先把分镜写清楚再做 |
| [kajisho5/ffmpeg-skill](https://github.com/kajisho5/ffmpeg-skill) | 19,220 | MIT（接口认不出，看文件确认） | 12-30 | 参考 | 剪辑命令写法 |
| [auto-editor](https://github.com/WyattBlue/auto-editor)、[FunClip](https://github.com/modelscope/FunClip) | 6,682、6,748 | Unlicense、MIT | 12-30、12-30 | 备选 | 按静音剪、按文字剪；粗剪已自己实现 |

### 想要实拍感画面

| 项目 | 星数 | 许可证 | 现在为什么不接 |
| --- | ---: | --- | --- |
| [Wan2.2](https://github.com/Wan-Video/Wan2.2) | 21,530 | Apache-2.0 | 要显卡 |
| [LTX-Video](https://github.com/Lightricks/LTX-Video) | 11,909 | Apache-2.0 | 要显卡 |
| [ComfyUI](https://github.com/Comfy-Org/ComfyUI) | 153,881 | GPL-3.0 | 要显卡；是独立工具，可以单独装 |

没有显卡就得用付费服务。按你的规矩，先报价、你点头再做。

## 许可证提醒

- **AGPL、GPL 的代码没有拿一行进来。**
- GSAP 免费但用的是自家条款，动画没有用它。
- 直接用的三样都是 Apache-2.0，可以商用。字体是思源黑体和 Archivo，都是开放字体许可。
