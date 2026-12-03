# Cadence DAW — Phase 3 研发交接文档（AI 交互与智能编排接入指南）

> **最后更新**：2026-12-03  
> **前置基线**：Phase 1–2.5 已全部完成并通过全量验收（`59` 个确定性 AI 工具、64–999 小节时间轴与亚小节精度、`200` 步撤销 + 自动保存、FluidSynth/Surge XT/Pedalboard/FFmpeg 原生渲染引擎）  
> **对应需求规格**：[`docs/PHASE3_PRD.md`](./PHASE3_PRD.md) · **总交接文档**：[`HANDOFF.md`](../HANDOFF.md)

---

## 1. 交接基线与可用底座清单

在开始 Phase 3 开发前，下列底座已完成、可安全直接调用（**禁止绕过或重复造轮子**）：

| 能力域 | 现有实现位置 | Phase 3 可直接复用的核心 API |
| :--- | :--- | :--- |
| **命令总线与 Diff** | `src/engine/commandBus.ts` | `applyCommand()`, `applyCommandsTransaction()`, `computeProjectDiff()`, `acceptClipInDiff()`, `revertClipInDiff()`, `MAX_TOTAL_BARS (999)` |
| **AI 工具与锁轨守卫** | `src/engine/aiTools.ts` | `AI_TOOL_REGISTRY`（当前 `59` 个工具）与 `executeAiTool(project, toolName, args, soundLibrary)`；内置 `track.locked` 阻断（含 `targetTrackId`） |
| **Mock Agent UI 骨架** | `src/engine/mockAgent.ts` & `src/components/AgentPanel.tsx` | `AgentThread`, `AgentMessage`, `ToolCallLog`, `@Track/@Clip` 上下文芯片、`PendingDiff` 审批卡片（仅需把 `mockAgent` 替换为真实流式 Orchestrator） |
| **状态库与会话保护** | `src/store/useDawStore.ts` | `dispatchCommand`, `dispatchTransientCommand`, `commitUndoSnapshot`, `MAX_UNDO_STEPS (200)`, `createCheckpoint`, `restoreCheckpoint`, `arrangementSnapMode`, `quantizeStrength`, `cadence.autosave.v1` |
| **实时与原生双音频引擎** | `src/engine/audioEngine.ts` & `backend/render_engine.py` | WebAudio DSP（Return A/B, Master Limiter/Mono, `clip.loopLengthBars`, `1B` Count-in, HQ Preview）、FluidSynth 2.6.1 + Surge XT 1.3.4 VST3 + Pedalboard 0.9.26 + FFmpeg 9.0.2 |
| **本地音色资产扫描** | `electron/libraryScanner.ts` & `electron/preload.ts` | `window.cadenceDesktop.scanLocalRuntime()`（`25` 个 SF2/SF3 共 `602` 预置 + `50` 精选 Surge XT `.fxp`） |
| **传统宿主 UI** | `src/components/*` | `ArrangementView`, `PianoRollView`（2-pass 键盘 + Loop 遮罩）, `MixerView`, `FxChainView`, `TopTransportBar`, `StatusBar`, `ShortcutsModal`, `SettingsModal` |

### 必须死守的 6 条架构不变量
1. **100% Command-First**：所有 AI 变更、结构画布操作、自动化写入与宏确认必须通过 `DawCommand` 进入 `commandBus.ts`，严禁组件或 Orchestrator 直接 mutate Zustand `project`。
2. **Drag 瞬态 vs Undo 单步提交**：鼠标持续拖拽（包括即将新增的**能量曲线控制点、段落边界拉伸、宏滑块连续拖动、自动化曲线节点**）期间必须调用 `dispatchTransientCommand`，仅在 `mouseup`/`pointerup` 时调用 1 次 `commitUndoSnapshot`。
3. **细粒度 Selector + 60fps Direct-DOM**：`playheadBeat` 和 `meters` 以 ~60fps 刷新；`ArrangerTrack` 播放头进度线、`CursorToolBadge` 等高频动画优先使用精确 selector 或 DOM `ref`（`translate3d`），绝不让 `AgentPanel`、`StatusBar`、`SettingsModal` 等组件订阅 `playheadBeat` 或 `meters`。
4. **复合拍号时长统一公式**：任何计算小节对应拍数的地方必须使用 `getQuarterBeatsPerBar(timeSignature)`（例如 `6/8 -> 3`，`7/8 -> 3.5`），禁止写死 `* 4` 或取 `timeSignature[0]`。
5. **Portal 浮层防裁切**：块级控制卡、过渡节点弹出菜单、`Cmd/Ctrl+K` 指令条全部使用 `createPortal(..., document.body)` + `position: fixed`，避免被带 `overflow-hidden` 或 `overflow-x-auto` 的轨道容器裁切。
6. **Windows CJK 路径 & 中文输入法安全**：
   - 任何传给 Python / FluidSynth / FFmpeg 的临时文件必须在 ASCII 路径 `D:\AIformusic\.cadence-tmp\` 下（附 `GetShortPathNameW` 兜底与 `.tmp + os.replace` 原子写），严禁直传含中文的 `C:\Users\李刘爽\...`；
   - 所有新增快捷键（含 `Cmd/Ctrl+K`、`Esc` 中断）通过 `KeyboardEvent.code` 判断（如 `e.code === 'KeyK'`），禁止依赖易受中文输入法干扰的 `e.key`。

---

## 2. Phase 3 文件新增与改造蓝图

### 2.1 需要新增的文件

| 文件路径 | 职责说明 | 所属阶段 |
| :--- | :--- | :--- |
| `src/engine/guardrails.ts` | MIDI 合规护栏（时长/力度/重叠/音域裁剪）、音频安全限幅（防削波 & 增益跳变上限）、第三方插件缺失降级映射字典 | P0 |
| `src/engine/llmOrchestrator.ts` | 替换 `mockAgent.ts` 的真实 Tool-Calling 多轮编排引擎（组装上下文 + 调用 Electron LLM 流式代理 + `executeAiTool` + `guardrails` + 1 句技术解释 + `AbortController`） | P0 |
| `src/engine/macroProcessor.ts` | 4 路 60fps 确定性宏变换（`Density` 权重滤音、`Swing` 网格偏移、`Brightness` 滤波器映射、`Wet/Dry` 比例缩放），拖拽 0 网络往返 | P0 |
| `src/components/ArrangerTrack.tsx` | `ArrangementView` 顶部的歌曲结构画布：积木块（`placeholder`/`generated`/`locked`）、左右 `+` 动机生长、0–1 能量折线、交界过渡菱形、块内 `v1/v2/v3` 切换与块级控制浮层 | P0 |
| `src/components/InlinePromptBar.tsx` | `Ctrl/Cmd+K` 全局内联指令浮层（自动显示当前锁定轨道/小节/声部掩码芯片） | P0 |
| `electron/llmBridge.ts` | Electron 主进程多 Provider 流式代理（OpenAI / Anthropic / Gemini / DeepSeek / Custom）+ `safeStorage` API Key 加密存储（绕过渲染进程 CORS 与明文泄露） | P0 |
| `src/components/AutomationLaneView.tsx` | 轨道下展开式/混音自动化包络编辑轨（节点增删拖拽、`linear/exp/step` 曲线、与 `AutomationLane` 双向同步） | P1 |
| `src/components/MixingDiagnosticsDrawer.tsx` | 混音体检列表、一键修复预览 & 透明 FX 信号流节点/侧链连线视图 | P1 |
| `electron/mcpServer.ts` | 本地 MCP Server（监听 `127.0.0.1:mcpPort`，默认 `3842`），将只读诊断与 `AI_TOOL_REGISTRY` 暴露给外部 Agent | P1 |
| `backend/audio_analyzer.py` | Python MIR/DSP 引擎：分轨 STFT 频段掩蔽矩阵、波峰因数动态、立体声相位相关性、EBU R128 LUFS/True Peak 扫描（P1）；参考音频 Groove/和弦提取 & 单轨 AMT 转 MIDI（P2） | P1–P2 |

### 2.2 需要修改的核心现有文件

- **`src/types/daw.ts` & `src/types/commands.ts`**：
  - 在 `Project` 新增可选字段并保证反序列化默认兼容：`sections?: ArrangerSection[]`、`automationLanes?: AutomationLane[]`（旧 `.cadence.json` 加载时自动规范化为空数组 `[]`）。
  - 新增 Section / Take / Inpainting / Automation 相关 `DawCommand` 分支。
- **`src/types/agent.ts`**：
  - 扩展 `AiOperationRecord`（防冲突精确回滚账本）、`MacroControlValues`、`MixingDiagnosticIssue`、`AgentMessage.technicalNote`、`fallbackNotices`。
- **`src/engine/commandBus.ts`**：
  - 实现上述新增 `DawCommand` 处理，保留 `SYNC_MARKERS_FROM_SECTIONS` 与 `findNextFreeStartBar`，在 `applyCommandsTransaction` 出口统一执行 `guardrails.ts` 校验。
- **`src/engine/aiTools.ts`**：
  - 从 `59` 工具扩展至 `72` 工具（按 PRD 4.2 清单）；`inpaint_clip_region` 强制校验 `track.locked` 与 `lockedPitches`。
- **`src/engine/audioEngine.ts`**：
  - 支持内存态 `SectionTake` 与自动化曲线采样播放，补充 **10ms Equal-Power Crossfade** 零爆音盲测热切（WebAudio 实时路径）；
  - 在混音路由渲染（WebAudio 及 `backend/render_engine.py`）读取 `automationLanes` 对目标 FX 参数/Volume/Pan 做逐块或逐采样插值。
- **`src/types/electron.d.ts` / `electron/preload.ts` / `electron/main.ts`**：
  - 新增 LLM 流式 IPC（`llmStreamRequest` / `onLlmStreamChunk` / `llmAbort`）、API Key 加密读写 IPC、`analyzeAudioProject` IPC 与 MCP Server 启停控制。
- **`src/store/useDawStore.ts`**：
  - 新增 `aiHistoryLedger: AiOperationRecord[]`（防冲突按操作 ID 撤销）、`activePreviewTake`、`macroValues`、`diagnostics` 与 `sections` 辅助操作。
- **`src/components/ArrangementView.tsx` & `src/components/AgentPanel.tsx` & `src/components/modals/SettingsModal.tsx`**：
  - `ArrangementView` 顶部挂载 `ArrangerTrack`（保证横向 `syncScrollFromLanes` 同步，保持 `1440×900` 工具栏零重叠）；
  - `AgentPanel` 接管流式气泡、技术解释卡片、降级警告条、Macro 滑块组与 A/B/C Take 盲测按钮；
  - `SettingsModal` 接入安全存储 API Key 测试连通性与 MCP Server 运行状态灯。

---

## 3. 分阶段实施路线与关键实现细节

### Stage 3A — P0：LLM 真实编排 + 结构画布 + 零爆音盲测（建议最先交付）
1. **旧工程兼容归一函数**：在 `useDawStore.ts` 的 `loadProject` / `restoreAutosave` / 初始化入口统一调用 `normalizeProject(proj)`，补齐 `sections: proj.sections ?? []` 和 `automationLanes: proj.automationLanes ?? []`，避免打开既有 `.cadence.json` 或自动保存记录报 `undefined`。
2. **Electron 主进程 LLM 流式代理（`electron/llmBridge.ts`）**：
   - 不要在渲染进程直接 `fetch` 外部 LLM 接口（Anthropic/DeepSeek/代理经常因 CORS 或证书失败）。统一走主进程 Node `fetch` + ReadableStream SSE 解析，支持流式推送 `text-delta` 和 `tool-call` 事件回渲染进程；
   - 将 `SettingsModal` 输入的 API Key 通过 Electron `safeStorage.encryptString` 落盘到本地 userData，前端内存只保留掩码展示；
   - Web 仅浏览器预览模式（无 Electron）保留 graceful 提示或可选用户直连 endpoint。
3. **10ms Click-Free A/B/C Take 盲测实现要点**：
   - 在 `audioEngine.ts` 为每条轨道维护可控 `TakeGainNode`（或双缓冲 `subGainA / subGainB` 交替路径）：切换 Take 时，将旧 Take 音色总线 `gain.setValueCurveAtTime` / `linearRampToValueAtTime` 在 `10ms` 内降至 `0`、停止旧调度声部并仅触发在新切片内的待播音符，同时新 Take `gain` 在 `10ms` 内按 `sin/cos` 曲线抬升至 `1`，保证**播放不停顿、节拍零漂移、零咔哒爆音**。
4. **防冲突 AI 精确撤销算法（`aiHistoryLedger`）**：
   - Apply 一批 AI 工具时记录 `AiOperationRecord { touchedClipIds, touchedTrackIds, afterHashes, beforeProject }`；
   - 用户点击“撤销本次 AI 操作”时，逐个比对目标 Clip/Track 当前状态与 `afterHashes`：
     - **全部未改动**：直接局部还原这些 Clip/Track 至 `beforeProject` 状态并写入 1 条 Undo（不触碰用户在其他轨的手工精修）；
     - **检测到人工后改冲突**：弹窗提示冲突轨道列表，提供「仅撤销未冲突部分 / 整体恢复到操作前快照 / 取消」三选一。
5. **1440×900 中心画布宽度红线**：
   - 记住：当左侧 `276px` 浏览器与右侧 `320px` `AgentPanel` 同时打开时，中心区域仅 **`844px`** 宽。所有新增到 `ArrangementView` 顶部的 `ArrangerTrack` 工具小按钮或 `AgentPanel` 的 Macro/Take 控件，**必须保证在该窄幅下 `0` 文字换行塌陷、右侧无裁切**（工具文本标签使用 `2xl:inline`，可滚动栏用 `overflow-x-auto`）。

### Stage 3B — P1：自动化包络 + Python 混音体检 + MCP Server
1. **自动化曲线采样对接**：
   - 实时播放：`audioEngine.ts` 在 60fps scheduler lookahead 中同时插值评估当前 `playheadBeat` 处的 `automationLanes`，直接调度目标 WebAudio `BiquadFilterNode.frequency` / `GainNode.gain` / `StereoPannerNode.pan`（使用 `setTargetAtTime(..., 0.015)` 防拉链噪声）。
   - 原生渲染：`backend/render_engine.py` 按 block（如 `256` samples）切片评估 `automationLanes` 控制对应的 Pedalboard 参数与总线增益。
2. **Python 混音体检（`backend/audio_analyzer.py`）**：
   - 复用 `render_engine.py` 的干声/分轨渲染链路，将各轨临时渲染到 `D:\AIformusic\.cadence-tmp\diag-<id>\` 的 float32 WAV，使用 `numpy` 计算：
     - 多轨在 `Sub (20-60Hz)`、`Bass (60-120Hz)`、`Low-Mid (120-350Hz)`、`Presence (1-5kHz)`、`Air (6-16kHz)` 的 RMS 重叠度 → 输出 `masking` 告警；
     - L/R 归一化互相关系数 $\rho = \frac{\sum L\cdot R}{\sqrt{\sum L^2 \sum R^2}}$ → $\rho < 0$ 输出 `phase` 告警；
     - 近似 LUFS 与 True Peak（4x 过采样插值峰值）→ 输出 `loudness` / `clipping` 告警。
   - **清理铁律**：`finally` 块必须清理 `diag-<id>` 临时目录，并遵守 `audioBridge.ts` 的 `taskkill /T /F` 超时清理机制。

### Stage 3C — P2：参考音频特征对齐 & 单轨哼唱转 MIDI
- 仅当 P0 + P1 全部通过回归后启动，通过 `backend/audio_analyzer.py` 提供离线特征提取 JSON（Tempo / Key / Chords / Onsets / Spectral Envelope / Monophonic Pitch Contour -> `MidiNote[]` 量化），经由 `guardrails.ts` 校验后注入 `applyCommandsTransaction`。

---

## 4. 验收命令行与回归清单

每个阶段合入后，必须在 `c:\Users\李刘爽\.gemini\antigravity\scratch\cadence-daw` 运行并全部通过：

```powershell
# 1. TypeScript 严格类型检查 (要求 0 errors)
npm run typecheck

# 2. 全量构建 (Vite 前端 + esbuild Electron main/preload，要求 0 errors)
npm run build

# 3. Python 原生音频渲染 & 诊断 E2E (要求全部 OK)
D:\AIformusic\.venv\Scripts\python.exe backend\test_render_engine.py
```

**人工/浏览器 QA 必测项（`1440×900` 双侧边栏展开态）**：
1. `ArrangerTrack` 积木块拖拽/拉伸、右/左 `+` 生长、锁锚点 Infilling、`v1/v2/v3` 切换时，与下方 `ArrangementView` 小节网格严格 `1:1` 对齐。
2. `Ctrl/Cmd+K` 内联框在英文和**Windows 中文输入法**下可呼出与 `Esc` 取消，自动显示当前锁定轨道/小节与声部掩码。
3. 播放中切换 `v1/v2/v3` 盲测无爆音、播放头不跳变；拖拽 4 个宏滑块 `60fps` 丝滑响应且不触发多余 Undo 碎片（松手计 1 步）。
4. 在 AI 应用副歌修改后，手工微调第 1 轨某个音符，再触发“撤销本次 AI 操作”——验证冲突提示正常弹出、未冲突部分回滚正确且不误删用户后改。
5. 全局 `0` 控制台报错、`0` 失败网络请求，所有新建功能均同步注册于 `AI_TOOL_REGISTRY` 并在 `SettingsModal` 动态显示准确工具总数。
