import { buildFxInstance, createDemoProject, createInitialCheckpoints, nextId } from '../data/demoProject';
import { normalizeProject } from '../engine/commandBus';
import type { AgentThread, AiOperationRecord } from '../types/agent';
import type { Checkpoint, Project, SelectionContext } from '../types/daw';
import type {
  CadenceExportBundle,
  CadenceWorkspace,
  CreateProjectOptions,
  ProjectSummary,
} from '../types/project';

function migrateThreadsToAgent(threads: AgentThread[]): AgentThread[] {
  return threads.map((thread) => thread.mode === 'agent' ? thread : { ...thread, mode: 'agent' });
}

export function createProjectScopedThreads(songName: string): {
  threads: AgentThread[];
  activeThreadId: string;
} {
  const now = Date.now();
  const id = nextId('thread');
  const cleanName = songName.trim() || 'Untitled Song';
  return {
    activeThreadId: id,
    threads: [
      {
        id,
        title: `${cleanName} — AI Producer`,
        createdAt: now,
        updatedAt: now,
        mode: 'agent',
        messages: [],
      },
    ],
  };
}

export function buildDefaultSelectionForProject(project: Project): {
  selection: SelectionContext;
  selectedClipIds: string[];
} {
  const firstTrack = project.tracks[0];
  const firstClip =
    project.clips.find((c) => c.trackId === firstTrack?.id) ?? project.clips[0];
  return {
    selection: {
      trackId: firstTrack?.id ?? null,
      clipId: firstClip?.id ?? null,
      barRange: firstClip
        ? [firstClip.startBar, firstClip.startBar + firstClip.lengthBars - 1]
        : null,
      noteIds: [],
    },
    selectedClipIds: firstClip ? [firstClip.id] : [],
  };
}

export function normalizeIncomingProject(incoming: Project): Project {
  const demoFallback = createDemoProject();
  return normalizeProject({
    ...demoFallback,
    ...incoming,
    meta: { ...demoFallback.meta, ...incoming.meta },
    master: incoming.master ?? demoFallback.master,
    returnBuses: incoming.returnBuses ?? demoFallback.returnBuses,
    chordTrack: incoming.chordTrack ?? [],
    tracks: (incoming.tracks ?? demoFallback.tracks).map((t) => ({
      ...t,
      locked: t.locked ?? false,
    })),
    clips: incoming.clips ?? [],
    sections: incoming.sections ?? [],
    automationLanes: incoming.automationLanes ?? [],
    referenceProfile: incoming.referenceProfile ?? null,
  });
}

export function createNewSongProject(opts: CreateProjectOptions): Project {
  const template = opts.template ?? 'empty';
  const name = opts.name.trim() || 'Untitled Song';
  const bpm = Math.max(30, Math.min(260, Number(opts.bpm) || 120));
  const timeSignature: [number, number] = opts.timeSignature ?? [4, 4];
  const keyRoot = opts.keyRoot ?? 'C';
  const scale = opts.scale ?? 'Minor';
  const totalBars = Math.max(4, Math.min(256, Math.round(Number(opts.totalBars) || 32)));
  const projectId = nextId('proj');

  if (template === 'demo') {
    const demo = createDemoProject();
    return normalizeProject({
      ...demo,
      meta: {
        ...demo.meta,
        id: projectId,
        name,
        bpm,
        timeSignature,
        keyRoot,
        scale,
        totalBars: Math.max(totalBars, 16),
        ...(opts.productionContext ? { productionContext: opts.productionContext } : {}),
      },
    });
  }

  const baseBuses = {
    returnBuses: [
      {
        id: 'ret_reverb',
        name: 'Return A · Reverb',
        color: '#38bdf8',
        volumeDb: -4.0,
        pan: 0,
        mute: false,
        fxChain: [buildFxInstance('fx_reverb', 'Lush Rhodes Plate', 100)],
      },
      {
        id: 'ret_delay',
        name: 'Return B · Delay',
        color: '#c084fc',
        volumeDb: -6.0,
        pan: 0,
        mute: false,
        fxChain: [buildFxInstance('fx_delay', 'Dotted 8th Bounce', 100)],
      },
    ],
    master: {
      volumeDb: 0,
      mono: false,
      fxChain: [
        buildFxInstance('fx_comp', 'Gentle Glue', 65),
        buildFxInstance('fx_limiter', 'Mastering Safe', 100),
      ],
    },
  };

  if (template === 'starter') {
    const tKeys = nextId('trk');
    const tBass = nextId('trk');
    const tDrums = nextId('trk');
    const tLead = nextId('trk');
    return normalizeProject({
      meta: {
        id: projectId,
        name,
        bpm,
        timeSignature,
        keyRoot,
        scale,
        totalBars,
        ppq: 480,
        ...(opts.productionContext ? { productionContext: opts.productionContext } : {}),
      },
      loopEnabled: true,
      loopRange: [1, Math.min(8, totalBars)],
      markers: [{ id: nextId('mk'), bar: 1, label: 'Intro', color: '#64748b' }],
      chordTrack: [],
      tracks: [
        {
          id: tKeys,
          name: 'Electric Piano',
          type: 'midi',
          color: '#60a5fa',
          instrumentId: 'inst_rhodes_mk1',
          instrumentMacros: { tone: 58, attack: 4, release: 46, width: 34 },
          fxChain: [buildFxInstance('fx_eq', 'Clean Vocal / Keys', 100)],
          volumeDb: -2.4,
          pan: -6,
          mute: false,
          solo: false,
          armed: true,
          locked: false,
          sendReverb: 22,
          sendDelay: 8,
        },
        {
          id: tBass,
          name: 'Sub Bass',
          type: 'midi',
          color: '#34d399',
          instrumentId: 'inst_analog_sub',
          instrumentMacros: { cutoff: 46, resonance: 16, attack: 4, release: 28 },
          fxChain: [buildFxInstance('fx_eq', 'Sub Tightener', 100)],
          volumeDb: -3.0,
          pan: 0,
          mute: false,
          solo: false,
          armed: false,
          locked: false,
          sendReverb: 0,
          sendDelay: 0,
        },
        {
          id: tDrums,
          name: 'Drums',
          type: 'drums',
          color: '#f59e0b',
          instrumentId: 'inst_boom_bap_kit',
          instrumentMacros: { punch: 64, tone: 48, decay: 55, room: 20 },
          fxChain: [buildFxInstance('fx_comp', 'Drum Punch', 75)],
          volumeDb: -1.6,
          pan: 0,
          mute: false,
          solo: false,
          armed: false,
          locked: false,
          sendReverb: 12,
          sendDelay: 0,
        },
        {
          id: tLead,
          name: 'Lead Pluck',
          type: 'midi',
          color: '#a78bfa',
          instrumentId: 'inst_sine_pluck',
          instrumentMacros: { cutoff: 70, resonance: 18, attack: 2, release: 42 },
          fxChain: [],
          volumeDb: -5.0,
          pan: 14,
          mute: false,
          solo: false,
          armed: false,
          locked: false,
          sendReverb: 26,
          sendDelay: 22,
        },
      ],
      ...baseBuses,
      clips: [],
      sections: [],
      automationLanes: [],
      referenceProfile: null,
    });
  }

  // 'empty' template: completely blank project waiting for user prompt or manual tracks
  return normalizeProject({
    meta: {
      id: projectId,
      name,
      bpm,
      timeSignature,
      keyRoot,
      scale,
      totalBars,
      ppq: 480,
      ...(opts.productionContext ? { productionContext: opts.productionContext } : {}),
    },
    loopEnabled: false,
    loopRange: [1, Math.min(8, totalBars)],
    markers: [],
    chordTrack: [],
    tracks: [],
    ...baseBuses,
    clips: [],
    sections: [],
    automationLanes: [],
    referenceProfile: null,
  });
}

export function createWorkspaceFromProject(
  incomingProject: Project,
  opts?: {
    id?: string;
    threads?: AgentThread[];
    activeThreadId?: string;
    checkpoints?: Checkpoint[];
    aiHistoryLedger?: AiOperationRecord[];
    pinnedTrackIds?: string[];
    selection?: SelectionContext;
    selectedClipIds?: string[];
    selectedBusId?: string | null;
    playheadBeat?: number;
    createdAt?: number;
    updatedAt?: number;
    lastOpenedAt?: number;
  },
): CadenceWorkspace {
  const now = Date.now();
  const normalized = normalizeIncomingProject(incomingProject);
  const projectId = (opts?.id ?? normalized.meta.id ?? '').trim() || nextId('proj');
  const project: Project = {
    ...normalized,
    meta: {
      ...normalized.meta,
      id: projectId,
    },
  };

  const defaultThreads = createProjectScopedThreads(project.meta.name);
  const threads =
    opts?.threads && opts.threads.length > 0 ? migrateThreadsToAgent(structuredClone(opts.threads)) : defaultThreads.threads;
  const activeThreadId =
    opts?.activeThreadId && threads.some((t) => t.id === opts.activeThreadId)
      ? opts.activeThreadId
      : threads[0].id;

  const defaultSel = buildDefaultSelectionForProject(project);
  const checkpoints =
    opts?.checkpoints !== undefined
      ? structuredClone(opts.checkpoints)
      : project.tracks.length > 0
        ? createInitialCheckpoints(project)
        : [];

  return {
    version: 1,
    id: projectId,
    createdAt: opts?.createdAt ?? now,
    updatedAt: opts?.updatedAt ?? now,
    lastOpenedAt: opts?.lastOpenedAt ?? now,
    project,
    threads,
    activeThreadId,
    checkpoints,
    aiHistoryLedger: opts?.aiHistoryLedger ? structuredClone(opts.aiHistoryLedger) : [],
    pinnedTrackIds: opts?.pinnedTrackIds ? [...opts.pinnedTrackIds] : [],
    selection: opts?.selection ? structuredClone(opts.selection) : defaultSel.selection,
    selectedClipIds: opts?.selectedClipIds ? [...opts.selectedClipIds] : defaultSel.selectedClipIds,
    selectedBusId: opts?.selectedBusId ?? null,
    playheadBeat: opts?.playheadBeat ?? 0,
  };
}

export function sanitizeWorkspace(raw: CadenceWorkspace): CadenceWorkspace {
  const normalized = normalizeIncomingProject(raw.project);
  const id = (raw.id || normalized.meta.id || nextId('proj')).trim();
  const project: Project = {
    ...normalized,
    meta: { ...normalized.meta, id },
  };
  const fallbackThreads = createProjectScopedThreads(project.meta.name);
  const threads =
    Array.isArray(raw.threads) && raw.threads.length > 0
      ? migrateThreadsToAgent(raw.threads)
      : fallbackThreads.threads;
  const activeThreadId = threads.some((t) => t.id === raw.activeThreadId)
    ? raw.activeThreadId
    : threads[0].id;

  const trackIds = new Set(project.tracks.map((t) => t.id));
  const clipIds = new Set(project.clips.map((c) => c.id));
  const defaultSel = buildDefaultSelectionForProject(project);
  const selTrackId =
    raw.selection?.trackId && trackIds.has(raw.selection.trackId)
      ? raw.selection.trackId
      : defaultSel.selection.trackId;
  const selClipId =
    raw.selection?.clipId && clipIds.has(raw.selection.clipId)
      ? raw.selection.clipId
      : defaultSel.selection.clipId;

  return {
    version: 1,
    id,
    createdAt: Number(raw.createdAt) || Date.now(),
    updatedAt: Number(raw.updatedAt) || Date.now(),
    lastOpenedAt: Number(raw.lastOpenedAt) || Date.now(),
    project,
    threads,
    activeThreadId,
    checkpoints: Array.isArray(raw.checkpoints) ? raw.checkpoints : [],
    aiHistoryLedger: Array.isArray(raw.aiHistoryLedger) ? raw.aiHistoryLedger : [],
    pinnedTrackIds: Array.isArray(raw.pinnedTrackIds)
      ? raw.pinnedTrackIds.filter((tid) => trackIds.has(tid))
      : [],
    selection: {
      trackId: selTrackId,
      clipId: selClipId,
      barRange: raw.selection?.barRange ?? defaultSel.selection.barRange,
      noteIds: Array.isArray(raw.selection?.noteIds) ? raw.selection.noteIds : [],
    },
    selectedClipIds: Array.isArray(raw.selectedClipIds)
      ? raw.selectedClipIds.filter((cid) => clipIds.has(cid))
      : defaultSel.selectedClipIds,
    selectedBusId: raw.selectedBusId ?? null,
    playheadBeat: typeof raw.playheadBeat === 'number' && Number.isFinite(raw.playheadBeat) ? raw.playheadBeat : 0,
  };
}

export function buildProjectSummary(ws: CadenceWorkspace): ProjectSummary {
  const messageCount = ws.threads.reduce((acc, t) => acc + t.messages.length, 0);
  return {
    id: ws.id,
    name: ws.project.meta.name,
    bpm: ws.project.meta.bpm,
    timeSignature: ws.project.meta.timeSignature,
    keyRoot: ws.project.meta.keyRoot,
    scale: ws.project.meta.scale,
    totalBars: ws.project.meta.totalBars,
    trackCount: ws.project.tracks.length,
    clipCount: ws.project.clips.length,
    threadCount: ws.threads.length,
    messageCount,
    createdAt: ws.createdAt,
    updatedAt: ws.updatedAt,
    lastOpenedAt: ws.lastOpenedAt,
  };
}

export function buildExportBundleJson(ws: CadenceWorkspace): string {
  const bundle: CadenceExportBundle = {
    ...ws.project,
    _cadenceWorkspace: {
      version: 1,
      threads: ws.threads,
      activeThreadId: ws.activeThreadId,
      checkpoints: ws.checkpoints,
      aiHistoryLedger: ws.aiHistoryLedger,
    },
  };
  return JSON.stringify(bundle, null, 2);
}

export function parseImportedProjectJson(raw: unknown): {
  project: Project;
  importedWorkspace?: Partial<CadenceWorkspace>;
} | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  // Support either { project, threads, ... } workspace file or Project / CadenceExportBundle
  if (obj.project && typeof obj.project === 'object' && Array.isArray(obj.threads)) {
    const ws = obj as unknown as CadenceWorkspace;
    if (!ws.project?.meta || !Array.isArray(ws.project.tracks)) return null;
    return {
      project: normalizeIncomingProject(ws.project),
      importedWorkspace: {
        threads: ws.threads,
        activeThreadId: ws.activeThreadId,
        checkpoints: ws.checkpoints,
        aiHistoryLedger: ws.aiHistoryLedger,
      },
    };
  }

  const maybeBundle = obj as unknown as CadenceExportBundle;
  if (!maybeBundle.meta || !Array.isArray(maybeBundle.tracks)) return null;
  const { _cadenceWorkspace, ...projectOnly } = maybeBundle;
  return {
    project: normalizeIncomingProject(projectOnly),
    importedWorkspace: _cadenceWorkspace
      ? {
          threads: Array.isArray(_cadenceWorkspace.threads) ? _cadenceWorkspace.threads : undefined,
          activeThreadId: _cadenceWorkspace.activeThreadId,
          checkpoints: Array.isArray(_cadenceWorkspace.checkpoints) ? _cadenceWorkspace.checkpoints : undefined,
          aiHistoryLedger: Array.isArray(_cadenceWorkspace.aiHistoryLedger)
            ? _cadenceWorkspace.aiHistoryLedger
            : undefined,
        }
      : undefined,
  };
}
