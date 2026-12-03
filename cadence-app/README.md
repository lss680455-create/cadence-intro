# Cadence — AI-Native MIDI DAW

> Codex-style desktop MIDI Workstation & AI Producer Studio built with **Electron**, **React 19**, **TypeScript**, **Zustand**, **Canvas 2D**, native **Google Antigravity (AGY)** integration, and a local **FluidSynth + Surge XT + Pedalboard + FFmpeg** audio engine.

Cadence pairs fast **Cubase-style manual MIDI & arrangement editing** with a **command-driven AI workflow** where every edit—human, local AGY, cloud LLM, or external MCP—passes through the same `DawCommand` bus, supports full Undo/Redo, enforces per-track & per-section **Lock** guards, and surfaces interactive **Per-Clip Diff Review** and **Conflict-Aware Selective Rollback**.

---

## Documentation

| Document | Audience | Contents |
| :--- | :--- | :--- |
| **[User Guide (`docs/USER_GUIDE.md`)](./docs/USER_GUIDE.md)** | Musicians / Users | 三区界面导览、Cubase 手工编曲技巧、AGY 免 Key 接入、Arranger 盲测、MCP 注册与 FAQ |
| **[Architecture (`docs/ARCHITECTURE.md`)](./docs/ARCHITECTURE.md)** | Engineers / Contributors | 系统分层全景、6 大架构不变量、AGY/MCP 时序、WebAudio + Python 引擎与安全模型 |
| **[Engineering Handoff (`HANDOFF.md`)](./HANDOFF.md)** | Maintainers | 完整测试状态、25 音色库清单、Windows 工程注意事项与加固记录 |
| **[Phase 3 PRD](./docs/PHASE3_PRD.md) & [Handoff](./docs/PHASE3_HANDOFF.md)** | Specs | Phase 3 AI 交互规范 v2.0、护栏、自动化、Takes 与 MIR 设计规格 |

---

## Key Capabilities

### Arrangement, MixConsole & Key Editor
- **Arrangement Timeline (`ArrangementView.tsx`)**: Multi-track clip arrangement, compound time signatures (`4/4`, `3/4`, `6/8`, `7/8`, etc.), loop bars, section markers, Chord Track, cycle locators, track Mute/Solo/Arm/Lock, and Track Header `e` quick-toggle for FX chains.
- **Key Editor (`PianoRollView.tsx`)**:
  - **2-Pass Vertical Piano Keyboard**: Strictly 7 white keys (`C–B`) + 5 overlay black keys (`62%` width) per octave with accurate hit-testing, `Scale Fold` dark keys, and an `88px` GM Drum Lane (`Kick` through `Cowbell / Perc`).
  - Scale highlighting, chord detection, note velocity stems, inline `Ctrl+Shift+Drag` velocity HUD, Pitch Bend (`cc: -1`) & CC lanes, plus **Diff View** accept/revert per clip.
- **MixConsole & Channel Strip (`MixerView.tsx`, `FxChainView.tsx`)**: Track volume/pan, logarithmic faders (`-12..+6 dB` top travel curve), Return A/B sends, 9 DSP FX inserts, 2-pass sidechain ducking, Master Limiter, and Mono Sum toggle.

### Cubase-Style Manual Workflow & Shortcuts
- **9-Tool Cubase Palette**: Switch tools on the fly with `1–9` (Arrangement `1–8`, Key Editor `1–9`) or **Right-Click** to open the floating **Cubase Tool Box** at the cursor.
- **Cursor Tool HUD (`CursorToolBadge`)**: A low-overhead cursor-following badge displays the active tool (and briefly expands with `[key] ToolName` when switching tools via shortcut, Right-Click menu, or `Esc`).
- **IME-Safe & Customizable (`ShortcutsModal`, `F1` / `?`)**: Global shortcuts normalize via `KeyboardEvent.code` so bindings keep working under Windows Chinese IME. Any tool shortcut (`1–9`) can be rebound in the Key Commands modal and persisted locally (`localStorage`).

### Hybrid Audio Engine, Local Sound Library & SMF I/O
- **WebAudio + Native Studio Backend**: Instant real-time WebAudio playback, `1B` count-in recording (`OVR` / `REP`), WebMIDI + QWERTY Musical Typing (`Alt+K`), native SF2/SF3/Surge audition with 64-entry LRU caching, and `HQ` native buffer preview.
- **Local Soundbank Discovery**: Scans `D:\AIformusic` and custom library folders for **25 SF2/SF3 banks (602 presets)** and **50 curated Surge XT patches** (`6,125` `.fxp` files on disk) with inline Bank/Program selectors.
- **Standard MIDI & Audio Mixdown (`ExportModal`)**: Zero-dependency SMF Type 0/1 `.mid` import & export (preserving tempo, compound meters, markers, Bank 128 GM drums, CCs, and Pitch Bend) plus native `WAV`, `FLAC`, `MP3`, and per-track `Stems` export with optional `-14 LUFS` loudness normalization.

### AI-Native Parity (`72` Tools + AGY Zero-Key CLI + Bidirectional MCP)
- **Zero-Key Local AGY Provider**: Defaults to local **Antigravity (`agy.exe`)** via `--input-format stream-json` (`stdin`) in both Electron Desktop and Vite Web Preview (`npm run dev:web`), plus `safeStorage`-encrypted OpenAI / Anthropic / Gemini / DeepSeek / Custom providers in Electron and offline deterministic fallback.
- **CommandBus SSOT & Guardrails**: All `72` deterministic tools in `AI_TOOL_REGISTRY` mutate project state solely via `73` `DawCommand` actions, enforcing `track.locked`, `section.status === 'locked'`, voice-level `InpaintingMask`, and FNV-1a conflict-checked selective rollback.
- **Arranger Canvas, 10ms A/B/C Takes, Macros & MIR**: Top `ArrangerTrack` with SVG energy curves and 10ms equal-power crossfaded `v1/v2/v3` takes, 60fps 4-Macro sliders, expandable multi-parameter `AutomationLaneView`, `Ctrl/Cmd+K` `InlinePromptBar`, Python STFT/LUFS/AMT `MixingDiagnosticsDrawer`, and local Streamable HTTP/SSE MCP Server (`127.0.0.1:3842/mcp`).

---

## Quick Start

### Prerequisites
- **Node.js** (`>= 20`) & **npm**
- *(Optional, for native SF2/SF3/Surge XT/FFmpeg rendering & offline mixdown)*: Local audio runtime at `D:\AIformusic` (Python `3.11.8` `.venv`, FluidSynth `2.6.1`, Surge XT `1.3.4`, Pedalboard `0.9.26`, FFmpeg `9.0.2`). In browser-only mode (`npm run dev:web`), Cadence runs with its built-in WebAudio DSP engine.

### Commands

```bash
# 1. Install dependencies (if needed)
npm install

# 2. Launch Electron + Vite hot-reload desktop app
npm run dev

# 3. Or launch Web-only UI in your browser
npm run dev:web

# 4. Type-check and build full Electron + Web bundle
npm run typecheck
npm run build
```

### Windows Launchers
- **Built App Script**: `start-cadence-app.bat` (or desktop `Cadence.lnk` shortcut)
- **Dev Hot-Reload Script**: `start-cadence.bat`

### Verification Suite

```bash
# TypeScript strict check & production bundle
npm run typecheck
npm run build

# Native Python + FluidSynth + Surge XT + Pedalboard + FFmpeg + MIR/AMT E2E tests (11/11)
D:\AIformusic\.venv\Scripts\python.exe backend\test_render_engine.py
```

---

## Cubase Keyboard Shortcuts Reference

Press **`F1`** or **`?`** inside Cadence at any time to view the interactive **Cubase Key Commands & Mouse Modifiers** sheet or click any tool badge (`1–9`) to customize its key.

### Tool Palette

| Default Key | Tool | Availability | Action |
| :---: | :--- | :--- | :--- |
| **`1`** | **Select** | Arrangement, Key Editor | Object selection, marquee, move, resize, `Alt+Drag` duplicate |
| **`2`** | **Range** | Arrangement, Key Editor | Select time range across bars/beats |
| **`3`** | **Split** | Arrangement, Key Editor | Split clip at bar or note at beat |
| **`4`** | **Glue** | Arrangement, Key Editor | Glue adjacent clips or same-pitch notes |
| **`5`** | **Erase** | Arrangement, Key Editor | Click or sweep to delete clips or notes |
| **`6`** | **Zoom** | Arrangement, Key Editor | Click to zoom in horizontally (`Alt+Click` to zoom out) |
| **`7`** | **Mute** | Arrangement, Key Editor | Click or sweep to toggle clip or note mute state |
| **`8`** | **Draw** | Arrangement, Key Editor | Paint new clips or MIDI notes with length |
| **`9`** | **Line** | Key Editor | Draw linear velocity or CC ramps in the lane |
| **`Right-Click`** | **Tool Box** | Arrangement, Key Editor | Open floating Cubase Tool Box at cursor |
| **`Esc`** | **Reset** | Global | Return to **Select** tool / clear note selection |

### Transport, Zoom, Tracks & MIDI Editing

| Shortcut | Action |
| :--- | :--- |
| **`Space`** / **`Num 0`** | Play / Pause (`Space`), Stop Playback (`Num 0`) |
| **`R`** / **`Num *`** | Toggle MIDI Record (commits held notes cleanly on stop) |
| **`C`** / **`/`** (`Num /`) | Toggle Metronome Click / Toggle Cycle (Loop) |
| **`P`** / **`L`** (`Num 1`) / **`Num 2`** | Set Locators to Selection (`P`), Jump to Left (`L`), Jump to Right (`Num 2`) |
| **`,`** / **`Home`** / **`Num .`** | Return to Bar 1 |
| **`[`** / **`]`** (`Num -/+`) | Rewind / Forward 1 Bar |
| **`F`** / **`Ins`** / **`Alt+K`** | Auto-Scroll (`F`), Add Section Marker (`Ins`), Musical Typing (`Alt+K`) |
| **`Ctrl+Click`** / **`Alt+Click`** *(Ruler)* | Set Left Locator (`Ctrl`) / Right Locator (`Alt`) |
| **`G`** / **`H`** (`Shift+G/H`, `Shift+F`) | Horizontal / Vertical Zoom Out & In, Reset Zoom (`Shift+F`) |
| **`Ctrl+Wheel`** / **`Ctrl+Shift+Wheel`** / **`Shift+Wheel`** | Horizontal Zoom / Vertical Zoom / Horizontal Scroll |
| **`Middle-Drag`** | Pan Timeline / Key Editor Canvas |
| **`F3`** / **`E`** / **`Enter`** | MixConsole (`F3`), FX / Channel Strip (`E`), Open Key Editor (`Enter`) |
| **`J`** / **`Q`** / **`Alt+X`** | Toggle Snap (`J`), Quantize Notes (`Q`), Split at Playhead (`Alt+X`) |
| **`Alt+H`** / **`Alt+L`** / **`Alt+U`** | Humanize / Legato / Strum Chords |
| **`M`** / **`S`** (`Alt+M`, `Alt+S`) | Track Mute / Solo (Clear All with `Alt+M` / `Alt+S`) |
| **`Shift+M`** / **`Shift+U`** | Mute / Unmute Selected Events |
| **`Alt+Drag`** / **`Ctrl+Drag`** | Duplicate Clip or Note (`Alt`) / Bypass Snap (`Ctrl`) |
| **`Ctrl+Shift+Drag`** / **`↑` `↓`** | Adjust Note Velocity, Pitch `±1` (`Shift ±12`), or Select Track |
| **`←` `→`** / **`Shift+←` `→`** | Nudge Selection / Resize Selection End |
| **`Ctrl+Z`** / **`Ctrl+Y`** | Undo / Redo |
| **`Ctrl+A/C/X/V/D`** / **`Del`** | Select All / Copy / Cut / Paste / Duplicate / Delete |

---

## Local Audio Runtime (`D:\AIformusic`)

| Component | Version | Verified Path | Purpose |
| :--- | :--- | :--- | :--- |
| **FluidSynth** | `2.6.1` | `D:\AIformusic\.runtime\fluidsynth\fluidsynth-v2.6.1-win10-x64-cpp11\bin\fluidsynth.exe` | SF2/SF3 rendering & Bank 128 GM drum routing |
| **Surge XT VST3** | `1.3.4` | `D:\AIformusic\.runtime\surge_xt\Surge XT.vst3\Contents\x86_64-win\Surge XT.vst3` | Hybrid synth (`6,125` `.fxp` on disk; `50` curated patches indexed) |
| **Python + Pedalboard** | `3.11.8` / `0.9.26` | `D:\AIformusic\.venv\Scripts\python.exe` | Hosts Surge XT VST3 + 9 FX + Sidechain + Return A/B DSP |
| **FFmpeg** | `9.0.2` | `D:\AIformusic\.runtime\ffmpeg\ffmpeg-9.0.2-essentials_build\bin\ffmpeg.exe` | Mixing, `-14 LUFS` normalization, WAV/FLAC/MP3/Stems export |
| **SoundFonts** | `25` banks (`~7.26 GB`) | Indexed via `D:\AIformusic\local-config.studio.json` | `602` scanned presets across Keys, Bass, Guitar, Drums, Orchestra |

---

## Architecture Overview

```text
cadence-daw/
├── backend/       # Python + FluidSynth + Surge XT + Pedalboard + FFmpeg renderer, audio_analyzer MIR/AMT & 11 E2E tests
├── docs/          # ARCHITECTURE.md (system architecture), USER_GUIDE.md (manual), PHASE3_PRD.md & PHASE3_HANDOFF.md
├── electron/      # Main window, preload, agyRunner, llmBridge, mcpServer (127.0.0.1:3842), SF2/Surge scanner, IPC bridge
├── scripts/       # esbuild packager for Electron main/preload
├── src/
│   ├── engine/    # commandBus (73 commands), guardrails, aiTools (72 tools), llmOrchestrator, macroProcessor, audioEngine, midiFile/Input
│   ├── store/     # Zustand store (transient drag vs 1-step undo, preview exclusivity, aiHistoryLedger, MCP/AGY state)
│   ├── utils/     # musicTheory (compound meters, 14 GM drums), cubaseTools (IME-safe shortcuts), dnd
│   └── components/# ArrangerTrack, AutomationLaneView, ArrangementView, PianoRollView, MixerView, FxChainView, AgentPanel, Drawers & Modals
└── HANDOFF.md     # Detailed engineering invariants, SoundFont table & AGY/MCP integration record
```

For full architectural diagrams and invariants see [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md); for day-to-day workflows see [docs/USER_GUIDE.md](./docs/USER_GUIDE.md); for SoundFont inventory and Windows runtime details see [HANDOFF.md](./HANDOFF.md).
