# Cadence DAW — Phase 3: AI 交互与智能编排模块产品需求文档（PRD v2.0）

> **文档状态**：Phase 3 研发基线规格（已对齐 Cadence 现有架构与代码契约）  
> **最后更新**：2026-12-03  
> **配套交接文档**：[`docs/PHASE3_HANDOFF.md`](./PHASE3_HANDOFF.md) · [`HANDOFF.md`](../HANDOFF.md)

---

## 1. 文档概述

### 1.1 模块定位
本模块是 **"传统宿主软件（Cadence DAW）+ AI Agent"** 架构中的 AI 交互与智能编排层（Phase 3 核心交付）。基于 Cadence Phase 1–2 已落地的 `CommandBus`、`59` 个确定性工具、WebAudio 实时引擎以及 `D:\AIFORMUSIC` 原生音频底座（FluidSynth + Surge XT VST3 + Pedalboard + FFmpeg），本模块负责将用户的**自然语言意图、可视化结构编排、参考音频特征与粗糙演奏**，转化为受确定性护栏保护的 **MIDI 数据、FX 参数与自动化包络**，并与宿主的编排窗、钢琴卷帘、混音台实现实时双向同步。

### 1.2 核心设计原则
1. **双向工作流无缝融合**：同一结构画布同时支持**骨架先行（Top-Down）**（先搭段落框架再全局填充）与**动机生长（Bottom-Up）**（先写 4 小节动机再向前铺垫 Intro / 向后延展 Chorus），无模式切换割裂感。
2. **真·单一数据源（SSOT）**：在一体化宿主架构中，段落结构（`sections`）、自动化包络（`automationLanes`）与局部重绘掩码均直接内嵌于 `Project` 根状态树，由唯一的 `applyCommand()` / `CommandBus` 驱动——AI 画布、宿主时间轴、混音台永远读写同一份真相，彻底避免“AI 侧维护第二份工程树导致小节撕裂”的同步 bug。
3. **非破坏性编辑与防冲突回滚**：
   - **Apply 前**：所有 AI 生成结果先以 `PendingDiff` / 多候选 `SectionTake` 内存态呈现与试听，不污染宿主 `past[]` 撤销栈；
   - **Apply 后**：整批变更作为 **1 步原子事务**写入主撤销栈，同时附带基于操作范围的 **AI 操作精确回滚与冲突检测**（防止回滚覆盖用户事后手工精修的音符/参数）。
4. **AI 推理与确定性计算解耦**：主观创意规划与工具编排交给 LLM Orchestrator；频谱/相位/响度计算、MIDI 合规裁剪、宏滑块 60fps 微调、安全限幅全部由确定性代码护栏（TypeScript + Python MIR/DSP）兜底。

---

## 2. 系统五层架构与核心数据模型

### 2.1 逻辑分层

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ 1. 交互表现层 (UI Layer)                                                │
│    - 顶部 Arranger 结构画布 (ArrangementView 顶部轨道，与小节线 1:1 对齐)│
│    - Cmd/Ctrl+K 内联指令条 + AgentPanel 多轮对话与上下文芯片             │
│    - A/B/C Take 盲测切换条 + 4 路实时宏滑块 + 混音体检 & 信号流卡片      │
├─────────────────────────────────────────────────────────────────────────┤
│ 2. 状态引擎层 (State Engine — SSOT)                                      │
│    - Project 根对象扩展 (sections, automationLanes, fxTemplates)        │
│    - applyCommandsTransaction() + 200 步主撤销栈 + AI 操作溯源账本       │
├─────────────────────────────────────────────────────────────────────────┤
│ 3. 确定性护栏与实时变体层 (Deterministic Guardrails & Macro Engine)       │
│    - MIDI 校验 (时长 >= 0.0625b、力度 1-127、防同音高非法重叠、音域裁剪)│
│    - 音频安全校验 (Master 峰值 <= 0 dBFS、单步增益增量限制、Stock 降级映射) │
│    - 60fps 宏滑块实时变换器 (Swing / 密度权重 / 明暗截止频率 / 干湿比)    │
├─────────────────────────────────────────────────────────────────────────┤
│ 4. Agent 编排层 (LLM Orchestrator — Electron Main Stream / Tool-Calling)│
│    - OpenAI / Anthropic / Gemini / DeepSeek 多厂商流式工具调用与中断控制 │
│    - 72 个 AI Tool Registry 调度 + 决策技术说明生成                     │
├─────────────────────────────────────────────────────────────────────────┤
│ 5. 音频感知与宿主桥接层 (MIR Service & Host Bridge)                      │
│    - Python MIR/DSP 服务 (backend/audio_analyzer.py): 频段冲突/LUFS/相位 │
│    - 参考音频特征提取 & 单轨音频转 MIDI (AMT)                           │
│    - WebAudio 10ms Click-free Crossfade 盲测 + Native HQ Render + MCP    │
└─────────────────────────────────────────────────────────────────────────┘
```

### 2.2 核心数据模型（严格对齐 `src/types/daw.ts` 与 `src/types/agent.ts`）

#### A. `Project` 根状态树扩展
```ts
export type SectionType =
  | 'Intro'
  | 'Verse'
  | 'Pre-Chorus'
  | 'Build-up'
  | 'Chorus'
  | 'Drop'
  | 'Breakdown'
  | 'Bridge'
  | 'Outro'
  | 'Custom';

export type SectionStatus = 'placeholder' | 'generated' | 'locked';

export type TransitionType =
  | 'none'
  | 'drum_fill'
  | 'sub_drop'
  | 'riser_sweep'
  | 'filter_open'
  | 'offbeat_pause'
  | 'drum_fill_and_sub_drop';

export interface SectionTake {
  id: string;
  label: string;                // 如 "v1 · Tight Groove", "v2 · Dense Fill"
  createdAt: number;
  summary: string;
  clipsSnapshot: MidiClip[];    // 该段落在对应 activeTrackIds 范围内的 Clip 快照
  fxPatch?: Record<string, { mix?: number; params?: Record<string, number> }>;
  automationPatch?: AutomationPoint[];
}

export interface ArrangerSection {
  id: string;
  type: SectionType;
  label: string;
  startBar: number;             // 1-indexed，支持亚小节对齐但默认整小节
  lengthBars: number;           // >= 1
  status: SectionStatus;        // placeholder(虚线) | generated(实心) | locked(锁定锚点)
  energyCurve: number[];        // 0.0 - 1.0 折线采样点（默认首/中/尾 3 点，支持增删控制点）
  activeTrackIds: string[];     // 本段参与发声的轨道 ID（用于编配密度与 Mute 规划）
  chordHint?: string[];         // 每小节预期和声提示（可选，同步 ChordTrack）
  prompt: string;               // 段落专属自然语言提示词
  transitionOut: {
    type: TransitionType;
    lengthBars: number;         // 默认 1 或 2 小节
  };
  takes: SectionTake[];
  activeTakeId: string | null;
}
```

#### B. FX 参数自动化曲线（补全 PRD 1.1 / 3.1 / 4.2 的“滤波扫频 / 包络”契约）
```ts
export type AutomationCurveType = 'linear' | 'exp' | 'step';

export interface AutomationPoint {
  id: string;
  beat: number;                 // 绝对工程拍数（1 小节 4/4 = 4 beats）
  value: number;                // 归一化 0.0 - 1.0，或按目标参数 min..max 映射
  curve: AutomationCurveType;
}

export interface AutomationLane {
  id: string;
  targetType: 'track' | 'return' | 'master';
  targetBusId: string;
  fxInstanceId: string;         // 为 'volume' | 'pan' | 'sendReverb' | 'sendDelay' 或具体 fx.id
  paramId: string;
  armed: boolean;
  bypassed: boolean;
  points: AutomationPoint[];
}
```

#### C. 声部级局部重绘掩码（补全 PRD 3.3 “锁底鼓/军鼓只改踩镲”）
```ts
export interface InpaintingMask {
  trackId: string;
  startBar: number;
  endBarInclusive: number;
  lockedPitches?: number[];     // 如鼓轨锁 [36, 38]（Kick/Snare），仅重绘其他打击乐或 Pitch
  lockedNoteIds?: string[];     // 显式保留的用户精修音符 ID
  preserveChordTone?: boolean;
}
```

#### D. 实时宏滑块与混音诊断
```ts
export interface MacroControlValues {
  rhythmDensity: number;        // -50 ~ +50（基于音符 salience 权重实时过滤/补全装饰音）
  swingPercent: number;         // 0 ~ 75（与 Store 现有 swingPercent 互通）
  brightness: number;           // -50 ~ +50（实时映射目标轨 EQ/Filter 截止频率 & 高频增益）
  fxWetMix: number;             // 0 ~ 100（按比例缩放候选生成的 FX 湿声比例）
}

export interface MixingDiagnosticIssue {
  id: string;
  severity: 'info' | 'warning' | 'critical';
  category: 'masking' | 'dynamics' | 'phase' | 'loudness' | 'clipping';
  title: string;                // 如 "80–110Hz 频段掩蔽冲突：Kick vs Warm Sub Bass"
  detail: string;
  affectedTrackIds: string[];
  barRange: [number, number];
  suggestedTools: { name: string; args: Record<string, unknown> }[];
}
```

#### E. AI 操作溯源账本（支持防冲突精确撤销）
```ts
export interface AiOperationRecord {
  id: string;
  threadId: string;
  messageId: string;
  summary: string;
  technicalNote: string;        // 1 句技术决策解释
  appliedAt: number;
  touchedClipIds: string[];
  touchedTrackIds: string[];
  beforeProject: Project;       // 仅在必要范围做校验对比，支持按操作 ID 精确回滚
}
```

---

## 3. 功能需求详细说明

### 3.1 可视化歌曲结构画布（`ArrangerTrack`）
位于 `ArrangementView` 顶部 Ruler 与 Chord Track 之间（可折叠，高度 44px），与下方时间轴 `totalBars * barWidth` 1:1 像素对齐：
1. **段落积木块**：支持 `Intro / Verse / Pre-Chorus / Build-up / Chorus / Drop / Breakdown / Bridge / Outro / Custom`；支持鼠标拖拽改变顺序/位置、边缘拉伸改变 `lengthBars`，并呈现三种视觉状态：
   - **虚线占位块（`placeholder`）**：未生成 MIDI 的骨架计划；
   - **实心块（`generated`）**：已关联并写入轨道 MIDI；
   - **锁定锚点（`locked`）**：右上角锁徽标激活，禁止后续全局重生成覆盖；相邻虚线块生成时，Orchestrator 必须自动读取左右锁定锚点的 `chordHint`、末尾小节 MIDI 与鼓组律动做**双向和声/律动 Infilling**。
2. **双入口同画布融合**：
   - **骨架先行（Top-Down）**：从 Preset 拖入曲风结构模板（如 Pop ABABCB / Lo-Fi 32 Bars / EDM Build-Drop）或画笔绘制虚线块后，点击 `Generate All Placeholders` 一键分段填充。
   - **动机生长（Bottom-Up）**：选中任意实心块或已有 Clip，点击积木块左/右 `+` 按钮，向后智能续写下一段（如 Chorus / Drop）或向前反推铺垫前奏/过渡段。
3. **能量曲线（Energy Curve）**：积木块上方叠加可拖拽 SVG/Canvas 折线（`0.0–1.0`），控制 Orchestrator 在该段分配的 `activeTrackIds` 数量、音符密度权重、平均力度（Velocity）斜率及自动化开合趋势。
4. **块级控制卡**：点击积木块弹出轻量 Portal 浮层，支持编辑段落 `prompt`、勾选 `activeTrackIds`（在本段生成或静默对应轨 Clip）、查看当前生效和弦提示。
5. **交界过渡菱形节点（Transition Diamond）**：位于相邻两块交界处，点击配置衔接最后 `1–2` 小节的 `transitionOut.type`（鼓组加花、Sub Drop、白噪 Risers、滤波扫频、反拍留白停顿）。
6. **块内多版本堆叠（v1 / v2 / v3）**：原地局部重抽生成新 `SectionTake` 而不覆盖旧方案，积木块左下角展示 `v1 | v2 | v3` 切换标签，支持播放中实时无缝切换盲测。
7. **Marker 双向同步**：`CREATE_SECTION / UPDATE_SECTION / DELETE_SECTION` 变更时，支持一键或自动将 Section 首小节同步至 `Project.markers`，保持时间轴与文件面板一致。

### 3.2 多模态意图输入与对话引擎
1. **全局内联指令框（`Cmd/Ctrl + K`）**：无论当前焦点在 Arrangement、Piano Roll 还是 Mixer，按下 `Ctrl/Cmd + K`（`e.code === 'KeyK'`，IME 安全）在画布上方居中呼出轻量化浮层指令条；提交后直接携带当前光标所在小节/选中轨道上下文触发 Agent。
2. **上下文芯片实时显式锁定**：界面顶部展示并自动同步当前框选（如 `🎯 锁定: Electric Piano · Bars 17–24 · 22 notes`），同时允许锁定特定声部 `InpaintingMask`；用户无需重复打字指代轨道或小节。
3. **主观感觉词解析**：Prompt Compiler 将中文/英文主观形容词（“副歌再炸一点”、“电钢太闷/太浑浊”、“底鼓和贝斯打架”）结合当前 `ProjectMeta` 与 `MixingDiagnosticIssue` 自动翻译成结构化工具调用序列。
4. **参考音频对齐（Reference Audio）** *[P2]*：支持拖入外部 `.wav`/`.mp3` 或选择工程内参考轨，经 Python MIR 提取 BPM、调性、和弦序列、节拍瞬态 Groove 模板、响度 LUFS 与 31 段频谱包络，写入 Prompt 上下文约束后续生成与 EQ 匹配。
5. **音频/哼唱转编曲（AMT）** *[P2]*：读取用户录制的单轨人声哼唱/吉他录音或粗糙 MIDI，对齐当前网格并自动补全和弦与适配鼓组。

### 3.3 可控 MIDI 生成、声部重绘与零延迟 A/B/C 盲测
1. **声部级局部重绘（Voice-Level Inpainting）**：支持设置 `lockedPitches`（例如在鼓轨锁定 `36 Kick` 和 `38 Snare`，仅重新生成 `42/46 Hi-Hat` 切分；或在钢琴轨保留根音只改高声部旋律），护栏层强制保留锁定音符 ID 不被删除或改动。
2. **A/B/C 实时盲测试听（双层策略）**：
   - **内存实时切换（WebAudio 零延迟）**：每次生成返回 `2–3` 个倾向不同的 `SectionTake` 候选（如 `v1 紧凑律动 / v2 延音氛围 / v3 切分加花`）。点击播放头对齐试听切换时，`audioEngine.ts` 在 **10ms Equal-Power Crossfade** 窗口内平滑切换调度中的内存音符切片与临时 FX Patch，保证 **无爆音（Click-free）且严格锁拍**。
   - **按需离线渲染（Native HQ）**：仅在用户点击 `Apply` 正式写入后，或主动触发试听烘焙时，才调用 Python `render_engine.py` 进行 Surge XT/FluidSynth 离线渲染（避免盲测切换等待数秒）。
3. **4 路确定性 60fps 宏滑块（Macro Sliders）**：
   - `节奏复杂度 (Density)`：按生成时标记的音符优先级（Downbeat Core > Chord Guide > Groove Ghost > Fill）实时过滤/恢复装饰音，`0` 网络请求；
   - `摇摆度 (Swing)`：直接联动确定性 Swing 网格移位；
   - `情绪明暗 (Brightness)`：实时调控目标轨 EQ 高切/低通截止频率与高架增益；
   - `混音干湿比 (Wet/Dry)`：统一按比例微调当前结果挂载 FX 与 Return 发送量。

### 3.4 智能混音、自动化与工程诊断
1. **工程体检与冲突预警** *[P1]*：按需或一键运行 Python DSP 体检（[audio_analyzer.py](file:///c:/Users/%E6%9D%8E%E5%88%98%E7%88%BD/.gemini/antigravity/scratch/cadence-daw/backend/audio_analyzer.py)），分轨扫描：
   - 低频/中低频频段掩蔽冲突（如 Kick 与 Bass 在 `60–110Hz` 能量高度重合）；
   - 单轨动态过宽（波峰因数 Crest Factor 过大）、立体声相关性 `< 0`（反相风险）；
   - 总线真峰值 `True Peak > -0.3 dBFS` 或综合响度超标；
   产出清单并在每条建议中附带可一键试听应用的修复工具链。
2. **FX 信号流透明化 & 简版节点连线**：执行混音指令后，在对话卡片与 `FxChainView` 中以水平信号流胶囊展示每步节点（例如 `EQ (-2.5dB @ 95Hz) → Comp (Atk 30ms) → Tape (+15% Drive)`），点击任意胶囊可直接展开微调或旁路；存在 Return 发送或 Sidechain 时显示直观连线箭头。
3. **FX 参数自动化轨（Automation Lanes）** *[P1]*：支持为 `EQ cutoff`、`Track volume/pan`、`Send level`、`FX mix` 绘制和 AI 写入时间自动化包络节点，解决 Build-up 扫频自动化真实落盘问题。
4. **本地插件/音色感知与缺失降级**：Agent 优先检索 [libraryScanner.ts](file:///c:/Users/%E6%9D%8E%E5%88%98%E7%88%BD/.gemini/antigravity/scratch/cadence-daw/electron/libraryScanner.ts) 扫描得到的本地 SF2/SF3（`602` 预置）与 Surge XT（`50` 精选预置）；若外部模板或提示请求了未安装的第三方插件，必须查表自动降级为 Cadence 内置 9 种 DSP FX 或标准 GM 预置，并在 `AgentMessage` 顶部弹出黄色提示条告知用户替代方案。

### 3.5 信任机制、两层回滚与技术解释
1. **Diff 预览与单片段粒度审核**：保留并扩展现有 `PendingDiff` + `DiffViewMode`（Original / Diff 对比视图 + 单 Clip Accept/Revert），跨轨复合改动必须列出轨道数、音符增减数及 FX 参数变化量清单。
2. **两层回滚防覆盖机制**：
   - **未 Apply 丢弃**：直接在候选层丢弃 `PendingDiff` / `Take`，主 Undo 栈纹丝不动；
   - **已 Apply 精确撤销**：记录 `AiOperationRecord`（含修改的 Clip/Track ID 与应用后快照哈希）。点击“撤销本次 AI 操作”时，若对应 Clip/Track 未被用户后续手工修改，仅局部精准回滚该 AI 操作而不破坏用户在其他轨道做的手工精修；若检测到与后续手工编辑存在同一 Clip/FX 冲突，明确弹窗提示用户选择“仅撤销未冲突部分 / 全工程回滚到该 Checkpoint / 保留手工”。
3. **强制 1 句技术决策解释**：Orchestrator 系统提示词与响应 Schema 强制要求每条变更总结附带简短声学/乐理依据（如：`在 Warm Sub Bass 的 85Hz 衰减 3dB 並挂接 Dusty Drums 侧链，消除底鼓下潜浑浊`）。

### 3.6 本地 MCP Server（端口 `3842`）
当 `Settings -> Expose DAW as Local MCP Server` 开启时，Electron 主进程启动本地 HTTP/SSE（或 stdio）MCP Server，将 `AI_TOOL_REGISTRY` 与诊断读取接口安全暴露给外部 AI 客户端，所有写入经主进程 IPC 转发到活跃 `useDawStore` 执行并触发 `PendingDiff` 或历史记录。

---

## 4. 接口契约（Host Interface Contract）与工具扩展规划

### 4.1 内部与跨进程三类契约映射

| PRD 契约分类 | 原型接口 | Cadence 实际落地映射 |
| :--- | :--- | :--- |
| **状态读取** | `getProjectMeta()` / `getSelectionContext()` / `getTracksAndMidi()` | `aiTools.ts` 只读工具 `get_project_overview`, `get_clip_details`, `analyze_harmony`, `inspect_midi_issues`；选区由 `useDawStore.selection` 实时注入上下文 |
| **状态读取** | `getAudioBuffer(track_ids, bars)` | Electron IPC `analyzeAudioProject(project, options)` → `backend/audio_analyzer.py`（共享临时音频导出流水线） |
| **状态读取** | `getInstalledPlugins()` | 现有 `window.cadenceDesktop.scanLocalRuntime()` + `search_instruments` / `search_effects` |
| **写入与控制** | `previewMidi()` / `previewMixing()` | `audioEngine.startPreviewTake(take, fadeMs=10)`（WebAudio 内存热切，10ms equal-power fade） |
| **写入与控制** | `commitTransaction(ops[])` | `applyCommandsTransaction(project, commands, { aiContext })`（含护栏校验与 `track.locked` 防护） |
| **写入与控制** | `syncMarkers(sections[])` | `CommandBus` 内置 `SYNC_MARKERS_FROM_SECTIONS` 自动/按需同步 `project.markers` |
| **写入与控制** | `setTransport(action, bar)` | `useDawStore.seekBeat / togglePlay / SET_LOOP` + 现有 `set_transport` 工具 |
| **双向回调** | `onHostProjectChanged` / `onSelectionChanged` / `onPlayheadMoved` | 由于采用单一 `Project` SSOT，`ArrangerTrack`、上下文芯片与 60fps 进度条直接通过 Zustand 细粒度 selector 自动同步，无双写一致性风险；外接 MCP 客户端则通过 IPC EventEmitter 推送变更通知 |

### 4.2 Phase 3 新增 AI 工具与 CommandBus 规划（`59 -> 72` 个工具）
在现有 `59` 个确定性工具基础上，Phase 3 分批新增 `13` 个工具（同样 100% 受 `track.locked` 与 `guardrails.ts` 约束）：
- **结构画布（6）**：`create_section`, `update_section`, `delete_section`, `set_section_lock`, `select_section_take`, `generate_section_takes`
- **声部重绘与宏（2）**：`inpaint_clip_region`（支持 `lockedPitches`）, `apply_macro_adjustments`
- **自动化轨（3）**：`create_automation_lane`, `set_automation_points`, `clear_automation_lane`
- **混音体检与降级（2）**：`run_mix_diagnostics`, `resolve_plugin_fallback`

---

## 5. 非功能性需求、确定性护栏与分阶段排期

### 5.1 性能与体验指标
- UI 与状态树同步延迟 `< 50 ms`（局部 selector + Direct-DOM 60fps 游标渲染，禁止订阅高频状态的非动画组件重绘）。
- A/B/C Take 盲测切换：`<= 10 ms` Equal-Power Crossfade，零咔哒声爆音（Click-free），切换不中断当前走带时钟。
- LLM 长耗时任务（全曲生成 / 多轨诊断）必须流式输出工具进度与阶段标签，提供一键 `Cancel`（`AbortController` + 子进程 `taskkill`）。

### 5.2 确定性护栏（`src/engine/guardrails.ts`）
- **MIDI 护栏**：所有写入/修改后的音符强制修正 `durationBeats >= 0.0625`、`velocity ∈ [1, 127]`、`pitch ∈ [0, 127]`；若非刻意和弦叠加，自动裁剪或去重同轨道同音高完全重合的重复 Note；当目标乐器存在 `pitchRange` 且非鼓轨时，支持可选八度折叠回合法音域。
- **音频安全护栏**：禁止 AI 单次把 Track/Return/Master `volumeDb` 设置为 `> +6.0 dB` 或超出单步安全跳变上限（如 `+12 dB`）；EQ 单频段增益钳位在 `[-18, +18] dB`；Master Limiter 默认开启保证最终渲染峰值不超过 `-0.1 dBFS`。
- **降级护栏**：当插件名称不在本地已扫描资产清单中时，通过映射字典自动替换（例如 `ValhallaRoom` → `fx_reverb` `Plate/Hall`；`FabFilter Pro-Q` → `fx_eq`；未知 Synth → 匹配同 `synthProfile` 的 Surge XT/SF2 预置），并在操作日志写明替代说明。

### 5.3 推荐实施排期
- **P0（Agent 核心闭环 + 结构画布）**：Arranger Section 轨道、真实 LLM 流式工具编排（含 1 句技术解释 + 中断）、`Ctrl/Cmd+K` 内联指令条、声部级局部重绘（`lockedPitches`）、WebAudio 10ms A/B/C Take 盲测与 4 路实时宏滑块、MIDI/音频护栏与精准回滚账本。
- **P1（混音诊断 + 自动化包络 + MCP）**：FX 参数自动化轨（`AutomationLane`）、Python `audio_analyzer.py` 工程混音体检与一键修复、FX 信号流胶囊与侧链连线视图、本地 MCP Server（端口 `3842`）。
- **P2（多模态音频理解）**：参考音频特征提取与风格对齐、单轨音频/哼唱转 MIDI（AMT）。
