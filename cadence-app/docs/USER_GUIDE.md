# Cadence — AI-Native MIDI DAW 使用指南

欢迎使用 **Cadence**！这是一款融合 **Cubase 式高效率手工 MIDI 编曲体验** 与 **AI 原生协作制作能力** 的音乐工作站，支持零 API Key 直连本机 **Google Antigravity（AGY）**，并可作为本地 **MCP Server** 让外部 AI Agent 直接读写与编排工程。

---

## 1. 快速开始与运行模式说明

### 1.1 两种运行模式对比

| 功能能力 | Electron 桌面端（推荐） | 浏览器 Web 预览（`npm run dev:web`） |
| :--- | :---: | :---: |
| **多轨编排、钢琴卷帘、混音台、WebAudio 实时演奏** | ✅ | ✅ |
| **AGY（`agy.exe`）免 Key 流式 AI 编曲与工具调用** | ✅（主进程 IPC） | ✅（Vite dev `/__cadence_agy/*`） |
| **本地内置智能引擎兜底（无网络/离线可用）** | ✅ | ✅ |
| **云端模型直连（OpenAI / Anthropic / Gemini / DeepSeek）** | ✅（`safeStorage` 加密存 Key） | ❌（受浏览器 CORS 限制，自动提示/回退） |
| **原生音色库渲染（SF2/SF3 + Surge XT）与 WAV/FLAC/MP3 混缩导出** | ✅ | 仅支持 `.mid` 工程与 MIDI 导出 |
| **Python MIR 频谱深度体检 / 参考音频对齐 / 音频转 MIDI** | ✅ | 提供启发式基础体检 |
| **本地 MCP Server (`http://127.0.0.1:3842/mcp`)** | ✅ | ❌（由 Electron 桌面端托管运行） |

### 1.2 启动方式
- **桌面端直接使用**：双击工作区 `start-cadence-app.bat` 或桌面 **Cadence** 快捷方式直接启动已构建的桌面端应用。
- **开发热重载模式**：在项目目录执行 `npm run dev`（或双击 `start-cadence.bat`）。
- **仅网页端预览**：执行 `npm run dev:web`（默认端口 `5173`，如需指定端口可执行 `npx vite --port 5180`）。

### 1.3 可选本地运行时前提
- **使用原生音色库与高质量离线渲染**：需存在 `D:\AIformusic`（内含 Python `.venv`、FluidSynth、Surge XT VST3、FFmpeg 与 SoundFont 音色库）。
- **使用 AGY 免 Key AI 制作人**：需已安装并登录本机 `agy.exe`，且代理服务（如 v2rayN，默认 `http://127.0.0.1:10808`）处于运行状态。

---

## 2. 三区工作室界面导览

1. **顶部走带与主控栏（`TopTransportBar`）**
   - 工程名（双击可重命名）、`Save` 与未保存状态点、`TAP` 测速、BPM / 拍号 / 调式（如 `92 BPM · 4/4 · C Minor`）、点击可切换小节与时间码的 LCD 显示器、循环 `Loop` 开关及左右定位器数值拖拽条。
   - 右侧快捷按钮：`1B` 预备拍、录音模式切换（`OVR` 叠录 / `REP` 覆盖）、`Alt+K` 电脑键盘弹奏、`HQ` 原生高质量试听、`⌘K` 行内 AI 指令、`Mix Check` 体检抽屉以及左/下/右三区显隐开关。
2. **左侧浏览器（`LeftSidebar`，`Ctrl+Alt+L`）**
   - **Threads**：管理多组 AI 制作对话线程。
   - **Sounds**：检索本地 SF2/SF3（按库/音色组过滤与内联切换 Bank/Program）与 Surge XT 预置，支持试听与直接拖拽至音轨或空白编排区建轨。
   - **Effects**：9 种内置 DSP 效果器（EQ、压缩、混响、延迟、合唱、饱和、Lo-Fi 等）与 4 套效果链预设，支持拖拽挂载。
   - **Files**：工程 `.cadence.json` 打开/保存、快速保存、本地 2 秒自动恢复（`Restore Autosave`）及版本快照（Checkpoints）。
3. **中央工作区（`ArrangementView` + `Lower Zone`）**
   - 顶部紧贴标尺的是 **AI 段落结构画布（`ArrangerTrack`）** 与 **和弦轨（`CHORD TRACK`）**。
   - 中间为多轨编排时间轴（默认 64 小节，最高可扩展至 999 小节，末尾支持 `+16 Bars` 一键扩容），每轨支持展开 **Automation** 参数包络轨。
   - 下方为 **Lower Zone（`BottomDock`，`Ctrl+Alt+B` 收放、`Shift+E` 最大化）**，可在 **Piano Roll**、**Instrument & FX** 与 **Mixer** 间快速切换。
   - 最底部 **22px `StatusBar`** 实时提示当前工具修饰键用法、选中信息与宿主状态。
4. **右侧 AI 制作人面板（`AgentPanel`，`Ctrl+Alt+R`）**
   - 顶栏切换 `ask` / `plan` / `agent` 模式、打开 `⌘K`、混音体检、以及模型配置徽章（默认显示 `AGY · auto`）。

---

## 3. Cubase 风格手工编曲与混音操作

### 3.1 九大工具与悬浮工具盒
- 按数字键 **`1`–`9`** 切换工具（编排区 `1–8`，钢琴卷帘 `1–9`）：
  `1 Select` · `2 Range` · `3 Split` · `4 Glue` · `5 Erase` · `6 Zoom` · `7 Mute` · `8 Draw` · `9 Line（线性绘制力度/CC）`。
- **右键画布空白或事件** 可在光标处弹出 **Cubase 工具盒**；按 **`Esc`** 随时切回 `Select`（或取消音符选中）。
- 鼠标移动时会有轻量级 `CursorToolBadge` 随行提示当前工具；按 **`F1`** 或 **`?`** 打开快捷键总表，点击工具按键徽章可自定义改键（自动冲突互换并保存在本地）。

### 3.2 编排区（Arrangement）技巧
- **吸附与精度**：工具栏支持切换 `Bar | 1/2 | Beat` 吸附模式，按住 `Ctrl+Drag` 临时关闭吸附做精细对齐；`Ctrl+I` 开关 **Info Line** 直接输入/拖拽修改 Clip 起始小节、长度、内部循环（设 `0` 清除）、移调与静音。
- **轨道头交互**：
  - 鼠标左键沿 `M / S / R` 垂直划过可批量连续切换；`Alt+Click` 轨道 `S`（或 `Shift+S`）独占 Solo。
  - 点击 **`🔒 Lock`** 开启 AI 防篡改保护（阻止所有 AI 与 MCP 工具改动该轨及轨内 Clip）。
  - 点击 **`A`** 展开自动化轨道，在下拉菜单切换 `Volume` / `Pan` / `Send Reverb` / `Send Delay` / `Filter Cutoff`（支持 `Linear` / `Exp` / `Step` 插值曲线切换）。
  - 点击 **`e`** 快速打开下区效果器机架；右键轨道头可更换 **8 种轨道主题色**。
- **拖拽直达**：从左侧拖音色到轨道头换乐器、拖到编排区空白处自动建轨并创建 4 小节 Clip；从系统文件夹直接拖入 `.mid` / `.midi` 文件导入多轨工程。

### 3.3 钢琴卷帘（Key Editor）技巧
- **双 Pass 精准琴键**：严格 7 白键 + 5 黑键层次渲染，黑键占左侧 `62%` 宽度；开启 `Fold`（音阶折叠）隐藏调外音。
- **速度、量化与和声工具**：按住 **`Ctrl+Shift+Drag`** 垂直拖拽音符调节力度；快捷键 **`Q`** 量化（工具栏可切换 `100% / 75% / 50% / 25%` 量化强度）、`Alt+H` 人性化、`Alt+L` 连奏、`Alt+U` 扫弦琶音；底部包络区可快速切换 `Vel` / `Bnd（弯音）` / `Mod` / `Sus`。

### 3.4 混音台、旋钮精调与 MIDI 录制
- **旋钮/推子精调**：`StudioKnob` 支持滚轮调节（`Shift+滚轮` 微调）、按住文字标签上下拖拽、**双击/点击数值框直接键盘输入**、`Ctrl/Alt+Click` 一键复位默认值。
- **MIDI 实时录音**：连接外接 MIDI 键盘，或按 `Alt+K` 启用电脑键盘弹奏（`Z/X` 升降八度、`C/V` 调力度），按 `R` 或小键盘 `*` 开启 `1B` 预备拍录制；支持 `OVR（叠录）` 与 `REP（覆盖）`。

---

## 4. AI 制作人、AGY 直连与 Phase 3 工作流

### 4.1 配置模型与 AGY 直连（默认开箱即用）
1. 点击右上角模型徽章（如 `AGY · auto`）或设置齿轮进入 **Cadence Settings**。
2. 默认 Provider 为 **`Antigravity (AGY · Local CLI)`**：
   - **免 API Key**：自动复用本机已登录的 Antigravity OAuth 会话。
   - **AGY Model**：点击下拉可选择本机实时检测到的约 `21` 个模型（默认 `Auto` 由 AGY 托管选择）。
   - **Local Proxy URL**：默认为 `http://127.0.0.1:10808`（对应本地 v2rayN 端口，仅限本机回环地址）。
   - 点击 **`Test`**：状态条显示绿色就绪信息即说明代理与 `agy.exe` 连通成功。
3. 如在 **Electron 桌面端** 使用云端模型（OpenAI / Anthropic / Gemini / DeepSeek / Custom），输入 API Key 后点击 **`Save`**，凭据将通过操作系统 `safeStorage` 加密存储。

### 4.2 Agent 指令与审核

- 在 **Agent** 中直接输入分析、规划或编曲指令。已有的 Ask 和 Plan 会话会保留历史，并在 Agent 中继续使用。
- AGY 每次最多执行 9 轮 DAW 工具，其他模型最多执行 6 轮。中途响应失败时，已完成的修改保留在 **PendingDiff** 中。接受或还原当前修改后即可继续。
- **上下文附着**：选中左/中区音轨与片段后，也可在右下角点击 **`+ @Track`** 附加多条参考轨给 AI 对齐节奏与和声。

### 4.3 顶部 AI 段落画布与 10ms A/B/C 盲测
- 在编排尺上方的 **`ArrangerTrack`** 中，可拖动每个段落的能量曲线节点、点击边缘 `+` 向上下游生长新段落、点击末端菱形设置过渡（如 `Sweep` / `Break` / `Drop`）。
- 点击某段落（或发指令 `"给副歌生成 3 个版本"`）可一次生成 **`v1` / `v2` / `v3`** 三个候选 Take：
  - **单击 `v1/v2/v3`**：在不中断播放的前提下进行 **10ms 无爆音实时盲测**；
  - **双击版本按钮或点击 `✓ Apply`**：将当前版本正式写入工程（仅记为 1 步 Undo）。
  - 锁定某段落（Lock 锚点）后，AI 在重新生成周边段落时会自动绕开且保留其和声锚点。

### 4.4 `Ctrl+K` 行内指令与鼓组声部锁
- 随时按 **`Ctrl+K`**（或 **`Cmd+K`**）打开 `InlinePromptBar`，顶部会自动显示当前锁定的轨道与小节范围。
- 当选中鼓轨时，会出现 **`Kick 36` / `Snare 38` / `Hat 42`** 声部锁按钮——锁住底鼓/军鼓后发送 `"重绘切分 Hi-Hat 并加花"`，AI 会严格保留底鼓/军鼓原始音符，只对未锁定打击乐重绘。

### 4.5 60fps 四宏旋钮与 Diff 审核 / 冲突回滚
- **4-Macros 实时微调**：在 `AgentPanel` 展开 Macros，拖拽 **Density（密度）**、**Swing（摇摆）**、**Brightness（明亮度）**、**Wet/Dry（湿干比）** 滑块实时听效果，不污染撤销栈；满意后点 **Apply Macros** 一次性提交 1 步 Undo。
- **PendingDiff 逐片段审核**：AI 执行变更后，下方出现绿色/琥珀色 Diff 条，支持切回 `Original / Proposed` 盲测对比，并支持全部 `Accept All` / `Revert All` 或按单个 Clip `Accept` / `Revert`。
- **冲突感知选择性回滚**：已采纳的 AI 操作会记录在执行历史中。事后若你又手工精修了其中某几条轨道/片段，再点击回滚该 AI 操作时，系统会弹窗提示冲突清单，支持 **“仅撤销未冲突部分（保留你的手工精修）”** 或 **“整体恢复到操作前快照”**。

### 4.6 混音体检与参考音频对齐（`Mix Check`）
- 点击顶部或 Agent 面板的心率折线图标打开 **`MixingDiagnosticsDrawer`**：
  - **Mix Health**：检测 `60–110Hz` 低频掩蔽、动态 Crest Factor、L/R 相位相关性、True Peak 与 LUFS，点击 **`Preview Fix`** 可生成带 Diff 预览的修复方案（如自动插入侧链压缩）。
  - **Signal Flow**：可视化查看每条音轨的 FX 串联与 `SC←Track` 侧链触发关系。
  - **Reference & AMT**（桌面端）：导入本地参考音频自动提取 BPM/调式/和弦/频段特征，或将单音旋律 WAV 音频自动转写为量化 MIDI 音符。

---

## 5. 将 Cadence 作为本地 MCP Server 接入外部 AGY

在 **Electron 桌面端** 运行 Cadence 时，内置 MCP Server 默认监听在 **`http://127.0.0.1:3842/mcp`**（暴露全量 `72` 个 DAW 工具）。

### 5.1 开启与一键注册
1. 打开 Cadence 右上角 **Settings** → 确保 **`Expose DAW as Local MCP Server`** 开关处于开启状态（默认端口 `3842`）。
2. 在该卡片右侧直接点击 **`Register in AGY`** 按钮，看到绿色 **`AGY MCP Registered`** 徽章即完成注册。

### 5.2 命令行手动注册 / 校验（可选）
```powershell
# 注册 Cadence MCP 到 AGY
agy.exe mcp add --type http cadence-daw http://127.0.0.1:3842/mcp

# 验证列表状态（应显示 enabled http://127.0.0.1:3842/mcp）
agy.exe mcp list
```
> **安全与工作流提示**：MCP 仅接受本机回环（`127.0.0.1` / `localhost`）来源请求。外部 AGY 通过 MCP 写入的变更同样严格受轨道锁（🔒）与段落锁约束，并进入 Cadence 的 `PendingDiff` 待审核状态，随时可预览或撤销。

---

## 6. 保存、自动恢复与导入导出

- **工程保存**：`Ctrl+S` 快速覆盖或触发下载 `.cadence.json`；`Ctrl+Shift+S` 另存工程快照。
- **自动恢复**：工程改动停止 `2` 秒后自动缓存到 `localStorage`，在左侧 **`Files`** 面板点击 **`Restore Autosave`** 可随时恢复上次意外关闭前的工程。
- **导出（`ExportModal`）**：
  - **Standard MIDI (`.mid`)**：Web 与桌面端均可使用，完整保留复合拍号、速度、Marker、Bank 128 鼓组通道、Pitch Bend 与 CC 包络。
  - **音频混缩导出（Electron 桌面端）**：支持 `WAV`、`FLAC`、`MP3` 及分轨 `Stems` 打包导出，可选开启 **`-14 LUFS`** 响度标准化。

---

## 7. 常用快捷键速查

| 快捷键 | 功能说明 |
| :--- | :--- |
| **`1` – `9`** | 切换 Cubase 9 工具（`1 Select` … `8 Draw`、`9 Line`） |
| **`Esc`** | 逐层关闭浮层/菜单 → 取消音符选中 → 切回 `Select` 工具 |
| **`Space` / `Num 0`** | 播放或暂停（`Space`）、停止并复位（`Num 0`） |
| **`R` / `Num *`** | 开启/关闭 MIDI 实时录制 |
| **`/` / `C` / `F`** | 开关循环（`/`）、节拍器（`C`）、自动滚屏跟随（`F`） |
| **`J` / `Q` / `Alt+X`** | 开关吸附（`J`）、量化选中音符（`Q`）、从播放头分割 Clip（`Alt+X`） |
| **`Alt+H` / `Alt+L` / `Alt+U`** | 人性化（`Alt+H`）、连奏（`Alt+L`）、扫弦（`Alt+U`） |
| **`G` / `H` / `Shift+F`** | 水平缩/放（`G`/`H`）、工程适应视口全览（`Shift+F`） |
| **`Ctrl+I` / `Shift+E`** | 开关 Info Line（`Ctrl+I`）、最大化下区编辑器（`Shift+E`） |
| **`Ctrl+K` / `F1` 或 `?`** | 唤起行内 AI 指令（`Ctrl+K`）、查看/自定义快捷键总表（`F1`） |
| **`Ctrl+Z` / `Ctrl+Y` / `Ctrl+S`** | 撤销 / 重做 / 保存工程 |

*(注：在 Windows 中文输入法选词或合成期间，系统会自动屏蔽全局 DAW 快捷键与 `Enter`/`Esc` 提交，避免中断拼音打字。)*

---

## 8. 常见问题排查（FAQ）

1. **Settings 里显示 `Proxy OFF` 或 AGY 请求超时怎么办？**
   - 检查本机代理软件（如 v2rayN）是否已运行，且混合/HTTP 端口与 `Local Proxy URL`（默认 `http://127.0.0.1:10808`）一致；确认无误后在 Settings 点击 **`Test`** 重新探测。
2. **浏览器模式选择 OpenAI / DeepSeek 后点击发送没有远端请求？**
   - 浏览器安全策略限制前端直接跨域携带第三方 API Key 请求云端接口，此时 Cadence 会自动切回本地内置确定性引擎（也可切换到 **`Antigravity (AGY · Local CLI)`** 在 `npm run dev:web` 模式下免 Key 使用真实大模型，或启动 Electron 桌面端）。
3. **打开 Web 页面后点击播放没有声音？**
   - 浏览器要求页面有一次点击交互后才会唤醒 `AudioContext`。点击 `TopTransportBar` 的播放按钮或钢琴卷帘任意琴键即可激活；如仍无声，检查轨道是否被静音（`M`）或其它轨道处于独占 `Solo`（`S`）状态。
4. **外部 AGY 调用 `cadence-daw` MCP 工具失败或提示超时？**
   - 确保 Cadence **Electron 桌面端**正在运行且 Settings 中 MCP 开关已打开（状态胶囊显示 `127.0.0.1:3842`）；如桌面端刚重新编译或切换端口，可在 Settings 点击 **`Re-register AGY`** 刷新注册。
