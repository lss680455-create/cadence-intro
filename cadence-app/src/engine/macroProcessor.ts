import type { MacroControlValues } from '../types/agent';
import type { MidiNote, Project } from '../types/daw';
import { nextId } from '../data/demoProject';
import { getQuarterBeatsPerBar, isInScale } from '../utils/musicTheory';
import { enforceMidiGuardrails } from './guardrails';

export const DEFAULT_MACRO_VALUES: MacroControlValues = {
  rhythmDensity: 0,
  swingPercent: 0,
  brightness: 0,
  fxWetMix: 100,
};

/** Computes deterministic rhythmic salience in [0.1, 1.0] for density pruning/expansion. */
export function scoreNoteSalience(note: MidiNote, isDrums: boolean): number {
  if (note.salience === 'core') return 1.0;
  if (note.salience === 'guide') return 0.75;
  if (note.salience === 'ghost') return 0.3;
  if (note.salience === 'fill') return 0.25;

  const beatInBar = ((note.startBeat % 4) + 4) % 4;
  const distToDownbeat = Math.min(beatInBar, 4 - beatInBar);
  if (isDrums) {
    if (note.pitch === 36 && distToDownbeat < 0.08) return 1.0;
    if (note.pitch === 38 && (Math.abs(beatInBar - 1) < 0.08 || Math.abs(beatInBar - 3) < 0.08)) return 0.95;
    if (note.pitch === 36 || note.pitch === 38) return 0.78;
    if (Math.abs((beatInBar * 2) % 1) < 0.08) return 0.55;
    return 0.28;
  }

  if (distToDownbeat < 0.08) return 0.96;
  if (Math.abs(beatInBar - Math.round(beatInBar)) < 0.08) return 0.76;
  if (note.velocity >= 85) return 0.65;
  if (Math.abs((beatInBar * 2) % 1) < 0.08) return 0.5;
  return 0.3;
}

/**
 * Pure 60fps real-time macro processor: transforms MIDI density/swing and FX brightness/wetness
 * completely in-memory with zero network calls.
 */
export function applyMacrosToProject(
  baseProject: Project,
  macros: MacroControlValues,
  scope?: { trackIds?: string[]; barRange?: [number, number] },
): Project {
  const next = structuredClone(baseProject);
  const trackScope = scope?.trackIds && scope.trackIds.length > 0 ? new Set(scope.trackIds) : null;
  const beatsPerBar = getQuarterBeatsPerBar(next.meta.timeSignature);
  const density = Math.max(-50, Math.min(50, macros.rhythmDensity));
  const swing = Math.max(0, Math.min(75, macros.swingPercent));
  const brightness = Math.max(-50, Math.min(50, macros.brightness));
  const wetScale = Math.max(0, Math.min(1.5, macros.fxWetMix / 100));

  const trackMap = new Map(next.tracks.map((t) => [t.id, t]));

  // 1. Track FX / Brightness / WetMix
  next.tracks = next.tracks.map((tr) => {
    if (tr.locked || (trackScope && !trackScope.has(tr.id))) return tr;

    const updatedMacros = { ...tr.instrumentMacros };
    if (brightness !== 0) {
      if (typeof updatedMacros.tone === 'number') {
        updatedMacros.tone = Math.max(5, Math.min(100, Math.round(updatedMacros.tone + brightness * 0.7)));
      }
      if (typeof updatedMacros.cutoff === 'number') {
        updatedMacros.cutoff = Math.max(5, Math.min(100, Math.round(updatedMacros.cutoff + brightness * 0.7)));
      }
    }

    const updatedFx = tr.fxChain.map((fx) => {
      const nextMix = Math.max(0, Math.min(100, Math.round(fx.mix * wetScale)));
      if (brightness === 0) return { ...fx, mix: nextMix };
      if (fx.fxTypeId === 'fx_eq') {
        return {
          ...fx,
          mix: nextMix,
          params: fx.params.map((p) =>
            p.id === 'highGain'
              ? { ...p, value: Math.max(p.min, Math.min(p.max, Number((p.value + brightness * 0.14).toFixed(1)))) }
              : p,
          ),
        };
      }
      if (fx.fxTypeId === 'fx_filter') {
        const factor = Math.pow(2, brightness / 35);
        return {
          ...fx,
          mix: nextMix,
          params: fx.params.map((p) =>
            p.id === 'cutoff'
              ? { ...p, value: Math.max(p.min, Math.min(p.max, Math.round(p.value * factor))) }
              : p,
          ),
        };
      }
      return { ...fx, mix: nextMix };
    });

    return {
      ...tr,
      instrumentMacros: updatedMacros,
      fxChain: updatedFx,
      sendReverb: Math.max(0, Math.min(100, Math.round(tr.sendReverb * wetScale))),
      sendDelay: Math.max(0, Math.min(100, Math.round(tr.sendDelay * wetScale))),
    };
  });

  // 2. Clip MIDI Density & Swing
  next.clips = next.clips.map((clip) => {
    const tr = trackMap.get(clip.trackId);
    if (!tr || tr.locked) return clip;
    if (trackScope && !trackScope.has(tr.id)) return clip;
    if (scope?.barRange) {
      const clipEndBar = clip.startBar + clip.lengthBars - 1;
      if (clipEndBar < scope.barRange[0] || clip.startBar > scope.barRange[1]) {
        return clip;
      }
    }

    const isDrums = tr.type === 'drums';
    let notes = clip.notes.map((n) => ({ ...n }));
    const clipBeats = Math.max(beatsPerBar, clip.lengthBars * beatsPerBar);

    if (density < -2) {
      const keepRatio = Math.max(0.28, 1 + density / 70);
      const scored = notes
        .map((n) => ({ n, score: scoreNoteSalience(n, isDrums) }))
        .sort((a, b) => b.score - a.score || a.n.startBeat - b.n.startBeat);
      const keepCount = Math.max(1, Math.round(scored.length * keepRatio));
      notes = scored
        .filter((item, idx) => idx < keepCount || item.score >= 0.9)
        .map((item) => item.n);
    } else if (density > 2) {
      const extraSteps = Math.max(1, Math.round((density / 50) * Math.max(2, clip.lengthBars * 2)));
      if (isDrums) {
        for (let i = 0; i < extraSteps; i += 1) {
          const beat = Number(((i * 0.5 + 0.25) % clipBeats).toFixed(3));
          notes.push({
            id: nextId('note_macro'),
            pitch: i % 4 === 3 ? 38 : 42,
            startBeat: beat,
            durationBeats: 0.2,
            velocity: Math.min(92, 42 + Math.round(density * 0.6)),
            salience: i % 4 === 3 ? 'fill' : 'ghost',
          });
        }
      } else {
        const anchors = notes.filter((n) => scoreNoteSalience(n, false) >= 0.7).slice(0, extraSteps);
        for (let i = 0; i < anchors.length; i += 1) {
          const src = anchors[i];
          const ghostBeat = Number((src.startBeat + 0.5).toFixed(3));
          if (ghostBeat < clipBeats - 0.25) {
            const octavePitch = src.pitch + 12 <= 96 ? src.pitch + 12 : src.pitch;
            const targetPitch = isInScale(octavePitch, next.meta.keyRoot, next.meta.scale) ? octavePitch : src.pitch;
            notes.push({
              id: nextId('note_macro'),
              pitch: targetPitch,
              startBeat: ghostBeat,
              durationBeats: Math.min(0.5, Math.max(0.2, src.durationBeats * 0.5)),
              velocity: Math.max(36, Math.min(90, Math.round(src.velocity * 0.72))),
              salience: 'ghost',
            });
          }
        }
      }
    }

    if (swing > 0) {
      const grid = 0.25;
      notes = notes.map((n) => {
        const stepIdx = Math.round(n.startBeat / grid);
        if (Math.abs(n.startBeat - stepIdx * grid) < 0.04 && stepIdx % 2 === 1) {
          const shift = (swing / 75) * grid * 0.58;
          return { ...n, startBeat: Number((n.startBeat + shift).toFixed(4)) };
        }
        return n;
      });
    }

    return {
      ...clip,
      notes: enforceMidiGuardrails(notes, { isDrums }),
    };
  });

  return next;
}
