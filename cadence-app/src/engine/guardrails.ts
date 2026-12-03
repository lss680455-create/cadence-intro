import type { PluginFallbackNotice } from '../types/agent';
import type { MidiNote, Project, SoundLibraryItem, TrackFxInstance } from '../types/daw';
import { buildFxInstance } from '../data/demoProject';
import { FX_LIBRARY } from '../data/fxLibrary';
import { INITIAL_SOUND_LIBRARY } from '../data/soundLibrary';
import { noteNameToMidi } from '../utils/musicTheory';

export interface MidiGuardrailOptions {
  pitchRange?: [string, string];
  isDrums?: boolean;
  lockedNoteIds?: Set<string>;
}

/**
 * Deterministic MIDI guardrail:
 * - Clamps pitch [0..127], velocity [1..127], durationBeats >= 0.0625, startBeat >= 0
 * - Optionally octave-folds unlocked notes into instrument pitchRange (non-drum)
 * - Deduplicates same-pitch near-simultaneous notes (keeping locked or higher-velocity notes)
 * - Trims same-pitch overlaps cleanly without deleting locked notes
 */
export function enforceMidiGuardrails(notes: MidiNote[], opts?: MidiGuardrailOptions): MidiNote[] {
  const lockedIds = opts?.lockedNoteIds;
  let minPitch = 0;
  let maxPitch = 127;
  if (!opts?.isDrums && opts?.pitchRange && opts.pitchRange.length === 2) {
    const lo = noteNameToMidi(opts.pitchRange[0]);
    const hi = noteNameToMidi(opts.pitchRange[1]);
    if (hi > lo) {
      minPitch = lo;
      maxPitch = hi;
    }
  }

  const sanitized: MidiNote[] = notes.map((n) => {
    const isLocked = Boolean(lockedIds?.has(n.id));
    let pitch = Math.max(0, Math.min(127, Math.round(n.pitch)));
    if (!isLocked && !opts?.isDrums && (pitch < minPitch || pitch > maxPitch)) {
      while (pitch < minPitch && pitch + 12 <= 127) pitch += 12;
      while (pitch > maxPitch && pitch - 12 >= 0) pitch -= 12;
      pitch = Math.max(minPitch, Math.min(maxPitch, pitch));
    }
    return {
      ...n,
      pitch,
      startBeat: Math.max(0, Number(n.startBeat.toFixed(4))),
      durationBeats: Math.max(0.0625, Number(n.durationBeats.toFixed(4))),
      velocity: Math.max(1, Math.min(127, Math.round(n.velocity))),
    };
  });

  // Sort by pitch, startBeat, locked-first, velocity-desc
  sanitized.sort((a, b) => {
    if (a.pitch !== b.pitch) return a.pitch - b.pitch;
    if (Math.abs(a.startBeat - b.startBeat) > 0.0001) return a.startBeat - b.startBeat;
    const aLocked = lockedIds?.has(a.id) ? 1 : 0;
    const bLocked = lockedIds?.has(b.id) ? 1 : 0;
    if (aLocked !== bLocked) return bLocked - aLocked;
    return b.velocity - a.velocity;
  });

  const out: MidiNote[] = [];
  for (const note of sanitized) {
    const prev = out.length > 0 ? out[out.length - 1] : null;
    if (prev && prev.pitch === note.pitch && !prev.muted && !note.muted) {
      const delta = note.startBeat - prev.startBeat;
      if (delta < 0.03125) {
        // Near-duplicate same-pitch note: keep locked/louder one
        const prevLocked = Boolean(lockedIds?.has(prev.id));
        const curLocked = Boolean(lockedIds?.has(note.id));
        if (curLocked && !prevLocked) {
          out[out.length - 1] = note;
        }
        continue;
      }
      const prevEnd = prev.startBeat + prev.durationBeats;
      if (prevEnd > note.startBeat) {
        prev.durationBeats = Math.max(0.0625, Number((note.startBeat - prev.startBeat).toFixed(4)));
      }
    }
    out.push(note);
  }

  return out.sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);
}

/** Apply MIDI constraints to edited clips using the project's current instrument assignments. */
export function guardProjectClips(
  project: Project,
  clipIds: ReadonlySet<string>,
  soundLibrary: SoundLibraryItem[],
): Project {
  if (clipIds.size === 0) return project;
  const tracks = new Map(project.tracks.map((track) => [track.id, track]));
  return {
    ...project,
    clips: project.clips.map((clip) => {
      if (!clipIds.has(clip.id)) return clip;
      const track = tracks.get(clip.trackId);
      const sound = track ? soundLibrary.find((item) => item.id === track.instrumentId) : undefined;
      return {
        ...clip,
        notes: enforceMidiGuardrails(clip.notes, {
          isDrums: track?.type === 'drums',
          pitchRange: sound?.pitchRange,
        }),
      };
    }),
  };
}

function clampFxChainSafety(chain: TrackFxInstance[]): TrackFxInstance[] {
  return chain.map((fx) => {
    if (fx.fxTypeId === 'fx_eq') {
      return {
        ...fx,
        mix: Math.max(0, Math.min(100, fx.mix)),
        params: fx.params.map((p) => {
          if (p.id === 'lowGain' || p.id === 'midGain' || p.id === 'highGain') {
            return { ...p, value: Math.max(-18, Math.min(18, p.value)) };
          }
          return { ...p, value: Math.max(p.min, Math.min(p.max, p.value)) };
        }),
      };
    }
    return {
      ...fx,
      mix: Math.max(0, Math.min(100, fx.mix)),
      params: fx.params.map((p) => ({
        ...p,
        value: Math.max(p.min, Math.min(p.max, p.value)),
      })),
    };
  });
}

/**
 * Deterministic audio safety guardrail:
 * - Caps Track/Return/Master volumeDb <= +6.0 dB & single-step positive jump <= +12 dB
 * - Clamps EQ band gains within [-18, +18] dB
 * - Guarantees an active Master Limiter with ceiling <= -0.1 dBFS
 */
export function enforceAudioSafetyGuardrails(beforeProject: Project, afterProject: Project): Project {
  const next = structuredClone(afterProject);
  const beforeTrackMap = new Map(beforeProject.tracks.map((t) => [t.id, t]));
  const beforeReturnMap = new Map(beforeProject.returnBuses.map((r) => [r.id, r]));

  next.tracks = next.tracks.map((tr) => {
    const prev = beforeTrackMap.get(tr.id);
    const maxStepVol = prev ? prev.volumeDb + 12 : 6;
    const volumeDb = Math.max(-60, Math.min(6, Math.min(maxStepVol, tr.volumeDb)));
    return {
      ...tr,
      volumeDb: Number(volumeDb.toFixed(2)),
      pan: Math.max(-100, Math.min(100, tr.pan)),
      sendReverb: Math.max(0, Math.min(100, tr.sendReverb)),
      sendDelay: Math.max(0, Math.min(100, tr.sendDelay)),
      fxChain: clampFxChainSafety(tr.fxChain),
    };
  });

  next.returnBuses = next.returnBuses.map((rb) => {
    const prev = beforeReturnMap.get(rb.id);
    const maxStepVol = prev ? prev.volumeDb + 12 : 6;
    const volumeDb = Math.max(-60, Math.min(6, Math.min(maxStepVol, rb.volumeDb)));
    return {
      ...rb,
      volumeDb: Number(volumeDb.toFixed(2)),
      pan: Math.max(-100, Math.min(100, rb.pan)),
      fxChain: clampFxChainSafety(rb.fxChain),
    };
  });

  const maxMasterStep = beforeProject.master.volumeDb + 12;
  next.master.volumeDb = Number(Math.max(-60, Math.min(6, Math.min(maxMasterStep, next.master.volumeDb))).toFixed(2));
  next.master.fxChain = clampFxChainSafety(next.master.fxChain);

  const limiterIdx = next.master.fxChain.findIndex((fx) => fx.fxTypeId === 'fx_limiter');
  if (limiterIdx === -1) {
    next.master.fxChain.push(buildFxInstance('fx_limiter', 'Mastering Safe', 100));
  } else {
    const lim = next.master.fxChain[limiterIdx];
    next.master.fxChain[limiterIdx] = {
      ...lim,
      bypassed: false,
      params: lim.params.map((p) =>
        p.id === 'ceiling' ? { ...p, value: Math.min(-0.1, p.value) } : p,
      ),
    };
  }

  return next;
}

const THIRD_PARTY_FX_MAP: Array<{
  pattern: RegExp;
  fxTypeId: string;
  presetName?: string;
}> = [
  { pattern: /valhalla|pro-r|altiverb|lexicon|reverb|plate|hall|room/i, fxTypeId: 'fx_reverb', presetName: 'Lush Rhodes Plate' },
  { pattern: /pro-q|kirchhoff|pultec|neve.*eq|eq/i, fxTypeId: 'fx_eq', presetName: 'Clean Vocal / Keys' },
  { pattern: /pro-c|la-?2a|1176|ssl.*comp|api.*2500|ott|comp/i, fxTypeId: 'fx_comp', presetName: 'Gentle Glue' },
  { pattern: /pro-l|ozone.*max|l2|limiter|maximizer/i, fxTypeId: 'fx_limiter', presetName: 'Mastering Safe' },
  { pattern: /echoboy|h-delay|timeless|delay|echo/i, fxTypeId: 'fx_delay', presetName: 'Dotted 8th Bounce' },
  { pattern: /juno|tal-chorus|chorus|dimension/i, fxTypeId: 'fx_chorus', presetName: 'Mode I Subtle' },
  { pattern: /decapitator|saturn|trash|sausage|saturat|overdrive|tube/i, fxTypeId: 'fx_sat', presetName: 'Warm Bass Grit' },
  { pattern: /rc-?20|sketchcassette|vinyl|lofi|lo-fi|tape/i, fxTypeId: 'fx_lofi', presetName: 'Cassette Warmth' },
  { pattern: /autofilter|volcano|microfilter|filter|lowpass/i, fxTypeId: 'fx_filter', presetName: 'Warm Open' },
];

export interface FallbackResolution {
  kind: 'fx' | 'instrument';
  fallbackId: string;
  fallbackName: string;
  presetName?: string;
  notice: PluginFallbackNotice | null;
}

/**
 * Resolves a requested third-party FX or instrument name against Cadence stock DSP FX
 * and the local scanned SoundLibraryItem catalog, returning a user-facing notice when mapped.
 */
export function resolvePluginFallback(
  requestedName: string,
  soundLibrary: SoundLibraryItem[] = INITIAL_SOUND_LIBRARY,
): FallbackResolution {
  const q = requestedName.trim();
  const qLower = q.toLowerCase();

  // Exact or close FX match
  const exactFx = FX_LIBRARY.find(
    (f) => f.id.toLowerCase() === qLower || f.name.toLowerCase() === qLower || f.type.toLowerCase() === qLower,
  );
  if (exactFx) {
    return { kind: 'fx', fallbackId: exactFx.id, fallbackName: exactFx.name, notice: null };
  }

  // Exact or close instrument match
  const exactInst = soundLibrary.find(
    (s) => s.id.toLowerCase() === qLower || s.name.toLowerCase() === qLower,
  );
  if (exactInst) {
    return { kind: 'instrument', fallbackId: exactInst.id, fallbackName: exactInst.name, notice: null };
  }

  // Third-party FX mapping dictionary
  for (const entry of THIRD_PARTY_FX_MAP) {
    if (entry.pattern.test(q)) {
      const fxDef = FX_LIBRARY.find((f) => f.id === entry.fxTypeId) ?? FX_LIBRARY[0];
      return {
        kind: 'fx',
        fallbackId: fxDef.id,
        fallbackName: fxDef.name,
        presetName: entry.presetName,
        notice: {
          requested: q,
          fallbackId: fxDef.id,
          fallbackName: `${fxDef.name}${entry.presetName ? ` (${entry.presetName})` : ''}`,
          reason: `未检测到外部插件 "${q}"，已自动降级为 Cadence 内置 DSP ${fxDef.name}。`,
        },
      };
    }
  }

  // Third-party Synth / Instrument semantic fallback (prefers Surge XT / SF2 if installed)
  const keywords = qLower.split(/[^a-z0-9\u4e00-\u9fa5]+/).filter(Boolean);
  let bestSound: SoundLibraryItem | undefined;
  let bestScore = -1;
  for (const item of soundLibrary) {
    let score = 0;
    const hay = `${item.name} ${item.category} ${item.synthProfile} ${item.tags.join(' ')}`.toLowerCase();
    for (const kw of keywords) {
      if (hay.includes(kw)) score += 3;
    }
    if (item.source === 'surge' || item.source === 'sf2') score += 1;
    if (score > bestScore) {
      bestScore = score;
      bestSound = item;
    }
  }

  const chosen = bestSound ?? soundLibrary[0];
  return {
    kind: 'instrument',
    fallbackId: chosen.id,
    fallbackName: chosen.name,
    notice: {
      requested: q,
      fallbackId: chosen.id,
      fallbackName: chosen.name,
      reason: `未检测到外部音源 "${q}"，已映射至本地可用音色 "${chosen.name}" [${chosen.source.toUpperCase()}]。`,
    },
  };
}

function fnv1aHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function computeProjectEntityHashes(project: Project): {
  clipHashes: Record<string, string>;
  trackHashes: Record<string, string>;
  globalHash: string;
} {
  const clipHashes: Record<string, string> = {};
  for (const clip of project.clips) {
    clipHashes[clip.id] = fnv1aHash(JSON.stringify(clip));
  }
  const trackHashes: Record<string, string> = {};
  for (const tr of project.tracks) {
    trackHashes[tr.id] = fnv1aHash(JSON.stringify(tr));
  }
  const globalHash = fnv1aHash(
    JSON.stringify({
      meta: project.meta,
      master: project.master,
      returnBuses: project.returnBuses,
      sections: project.sections ?? [],
      automationLanes: project.automationLanes ?? [],
      chordTrack: project.chordTrack,
      markers: project.markers,
    }),
  );
  return { clipHashes, trackHashes, globalHash };
}
