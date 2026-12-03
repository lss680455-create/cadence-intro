import { create } from 'zustand';
import type {
  AgentThread,
  AgentWorkStatus,
  AiModelConfig,
  AiOperationRecord,
  MacroControlValues,
  MixingDiagnosticIssue,
  ModelProvider,
  ToolCallLog,
} from '../types/agent';
import type { DawCommand } from '../types/commands';
import type {
  ActiveDawPane,
  CcEvent,
  CcNumber,
  Checkpoint,
  CubaseTool,
  FxChainPreset,
  InpaintingMask,
  MidiClip,
  MidiNote,
  PendingDiff,
  Project,
  SelectionContext,
  SoundLibraryItem,
} from '../types/daw';
import type { AgyModelOption, AgyStatus, ApiKeyStatus, McpServerStatus, RuntimeStatus } from '../types/electron';
import type { CadenceWorkspace, CreateProjectOptions, ProjectSummary } from '../types/project';
import { INITIAL_SOUND_LIBRARY } from '../data/soundLibrary';
import { createInitialCheckpoints, createInitialThreads, nextId } from '../data/demoProject';
import {
  buildExportBundleJson,
  buildProjectSummary,
  createNewSongProject,
  createProjectScopedThreads,
  createWorkspaceFromProject,
  normalizeIncomingProject,
  sanitizeWorkspace,
} from '../utils/projectWorkspace';
import {
  acceptClipInDiff,
  applyCommand,
  applyCommandsTransaction,
  normalizeProject,
  revertClipInDiff,
} from '../engine/commandBus';
import { AI_TOOL_REGISTRY, executeAiTool, runHeuristicMixDiagnostics } from '../engine/aiTools';
import { audioEngine, type MeterSnapshot } from '../engine/audioEngine';
import { computeProjectEntityHashes } from '../engine/guardrails';
import type { OrchestratorOutcome } from '../engine/llmOrchestrator';
import { applyMacrosToProject, DEFAULT_MACRO_VALUES } from '../engine/macroProcessor';
import { decodeSmfToProject } from '../engine/midiFile';
import type { MidiInputDevice } from '../engine/midiInput';
import { getQuarterBeatsPerBar } from '../utils/musicTheory';
import {
  CUBASE_TOOL_META,
  DEFAULT_TOOL_SHORTCUTS,
  loadToolShortcuts,
  saveToolShortcuts,
} from '../utils/cubaseTools';

export type LeftSidebarTab = 'threads' | 'projects' | 'sounds' | 'effects' | 'files';
export type BottomDockTab = 'piano_roll' | 'fx_chain' | 'mixer';
export type ArrangementSnapMode = 'bar' | 'half' | 'beat';

const MAX_UNDO_STEPS = 200;
const AUTOSAVE_STORAGE_KEY = 'cadence.autosave.v1';
const PROJECT_INDEX_STORAGE_KEY = 'cadence.projects.index.v1';
const PROJECT_ITEM_STORAGE_PREFIX = 'cadence.project.v1.';

const projectUndoCache = new Map<string, { past: Project[]; future: Project[] }>();
let projectsHydratedFromDisk = false;
let pendingNativeProjectId: string | null = null;
let lastWorkspaceUpdatedAt = 0;

interface StoredProjectIndex {
  activeProjectId: string;
  catalog: ProjectSummary[];
}

function readLocalProjectIndex(): StoredProjectIndex | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PROJECT_INDEX_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredProjectIndex;
    if (parsed && typeof parsed.activeProjectId === 'string' && Array.isArray(parsed.catalog)) {
      return parsed;
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function readLocalWorkspace(projectId: string): CadenceWorkspace | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${PROJECT_ITEM_STORAGE_PREFIX}${projectId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CadenceWorkspace;
    if (!parsed || !parsed.project?.meta || !Array.isArray(parsed.project.tracks)) return null;
    return sanitizeWorkspace(parsed);
  } catch {
    return null;
  }
}

function writeLocalWorkspace(
  ws: CadenceWorkspace,
  catalog: ProjectSummary[],
  activeProjectId = ws.id,
): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(`${PROJECT_ITEM_STORAGE_PREFIX}${ws.id}`, JSON.stringify(ws));
    window.localStorage.setItem(
      PROJECT_INDEX_STORAGE_KEY,
      JSON.stringify({ activeProjectId, catalog } satisfies StoredProjectIndex),
    );
  } catch (error) {
    console.warn('Unable to save the browser workspace', error);
    return false;
  }
  if (activeProjectId === ws.id) {
    try {
      window.localStorage.setItem(AUTOSAVE_STORAGE_KEY, JSON.stringify(ws.project));
    } catch (error) {
      console.warn('Unable to update the legacy autosave', error);
    }
  }
  return true;
}

async function loadLatestWorkspace(projectId: string): Promise<CadenceWorkspace | null> {
  const diskWorkspace = await window.cadenceDesktop?.loadProjectWorkspace?.(projectId).catch((error) => {
    console.warn('Unable to load the native workspace', error);
    return null;
  });
  const browserWorkspace = readLocalWorkspace(projectId);
  if (diskWorkspace && (!browserWorkspace || diskWorkspace.updatedAt >= browserWorkspace.updatedAt)) {
    return diskWorkspace;
  }
  return browserWorkspace;
}

function deleteLocalWorkspace(projectId: string, nextActiveId: string, catalog: ProjectSummary[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(`${PROJECT_ITEM_STORAGE_PREFIX}${projectId}`);
    window.localStorage.setItem(
      PROJECT_INDEX_STORAGE_KEY,
      JSON.stringify({ activeProjectId: nextActiveId, catalog } satisfies StoredProjectIndex),
    );
  } catch {
    // Ignore storage errors
  }
}

function upsertCatalogSummary(catalog: ProjectSummary[], summary: ProjectSummary): ProjectSummary[] {
  const next = [summary, ...catalog.filter((c) => c.id !== summary.id)];
  next.sort((a, b) => (b.lastOpenedAt || b.updatedAt) - (a.lastOpenedAt || a.updatedAt));
  return next;
}

function bootstrapInitialWorkspace(): {
  workspace: CadenceWorkspace;
  catalog: ProjectSummary[];
} {
  const idx = readLocalProjectIndex();
  if (idx && idx.catalog.length > 0) {
    const targetId = idx.activeProjectId || idx.catalog[0].id;
    const loaded = readLocalWorkspace(targetId);
    if (loaded) {
      const summary = buildProjectSummary(loaded);
      return {
        workspace: loaded,
        catalog: upsertCatalogSummary(idx.catalog, summary),
      };
    }
  }

  // Migrate legacy single-project autosave if present
  if (typeof window !== 'undefined') {
    try {
      const legacyRaw = window.localStorage.getItem(AUTOSAVE_STORAGE_KEY);
      if (legacyRaw) {
        const legacyProj = JSON.parse(legacyRaw) as Project;
        if (legacyProj && legacyProj.meta && Array.isArray(legacyProj.tracks)) {
          const normalized = normalizeIncomingProject(legacyProj);
          const isDemoId = normalized.meta.id === 'proj_midnight_sketch';
          const scopedThreads = isDemoId
            ? { threads: createInitialThreads(), activeThreadId: 'thread_main' }
            : createProjectScopedThreads(normalized.meta.name);
          const ws = createWorkspaceFromProject(normalized, {
            id: normalized.meta.id || nextId('proj'),
            threads: scopedThreads.threads,
            activeThreadId: scopedThreads.activeThreadId,
            checkpoints: createInitialCheckpoints(normalized),
          });
          const catalog = [buildProjectSummary(ws)];
          writeLocalWorkspace(ws, catalog);
          return { workspace: ws, catalog };
        }
      }
    } catch {
      // Fall through to default demo workspace
    }
  }

  const emptyProj = createNewSongProject({
    name: 'Untitled Song',
    bpm: 120,
    timeSignature: [4, 4],
    keyRoot: 'C',
    scale: 'Minor',
    totalBars: 32,
    template: 'empty',
  });
  const scopedThreads = createProjectScopedThreads(emptyProj.meta.name);
  const emptyWs = createWorkspaceFromProject(emptyProj, {
    id: emptyProj.meta.id,
    threads: scopedThreads.threads,
    activeThreadId: scopedThreads.activeThreadId,
    checkpoints: [],
  });
  const catalog = [buildProjectSummary(emptyWs)];
  writeLocalWorkspace(emptyWs, catalog);
  return { workspace: emptyWs, catalog };
}

function checkHasAutosave(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(
      window.localStorage.getItem(AUTOSAVE_STORAGE_KEY) ||
        window.localStorage.getItem(PROJECT_INDEX_STORAGE_KEY),
    );
  } catch {
    return false;
  }
}

export interface CursorHudState {
  seq: number;
  kind: 'tool' | 'action';
  toolId?: CubaseTool;
  label: string;
  shortcut: string;
  color?: string;
}

interface ActiveRecordingSession {
  activeNotes: Map<number, { startBeat: number; velocity: number }>;
  recordedNotes: Array<{ pitch: number; absStartBeat: number; durationBeats: number; velocity: number }>;
  recordedCcs: Array<{ cc: Exclude<CcNumber, 0>; absBeat: number; value: number }>;
}

const recSession: ActiveRecordingSession = {
  activeNotes: new Map(),
  recordedNotes: [],
  recordedCcs: [],
};

let hqRequestSeq = 0;
let activeAgentRun: { threadId: string; messageId: string; controller: AbortController } | null = null;

export interface RollbackConflictState {
  operationId: string;
  conflictingTrackNames: string[];
  conflictingClipNames: string[];
  unconflictedClipIds: string[];
  unconflictedTrackIds: string[];
  unconflictedGlobal?: boolean;
}

function sanitizeSelectionState(
  project: Project,
  selection: SelectionContext,
  selectedClipIds: string[],
): { selection: SelectionContext; selectedClipIds: string[] } {
  const validTrack =
    (selection.trackId ? project.tracks.find((t) => t.id === selection.trackId) : undefined) ?? project.tracks[0];
  const validClip =
    (selection.clipId ? project.clips.find((c) => c.id === selection.clipId) : undefined) ??
    project.clips.find((c) => c.trackId === validTrack?.id) ??
    project.clips[0];
  const validClipSet = new Set(project.clips.map((c) => c.id));
  const nextSelectedClipIds = selectedClipIds.filter((id) => validClipSet.has(id));
  if (nextSelectedClipIds.length === 0 && validClip) {
    nextSelectedClipIds.push(validClip.id);
  }
  const sameClip = Boolean(selection.clipId && validClip?.id === selection.clipId);
  const validNotes = sameClip && validClip ? new Set(validClip.notes.map((n) => n.id)) : null;
  const nextNoteIds = validNotes ? selection.noteIds.filter((id) => validNotes.has(id)) : [];
  return {
    selection: {
      trackId: validTrack?.id ?? null,
      clipId: validClip?.id ?? null,
      barRange: sameClip
        ? selection.barRange
        : validClip
          ? [validClip.startBar, validClip.startBar + validClip.lengthBars - 1]
          : null,
      noteIds: nextNoteIds,
    },
    selectedClipIds: nextSelectedClipIds,
  };
}

function buildAiOperationRecord(opts: {
  beforeProj: Project;
  afterProj: Project;
  diffId: string;
  summary: string;
  touchedHintClipIds: string[];
  threads: AgentThread[];
  fallbackThreadId: string;
}): { opId: string; opRecord: AiOperationRecord } {
  const afterHashes = computeProjectEntityHashes(opts.afterProj);
  const beforeHashes = computeProjectEntityHashes(opts.beforeProj);
  const touchedClipIds = new Set<string>(opts.touchedHintClipIds);
  for (const c of opts.afterProj.clips) {
    if (beforeHashes.clipHashes[c.id] !== afterHashes.clipHashes[c.id]) touchedClipIds.add(c.id);
  }
  for (const c of opts.beforeProj.clips) {
    if (!opts.afterProj.clips.some((ac) => ac.id === c.id)) touchedClipIds.add(c.id);
  }
  const touchedTrackIds = new Set<string>();
  for (const tr of opts.afterProj.tracks) {
    if (beforeHashes.trackHashes[tr.id] !== afterHashes.trackHashes[tr.id]) touchedTrackIds.add(tr.id);
  }
  for (const tr of opts.beforeProj.tracks) {
    if (!opts.afterProj.tracks.some((at) => at.id === tr.id)) touchedTrackIds.add(tr.id);
  }
  for (const cid of touchedClipIds) {
    const c =
      opts.afterProj.clips.find((cl) => cl.id === cid) ?? opts.beforeProj.clips.find((cl) => cl.id === cid);
    if (c) touchedTrackIds.add(c.trackId);
  }

  const activeThread = opts.threads.find((t) => t.messages.some((m) => m.diffId === opts.diffId));
  const targetMsg = activeThread?.messages.find((m) => m.diffId === opts.diffId);
  const opId = nextId('aiop');
  return {
    opId,
    opRecord: {
      id: opId,
      threadId: activeThread?.id ?? opts.fallbackThreadId,
      messageId: targetMsg?.id ?? '',
      summary: opts.summary,
      technicalNote: targetMsg?.technicalNote ?? 'AI 事务已原子提交至工程。',
      appliedAt: Date.now(),
      touchedClipIds: Array.from(touchedClipIds),
      touchedTrackIds: Array.from(touchedTrackIds),
      afterClipHashes: Object.fromEntries(
        Array.from(touchedClipIds).map((id) => [id, afterHashes.clipHashes[id] ?? 'deleted']),
      ),
      afterTrackHashes: Object.fromEntries(
        Array.from(touchedTrackIds).map((id) => [id, afterHashes.trackHashes[id] ?? 'deleted']),
      ),
      globalChanged: beforeHashes.globalHash !== afterHashes.globalHash,
      afterGlobalHash: afterHashes.globalHash,
      beforeProject: structuredClone(opts.beforeProj),
    },
  };
}

function resetRecordingSession() {
  recSession.activeNotes.clear();
  recSession.recordedNotes = [];
  recSession.recordedCcs = [];
}

function computeRecordedNoteDuration(startBeat: number, endBeat: number, project: Project): number {
  let dur: number;
  if (endBeat >= startBeat) {
    dur = endBeat - startBeat;
  } else if (project.loopEnabled) {
    const loopEndBeat = project.loopRange[1] * getQuarterBeatsPerBar(project.meta.timeSignature);
    const wrappedDur = loopEndBeat - startBeat;
    dur = wrappedDur > 0 ? Math.max(0.125, wrappedDur) : 0.25;
  } else {
    dur = 0.25;
  }
  return Math.max(0.125, Number(dur.toFixed(4)));
}

function getSelectedClips(s: Pick<DawStoreState, 'project' | 'selectedClipIds' | 'selection'>): MidiClip[] {
  const ids =
    s.selectedClipIds.length > 0
      ? s.selectedClipIds
      : s.selection.clipId
        ? [s.selection.clipId]
        : [];
  const idSet = new Set(ids);
  return s.project.clips.filter((c) => idSet.has(c.id));
}

export interface DawStoreState {
  // Theme & Layout
  theme: 'dark' | 'light';
  leftOpen: boolean;
  leftTab: LeftSidebarTab;
  leftWidth: number;
  rightOpen: boolean;
  rightWidth: number;
  bottomOpen: boolean;
  bottomMaximized: boolean;
  bottomTab: BottomDockTab;
  bottomHeight: number;
  infoLineVisible: boolean;
  settingsOpen: boolean;
  importLibraryOpen: boolean;
  exportModalOpen: boolean;
  shortcutsModalOpen: boolean;
  projectsModalOpen: boolean;
  activePane: ActiveDawPane;
  activeTool: CubaseTool;
  toolShortcuts: Record<CubaseTool, string>;
  cursorHud: CursorHudState | null;
  snapEnabled: boolean;
  snapBeats: number;
  arrangementSnapMode: ArrangementSnapMode;
  quantizeStrength: number;
  swingPercent: number;
  autoScroll: boolean;
  arrangementBarWidth: number;
  arrangementTrackHeight: number;
  pianoRollBeatWidth: number;
  pianoRollRowHeight: number;
  pianoRollCcHeight: number;
  isDirty: boolean;
  lastSavedAt: number | null;
  hasAutosave: boolean;

  // Project & History
  activeProjectId: string;
  activeProjectCreatedAt: number;
  projectCatalog: ProjectSummary[];
  project: Project;
  past: Project[];
  future: Project[];
  checkpoints: Checkpoint[];
  selection: SelectionContext;
  selectedClipIds: string[];
  selectedBusId: string | null;
  pinnedTrackIds: string[];
  soundLibrary: SoundLibraryItem[];
  customChainPresets: FxChainPreset[];
  clipboardNotes: MidiNote[];
  clipboardClips: MidiClip[];

  // Transport & Recording & Metering
  isPlaying: boolean;
  isRecording: boolean;
  countInEnabled: boolean;
  countInBeatsRemaining: number;
  recordMode: 'overdub' | 'replace';
  recordQuantizeBeats: number;
  playheadBeat: number;
  metronomeEnabled: boolean;
  meters: MeterSnapshot;
  hqPreviewLoading: boolean;
  hqPreviewPlaying: boolean;
  hqPreviewError: string | null;

  // Phase 2 Runtime & MIDI I/O
  runtimeStatus: RuntimeStatus | null;
  libraryRoots: string[];
  libraryScanning: boolean;
  midiInputs: MidiInputDevice[];
  selectedMidiInputId: string;
  musicalTypingEnabled: boolean;
  musicalTypingOctave: number;
  liveActivePitches: number[];

  // AI Diff & Threads & Phase 3 Agent / Arranger / Diagnostics
  pendingDiff: PendingDiff | null;
  previewingOriginal: boolean;
  threads: AgentThread[];
  activeThreadId: string;
  agentRunning: boolean;
  agentStatus: AgentWorkStatus | null;
  aiConfig: AiModelConfig;
  inlinePromptOpen: boolean;
  arrangerTrackVisible: boolean;
  automationExpandedTrackIds: string[];
  selectedAutomationKeyByTrack: Record<string, string>;
  diagnosticsDrawerOpen: boolean;
  inpaintingMask: InpaintingMask | null;
  activePreviewTake: { sectionId: string; takeId: string; previewProject: Project } | null;
  macroValues: MacroControlValues;
  macroBaseProject: Project | null;
  liveMacroPreviewProject: Project | null;
  aiHistoryLedger: AiOperationRecord[];
  rollbackConflictPrompt: RollbackConflictState | null;
  diagnostics: MixingDiagnosticIssue[];
  diagnosticsMetrics: {
    masterLufs?: number;
    masterTruePeakDb?: number;
    phaseCorrelation?: number;
  } | null;
  diagnosticsLoading: boolean;
  mcpStatus: McpServerStatus | null;
  apiKeyStatus: ApiKeyStatus | null;
  agyStatus: AgyStatus | null;
  agyModels: AgyModelOption[];

  // Actions
  toggleTheme: () => void;
  setLeftOpen: (open: boolean) => void;
  setLeftTab: (tab: LeftSidebarTab) => void;
  setLeftWidth: (w: number) => void;
  setRightOpen: (open: boolean) => void;
  setRightWidth: (w: number) => void;
  setBottomOpen: (open: boolean) => void;
  toggleBottomOpen: () => void;
  setBottomMaximized: (max: boolean) => void;
  toggleBottomMaximized: () => void;
  setBottomTab: (tab: BottomDockTab) => void;
  setBottomHeight: (h: number) => void;
  toggleInfoLine: () => void;
  setSettingsOpen: (open: boolean) => void;
  setImportLibraryOpen: (open: boolean) => void;
  setExportModalOpen: (open: boolean) => void;
  setShortcutsModalOpen: (shortcutsModalOpen: boolean) => void;
  setProjectsModalOpen: (open: boolean) => void;
  setActivePane: (activePane: ActiveDawPane) => void;
  setActiveTool: (activeTool: CubaseTool) => void;
  setToolShortcut: (tool: CubaseTool, rawKey: string) => void;
  resetToolShortcuts: () => void;
  showCursorHud: (payload: Omit<CursorHudState, 'seq'>) => void;
  clearCursorHud: () => void;
  toggleSnap: () => void;
  setSnapBeats: (snapBeats: number) => void;
  setArrangementSnapMode: (mode: ArrangementSnapMode) => void;
  setQuantizeStrength: (strength: number) => void;
  setSwingPercent: (swingPercent: number) => void;
  toggleAutoScroll: () => void;
  setArrangementBarWidth: (w: number) => void;
  setArrangementTrackHeight: (h: number) => void;
  setPianoRollBeatWidth: (w: number) => void;
  setPianoRollRowHeight: (h: number) => void;
  setPianoRollCcHeight: (h: number) => void;
  exclusiveSoloTrack: (trackId: string) => void;
  autoExtendProjectBars: (minBars: number) => void;
  fitArrangementToViewport: (viewportWidthPx: number) => void;
  saveProjectQuick: (saveAsFile?: boolean) => Promise<void>;
  restoreAutosave: () => boolean;

  dispatchCommand: (cmd: DawCommand) => void;
  dispatchTransientCommand: (cmd: DawCommand) => void;
  commitUndoSnapshot: (beforeProject: Project) => void;
  undo: () => void;
  redo: () => void;
  createCheckpoint: (label?: string, source?: 'manual' | 'ai') => void;
  restoreCheckpoint: (checkpointId: string) => void;
  loadProject: (project: Project) => void;
  hydrateProjectsFromStorage: () => Promise<void>;
  createNewProject: (opts: CreateProjectOptions) => Promise<string>;
  switchProject: (projectId: string) => Promise<boolean>;
  duplicateProject: (projectId: string, opts?: { name?: string; copyThreads?: boolean }) => Promise<string | null>;
  renameProject: (projectId: string, newName: string) => Promise<void>;
  deleteProject: (projectId: string) => Promise<boolean>;
  importProjectAsNew: (
    project: Project,
    opts?: { importedWorkspace?: Partial<CadenceWorkspace>; sourceLabel?: string },
  ) => Promise<string>;
  exportCurrentWorkspaceBundle: () => string;

  setSelection: (patch: Partial<SelectionContext>) => void;
  setSelectedClipIds: (ids: string[]) => void;
  setSelectedBusId: (busId: string | null) => void;
  togglePinnedTrack: (trackId: string) => void;
  toggleSoundFavorite: (soundId: string) => void;
  addCustomSound: (sound: SoundLibraryItem) => void;
  saveCustomChainPreset: (name: string, trackId: string) => void;

  copySelectedNotes: () => void;
  pasteNotesAtPlayhead: () => void;
  duplicateSelectedNotes: () => void;
  copySelectedClips: () => void;
  cutSelected: () => void;
  pasteAtPlayhead: () => void;
  setLocatorsToSelection: () => void;
  splitAtPlayhead: () => void;
  muteSelection: (muted: boolean) => void;
  nudgeSelection: (dir: -1 | 1, resizeEnd?: boolean) => void;
  adjustSelectedVelocity: (delta: number) => void;

  togglePlay: () => void;
  stopPlayback: () => void;
  toggleRecording: () => void;
  toggleCountIn: () => void;
  setRecordMode: (mode: 'overdub' | 'replace') => void;
  setRecordQuantizeBeats: (beats: number) => void;
  seekBeat: (beat: number) => void;
  toggleMetronome: () => void;
  setMeters: (meters: MeterSnapshot) => void;
  setPlayheadBeat: (beat: number) => void;
  toggleHqPreview: () => Promise<void>;
  clearHqPreviewError: () => void;

  // Phase 2 Library & MIDI Actions
  scanLocalSoundLibrary: () => Promise<void>;
  addLibraryRoot: () => Promise<void>;
  removeLibraryRoot: (dirPath: string) => Promise<void>;
  importMidiFile: (bytes: Uint8Array, fileName: string) => void;
  setMidiInputs: (devices: MidiInputDevice[]) => void;
  setSelectedMidiInputId: (id: string) => void;
  setMusicalTypingEnabled: (enabled: boolean) => void;
  setMusicalTypingOctave: (octave: number) => void;
  handleLiveNoteOn: (pitch: number, velocity?: number) => void;
  handleLiveNoteOff: (pitch: number) => void;
  handleLiveCc: (cc: Exclude<CcNumber, 0>, value: number) => void;

  // Agent Actions
  setActiveThread: (threadId: string) => void;
  createNewThread: () => void;
  deleteThread: (threadId: string) => void;
  renameThread: (threadId: string, title: string) => void;
  updateAiConfig: (patch: Partial<AiModelConfig>) => void;
  sendAgentPrompt: (prompt: string, opts?: { inpaintingMask?: InpaintingMask | null }) => Promise<void>;
  abortAgent: () => void;
  setPreviewingOriginal: (orig: boolean) => void;
  acceptPendingDiff: () => void;
  revertPendingDiff: () => void;
  acceptClipDiff: (clipId: string) => void;
  revertClipDiff: (clipId: string) => void;

  // Phase 3 UI, Arranger, Takes, Macros, Rollback, Diagnostics & MCP Actions
  setInlinePromptOpen: (open: boolean) => void;
  toggleInlinePrompt: () => void;
  setArrangerTrackVisible: (visible: boolean) => void;
  toggleTrackAutomationExpanded: (trackId: string) => void;
  setSelectedAutomationKey: (trackId: string, key: string) => void;
  setDiagnosticsDrawerOpen: (open: boolean) => void;
  setInpaintingMask: (mask: InpaintingMask | null) => void;
  toggleLockedPitchInMask: (pitch: number) => void;
  previewSectionTake: (sectionId: string, takeId: string | null) => void;
  applySectionTake: (sectionId: string, takeId: string) => void;
  generateSectionTakesAction: (sectionId: string, prompt?: string) => void;
  setMacroPreviewValues: (patch: Partial<MacroControlValues>) => void;
  commitMacroValues: () => void;
  resetMacroValues: () => void;
  requestRollbackAiOperation: (operationId: string) => void;
  confirmRollbackAiOperation: (operationId: string, strategy: 'unconflicted_only' | 'full_snapshot' | 'cancel') => void;
  runMixDiagnostics: () => Promise<void>;
  applyDiagnosticFix: (issueId: string) => void;
  analyzeReferenceAudioFile: () => Promise<void>;
  transcribeAudioToTrack: () => Promise<void>;
  refreshMcpStatus: () => Promise<void>;
  toggleMcpServer: (enabled: boolean, port?: number) => Promise<void>;
  refreshAgyInfo: () => Promise<void>;
  registerCadenceMcpInAgy: () => Promise<{ ok: boolean; message: string; mcpRegistered: boolean }>;
  refreshApiKeyStatus: () => Promise<void>;
  saveProviderApiKey: (apiKey: string) => Promise<ApiKeyStatus | null>;
  clearProviderApiKey: () => Promise<void>;
}

const initialBoot = bootstrapInitialWorkspace();
const initialWs = initialBoot.workspace;

function nextWorkspaceUpdatedAt(previousUpdatedAt: number): number {
  // Browser and native copies need the same order even for edits within one millisecond.
  lastWorkspaceUpdatedAt = Math.max(Date.now(), previousUpdatedAt + 1, lastWorkspaceUpdatedAt + 1);
  return lastWorkspaceUpdatedAt;
}

function buildWorkspaceFromState(s: DawStoreState): CadenceWorkspace {
  const committedProject = s.pendingDiff ? s.pendingDiff.beforeProject : s.project;
  const updatedAt = nextWorkspaceUpdatedAt(s.lastSavedAt ?? 0);
  return {
    version: 1,
    id: s.activeProjectId,
    createdAt: s.activeProjectCreatedAt,
    updatedAt,
    lastOpenedAt: updatedAt,
    project: {
      ...committedProject,
      meta: {
        ...committedProject.meta,
        id: s.activeProjectId,
      },
    },
    threads: s.threads,
    activeThreadId: s.activeThreadId,
    checkpoints: s.checkpoints,
    aiHistoryLedger: s.aiHistoryLedger,
    pinnedTrackIds: s.pinnedTrackIds,
    selection: s.selection,
    selectedClipIds: s.selectedClipIds,
    selectedBusId: s.selectedBusId,
    playheadBeat: s.playheadBeat,
  };
}

async function persistWorkspaceToAll(
  ws: CadenceWorkspace,
  currentCatalog: ProjectSummary[],
  { activeProjectId = ws.id, activateOnDisk = false } = {},
): Promise<{ catalog: ProjectSummary[]; isSaved: boolean }> {
  const catalog = upsertCatalogSummary(currentCatalog, buildProjectSummary(ws));
  const browserActiveId = activateOnDisk ? ws.id : (readLocalProjectIndex()?.activeProjectId || activeProjectId);
  const isSavedLocally = writeLocalWorkspace(ws, catalog, browserActiveId);
  const desktop = window.cadenceDesktop;
  let isSavedOnDisk = false;
  if (desktop?.saveProjectWorkspace) {
    if (activateOnDisk && desktop.setActiveProjectId) pendingNativeProjectId = ws.id;
    try {
      const result = await desktop.saveProjectWorkspace(ws);
      isSavedOnDisk = result.ok;
      if (!result.ok) {
        console.warn('Unable to save the native workspace', result.error);
      } else if (pendingNativeProjectId === ws.id && desktop.setActiveProjectId) {
        await desktop.setActiveProjectId(ws.id);
        if (pendingNativeProjectId === ws.id) pendingNativeProjectId = null;
      }
    } catch (error) {
      console.warn('Unable to persist the native workspace', error);
    }
  }
  return { catalog, isSaved: isSavedLocally || isSavedOnDisk };
}

function savedWorkspaceState(
  current: DawStoreState,
  snapshot: DawStoreState,
  workspace: CadenceWorkspace,
): Partial<DawStoreState> {
  if (current.activeProjectId !== workspace.id) return {};
  const savedAt = current.lastSavedAt ?? 0;
  if (savedAt > workspace.updatedAt) return {};
  return {
    hasAutosave: true,
    lastSavedAt: workspace.updatedAt,
    projectCatalog: upsertCatalogSummary(current.projectCatalog, buildProjectSummary(workspace)),
    isDirty: current.project !== snapshot.project && current.isDirty,
  };
}

export const useDawStore = create<DawStoreState>((set, get) => ({
  theme: 'dark',
  leftOpen: true,
  leftTab: 'threads',
  leftWidth: 232,
  rightOpen: true,
  rightWidth: 320,
  bottomOpen: true,
  bottomMaximized: false,
  bottomTab: 'piano_roll',
  bottomHeight: 336,
  infoLineVisible: true,
  settingsOpen: false,
  importLibraryOpen: false,
  exportModalOpen: false,
  shortcutsModalOpen: false,
  projectsModalOpen: false,
  activePane: 'arrangement',
  activeTool: 'select',
  toolShortcuts: loadToolShortcuts(),
  cursorHud: null,
  snapEnabled: true,
  snapBeats: 0.25,
  arrangementSnapMode: 'bar',
  quantizeStrength: 100,
  swingPercent: 0,
  autoScroll: true,
  arrangementBarWidth: 86,
  arrangementTrackHeight: 68,
  pianoRollBeatWidth: 46,
  pianoRollRowHeight: 14,
  pianoRollCcHeight: 78,
  isDirty: false,
  lastSavedAt: initialWs.updatedAt,
  hasAutosave: checkHasAutosave(),

  activeProjectId: initialWs.id,
  activeProjectCreatedAt: initialWs.createdAt,
  projectCatalog: initialBoot.catalog,
  project: initialWs.project,
  past: [],
  future: [],
  checkpoints: initialWs.checkpoints,
  selection: initialWs.selection,
  selectedClipIds: initialWs.selectedClipIds,
  selectedBusId: initialWs.selectedBusId,
  pinnedTrackIds: initialWs.pinnedTrackIds,
  soundLibrary: INITIAL_SOUND_LIBRARY,
  customChainPresets: [],
  clipboardNotes: [],
  clipboardClips: [],

  isPlaying: false,
  isRecording: false,
  countInEnabled: true,
  countInBeatsRemaining: 0,
  recordMode: 'overdub',
  recordQuantizeBeats: 0,
  playheadBeat: initialWs.playheadBeat,
  metronomeEnabled: false,
  meters: { masterL: 0, masterR: 0, tracks: {}, tracksL: {}, tracksR: {} },
  hqPreviewLoading: false,
  hqPreviewPlaying: false,
  hqPreviewError: null,

  runtimeStatus: null,
  libraryRoots: [],
  libraryScanning: false,
  midiInputs: [],
  selectedMidiInputId: 'all',
  musicalTypingEnabled: false,
  musicalTypingOctave: 4,
  liveActivePitches: [],

  pendingDiff: null,
  previewingOriginal: false,
  threads: initialWs.threads,
  activeThreadId: initialWs.activeThreadId,
  agentRunning: false,
  agentStatus: null,
  aiConfig: {
    provider: 'agy',
    modelId: 'auto',
    apiKey: '',
    baseUrl: 'http://127.0.0.1:10808',
    mcpEnabled: true,
    mcpPort: 3842,
  },
  inlinePromptOpen: false,
  arrangerTrackVisible: true,
  automationExpandedTrackIds: [],
  selectedAutomationKeyByTrack: {},
  diagnosticsDrawerOpen: false,
  inpaintingMask: null,
  activePreviewTake: null,
  macroValues: { ...DEFAULT_MACRO_VALUES },
  macroBaseProject: null,
  liveMacroPreviewProject: null,
  aiHistoryLedger: initialWs.aiHistoryLedger,
  rollbackConflictPrompt: null,
  diagnostics: [],
  diagnosticsMetrics: null,
  diagnosticsLoading: false,
  mcpStatus: null,
  apiKeyStatus: null,
  agyStatus: null,
  agyModels: [{ id: 'auto', label: 'Auto (AGY 托管选择)' }],

  toggleTheme: () =>
    set((s) => {
      const nextTheme = s.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', nextTheme);
      return { theme: nextTheme };
    }),

  setLeftOpen: (leftOpen) => set({ leftOpen }),
  setLeftTab: (leftTab) => set({ leftTab, leftOpen: true }),
  setLeftWidth: (leftWidth) => set({ leftWidth: Math.max(196, Math.min(340, leftWidth)) }),
  setRightOpen: (rightOpen) => set({ rightOpen }),
  setRightWidth: (rightWidth) => set({ rightWidth: Math.max(276, Math.min(460, rightWidth)) }),
  setBottomOpen: (bottomOpen) =>
    set((s) => ({
      bottomOpen,
      bottomMaximized: bottomOpen ? s.bottomMaximized : false,
      activePane: !bottomOpen && s.activePane === 'piano_roll' ? 'arrangement' : s.activePane,
    })),
  toggleBottomOpen: () =>
    set((s) => {
      const nextOpen = !s.bottomOpen;
      return {
        bottomOpen: nextOpen,
        bottomMaximized: nextOpen ? s.bottomMaximized : false,
        activePane: !nextOpen && s.activePane === 'piano_roll' ? 'arrangement' : s.activePane,
      };
    }),
  setBottomMaximized: (bottomMaximized) =>
    set((s) => ({
      bottomMaximized,
      bottomOpen: bottomMaximized ? true : s.bottomOpen,
    })),
  toggleBottomMaximized: () =>
    set((s) => {
      if (!s.bottomOpen) {
        return { bottomOpen: true, bottomMaximized: true };
      }
      return { bottomMaximized: !s.bottomMaximized };
    }),
  setBottomTab: (bottomTab) => set({ bottomTab, bottomOpen: true }),
  setBottomHeight: (bottomHeight) => set({ bottomHeight: Math.max(180, Math.min(620, bottomHeight)) }),
  toggleInfoLine: () => set((s) => ({ infoLineVisible: !s.infoLineVisible })),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  setImportLibraryOpen: (importLibraryOpen) => set({ importLibraryOpen }),
  setExportModalOpen: (exportModalOpen) => set({ exportModalOpen }),
  setShortcutsModalOpen: (shortcutsModalOpen) => set({ shortcutsModalOpen }),
  setProjectsModalOpen: (projectsModalOpen) => set({ projectsModalOpen }),
  setActivePane: (activePane) => set({ activePane }),
  setActiveTool: (activeTool) =>
    set((s) => {
      const meta = CUBASE_TOOL_META[activeTool];
      const boundKey = s.toolShortcuts[activeTool] ?? meta.defaultKey;
      return {
        activeTool,
        cursorHud: {
          seq: (s.cursorHud?.seq ?? 0) + 1,
          kind: 'tool',
          toolId: activeTool,
          label: `${meta.labelZh} ${meta.labelEn}`,
          shortcut: boundKey.toUpperCase(),
          color: meta.color,
        },
      };
    }),
  setToolShortcut: (tool, rawKey) =>
    set((s) => {
      const normalized = rawKey.trim().toLowerCase();
      if (normalized.length !== 1) return s;
      const prevKey = s.toolShortcuts[tool];
      if (prevKey === normalized) return s;
      const next: Record<CubaseTool, string> = { ...s.toolShortcuts };
      const conflictTool = (Object.keys(next) as CubaseTool[]).find(
        (id) => id !== tool && next[id] === normalized,
      );
      if (conflictTool) {
        next[conflictTool] = prevKey;
      }
      next[tool] = normalized;
      saveToolShortcuts(next);
      return { toolShortcuts: next };
    }),
  resetToolShortcuts: () => {
    const next = { ...DEFAULT_TOOL_SHORTCUTS };
    saveToolShortcuts(next);
    set({ toolShortcuts: next });
  },
  showCursorHud: (payload) =>
    set((s) => ({
      cursorHud: {
        ...payload,
        seq: (s.cursorHud?.seq ?? 0) + 1,
      },
    })),
  clearCursorHud: () => set({ cursorHud: null }),
  toggleSnap: () => set((s) => ({ snapEnabled: !s.snapEnabled })),
  setSnapBeats: (snapBeats) => set({ snapBeats }),
  setArrangementSnapMode: (arrangementSnapMode) => set({ arrangementSnapMode }),
  setQuantizeStrength: (strength) => set({ quantizeStrength: Math.max(10, Math.min(100, Math.round(strength))) }),
  setSwingPercent: (swingPercent) => set({ swingPercent: Math.max(0, Math.min(100, swingPercent)) }),
  toggleAutoScroll: () => set((s) => ({ autoScroll: !s.autoScroll })),
  setArrangementBarWidth: (w) => set({ arrangementBarWidth: Math.max(18, Math.min(180, w)) }),
  setArrangementTrackHeight: (h) => set({ arrangementTrackHeight: Math.max(48, Math.min(116, h)) }),
  setPianoRollBeatWidth: (w) => set({ pianoRollBeatWidth: Math.max(20, Math.min(120, w)) }),
  setPianoRollRowHeight: (h) => set({ pianoRollRowHeight: Math.max(10, Math.min(26, h)) }),
  setPianoRollCcHeight: (h) => set({ pianoRollCcHeight: Math.max(48, Math.min(180, h)) }),

  autoExtendProjectBars: (minBars) =>
    set((s) => {
      const target = Math.max(s.project.meta.totalBars, Math.min(999, Math.ceil(minBars)));
      if (target <= s.project.meta.totalBars) return s;
      return {
        project: {
          ...s.project,
          meta: { ...s.project.meta, totalBars: target },
        },
      };
    }),

  fitArrangementToViewport: (viewportWidthPx) =>
    set((s) => {
      const contentEndBar =
        s.project.clips.length > 0
          ? Math.max(...s.project.clips.map((c) => Math.ceil(c.startBar + c.lengthBars - 1)))
          : 16;
      const targetBars = Math.max(16, Math.min(s.project.meta.totalBars, Math.max(contentEndBar + 4, 32)));
      const usableW = Math.max(360, viewportWidthPx);
      const fitW = Math.max(18, Math.min(180, Math.floor(usableW / targetBars)));
      return { arrangementBarWidth: fitW };
    }),

  saveProjectQuick: async (saveAsFile = false) => {
    const s = get();
    const ws = buildWorkspaceFromState(s);
    const { isSaved } = await persistWorkspaceToAll(ws, s.projectCatalog);
    if (isSaved) set((current) => savedWorkspaceState(current, s, ws));

    if (!isSaved && !saveAsFile) {
      s.showCursorHud({
        kind: 'action',
        label: '工程保存失败 Save failed',
        shortcut: 'Ctrl+S',
        color: '#ef4444',
      });
      return;
    }

    if (saveAsFile) {
      const bundleJson = buildExportBundleJson(ws);
      const slug =
        ws.project.meta.name
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, '_')
          .replace(/^_+|_+$/g, '') || 'cadence_project';
      const defaultName = `${slug}.cadence.json`;
      if (window.cadenceDesktop?.saveTextFileDialog) {
        const savedPath = await window.cadenceDesktop.saveTextFileDialog({
          defaultName,
          content: bundleJson,
          filters: [{ name: 'Cadence Project JSON', extensions: ['json'] }],
        });
        if (!savedPath) return;
      } else {
        const blob = new Blob([bundleJson], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = defaultName;
        a.click();
        URL.revokeObjectURL(url);
      }
    }

    s.showCursorHud({
      kind: 'action',
      label: saveAsFile ? '已导出工程 Exported' : '工程已保存 Saved',
      shortcut: saveAsFile ? 'Ctrl+Shift+S' : 'Ctrl+S',
      color: '#22c55e',
    });
  },

  restoreAutosave: () => {
    try {
      const activeId = get().activeProjectId;
      const localWs = readLocalWorkspace(activeId);
      if (localWs) {
        set((s) => ({
          project: localWs.project,
          threads: localWs.threads,
          activeThreadId: localWs.activeThreadId,
          checkpoints: localWs.checkpoints,
          aiHistoryLedger: localWs.aiHistoryLedger,
          pinnedTrackIds: localWs.pinnedTrackIds,
          selection: localWs.selection,
          selectedClipIds: localWs.selectedClipIds,
          past: [...s.past.slice(-(MAX_UNDO_STEPS - 1)), structuredClone(s.project)],
          future: [],
          pendingDiff: null,
          previewingOriginal: false,
          activePreviewTake: null,
          liveMacroPreviewProject: null,
          macroBaseProject: null,
          macroValues: { ...DEFAULT_MACRO_VALUES },
          rollbackConflictPrompt: null,
          isDirty: false,
          lastSavedAt: Date.now(),
        }));
        return true;
      }
      const raw = window.localStorage.getItem(AUTOSAVE_STORAGE_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw) as Project;
      if (!parsed || !parsed.meta || !Array.isArray(parsed.tracks)) return false;
      get().loadProject(parsed);
      set({ isDirty: false, lastSavedAt: Date.now() });
      return true;
    } catch {
      return false;
    }
  },

  exclusiveSoloTrack: (trackId) =>
    set((s) => {
      const target = s.project.tracks.find((t) => t.id === trackId);
      if (!target) return s;
      const soloedIds = s.project.tracks.filter((t) => t.solo).map((t) => t.id);
      const isOnlySolo = soloedIds.length === 1 && soloedIds[0] === trackId;
      const before = structuredClone(s.project);
      let nextProj = applyCommand(s.project, { type: 'CLEAR_ALL_SOLO' }, s.soundLibrary);
      if (!isOnlySolo) {
        nextProj = applyCommand(
          nextProj,
          { type: 'SET_TRACK_MIX', trackId, patch: { solo: true } },
          s.soundLibrary,
        );
      }
      return {
        project: nextProj,
        past: [...s.past.slice(-(MAX_UNDO_STEPS - 1)), before],
        future: [],
        isDirty: true,
      };
    }),

  dispatchTransientCommand: (cmd) =>
    set((s) => ({
      project: applyCommand(s.project, cmd, s.soundLibrary),
      isDirty: true,
    })),

  commitUndoSnapshot: (beforeProject) =>
    set((s) => ({
      past: [...s.past.slice(-(MAX_UNDO_STEPS - 1)), structuredClone(beforeProject)],
      future: [],
      isDirty: true,
    })),

  dispatchCommand: (cmd) =>
    set((s) => {
      const nextProject = applyCommand(s.project, cmd, s.soundLibrary);
      const past = [...s.past.slice(-(MAX_UNDO_STEPS - 1)), structuredClone(s.project)];
      let nextSelection = s.selection;
      let nextClipIds = s.selectedClipIds;

      if (cmd.type === 'CREATE_TRACK') {
        nextSelection = { ...nextSelection, trackId: cmd.track.id };
      } else if (cmd.type === 'DUPLICATE_TRACK') {
        nextSelection = { ...nextSelection, trackId: cmd.newTrackId };
      } else if (cmd.type === 'CREATE_CLIP') {
        nextSelection = {
          ...nextSelection,
          trackId: cmd.clip.trackId,
          clipId: cmd.clip.id,
          barRange: [cmd.clip.startBar, cmd.clip.startBar + cmd.clip.lengthBars - 1],
          noteIds: [],
        };
        nextClipIds = [cmd.clip.id];
      } else if (cmd.type === 'JOIN_CLIPS') {
        const joined = nextProject.clips.find((c) => c.id === cmd.mergedClipId);
        if (joined) {
          nextSelection = {
            ...nextSelection,
            trackId: joined.trackId,
            clipId: joined.id,
            barRange: [joined.startBar, joined.startBar + joined.lengthBars - 1],
            noteIds: [],
          };
          nextClipIds = [joined.id];
        }
      } else if (cmd.type === 'DELETE_CLIP' && s.selection.clipId === cmd.clipId) {
        const remaining = nextProject.clips[0];
        nextSelection = {
          ...nextSelection,
          clipId: remaining?.id ?? null,
          noteIds: [],
        };
        nextClipIds = remaining ? [remaining.id] : [];
      } else if (cmd.type === 'DELETE_TRACK' && s.selection.trackId === cmd.trackId) {
        const fallbackTrack = nextProject.tracks[0];
        const fallbackClip = nextProject.clips.find((c) => c.trackId === fallbackTrack?.id);
        nextSelection = {
          trackId: fallbackTrack?.id ?? null,
          clipId: fallbackClip?.id ?? null,
          barRange: null,
          noteIds: [],
        };
        nextClipIds = fallbackClip ? [fallbackClip.id] : [];
      }
      return {
        project: nextProject,
        past,
        future: [],
        selection: nextSelection,
        selectedClipIds: nextClipIds,
        liveMacroPreviewProject: null,
        macroBaseProject: null,
        macroValues: { ...DEFAULT_MACRO_VALUES },
        activePreviewTake: null,
        isDirty: true,
      };
    }),

  undo: () =>
    set((s) => {
      if (s.past.length === 0) return s;
      const previous = s.past[s.past.length - 1];
      return {
        project: previous,
        past: s.past.slice(0, -1),
        future: [structuredClone(s.project), ...s.future],
        pendingDiff: null,
        previewingOriginal: false,
        activePreviewTake: null,
        liveMacroPreviewProject: null,
        macroBaseProject: null,
        macroValues: { ...DEFAULT_MACRO_VALUES },
        rollbackConflictPrompt: null,
        isDirty: true,
      };
    }),

  redo: () =>
    set((s) => {
      if (s.future.length === 0) return s;
      const [nextProj, ...rest] = s.future;
      return {
        project: nextProj,
        past: [...s.past.slice(-(MAX_UNDO_STEPS - 1)), structuredClone(s.project)],
        future: rest,
        pendingDiff: null,
        previewingOriginal: false,
        activePreviewTake: null,
        liveMacroPreviewProject: null,
        macroBaseProject: null,
        macroValues: { ...DEFAULT_MACRO_VALUES },
        rollbackConflictPrompt: null,
        isDirty: true,
      };
    }),

  createCheckpoint: (label, source = 'manual') =>
    set((s) => ({
      checkpoints: [
        {
          id: nextId('chk'),
          label: label ?? `Snapshot ${s.checkpoints.length + 1}`,
          timestamp: Date.now(),
          source,
          snapshot: structuredClone(s.project),
        },
        ...s.checkpoints,
      ],
    })),

  restoreCheckpoint: (checkpointId) =>
    set((s) => {
      const chk = s.checkpoints.find((c) => c.id === checkpointId);
      if (!chk) return s;
      return {
        project: normalizeProject(structuredClone(chk.snapshot)),
        past: [...s.past.slice(-(MAX_UNDO_STEPS - 1)), structuredClone(s.project)],
        future: [],
        pendingDiff: null,
        previewingOriginal: false,
        activePreviewTake: null,
        liveMacroPreviewProject: null,
        macroBaseProject: null,
        macroValues: { ...DEFAULT_MACRO_VALUES },
        rollbackConflictPrompt: null,
        isDirty: true,
      };
    }),

  loadProject: (incoming) => {
    get().stopPlayback();
    set((s) => {
      const normalized = normalizeIncomingProject(incoming);
      const preserved: Project = {
        ...normalized,
        meta: {
          ...normalized.meta,
          id: s.activeProjectId,
        },
      };
      const firstTrack = preserved.tracks[0];
      const firstClip = preserved.clips[0];
      return {
        project: preserved,
        past: [...s.past.slice(-(MAX_UNDO_STEPS - 1)), structuredClone(s.project)],
        future: [],
        pendingDiff: null,
        previewingOriginal: false,
        activePreviewTake: null,
        liveMacroPreviewProject: null,
        macroBaseProject: null,
        macroValues: { ...DEFAULT_MACRO_VALUES },
        rollbackConflictPrompt: null,
        playheadBeat: 0,
        selectedBusId: null,
        isDirty: false,
        selection: {
          trackId: firstTrack?.id ?? null,
          clipId: firstClip?.id ?? null,
          barRange: firstClip ? [firstClip.startBar, firstClip.startBar + firstClip.lengthBars - 1] : null,
          noteIds: [],
        },
        selectedClipIds: firstClip ? [firstClip.id] : [],
      };
    });
  },

  hydrateProjectsFromStorage: async () => {
    if (projectsHydratedFromDisk) return;
    projectsHydratedFromDisk = true;
    if (!window.cadenceDesktop?.listProjects) return;
    try {
      const diskCatalog = await window.cadenceDesktop.listProjects();
      if (diskCatalog.length === 0) {
        // Seed disk with existing localStorage workspaces (or current active workspace)
        const localIdx = readLocalProjectIndex();
        const seededCatalog: ProjectSummary[] = [];
        const activeWs = buildWorkspaceFromState(get());
        const idsToSeed = new Set<string>([activeWs.id]);
        localIdx?.catalog.forEach((c) => idsToSeed.add(c.id));
        for (const id of idsToSeed) {
          const ws = id === activeWs.id ? activeWs : readLocalWorkspace(id);
          if (!ws) continue;
          await window.cadenceDesktop.saveProjectWorkspace?.(ws);
          seededCatalog.push(buildProjectSummary(ws));
        }
        await window.cadenceDesktop.setActiveProjectId?.(activeWs.id);
        seededCatalog.sort((a, b) => (b.lastOpenedAt || b.updatedAt) - (a.lastOpenedAt || a.updatedAt));
        if (seededCatalog.length > 0) {
          set({ projectCatalog: seededCatalog });
        }
        return;
      }

      const diskActiveId = await window.cadenceDesktop.getActiveProjectId?.();
      const targetId =
        diskActiveId && diskCatalog.some((p) => p.id === diskActiveId)
          ? diskActiveId
          : diskCatalog[0].id;

      const loaded = get().isDirty ? null : await loadLatestWorkspace(targetId);
      if (get().isDirty) {
        const curSummary = buildProjectSummary(buildWorkspaceFromState(get()));
        set({ projectCatalog: upsertCatalogSummary(diskCatalog, curSummary) });
      } else if (loaded) {
        const ws = sanitizeWorkspace(loaded);
        const projectCatalog = upsertCatalogSummary(diskCatalog, buildProjectSummary(ws));
        writeLocalWorkspace(ws, projectCatalog);
        set({
          activeProjectId: ws.id,
          activeProjectCreatedAt: ws.createdAt,
          projectCatalog,
          project: ws.project,
          threads: ws.threads,
          activeThreadId: ws.activeThreadId,
          checkpoints: ws.checkpoints,
          aiHistoryLedger: ws.aiHistoryLedger,
          pinnedTrackIds: ws.pinnedTrackIds,
          selection: ws.selection,
          selectedClipIds: ws.selectedClipIds,
          selectedBusId: ws.selectedBusId,
          playheadBeat: ws.playheadBeat,
          past: [],
          future: [],
          pendingDiff: null,
          previewingOriginal: false,
          activePreviewTake: null,
          liveMacroPreviewProject: null,
          macroBaseProject: null,
          macroValues: { ...DEFAULT_MACRO_VALUES },
          rollbackConflictPrompt: null,
          diagnostics: [],
          diagnosticsMetrics: null,
          isDirty: false,
          lastSavedAt: ws.updatedAt,
        });
      } else {
        set({ projectCatalog: diskCatalog });
      }
    } catch {
      // Ignore disk hydration error; localStorage remains active
    }
  },

  createNewProject: async (opts) => {
    const cur = get();
    cur.stopPlayback();
    if (cur.agentRunning) cur.abortAgent();
    if (get().pendingDiff) get().revertPendingDiff();

    const prevState = get();
    projectUndoCache.set(prevState.activeProjectId, { past: prevState.past, future: prevState.future });
    const prevWs = buildWorkspaceFromState(prevState);
    const { catalog: catalogAfterSave } = await persistWorkspaceToAll(prevWs, prevState.projectCatalog);

    const newProj = createNewSongProject(opts);
    const scoped = createProjectScopedThreads(newProj.meta.name);
    const ws = createWorkspaceFromProject(newProj, {
      id: newProj.meta.id,
      threads: scoped.threads,
      activeThreadId: scoped.activeThreadId,
    });
    const { catalog: nextCatalog } = await persistWorkspaceToAll(ws, catalogAfterSave, { activateOnDisk: true });

    set({
      activeProjectId: ws.id,
      activeProjectCreatedAt: ws.createdAt,
      projectCatalog: nextCatalog,
      project: ws.project,
      threads: ws.threads,
      activeThreadId: ws.activeThreadId,
      checkpoints: ws.checkpoints,
      aiHistoryLedger: ws.aiHistoryLedger,
      pinnedTrackIds: ws.pinnedTrackIds,
      selection: ws.selection,
      selectedClipIds: ws.selectedClipIds,
      selectedBusId: null,
      playheadBeat: 0,
      past: [],
      future: [],
      pendingDiff: null,
      previewingOriginal: false,
      activePreviewTake: null,
      liveMacroPreviewProject: null,
      macroBaseProject: null,
      macroValues: { ...DEFAULT_MACRO_VALUES },
      inpaintingMask: null,
      rollbackConflictPrompt: null,
      diagnostics: [],
      diagnosticsMetrics: null,
      isDirty: false,
      lastSavedAt: ws.updatedAt,
      hasAutosave: true,
    });
    return ws.id;
  },

  switchProject: async (projectId) => {
    const cur = get();
    if (projectId === cur.activeProjectId) return true;

    cur.stopPlayback();
    if (cur.agentRunning) cur.abortAgent();
    if (get().pendingDiff) get().revertPendingDiff();

    const prevState = get();
    projectUndoCache.set(prevState.activeProjectId, { past: prevState.past, future: prevState.future });
    const prevWs = buildWorkspaceFromState(prevState);
    const { catalog: catalogAfterSave } = await persistWorkspaceToAll(prevWs, prevState.projectCatalog);

    const loadedRaw = await loadLatestWorkspace(projectId);
    if (!loadedRaw) return false;

    const now = Date.now();
    const ws = sanitizeWorkspace({ ...loadedRaw, lastOpenedAt: now });
    const { catalog: nextCatalog } = await persistWorkspaceToAll(ws, catalogAfterSave, { activateOnDisk: true });
    const cachedUndo = projectUndoCache.get(ws.id) ?? { past: [], future: [] };

    set({
      activeProjectId: ws.id,
      activeProjectCreatedAt: ws.createdAt,
      projectCatalog: nextCatalog,
      project: ws.project,
      threads: ws.threads,
      activeThreadId: ws.activeThreadId,
      checkpoints: ws.checkpoints,
      aiHistoryLedger: ws.aiHistoryLedger,
      pinnedTrackIds: ws.pinnedTrackIds,
      selection: ws.selection,
      selectedClipIds: ws.selectedClipIds,
      selectedBusId: ws.selectedBusId,
      playheadBeat: ws.playheadBeat,
      past: cachedUndo.past,
      future: cachedUndo.future,
      pendingDiff: null,
      previewingOriginal: false,
      activePreviewTake: null,
      liveMacroPreviewProject: null,
      macroBaseProject: null,
      macroValues: { ...DEFAULT_MACRO_VALUES },
      inpaintingMask: null,
      rollbackConflictPrompt: null,
      diagnostics: [],
      diagnosticsMetrics: null,
      isDirty: false,
      lastSavedAt: ws.updatedAt,
      hasAutosave: true,
    });
    return true;
  },

  duplicateProject: async (projectId, opts) => {
    const cur = get();
    cur.stopPlayback();
    if (cur.agentRunning) cur.abortAgent();
    if (get().pendingDiff) get().revertPendingDiff();

    const prevState = get();
    projectUndoCache.set(prevState.activeProjectId, { past: prevState.past, future: prevState.future });
    const prevWs = buildWorkspaceFromState(prevState);
    const { catalog: catalogAfterSave } = await persistWorkspaceToAll(prevWs, prevState.projectCatalog);

    const sourceRaw = projectId === prevWs.id ? prevWs : await loadLatestWorkspace(projectId);
    if (!sourceRaw) return null;

    const source = sanitizeWorkspace(sourceRaw);
    const newId = nextId('proj');
    const newName = (opts?.name ?? `${source.project.meta.name} (Copy)`).trim() || `${source.project.meta.name} (Copy)`;
    const clonedProject: Project = {
      ...structuredClone(source.project),
      meta: {
        ...source.project.meta,
        id: newId,
        name: newName,
      },
    };
    const scoped = opts?.copyThreads
      ? {
          threads: structuredClone(source.threads).map((t) => ({ ...t, id: nextId('thread') })),
          activeThreadId: '',
        }
      : createProjectScopedThreads(newName);
    const activeTid = scoped.activeThreadId || scoped.threads[0].id;

    const newWs = createWorkspaceFromProject(clonedProject, {
      id: newId,
      threads: scoped.threads,
      activeThreadId: activeTid,
      checkpoints: clonedProject.tracks.length > 0 ? createInitialCheckpoints(clonedProject) : [],
    });
    const { catalog: nextCatalog } = await persistWorkspaceToAll(newWs, catalogAfterSave, { activateOnDisk: true });

    set({
      activeProjectId: newWs.id,
      activeProjectCreatedAt: newWs.createdAt,
      projectCatalog: nextCatalog,
      project: newWs.project,
      threads: newWs.threads,
      activeThreadId: newWs.activeThreadId,
      checkpoints: newWs.checkpoints,
      aiHistoryLedger: newWs.aiHistoryLedger,
      pinnedTrackIds: newWs.pinnedTrackIds,
      selection: newWs.selection,
      selectedClipIds: newWs.selectedClipIds,
      selectedBusId: null,
      playheadBeat: 0,
      past: [],
      future: [],
      pendingDiff: null,
      previewingOriginal: false,
      activePreviewTake: null,
      liveMacroPreviewProject: null,
      macroBaseProject: null,
      macroValues: { ...DEFAULT_MACRO_VALUES },
      inpaintingMask: null,
      rollbackConflictPrompt: null,
      diagnostics: [],
      diagnosticsMetrics: null,
      isDirty: false,
      lastSavedAt: newWs.updatedAt,
      hasAutosave: true,
    });
    return newWs.id;
  },

  renameProject: async (projectId, newName) => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    const cur = get();
    if (projectId === cur.activeProjectId) {
      cur.dispatchCommand({ type: 'SET_PROJECT_META', patch: { name: trimmed } });
      await get().saveProjectQuick();
      return;
    }

    const targetRaw = await loadLatestWorkspace(projectId);
    if (!targetRaw) return;

    const updated = sanitizeWorkspace({
      ...targetRaw,
      updatedAt: nextWorkspaceUpdatedAt(targetRaw.updatedAt),
      project: {
        ...targetRaw.project,
        meta: { ...targetRaw.project.meta, name: trimmed },
      },
    });
    const { activeProjectId, projectCatalog } = get();
    const { isSaved } = await persistWorkspaceToAll(updated, projectCatalog, { activeProjectId });
    if (isSaved) {
      set((state) => ({
        projectCatalog: upsertCatalogSummary(state.projectCatalog, buildProjectSummary(updated)),
      }));
    }
  },

  deleteProject: async (projectId) => {
    const cur = get();
    if (cur.projectCatalog.length <= 1) return false;
    const remaining = cur.projectCatalog.filter((p) => p.id !== projectId);
    if (remaining.length === 0) return false;

    if (projectId === cur.activeProjectId) {
      const switched = await cur.switchProject(remaining[0].id);
      if (!switched) return false;
    }

    projectUndoCache.delete(projectId);
    const nextCatalog = get().projectCatalog.filter((p) => p.id !== projectId);
    deleteLocalWorkspace(projectId, get().activeProjectId, nextCatalog);
    if (window.cadenceDesktop?.deleteProjectWorkspace) {
      await window.cadenceDesktop.deleteProjectWorkspace(projectId).catch(() => {});
    }
    set({ projectCatalog: nextCatalog });
    return true;
  },

  importProjectAsNew: async (incoming, opts) => {
    const cur = get();
    cur.stopPlayback();
    if (cur.agentRunning) cur.abortAgent();
    if (get().pendingDiff) get().revertPendingDiff();

    const prevState = get();
    projectUndoCache.set(prevState.activeProjectId, { past: prevState.past, future: prevState.future });
    const prevWs = buildWorkspaceFromState(prevState);
    const { catalog: catalogAfterSave } = await persistWorkspaceToAll(prevWs, prevState.projectCatalog);

    const normalized = normalizeIncomingProject(incoming);
    const newId = nextId('proj');
    const hasEmbeddedThreads = Boolean(opts?.importedWorkspace?.threads && opts.importedWorkspace.threads.length > 0);
    const scoped = hasEmbeddedThreads
      ? {
          threads: structuredClone(opts!.importedWorkspace!.threads!),
          activeThreadId: opts!.importedWorkspace!.activeThreadId || opts!.importedWorkspace!.threads![0].id,
        }
      : createProjectScopedThreads(normalized.meta.name);

    const ws = createWorkspaceFromProject(normalized, {
      id: newId,
      threads: scoped.threads,
      activeThreadId: scoped.activeThreadId,
      checkpoints: opts?.importedWorkspace?.checkpoints,
      aiHistoryLedger: opts?.importedWorkspace?.aiHistoryLedger,
    });
    const { catalog: nextCatalog } = await persistWorkspaceToAll(ws, catalogAfterSave, { activateOnDisk: true });

    set({
      activeProjectId: ws.id,
      activeProjectCreatedAt: ws.createdAt,
      projectCatalog: nextCatalog,
      project: ws.project,
      threads: ws.threads,
      activeThreadId: ws.activeThreadId,
      checkpoints: ws.checkpoints,
      aiHistoryLedger: ws.aiHistoryLedger,
      pinnedTrackIds: ws.pinnedTrackIds,
      selection: ws.selection,
      selectedClipIds: ws.selectedClipIds,
      selectedBusId: null,
      playheadBeat: 0,
      past: [],
      future: [],
      pendingDiff: null,
      previewingOriginal: false,
      activePreviewTake: null,
      liveMacroPreviewProject: null,
      macroBaseProject: null,
      macroValues: { ...DEFAULT_MACRO_VALUES },
      inpaintingMask: null,
      rollbackConflictPrompt: null,
      diagnostics: [],
      diagnosticsMetrics: null,
      isDirty: false,
      lastSavedAt: ws.updatedAt,
      hasAutosave: true,
    });
    return ws.id;
  },

  exportCurrentWorkspaceBundle: () => {
    const ws = buildWorkspaceFromState(get());
    return buildExportBundleJson(ws);
  },

  setSelection: (patch) =>
    set((s) => ({
      selection: { ...s.selection, ...patch },
    })),

  setSelectedClipIds: (selectedClipIds) => set({ selectedClipIds }),
  setSelectedBusId: (selectedBusId) => set({ selectedBusId }),

  togglePinnedTrack: (trackId) =>
    set((s) => ({
      pinnedTrackIds: s.pinnedTrackIds.includes(trackId)
        ? s.pinnedTrackIds.filter((id) => id !== trackId)
        : [...s.pinnedTrackIds, trackId],
    })),

  toggleSoundFavorite: (soundId) =>
    set((s) => ({
      soundLibrary: s.soundLibrary.map((item) =>
        item.id === soundId ? { ...item, favorite: !item.favorite } : item,
      ),
    })),

  addCustomSound: (sound) =>
    set((s) => ({
      soundLibrary: [sound, ...s.soundLibrary],
    })),

  saveCustomChainPreset: (name, trackId) =>
    set((s) => {
      const track = s.project.tracks.find((t) => t.id === trackId);
      if (!track || track.fxChain.length === 0) return s;
      const preset: FxChainPreset = {
        id: nextId('chain_custom'),
        name: name.trim() || `${track.name} Chain`,
        tags: ['custom', track.type],
        description: `Saved from ${track.name} (${track.fxChain.length} effects)`,
        effects: track.fxChain.map((fx) => ({
          fxTypeId: fx.fxTypeId,
          presetName: fx.presetName,
          mix: fx.mix,
          params: Object.fromEntries(fx.params.map((p) => [p.id, p.value])),
        })),
      };
      return { customChainPresets: [preset, ...s.customChainPresets] };
    }),

  copySelectedNotes: () => {
    const s = get();
    const clip = s.project.clips.find((c) => c.id === s.selection.clipId);
    if (!clip || s.selection.noteIds.length === 0) return;
    const notes = clip.notes.filter((n) => s.selection.noteIds.includes(n.id));
    if (notes.length === 0) return;
    const minBeat = Math.min(...notes.map((n) => n.startBeat));
    set({
      clipboardNotes: notes.map((n) => ({
        ...n,
        startBeat: Number((n.startBeat - minBeat).toFixed(4)),
      })),
    });
  },

  pasteNotesAtPlayhead: () => {
    const s = get();
    if (s.clipboardNotes.length === 0) return;
    const clip = s.project.clips.find((c) => c.id === s.selection.clipId);
    if (!clip) return;
    const beatsPerBar = getQuarterBeatsPerBar(s.project.meta.timeSignature);
    const clipStartBeat = (clip.startBar - 1) * beatsPerBar;
    const relPlayhead = Math.max(0, s.playheadBeat - clipStartBeat);
    const baseBeat = relPlayhead < clip.lengthBars * beatsPerBar ? Math.round(relPlayhead * 4) / 4 : 0;
    const pasted = s.clipboardNotes.map((n) => ({
      ...n,
      id: nextId('note'),
      startBeat: Number((n.startBeat + baseBeat).toFixed(4)),
    }));
    s.dispatchCommand({ type: 'INSERT_NOTES', clipId: clip.id, notes: pasted });
    s.setSelection({ noteIds: pasted.map((n) => n.id) });
  },

  duplicateSelectedNotes: () => {
    const s = get();
    const clip = s.project.clips.find((c) => c.id === s.selection.clipId);
    if (!clip || s.selection.noteIds.length === 0) return;
    const notes = clip.notes.filter((n) => s.selection.noteIds.includes(n.id));
    if (notes.length === 0) return;
    const minBeat = Math.min(...notes.map((n) => n.startBeat));
    const maxEnd = Math.max(...notes.map((n) => n.startBeat + n.durationBeats));
    const span = Math.max(0.5, Math.ceil((maxEnd - minBeat) * 2) / 2);
    const duped = notes.map((n) => ({
      ...n,
      id: nextId('note'),
      startBeat: Number((n.startBeat + span).toFixed(4)),
    }));
    s.dispatchCommand({ type: 'INSERT_NOTES', clipId: clip.id, notes: duped });
    s.setSelection({ noteIds: duped.map((n) => n.id) });
  },

  copySelectedClips: () => {
    const s = get();
    const clips = getSelectedClips(s);
    if (clips.length === 0) return;
    const minStartBar = Math.min(...clips.map((c) => c.startBar));
    set({
      clipboardClips: clips.map((c) => ({
        ...structuredClone(c),
        startBar: c.startBar - minStartBar,
      })),
    });
  },

  cutSelected: () => {
    const s = get();
    if (s.activePane === 'piano_roll' && s.selection.clipId && s.selection.noteIds.length > 0) {
      s.copySelectedNotes();
      s.dispatchCommand({
        type: 'DELETE_NOTES',
        clipId: s.selection.clipId,
        noteIds: s.selection.noteIds,
      });
      s.setSelection({ noteIds: [] });
      return;
    }

    const clips = getSelectedClips(s);
    if (clips.length === 0) return;
    s.copySelectedClips();
    const before = structuredClone(s.project);
    let nextProj = s.project;
    for (const clip of clips) {
      nextProj = applyCommand(nextProj, { type: 'DELETE_CLIP', clipId: clip.id }, s.soundLibrary);
    }
    const deletedSet = new Set(clips.map((c) => c.id));
    set((cur) => ({
      project: nextProj,
      past: [...cur.past.slice(-(MAX_UNDO_STEPS - 1)), before],
      future: [],
      selectedClipIds: [],
      isDirty: true,
      selection: {
        ...cur.selection,
        clipId: cur.selection.clipId && !deletedSet.has(cur.selection.clipId) ? cur.selection.clipId : null,
        noteIds: [],
      },
    }));
  },

  pasteAtPlayhead: () => {
    const s = get();
    if (s.activePane === 'piano_roll' && s.clipboardNotes.length > 0) {
      s.pasteNotesAtPlayhead();
      return;
    }
    if (s.clipboardClips.length === 0) return;

    const beatsPerBar = getQuarterBeatsPerBar(s.project.meta.timeSignature);
    const baseBar = Math.max(1, Math.floor(s.playheadBeat / beatsPerBar) + 1);
    const selectedTrackExists =
      Boolean(s.selection.trackId) && s.project.tracks.some((t) => t.id === s.selection.trackId);

    const before = structuredClone(s.project);
    let nextProj = s.project;
    const pastedIds: string[] = [];

    for (const src of s.clipboardClips) {
      const newClipId = nextId('clip');
      pastedIds.push(newClipId);
      const trackId = selectedTrackExists
        ? (s.selection.trackId as string)
        : s.project.tracks.some((t) => t.id === src.trackId)
          ? src.trackId
          : (s.project.tracks[0]?.id ?? src.trackId);
      const targetStartBar = Math.max(1, baseBar + src.startBar);
      const clonedNotes = src.notes.map((n) => ({ ...n, id: nextId('note') }));

      nextProj = applyCommand(
        nextProj,
        {
          type: 'CREATE_CLIP',
          clip: {
            id: newClipId,
            trackId,
            name: src.name,
            startBar: targetStartBar,
            lengthBars: src.lengthBars,
            notes: clonedNotes,
          },
        },
        s.soundLibrary,
      );

      if (src.muted || src.loopLengthBars !== undefined || src.transposeSemitones !== undefined) {
        nextProj = applyCommand(
          nextProj,
          {
            type: 'MOVE_RESIZE_CLIP',
            clipId: newClipId,
            muted: src.muted,
            loopLengthBars: src.loopLengthBars,
            transposeSemitones: src.transposeSemitones,
          },
          s.soundLibrary,
        );
      }

      if (src.ccEvents.length > 0) {
        const byCc = new Map<Exclude<CcNumber, 0>, CcEvent[]>();
        for (const ev of src.ccEvents) {
          const list = byCc.get(ev.cc) ?? [];
          list.push({ ...ev, id: nextId('cc') });
          byCc.set(ev.cc, list);
        }
        for (const [cc, events] of byCc.entries()) {
          nextProj = applyCommand(nextProj, { type: 'SET_CC_EVENTS', clipId: newClipId, cc, events }, s.soundLibrary);
        }
      }
    }

    const firstPasted = nextProj.clips.find((c) => c.id === pastedIds[0]);
    set((cur) => ({
      project: nextProj,
      past: [...cur.past.slice(-(MAX_UNDO_STEPS - 1)), before],
      future: [],
      selectedClipIds: pastedIds,
      isDirty: true,
      selection: firstPasted
        ? {
            ...cur.selection,
            trackId: firstPasted.trackId,
            clipId: firstPasted.id,
            barRange: [firstPasted.startBar, firstPasted.startBar + firstPasted.lengthBars - 1],
            noteIds: [],
          }
        : cur.selection,
    }));
  },

  setLocatorsToSelection: () => {
    const s = get();
    const clips = getSelectedClips(s);
    if (clips.length === 0) return;
    const minStart = Math.min(...clips.map((c) => c.startBar));
    const maxEnd = Math.max(...clips.map((c) => c.startBar + c.lengthBars - 1));
    s.dispatchCommand({ type: 'SET_LOOP', enabled: true, range: [minStart, maxEnd] });
  },

  splitAtPlayhead: () => {
    const s = get();
    const beatsPerBar = getQuarterBeatsPerBar(s.project.meta.timeSignature);
    if (s.activePane === 'piano_roll') {
      const clip = s.project.clips.find((c) => c.id === s.selection.clipId);
      if (!clip) return;
      const relBeat = s.playheadBeat - (clip.startBar - 1) * beatsPerBar;
      const selectedSet = s.selection.noteIds.length > 0 ? new Set(s.selection.noteIds) : null;
      const targets = clip.notes.filter(
        (n) =>
          (!selectedSet || selectedSet.has(n.id)) &&
          relBeat > n.startBeat + 0.03 &&
          relBeat < n.startBeat + n.durationBeats - 0.03,
      );
      if (targets.length === 0) return;
      const before = structuredClone(s.project);
      let nextProj = s.project;
      for (const note of targets) {
        nextProj = applyCommand(
          nextProj,
          {
            type: 'SPLIT_NOTE',
            clipId: clip.id,
            noteId: note.id,
            splitBeat: relBeat,
            rightNoteId: nextId('note'),
          },
          s.soundLibrary,
        );
      }
      set((cur) => ({
        project: nextProj,
        past: [...cur.past.slice(-(MAX_UNDO_STEPS - 1)), before],
        future: [],
        isDirty: true,
      }));
      return;
    }

    const clipId = s.selection.clipId ?? s.selectedClipIds[0];
    const clip = clipId ? s.project.clips.find((c) => c.id === clipId) : undefined;
    if (!clip) return;
    const rawPlayBar = s.playheadBeat / beatsPerBar + 1;
    const snapStepBar =
      !s.snapEnabled
        ? 0.25 / beatsPerBar
        : s.arrangementSnapMode === 'beat'
          ? 1 / beatsPerBar
          : s.arrangementSnapMode === 'half'
            ? 0.5
            : 1;
    const splitBar = Number((Math.round((rawPlayBar - 1) / snapStepBar) * snapStepBar + 1).toFixed(4));
    if (splitBar >= clip.startBar + 0.125 && splitBar <= clip.startBar + clip.lengthBars - 0.125) {
      s.dispatchCommand({
        type: 'SPLIT_CLIP',
        clipId: clip.id,
        splitBar,
        rightClipId: nextId('clip'),
      });
    }
  },

  muteSelection: (muted) => {
    const s = get();
    if (s.activePane === 'piano_roll' && s.selection.clipId && s.selection.noteIds.length > 0) {
      s.dispatchCommand({
        type: 'UPDATE_NOTES',
        clipId: s.selection.clipId,
        updates: s.selection.noteIds.map((id) => ({ id, muted })),
      });
      return;
    }

    const clips = getSelectedClips(s);
    if (clips.length === 0) return;
    const before = structuredClone(s.project);
    let nextProj = s.project;
    for (const clip of clips) {
      nextProj = applyCommand(
        nextProj,
        { type: 'MOVE_RESIZE_CLIP', clipId: clip.id, muted },
        s.soundLibrary,
      );
    }
    set((cur) => ({
      project: nextProj,
      past: [...cur.past.slice(-(MAX_UNDO_STEPS - 1)), before],
      future: [],
      isDirty: true,
    }));
  },

  nudgeSelection: (dir, resizeEnd = false) => {
    const s = get();
    if (s.activePane === 'piano_roll' && s.selection.clipId && s.selection.noteIds.length > 0) {
      const clip = s.project.clips.find((c) => c.id === s.selection.clipId);
      if (!clip) return;
      const step = s.snapEnabled ? Math.max(0.0625, s.snapBeats) : 0.0625;
      const idSet = new Set(s.selection.noteIds);
      const updates = clip.notes
        .filter((n) => idSet.has(n.id))
        .map((n) =>
          resizeEnd
            ? {
                id: n.id,
                durationBeats: Math.max(0.0625, Number((n.durationBeats + dir * step).toFixed(4))),
              }
            : {
                id: n.id,
                startBeat: Math.max(0, Number((n.startBeat + dir * step).toFixed(4))),
              },
        );
      if (updates.length > 0) {
        s.dispatchCommand({ type: 'UPDATE_NOTES', clipId: clip.id, updates });
      }
      return;
    }

    if (s.activePane === 'arrangement') {
      const clips = getSelectedClips(s);
      if (clips.length === 0) return;
      const beatsPerBar = getQuarterBeatsPerBar(s.project.meta.timeSignature);
      const barStep = !s.snapEnabled
        ? 1 / beatsPerBar
        : s.arrangementSnapMode === 'beat'
          ? 1 / beatsPerBar
          : s.arrangementSnapMode === 'half'
            ? 0.5
            : 1;
      const before = structuredClone(s.project);
      let nextProj = s.project;
      for (const clip of clips) {
        nextProj = applyCommand(
          nextProj,
          resizeEnd
            ? {
                type: 'MOVE_RESIZE_CLIP',
                clipId: clip.id,
                lengthBars: Math.max(0.25, Number((clip.lengthBars + dir * barStep).toFixed(4))),
              }
            : {
                type: 'MOVE_RESIZE_CLIP',
                clipId: clip.id,
                startBar: Math.max(1, Number((clip.startBar + dir * barStep).toFixed(4))),
              },
          s.soundLibrary,
        );
      }
      set((cur) => ({
        project: nextProj,
        past: [...cur.past.slice(-(MAX_UNDO_STEPS - 1)), before],
        future: [],
        isDirty: true,
      }));
    }
  },

  adjustSelectedVelocity: (delta) => {
    const s = get();
    if (!s.selection.clipId || s.selection.noteIds.length === 0) return;
    const clip = s.project.clips.find((c) => c.id === s.selection.clipId);
    if (!clip) return;
    const idSet = new Set(s.selection.noteIds);
    const updates = clip.notes
      .filter((n) => idSet.has(n.id))
      .map((n) => ({
        id: n.id,
        velocity: Math.max(1, Math.min(127, n.velocity + delta)),
      }));
    if (updates.length > 0) {
      s.dispatchCommand({ type: 'UPDATE_NOTES', clipId: clip.id, updates });
    }
  },

  togglePlay: () => {
    hqRequestSeq += 1;
    const state = get();
    if (state.hqPreviewPlaying) {
      audioEngine.stopRenderedPreview();
      set({ hqPreviewPlaying: false, hqPreviewLoading: false, isPlaying: false });
      return;
    }
    if (state.isPlaying || state.countInBeatsRemaining > 0) {
      audioEngine.cancelCountIn();
      audioEngine.pause();
      if (state.isRecording) {
        state.toggleRecording();
      }
      set({ isPlaying: false, isRecording: false, countInBeatsRemaining: 0, hqPreviewLoading: false });
    } else {
      audioEngine.start(state.playheadBeat);
      set({ isPlaying: true, hqPreviewLoading: false });
    }
  },

  stopPlayback: () => {
    hqRequestSeq += 1;
    const state = get();
    audioEngine.cancelCountIn();
    audioEngine.pause();
    if (state.isRecording) {
      state.toggleRecording();
    }
    audioEngine.stopRenderedPreview();
    audioEngine.stop();
    audioEngine.allNotesOff();
    set({
      isPlaying: false,
      isRecording: false,
      countInBeatsRemaining: 0,
      hqPreviewLoading: false,
      hqPreviewPlaying: false,
      playheadBeat: 0,
      liveActivePitches: [],
    });
  },

  toggleRecording: () => {
    hqRequestSeq += 1;
    const s = get();
    if (s.isRecording) {
      audioEngine.cancelCountIn();
      const endBeat = s.playheadBeat;
      for (const [pitch, active] of recSession.activeNotes.entries()) {
        recSession.recordedNotes.push({
          pitch,
          absStartBeat: active.startBeat,
          durationBeats: computeRecordedNoteDuration(active.startBeat, endBeat, s.project),
          velocity: active.velocity,
        });
      }
      recSession.activeNotes.clear();

      const capturedNotes = [...recSession.recordedNotes];
      const capturedCcs = [...recSession.recordedCcs];
      resetRecordingSession();

      if (capturedNotes.length > 0 || capturedCcs.length > 0) {
        const track =
          s.project.tracks.find((t) => t.armed) ??
          s.project.tracks.find((t) => t.id === s.selection.trackId) ??
          s.project.tracks[0];

        if (track && !track.locked) {
          const beatsPerBar = getQuarterBeatsPerBar(s.project.meta.timeSignature);
          const q = s.recordQuantizeBeats;
          const quantizedNotes = capturedNotes.map((n) => ({
            ...n,
            absStartBeat: q > 0 ? Math.max(0, Math.round(n.absStartBeat / q) * q) : Math.max(0, n.absStartBeat),
          }));

          const allBeats = [
            ...quantizedNotes.map((n) => n.absStartBeat),
            ...capturedCcs.map((c) => c.absBeat),
          ];
          const minAbs = Math.min(...allBeats);
          const maxAbs = Math.max(
            ...quantizedNotes.map((n) => n.absStartBeat + n.durationBeats),
            ...capturedCcs.map((c) => c.absBeat + 0.25),
          );
          const startBar = Math.max(1, Math.floor(minAbs / beatsPerBar) + 1);
          const endBar = Math.max(startBar, Math.ceil(maxAbs / beatsPerBar));

          const targetClip = s.project.clips.find(
            (c) => c.trackId === track.id && c.startBar <= startBar && c.startBar + c.lengthBars - 1 >= startBar,
          );
          const cmds: DawCommand[] = [];
          let clipId = targetClip?.id ?? '';

          if (!targetClip) {
            clipId = nextId('clip');
            cmds.push({
              type: 'CREATE_CLIP',
              clip: {
                id: clipId,
                trackId: track.id,
                name: `${track.name} Rec`,
                startBar,
                lengthBars: Math.max(1, endBar - startBar + 1),
              },
            });
          } else if (endBar > targetClip.startBar + targetClip.lengthBars - 1) {
            cmds.push({
              type: 'MOVE_RESIZE_CLIP',
              clipId: targetClip.id,
              lengthBars: endBar - targetClip.startBar + 1,
            });
          }

          const clipStartBeat = ((targetClip?.startBar ?? startBar) - 1) * beatsPerBar;
          const relNotes: MidiNote[] = quantizedNotes.map((n) => ({
            id: nextId('note'),
            pitch: n.pitch,
            startBeat: Math.max(0, Number((n.absStartBeat - clipStartBeat).toFixed(4))),
            durationBeats: Math.max(0.125, Number(n.durationBeats.toFixed(4))),
            velocity: n.velocity,
          }));

          const relMin = Math.max(0, minAbs - clipStartBeat) - 0.05;
          const relMax = Math.max(relMin + 0.1, maxAbs - clipStartBeat) + 0.05;

          if (targetClip && s.recordMode === 'replace') {
            const removeIds = targetClip.notes
              .filter((n) => n.startBeat >= relMin && n.startBeat <= relMax)
              .map((n) => n.id);
            if (removeIds.length > 0) {
              cmds.push({ type: 'DELETE_NOTES', clipId: targetClip.id, noteIds: removeIds });
            }
          }

          if (relNotes.length > 0) {
            cmds.push({ type: 'INSERT_NOTES', clipId, notes: relNotes });
          }

          if (capturedCcs.length > 0) {
            const grouped = new Map<Exclude<CcNumber, 0>, CcEvent[]>();
            capturedCcs.forEach((ev) => {
              const arr = grouped.get(ev.cc) ?? [];
              arr.push({
                id: nextId('cc'),
                cc: ev.cc,
                beat: Math.max(0, Number((ev.absBeat - clipStartBeat).toFixed(4))),
                value: ev.value,
              });
              grouped.set(ev.cc, arr);
            });
            for (const [ccNum, newEvents] of grouped.entries()) {
              const existing = (targetClip?.ccEvents ?? []).filter(
                (e) =>
                  e.cc === ccNum &&
                  !(s.recordMode === 'replace' && targetClip && e.beat >= relMin && e.beat <= relMax),
              );
              cmds.push({
                type: 'SET_CC_EVENTS',
                clipId,
                cc: ccNum,
                events: [...existing, ...newEvents].sort((a, b) => a.beat - b.beat),
              });
            }
          }

          if (cmds.length > 0) {
            set((cur) => {
              let nextProj = cur.project;
              for (const cmd of cmds) {
                nextProj = applyCommand(nextProj, cmd, cur.soundLibrary);
              }
              return {
                past: [...cur.past.slice(-(MAX_UNDO_STEPS - 1)), structuredClone(cur.project)],
                future: [],
                project: nextProj,
                isDirty: true,
                selection: {
                  ...cur.selection,
                  trackId: track.id,
                  clipId,
                  noteIds: relNotes.map((n) => n.id),
                },
                selectedClipIds: [clipId],
                isRecording: false,
                countInBeatsRemaining: 0,
              };
            });
            return;
          }
        }
      }

      set({ isRecording: false, countInBeatsRemaining: 0 });
      return;
    }

    resetRecordingSession();
    if (s.hqPreviewPlaying) {
      audioEngine.stopRenderedPreview();
    }

    if (s.countInEnabled && !s.isPlaying) {
      const countBeats = Math.max(1, Math.round(getQuarterBeatsPerBar(s.project.meta.timeSignature)));
      set({ isRecording: true, countInBeatsRemaining: countBeats, hqPreviewPlaying: false, hqPreviewLoading: false });
      audioEngine.startWithCountIn(
        s.playheadBeat,
        (remainingBeats) => {
          if (get().isRecording) {
            set({ countInBeatsRemaining: remainingBeats });
          }
        },
        () => {
          const cur = get();
          if (!cur.isRecording) return;
          set({ countInBeatsRemaining: 0, isPlaying: true });
          audioEngine.start(cur.playheadBeat);
        },
      );
      return;
    }

    if (!s.isPlaying) {
      audioEngine.start(s.playheadBeat);
    }
    set({
      isRecording: true,
      isPlaying: true,
      countInBeatsRemaining: 0,
      hqPreviewPlaying: false,
      hqPreviewLoading: false,
    });
  },

  toggleCountIn: () => set((s) => ({ countInEnabled: !s.countInEnabled })),
  setRecordMode: (recordMode) => set({ recordMode }),
  setRecordQuantizeBeats: (recordQuantizeBeats) => set({ recordQuantizeBeats }),

  seekBeat: (beat) => {
    const safe = Math.max(0, beat);
    if (get().hqPreviewPlaying) {
      hqRequestSeq += 1;
      audioEngine.stopRenderedPreview();
      set({ hqPreviewPlaying: false, isPlaying: false });
    }
    audioEngine.setPlayheadBeat(safe);
    set({ playheadBeat: safe });
  },

  toggleMetronome: () => set((s) => ({ metronomeEnabled: !s.metronomeEnabled })),
  setMeters: (meters) => set({ meters }),
  setPlayheadBeat: (playheadBeat) => set({ playheadBeat }),

  clearHqPreviewError: () => set({ hqPreviewError: null }),

  toggleHqPreview: async () => {
    const s = get();
    if (s.hqPreviewPlaying) {
      hqRequestSeq += 1;
      audioEngine.stopRenderedPreview();
      set({ hqPreviewPlaying: false, isPlaying: false });
      return;
    }
    if (s.hqPreviewLoading) {
      hqRequestSeq += 1;
      set({ hqPreviewLoading: false });
      return;
    }
    if (!window.cadenceDesktop?.renderPreviewAudio) return;

    const mySeq = ++hqRequestSeq;
    if (s.isPlaying) {
      audioEngine.pause();
    }
    audioEngine.cancelCountIn();
    if (s.isRecording) {
      s.toggleRecording();
    }
    set({
      hqPreviewLoading: true,
      hqPreviewError: null,
      isPlaying: false,
      isRecording: false,
      countInBeatsRemaining: 0,
    });

    try {
      const cur = get();
      const activeProj = cur.previewingOriginal && cur.pendingDiff ? cur.pendingDiff.beforeProject : cur.project;
      const res = await window.cadenceDesktop.renderPreviewAudio({
        project: activeProj,
        soundLibrary: cur.soundLibrary,
        range: activeProj.loopEnabled ? 'loop' : 'full',
      });
      if (mySeq !== hqRequestSeq) return;
      if (!res.ok || !res.wavBase64) {
        set({ hqPreviewLoading: false, hqPreviewError: res.error ?? 'HQ preview render failed' });
        return;
      }
      set({ hqPreviewLoading: false, hqPreviewPlaying: true, isPlaying: true });
      await audioEngine.playRenderedPreview(
        res.wavBase64,
        res.startBeat ?? 0,
        res.durationSec ?? 8,
        activeProj.meta.bpm,
        () => {
          if (mySeq === hqRequestSeq) {
            set({ hqPreviewPlaying: false, isPlaying: false });
          }
        },
      );
    } catch (err) {
      if (mySeq === hqRequestSeq) {
        set({
          hqPreviewLoading: false,
          hqPreviewPlaying: false,
          isPlaying: false,
          hqPreviewError: err instanceof Error ? err.message : 'HQ preview failed',
        });
      }
    }
  },

  scanLocalSoundLibrary: async () => {
    if (!window.cadenceDesktop?.scanLocalRuntime) return;
    set({ libraryScanning: true });
    try {
      const res = await window.cadenceDesktop.scanLocalRuntime();
      set((s) => {
        const favMap = new Map(s.soundLibrary.map((item) => [item.id, item.favorite]));
        const scannedIds = new Set(res.items.map((item) => item.id));
        const referencedIds = new Set(s.project.tracks.map((t) => t.instrumentId));
        const keptExisting = s.soundLibrary.filter(
          (item) =>
            (item.source === 'builtin' || item.id.startsWith('inst_custom') || referencedIds.has(item.id)) &&
            !scannedIds.has(item.id),
        );
        const mergedScanned = res.items.map((item) => ({
          ...item,
          favorite: favMap.get(item.id) ?? item.favorite,
        }));
        return {
          runtimeStatus: res.status,
          libraryRoots: res.roots,
          soundLibrary: [...keptExisting, ...mergedScanned],
          libraryScanning: false,
        };
      });
    } catch {
      set({ libraryScanning: false });
    }
  },

  addLibraryRoot: async () => {
    if (!window.cadenceDesktop?.addLibraryRootDialog) return;
    const prevRoots = get().libraryRoots;
    const roots = await window.cadenceDesktop.addLibraryRootDialog();
    set({ libraryRoots: roots });
    if (roots.length !== prevRoots.length || roots.some((r, i) => r !== prevRoots[i])) {
      await get().scanLocalSoundLibrary();
    }
  },

  removeLibraryRoot: async (dirPath) => {
    if (!window.cadenceDesktop?.removeLibraryRoot) return;
    const roots = await window.cadenceDesktop.removeLibraryRoot(dirPath);
    set({ libraryRoots: roots });
    await get().scanLocalSoundLibrary();
  },

  importMidiFile: (bytes, fileName) => {
    const decoded = decodeSmfToProject(bytes, fileName, get().soundLibrary);
    void get().importProjectAsNew(decoded, { sourceLabel: fileName });
  },

  setMidiInputs: (midiInputs) => set({ midiInputs }),
  setSelectedMidiInputId: (selectedMidiInputId) => set({ selectedMidiInputId }),
  setMusicalTypingEnabled: (musicalTypingEnabled) => set({ musicalTypingEnabled }),
  setMusicalTypingOctave: (musicalTypingOctave) => set({ musicalTypingOctave }),

  handleLiveNoteOn: (pitch, velocity = 96) => {
    const s = get();
    const track =
      s.project.tracks.find((t) => t.armed) ??
      s.project.tracks.find((t) => t.id === s.selection.trackId) ??
      s.project.tracks[0];
    const sound = track ? s.soundLibrary.find((item) => item.id === track.instrumentId) : undefined;
    audioEngine.noteOn(pitch, velocity, sound, track, s.project.master.mono);
    set((cur) => ({
      liveActivePitches: cur.liveActivePitches.includes(pitch)
        ? cur.liveActivePitches
        : [...cur.liveActivePitches, pitch],
    }));
    if (s.isRecording && s.countInBeatsRemaining === 0) {
      const prev = recSession.activeNotes.get(pitch);
      if (prev) {
        recSession.recordedNotes.push({
          pitch,
          absStartBeat: prev.startBeat,
          durationBeats: computeRecordedNoteDuration(prev.startBeat, s.playheadBeat, s.project),
          velocity: prev.velocity,
        });
      }
      recSession.activeNotes.set(pitch, { startBeat: s.playheadBeat, velocity });
    }
  },

  handleLiveNoteOff: (pitch) => {
    audioEngine.noteOff(pitch);
    set((cur) => ({
      liveActivePitches: cur.liveActivePitches.filter((p) => p !== pitch),
    }));
    const s = get();
    if (s.isRecording && s.countInBeatsRemaining === 0) {
      const active = recSession.activeNotes.get(pitch);
      if (active) {
        recSession.activeNotes.delete(pitch);
        recSession.recordedNotes.push({
          pitch,
          absStartBeat: active.startBeat,
          durationBeats: computeRecordedNoteDuration(active.startBeat, s.playheadBeat, s.project),
          velocity: active.velocity,
        });
      }
    }
  },

  handleLiveCc: (cc, value) => {
    const s = get();
    if (s.isRecording && s.countInBeatsRemaining === 0) {
      recSession.recordedCcs.push({ cc, absBeat: s.playheadBeat, value });
    }
  },

  setActiveThread: (activeThreadId) => set({ activeThreadId }),

  createNewThread: () =>
    set((s) => {
      const id = nextId('thread');
      const now = Date.now();
      const newThread: AgentThread = {
        id,
        title: `Session ${s.threads.length + 1}`,
        createdAt: now,
        updatedAt: now,
        mode: 'agent',
        messages: [],
      };
      return {
        threads: [newThread, ...s.threads],
        activeThreadId: id,
      };
    }),

  deleteThread: (threadId) =>
    set((s) => {
      if (threadId === s.agentStatus?.threadId) return s;
      const target = s.threads.find((t) => t.id === threadId);
      if (!target) return s;
      if (s.threads.length <= 1) {
        const now = Date.now();
        return {
          threads: [
            {
              ...target,
              title: `${s.project.meta.name} — AI Producer`,
              updatedAt: now,
              messages: [],
            },
          ],
          activeThreadId: target.id,
        };
      }
      const nextThreads = s.threads.filter((t) => t.id !== threadId);
      const nextActiveId =
        s.activeThreadId === threadId ? nextThreads[0].id : s.activeThreadId;
      return {
        threads: nextThreads,
        activeThreadId: nextActiveId,
      };
    }),

  renameThread: (threadId, title) =>
    set((s) => {
      const trimmed = title.trim();
      if (!trimmed) return s;
      return {
        threads: s.threads.map((t) => (t.id === threadId ? { ...t, title: trimmed } : t)),
      };
    }),

  updateAiConfig: (patch) =>
    set((s) => {
      const next: AiModelConfig = { ...s.aiConfig, ...patch };
      if (patch.provider && patch.provider !== s.aiConfig.provider) {
        const providerDefaults: Record<ModelProvider, { baseUrl: string; modelId: string }> = {
          agy: { baseUrl: 'http://127.0.0.1:10808', modelId: 'auto' },
          openai: { baseUrl: 'https://api.openai.com/v1', modelId: 'gpt-5-codex' },
          anthropic: { baseUrl: 'https://api.anthropic.com/v1', modelId: 'claude-3-7-sonnet-latest' },
          gemini: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta', modelId: 'gemini-2.5-pro' },
          deepseek: { baseUrl: 'https://api.deepseek.com/v1', modelId: 'deepseek-chat' },
          custom: {
            baseUrl: s.aiConfig.baseUrl.startsWith('http://127.0.0.1:10808')
              ? 'https://api.openai.com/v1'
              : s.aiConfig.baseUrl,
            modelId: s.aiConfig.modelId === 'auto' ? 'gpt-4o-mini' : s.aiConfig.modelId,
          },
        };
        const defs = providerDefaults[patch.provider];
        if (patch.baseUrl === undefined) next.baseUrl = defs.baseUrl;
        if (patch.modelId === undefined) next.modelId = defs.modelId;
      }
      return { aiConfig: next };
    }),

  sendAgentPrompt: async (prompt, opts) => {
    const trimmed = prompt.trim();
    if (!trimmed || get().agentRunning) return;

    if (get().pendingDiff) {
      get().showCursorHud({ kind: 'action', label: '请先接受或还原当前 AI 修改', shortcut: '', color: '#f59e0b' });
      return;
    }

    const {
      activeProjectId,
      activeThreadId,
      threads,
      project,
      selection,
      pinnedTrackIds,
      soundLibrary,
      aiConfig,
      apiKeyStatus,
      inpaintingMask,
    } = get();
    const activeThread = threads.find((t) => t.id === activeThreadId) ?? threads[0];
    if (!activeThread) return;

    const effectiveMask = opts?.inpaintingMask !== undefined ? opts.inpaintingMask : inpaintingMask;
    const track = project.tracks.find((tr) => tr.id === selection.trackId);
    const clip = project.clips.find((c) => c.id === selection.clipId);
    const chips: string[] = [];
    if (track) chips.push(`@${track.name}${track.locked ? ' 🔒' : ''}`);
    pinnedTrackIds.forEach((tid) => {
      if (tid !== track?.id) {
        const ref = project.tracks.find((tr) => tr.id === tid);
        if (ref) chips.push(`@${ref.name}`);
      }
    });
    if (clip) chips.push(`@${clip.name} (Bars ${clip.startBar}-${clip.startBar + clip.lengthBars - 1})`);
    if (effectiveMask?.lockedPitches && effectiveMask.lockedPitches.length > 0) {
      chips.push(`🔒Pitches:[${effectiveMask.lockedPitches.join(',')}]`);
    }

    const userMsgId = nextId('msg');
    const assistantMsgId = nextId('msg');
    const now = Date.now();
    const controller = new AbortController();
    const run = { threadId: activeThread.id, messageId: assistantMsgId, controller };
    activeAgentRun = run;
    const priorThreadMessages = activeThread.messages;

    set((s) => ({
      agentRunning: true,
      agentStatus: {
        threadId: run.threadId,
        messageId: run.messageId,
        phase: 'thinking',
        label: 'Thinking · 正在构思音乐方案…',
        startedAt: now,
      },
      activePreviewTake: null,
      liveMacroPreviewProject: null,
      macroBaseProject: null,
      macroValues: { ...DEFAULT_MACRO_VALUES },
      threads: s.threads.map((t) =>
        t.id === activeThread.id
          ? {
              ...t,
              title: t.messages.length === 0 ? trimmed.slice(0, 28) : t.title,
              updatedAt: now,
              messages: [
                ...t.messages,
                {
                  id: userMsgId,
                  role: 'user',
                  content: trimmed,
                  timestamp: now,
                  contextChips: chips,
                },
                {
                  id: assistantMsgId,
                  role: 'assistant',
                  content: '',
                  timestamp: now + 1,
                  toolCalls: [],
                },
              ],
            }
          : t,
      ),
    }));

    const updateToolSteps = (toolCalls: ToolCallLog[]) => {
      if (activeAgentRun !== run) return;
      set((s) => ({
        threads: s.threads.map((t) =>
          t.id === activeThread.id
            ? {
                ...t,
                messages: t.messages.map((m) => (m.id === assistantMsgId ? { ...m, toolCalls } : m)),
              }
            : t,
        ),
      }));
    };

    const updateTextDelta = (content: string) => {
      if (activeAgentRun !== run) return;
      set((s) => ({
        threads: s.threads.map((t) =>
          t.id === activeThread.id
            ? {
                ...t,
                messages: t.messages.map((m) => (m.id === assistantMsgId ? { ...m, content } : m)),
              }
            : t,
        ),
      }));
    };

    let outcome: OrchestratorOutcome;
    try {
      const { runLlmAgentTurn } = await import('../engine/llmOrchestrator');
      if (activeAgentRun !== run) return;
      outcome = await runLlmAgentTurn({
        prompt: trimmed,
        mode: 'agent',
        threadId: run.threadId,
        threadHistory: priorThreadMessages,
        project,
        selection,
        inpaintingMask: effectiveMask,
        soundLibrary,
        aiConfig,
        hasStoredApiKey: Boolean(apiKeyStatus?.hasKey && apiKeyStatus.provider === aiConfig.provider),
        onModelFallback: () => {
          if (activeAgentRun !== run) return;
          set((s) => s.aiConfig.provider === 'agy' && s.aiConfig.modelId === aiConfig.modelId
            ? { aiConfig: { ...s.aiConfig, modelId: 'auto' } } : s);
        },
        signal: controller.signal,
        onStatusChange: (phase, label) => {
          if (activeAgentRun !== run) return;
          set((s) => {
            const status = s.agentStatus;
            if (!status || (status.phase === phase && status.label === label)) return s;
            return { agentStatus: { ...status, phase, label } };
          });
        },
        onTextDelta: updateTextDelta,
        onToolStep: updateToolSteps,
      });
    } catch (error) {
      if (activeAgentRun !== run) return;
      console.error('Agent run failed', error instanceof Error ? error.name : 'Unknown error');
      outcome = {
        replyText: 'Agent 执行失败，请重试。',
        technicalNote: '',
        toolCalls: [],
        fallbackNotices: [],
        signalFlowSummary: [],
      };
    }

    if (activeAgentRun !== run) return;
    activeAgentRun = null;

    set((s) => {
      const idle = { agentRunning: false, agentStatus: null };
      if (s.activeProjectId !== activeProjectId) return idle;
      const hasConflict = Boolean(outcome.pendingDiff) && (
        s.project !== project || s.pendingDiff !== null || s.activePreviewTake !== null ||
        s.liveMacroPreviewProject !== null
      );
      const proposal = hasConflict || outcome.aborted ? undefined : outcome.pendingDiff;
      const reply = hasConflict
        ? '运行期间工程已更改或切换了试听预览。本次修改已丢弃，请基于当前工程重试。'
        : outcome.replyText;

      const nextThreads = s.threads.map((t) =>
        t.id === run.threadId
          ? {
              ...t,
              updatedAt: Date.now(),
              messages: t.messages.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      content: outcome.aborted ? m.content || reply : reply,
                      technicalNote: hasConflict ? undefined : outcome.technicalNote,
                      fallbackNotices: outcome.fallbackNotices.length > 0 ? outcome.fallbackNotices : undefined,
                      signalFlowSummary: outcome.signalFlowSummary.length > 0 ? outcome.signalFlowSummary : undefined,
                      aborted: outcome.aborted,
                      toolCalls: outcome.toolCalls,
                      diffId: proposal?.id,
                      diffStatus: proposal ? ('pending' as const) : undefined,
                      diffSummary: proposal?.summary,
                    }
                  : m,
              ),
            }
          : t,
      );

      if (outcome.nextProject && proposal) {
        // Keep past[] clean until Accept; preview in-memory via PendingDiff
        return {
          ...idle,
          threads: nextThreads,
          project: outcome.nextProject,
          pendingDiff: proposal,
          previewingOriginal: false,
        };
      }

      return {
        ...idle,
        threads: nextThreads,
      };
    });
  },

  abortAgent: () => {
    const run = activeAgentRun;
    if (!run) return;
    activeAgentRun = null;
    run.controller.abort();
    set((s) => ({
      agentRunning: false,
      agentStatus: null,
      threads: s.threads.map((t) => {
        if (t.id !== run.threadId) return t;
        return {
          ...t,
          updatedAt: Date.now(),
          messages: t.messages.map((message) => message.id === run.messageId ? {
              ...message,
              content: message.content || '已中断本次 AI 执行。',
              technicalNote: '用户中止了执行。',
              aborted: true,
            } : message),
        };
      }),
    }));
  },

  setPreviewingOriginal: (previewingOriginal) => {
    audioEngine.crossfadeTake(10);
    set({ previewingOriginal });
  },

  acceptPendingDiff: () =>
    set((s) => {
      if (!s.pendingDiff) return s;
      const diff = s.pendingDiff;
      const diffId = diff.id;
      const summary = diff.summary;
      const beforeProj = diff.beforeProject;
      const afterProj = s.project;
      const { opId, opRecord } = buildAiOperationRecord({
        beforeProj,
        afterProj,
        diffId,
        summary,
        touchedHintClipIds: Object.keys(diff.noteDiffs),
        threads: s.threads,
        fallbackThreadId: s.activeThreadId,
      });

      return {
        pendingDiff: null,
        previewingOriginal: false,
        activePreviewTake: null,
        liveMacroPreviewProject: null,
        macroBaseProject: null,
        macroValues: { ...DEFAULT_MACRO_VALUES },
        past: [...s.past.slice(-(MAX_UNDO_STEPS - 1)), structuredClone(beforeProj)],
        future: [],
        isDirty: true,
        aiHistoryLedger: [opRecord, ...s.aiHistoryLedger.slice(0, 49)],
        checkpoints: [
          {
            id: nextId('chk'),
            label: `AI: ${summary.slice(0, 34)}`,
            timestamp: Date.now(),
            source: 'ai',
            snapshot: structuredClone(afterProj),
          },
          ...s.checkpoints,
        ],
        threads: s.threads.map((t) => ({
          ...t,
          messages: t.messages.map((m) =>
            m.diffId === diffId ? { ...m, diffStatus: 'accepted' as const, operationId: opId } : m,
          ),
        })),
      };
    }),

  revertPendingDiff: () =>
    set((s) => {
      if (!s.pendingDiff) return s;
      const diffId = s.pendingDiff.id;
      return {
        project: structuredClone(s.pendingDiff.beforeProject),
        pendingDiff: null,
        previewingOriginal: false,
        activePreviewTake: null,
        liveMacroPreviewProject: null,
        macroBaseProject: null,
        macroValues: { ...DEFAULT_MACRO_VALUES },
        threads: s.threads.map((t) => ({
          ...t,
          messages: t.messages.map((m) => (m.diffId === diffId ? { ...m, diffStatus: 'reverted' as const } : m)),
        })),
      };
    }),

  acceptClipDiff: (clipId) =>
    set((s) => {
      if (!s.pendingDiff) return s;
      const diffId = s.pendingDiff.id;
      const summary = s.pendingDiff.summary;
      const beforeSnap = s.pendingDiff.beforeProject;
      const { nextProject, nextDiff } = acceptClipInDiff(s.project, s.pendingDiff, clipId);
      if (nextDiff) {
        return {
          project: nextProject,
          pendingDiff: nextDiff,
          previewingOriginal: s.previewingOriginal,
        };
      }
      const { opId, opRecord } = buildAiOperationRecord({
        beforeProj: beforeSnap,
        afterProj: nextProject,
        diffId,
        summary,
        touchedHintClipIds: [clipId],
        threads: s.threads,
        fallbackThreadId: s.activeThreadId,
      });
      return {
        project: nextProject,
        pendingDiff: null,
        previewingOriginal: false,
        activePreviewTake: null,
        liveMacroPreviewProject: null,
        macroBaseProject: null,
        macroValues: { ...DEFAULT_MACRO_VALUES },
        past: [...s.past.slice(-(MAX_UNDO_STEPS - 1)), structuredClone(beforeSnap)],
        future: [],
        isDirty: true,
        aiHistoryLedger: [opRecord, ...s.aiHistoryLedger.slice(0, 49)],
        checkpoints: [
          {
            id: nextId('chk'),
            label: `AI: ${summary.slice(0, 34)}`,
            timestamp: Date.now(),
            source: 'ai',
            snapshot: structuredClone(nextProject),
          },
          ...s.checkpoints,
        ],
        threads: s.threads.map((t) => ({
          ...t,
          messages: t.messages.map((m) =>
            m.diffId === diffId ? { ...m, diffStatus: 'accepted' as const, operationId: opId } : m,
          ),
        })),
      };
    }),

  revertClipDiff: (clipId) =>
    set((s) => {
      if (!s.pendingDiff) return s;
      const diffId = s.pendingDiff.id;
      const summary = s.pendingDiff.summary;
      const beforeSnap = s.pendingDiff.beforeProject;
      const { nextProject, nextDiff } = revertClipInDiff(s.project, s.pendingDiff, clipId);
      if (nextDiff) {
        return {
          project: nextProject,
          pendingDiff: nextDiff,
          previewingOriginal: s.previewingOriginal,
        };
      }
      const beforeH = computeProjectEntityHashes(beforeSnap);
      const afterH = computeProjectEntityHashes(nextProject);
      const hasCommittedRemainder =
        beforeH.globalHash !== afterH.globalHash ||
        JSON.stringify(beforeH.clipHashes) !== JSON.stringify(afterH.clipHashes) ||
        JSON.stringify(beforeH.trackHashes) !== JSON.stringify(afterH.trackHashes);

      if (hasCommittedRemainder) {
        const { opId, opRecord } = buildAiOperationRecord({
          beforeProj: beforeSnap,
          afterProj: nextProject,
          diffId,
          summary,
          touchedHintClipIds: [],
          threads: s.threads,
          fallbackThreadId: s.activeThreadId,
        });
        return {
          project: nextProject,
          pendingDiff: null,
          previewingOriginal: false,
          activePreviewTake: null,
          liveMacroPreviewProject: null,
          macroBaseProject: null,
          macroValues: { ...DEFAULT_MACRO_VALUES },
          past: [...s.past.slice(-(MAX_UNDO_STEPS - 1)), structuredClone(beforeSnap)],
          future: [],
          isDirty: true,
          aiHistoryLedger: [opRecord, ...s.aiHistoryLedger.slice(0, 49)],
          threads: s.threads.map((t) => ({
            ...t,
            messages: t.messages.map((m) =>
              m.diffId === diffId ? { ...m, diffStatus: 'accepted' as const, operationId: opId } : m,
            ),
          })),
        };
      }

      return {
        project: nextProject,
        pendingDiff: null,
        previewingOriginal: false,
        activePreviewTake: null,
        liveMacroPreviewProject: null,
        macroBaseProject: null,
        macroValues: { ...DEFAULT_MACRO_VALUES },
        threads: s.threads.map((t) => ({
          ...t,
          messages: t.messages.map((m) => (m.diffId === diffId ? { ...m, diffStatus: 'reverted' as const } : m)),
        })),
      };
    }),

  // Phase 3 Actions
  setInlinePromptOpen: (inlinePromptOpen) => set({ inlinePromptOpen }),
  toggleInlinePrompt: () => set((s) => ({ inlinePromptOpen: !s.inlinePromptOpen })),
  setArrangerTrackVisible: (arrangerTrackVisible) => set({ arrangerTrackVisible }),
  toggleTrackAutomationExpanded: (trackId) =>
    set((s) => ({
      automationExpandedTrackIds: s.automationExpandedTrackIds.includes(trackId)
        ? s.automationExpandedTrackIds.filter((id) => id !== trackId)
        : [...s.automationExpandedTrackIds, trackId],
    })),
  setSelectedAutomationKey: (trackId, key) =>
    set((s) => ({
      selectedAutomationKeyByTrack: { ...s.selectedAutomationKeyByTrack, [trackId]: key },
    })),
  setDiagnosticsDrawerOpen: (diagnosticsDrawerOpen) => set({ diagnosticsDrawerOpen }),
  setInpaintingMask: (inpaintingMask) => set({ inpaintingMask }),
  toggleLockedPitchInMask: (pitch) =>
    set((s) => {
      const trackId = s.selection.trackId ?? s.project.tracks[0]?.id;
      if (!trackId) return s;
      const clip = s.project.clips.find((c) => c.id === s.selection.clipId);
      const startBar = s.selection.barRange?.[0] ?? clip?.startBar ?? 1;
      const endBarInclusive =
        s.selection.barRange?.[1] ?? (clip ? clip.startBar + clip.lengthBars - 1 : startBar + 3);
      const curMask: InpaintingMask = s.inpaintingMask ?? {
        trackId,
        startBar,
        endBarInclusive,
        lockedPitches: [],
      };
      const existing = curMask.lockedPitches ?? [];
      const nextPitches = existing.includes(pitch)
        ? existing.filter((p) => p !== pitch)
        : [...existing, pitch];
      return {
        inpaintingMask: {
          ...curMask,
          trackId,
          startBar,
          endBarInclusive,
          lockedPitches: nextPitches,
        },
      };
    }),

  previewSectionTake: (sectionId, takeId) => {
    const s = get();
    if (!takeId) {
      if (s.activePreviewTake) {
        audioEngine.crossfadeTake(10);
        set({ activePreviewTake: null });
      }
      return;
    }
    const sec = (s.project.sections ?? []).find((x) => x.id === sectionId);
    if (!sec || sec.status === 'locked') return;
    const previewProject = applyCommand(
      s.project,
      { type: 'SELECT_SECTION_TAKE', sectionId, takeId },
      s.soundLibrary,
    );
    audioEngine.crossfadeTake(10);
    set({
      activePreviewTake: { sectionId, takeId, previewProject },
      liveMacroPreviewProject: null,
      macroBaseProject: null,
      macroValues: { ...DEFAULT_MACRO_VALUES },
    });
  },

  applySectionTake: (sectionId, takeId) => {
    const cur = get();
    const sec = (cur.project.sections ?? []).find((x) => x.id === sectionId);
    if (!sec || sec.status === 'locked') return;
    audioEngine.crossfadeTake(10);
    set((s) => {
      const before = structuredClone(s.project);
      const nextProject = applyCommand(
        s.project,
        { type: 'SELECT_SECTION_TAKE', sectionId, takeId },
        s.soundLibrary,
      );
      return {
        project: nextProject,
        activePreviewTake: null,
        liveMacroPreviewProject: null,
        macroBaseProject: null,
        macroValues: { ...DEFAULT_MACRO_VALUES },
        past: [...s.past.slice(-(MAX_UNDO_STEPS - 1)), before],
        future: [],
        isDirty: true,
      };
    });
  },

  generateSectionTakesAction: (sectionId, prompt) => {
    const s = get();
    const res = executeAiTool(
      s.project,
      'generate_section_takes',
      { sectionId, prompt, applyFirstTake: false },
      s.soundLibrary,
    );
    if (res.blockedByLock || res.commands.length === 0) return;
    const before = structuredClone(s.project);
    let nextProj = s.project;
    for (const cmd of res.commands) {
      nextProj = applyCommand(nextProj, cmd, s.soundLibrary);
    }
    const sec = (nextProj.sections ?? []).find((x) => x.id === sectionId);
    const firstTake = sec?.takes[0];
    set({
      project: nextProj,
      past: [...s.past.slice(-(MAX_UNDO_STEPS - 1)), before],
      future: [],
      isDirty: true,
      liveMacroPreviewProject: null,
      macroBaseProject: null,
      macroValues: { ...DEFAULT_MACRO_VALUES },
      activePreviewTake: firstTake
        ? {
            sectionId,
            takeId: firstTake.id,
            previewProject: applyCommand(
              nextProj,
              { type: 'SELECT_SECTION_TAKE', sectionId, takeId: firstTake.id },
              s.soundLibrary,
            ),
          }
        : null,
    });
  },

  setMacroPreviewValues: (patch) =>
    set((s) => {
      const base = s.macroBaseProject ?? structuredClone(s.project);
      const nextValues = { ...s.macroValues, ...patch };
      const previewProj = applyMacrosToProject(base, nextValues, {
        trackIds: s.selection.trackId ? [s.selection.trackId] : undefined,
      });
      return {
        macroValues: nextValues,
        macroBaseProject: base,
        liveMacroPreviewProject: previewProj,
        activePreviewTake: null,
      };
    }),

  commitMacroValues: () =>
    set((s) => {
      if (!s.liveMacroPreviewProject || !s.macroBaseProject) return s;
      return {
        project: s.liveMacroPreviewProject,
        past: [...s.past.slice(-(MAX_UNDO_STEPS - 1)), structuredClone(s.macroBaseProject)],
        future: [],
        activePreviewTake: null,
        macroBaseProject: null,
        liveMacroPreviewProject: null,
        macroValues: { ...DEFAULT_MACRO_VALUES },
        isDirty: true,
      };
    }),

  resetMacroValues: () =>
    set({
      macroValues: { ...DEFAULT_MACRO_VALUES },
      macroBaseProject: null,
      liveMacroPreviewProject: null,
    }),

  requestRollbackAiOperation: (operationId) => {
    set({ rollbackConflictPrompt: null });
    const s = get();
    const op = s.aiHistoryLedger.find((r) => r.id === operationId);
    if (!op || op.rolledBack) return;

    const currentHashes = computeProjectEntityHashes(s.project);
    const conflictingClipNames: string[] = [];
    const conflictingTrackNames: string[] = [];
    const unconflictedClipIds: string[] = [];
    const unconflictedTrackIds: string[] = [];
    let unconflictedGlobal = false;

    for (const cid of op.touchedClipIds) {
      const expected = op.afterClipHashes[cid] ?? 'deleted';
      const actual = currentHashes.clipHashes[cid] ?? 'deleted';
      if (expected !== actual) {
        const c = s.project.clips.find((cl) => cl.id === cid) ?? op.beforeProject.clips.find((cl) => cl.id === cid);
        conflictingClipNames.push(c?.name ?? cid);
      } else {
        unconflictedClipIds.push(cid);
      }
    }

    for (const tid of op.touchedTrackIds) {
      const expected = op.afterTrackHashes[tid] ?? 'deleted';
      const actual = currentHashes.trackHashes[tid] ?? 'deleted';
      if (expected !== actual) {
        const t = s.project.tracks.find((tr) => tr.id === tid) ?? op.beforeProject.tracks.find((tr) => tr.id === tid);
        conflictingTrackNames.push(t?.name ?? tid);
      } else {
        unconflictedTrackIds.push(tid);
      }
    }

    if (op.globalChanged) {
      if (op.afterGlobalHash && currentHashes.globalHash !== op.afterGlobalHash) {
        conflictingTrackNames.push('工程全局设置/编曲段落/总线');
      } else {
        unconflictedGlobal = true;
      }
    }

    if (conflictingClipNames.length === 0 && conflictingTrackNames.length === 0) {
      get().confirmRollbackAiOperation(operationId, 'unconflicted_only');
      return;
    }

    set({
      rollbackConflictPrompt: {
        operationId,
        conflictingClipNames,
        conflictingTrackNames,
        unconflictedClipIds,
        unconflictedTrackIds,
        unconflictedGlobal,
      },
    });
  },

  confirmRollbackAiOperation: (operationId, strategy) =>
    set((s) => {
      if (strategy === 'cancel') {
        return { rollbackConflictPrompt: null };
      }
      const op = s.aiHistoryLedger.find((r) => r.id === operationId);
      if (!op) return { rollbackConflictPrompt: null };

      const clearPreviewOverlay = {
        pendingDiff: null,
        previewingOriginal: false,
        activePreviewTake: null,
        liveMacroPreviewProject: null,
        macroBaseProject: null,
        macroValues: { ...DEFAULT_MACRO_VALUES },
        rollbackConflictPrompt: null,
      };

      if (strategy === 'full_snapshot') {
        const nextProj = normalizeProject(structuredClone(op.beforeProject));
        const sanitized = sanitizeSelectionState(nextProj, s.selection, s.selectedClipIds);
        return {
          ...clearPreviewOverlay,
          project: nextProj,
          selection: sanitized.selection,
          selectedClipIds: sanitized.selectedClipIds,
          past: [...s.past.slice(-(MAX_UNDO_STEPS - 1)), structuredClone(s.project)],
          future: [],
          isDirty: true,
          aiHistoryLedger: s.aiHistoryLedger.map((r) => (r.id === operationId ? { ...r, rolledBack: true } : r)),
          threads: s.threads.map((t) => ({
            ...t,
            messages: t.messages.map((m) =>
              m.operationId === operationId ? { ...m, diffStatus: 'reverted' as const } : m,
            ),
          })),
        };
      }

      // Selective unconflicted rollback: preserve user's manual edits on conflicted tracks/clips
      const conflictPrompt =
        s.rollbackConflictPrompt?.operationId === operationId ? s.rollbackConflictPrompt : null;
      const safeClipIds = new Set(conflictPrompt ? conflictPrompt.unconflictedClipIds : op.touchedClipIds);
      const safeTrackIds = new Set(conflictPrompt ? conflictPrompt.unconflictedTrackIds : op.touchedTrackIds);
      const restoreGlobal = conflictPrompt ? Boolean(conflictPrompt.unconflictedGlobal) : Boolean(op.globalChanged);
      const nextProj = structuredClone(s.project);

      if (restoreGlobal) {
        nextProj.meta = structuredClone(op.beforeProject.meta);
        nextProj.master = structuredClone(op.beforeProject.master);
        nextProj.returnBuses = structuredClone(op.beforeProject.returnBuses);
        nextProj.sections = structuredClone(op.beforeProject.sections ?? []);
        nextProj.automationLanes = structuredClone(op.beforeProject.automationLanes ?? []);
        nextProj.chordTrack = structuredClone(op.beforeProject.chordTrack);
        nextProj.markers = structuredClone(op.beforeProject.markers);
      }

      // Apply clip rollbacks first so surviving conflicted clips prevent deleting their host track
      for (const cid of safeClipIds) {
        const prevClip = op.beforeProject.clips.find((c) => c.id === cid);
        const curIdx = nextProj.clips.findIndex((c) => c.id === cid);
        if (prevClip && curIdx !== -1) {
          nextProj.clips[curIdx] = structuredClone(prevClip);
        } else if (prevClip && curIdx === -1) {
          nextProj.clips.push(structuredClone(prevClip));
        } else if (!prevClip && curIdx !== -1) {
          nextProj.clips.splice(curIdx, 1);
        }
      }

      for (const tid of safeTrackIds) {
        const prevTrack = op.beforeProject.tracks.find((t) => t.id === tid);
        const curIdx = nextProj.tracks.findIndex((t) => t.id === tid);
        if (prevTrack && curIdx !== -1) {
          nextProj.tracks[curIdx] = structuredClone(prevTrack);
        } else if (prevTrack && curIdx === -1) {
          nextProj.tracks.push(structuredClone(prevTrack));
        } else if (!prevTrack && curIdx !== -1) {
          const hasSurvivingClips = nextProj.clips.some((c) => c.trackId === tid);
          if (!hasSurvivingClips) {
            nextProj.tracks.splice(curIdx, 1);
          }
        }
      }

      const survivingTrackIds = new Set(nextProj.tracks.map((t) => t.id));
      for (const tr of nextProj.tracks) {
        for (const fx of tr.fxChain) {
          if (fx.sidechainSourceTrackId && !survivingTrackIds.has(fx.sidechainSourceTrackId)) {
            fx.sidechainSourceTrackId = null;
          }
        }
      }

      const normalizedNext = normalizeProject(nextProj);
      const sanitized = sanitizeSelectionState(normalizedNext, s.selection, s.selectedClipIds);

      return {
        ...clearPreviewOverlay,
        project: normalizedNext,
        selection: sanitized.selection,
        selectedClipIds: sanitized.selectedClipIds,
        past: [...s.past.slice(-(MAX_UNDO_STEPS - 1)), structuredClone(s.project)],
        future: [],
        isDirty: true,
        aiHistoryLedger: s.aiHistoryLedger.map((r) => (r.id === operationId ? { ...r, rolledBack: true } : r)),
        threads: s.threads.map((t) => ({
          ...t,
          messages: t.messages.map((m) =>
            m.operationId === operationId ? { ...m, diffStatus: 'reverted' as const } : m,
          ),
        })),
      };
    }),

  runMixDiagnostics: async () => {
    const s = get();
    set({ diagnosticsLoading: true });
    try {
      if (window.cadenceDesktop?.analyzeAudioProject) {
        const res = await window.cadenceDesktop.analyzeAudioProject({
          project: s.project,
          soundLibrary: s.soundLibrary,
          range: s.project.loopEnabled ? 'loop' : 'full',
        });
        if (res.ok) {
          set({
            diagnostics: res.issues,
            diagnosticsMetrics: res.metrics ?? null,
            diagnosticsLoading: false,
          });
          return;
        }
      }
      const heuristic = runHeuristicMixDiagnostics(s.project);
      set({ diagnostics: heuristic, diagnosticsMetrics: null, diagnosticsLoading: false });
    } catch {
      const heuristic = runHeuristicMixDiagnostics(get().project);
      set({ diagnostics: heuristic, diagnosticsMetrics: null, diagnosticsLoading: false });
    }
  },

  applyDiagnosticFix: (issueId) => {
    if (get().pendingDiff) {
      get().acceptPendingDiff();
    }
    const s = get();
    const issue = s.diagnostics.find((d) => d.id === issueId);
    if (!issue || issue.suggestedTools.length === 0) return;
    const cmds: DawCommand[] = [];
    for (const toolCall of issue.suggestedTools) {
      const res = executeAiTool(s.project, toolCall.name, toolCall.args, s.soundLibrary);
      if (!res.blockedByLock) cmds.push(...res.commands);
    }
    if (cmds.length === 0) return;
    const { nextProject, diff } = applyCommandsTransaction(
      s.project,
      cmds,
      s.activeThreadId,
      `Fix: ${issue.title}`,
      s.soundLibrary,
    );
    set({
      project: nextProject,
      pendingDiff: diff,
      previewingOriginal: false,
      activePreviewTake: null,
      liveMacroPreviewProject: null,
      macroBaseProject: null,
      macroValues: { ...DEFAULT_MACRO_VALUES },
    });
  },

  analyzeReferenceAudioFile: async () => {
    if (!window.cadenceDesktop?.openAudioFileDialog || !window.cadenceDesktop.analyzeReferenceAudio) return;
    const picked = await window.cadenceDesktop.openAudioFileDialog();
    if (!picked) return;
    set({ diagnosticsLoading: true });
    try {
      const res = await window.cadenceDesktop.analyzeReferenceAudio({ filePath: picked.path });
      if (res.ok && res.profile) {
        get().dispatchCommand({ type: 'SET_REFERENCE_PROFILE', profile: res.profile });
      }
    } finally {
      set({ diagnosticsLoading: false });
    }
  },

  transcribeAudioToTrack: async () => {
    if (!window.cadenceDesktop?.openAudioFileDialog || !window.cadenceDesktop.transcribeAudioToMidi) return;
    const picked = await window.cadenceDesktop.openAudioFileDialog();
    if (!picked) return;
    const s = get();
    set({ diagnosticsLoading: true });
    try {
      const res = await window.cadenceDesktop.transcribeAudioToMidi({
        filePath: picked.path,
        bpm: s.project.meta.bpm,
        keyRoot: s.project.meta.keyRoot,
        scale: s.project.meta.scale,
      });
      if (res.ok && res.notes && res.notes.length > 0) {
        const trackId = nextId('trk');
        const clipId = nextId('clip');
        const beatsPerBar = getQuarterBeatsPerBar(s.project.meta.timeSignature);
        const maxBeat = Math.max(...res.notes.map((n) => n.startBeat + n.durationBeats));
        const lengthBars = Math.max(1, Math.ceil(maxBeat / beatsPerBar));
        const before = structuredClone(s.project);
        let nextProj = applyCommand(
          s.project,
          {
            type: 'CREATE_TRACK',
            track: {
              id: trackId,
              name: `AMT · ${picked.name.slice(0, 14)}`,
              trackType: 'midi',
              color: '#2dd4bf',
              instrumentId: 'inst_rhodes_mk1',
            },
          },
          s.soundLibrary,
        );
        nextProj = applyCommand(
          nextProj,
          {
            type: 'CREATE_CLIP',
            clip: {
              id: clipId,
              trackId,
              name: picked.name.replace(/\.[^.]+$/, ''),
              startBar: 1,
              lengthBars,
              notes: res.notes,
            },
          },
          s.soundLibrary,
        );
        set({
          project: nextProj,
          past: [...s.past.slice(-(MAX_UNDO_STEPS - 1)), before],
          future: [],
          isDirty: true,
          selection: { trackId, clipId, barRange: [1, lengthBars], noteIds: [] },
          selectedClipIds: [clipId],
        });
      }
    } finally {
      set({ diagnosticsLoading: false });
    }
  },

  refreshMcpStatus: async () => {
    if (!window.cadenceDesktop?.getMcpServerStatus) return;
    const mcpStatus = await window.cadenceDesktop.getMcpServerStatus();
    set({ mcpStatus });
  },

  toggleMcpServer: async (enabled, port) => {
    const cur = get();
    const targetPort = port ?? cur.aiConfig.mcpPort;
    set((s) => ({ aiConfig: { ...s.aiConfig, mcpEnabled: enabled, mcpPort: targetPort } }));
    if (!window.cadenceDesktop?.setMcpServerEnabled) return;
    const mcpStatus = await window.cadenceDesktop.setMcpServerEnabled({
      enabled,
      port: targetPort,
      tools: AI_TOOL_REGISTRY,
    });
    set({ mcpStatus });
  },

  refreshAgyInfo: async () => {
    const { aiConfig } = get();
    const proxyUrl = aiConfig.provider === 'agy' ? aiConfig.baseUrl : 'http://127.0.0.1:10808';
    try {
      if (window.cadenceDesktop?.getAgyStatus && window.cadenceDesktop?.listAgyModels) {
        const [agyStatus, agyModels] = await Promise.all([
          window.cadenceDesktop.getAgyStatus(proxyUrl),
          window.cadenceDesktop.listAgyModels(proxyUrl),
        ]);
        set({
          agyStatus,
          agyModels: agyModels.length > 0 ? agyModels : [{ id: 'auto', label: 'Auto (AGY 托管选择)' }],
        });
        return;
      }
      if (typeof window !== 'undefined') {
        const qs = proxyUrl ? `?proxy=${encodeURIComponent(proxyUrl)}` : '';
        const [statusRes, modelsRes] = await Promise.all([
          fetch(`/__cadence_agy/status${qs}`),
          fetch(`/__cadence_agy/models${qs}`),
        ]);
        if (statusRes.ok) {
          const agyStatus = (await statusRes.json()) as AgyStatus;
          set({ agyStatus });
        }
        if (modelsRes.ok) {
          const agyModels = (await modelsRes.json()) as AgyModelOption[];
          if (Array.isArray(agyModels) && agyModels.length > 0) {
            set({ agyModels });
          }
        }
      }
    } catch {
      // Ignore transient probe errors when Vite bridge is absent
    }
  },

  registerCadenceMcpInAgy: async () => {
    const port = get().aiConfig.mcpPort || 3842;
    try {
      let result: { ok: boolean; message: string; mcpRegistered: boolean };
      if (window.cadenceDesktop?.registerAgyMcp) {
        result = await window.cadenceDesktop.registerAgyMcp(port);
      } else {
        const res = await fetch('/__cadence_agy/register-mcp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ port }),
        });
        result = (await res.json()) as { ok: boolean; message: string; mcpRegistered: boolean };
      }
      await get().refreshAgyInfo();
      return result;
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : String(err),
        mcpRegistered: false,
      };
    }
  },

  refreshApiKeyStatus: async () => {
    if (!window.cadenceDesktop?.getApiKeyStatus) return;
    const status = await window.cadenceDesktop.getApiKeyStatus(get().aiConfig.provider);
    set({ apiKeyStatus: status });
  },

  saveProviderApiKey: async (apiKey) => {
    if (!window.cadenceDesktop?.saveApiKey) return null;
    const status = await window.cadenceDesktop.saveApiKey(get().aiConfig.provider, apiKey);
    set((s) => ({
      apiKeyStatus: status,
      aiConfig: { ...s.aiConfig, apiKey: '' },
    }));
    return status;
  },

  clearProviderApiKey: async () => {
    if (!window.cadenceDesktop?.clearApiKey) return;
    const status = await window.cadenceDesktop.clearApiKey(get().aiConfig.provider);
    set((s) => ({
      apiKeyStatus: status,
      aiConfig: { ...s.aiConfig, apiKey: '' },
    }));
  },
}));

if (typeof window !== 'undefined') {
  let autosaveTimer: number | null = null;
  const initState = useDawStore.getState();
  let lastSavedProjRef = initState.project;
  let lastSavedThreadsRef = initState.threads;
  let lastSavedActiveThreadId = initState.activeThreadId;
  let lastSavedCheckpointsRef = initState.checkpoints;
  let lastSavedLedgerRef = initState.aiHistoryLedger;
  let lastActiveProjectId = initState.activeProjectId;

  useDawStore.subscribe((state) => {
    if (state.activeProjectId !== lastActiveProjectId) {
      lastActiveProjectId = state.activeProjectId;
      lastSavedProjRef = state.project;
      lastSavedThreadsRef = state.threads;
      lastSavedActiveThreadId = state.activeThreadId;
      lastSavedCheckpointsRef = state.checkpoints;
      lastSavedLedgerRef = state.aiHistoryLedger;
      return;
    }

    const projectChanged = state.isDirty && state.project !== lastSavedProjRef;
    const workspaceMetaChanged =
      !state.agentRunning &&
      (state.threads !== lastSavedThreadsRef ||
        state.activeThreadId !== lastSavedActiveThreadId ||
        state.checkpoints !== lastSavedCheckpointsRef ||
        state.aiHistoryLedger !== lastSavedLedgerRef);

    if (!projectChanged && !workspaceMetaChanged) return;

    lastSavedProjRef = state.project;
    if (!state.agentRunning) {
      lastSavedThreadsRef = state.threads;
      lastSavedActiveThreadId = state.activeThreadId;
      lastSavedCheckpointsRef = state.checkpoints;
      lastSavedLedgerRef = state.aiHistoryLedger;
    }

    if (autosaveTimer !== null) {
      window.clearTimeout(autosaveTimer);
    }
    autosaveTimer = window.setTimeout(() => {
      autosaveTimer = null;
      const cur = useDawStore.getState();
      if (cur.agentRunning) return;
      const ws = buildWorkspaceFromState(cur);
      void persistWorkspaceToAll(ws, cur.projectCatalog).then(({ isSaved }) => {
        if (!isSaved) return;
        useDawStore.setState((state) => {
          if (state.activeProjectId !== ws.id) return state;
          return {
            hasAutosave: true,
            projectCatalog: upsertCatalogSummary(state.projectCatalog, buildProjectSummary(ws)),
          };
        });
      });
    }, 1200);
  });
}
