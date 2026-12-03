# Cadence AI-Native MIDI DAW — 项目架构文档

> **版本基线**：Phase 1–3 + 双向 AGY CLI/MCP 集成与安全加固版  
> **技术栈**：Electron `40.10.2` · React `19.1.0` · TypeScript `5.8.3`（strict）· Zustand `5.0.5` · Tailwind CSS `v4` · Vite `6.3.5` · Canvas 2D / WebAudio · Python `3.11.8`（FluidSynth `2.6.1` + Surge XT `1.3.4` + Pedalboard `0.9.26` + FFmpeg `9.0.2`）

Cadence 是一个结合 **Cubase 风格高效率手工 MIDI 编曲工作流** 与 **命令总线驱动的 AI 原生制作系统** 的桌面音频/MIDI 工作站。系统的核心设计原则是：**人机共享同一条确定性状态变更通道（`CommandBus`）**——无论是鼠标拖拽、快捷键编辑，还是本地 Google Antigravity（`agy.exe`）、云端 LLM 或外部 MCP 客户端发起的变更，最终都收敛为强类型 `DawCommand`，经过防呆与声学护栏校验，以可对比预览（`PendingDiff`）、单步撤销（Undo/Redo）及冲突感知选择性回滚（`aiHistoryLedger`）的方式落盘。

---

## 1. 系统总体架构与分层全景

```mermaid
flowchart TD
    subgraph Renderer["Renderer 渲染层 (React 19 + Zustand 5 + Canvas 2D + WebAudio)"]
        UI["三区工作室界面\n(TopTransportBar / LeftSidebar / Center DAW / AgentPanel / Modals)"]
        Store["useDawStore 状态中心\n(past/future 200步 · PendingDiff · Takes · Macros · aiHistoryLedger)"]
        Orch["llmOrchestrator\n(远端流式工具编排 + 本地 Phase 3 确定性兜底)"]
        Tools["AI_TOOL_REGISTRY (72 tools) + executeAiTool()"]
        Bus["CommandBus SSOT\napplyCommand() / applyCommandsTransaction() (73 DawCommand)"]
        Guard["guardrails.ts\nMIDI边界 / 声学安全 / 第三方插件回退 / FNV-1a 实体与全局哈希"]
        WebDSP["audioEngine.ts (WebAudio DSP)\n10ms Take 双槽交叉淡变 / LPF+HPF+Return A/B 自动化 / Master 限幅"]

        UI --> Store
        Store --> Orch
        Orch --> Tools
        Tools --> Bus
        Bus --> Guard
        Store --> Bus
        Store --> WebDSP
    end

    subgraph Preload["Electron 隔离桥接 (electron/preload.ts)"]
        Bridge["contextBridge -> window.cadenceDesktop\n(contextIsolation: true, nodeIntegration: false, sandbox: true)"]
    end

    subgraph Main["Node / Electron 主进程与开发中间件"]
        MainProc["electron/main.ts\n窗口生命周期 · 导航/弹窗拦截 · IPC 白名单校验"]
        LlmBridge["electron/llmBridge.ts\nOpenAI / Anthropic / Gemini / DeepSeek / Custom\nsafeStorage 按 Provider 独立加密"]
        AgyRunner["electron/agyRunner.ts\n--input-format stream-json (stdin)\n请求独立 schema · 回环代理探测"]
        McpServer["electron/mcpServer.ts\n127.0.0.1:3842 (/mcp Streamable HTTP + /sse)\nHost/Origin 校验 · 2MB 限流"]
        AudioBridge["electron/audioBridge.ts\nASCII .cadence-tmp · taskkill 清理"]
        Scanner["electron/libraryScanner.ts\n纯 Node RIFF SF2/SF3 解析 + Surge .fxp 索引"]
        ViteBridge["vite.config.ts (cadenceAgyDevBridge)\nWeb 开发预览 /__cadence_agy/*"]
    end

    subgraph External["本地运行时与外部生态"]
        AgyCli["本机 Google Antigravity CLI (agy.exe)\n免 Key OAuth · 代理 http://127.0.0.1:10808"]
        ExtMcp["外部 MCP 客户端\n(如独立 AGY 会话 / IDE Agent)"]
        PyBackend["D:\\AIformusic Python 引擎\nrender_engine.py + audio_analyzer.py\n(FluidSynth · Surge XT · Pedalboard · FFmpeg)"]
    end

    Store <--> Bridge
    Orch -. "Web 预览模式 Provider=agy" .-> ViteBridge
    Bridge <--> MainProc
    MainProc --> LlmBridge
    LlmBridge --> AgyRunner
    ViteBridge --> AgyRunner
    MainProc <--> McpServer
    MainProc --> AudioBridge
    MainProc --> Scanner
    AgyRunner --> AgyCli
    ExtMcp <--> McpServer
    AudioBridge --> PyBackend
```

---

## 2. 仓库目录与核心模块职责

```text
cadence-daw/
├── package.json                  # 脚本入口 (dev / dev:web / build / typecheck) 与零重型后端依赖清单
├── vite.config.ts                # Vite 6 构建配置 + cadenceAgyDevBridge (/ __cadence_agy/* 本地安全代理)
├── scripts/
│   └── build-electron.mjs        # 使用 esbuild 打包 electron/*.ts -> dist-electron/*.cjs
├── backend/
│   ├── render_engine.py          # Python + FluidSynth + Surge XT VST3 + Pedalboard 9 FX + 256-sample 自动化 + FFmpeg 导出
│   ├── audio_analyzer.py         # 纯 NumPy + FFmpeg MIR 体检（5频段掩蔽/Crest/相位/4x True Peak/LUFS）、参考曲风提取与单音 AMT
│   └── test_render_engine.py     # 11 项自动化端到端渲染与 MIR/AMT 测试套件
├── electron/
│   ├── main.ts                   # 主窗口创建、sandbox/导航白名单、IPC 注册、窗口销毁/重载清理
│   ├── preload.ts                # contextBridge 白名单 API（文件/库扫描/原生渲染/LLM 流/safeStorage/MIR/MCP/AGY）
│   ├── agyRunner.ts              # 零 Key 本地 agy.exe 调度器（stdin NDJSON、代理校验、模型列表、MCP 注册、进程树清理）
│   ├── llmBridge.ts              # 多 Provider SSE 代理 + safeStorage 逐项加密凭据存储
│   ├── mcpServer.ts              # 127.0.0.1:3842 Streamable HTTP / SSE MCP 服务器（72 个工具转发至渲染进程）
│   ├── libraryScanner.ts         # D:\AIformusic 与自定义目录 SF2/SF3 phdr 解析与 Surge .fxp 索引
│   └── audioBridge.ts            # 子进程调度与 ASCII 临时作业封装
└── src/
    ├── types/
    │   ├── daw.ts                # 核心工程领域模型（Track/MidiClip/ArrangerSection/AutomationLane/ReferenceAudioProfile 等）
    │   ├── commands.ts           # 73 个强类型 DawCommand 联合类型定义
    │   ├── agent.ts              # AgentMode/AgentThread/AiModelConfig/AiOperationRecord/MacroControlValues/Diagnostics
    │   └── electron.d.ts         # window.cadenceDesktop 与 AGY/MCP/MIR 类型契约
    ├── engine/
    │   ├── commandBus.ts         # 单一真相源（applyCommand / applyCommandsTransaction / normalizeProject / computeProjectDiff）
    │   ├── guardrails.ts         # 护栏（音高/力度/安全增益/第三方插件回退字典/FNV-1a 实体与全局哈希）
    │   ├── aiTools.ts            # 72 个 AI 工具定义（AI_TOOL_REGISTRY）与确定性执行器（executeAiTool）
    │   ├── llmOrchestrator.ts    # 多轮流式工具编排 + extractTechnicalNote + Local Phase 3 确定性回退
    │   ├── macroProcessor.ts     # 60fps 内存级四宏处理器（rhythmDensity/swingPercent/brightness/fxWetMix）
    │   ├── audioEngine.ts        # WebAudio 实时引擎（10ms Crossfade/自动化总线/Return A-B/Master 限幅/64 LRU 试听）
    │   ├── midiFile.ts           # 零依赖 SMF Type 0/1 二进制编解码（复合拍/Marker/Bank128/PitchBend/CC）
    │   └── midiInput.ts          # WebMIDI + IME 安全的 QWERTY 电脑键盘弹奏控制器
    ├── store/
    │   └── useDawStore.ts        # Zustand 全局状态、Undo/Redo、三态预览互斥、AI 操作台账、MCP/AGY 状态同步
    ├── utils/
    │   ├── musicTheory.ts        # getQuarterBeatsPerBar()、14 轨 GM 鼓定义、音阶/和弦检测
    │   ├── cubaseTools.ts        # 9 工具元数据、e.code 标准化映射与 localStorage 快捷键持久化
    │   └── dnd.ts                # 跨面板拖拽（音色/效果/轨道重排/FX 重排/.mid 拖入）载荷管理
    ├── data/
    │   ├── demoProject.ts        # 默认示范工程（Midnight Sketch，92 BPM，C Minor，4 段落与 4 轨）
    │   ├── soundLibrary.ts       # 内置音色与采样种子目录
    │   └── fxLibrary.ts          # 9 种 DSP 效果器与 4 套 FX Chain 预设
    └── components/
        ├── App.tsx               # 三区布局、全局快捷键（IME 安全）、MCP 请求监听、60fps 音频绑定
        ├── TopTransportBar.tsx   # 走带、Tap Tempo、Bars/Timecode、Loop、Lower Zone 切换、⌘K/Mix Check
        ├── ArrangerTrack.tsx     # 顶部 44px AI 段落画布、SVG 能量曲线、左右 + 生长、v1/v2/v3 盲测、Block 卡片
        ├── AutomationLaneView.tsx# 每轨多参数展开式自动化头与 SVG 包络编辑器（linear/exp/step）
        ├── ArrangementView.tsx   # Cubase 8 工具编排网格、Info Line、和弦轨、音轨头右键色板、Portal + Add
        ├── PianoRollView.tsx     # Cubase 9 工具、双 Pass 2D 钢琴键盘、Scale Fold、GM 鼓、Velocity/CC/Diff 视图
        ├── FxChainView.tsx       # 拖拽插拔与排序的模块化效果器机架
        ├── MixerView.tsx         # 自适应高度 Logarithmic 推子、Return A/B、独立 Master 通道、快速 + Insert 浮层
        ├── AgentPanel.tsx        # 多会话流式对话、Tool Calls、技术依据、v1/v2/v3 盲测条、4-Macros、Diff 审核与冲突弹窗
        ├── InlinePromptBar.tsx   # Ctrl/Cmd+K Portal 行内命令条与鼓组声部锁定芯片
        ├── MixingDiagnosticsDrawer.tsx # Portal 混音体检、信号流胶囊视图、参考音频对齐与 AMT 转写
        ├── StatusBar.tsx         # 22px 零高频重渲染状态栏与实时修饰键提示
        ├── ui/                   # StudioKnob / StudioFader / StudioMeter / StudioSelect / ScrubNumber / StudioSwitch / CursorToolBadge
        └── modals/               # SettingsModal / ImportLibraryModal / ExportModal / ShortcutsModal
```

---

## 3. 六大核心架构不变量（Architectural Invariants）

1. **CommandBus 单一真相源（SSOT）**：
   - `AI_TOOL_REGISTRY` 中的全部 **72 个 AI 工具** 与 UI 手工操作共同映射至 [src/types/commands.ts](file:///c:/Users/%E6%9D%8E%E5%88%98%E7%88%BD/.gemini/antigravity/scratch/cadence-daw/src/types/commands.ts) 的 **73 种 `DawCommand` 类型**，经 [src/engine/commandBus.ts](file:///c:/Users/%E6%9D%8E%E5%88%98%E7%88%BD/.gemini/antigravity/scratch/cadence-daw/src/engine/commandBus.ts) 的 `applyCommand()` / `applyCommandsTransaction()` 纯函数执行。
   - 锁定守卫（`track.locked` 与 `section.status === 'locked'`）在 `executeAiTool`、`commandBus`（含 `SELECT_SECTION_TAKE`）及重叠锁定段落的 Clip/Note/Automation 工具层同步强制执行。

2. **瞬态预览 vs 单步 Undo，以及三态预览互斥**：
   - **拖拽与滑块**：连续鼠标拖拽（移动 Clip、调节音符、旋钮/推子、能量曲线、自动化节点）通过 `dispatchTransientCommand` 实时更新音频/画布，仅在 `mouseup` 时通过 `commitUndoSnapshot(beforeProject)` 向 `past[]` 压入 **1 步**历史（最大 `200` 步，`2s` 防抖自动保存至 `localStorage['cadence.autosave.v1']`）。
   - **三态预览互斥**：AI 待审差异（`pendingDiff`）、段落 Take 盲测（`activePreviewTake`）、实时四宏预览（`liveMacroPreviewProject`）三者互斥并受统一清理边界控制。接受/回退 `PendingDiff`、应用 `Take`、执行 `undo`/`redo`/`restoreCheckpoint`/`loadProject` 或手工 `dispatchCommand` 时均会自动清理其他悬空预览，防止“已回退却仍在播放/显示预览状态”。
   - **MCP 与局部 Diff 账本一致性**：外部 MCP 工具变更与 `applyDiagnosticFix` 在进入 `PendingDiff` 前先自动提交既有 `pendingDiff`，设置 `pendingDiff` 时不提前压入 `past[]`，直到用户点击 **Accept** 时一次性原子入栈并记录 `aiHistoryLedger`；逐片段接受/回退（`acceptClipDiff` / `revertClipDiff`）在最后一个 Clip 处理完毕时也会准确判断是否留有已采纳变更并同步入账。

3. **细粒度 Zustand 订阅与 60fps 渲染隔离**：
   - `audioEngine.loop()` 在每帧（~60fps）更新 `playheadBeat` 与 `meters`。`StatusBar`、`ThreadsPanel` 等静态或低频 UI 严格通过单字段选择器（如 `(s) => s.threads`）订阅，避免整面板在播放时 60fps 重渲染。
   - 集合兜底使用模块级常量 `EMPTY_LANES`，防止选择器每次返回新数组引用触发多余重渲染；`CursorToolBadge` 采用直接 DOM `translate3d` 更新，仅作用于标记了 `data-cursor-tool-canvas="true"` 的画布区域。

4. **复合拍单一时间源（Compound Meter SSOT）**：
   - 全项目统一调用 `getQuarterBeatsPerBar(timeSignature)`（来自 [src/utils/musicTheory.ts](file:///c:/Users/%E6%9D%8E%E5%88%98%E7%88%BD/.gemini/antigravity/scratch/cadence-daw/src/utils/musicTheory.ts)）换算每小节的四分音符拍数（如 `6/8 = 3` 拍、`3/4 = 3` 拍、`7/8 = 3.5` 拍），贯穿渲染、节拍器、SMF 导入导出、自动化插值、段落定位与 AI 编排。

5. **Portal 浮层隔离与捕获阶段 `Escape` 栈**：
   - `StudioSelect`、右键工具盒、段落 Block 卡片、`InlinePromptBar`、`MixingDiagnosticsDrawer` 与 `RollbackConflictModal` 均渲染到 `document.body` Portal 并做视口边界钳位。
   - `StudioSelect` 与回滚冲突弹窗在捕获阶段（capture phase）监听 `Escape` 并调用 `stopImmediatePropagation()`，防止按 `Esc` 收起下拉框时连带关闭父级 `SettingsModal`；打开任意阻断模态框时同步拦截 `Ctrl+K` 穿透及全局 DAW 快捷键。

6. **Windows 工程安全基线**：
   - **CJK 路径与临时文件**：由于工作区及默认用户目录可能包含中文字符（FluidSynth 对非 ASCII 路径兼容性有限），临时作业与 SoundFont 缓存统一落盘到 ASCII 路径 `D:\AIformusic\.cadence-tmp\`（无 D 盘时回退 `os.tmpdir()`），配合 Windows `GetShortPathNameW` 与 `.tmp -> replace` 原子写入。
   - **Windows 中文输入法（IME）防误触**：全局及所有内联输入框快捷键均通过 `e.isComposing` / `e.keyCode === 229` 拦截，并用 `KeyboardEvent.code` 归一化键位。
   - **子进程安全**：Node 端与 Python 端统一使用 `shell: false` + `windowsHide: true`（`CREATE_NO_WINDOW`），超时或用户中止时执行 `taskkill /pid <pid> /T /F` 清理整棵进程树。

---

## 4. AI Agent 编排、AGY 直连与双向 MCP 架构

```mermaid
sequenceDiagram
    autonumber
    actor User as 音乐人 / 外部 AI 客户端
    participant UI as AgentPanel / InlinePromptBar
    participant Store as useDawStore (activeAgentRun)
    participant Orch as llmOrchestrator
    participant Agy as agyRunner / Vite Bridge
    participant Cli as agy.exe (stream-json stdin)
    participant Mcp as mcpServer (127.0.0.1:3842)
    participant Bus as CommandBus + Guardrails

    User->>UI: 输入指令或按 Ctrl+K
    UI->>Store: sendAgentPrompt() 记录会话、消息及 AbortController
    Store->>Orch: runLlmAgentTurn(projectSnapshot, tools=72)
    alt Provider === 'agy' (默认免 Key)
        Orch->>Agy: Electron IPC 或 POST /__cadence_agy/stream
        Agy->>Agy: 预检查回环代理并写入本次请求的 schema
        Agy->>Cli: spawn(--input-format stream-json --output-format stream-json)
        Agy->>Cli: stdin 写入 NDJSON user 消息 (无 32KB 参数限制)
        Cli-->>Agy: NDJSON step_update + JSON {reply, technicalNote, toolCalls}
        Agy-->>Orch: SSE delta + tool-call events
    else Cloud Providers (OpenAI/Anthropic/Gemini/DeepSeek)
        Orch->>Agy: Electron llmBridge (safeStorage key)
    end
    loop AGY 最多 9 轮，云端兼容桥最长 6 轮
        Orch->>Bus: executeAiTool(workingProject, name, args)
        Bus-->>Orch: blockedByLock 或确定性 DawCommand[]
    end
    alt 返回变更指令
        Orch-->>Store: nextProject + pendingDiff + signalFlowSummary
        Store-->>UI: 进入 PendingDiff 审核（暂不入 past[]）
    else 远端失败且尚无可审核修改
        Orch->>Orch: runLocalPhase3Producer() 本地确定性兜底
    end
    Note over User,Mcp: 双向路径：外部 AGY 客户端 -> POST 127.0.0.1:3842/mcp
    User->>Mcp: tools/call (需通过回环 Host/Origin 校验)
    Mcp->>Bus: IPC mcp:tool-request -> Renderer PendingDiff
```

### 4.1 关键工程机制
- **突破 Windows 32,767 字符命令行瓶颈**：72 个工具定义文本约 `10.2k–10.9k` 字符，叠加系统工程上下文与多轮记录后若用 `--print=...` 传参极易溢出 Windows `CreateProcessW` 上限。`agyRunner.ts` 使用 `agy.exe --input-format stream-json --output-format stream-json --json-schema <path>`，通过 `child.stdin` 流式注入 UTF-8（无 BOM）NDJSON 消息（`{ event: 'user', message: { role: 'user', content } }`），并通过了 `38,400+` 字符大上下文实测。
- Agent 请求绑定发起它的会话和消息。Stop 会立即停止接收桌面流事件，通知原生桥取消，并在原会话标记中止。AGY CLI 在启动期间检查取消信号，Vite 流断开时也会取消请求。
- Agent 按需加载编排模块，并使用发起请求时的工程快照。手工编辑或另一项试听发生变化时，旧提案会丢弃。待审修改需接受或还原后才可发送下一条指令。
- AGY 每轮以当前工程快照和最近一批工具结果继续工作。已下线的模型会自动回退一次到 Auto。响应超时或达到轮次上限时，已完成的修改继续以待审提案呈现。
- **FNV-1a 实体与全局哈希选择性回滚**：`computeProjectEntityHashes()` 对每条 `Track`、每个 `MidiClip` 以及全局结构（`meta`、`master`、`returnBuses`、`sections`、`automationLanes`、`chordTrack`、`markers`）计算 FNV-1a 哈希。回滚已采纳的 AI 操作时自动比对后续手工修改：无冲突直接精确还原（含全局参数、侧链引用清理、避免删除仍含冲突 Clip 的宿主轨道），有冲突则弹出三选一模态框（仅撤销未冲突部分 / 整包恢复快照 / 取消），并在所有分支后执行 `sanitizeSelectionState`。

---

## 5. 混合音频 DSP 与 Python 离线渲染/MIR 架构

```mermaid
flowchart LR
    subgraph Realtime["WebAudio 实时引擎 (audioEngine.ts)"]
        Voice["合成器 / 采样器 Voice\n+ FX 链(EQ/Comp/Chorus/Lofi/Sat)"]
        Slot["TrackTakeBus 双槽\nslotA / slotB (10ms Equal-Power Crossfade)"]
        Filter["autoFilter (LPF) -> autoHpf (HPF)"]
        GainPan["autoGain -> autoPan"]
        RetA["Return A: Plate Reverb\n(2.2s Stereo IR)"]
        RetB["Return B: Tempo-Synced Delay\n(BPM 联动延迟时间 + 反馈)"]
        Master["Master Bus\nmasterGain -> Mono Sum -> Limiter (-1dB) -> Analyser L/R"]

        Voice --> Slot --> Filter --> GainPan --> Master
        GainPan -->|autoRevSend| RetA --> Master
        GainPan -->|autoDelSend| RetB --> Master
    end

    subgraph Native["Python 原生音频后端 (backend/render_engine.py + audio_analyzer.py)"]
        FS["FluidSynth 2.6.1\n(SF2/SF3 + Bank128 GM 鼓组)"]
        Surge["Surge XT 1.3.4 VST3\n(Pedalboard + .fxp 参数快加载补丁)"]
        PB["Pedalboard 0.9.26 DSP\n9 种 FX + 2-Pass Sidechain + 256-sample 自动化"]
        FF["FFmpeg 9.0.2\nWAV/FLAC/MP3/Stems + -14 LUFS 标准化"]
        MIR["audio_analyzer.py\nSTFT 5频段掩蔽 / Crest / 相位 / True Peak / AMT"]

        FS --> PB --> FF
        Surge --> PB
        FF --> MIR
    end
```

- **实时 10ms 盲测与总线生命周期**：`crossfadeTake(10)` 通过 16 阶正余弦功率曲线在 `slotA`/`slotB` 间平滑切换，不打断走带调度；`syncAutomationAtBeat()` 同步处理 `track` 级（`volume`、`pan`、`cutoff`、`hpf`、`sendReverb`、`sendDelay`）及 `master`/`return` 音量包络，并自动裁剪已删除轨道残留的 `TrackTakeBus` 节点避免内存与音频图泄漏。
- **Python 原生渲染**：`render_engine.py` 对 `Surge XT.vst3` 做 `__set_initial_parameter_values__` 快速加载优化（加载 + 切 `.fxp` 约 `0.3s + 0.07s`），配合 `256`-sample 分块自动化渲染与跨盘符原子文件发布。

---

## 6. 安全模型与边界防护

| 安全域 | 防护机制 | 对应实现 |
| :--- | :--- | :--- |
| **Electron 沙盒与隔离** | `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`；拦截所有第三方弹窗（`setWindowOpenHandler` deny）；限制 `will-navigate` 与 `VITE_DEV_SERVER_URL` 仅允许 `file:` 或回环地址 | [electron/main.ts](file:///c:/Users/%E6%9D%8E%E5%88%98%E7%88%BD/.gemini/antigravity/scratch/cadence-daw/electron/main.ts)、[electron/preload.ts](file:///c:/Users/%E6%9D%8E%E5%88%98%E7%88%BD/.gemini/antigravity/scratch/cadence-daw/electron/preload.ts) |
| **API 凭据安全** | `safeStorage` 按 Provider 独立记录加密状态并原子写入（`safeStorage` 不可用时拒绝明文落盘）；Gemini API Key 通过 `x-goog-api-key` 请求头传输（禁止放 URL Query）；IPC 返回错误前对 `key=` 与 `Bearer` 脱敏 | [electron/llmBridge.ts](file:///c:/Users/%E6%9D%8E%E5%88%98%E7%88%BD/.gemini/antigravity/scratch/cadence-daw/electron/llmBridge.ts) |
| **本地 HTTP / MCP 防CSRF** | MCP 仅监听 `127.0.0.1`，移除通配 `*` CORS；Vite `/__cadence_agy/*` 与 `/mcp` 均强制校验回环 `Host`/`Origin`（违者 `403`）、`Content-Type`（`415`）及 `2 MB` 请求体上限（`413`）；AGY 代理仅放行回环 `http/https` 地址 | [electron/mcpServer.ts](file:///c:/Users/%E6%9D%8E%E5%88%98%E7%88%BD/.gemini/antigravity/scratch/cadence-daw/electron/mcpServer.ts)、[vite.config.ts](file:///c:/Users/%E6%9D%8E%E5%88%98%E7%88%BD/.gemini/antigravity/scratch/cadence-daw/vite.config.ts)、[electron/agyRunner.ts](file:///c:/Users/%E6%9D%8E%E5%88%98%E7%88%BD/.gemini/antigravity/scratch/cadence-daw/electron/agyRunner.ts) |
| **IPC 输入校验与资源释放** | 校验 `provider` 枚举与请求载荷结构；窗口关闭/重载/渲染进程退出时立即调用 `flushPendingMcpCalls()` 与 `abortAllLlmStreams()` | [electron/main.ts](file:///c:/Users/%E6%9D%8E%E5%88%98%E7%88%BD/.gemini/antigravity/scratch/cadence-daw/electron/main.ts) |

---

## 7. 开发验证与扩展指南

### 7.1 常用开发与测试命令
```powershell
# TypeScript 严格类型检查
npm run typecheck

# 全量生产构建（TypeScript + Vite 前端 + Electron Main/Preload）
npm run build

# 启动桌面端热重载（Vite + Electron）
npm run dev

# 启动浏览器预览端（内置 WebAudio + /__cadence_agy/* 本地 AGY 桥接）
npm run dev:web

# 运行 Python 原生音频渲染、自动化与 MIR/AMT 测试（11 项全流程）
D:\AIformusic\.venv\Scripts\python.exe backend\test_render_engine.py
```

### 7.2 扩展模块规范
- **新增 AI 工具 / DAW 指令**：
  1. 在 [src/types/commands.ts](file:///c:/Users/%E6%9D%8E%E5%88%98%E7%88%BD/.gemini/antigravity/scratch/cadence-daw/src/types/commands.ts) 增加 `DawCommand` 联合分支，并在 [src/engine/commandBus.ts](file:///c:/Users/%E6%9D%8E%E5%88%98%E7%88%BD/.gemini/antigravity/scratch/cadence-daw/src/engine/commandBus.ts) 实现纯函数变更分支；
  2. 在 [src/engine/aiTools.ts](file:///c:/Users/%E6%9D%8E%E5%88%98%E7%88%BD/.gemini/antigravity/scratch/cadence-daw/src/engine/aiTools.ts) 注册 `AI_TOOL_REGISTRY` 条目与 `executeAiTool` 执行分支（自动同步生效于内嵌 LLM 编排与 MCP `tools/list`）；
  3. 若需支持全局实体回滚校验，确保变更路径覆盖在 `computeProjectEntityHashes()` 中。
- **新增内置效果器**：在 [src/data/fxLibrary.ts](file:///c:/Users/%E6%9D%8E%E5%88%98%E7%88%BD/.gemini/antigravity/scratch/cadence-daw/src/data/fxLibrary.ts) 注册定义，并在 [src/engine/audioEngine.ts](file:///c:/Users/%E6%9D%8E%E5%88%98%E7%88%BD/.gemini/antigravity/scratch/cadence-daw/src/engine/audioEngine.ts) 与 [backend/render_engine.py](file:///c:/Users/%E6%9D%8E%E5%88%98%E7%88%BD/.gemini/antigravity/scratch/cadence-daw/backend/render_engine.py) 同步补充 DSP 节点以维持双引擎一致。
