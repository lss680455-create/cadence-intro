import type { DawCommand } from '../types/commands';
import type {
  ArrangerSection,
  AutomationLane,
  MidiClip,
  MidiNote,
  NoteDiffEntry,
  PendingDiff,
  Project,
  SectionMarker,
  TrackFxInstance,
} from '../types/daw';
import { FX_CHAIN_PRESETS, FX_LIBRARY } from '../data/fxLibrary';
import { INITIAL_SOUND_LIBRARY } from '../data/soundLibrary';
import { buildFxInstance, nextId } from '../data/demoProject';
import { getQuarterBeatsPerBar } from '../utils/musicTheory';
import { enforceAudioSafetyGuardrails, enforceMidiGuardrails, guardProjectClips } from './guardrails';
import { applyExpressivePerformance, inferExpressionRole } from './musicSkillExpression';

export const MAX_TOTAL_BARS = 999;

const SECTION_TYPE_COLORS: Record<string, string> = {
  Intro: '#64748b',
  Verse: '#3b82f6',
  'Pre-Chorus': '#06b6d4',
  'Build-up': '#f59e0b',
  Chorus: '#8b5cf6',
  Drop: '#ec4899',
  Breakdown: '#14b8a6',
  Bridge: '#6366f1',
  Outro: '#64748b',
  Custom: '#38bdf8',
};

export function normalizeProject(proj: Project): Project {
  return {
    ...proj,
    chordTrack: proj.chordTrack ?? [],
    markers: proj.markers ?? [],
    tracks: (proj.tracks ?? []).map((t) => ({ ...t, locked: t.locked ?? false })),
    clips: proj.clips ?? [],
    sections: proj.sections ?? [],
    automationLanes: proj.automationLanes ?? [],
    referenceProfile: proj.referenceProfile ?? null,
  };
}

export function evaluateAutomationValue(lane: AutomationLane, absBeat: number): number | null {
  if (lane.bypassed || !lane.points || lane.points.length === 0) return null;
  const sorted = lane.points.slice().sort((a, b) => a.beat - b.beat);
  if (absBeat <= sorted[0].beat) return Math.max(0, Math.min(1, sorted[0].value));
  if (absBeat >= sorted[sorted.length - 1].beat) {
    return Math.max(0, Math.min(1, sorted[sorted.length - 1].value));
  }
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const p0 = sorted[i];
    const p1 = sorted[i + 1];
    if (absBeat >= p0.beat && absBeat <= p1.beat) {
      const span = Math.max(0.0001, p1.beat - p0.beat);
      const t = (absBeat - p0.beat) / span;
      if (p0.curve === 'step') return Math.max(0, Math.min(1, p0.value));
      if (p0.curve === 'exp') {
        const curved = t * t;
        return Math.max(0, Math.min(1, p0.value + (p1.value - p0.value) * curved));
      }
      return Math.max(0, Math.min(1, p0.value + (p1.value - p0.value) * t));
    }
  }
  return null;
}

function syncMarkersWithSections(sections: ArrangerSection[]): SectionMarker[] {
  return sections
    .slice()
    .sort((a, b) => a.startBar - b.startBar)
    .map((sec) => ({
      id: `mk_sec_${sec.id}`,
      bar: Math.max(1, Math.round(sec.startBar)),
      label: sec.label,
      color: SECTION_TYPE_COLORS[sec.type] ?? '#3b82f6',
    }));
}

function ensureTotalBarsForEnd(next: Project, endBar: number) {
  const needed = Math.min(MAX_TOTAL_BARS, Math.ceil(endBar));
  if (needed > next.meta.totalBars) {
    next.meta.totalBars = needed;
  }
}

function findNextFreeStartBar(
  clips: MidiClip[],
  trackId: string,
  preferredStartBar: number,
  lengthBars: number,
): number {
  const sorted = clips
    .filter((c) => c.trackId === trackId)
    .slice()
    .sort((a, b) => a.startBar - b.startBar);
  let candidate = Math.max(1, Number(preferredStartBar.toFixed(4)));
  const len = Math.max(0.25, lengthBars);
  for (const c of sorted) {
    const cEnd = c.startBar + c.lengthBars;
    if (c.startBar < candidate + len - 0.0001 && cEnd > candidate + 0.0001) {
      candidate = Number(Math.max(candidate, cEnd).toFixed(4));
    }
  }
  return candidate;
}

function mutateFxChain(
  chain: TrackFxInstance[],
  action:
    | { kind: 'add'; fxTypeId: string; presetName?: string; instanceId?: string }
    | { kind: 'remove'; fxInstanceId: string }
    | { kind: 'reorder'; fxInstanceId: string; direction?: 'left' | 'right'; targetIndex?: number }
    | { kind: 'bypass'; fxInstanceId: string }
    | { kind: 'mix'; fxInstanceId: string; mix: number }
    | { kind: 'param'; fxInstanceId: string; paramId: string; value: number }
    | { kind: 'preset'; fxInstanceId: string; presetName: string }
    | { kind: 'sidechain'; fxInstanceId: string; sourceTrackId: string | null },
): TrackFxInstance[] {
  const next = [...chain];
  switch (action.kind) {
    case 'add':
      next.push(buildFxInstance(action.fxTypeId, action.presetName, 100, undefined, action.instanceId));
      return next;
    case 'remove':
      return next.filter((fx) => fx.id !== action.fxInstanceId);
    case 'reorder': {
      const idx = next.findIndex((fx) => fx.id === action.fxInstanceId);
      if (idx !== -1) {
        const target =
          action.targetIndex !== undefined
            ? Math.max(0, Math.min(next.length - 1, action.targetIndex))
            : action.direction === 'left'
              ? idx - 1
              : idx + 1;
        if (target >= 0 && target < next.length && target !== idx) {
          const [item] = next.splice(idx, 1);
          next.splice(target, 0, item);
        }
      }
      return next;
    }
    case 'bypass':
      return next.map((fx) => (fx.id === action.fxInstanceId ? { ...fx, bypassed: !fx.bypassed } : fx));
    case 'mix':
      return next.map((fx) =>
        fx.id === action.fxInstanceId ? { ...fx, mix: Math.max(0, Math.min(100, action.mix)) } : fx,
      );
    case 'param':
      return next.map((fx) => {
        if (fx.id !== action.fxInstanceId) return fx;
        return {
          ...fx,
          params: fx.params.map((p) =>
            p.id === action.paramId ? { ...p, value: Math.max(p.min, Math.min(p.max, action.value)) } : p,
          ),
        };
      });
    case 'preset': {
      return next.map((fx) => {
        if (fx.id !== action.fxInstanceId) return fx;
        const def = FX_LIBRARY.find((f) => f.id === fx.fxTypeId);
        const preset = def?.presets.find((p) => p.name === action.presetName);
        if (!preset) return fx;
        return {
          ...fx,
          presetName: preset.name,
          params: fx.params.map((p) => ({ ...p, value: preset.params[p.id] ?? p.value })),
        };
      });
    }
    case 'sidechain':
      return next.map((fx) =>
        fx.id === action.fxInstanceId ? { ...fx, sidechainSourceTrackId: action.sourceTrackId } : fx,
      );
  }
}

export function applyCommand(
  project: Project,
  command: DawCommand,
  soundLibrary = INITIAL_SOUND_LIBRARY,
): Project {
  const next = structuredClone(project);

  switch (command.type) {
    case 'SET_PROJECT_META': {
      next.meta = { ...next.meta, ...command.patch };
      return next;
    }

    case 'RESIZE_PROJECT': {
      const clamped = Math.max(4, Math.min(MAX_TOTAL_BARS, Math.round(command.totalBars)));
      next.meta.totalBars = clamped;
      next.loopRange = [
        Math.min(next.loopRange[0], clamped),
        Math.min(next.loopRange[1], clamped),
      ];
      return next;
    }

    case 'SET_KEY_SCALE': {
      next.meta.keyRoot = command.keyRoot;
      next.meta.scale = command.scale;
      return next;
    }

    case 'SET_LOOP': {
      if (command.enabled !== undefined) next.loopEnabled = command.enabled;
      if (command.range) {
        const a = Math.max(1, Math.min(next.meta.totalBars, command.range[0]));
        const b = Math.max(1, Math.min(next.meta.totalBars, command.range[1]));
        next.loopRange = [Math.min(a, b), Math.max(a, b)];
      }
      return next;
    }

    case 'ADD_MARKER': {
      next.markers = [...next.markers.filter((m) => m.bar !== command.marker.bar), command.marker].sort(
        (a, b) => a.bar - b.bar,
      );
      return next;
    }

    case 'REMOVE_MARKER': {
      next.markers = next.markers.filter((m) => m.id !== command.markerId);
      return next;
    }

    case 'SET_CHORD_TRACK': {
      next.chordTrack = [...command.chords].sort((a, b) => a.bar - b.bar);
      return next;
    }

    case 'CREATE_TRACK': {
      const sound = soundLibrary.find((s) => s.id === command.track.instrumentId) ?? soundLibrary[0];
      const macros: Record<string, number> = {};
      sound?.defaultMacros.forEach((m) => {
        macros[m.id] = m.value;
      });
      next.tracks.push({
        id: command.track.id,
        name: command.track.name,
        type: command.track.trackType,
        color: command.track.color,
        instrumentId: sound?.id ?? command.track.instrumentId,
        bank: sound?.bank,
        program: sound?.program,
        instrumentMacros: macros,
        fxChain: [],
        volumeDb: -3.0,
        pan: 0,
        mute: false,
        solo: false,
        armed: false,
        locked: false,
        sendReverb: 12,
        sendDelay: 0,
      });
      return next;
    }

    case 'DUPLICATE_TRACK': {
      const idx = next.tracks.findIndex((t) => t.id === command.trackId);
      if (idx !== -1) {
        const src = next.tracks[idx];
        const dupTrack = {
          ...structuredClone(src),
          id: command.newTrackId,
          name: `${src.name} (Copy)`,
          armed: false,
          locked: false,
          fxChain: src.fxChain.map((fx) => ({ ...structuredClone(fx), id: nextId('fxinst') })),
        };
        next.tracks.splice(idx + 1, 0, dupTrack);
        const dupClips = next.clips
          .filter((c) => c.trackId === src.id)
          .map((c) => ({
            ...structuredClone(c),
            id: nextId('clip'),
            trackId: command.newTrackId,
            notes: c.notes.map((n) => ({ ...n, id: nextId('note') })),
            ccEvents: c.ccEvents.map((e) => ({ ...e, id: nextId('cc') })),
          }));
        next.clips.push(...dupClips);
      }
      return next;
    }

    case 'REORDER_TRACK': {
      const idx = next.tracks.findIndex((t) => t.id === command.trackId);
      if (idx !== -1) {
        const target =
          command.targetIndex !== undefined
            ? Math.max(0, Math.min(next.tracks.length - 1, command.targetIndex))
            : command.direction === 'up'
              ? idx - 1
              : idx + 1;
        if (target >= 0 && target < next.tracks.length && target !== idx) {
          const [item] = next.tracks.splice(idx, 1);
          next.tracks.splice(target, 0, item);
        }
      }
      return next;
    }

    case 'DELETE_TRACK': {
      if (next.tracks.length <= 1) return next;
      next.tracks = next.tracks.filter((t) => t.id !== command.trackId);
      next.clips = next.clips.filter((c) => c.trackId !== command.trackId);
      for (const tr of next.tracks) {
        tr.fxChain = tr.fxChain.map((fx) =>
          fx.sidechainSourceTrackId === command.trackId ? { ...fx, sidechainSourceTrackId: null } : fx,
        );
      }
      return next;
    }

    case 'RENAME_TRACK': {
      const t = next.tracks.find((tr) => tr.id === command.trackId);
      if (t) t.name = command.name;
      return next;
    }

    case 'SET_TRACK_COLOR': {
      const t = next.tracks.find((tr) => tr.id === command.trackId);
      if (t) t.color = command.color;
      return next;
    }

    case 'SET_TRACK_LOCK': {
      const t = next.tracks.find((tr) => tr.id === command.trackId);
      if (t) t.locked = command.locked;
      return next;
    }

    case 'CLEAR_ALL_SOLO': {
      next.tracks.forEach((t) => {
        t.solo = false;
      });
      return next;
    }

    case 'CLEAR_ALL_MUTE': {
      next.tracks.forEach((t) => {
        t.mute = false;
      });
      next.returnBuses.forEach((r) => {
        r.mute = false;
      });
      return next;
    }

    case 'SET_TRACK_MIX': {
      const t = next.tracks.find((tr) => tr.id === command.trackId);
      if (t) Object.assign(t, command.patch);
      return next;
    }

    case 'SET_TRACK_INSTRUMENT': {
      const t = next.tracks.find((tr) => tr.id === command.trackId);
      if (t) {
        t.instrumentId = command.instrumentId;
        const sound = soundLibrary.find((s) => s.id === command.instrumentId);
        if (sound) {
          t.type = sound.category === 'Drums' ? 'drums' : 'midi';
          t.bank = sound.bank;
          t.program = sound.program;
        } else {
          t.bank = undefined;
          t.program = undefined;
        }
        if (command.macros) {
          t.instrumentMacros = { ...command.macros };
        } else if (sound) {
          const fresh: Record<string, number> = {};
          sound.defaultMacros.forEach((m) => {
            fresh[m.id] = m.value;
          });
          t.instrumentMacros = fresh;
        }
      }
      return next;
    }

    case 'SET_TRACK_PRESET': {
      const t = next.tracks.find((tr) => tr.id === command.trackId);
      if (t) {
        t.bank = command.bank;
        t.program = command.program;
        const sound = soundLibrary.find((s) => s.id === t.instrumentId);
        t.type = command.bank === 128 ? 'drums' : (sound?.category === 'Drums' ? 'drums' : 'midi');
      }
      return next;
    }

    case 'SET_INSTRUMENT_MACRO': {
      const t = next.tracks.find((tr) => tr.id === command.trackId);
      if (t) t.instrumentMacros[command.macroId] = command.value;
      return next;
    }

    case 'ADD_TRACK_FX': {
      const t = next.tracks.find((tr) => tr.id === command.trackId);
      if (t) t.fxChain = mutateFxChain(t.fxChain, { kind: 'add', fxTypeId: command.fxTypeId, presetName: command.presetName, instanceId: command.instanceId });
      return next;
    }
    case 'REMOVE_TRACK_FX': {
      const t = next.tracks.find((tr) => tr.id === command.trackId);
      if (t) t.fxChain = mutateFxChain(t.fxChain, { kind: 'remove', fxInstanceId: command.fxInstanceId });
      return next;
    }
    case 'REORDER_TRACK_FX': {
      const t = next.tracks.find((tr) => tr.id === command.trackId);
      if (t) t.fxChain = mutateFxChain(t.fxChain, { kind: 'reorder', fxInstanceId: command.fxInstanceId, direction: command.direction, targetIndex: command.targetIndex });
      return next;
    }
    case 'TOGGLE_TRACK_FX_BYPASS': {
      const t = next.tracks.find((tr) => tr.id === command.trackId);
      if (t) t.fxChain = mutateFxChain(t.fxChain, { kind: 'bypass', fxInstanceId: command.fxInstanceId });
      return next;
    }
    case 'SET_TRACK_FX_MIX': {
      const t = next.tracks.find((tr) => tr.id === command.trackId);
      if (t) t.fxChain = mutateFxChain(t.fxChain, { kind: 'mix', fxInstanceId: command.fxInstanceId, mix: command.mix });
      return next;
    }
    case 'SET_TRACK_FX_PARAM': {
      const t = next.tracks.find((tr) => tr.id === command.trackId);
      if (t) t.fxChain = mutateFxChain(t.fxChain, { kind: 'param', fxInstanceId: command.fxInstanceId, paramId: command.paramId, value: command.value });
      return next;
    }
    case 'APPLY_TRACK_FX_PRESET': {
      const t = next.tracks.find((tr) => tr.id === command.trackId);
      if (t) t.fxChain = mutateFxChain(t.fxChain, { kind: 'preset', fxInstanceId: command.fxInstanceId, presetName: command.presetName });
      return next;
    }
    case 'APPLY_FX_CHAIN_PRESET': {
      const t = next.tracks.find((tr) => tr.id === command.trackId);
      const chain = FX_CHAIN_PRESETS.find((c) => c.id === command.chainPresetId);
      if (t && chain) {
        t.fxChain = chain.effects.map((ef) =>
          buildFxInstance(ef.fxTypeId, ef.presetName, ef.mix, ef.params),
        );
      }
      return next;
    }
    case 'SET_FX_SIDECHAIN': {
      const t = next.tracks.find((tr) => tr.id === command.trackId);
      if (t) t.fxChain = mutateFxChain(t.fxChain, { kind: 'sidechain', fxInstanceId: command.fxInstanceId, sourceTrackId: command.sourceTrackId });
      return next;
    }

    // Return Buses
    case 'SET_RETURN_MIX': {
      const ret = next.returnBuses.find((r) => r.id === command.returnId);
      if (ret) Object.assign(ret, command.patch);
      return next;
    }
    case 'ADD_RETURN_FX': {
      const ret = next.returnBuses.find((r) => r.id === command.returnId);
      if (ret) ret.fxChain = mutateFxChain(ret.fxChain, { kind: 'add', fxTypeId: command.fxTypeId, presetName: command.presetName, instanceId: command.instanceId });
      return next;
    }
    case 'REMOVE_RETURN_FX': {
      const ret = next.returnBuses.find((r) => r.id === command.returnId);
      if (ret) ret.fxChain = mutateFxChain(ret.fxChain, { kind: 'remove', fxInstanceId: command.fxInstanceId });
      return next;
    }
    case 'REORDER_RETURN_FX': {
      const ret = next.returnBuses.find((r) => r.id === command.returnId);
      if (ret) ret.fxChain = mutateFxChain(ret.fxChain, { kind: 'reorder', fxInstanceId: command.fxInstanceId, direction: command.direction, targetIndex: command.targetIndex });
      return next;
    }
    case 'TOGGLE_RETURN_FX_BYPASS': {
      const ret = next.returnBuses.find((r) => r.id === command.returnId);
      if (ret) ret.fxChain = mutateFxChain(ret.fxChain, { kind: 'bypass', fxInstanceId: command.fxInstanceId });
      return next;
    }
    case 'SET_RETURN_FX_MIX': {
      const ret = next.returnBuses.find((r) => r.id === command.returnId);
      if (ret) ret.fxChain = mutateFxChain(ret.fxChain, { kind: 'mix', fxInstanceId: command.fxInstanceId, mix: command.mix });
      return next;
    }
    case 'SET_RETURN_FX_PARAM': {
      const ret = next.returnBuses.find((r) => r.id === command.returnId);
      if (ret) ret.fxChain = mutateFxChain(ret.fxChain, { kind: 'param', fxInstanceId: command.fxInstanceId, paramId: command.paramId, value: command.value });
      return next;
    }
    case 'APPLY_RETURN_FX_PRESET': {
      const ret = next.returnBuses.find((r) => r.id === command.returnId);
      if (ret) ret.fxChain = mutateFxChain(ret.fxChain, { kind: 'preset', fxInstanceId: command.fxInstanceId, presetName: command.presetName });
      return next;
    }

    // Master Bus
    case 'SET_MASTER_MIX': {
      Object.assign(next.master, command.patch);
      return next;
    }
    case 'ADD_MASTER_FX': {
      next.master.fxChain = mutateFxChain(next.master.fxChain, { kind: 'add', fxTypeId: command.fxTypeId, presetName: command.presetName, instanceId: command.instanceId });
      return next;
    }
    case 'REMOVE_MASTER_FX': {
      next.master.fxChain = mutateFxChain(next.master.fxChain, { kind: 'remove', fxInstanceId: command.fxInstanceId });
      return next;
    }
    case 'REORDER_MASTER_FX': {
      next.master.fxChain = mutateFxChain(next.master.fxChain, { kind: 'reorder', fxInstanceId: command.fxInstanceId, direction: command.direction, targetIndex: command.targetIndex });
      return next;
    }
    case 'TOGGLE_MASTER_FX_BYPASS': {
      next.master.fxChain = mutateFxChain(next.master.fxChain, { kind: 'bypass', fxInstanceId: command.fxInstanceId });
      return next;
    }
    case 'SET_MASTER_FX_MIX': {
      next.master.fxChain = mutateFxChain(next.master.fxChain, { kind: 'mix', fxInstanceId: command.fxInstanceId, mix: command.mix });
      return next;
    }
    case 'SET_MASTER_FX_PARAM': {
      next.master.fxChain = mutateFxChain(next.master.fxChain, { kind: 'param', fxInstanceId: command.fxInstanceId, paramId: command.paramId, value: command.value });
      return next;
    }
    case 'APPLY_MASTER_FX_PRESET': {
      next.master.fxChain = mutateFxChain(next.master.fxChain, { kind: 'preset', fxInstanceId: command.fxInstanceId, presetName: command.presetName });
      return next;
    }

    // Clips
    case 'CREATE_CLIP': {
      const startBar = Math.max(1, Number(command.clip.startBar.toFixed(4)));
      const lengthBars = Math.max(0.25, Number(command.clip.lengthBars.toFixed(4)));
      ensureTotalBarsForEnd(next, startBar + lengthBars - 1);
      const newClip: MidiClip = {
        id: command.clip.id,
        trackId: command.clip.trackId,
        name: command.clip.name,
        startBar,
        lengthBars,
        muted: false,
        notes: command.clip.notes ? structuredClone(command.clip.notes) : [],
        ccEvents: [],
      };
      next.clips.push(newClip);
      return next;
    }

    case 'DELETE_CLIP': {
      next.clips = next.clips.filter((c) => c.id !== command.clipId);
      return next;
    }

    case 'DUPLICATE_CLIP': {
      const src = next.clips.find((c) => c.id === command.clipId);
      if (src) {
        const targetStartBar =
          command.targetStartBar !== undefined
            ? Math.max(1, Number(command.targetStartBar.toFixed(4)))
            : findNextFreeStartBar(next.clips, src.trackId, src.startBar + src.lengthBars, src.lengthBars);
        ensureTotalBarsForEnd(next, targetStartBar + src.lengthBars - 1);
        next.clips.push({
          ...structuredClone(src),
          id: command.newClipId,
          name: `${src.name} (Copy)`,
          startBar: targetStartBar,
          notes: src.notes.map((n) => ({ ...n, id: nextId('note') })),
          ccEvents: src.ccEvents.map((e) => ({ ...e, id: nextId('cc') })),
        });
      }
      return next;
    }

    case 'SPLIT_CLIP': {
      const src = next.clips.find((c) => c.id === command.clipId);
      if (src) {
        const beatsPerBar = getQuarterBeatsPerBar(next.meta.timeSignature);
        let splitOffsetBars =
          command.splitBar !== undefined
            ? Number((command.splitBar - src.startBar).toFixed(4))
            : command.splitBeat !== undefined
              ? Number((command.splitBeat / beatsPerBar).toFixed(4))
              : Number((src.lengthBars / 2).toFixed(4));

        if (splitOffsetBars <= 0.125 || splitOffsetBars >= src.lengthBars - 0.125) {
          splitOffsetBars = Number((src.lengthBars / 2).toFixed(4));
        }
        if (splitOffsetBars >= 0.125 && splitOffsetBars <= src.lengthBars - 0.125) {
          const splitBeat = splitOffsetBars * beatsPerBar;
          const leftNotes = src.notes
            .filter((n) => n.startBeat < splitBeat)
            .map((n) => ({
              ...n,
              durationBeats: Math.min(n.durationBeats, splitBeat - n.startBeat),
            }));
          const rightNotes = src.notes
            .filter((n) => n.startBeat >= splitBeat)
            .map((n) => ({
              ...n,
              id: nextId('note'),
              startBeat: Number((n.startBeat - splitBeat).toFixed(4)),
            }));
          const leftCc = src.ccEvents.filter((e) => e.beat < splitBeat);
          const rightCc = src.ccEvents
            .filter((e) => e.beat >= splitBeat)
            .map((e) => ({
              ...e,
              id: nextId('cc'),
              beat: Number((e.beat - splitBeat).toFixed(4)),
            }));

          const oldLen = src.lengthBars;
          const rightLen = Number((oldLen - splitOffsetBars).toFixed(4));
          const origLoopLen = src.loopLengthBars;
          src.lengthBars = splitOffsetBars;
          if (origLoopLen !== undefined) {
            src.loopLengthBars = Math.min(origLoopLen, splitOffsetBars);
          }
          src.notes = leftNotes;
          src.ccEvents = leftCc;

          next.clips.push({
            id: command.rightClipId,
            trackId: src.trackId,
            name: `${src.name} (R)`,
            startBar: Number((src.startBar + splitOffsetBars).toFixed(4)),
            lengthBars: rightLen,
            ...(origLoopLen !== undefined ? { loopLengthBars: Math.min(origLoopLen, rightLen) } : {}),
            ...(src.transposeSemitones !== undefined ? { transposeSemitones: src.transposeSemitones } : {}),
            muted: src.muted,
            notes: rightNotes,
            ccEvents: rightCc,
          });
        }
      }
      return next;
    }

    case 'JOIN_CLIPS': {
      const selected = next.clips
        .filter((c) => command.clipIds.includes(c.id))
        .sort((a, b) => a.startBar - b.startBar);
      if (selected.length < 2) return next;
      const trackId = selected[0].trackId;
      const sameTrack = selected.filter((c) => c.trackId === trackId);
      if (sameTrack.length < 2) return next;

      const beatsPerBar = getQuarterBeatsPerBar(next.meta.timeSignature);
      const minBar = sameTrack[0].startBar;
      const maxEndBar = Math.max(...sameTrack.map((c) => c.startBar + c.lengthBars));
      const mergedNotes: MidiNote[] = [];
      const mergedCc: MidiClip['ccEvents'] = [];

      for (const c of sameTrack) {
        const beatOffset = (c.startBar - minBar) * beatsPerBar;
        const transpose = c.transposeSemitones ?? 0;
        const clipLengthBeats = Math.max(0, c.lengthBars * beatsPerBar);
        const hasExplicitLoop = Boolean(
          c.loopLengthBars && c.loopLengthBars > 0 && c.loopLengthBars < c.lengthBars,
        );
        const loopBeats = hasExplicitLoop ? (c.loopLengthBars as number) * beatsPerBar : clipLengthBeats;
        const numRepeats = hasExplicitLoop ? Math.ceil(clipLengthBeats / loopBeats) : 1;

        for (let rep = 0; rep < numRepeats; rep += 1) {
          const repOffsetBeats = rep * loopBeats;
          for (const n of c.notes) {
            if (n.startBeat < 0) continue;
            if (hasExplicitLoop && n.startBeat >= loopBeats) continue;
            const relStart = repOffsetBeats + n.startBeat;
            if (relStart >= clipLengthBeats) continue;
            const clampedDur = hasExplicitLoop
              ? Math.max(
                  0.01,
                  Math.min(n.durationBeats, Math.min(clipLengthBeats, repOffsetBeats + loopBeats) - relStart),
                )
              : n.durationBeats;
            mergedNotes.push({
              ...n,
              id: nextId('note'),
              pitch: Math.max(0, Math.min(127, n.pitch + transpose)),
              startBeat: Number((relStart + beatOffset).toFixed(4)),
              durationBeats: Number(clampedDur.toFixed(4)),
            });
          }
          for (const ev of c.ccEvents) {
            if (ev.beat < 0) continue;
            if (hasExplicitLoop && ev.beat >= loopBeats) continue;
            const relBeat = repOffsetBeats + ev.beat;
            if (relBeat >= clipLengthBeats) continue;
            mergedCc.push({
              ...ev,
              id: nextId('cc'),
              beat: Number((relBeat + beatOffset).toFixed(4)),
            });
          }
        }
      }

      const removeSet = new Set(sameTrack.map((c) => c.id));
      next.clips = next.clips.filter((c) => !removeSet.has(c.id));
      next.clips.push({
        id: command.mergedClipId,
        trackId,
        name: sameTrack[0].name,
        startBar: minBar,
        lengthBars: maxEndBar - minBar,
        muted: false,
        notes: mergedNotes,
        ccEvents: mergedCc.sort((a, b) => a.beat - b.beat),
      });
      return next;
    }

    case 'MOVE_CLIP_TO_TRACK': {
      const clip = next.clips.find((c) => c.id === command.clipId);
      const targetTrack = next.tracks.find((t) => t.id === command.targetTrackId);
      if (clip && targetTrack) {
        clip.trackId = targetTrack.id;
        if (command.startBar !== undefined) {
          clip.startBar = Math.max(1, Number(command.startBar.toFixed(4)));
          ensureTotalBarsForEnd(next, clip.startBar + clip.lengthBars - 1);
        }
      }
      return next;
    }

    case 'MOVE_RESIZE_CLIP': {
      const clip = next.clips.find((c) => c.id === command.clipId);
      if (clip) {
        if (command.startBar !== undefined) clip.startBar = Math.max(1, Number(command.startBar.toFixed(4)));
        if (command.lengthBars !== undefined) clip.lengthBars = Math.max(0.25, Number(command.lengthBars.toFixed(4)));
        if (command.name !== undefined) clip.name = command.name;
        if (command.muted !== undefined) clip.muted = command.muted;
        if (command.loopLengthBars === null) {
          clip.loopLengthBars = undefined;
        } else if (typeof command.loopLengthBars === 'number') {
          clip.loopLengthBars =
            command.loopLengthBars > 0 ? Number(command.loopLengthBars.toFixed(4)) : undefined;
        }
        if (command.transposeSemitones !== undefined) clip.transposeSemitones = command.transposeSemitones;
        ensureTotalBarsForEnd(next, clip.startBar + clip.lengthBars - 1);
      }
      return next;
    }

    case 'INSERT_NOTES': {
      const clip = next.clips.find((c) => c.id === command.clipId);
      if (clip) clip.notes.push(...structuredClone(command.notes));
      return next;
    }

    case 'UPDATE_NOTES': {
      const clip = next.clips.find((c) => c.id === command.clipId);
      if (clip) {
        const updateMap = new Map(command.updates.map((u) => [u.id, u]));
        clip.notes = clip.notes.map((note) => {
          const patch = updateMap.get(note.id);
          if (!patch) return note;
          return {
            ...note,
            pitch: patch.pitch !== undefined ? Math.max(0, Math.min(127, patch.pitch)) : note.pitch,
            startBeat: patch.startBeat !== undefined ? Math.max(0, patch.startBeat) : note.startBeat,
            durationBeats:
              patch.durationBeats !== undefined ? Math.max(0.0625, patch.durationBeats) : note.durationBeats,
            velocity: patch.velocity !== undefined ? Math.max(1, Math.min(127, patch.velocity)) : note.velocity,
            muted: patch.muted !== undefined ? patch.muted : note.muted,
          };
        });
      }
      return next;
    }

    case 'SPLIT_NOTE': {
      const clip = next.clips.find((c) => c.id === command.clipId);
      if (clip) {
        const idx = clip.notes.findIndex((n) => n.id === command.noteId);
        if (idx !== -1) {
          const note = clip.notes[idx];
          const origEnd = note.startBeat + note.durationBeats;
          if (command.splitBeat > note.startBeat + 0.03 && command.splitBeat < origEnd - 0.03) {
            const leftDur = Number((command.splitBeat - note.startBeat).toFixed(4));
            const rightDur = Number((origEnd - command.splitBeat).toFixed(4));
            clip.notes[idx] = { ...note, durationBeats: Math.max(0.03125, leftDur) };
            clip.notes.push({
              id: command.rightNoteId,
              pitch: note.pitch,
              startBeat: Number(command.splitBeat.toFixed(4)),
              durationBeats: Math.max(0.03125, rightDur),
              velocity: note.velocity,
              ...(note.muted ? { muted: true } : {}),
            });
          }
        }
      }
      return next;
    }

    case 'GLUE_NOTES': {
      const clip = next.clips.find((c) => c.id === command.clipId);
      if (clip && command.noteIds.length >= 2) {
        const idSet = new Set(command.noteIds);
        const candidates = clip.notes
          .filter((n) => idSet.has(n.id))
          .sort((a, b) => a.startBeat - b.startBeat);
        if (candidates.length >= 2) {
          const basePitch = candidates[0].pitch;
          const samePitch = candidates.filter((n) => n.pitch === basePitch);
          if (samePitch.length >= 2) {
            const removeSet = new Set(samePitch.map((n) => n.id));
            const minStart = Math.min(...samePitch.map((n) => n.startBeat));
            const maxEnd = Math.max(...samePitch.map((n) => n.startBeat + n.durationBeats));
            clip.notes = [
              ...clip.notes.filter((n) => !removeSet.has(n.id)),
              {
                id: command.mergedNoteId,
                pitch: basePitch,
                startBeat: minStart,
                durationBeats: Math.max(0.0625, Number((maxEnd - minStart).toFixed(4))),
                velocity: samePitch[0].velocity,
                ...(samePitch[0].muted ? { muted: true } : {}),
              },
            ];
          }
        }
      }
      return next;
    }

    case 'DELETE_NOTES': {
      const clip = next.clips.find((c) => c.id === command.clipId);
      if (clip) {
        const delSet = new Set(command.noteIds);
        clip.notes = clip.notes.filter((n) => !delSet.has(n.id));
      }
      return next;
    }

    case 'REPLACE_CLIP_NOTES': {
      const clip = next.clips.find((c) => c.id === command.clipId);
      if (clip) clip.notes = structuredClone(command.notes);
      return next;
    }

    case 'TRANSFORM_NOTES': {
      const clip = next.clips.find((c) => c.id === command.clipId);
      if (!clip) return next;

      const targetSet = command.noteIds && command.noteIds.length > 0 ? new Set(command.noteIds) : null;
      const beatsTotal = clip.lengthBars * getQuarterBeatsPerBar(next.meta.timeSignature);

      if (command.transform === 'legato') {
        const sorted = [...clip.notes].sort((a, b) => a.startBeat - b.startBeat);
        const nextMap = new Map<string, number>();
        for (let i = 0; i < sorted.length; i += 1) {
          const cur = sorted[i];
          if (targetSet && !targetSet.has(cur.id)) continue;
          const nextDiffStart = sorted.find((n, j) => j > i && n.startBeat > cur.startBeat + 0.05);
          const targetEnd = nextDiffStart ? nextDiffStart.startBeat : beatsTotal;
          nextMap.set(cur.id, Math.max(0.125, Number((targetEnd - cur.startBeat).toFixed(3))));
        }
        clip.notes = clip.notes.map((n) =>
          nextMap.has(n.id) ? { ...n, durationBeats: nextMap.get(n.id)! } : n,
        );
        return next;
      }

      if (command.transform === 'strum') {
        // Group notes starting within 0.08 beats and stagger upward by pitch
        const targets = clip.notes
          .filter((n) => !targetSet || targetSet.has(n.id))
          .sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);
        const offsetMap = new Map<string, number>();
        let groupStart = -1;
        let idxInGroup = 0;
        for (const n of targets) {
          if (groupStart < 0 || Math.abs(n.startBeat - groupStart) > 0.08) {
            groupStart = n.startBeat;
            idxInGroup = 0;
          } else {
            idxInGroup += 1;
          }
          offsetMap.set(n.id, Number((groupStart + idxInGroup * 0.035).toFixed(3)));
        }
        clip.notes = clip.notes.map((n) =>
          offsetMap.has(n.id) ? { ...n, startBeat: offsetMap.get(n.id)! } : n,
        );
        return next;
      }

      if (command.transform === 'humanize') {
        const hostTrack = next.tracks.find((t) => t.id === clip.trackId);
        const role = hostTrack
          ? inferExpressionRole(hostTrack.name, hostTrack.type, hostTrack.instrumentId)
          : 'harmony';
        const beatsPerBar = getQuarterBeatsPerBar(next.meta.timeSignature);
        const { notes: humanized } = applyExpressivePerformance(clip.notes, {
          role,
          bpm: next.meta.bpm,
          beatsPerBar,
          amount: command.amount ?? 1,
          seed: `${next.meta.id}:${clip.id}`,
        });
        const humMap = new Map(humanized.map((n) => [n.id, n]));
        clip.notes = clip.notes.map((note) =>
          (!targetSet || targetSet.has(note.id)) && humMap.has(note.id) ? humMap.get(note.id)! : note,
        );
        return next;
      }

      clip.notes = clip.notes.map((note) => {
        if (targetSet && !targetSet.has(note.id)) return note;
        if (command.transform === 'transpose') {
          return {
            ...note,
            pitch: Math.max(0, Math.min(127, note.pitch + (command.semitones ?? 0))),
          };
        }
        // quantize
        const grid = command.gridBeats ?? 0.25;
        let snapped = Math.round(note.startBeat / grid) * grid;
        const swingPct = command.swingPercent ?? 0;
        if (swingPct > 50 && grid <= 0.5) {
          const stepIdx = Math.round(snapped / grid);
          if (stepIdx % 2 === 1) {
            const swingShift = ((swingPct - 50) / 50) * grid * 0.65;
            snapped += swingShift;
          }
        }
        const strength = Math.max(0, Math.min(1, command.amount ?? 1));
        const blended = note.startBeat + (snapped - note.startBeat) * strength;
        return { ...note, startBeat: Math.max(0, Number(blended.toFixed(4))) };
      });
      return next;
    }

    case 'SET_CC_EVENTS': {
      const clip = next.clips.find((c) => c.id === command.clipId);
      if (clip) {
        const others = clip.ccEvents.filter((e) => e.cc !== command.cc);
        clip.ccEvents = [...others, ...structuredClone(command.events)].sort((a, b) => a.beat - b.beat);
      }
      return next;
    }

    case 'DELETE_CC_EVENT': {
      const clip = next.clips.find((c) => c.id === command.clipId);
      if (clip) {
        clip.ccEvents = clip.ccEvents.filter((e) => e.id !== command.ccEventId);
      }
      return next;
    }

    // Arranger Sections & Takes
    case 'CREATE_SECTION': {
      const sections = [...(next.sections ?? [])];
      const sec = structuredClone(command.section);
      sec.startBar = Math.max(1, Number(sec.startBar.toFixed(4)));
      sec.lengthBars = Math.max(1, Number(sec.lengthBars.toFixed(4)));
      ensureTotalBarsForEnd(next, sec.startBar + sec.lengthBars - 1);
      sections.push(sec);
      sections.sort((a, b) => a.startBar - b.startBar);
      next.sections = sections;
      if (command.syncMarkers !== false) {
        next.markers = syncMarkersWithSections(sections);
      }
      return next;
    }

    case 'UPDATE_SECTION': {
      const sections = [...(next.sections ?? [])];
      const idx = sections.findIndex((s) => s.id === command.sectionId);
      if (idx !== -1) {
        const updated = { ...sections[idx], ...structuredClone(command.patch) };
        updated.startBar = Math.max(1, Number(updated.startBar.toFixed(4)));
        updated.lengthBars = Math.max(1, Number(updated.lengthBars.toFixed(4)));
        ensureTotalBarsForEnd(next, updated.startBar + updated.lengthBars - 1);
        sections[idx] = updated;
        sections.sort((a, b) => a.startBar - b.startBar);
        next.sections = sections;
        if (command.syncMarkers) {
          next.markers = syncMarkersWithSections(sections);
        }
      }
      return next;
    }

    case 'DELETE_SECTION': {
      const sections = (next.sections ?? []).filter((s) => s.id !== command.sectionId);
      next.sections = sections;
      if (command.syncMarkers) {
        next.markers = syncMarkersWithSections(sections);
      }
      return next;
    }

    case 'SET_SECTION_LOCK': {
      next.sections = (next.sections ?? []).map((s) => {
        if (s.id !== command.sectionId) return s;
        if (command.locked) return { ...s, status: 'locked' };
        const hasClips = s.takes.length > 0 || s.activeTakeId !== null;
        return { ...s, status: hasClips ? 'generated' : 'generated' };
      });
      return next;
    }

    case 'ADD_SECTION_TAKES': {
      next.sections = (next.sections ?? []).map((s) => {
        if (s.id !== command.sectionId) return s;
        const incomingIds = new Set(command.takes.map((t) => t.id));
        const kept = s.takes.filter((t) => !incomingIds.has(t.id));
        const merged = [...kept, ...structuredClone(command.takes)];
        return {
          ...s,
          takes: merged,
          activeTakeId: command.activeTakeId ?? s.activeTakeId ?? merged[0]?.id ?? null,
        };
      });
      return next;
    }

    case 'SELECT_SECTION_TAKE': {
      const sections = next.sections ?? [];
      const sec = sections.find((s) => s.id === command.sectionId);
      if (!sec || sec.status === 'locked') return next;
      const take = sec.takes.find((t) => t.id === command.takeId);
      if (!take) return next;

      const secEnd = sec.startBar + sec.lengthBars;
      const unlockedTrackIds = new Set(
        next.tracks
          .filter((t) => !t.locked && (sec.activeTrackIds.length === 0 || sec.activeTrackIds.includes(t.id)))
          .map((t) => t.id),
      );

      // Remove unlocked clips strictly belonging to this section span on active tracks
      next.clips = next.clips.filter((c) => {
        if (!unlockedTrackIds.has(c.trackId)) return true;
        const cEnd = c.startBar + c.lengthBars;
        const overlaps = c.startBar < secEnd - 0.001 && cEnd > sec.startBar + 0.001;
        return !overlaps;
      });

      for (const snapClip of take.clipsSnapshot) {
        if (!unlockedTrackIds.has(snapClip.trackId)) continue;
        next.clips.push({
          ...structuredClone(snapClip),
          id: snapClip.id || nextId('clip'),
          notes: snapClip.notes.map((n) => ({ ...n, id: n.id || nextId('note') })),
          ccEvents: snapClip.ccEvents.map((e) => ({ ...e, id: e.id || nextId('cc') })),
        });
      }

      if (take.fxPatch) {
        next.tracks = next.tracks.map((tr) => {
          if (tr.locked || !unlockedTrackIds.has(tr.id)) return tr;
          return {
            ...tr,
            fxChain: tr.fxChain.map((fx) => {
              const patch = take.fxPatch?.[fx.id];
              if (!patch) return fx;
              return {
                ...fx,
                mix: patch.mix !== undefined ? Math.max(0, Math.min(100, patch.mix)) : fx.mix,
                params: fx.params.map((p) =>
                  patch.params && patch.params[p.id] !== undefined
                    ? { ...p, value: Math.max(p.min, Math.min(p.max, patch.params[p.id])) }
                    : p,
                ),
              };
            }),
          };
        });
      }

      next.sections = sections.map((s) =>
        s.id === sec.id
          ? {
              ...s,
              activeTakeId: take.id,
              status: s.status === 'locked' ? 'locked' : 'generated',
            }
          : s,
      );
      return next;
    }

    case 'SYNC_MARKERS_FROM_SECTIONS': {
      next.markers = syncMarkersWithSections(next.sections ?? []);
      return next;
    }

    case 'INPAINT_CLIP_REGION': {
      const clip = next.clips.find((c) => c.id === command.clipId);
      if (!clip) return next;
      const track = next.tracks.find((t) => t.id === clip.trackId);
      const sound = track ? soundLibrary.find((s) => s.id === track.instrumentId) : undefined;
      const beatsPerBar = getQuarterBeatsPerBar(next.meta.timeSignature);
      const maskStartBeat = Math.max(0, (command.mask.startBar - clip.startBar) * beatsPerBar);
      const maskEndBeat = Math.max(
        maskStartBeat,
        (command.mask.endBarInclusive + 1 - clip.startBar) * beatsPerBar,
      );
      const lockedPitchSet = new Set(command.mask.lockedPitches ?? []);
      const lockedNoteSet = new Set(command.mask.lockedNoteIds ?? []);

      const preserved = clip.notes.filter((n) => {
        if (lockedNoteSet.has(n.id)) return true;
        if (lockedPitchSet.has(n.pitch)) return true;
        return n.startBeat < maskStartBeat - 0.001 || n.startBeat >= maskEndBeat - 0.001;
      });
      const added = structuredClone(command.newNotes).filter(
        (n) => !lockedPitchSet.has(n.pitch) && !lockedNoteSet.has(n.id),
      );
      clip.notes = enforceMidiGuardrails([...preserved, ...added], {
        isDrums: track?.type === 'drums',
        pitchRange: sound?.pitchRange,
        lockedNoteIds: lockedNoteSet,
      });
      return next;
    }

    // Automation Lanes
    case 'CREATE_AUTOMATION_LANE': {
      const lanes = [...(next.automationLanes ?? [])];
      const existingIdx = lanes.findIndex(
        (l) =>
          l.id === command.lane.id ||
          (l.targetType === command.lane.targetType &&
            l.targetBusId === command.lane.targetBusId &&
            l.fxInstanceId === command.lane.fxInstanceId &&
            l.paramId === command.lane.paramId),
      );
      if (existingIdx !== -1) {
        lanes[existingIdx] = structuredClone(command.lane);
      } else {
        lanes.push(structuredClone(command.lane));
      }
      next.automationLanes = lanes;
      return next;
    }

    case 'SET_AUTOMATION_POINTS': {
      next.automationLanes = (next.automationLanes ?? []).map((lane) => {
        if (lane.id !== command.laneId) return lane;
        const pts = structuredClone(command.points)
          .map((p) => ({
            ...p,
            beat: Math.max(0, Number(p.beat.toFixed(4))),
            value: Math.max(0, Math.min(1, Number(p.value.toFixed(4)))),
          }))
          .sort((a, b) => a.beat - b.beat);
        return {
          ...lane,
          points: pts,
          bypassed: command.bypassed !== undefined ? command.bypassed : lane.bypassed,
        };
      });
      return next;
    }

    case 'CLEAR_AUTOMATION_LANE': {
      const lanes = next.automationLanes ?? [];
      next.automationLanes = command.removeLane
        ? lanes.filter((l) => l.id !== command.laneId)
        : lanes.map((l) => (l.id === command.laneId ? { ...l, points: [] } : l));
      return next;
    }

    case 'SET_REFERENCE_PROFILE': {
      next.referenceProfile = command.profile ? structuredClone(command.profile) : null;
      return next;
    }
  }
}

export function computeProjectDiff(
  beforeProject: Project,
  afterProject: Project,
  threadId: string,
  summary: string,
): PendingDiff {
  const noteDiffs: Record<string, NoteDiffEntry> = {};

  const beforeClipMap = new Map(beforeProject.clips.map((c) => [c.id, c]));
  const afterClipMap = new Map(afterProject.clips.map((c) => [c.id, c]));
  const allClipIds = new Set([...beforeClipMap.keys(), ...afterClipMap.keys()]);

  for (const clipId of allClipIds) {
    const bClip = beforeClipMap.get(clipId);
    const aClip = afterClipMap.get(clipId);
    const bNotes = new Map<string, MidiNote>((bClip?.notes ?? []).map((n) => [n.id, n]));
    const aNotes = new Map<string, MidiNote>((aClip?.notes ?? []).map((n) => [n.id, n]));

    const added: MidiNote[] = [];
    const removed: MidiNote[] = [];
    const modified: { before: MidiNote; after: MidiNote }[] = [];

    for (const [id, note] of aNotes) {
      const prev = bNotes.get(id);
      if (!prev) {
        added.push(note);
      } else if (
        prev.pitch !== note.pitch ||
        Math.abs(prev.startBeat - note.startBeat) > 0.0001 ||
        Math.abs(prev.durationBeats - note.durationBeats) > 0.0001 ||
        prev.velocity !== note.velocity ||
        Boolean(prev.muted) !== Boolean(note.muted)
      ) {
        modified.push({ before: prev, after: note });
      }
    }

    for (const [id, note] of bNotes) {
      if (!aNotes.has(id)) removed.push(note);
    }

    if (added.length > 0 || removed.length > 0 || modified.length > 0) {
      noteDiffs[clipId] = { added, removed, modified };
    }
  }

  const trackChanges: string[] = [];
  const fxChanges: string[] = [];

  for (const afterTrack of afterProject.tracks) {
    const beforeTrack = beforeProject.tracks.find((t) => t.id === afterTrack.id);
    if (!beforeTrack) {
      trackChanges.push(`Created track "${afterTrack.name}"`);
      continue;
    }
    if (
      beforeTrack.instrumentId !== afterTrack.instrumentId ||
      beforeTrack.bank !== afterTrack.bank ||
      beforeTrack.program !== afterTrack.program
    ) {
      trackChanges.push(
        beforeTrack.instrumentId !== afterTrack.instrumentId
          ? `${afterTrack.name}: switched instrument`
          : `${afterTrack.name}: switched preset (Bank ${afterTrack.bank ?? 0} / Program ${afterTrack.program ?? 0})`,
      );
    }
    if (
      beforeTrack.volumeDb !== afterTrack.volumeDb ||
      beforeTrack.pan !== afterTrack.pan ||
      beforeTrack.sendReverb !== afterTrack.sendReverb ||
      beforeTrack.sendDelay !== afterTrack.sendDelay
    ) {
      trackChanges.push(`${afterTrack.name}: updated mix`);
    }
    if (JSON.stringify(beforeTrack.fxChain) !== JSON.stringify(afterTrack.fxChain)) {
      fxChanges.push(`${afterTrack.name}: updated FX chain (${afterTrack.fxChain.length} slots)`);
    }
  }

  if (JSON.stringify(beforeProject.master) !== JSON.stringify(afterProject.master)) {
    fxChanges.push('Master Bus: updated mix/FX');
  }
  if (JSON.stringify(beforeProject.returnBuses) !== JSON.stringify(afterProject.returnBuses)) {
    fxChanges.push('Return Buses: updated FX/mix');
  }
  if (JSON.stringify(beforeProject.sections ?? []) !== JSON.stringify(afterProject.sections ?? [])) {
    trackChanges.push(`Arranger Sections: updated (${(afterProject.sections ?? []).length} blocks)`);
  }
  if (JSON.stringify(beforeProject.automationLanes ?? []) !== JSON.stringify(afterProject.automationLanes ?? [])) {
    fxChanges.push(`Automation Lanes: updated (${(afterProject.automationLanes ?? []).length} lanes)`);
  }

  return {
    id: nextId('diff'),
    threadId,
    summary,
    beforeProject: structuredClone(beforeProject),
    afterProject: structuredClone(afterProject),
    noteDiffs,
    trackChanges,
    fxChanges,
  };
}

export function applyCommandsTransaction(
  project: Project,
  commands: DawCommand[],
  threadId: string,
  summary: string,
  soundLibrary = INITIAL_SOUND_LIBRARY,
  options?: { enforceGuardrails?: boolean; audioBaseline?: Project },
): { nextProject: Project; diff: PendingDiff } {
  const before = normalizeProject(structuredClone(project));
  let current = normalizeProject(structuredClone(project));
  const touchedClipIds = new Set<string>();
  for (const cmd of commands) {
    if ('clipId' in cmd && typeof cmd.clipId === 'string') {
      touchedClipIds.add(cmd.clipId);
    }
    current = applyCommand(current, cmd, soundLibrary);
  }
  if (options?.enforceGuardrails !== false) {
    current = guardProjectClips(current, touchedClipIds, soundLibrary);
    current = enforceAudioSafetyGuardrails(options?.audioBaseline ?? before, current);
  }
  const diff = computeProjectDiff(before, current, threadId, summary);
  return { nextProject: current, diff };
}

// Per-clip partial diff accept: update beforeProject's clip to match current project and strip from noteDiffs
export function acceptClipInDiff(
  currentProject: Project,
  diff: PendingDiff,
  clipId: string,
): { nextProject: Project; nextDiff: PendingDiff | null } {
  const nextBefore = structuredClone(diff.beforeProject);
  const currentClip = currentProject.clips.find((c) => c.id === clipId);
  if (currentClip) {
    const idx = nextBefore.clips.findIndex((c) => c.id === clipId);
    if (idx !== -1) nextBefore.clips[idx] = structuredClone(currentClip);
    else nextBefore.clips.push(structuredClone(currentClip));
  } else {
    nextBefore.clips = nextBefore.clips.filter((c) => c.id !== clipId);
  }
  const recomputed = computeProjectDiff(nextBefore, currentProject, diff.threadId, diff.summary);
  const hasRemaining =
    Object.keys(recomputed.noteDiffs).length > 0 ||
    recomputed.trackChanges.length > 0 ||
    recomputed.fxChanges.length > 0;
  return { nextProject: currentProject, nextDiff: hasRemaining ? recomputed : null };
}

// Per-clip partial diff revert: restore clip in currentProject back to beforeProject's version
export function revertClipInDiff(
  currentProject: Project,
  diff: PendingDiff,
  clipId: string,
): { nextProject: Project; nextDiff: PendingDiff | null } {
  const nextCurrent = structuredClone(currentProject);
  const origClip = diff.beforeProject.clips.find((c) => c.id === clipId);
  if (origClip) {
    const idx = nextCurrent.clips.findIndex((c) => c.id === clipId);
    if (idx !== -1) nextCurrent.clips[idx] = structuredClone(origClip);
    else nextCurrent.clips.push(structuredClone(origClip));
  } else {
    nextCurrent.clips = nextCurrent.clips.filter((c) => c.id !== clipId);
  }
  const recomputed = computeProjectDiff(diff.beforeProject, nextCurrent, diff.threadId, diff.summary);
  const hasRemaining =
    Object.keys(recomputed.noteDiffs).length > 0 ||
    recomputed.trackChanges.length > 0 ||
    recomputed.fxChanges.length > 0;
  return { nextProject: nextCurrent, nextDiff: hasRemaining ? recomputed : null };
}
