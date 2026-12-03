import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  Circle,
  Download,
  FolderKanban,
  FolderOpen,
  HelpCircle,
  History,
  Keyboard,
  Loader2,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Pause,
  Play,
  Redo2,
  Repeat,
  Save,
  Settings,
  SkipBack,
  Sparkles,
  Square,
  Sun,
  Undo2,
  X,
} from 'lucide-react';
import { MAX_TOTAL_BARS } from '../engine/commandBus';
import { base64ToUint8 } from '../engine/midiFile';
import { useDawStore } from '../store/useDawStore';
import { NOTE_NAMES, formatBarBeatTick, formatSeconds, getQuarterBeatsPerBar } from '../utils/musicTheory';
import { parseImportedProjectJson } from '../utils/projectWorkspace';
import type { NoteRoot, Project, ScaleType } from '../types/daw';
import { ScrubNumber } from './ui/ScrubNumber';
import { StudioSelect } from './ui/StudioSelect';
import { StudioMeter } from './ui/StudioMeter';

const SCALES: ScaleType[] = [
  'Major',
  'Minor',
  'Dorian',
  'Mixolydian',
  'Harmonic Minor',
  'Pentatonic Minor',
  'Pentatonic Major',
];

const TIME_SIGS: [number, number][] = [
  [4, 4],
  [3, 4],
  [6, 8],
  [5, 4],
  [7, 8],
];

const MetronomeIcon: React.FC<{ className?: string }> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" className={className}>
    <path d="M5.2 2.5h5.6l2.4 11H2.8l2.4-11Z" strokeLinejoin="round" />
    <path d="M8 11.5 12.2 4.2" strokeLinecap="round" />
    <circle cx="8" cy="11.5" r="1" fill="currentColor" stroke="none" />
  </svg>
);

const CadenceMark: React.FC = () => (
  <div className="w-5 h-5 rounded-md bg-[var(--text-primary)] text-[var(--bg-app)] flex items-center justify-center gap-[1.5px] shrink-0">
    <span className="w-[2px] h-2 rounded-full bg-current" />
    <span className="w-[2px] h-3 rounded-full bg-current" />
    <span className="w-[2px] h-1.5 rounded-full bg-current" />
  </div>
);

export const TopTransportBar: React.FC = () => {
  const theme = useDawStore((s) => s.theme);
  const leftOpen = useDawStore((s) => s.leftOpen);
  const rightOpen = useDawStore((s) => s.rightOpen);
  const bottomOpen = useDawStore((s) => s.bottomOpen);
  const projectMeta = useDawStore((s) => s.project.meta);
  const loopEnabled = useDawStore((s) => s.project.loopEnabled);
  const loopRange = useDawStore((s) => s.project.loopRange);
  const isPlaying = useDawStore((s) => s.isPlaying);
  const isRecording = useDawStore((s) => s.isRecording);
  const countInEnabled = useDawStore((s) => s.countInEnabled);
  const countInBeatsRemaining = useDawStore((s) => s.countInBeatsRemaining);
  const recordMode = useDawStore((s) => s.recordMode);
  const musicalTypingEnabled = useDawStore((s) => s.musicalTypingEnabled);
  const musicalTypingOctave = useDawStore((s) => s.musicalTypingOctave);
  const hqPreviewLoading = useDawStore((s) => s.hqPreviewLoading);
  const hqPreviewPlaying = useDawStore((s) => s.hqPreviewPlaying);
  const hqPreviewError = useDawStore((s) => s.hqPreviewError);
  const playheadBeat = useDawStore((s) => s.playheadBeat);
  const metronomeEnabled = useDawStore((s) => s.metronomeEnabled);
  const masterL = useDawStore((s) => s.meters.masterL);
  const masterR = useDawStore((s) => s.meters.masterR);
  const canUndo = useDawStore((s) => s.past.length > 0);
  const canRedo = useDawStore((s) => s.future.length > 0);
  const isDirty = useDawStore((s) => s.isDirty);
  const lastSavedAt = useDawStore((s) => s.lastSavedAt);
  const checkpointsCount = useDawStore((s) => s.checkpoints.length);
  const projectCatalogCount = useDawStore((s) => s.projectCatalog.length);
  const hasPendingDiff = useDawStore((s) => Boolean(s.pendingDiff));

  const toggleTheme = useDawStore((s) => s.toggleTheme);
  const setLeftOpen = useDawStore((s) => s.setLeftOpen);
  const setRightOpen = useDawStore((s) => s.setRightOpen);
  const toggleBottomOpen = useDawStore((s) => s.toggleBottomOpen);
  const togglePlay = useDawStore((s) => s.togglePlay);
  const stopPlayback = useDawStore((s) => s.stopPlayback);
  const toggleRecording = useDawStore((s) => s.toggleRecording);
  const toggleCountIn = useDawStore((s) => s.toggleCountIn);
  const setRecordMode = useDawStore((s) => s.setRecordMode);
  const setMusicalTypingEnabled = useDawStore((s) => s.setMusicalTypingEnabled);
  const toggleHqPreview = useDawStore((s) => s.toggleHqPreview);
  const clearHqPreviewError = useDawStore((s) => s.clearHqPreviewError);
  const seekBeat = useDawStore((s) => s.seekBeat);
  const toggleMetronome = useDawStore((s) => s.toggleMetronome);
  const dispatchCommand = useDawStore((s) => s.dispatchCommand);
  const dispatchTransientCommand = useDawStore((s) => s.dispatchTransientCommand);
  const commitUndoSnapshot = useDawStore((s) => s.commitUndoSnapshot);
  const undo = useDawStore((s) => s.undo);
  const redo = useDawStore((s) => s.redo);
  const createCheckpoint = useDawStore((s) => s.createCheckpoint);
  const importProjectAsNew = useDawStore((s) => s.importProjectAsNew);
  const saveProjectQuick = useDawStore((s) => s.saveProjectQuick);
  const importMidiFile = useDawStore((s) => s.importMidiFile);
  const setSettingsOpen = useDawStore((s) => s.setSettingsOpen);
  const setExportModalOpen = useDawStore((s) => s.setExportModalOpen);
  const setShortcutsModalOpen = useDawStore((s) => s.setShortcutsModalOpen);
  const setProjectsModalOpen = useDawStore((s) => s.setProjectsModalOpen);
  const setLeftTab = useDawStore((s) => s.setLeftTab);
  const setInlinePromptOpen = useDawStore((s) => s.setInlinePromptOpen);
  const setDiagnosticsDrawerOpen = useDawStore((s) => s.setDiagnosticsDrawerOpen);

  const [isMaximized, setIsMaximized] = useState(false);
  const [renamingProject, setRenamingProject] = useState(false);
  const [projectNameDraft, setProjectNameDraft] = useState(projectMeta.name);
  const [openError, setOpenError] = useState<string | null>(null);
  const [timeDisplayMode, setTimeDisplayMode] = useState<'bars' | 'time'>('bars');
  const [tapActive, setTapActive] = useState(false);
  const bpmSnapshotRef = useRef<Project | null>(null);
  const loopSnapshotRef = useRef<Project | null>(null);
  const tapTimesRef = useRef<number[]>([]);
  const isElectron = Boolean(window.cadenceDesktop?.isElectron);

  const handleTapTempo = () => {
    const now = performance.now();
    const prev = tapTimesRef.current;
    const recent = prev.length > 0 && now - prev[prev.length - 1] <= 2000 ? [...prev, now].slice(-5) : [now];
    tapTimesRef.current = recent;
    setTapActive(true);
    window.setTimeout(() => setTapActive(false), 140);
    if (recent.length >= 2) {
      let sum = 0;
      for (let i = 1; i < recent.length; i += 1) {
        sum += recent[i] - recent[i - 1];
      }
      const avgMs = sum / (recent.length - 1);
      if (avgMs > 0) {
        const rawBpm = 60000 / avgMs;
        const clamped = Math.max(30, Math.min(260, Math.round(rawBpm * 2) / 2));
        dispatchCommand({ type: 'SET_PROJECT_META', patch: { bpm: clamped } });
      }
    }
  };

  const beatsPerBar = getQuarterBeatsPerBar(projectMeta.timeSignature);

  useEffect(() => {
    setProjectNameDraft(projectMeta.name);
  }, [projectMeta.name]);

  useEffect(() => {
    if (!window.cadenceDesktop) return;
    void window.cadenceDesktop.isWindowMaximized().then(setIsMaximized);
    return window.cadenceDesktop.onMaximizedChange(setIsMaximized);
  }, []);

  const handleOpenProject = async () => {
    setOpenError(null);
    try {
      if (window.cadenceDesktop?.openProjectFileWithData) {
        const file = await window.cadenceDesktop.openProjectFileWithData();
        if (!file) return;
        const bytes = base64ToUint8(file.dataBase64);
        if (file.ext === 'mid' || file.ext === 'midi') {
          importMidiFile(bytes, file.name);
          return;
        }
        const text = new TextDecoder('utf-8').decode(bytes);
        const parsed = parseImportedProjectJson(JSON.parse(text));
        if (parsed) {
          await importProjectAsNew(parsed.project, {
            importedWorkspace: parsed.importedWorkspace,
            sourceLabel: file.name,
          });
        } else {
          setOpenError(`Invalid project file: ${file.name}`);
        }
        return;
      }

      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json,.cadence.json,.mid,.midi';
      input.onchange = async () => {
        const f = input.files?.[0];
        if (!f) return;
        try {
          if (/\.midi?$/i.test(f.name)) {
            const buf = await f.arrayBuffer();
            importMidiFile(new Uint8Array(buf), f.name);
            return;
          }
          const text = await f.text();
          const parsed = parseImportedProjectJson(JSON.parse(text));
          if (parsed) {
            await importProjectAsNew(parsed.project, {
              importedWorkspace: parsed.importedWorkspace,
              sourceLabel: f.name,
            });
          } else {
            setOpenError(`Invalid project file: ${f.name}`);
          }
        } catch (err) {
          setOpenError(err instanceof Error ? err.message : `Failed to open ${f.name}`);
        }
      };
      input.click();
    } catch (err) {
      setOpenError(err instanceof Error ? err.message : 'Failed to open project file');
    }
  };

  return (
    <header className="h-[46px] shrink-0 flex items-center justify-between gap-2 px-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] drag-region whitespace-nowrap">
      {/* Left: Brand + Editable Project Name + Checkpoint */}
      <div className="flex items-center gap-2 min-w-0 shrink-0 no-drag">
        <button
          onClick={() => setLeftOpen(!leftOpen)}
          title="Toggle Left Browser (Ctrl+Alt+L)"
          className={`p-1.5 rounded-md transition-colors ${
            leftOpen
              ? 'text-[var(--text-primary)] bg-[var(--bg-hover)]'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
          }`}
        >
          <PanelLeft className="w-3.5 h-3.5" />
        </button>

        <div className="flex items-center gap-2 min-w-0">
          <CadenceMark />
          {renamingProject ? (
            <input
              autoFocus
              value={projectNameDraft}
              onChange={(e) => setProjectNameDraft(e.target.value)}
              onBlur={() => {
                if (projectNameDraft.trim()) {
                  dispatchCommand({ type: 'SET_PROJECT_META', patch: { name: projectNameDraft.trim() } });
                }
                setRenamingProject(false);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === 'Enter') {
                  if (projectNameDraft.trim()) {
                    dispatchCommand({ type: 'SET_PROJECT_META', patch: { name: projectNameDraft.trim() } });
                  }
                  setRenamingProject(false);
                } else if (e.key === 'Escape') {
                  setRenamingProject(false);
                }
              }}
              className="w-28 px-1.5 py-0.5 rounded bg-[var(--bg-input)] border border-[var(--accent)] text-[12px] text-[var(--text-primary)] outline-none"
            />
          ) : (
            <span
              onDoubleClick={() => setRenamingProject(true)}
              title="Double-click to rename project"
              className="text-[12.5px] font-semibold tracking-tight text-[var(--text-primary)] truncate max-w-[126px] cursor-text"
            >
              {projectMeta.name}
            </span>
          )}
          <span
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{
              backgroundColor: hasPendingDiff
                ? 'var(--diff-mod)'
                : isDirty
                  ? '#f59e0b'
                  : 'var(--diff-add)',
            }}
            title={
              hasPendingDiff
                ? 'Pending AI Diff'
                : isDirty
                  ? 'Unsaved changes (Ctrl+S to save)'
                  : lastSavedAt
                    ? `Saved at ${new Date(lastSavedAt).toLocaleTimeString()}`
                    : 'Session saved'
            }
          />
          <button
            type="button"
            onClick={() => setProjectsModalOpen(true)}
            title="Switch, Create or Manage Song Projects (Each song has independent AI chats)"
            className="flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10.5px] font-mono-tabular bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
          >
            <FolderKanban className="w-3 h-3 text-[var(--accent)]" />
            <span>{projectCatalogCount}</span>
            <ChevronDown className="w-2.5 h-2.5 text-[var(--text-muted)]" />
          </button>
        </div>

        <button
          onClick={() => {
            createCheckpoint();
            setLeftTab('files');
          }}
          title="Save Checkpoint Snapshot"
          className="hidden xl:flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] transition-colors"
        >
          <History className="w-3 h-3" />
          <span className="font-mono-tabular">{checkpointsCount}</span>
        </button>
      </div>

      {/* Center: Studio Transport + Recessed LCD Readout Pod */}
      <div className="flex items-center gap-2 min-w-0 no-drag">
        <div className="flex items-center bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-lg p-0.5 gap-0.5 shrink-0">
          <button
            onClick={() => seekBeat(0)}
            title="Return to Start (Home / ,)"
            className="p-1.5 rounded-md text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={togglePlay}
            title="Play / Pause (Space)"
            className={`p-1.5 rounded-md transition-colors ${
              isPlaying
                ? 'bg-[var(--accent)] text-white shadow-sm'
                : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>
          <button
            onClick={stopPlayback}
            title="Stop"
            className="p-1.5 rounded-md text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
          >
            <Square className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={toggleRecording}
            title="Record MIDI (R / Num*)"
            className={`p-1.5 rounded-md transition-colors ${
              isRecording
                ? 'text-red-500 bg-red-500/20 animate-pulse'
                : 'text-[var(--text-secondary)] hover:text-red-400 hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Circle className={`w-3 h-3 ${isRecording ? 'fill-red-500' : ''}`} />
          </button>
          <button
            onClick={() => dispatchCommand({ type: 'SET_LOOP', enabled: !loopEnabled })}
            title="Toggle Cycle (/)"
            className={`p-1.5 rounded-md transition-colors ${
              loopEnabled
                ? 'text-[var(--accent)] bg-[var(--accent-soft)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Repeat className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={toggleMetronome}
            title="Metronome Click (C)"
            className={`p-1.5 rounded-md transition-colors ${
              metronomeEnabled
                ? 'text-[var(--accent)] bg-[var(--accent-soft)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <MetronomeIcon className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={toggleCountIn}
            title="1-Bar Count-in before Record"
            className={`px-1.5 py-0.5 rounded text-[10px] font-mono-tabular transition-colors ${
              countInEnabled
                ? 'text-[var(--accent)] bg-[var(--accent-soft)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            1B
          </button>
          <button
            onClick={() => setRecordMode(recordMode === 'overdub' ? 'replace' : 'overdub')}
            title={`Record Mode: ${recordMode === 'overdub' ? 'Overdub (merge)' : 'Replace (overwrite span)'}`}
            className={`px-1.5 py-0.5 rounded text-[10px] font-mono-tabular transition-colors ${
              recordMode === 'replace'
                ? 'text-amber-400 bg-amber-500/15'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {recordMode === 'overdub' ? 'OVR' : 'REP'}
          </button>
          <button
            onClick={() => setMusicalTypingEnabled(!musicalTypingEnabled)}
            title={`QWERTY Musical Typing (Oct ${musicalTypingOctave}) · Z/X Octave, C/V Velocity`}
            className={`p-1.5 rounded-md transition-colors flex items-center gap-0.5 ${
              musicalTypingEnabled
                ? 'text-[var(--accent)] bg-[var(--accent-soft)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Keyboard className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => void toggleHqPreview()}
            disabled={!isElectron}
            title={
              hqPreviewLoading
                ? 'Click to cancel HQ Studio Render'
                : isElectron
                  ? 'HQ Studio Render Preview (FluidSynth + Surge XT + Pedalboard)'
                  : 'HQ Studio Preview (requires Desktop App)'
            }
            className={`px-1.5 py-0.5 rounded text-[10px] font-mono-tabular flex items-center gap-1 transition-colors ${
              hqPreviewPlaying
                ? 'bg-emerald-500/20 text-emerald-400'
                : isElectron
                  ? 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                  : 'text-[var(--text-muted)] opacity-50 cursor-not-allowed'
            }`}
          >
            {hqPreviewLoading ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Sparkles className="w-3 h-3" />
            )}
            <span>HQ</span>
          </button>
          {hqPreviewError && (
            <button
              onClick={clearHqPreviewError}
              title={hqPreviewError}
              className="px-1.5 py-0.5 rounded bg-red-500/15 border border-red-500/30 text-red-400 text-[10px] font-mono-tabular flex items-center gap-1 max-w-[130px] hover:bg-red-500/25 transition-colors"
            >
              <span className="truncate">HQ Err</span>
              <X className="w-2.5 h-2.5 shrink-0" />
            </button>
          )}
        </div>

        {/* Recessed Studio LCD Pod */}
        <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg studio-lcd shrink-0">
          {countInBeatsRemaining > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-red-500/20 text-red-400 text-[10px] font-mono-tabular font-semibold animate-pulse">
              COUNT {countInBeatsRemaining}
            </span>
          )}
          <button
            type="button"
            onClick={() => setTimeDisplayMode((m) => (m === 'bars' ? 'time' : 'bars'))}
            title="Click to toggle primary Bars:Beats / Time readout"
            className="flex items-baseline gap-2 font-mono-tabular hover:text-[var(--accent)] transition-colors cursor-pointer"
          >
            <span className="text-[12.5px] font-semibold text-[var(--text-primary)] tracking-tight">
              {timeDisplayMode === 'bars'
                ? formatBarBeatTick(playheadBeat, beatsPerBar)
                : formatSeconds(playheadBeat, projectMeta.bpm)}
            </span>
            <span className="hidden xl:inline text-[10.5px] text-[var(--text-muted)]">
              {timeDisplayMode === 'bars'
                ? formatSeconds(playheadBeat, projectMeta.bpm)
                : formatBarBeatTick(playheadBeat, beatsPerBar)}
            </span>
          </button>

          <span className="w-px h-3.5 bg-[var(--border-strong)]" />

          <div className="flex items-center gap-1">
            <ScrubNumber
              value={projectMeta.bpm}
              min={30}
              max={260}
              step={0.5}
              decimals={1}
              suffix="BPM"
              className="text-[12px] font-medium text-[var(--text-primary)]"
              onDragStart={() => {
                bpmSnapshotRef.current = structuredClone(useDawStore.getState().project);
              }}
              onChange={(bpm) =>
                dispatchTransientCommand({ type: 'SET_PROJECT_META', patch: { bpm } })
              }
              onCommit={() => {
                if (bpmSnapshotRef.current) {
                  commitUndoSnapshot(bpmSnapshotRef.current);
                  bpmSnapshotRef.current = null;
                }
              }}
            />
            <button
              type="button"
              onClick={handleTapTempo}
              title="Tap Tempo (click rhythmically)"
              className={`px-1 py-0.5 rounded text-[9px] font-mono-tabular font-semibold border transition-colors ${
                tapActive
                  ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-subtle)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
              }`}
            >
              TAP
            </button>
          </div>

          <span className="hidden md:inline w-px h-3.5 bg-[var(--border-strong)]" />

          <div className="hidden md:block">
            <StudioSelect
              value={`${projectMeta.timeSignature[0]}/${projectMeta.timeSignature[1]}`}
              options={TIME_SIGS.map(([n, d]) => ({ value: `${n}/${d}`, label: `${n}/${d}` }))}
              onChange={(val) => {
                const [n, d] = val.split('/').map(Number);
                dispatchCommand({ type: 'SET_PROJECT_META', patch: { timeSignature: [n, d] } });
              }}
            />
          </div>

          <div className="hidden md:flex items-center gap-1">
            <StudioSelect
              value={projectMeta.keyRoot}
              options={NOTE_NAMES.map((r) => ({ value: r, label: r }))}
              onChange={(val) =>
                dispatchCommand({
                  type: 'SET_KEY_SCALE',
                  keyRoot: val as NoteRoot,
                  scale: projectMeta.scale,
                })
              }
            />
            <StudioSelect
              value={projectMeta.scale}
              options={SCALES.map((sc) => ({ value: sc, label: sc }))}
              onChange={(val) =>
                dispatchCommand({
                  type: 'SET_KEY_SCALE',
                  keyRoot: projectMeta.keyRoot,
                  scale: val as ScaleType,
                })
              }
            />
          </div>

          <span className="hidden lg:inline w-px h-3.5 bg-[var(--border-strong)]" />

          {/* Dynamic Song Length (Bars) */}
          <div className="hidden lg:flex items-center gap-1" title="Song Length (Bars)">
            <ScrubNumber
              value={projectMeta.totalBars}
              min={4}
              max={MAX_TOTAL_BARS}
              step={4}
              decimals={0}
              suffix="BARS"
              className="text-[11px] text-[var(--text-secondary)]"
              onDragStart={() => {
                bpmSnapshotRef.current = structuredClone(useDawStore.getState().project);
              }}
              onChange={(totalBars) => dispatchTransientCommand({ type: 'RESIZE_PROJECT', totalBars })}
              onCommit={() => {
                if (bpmSnapshotRef.current) {
                  commitUndoSnapshot(bpmSnapshotRef.current);
                  bpmSnapshotRef.current = null;
                }
              }}
            />
          </div>

          <div
            title="Cycle Loop Region (Click L to toggle, drag/double-click bar numbers)"
            className={`hidden xl:flex items-center gap-0.5 text-[10.5px] font-mono-tabular px-1.5 py-0.5 rounded ${
              loopEnabled
                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'text-[var(--text-muted)]'
            }`}
          >
            <button
              type="button"
              onClick={() => dispatchCommand({ type: 'SET_LOOP', enabled: !loopEnabled })}
              className="font-semibold hover:opacity-80 mr-0.5"
            >
              L
            </button>
            <ScrubNumber
              value={loopRange[0]}
              min={1}
              max={loopRange[1]}
              step={1}
              decimals={0}
              className="text-[10.5px]"
              onDragStart={() => {
                loopSnapshotRef.current = structuredClone(useDawStore.getState().project);
              }}
              onChange={(start) =>
                dispatchTransientCommand({
                  type: 'SET_LOOP',
                  range: [Math.min(start, loopRange[1]), loopRange[1]],
                })
              }
              onCommit={() => {
                if (loopSnapshotRef.current) {
                  commitUndoSnapshot(loopSnapshotRef.current);
                  loopSnapshotRef.current = null;
                }
              }}
            />
            <span>–</span>
            <ScrubNumber
              value={loopRange[1]}
              min={loopRange[0]}
              max={projectMeta.totalBars}
              step={1}
              decimals={0}
              className="text-[10.5px]"
              onDragStart={() => {
                loopSnapshotRef.current = structuredClone(useDawStore.getState().project);
              }}
              onChange={(end) =>
                dispatchTransientCommand({
                  type: 'SET_LOOP',
                  range: [loopRange[0], Math.max(loopRange[0], end)],
                })
              }
              onCommit={() => {
                if (loopSnapshotRef.current) {
                  commitUndoSnapshot(loopSnapshotRef.current);
                  loopSnapshotRef.current = null;
                }
              }}
            />
          </div>
        </div>
      </div>

      {/* Right: Mini Master Meter, Undo/Redo, Theme, Open/Export, Settings, Agent Toggle, Window Controls */}
      <div className="flex items-center gap-1 shrink-0 no-drag">
        <div className="hidden xl:flex items-center gap-1.5 mr-1 px-2 py-1 rounded-md studio-well" title="Master Output">
          <span className="text-[9px] font-mono-tabular text-[var(--text-muted)]">OUT</span>
          <StudioMeter left={masterL} right={masterR} orientation="horizontal" width={42} />
        </div>

        <button
          onClick={undo}
          disabled={!canUndo}
          title="Undo (Ctrl+Z)"
          className="p-1.5 rounded-md text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-30 disabled:pointer-events-none"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={redo}
          disabled={!canRedo}
          title="Redo (Ctrl+Y)"
          className="p-1.5 rounded-md text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-30 disabled:pointer-events-none"
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-4 bg-[var(--border-subtle)] mx-0.5" />

        <button
          onClick={toggleTheme}
          title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          className="p-1.5 rounded-md text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        >
          {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
        </button>

        {openError && (
          <button
            onClick={() => setOpenError(null)}
            title={openError}
            className="px-1.5 py-0.5 rounded bg-red-500/15 border border-red-500/30 text-red-400 text-[10px] flex items-center gap-1 max-w-[140px] hover:bg-red-500/25 transition-colors"
          >
            <span className="truncate">{openError}</span>
            <X className="w-2.5 h-2.5 shrink-0" />
          </button>
        )}

        <button
          type="button"
          onClick={(e) => void saveProjectQuick(e.shiftKey)}
          title={
            lastSavedAt
              ? `Save Session (Ctrl+S) · Shift+Click to Export .cadence.json · Last saved ${new Date(lastSavedAt).toLocaleTimeString()}`
              : 'Save Session (Ctrl+S) · Shift+Click to Export .cadence.json'
          }
          aria-label="Save Session"
          className={`p-1.5 rounded-md transition-colors ${
            isDirty
              ? 'text-amber-400 hover:bg-amber-500/15'
              : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
          }`}
        >
          <Save className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={() => void handleOpenProject()}
          title="Import Project (.cadence.json) or MIDI (.mid) as New Song"
          className="p-1.5 rounded-md text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        >
          <FolderOpen className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={() => setExportModalOpen(true)}
          title="Export MIDI / Audio / Project"
          className="hidden sm:flex items-center gap-1 px-2 py-1 rounded-md text-[11.5px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        >
          <Download className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">Export</span>
        </button>

        <button
          onClick={() => setInlinePromptOpen(true)}
          title="Inline AI Producer Command (Ctrl+K)"
          className="hidden md:flex items-center gap-1 px-1.5 py-1 rounded-md text-[10.5px] font-mono-tabular bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent)]/25 transition-colors"
        >
          <Sparkles className="w-3 h-3" />
          <span className="hidden 2xl:inline">AI</span>
          <span>⌘K</span>
        </button>

        <button
          onClick={() => setDiagnosticsDrawerOpen(true)}
          title="Mix Health & Signal Flow Diagnostics"
          className="p-1.5 rounded-md text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        >
          <Activity className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={() => setShortcutsModalOpen(true)}
          title="Cubase Key Commands (? / F1)"
          aria-label="Cubase Key Commands"
          className="p-1.5 rounded-md text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        >
          <HelpCircle className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={() => setSettingsOpen(true)}
          title="AI Model, MCP & Audio Settings"
          className="p-1.5 rounded-md text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        >
          <Settings className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={toggleBottomOpen}
          title="Toggle Lower Zone (Ctrl+Alt+B)"
          className={`p-1.5 rounded-md transition-colors ${
            bottomOpen
              ? 'text-[var(--text-primary)] bg-[var(--bg-hover)]'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
          }`}
        >
          <PanelBottom className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={() => setRightOpen(!rightOpen)}
          title="Toggle AI Agent Panel (Ctrl+Alt+R)"
          className={`p-1.5 rounded-md transition-colors ${
            rightOpen
              ? 'text-[var(--text-primary)] bg-[var(--bg-hover)]'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
          }`}
        >
          <PanelRight className="w-3.5 h-3.5" />
        </button>

        {isElectron && (
          <>
            <div className="w-px h-4 bg-[var(--border-subtle)] mx-0.5" />
            <button
              onClick={() => void window.cadenceDesktop?.minimizeWindow()}
              className="p-1.5 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              title="Minimize"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => void window.cadenceDesktop?.toggleMaximizeWindow()}
              className="p-1.5 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              title={isMaximized ? 'Restore' : 'Maximize'}
            >
              {isMaximized ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
            </button>
            <button
              onClick={() => void window.cadenceDesktop?.closeWindow()}
              className="p-1.5 rounded-md text-[var(--text-secondary)] hover:text-white hover:bg-red-500/80"
              title="Close"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </>
        )}
      </div>
    </header>
  );
};
