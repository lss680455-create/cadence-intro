// Ported & adapted from oweovan-dev/music-skill (musiclib/blocks.py + references/drum-statistics.json, MIT)
import { nextId } from '../data/demoProject';
import { DRUM_FEEL_PROFILES, type DrumFeelProfile } from '../data/musicSkillKnowledge';
import type { MidiNote } from '../types/daw';
import { parseChordSymbol } from './musicSkillVoicing';

function hashSeed(input: string | number): number {
  const str = String(input);
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeRng(seedKey: string): () => number {
  let s = hashSeed(seedKey) || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type BassFigureType =
  | 'root'
  | 'root_fifth'
  | 'eighths'
  | 'octaves'
  | 'kick_sync'
  | 'funk'
  | 'bossa'
  | 'walking';

export interface DrumGrooveOptions {
  feel?: string;
  lengthBars: number;
  beatsPerBar: number;
  complexity?: number; // 0..1
  intensity?: number; // 0..1
  fillAtEnd?: boolean;
  cymbal?: 'closed_hat' | 'ride';
  seed?: string | number;
}

export function generateGrooveDrumNotes(opts: DrumGrooveOptions): {
  notes: MidiNote[];
  feelUsed: string;
} {
  const feelKey = opts.feel && DRUM_FEEL_PROFILES[opts.feel] ? opts.feel : 'hiphop';
  const profile: DrumFeelProfile = DRUM_FEEL_PROFILES[feelKey];
  const complexity = Math.max(0.1, Math.min(1, opts.complexity ?? 0.55));
  const intensity = Math.max(0.1, Math.min(1, opts.intensity ?? 0.72));
  const fillAtEnd = opts.fillAtEnd ?? true;
  const rng = makeRng(`${opts.seed ?? 'cadence'}:drums:${feelKey}`);

  const stepsPerBar = Math.max(4, Math.round(opts.beatsPerBar * 4));
  const stepDur = opts.beatsPerBar / stepsPerBar;
  const velScale = 0.68 + intensity * 0.42;

  const kickProbs = profile.onset.kick ?? [];
  const snareProbs = profile.onset.snare ?? [];
  const hatProbs =
    opts.cymbal === 'ride'
      ? profile.onset.ride ?? profile.onset.hat_closed ?? []
      : profile.onset.hat_closed ?? [];
  const openHatProbs = profile.onset.hat_open ?? [];

  const cymbalPitch = opts.cymbal === 'ride' ? 51 : 42;
  const cymbalBaseVel = opts.cymbal === 'ride' ? profile.medianVel.ride : profile.medianVel.hat_closed;

  const notes: MidiNote[] = [];

  for (let bar = 0; bar < opts.lengthBars; bar += 1) {
    const barBeatOffset = bar * opts.beatsPerBar;
    const isFillBar = fillAtEnd && opts.lengthBars >= 2 && (bar === opts.lengthBars - 1 || (bar + 1) % 8 === 0);

    for (let s = 0; s < stepsPerBar; s += 1) {
      const idx = s % 16;
      const beatPos = Number((barBeatOffset + s * stepDur).toFixed(4));

      // Fill override in last 2 beats of phrase-ending bar (Dow 2010: hi-hat stops during tom fill)
      if (isFillBar && s >= Math.max(4, stepsPerBar - 4)) {
        const fillStep = s - (stepsPerBar - 4);
        const tomPitches = [50, 47, 45, 38];
        const pitch = tomPitches[fillStep % tomPitches.length];
        const vel = Math.min(122, Math.round((86 + fillStep * 7) * velScale));
        notes.push({
          id: nextId('note'),
          pitch,
          startBeat: beatPos,
          durationBeats: 0.22,
          velocity: vel,
          salience: 'fill',
        });
        if (s === stepsPerBar - 4) {
          notes.push({
            id: nextId('note'),
            pitch: 36,
            startBeat: beatPos,
            durationBeats: 0.3,
            velocity: Math.min(120, Math.round(profile.medianVel.kick * velScale)),
            salience: 'core',
          });
        }
        continue;
      }

      // Kick from Groove MIDI empirical probability
      const kp = kickProbs[idx] ?? (idx === 0 ? 0.9 : 0);
      const kickThreshold = 0.72 - complexity * 0.42;
      if (idx === 0 || kp >= kickThreshold || (kp > 0.2 && rng() < kp * complexity)) {
        const vel = Math.max(48, Math.min(124, Math.round((profile.medianVel.kick + (idx === 0 ? 12 : 0)) * velScale)));
        notes.push({
          id: nextId('note'),
          pitch: 36,
          startBeat: beatPos,
          durationBeats: 0.32,
          velocity: vel,
          salience: 'core',
        });
      }

      // Snare backbeat & ghost notes
      const sp = snareProbs[idx] ?? 0;
      const isBackbeat = idx === 4 || idx === 12;
      if (isBackbeat && profile.backbeatShare >= 0.25) {
        const vel = Math.max(58, Math.min(122, Math.round((profile.medianVel.snare + 14) * velScale)));
        notes.push({
          id: nextId('note'),
          pitch: 38,
          startBeat: beatPos,
          durationBeats: 0.28,
          velocity: vel,
          salience: 'core',
        });
      } else if (!isBackbeat && sp >= 0.14 && complexity >= 0.45 && rng() < sp * complexity * 0.75) {
        // Ghost note at lower velocity
        notes.push({
          id: nextId('note'),
          pitch: 38,
          startBeat: beatPos,
          durationBeats: 0.16,
          velocity: Math.max(28, Math.min(62, Math.round(38 * velScale))),
          salience: 'ghost',
        });
      }

      // Cymbal / Hi-hat with weak-hand alternation & open-hat lift on last upbeat
      const hp = hatProbs[idx] ?? 0;
      const op = openHatProbs[idx] ?? 0;
      const isLastUpbeat = idx === stepsPerBar - 2 && complexity >= 0.5;
      if (isLastUpbeat && (op > 0.08 || rng() < 0.55)) {
        notes.push({
          id: nextId('note'),
          pitch: 46,
          startBeat: beatPos,
          durationBeats: 0.4,
          velocity: Math.max(45, Math.min(104, Math.round(profile.medianVel.hat_open * velScale))),
          salience: 'guide',
        });
      } else if (idx % 2 === 0 || (complexity >= 0.5 && hp >= 0.24) || rng() < hp * complexity) {
        const weakHand = idx % 2 === 1 ? 0.72 : 1.0;
        const twoBarLift = bar % 2 === 1 && idx === 0 ? 1.08 : 1.0;
        notes.push({
          id: nextId('note'),
          pitch: cymbalPitch,
          startBeat: beatPos,
          durationBeats: 0.18,
          velocity: Math.max(32, Math.min(112, Math.round(cymbalBaseVel * velScale * weakHand * twoBarLift))),
          salience: idx % 2 === 0 ? 'guide' : 'ghost',
        });
      }
    }

    // Crash on bar 0 downbeat when multi-bar phrase
    if (bar === 0 && opts.lengthBars >= 4) {
      notes.push({
        id: nextId('note'),
        pitch: 49,
        startBeat: 0,
        durationBeats: 0.9,
        velocity: Math.max(60, Math.min(114, Math.round(90 * velScale))),
        salience: 'guide',
      });
    }
  }

  return { notes, feelUsed: feelKey };
}

export interface BassGrooveOptions {
  chords: string[];
  figure?: BassFigureType;
  beatsPerBar: number;
  intensity?: number;
  seed?: string | number;
  lowMidi?: number;
  highMidi?: number;
}

function fitBassPitch(pc: number, low = 31, high = 52): number {
  let p = 36 + (((pc % 12) + 12) % 12);
  while (p < low) p += 12;
  while (p > high) p -= 12;
  return Math.max(low, Math.min(high, p));
}

export function generateBassGrooveNotes(opts: BassGrooveOptions): MidiNote[] {
  const figure = opts.figure ?? 'root_fifth';
  const low = opts.lowMidi ?? 31;
  const high = opts.highMidi ?? 53;
  const baseVel = Math.round(74 + Math.max(0, Math.min(1, opts.intensity ?? 0.75)) * 28);
  const rng = makeRng(`${opts.seed ?? 'cadence'}:bass:${figure}`);
  const bpb = opts.beatsPerBar;
  const notes: MidiNote[] = [];

  for (let barIdx = 0; barIdx < opts.chords.length; barIdx += 1) {
    const sym = opts.chords[barIdx];
    const parsed = parseChordSymbol(sym);
    const rootPc = parsed ? parsed.bass : 0;
    const fifthPc = parsed ? (parsed.root + 7) % 12 : 7;
    const thirdPc = parsed
      ? (parsed.root + (parsed.intervals.includes(3) ? 3 : parsed.intervals.includes(4) ? 4 : 7)) % 12
      : 4;
    const nextParsed = barIdx + 1 < opts.chords.length ? parseChordSymbol(opts.chords[barIdx + 1]) : null;
    const nextRoot = nextParsed ? fitBassPitch(nextParsed.bass, low, high) : null;

    const root = fitBassPitch(rootPc, low, high);
    const fifth = fitBassPitch(fifthPc, low, high);
    const third = fitBassPitch(thirdPc, low, high);
    const barStart = barIdx * bpb;

    const push = (offset: number, pitch: number, dur: number, velDelta = 0) => {
      if (offset >= bpb - 0.05) return;
      notes.push({
        id: nextId('note'),
        pitch,
        startBeat: Number((barStart + offset).toFixed(4)),
        durationBeats: Number(Math.max(0.15, Math.min(dur, bpb - offset - 0.03)).toFixed(4)),
        velocity: Math.max(40, Math.min(122, baseVel + velDelta)),
      });
    };

    if (figure === 'root') {
      push(0, root, bpb * 0.92, 6);
    } else if (figure === 'root_fifth') {
      push(0, root, Math.min(1.85, bpb * 0.46), 8);
      if (bpb >= 3) push(bpb / 2, fifth, Math.min(1.6, bpb * 0.42), -4);
    } else if (figure === 'octaves') {
      const oct = root + 12 <= high + 5 ? root + 12 : root;
      for (let step = 0; step < Math.floor(bpb * 2); step += 1) {
        push(step * 0.5, step % 2 === 0 ? root : oct, 0.38, step % 2 === 0 ? 6 : -6);
      }
    } else if (figure === 'eighths') {
      for (let step = 0; step < Math.floor(bpb * 2); step += 1) {
        const velD = step === 0 ? 8 : step % 2 === 1 ? -10 : -2;
        push(step * 0.5, root, 0.42, velD);
      }
    } else if (figure === 'bossa') {
      push(0, root, 1.35, 8);
      push(1.5, fifth, 0.45, -4);
      if (bpb >= 3.5) push(2, fifth, 1.35, 4);
      if (bpb >= 4) push(3.5, root, 0.4, -6);
    } else if (figure === 'funk') {
      push(0, root, 0.65, 10);
      push(0.75, root, 0.35, -6);
      push(1.5, fifth, 0.45, 2);
      if (bpb >= 3.5) {
        push(2.5, third, 0.45, -2);
        push(3.25, fifth, 0.35, 0);
      }
    } else if (figure === 'walking') {
      const approach = nextRoot !== null ? (nextRoot > root ? nextRoot - 2 : nextRoot + 2) : fifth;
      const walkPitches = [root, third, fifth, Math.max(low, Math.min(high, approach))];
      for (let beat = 0; beat < Math.floor(bpb); beat += 1) {
        push(beat, walkPitches[beat % walkPitches.length], 0.9, beat === 0 ? 6 : -4);
      }
    } else {
      // kick_sync
      push(0, root, 1.35, 10);
      push(1.5, root, 0.75, -2);
      if (bpb >= 3.5) {
        push(2.5, rng() > 0.45 ? fifth : root, 0.9, 4);
      }
    }
  }

  return notes;
}
