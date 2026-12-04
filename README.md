# Cadence

**AI 原生 MIDI 音乐工作站 · 从自然语言到可审阅的音符编辑**

[观看 56 秒演示](deliverables/cadence-intro.mp4) · [试听《Signal Bloom》](assets/music/Signal%20Bloom.mp3) · [下载示例工程](assets/music/Signal%20Bloom.cadence.json) · [下载 9 轨 MIDI](deliverables/Signal%20Bloom%20-%20Cadence%20export.mid)

[![Cadence 介绍片封面，右侧展示《Signal Bloom》的九轨编曲时间线](assets/readme/cadence-cover.webp)](deliverables/cadence-intro.mp4)

[产品工作流](#产品工作流) · [系统架构](#系统架构) · [实录演示](#实录演示) · [本地运行](#在本地打开示例) · [复现视频](#重新渲染或录制视频)

## 产品工作流

Cadence 把自然语言指令交给编曲工具，修改工程中的音轨、片段和音符。你可以在同一条时间线上审阅 AI 的编辑、接手手动调整，再导出项目文件和多轨 MIDI。

| 能力 | 实际工作流 |
| --- | --- |
| **按片段下指令** | 在编曲时间线上选中音轨或片段，给 Agent 一条具体指令，例如微调琶音的时值与力度。 |
| **先对照，再提交** | 在待审阅界面切换原版与修改版，在钢琴卷帘里查看音符差异，然后接受或还原。 |
| **随时接手手动编辑** | 继续移动单个音符、调整力度、修改编曲或混音。接受后的改动也可以撤销。 |
| **交付可继续制作的工程** | 保存 `.cadence.json`，或从 Web 和桌面端导出 SMF Type 1 多轨 MIDI。桌面端配置本地音频运行时后，还支持 WAV、FLAC、MP3 和分轨混缩。 |

| A/B 审阅 | 钢琴卷帘中的音符差异 |
| :---: | :---: |
| [![Cadence 的 Pending Review 面板显示 14 个音符变更及原版和修改版按钮](assets/readme/agent-review.webp)](assets/readme/agent-review.webp) | [![钢琴卷帘显示 Glass Arpeggio 的 Lift 片段及高亮的音符差异](assets/readme/piano-roll.webp)](assets/readme/piano-roll.webp) |

## 系统架构

`CommandBus` 是 Cadence 的编曲内核。手工编曲和 AI 提出的修改都映射为强类型 `DawCommand`。同一份工程模型贯穿编辑、预览、撤销、MIDI 导出与音频混缩。

[![Cadence 架构图。手工编辑、AI Agent 和本地 MCP 汇入 CommandBus，再由工程状态驱动实时播放、工程和 MIDI 导出与离线混缩](assets/readme/cadence-architecture.webp)](cadence-app/docs/ARCHITECTURE.md)

| 模块 | 职责 | 源码入口 |
| --- | --- | --- |
| **编曲与交互** | React 组织工作台，Canvas 绘制编曲网格、钢琴卷帘和力度视图。 | [应用入口](cadence-app/src/App.tsx) · [钢琴卷帘](cadence-app/src/components/PianoRollView.tsx) |
| **命令与工程状态** | 命令总线执行单条或批量修改，生成工程差异。Zustand 管理预览、撤销与重做。 | [命令类型](cadence-app/src/types/commands.ts) · [CommandBus](cadence-app/src/engine/commandBus.ts) · [状态管理](cadence-app/src/store/useDawStore.ts) |
| **Agent 与工具** | 根据工程上下文编排本地制作工具、Antigravity CLI 或云端模型。工具层处理轨道锁与 MIDI 参数约束。 | [Agent 编排](cadence-app/src/engine/llmOrchestrator.ts) · [工具注册与执行](cadence-app/src/engine/aiTools.ts) · [本地 CLI 桥接](cadence-app/electron/agyRunner.ts) |
| **音频与文件** | Web Audio 提供实时监听，桌面主进程桥接原生混缩。TypeScript 编解码器处理标准 MIDI 文件。 | [实时音频](cadence-app/src/engine/audioEngine.ts) · [MIDI 编解码](cadence-app/src/engine/midiFile.ts) · [离线渲染](cadence-app/backend/render_engine.py) |
| **桌面进程与持久化** | Electron 通过隔离的 preload 接口访问文件、音频和模型服务。本地 MCP 绑定回环地址，原生工程保存使用临时文件写入后重命名。 | [Preload](cadence-app/electron/preload.ts) · [项目存储](cadence-app/electron/projectStore.ts) · [MCP 服务](cadence-app/electron/mcpServer.ts) |

### AI 编辑如何进入工程

```mermaid
sequenceDiagram
    actor User as 音乐人
    participant Editor as 工作台
    participant Agent as Agent 编排
    participant Bus as CommandBus

    User->>Editor: 选中片段并输入指令
    Editor->>Agent: 发送指令、选区和工程快照
    Agent->>Bus: 执行工具对应的 DawCommand
    Bus-->>Agent: 返回候选工程与变更
    Agent-->>Editor: 提交 PendingDiff 供审阅
    Editor-->>User: A/B 切换并查看音符差异
    alt 接受变更
        User->>Editor: 接受
        Editor-->>User: 提交候选版本并保留撤销点
    else 还原变更
        User->>Editor: 还原
        Editor-->>User: 恢复编辑前的工程
    end
```

待审差异保留修改前后的工程状态。AI 请求执行期间如果工程或试听状态发生冲突，工作台会丢弃过期提案，保留音乐人刚完成的编辑。

### 实时监听与离线渲染

```mermaid
flowchart LR
    Project["工程状态"] --> Live["Web Audio"]
    Live --> Monitor["实时播放与监听"]
    Project --> Synth["Electron IPC<br/>Python 逐轨合成"]
    Synth --> Mix["效果、自动化与混音"]
    Mix --> Export["FFmpeg 混缩<br/>可选分轨 WAV"]
```

浏览器使用 Web Audio 进行实时播放。桌面离线混缩以工程快照为输入，通过 FluidSynth 或 Surge XT 等本地音源合成各轨，经 Pedalboard 和 NumPy 处理效果链、自动化与混音，再由 FFmpeg 输出 WAV、FLAC 或 MP3。桌面还提供响度、真峰值与相位等混音诊断。 [完整架构说明](cadence-app/docs/ARCHITECTURE.md) · [音频分析实现](cadence-app/backend/audio_analyzer.py)

## 实录演示

《Signal Bloom》是一个 **120 BPM、4/4、升 F 小调**的示例工程，包含 **9 条音轨、42 个片段**。演示选中 Glass Arpeggio 的 **Lift** 片段（第 17–24 小节），请 Agent 微调音符时值与力度。Cadence 的本地制作工具提出了 14 个音符的变更。录屏中切换了原版和修改版，手动移动了一个音符，最后撤销编辑并导出了 MIDI。导出文件与示例工程原来的 MIDI 逐字节一致，片尾试听使用同一版本的成品音频。

| 成片时间 | 画面 |
| --- | --- |
| `00:00–00:12` | 从实际工程绘制的轨道概览切入，再播放 Cadence 里的九轨编曲。 |
| `00:12–00:28` | 选择 Lift 片段并输入指令，查看待审阅的 14 个音符变更。 |
| `00:28–00:36` | 在钢琴卷帘查看差异、接受提议、手动改音符，再撤销。 |
| `00:36–00:44` | 导出 9 条乐器轨的 SMF Type 1 MIDI。 |
| `00:44–00:56` | 试听《Signal Bloom》成品，频谱由原声驱动。 |

成片为 **1920 × 1080 · 30 fps · H.264 / AAC 立体声**。配乐取自原曲 `00:28–01:24`，主要切点落在四小节乐句边界。

## 在本地打开示例

需要 **Node.js 20+** 和 npm。克隆本仓库后，在根目录执行以下命令。

```bash
cd cadence-app
npm ci
npm run dev:web
```

打开开发服务器地址，通常是 `http://localhost:5173`。在 Cadence 左侧依次打开 **Files → Switch / Manage Songs → Import Project**，导入 [Signal Bloom.cadence.json](assets/music/Signal%20Bloom.cadence.json)。按空格试听，双击片段主体进入钢琴卷帘。

桌面端可在 `cadence-app/` 中运行 `npm run dev`。构建运行 `npm run build`，应用测试运行 `npm test`。本地音源、插件与原生音频导出配置参见 [应用文档](cadence-app/README.md) 和 [中文使用指南](cadence-app/docs/USER_GUIDE.md)。

## 重新渲染或录制视频

从仓库根目录运行。需要 **Python 3.11**、带 H.264/AAC 编码器的 **FFmpeg**，以及 **Noto Sans CJK SC** 或**思源黑体**。可以用 `CADENCE_FONT_REGULAR` 和 `CADENCE_FONT_BOLD` 指定字体文件。

```bash
python -m pip install -r edit/requirements.txt
python edit/render.py
```

成片输出到 `deliverables/cadence-intro.mp4`。在 [剪辑时间线](edit/timeline.json) 中可以更改片段、字幕、时间和放大区域。使用以下命令生成预览或静帧，输出位于 `.build/`。

```bash
python edit/render.py --preview
python edit/render.py --stills 2 6 17 24 29.4 41 49 54
python edit/render.py --scene review --preview
```

如需重新录屏，在 Windows 上先构建 Cadence，再按照[录屏说明](capture/README.md)设置 `CADENCE_APP_ROOT`，指向仓库中的 `cadence-app/`。脚本用临时 Electron 配置执行实操，并核验撤销后的 MIDI 是否与录制前一致。

## 仓库内容

| 目录 | 内容 |
| --- | --- |
| [cadence-app/](cadence-app/) | Cadence 工作站源码、构建配置与测试。 |
| [capture/](capture/) · [assets/capture/](assets/capture/) | Electron 录屏脚本及实录片段。 |
| [edit/](edit/) | 剪辑时间线、字幕、图形与频谱渲染代码。 |
| [assets/music/](assets/music/) | 《Signal Bloom》的编曲工程、原版 MIDI 和完整 MP3。 |
| [deliverables/](deliverables/) | 1080p 成片与实录导出的多轨 MIDI。 |

应用构建、24 项应用测试和 11 项原生音频测试均在交付环境通过。示例编曲保留音轨、音符和混音设置，录制前的本地会话历史已移除。
