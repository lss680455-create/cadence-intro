# Cadence

**AI 原生 MIDI 音乐工作站**

把自然语言指令变成可审阅的音符编辑，在同一条时间线上对照、撤销和继续编曲。

[![Cadence 求职作品集封面，展示 Signal Bloom 的真实编曲界面与项目指标](assets/readme/cadence-portfolio.webp)](deliverables/cadence-intro.mp4)

**[▶ 观看 56 秒产品演示](deliverables/cadence-intro.mp4)** · [试听完整成品](assets/music/Signal%20Bloom.mp3) · [打开示例工程文件](assets/music/Signal%20Bloom.cadence.json) · [下载实录导出的 MIDI](deliverables/Signal%20Bloom%20-%20Cadence%20export.mid)

[作品集速览](#作品集速览) · [产品工作流](#产品工作流) · [系统架构](#系统架构) · [工程案例](#工程案例) · [实录演示](#实录演示) · [验证与交付](#验证与交付) · [本地运行](#在本地打开示例)

## 作品集速览

Cadence 将 **桌面音乐工作台、Agent 工具编排和本地音频引擎**放进同一个可编辑工程。音乐人可以选中具体片段，要求 AI 调整时值和力度，在钢琴卷帘核对音符差异，然后决定是否应用。演示音轨、实际导出的 MIDI、完整成品音频和重渲染工程都随仓库交付。

| 关注方向 | 建议先看 | 代表性问题 |
| --- | --- | --- |
| **AI 应用与 Agent** | [指令到待审提案](#ai-编辑如何进入工程) · [AI 编辑并发保护](#ai-编辑并发保护) | 模型在后台执行时，怎样保留用户刚做的手工编曲？ |
| **前端交互与工程化** | [桌面操作图集](#桌面操作图集) · [拖拽与撤销历史](#拖拽与撤销历史) | 如何在连续拖动时实时反馈，并把整次手势记成一次撤销？ |
| **桌面应用与数据** | [系统架构](#系统架构) · [双存储恢复](#双存储恢复) | Electron 写盘失败或落后于用户输入时，怎样恢复正确工程？ |
| **音频与媒体** | [实时监听与离线渲染](#实时监听与离线渲染) · [MIDI 导出与音频验证](#midi-导出与音频验证) | 同一个编曲如何变成可交换的 MIDI 和独立可试听的成品？ |

> **English summary** · Cadence is an AI-native MIDI workstation with scoped note editing, reviewable project diffs, native audio rendering, and reproducible demo assets.

## 产品工作流

Cadence 把自然语言指令交给编曲工具，修改工程中的音轨、片段和音符。你可以在同一条时间线上审阅 AI 的编辑、接手手动调整，再导出项目文件和多轨 MIDI。

| 能力 | 实际工作流 |
| --- | --- |
| **按片段下指令** | 在编曲时间线上选中音轨或片段，给 Agent 一条具体指令，例如微调琶音的时值与力度。 |
| **先对照，再提交** | 在待审阅界面切换原版与修改版，在钢琴卷帘里查看音符差异，然后接受或还原。 |
| **随时接手手动编辑** | 继续移动单个音符、调整力度、修改编曲或混音。接受后的改动也可以撤销。 |
| **交付可继续制作的工程** | 保存 `.cadence.json`，或从 Web 和桌面端导出 SMF Type 1 多轨 MIDI。桌面端配置本地音频运行时后，还支持 WAV、FLAC、MP3 和分轨混缩。 |

### 能力矩阵

| 工作流 | 主要操作 | 数据与输出 |
| --- | --- | --- |
| **作曲与编排** | 多轨片段、和弦轨、段落、循环和段落 Take。 | 调性、速度、拍号与片段结构留在工程模型中。 |
| **音符与表情** | 钢琴卷帘、力度与 CC、量化、人性化、MIDI 输入。 | 修改音符事件及控制数据，保留后续编辑能力。 |
| **AI 协作** | 用工程上下文执行工具，按片段查看前后差异并接受或还原。 | `SelectionContext`、`DawCommand`、`PendingDiff` 与回滚台账。 |
| **混音与监听** | 音轨、返回和主输出，效果链、自动化及电平反馈。 | 实时监听、原生混缩、分轨 WAV 和混音诊断。 |
| **工程交换** | 歌曲管理、工程快照、浏览器备份、多轨 MIDI 导入导出。 | `.cadence.json` 与标准 `.mid` 文件。 |

常用动作包括用 **Space** 试听、**Ctrl+K** 唤起行内 AI 指令、**Ctrl+S** 保存、**Ctrl+Z** 撤销。 [完整快捷键与使用指南](cadence-app/docs/USER_GUIDE.md)

### 桌面操作图集

截图取自真实 Electron 实录。点击任意截图可查看原图。

| 多轨时间线 | AI 提案与 A/B 审阅 |
| :---: | :---: |
| [![Signal Bloom 的九轨编曲时间线和走带](assets/readme/arrangement.webp)](assets/readme/arrangement.webp) | [![待审面板显示 14 个音符变更及原版和修改版切换](assets/readme/agent-review.webp)](assets/readme/agent-review.webp) |
| **钢琴卷帘与音符差异** | **多轨 MIDI 导出** |
| [![钢琴卷帘显示 Glass Arpeggio 的 Lift 片段和音符差异](assets/readme/piano-roll.webp)](assets/readme/piano-roll.webp) | [![实际导出成功后的 SMF Type 1 与混缩界面](assets/readme/midi-export.webp)](assets/readme/midi-export.webp) |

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

### 工程数据模型

```mermaid
flowchart LR
    Workspace["工作区<br/>CadenceWorkspace"] --> Project["工程<br/>Project"]
    Project --> Track["音轨 · 乐器与混音"]
    Project --> Clip["片段 · 位置与循环"]
    Project --> Structure["段落、和弦与自动化"]
    Clip --> Note["音符 · 音高与力度"]
    Clip -. trackId .-> Track
```

`Project` 保存音乐数据，`CadenceWorkspace` 再关联会话、检查点和 AI 操作台账。导入兼容纯工程 JSON 与带工作区信息的导出包。Agent 额外接收轨道、片段、小节范围与音符 ID 组成的 `SelectionContext`，可以围绕当前选区提出修改。 [工程模型](cadence-app/src/types/daw.ts#L309) · [快照序列化与导入兼容](cadence-app/src/utils/projectWorkspace.ts#L402)

### 浏览器与桌面运行边界

| 能力 | 浏览器预览 | Electron 桌面 |
| --- | --- | --- |
| 编曲、实时试听、工程与 MIDI 交换 | React、Canvas、Web Audio | 相同工作台 |
| Agent | 本地内置制作工具 · 开发端可桥接 AGY | 本地工具、AGY CLI、已配置的云端 Provider |
| 音频交付 | 工程与 MIDI 导出 | 配置本地运行时后可混缩 WAV、FLAC、MP3 或分轨 |
| 项目保存 | 浏览器本地快照 | 浏览器备份加原生磁盘写入 |
| 桌面服务 | 浏览器会话 | 隔离 preload、系统凭据加密、回环 MCP |

桌面进程启用上下文隔离和沙箱，Renderer 通过预加载脚本暴露的接口访问本地能力。模型 API Key 由 Electron `safeStorage` 加密存储，MCP 服务监听本机回环地址。 [窗口配置](cadence-app/electron/main.ts#L103) · [Preload 白名单](cadence-app/electron/preload.ts) · [凭据存储](cadence-app/electron/llmBridge.ts#L84) · [MCP 监听](cadence-app/electron/mcpServer.ts#L418)

## 工程案例

### AI 编辑并发保护

用户发出“调整这段琶音”的指令后，可以继续编辑工程或切换试听。一次 Agent 请求带有自己的运行标识和工程快照，返回时检查当前项目、工程引用和待审状态。仍然适用的结果进入 `PendingDiff`，可在钢琴卷帘比较前后音符。点击接受时，工作台才把修改写入撤销历史。

- **回归测试**模拟 Agent 流式返回期间用户手动重命名工程，断言手工修改保留、旧提案的 BPM 变化未应用，且不存在待审差异。
- **异常路径测试**覆盖切换会话后的取消、工具不可用、AGY 超时，以及超时前已完成的改动仍以待审提案呈现。 [提案提交判断](cadence-app/src/store/useDawStore.ts#L2755) · [回归测试](cadence-app/src/store/agentRun.test.ts#L87) · [超时测试](cadence-app/src/store/agentRun.test.ts#L153)

### 拖拽与撤销历史

拖动音符或推子时，界面和音频需要持续更新。Cadence 用瞬态命令处理手势过程，在手势结束时才保存操作前的快照。这样既能连续反馈，也能用一次撤销回到拖动前。播放头和电平等高频字段采用定向订阅，使面板只读取自己需要的状态。

- 成片 00:28–00:36 展示钢琴卷帘中的真实音符编辑与撤销。
- [瞬态命令与撤销快照](cadence-app/src/store/useDawStore.ts#L1095) · [钢琴卷帘](cadence-app/src/components/PianoRollView.tsx) · [Web Audio 电平与调度](cadence-app/src/engine/audioEngine.ts)

### 双存储恢复

写盘期间用户可能再次修改工程。保存流程捕获操作开始时的工程快照，原生侧按项目串行写入，并通过临时文件重命名发布。保存完成后，再依据当前工程和快照决定是否清除未保存标记。启动时可用较新的浏览器备份恢复同一工程。

- **保存回归测试**将磁盘写入挂起，在写入完成前编辑，再检查界面仍显示有未保存变更。另一个测试模拟原生写入失败，验证启动能恢复更新的浏览器副本。 [工程磁盘写入](cadence-app/electron/projectStore.ts#L32) · [并发保存测试](cadence-app/src/store/useDawStore.test.ts#L68) · [恢复测试](cadence-app/src/store/useDawStore.test.ts#L109)

### MIDI 导出与音频验证

MIDI 编码器将工程中的音符和控制事件映射到 tick，展开循环片段，并写出含 conductor track 的 SMF Type 1。同一 tick 的 note-off 排在 note-on 前，保证相邻同音高事件的顺序。Electron 实录通过真实导出界面分别生成编辑前与撤销后的 MIDI，比较文件字节。

| 可核验证据 | 结果 |
| --- | --- |
| 工程规模 | 9 条乐器轨、42 个编曲片段，120 BPM、4/4。 |
| 导出结构 | SMF Type 1，9 条乐器轨加 1 条 conductor track。 |
| 撤销验证 | 演示撤销 AI 与手工编辑后，重导出的 MIDI 与基线逐字节一致。 |
| 成品验证 | 56 秒 H.264/AAC 介绍片，音乐来自同一示例工程的完整原声。 |

工程使用单一主速度和主拍号。上述逐字节验证针对 `Signal Bloom` 的编辑、撤销与重导出。 [MIDI 编码器](cadence-app/src/engine/midiFile.ts#L296) · [录屏自动化与校验](capture/record-cadence.mjs#L157) · [实际导出的文件](deliverables/Signal%20Bloom%20-%20Cadence%20export.mid)

### 从混音诊断回到可审阅编辑

桌面诊断复用离线渲染器，从处理后的分轨和母带计算频段能量、相位相关性、估计真峰值与响度。结果可以附带建议工具。用户选择修正项时，建议转成编曲命令，生成可接受或还原的差异。现有测试输入反相信号，断言诊断识别负相位相关性并清理临时目录。

[音频分析与诊断](cadence-app/backend/audio_analyzer.py#L286) · [生成修正提案](cadence-app/src/store/useDawStore.ts#L3375) · [诊断测试](cadence-app/backend/test_render_engine.py#L680)

## 实录演示

[![约 10 秒的无声操作预览，依次展示 AI 指令、A/B 审阅、钢琴卷帘和 MIDI 导出](assets/readme/workflow-preview.gif)](deliverables/cadence-intro.mp4)

这段无声动图取自正式成片。带音乐和完整解说字幕的版本在 [56 秒演示](deliverables/cadence-intro.mp4)，原声可以单独 [完整试听](assets/music/Signal%20Bloom.mp3)。


《Signal Bloom》是一个 **120 BPM、4/4、升 F 小调**的示例工程，包含 **9 条音轨、42 个片段**。演示选中 Glass Arpeggio 的 **Lift** 片段（第 17–24 小节），请 Agent 微调音符时值与力度。Cadence 的本地制作工具提出了 14 个音符的变更。录屏中切换了原版和修改版，手动移动了一个音符，最后撤销编辑并导出了 MIDI。导出文件与示例工程原来的 MIDI 逐字节一致，片尾试听使用同一版本的成品音频。

| 成片时间 | 画面 |
| --- | --- |
| `00:00–00:12` | 从实际工程绘制的轨道概览切入，再播放 Cadence 里的九轨编曲。 |
| `00:12–00:28` | 选择 Lift 片段并输入指令，查看待审阅的 14 个音符变更。 |
| `00:28–00:36` | 在钢琴卷帘查看差异、接受提议、手动改音符，再撤销。 |
| `00:36–00:44` | 导出 9 条乐器轨的 SMF Type 1 MIDI。 |
| `00:44–00:56` | 试听《Signal Bloom》成品，频谱由原声驱动。 |

成片为 **1920 × 1080 · 30 fps · H.264 / AAC 立体声**。配乐取自原曲 `00:28–01:24`，主要切点落在四小节乐句边界。

## 验证与交付

在交付环境重新构建项目并运行 **35 项测试**，应用和原生音频套件均通过。验证覆盖本地 Agent 执行、保存竞争、MIDI 事件、原生音源、自动化和混音诊断。

| 验证层 | 结果 | 可核对内容 |
| --- | --- | --- |
| **生产构建** | 通过 | TypeScript 检查、Vite 前端、Electron 主进程与 preload 打包。 |
| **Agent 与工具请求** | 12 项通过 | 过期提案、并发编辑、工具错误、超时继续审阅、音域与安全基线。 [测试文件](cadence-app/src/store/agentRun.test.ts) |
| **工程保存** | 8 项通过 | 保存期间继续编辑、写盘失败回退、新旧工程恢复、活动项目索引。 [测试文件](cadence-app/src/store/useDawStore.test.ts) |
| **Antigravity CLI** | 4 项通过 | 并发请求的独立 schema、失败清理、模型回退和上下文传递。 [测试文件](cadence-app/electron/agyRunner.test.ts) |
| **原生音频** | 11 项通过 | 复合拍号、SoundFont、Surge XT、效果链、自动化、分轨、参考音频分析与旋律转写。 [测试文件](cadence-app/backend/test_render_engine.py) |
| **Electron 演示** | 实际操作与校验 | 14 个待审音符、手动编辑、撤销、SMF Type 1 导出及文件一致性验证。 [实录脚本](capture/record-cadence.mjs) |

<details>
<summary><strong>展开复现命令与交付证据</strong></summary>

在 `cadence-app/` 重新构建并运行应用测试。

```bash
npm run build
npm test
```

原生测试使用装有音频依赖的 Python 环境，从 `cadence-app/` 执行。

```bash
python backend/test_render_engine.py
```

在仓库根目录可查看成片规格，并比较两份 MIDI 的 SHA-256。

```powershell
ffprobe -v error -show_streams -show_format deliverables/cadence-intro.mp4
Get-FileHash -Algorithm SHA256 -LiteralPath @(
  'assets/music/Signal Bloom.mid',
  'deliverables/Signal Bloom - Cadence export.mid'
)
```

这两份 MIDI 的 SHA-256 均为 `369884e22f6ee198ccee8c5cd2c02c7c4aef87674a7707358c1bc4b353370dee`。

</details>

### 成品文件

| 资产 | 内容 |
| --- | --- |
| [介绍片 MP4](deliverables/cadence-intro.mp4) · [视频封面](assets/readme/cadence-cover.webp) | 56 秒、1080p、30 fps、立体声。 |
| [编曲工程](assets/music/Signal%20Bloom.cadence.json) | 9 轨、42 个片段，保留调性、乐器选择、混音设置和音符。 |
| [最终 MIDI](deliverables/Signal%20Bloom%20-%20Cadence%20export.mid) | 演示过程中实际导出的可编辑多轨 MIDI。 |
| [完整原声](assets/music/Signal%20Bloom.mp3) | Signal Bloom 的原版混缩，可脱离视频单独试听。 |
| [实录片段](assets/capture/) · [可重渲染时间线](edit/timeline.json) | 可分别复核操作和片中剪辑，重新生成成片。 |

## 在本地打开示例

需要 **Node.js 20+** 和 npm。克隆本仓库后，在根目录执行以下命令。

```bash
cd cadence-app
npm ci
npm run dev:web
```

打开开发服务器地址，通常是 `http://localhost:5173`。在 Cadence 左侧依次打开 **Files → Switch / Manage Songs → Import Project**，导入 [Signal Bloom.cadence.json](assets/music/Signal%20Bloom.cadence.json)。按空格试听，双击片段主体进入钢琴卷帘。

桌面端可在 `cadence-app/` 中运行 `npm run dev`。构建运行 `npm run build`，应用测试运行 `npm test`。本地音源、插件与原生音频导出配置参见 [应用文档](cadence-app/README.md) 和 [中文使用指南](cadence-app/docs/USER_GUIDE.md)。

### 快速复现演示中的编辑

1. 在 `Signal Bloom` 找到 **Glass Arpeggio** 的 **Lift** 片段（第 17–24 小节）。
2. 打开 **Agent**，确认当前选区。输入实录指令 `Humanize the timing and velocity of the selected clip.`
3. 对照 **Original (A)** 和 **Proposed (B)**，双击片段主体进入钢琴卷帘查看差异。
4. 接受提议后手动编辑一个音符，再撤销。通过 **Export → Standard MIDI File** 导出新的 `.mid`。

实录使用内置本地制作工具完成指令处理。在 Web 预览的设置里将 Provider 切到 **OpenAI** 即可走本地制作工具路径。桌面录屏脚本会用临时配置复现相同的手势和导出校验。 [录屏运行说明](capture/README.md)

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

示例编曲保留音轨、音符和混音设置，录制前的本地会话历史已移除。更深的实现细节见[应用说明](cadence-app/README.md)、[架构详解](cadence-app/docs/ARCHITECTURE.md)与[录屏复现文档](capture/README.md)。
