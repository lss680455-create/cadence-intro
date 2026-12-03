import type { NoteRoot, ScaleType } from '../types/daw';

export const NOTE_NAMES: NoteRoot[] = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export const SCALE_INTERVALS: Record<ScaleType, number[]> = {
  Major: [0, 2, 4, 5, 7, 9, 11],
  Minor: [0, 2, 3, 5, 7, 8, 10],
  Dorian: [0, 2, 3, 5, 7, 9, 10],
  Mixolydian: [0, 2, 4, 5, 7, 9, 10],
  'Harmonic Minor': [0, 2, 3, 5, 7, 8, 11],
  'Pentatonic Minor': [0, 3, 5, 7, 10],
  'Pentatonic Major': [0, 2, 4, 7, 9],
};

export interface DrumLane {
  pitch: number;
  name: string;
  short: string;
}

export const DRUM_LANES: DrumLane[] = [
  { pitch: 51, name: 'Ride Cymbal', short: 'RDE' },
  { pitch: 49, name: 'Crash Cymbal', short: 'CRS' },
  { pitch: 46, name: 'Open Hi-Hat', short: 'OHH' },
  { pitch: 44, name: 'Pedal Hi-Hat', short: 'PHH' },
  { pitch: 42, name: 'Closed Hi-Hat', short: 'CHH' },
  { pitch: 50, name: 'High Tom', short: 'HTM' },
  { pitch: 47, name: 'Mid Tom', short: 'MTM' },
  { pitch: 45, name: 'Low Tom', short: 'LTM' },
  { pitch: 43, name: 'Floor Tom', short: 'FTM' },
  { pitch: 56, name: 'Cowbell / Perc', short: 'CWB' },
  { pitch: 39, name: 'Hand Clap', short: 'CLP' },
  { pitch: 37, name: 'Rimshot', short: 'RIM' },
  { pitch: 38, name: 'Snare Drum', short: 'SNR' },
  { pitch: 36, name: 'Kick Drum', short: 'KCK' },
];

export function getQuarterBeatsPerBar(timeSignature: [number, number]): number {
  const [num, den] = timeSignature;
  return Math.max(0.5, num * (4 / Math.max(1, den)));
}

export function midiToNoteName(midi: number): string {
  const octave = Math.floor(midi / 12) - 1;
  const name = NOTE_NAMES[((midi % 12) + 12) % 12];
  return `${name}${octave}`;
}

export function noteNameToMidi(noteName: string): number {
  const match = /^([A-Ga-g])([#b]?)(-?\d+)$/.exec(noteName.trim());
  if (!match) return 60;
  const baseMap: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  let pitchClass = baseMap[match[1].toUpperCase()] ?? 0;
  if (match[2] === '#') pitchClass += 1;
  if (match[2] === 'b') pitchClass -= 1;
  const octave = parseInt(match[3], 10);
  return Math.max(0, Math.min(127, (octave + 1) * 12 + pitchClass));
}

export function isBlackKey(midi: number): boolean {
  const pc = ((midi % 12) + 12) % 12;
  return pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10;
}

export function isInScale(midi: number, root: NoteRoot, scale: ScaleType): boolean {
  const rootPc = NOTE_NAMES.indexOf(root);
  const intervals = SCALE_INTERVALS[scale] ?? SCALE_INTERVALS.Minor;
  const pc = (((midi - rootPc) % 12) + 12) % 12;
  return intervals.includes(pc);
}

export function getScaleNoteSet(root: NoteRoot, scale: ScaleType): Set<number> {
  const rootPc = NOTE_NAMES.indexOf(root);
  const intervals = SCALE_INTERVALS[scale] ?? SCALE_INTERVALS.Minor;
  return new Set(intervals.map((i) => (rootPc + i) % 12));
}

export function getScaleAuditionChord(root: NoteRoot, scale: ScaleType): number[] {
  const rootPc = Math.max(0, NOTE_NAMES.indexOf(root));
  const base = 48 + rootPc; // C3..B3
  const intervals = SCALE_INTERVALS[scale] ?? SCALE_INTERVALS.Minor;
  const third = intervals[2] ?? 3;
  const fifth = intervals[4] ?? 7;
  const seventh = intervals[6] ?? 10;
  return [base, base + fifth, base + 12 + third, base + 12 + seventh];
}

export function formatBarBeatTick(beatPos: number, beatsPerBarOrSig: number | [number, number] = 4): string {
  const beatsPerBar = Array.isArray(beatsPerBarOrSig)
    ? getQuarterBeatsPerBar(beatsPerBarOrSig)
    : beatsPerBarOrSig;
  const safe = Math.max(0, beatPos);
  const bar = Math.floor(safe / beatsPerBar) + 1;
  const inBar = safe - (bar - 1) * beatsPerBar;
  const beatInBar = Math.floor(inBar) + 1;
  const tick = Math.floor((inBar - Math.floor(inBar)) * 480);
  return `${String(bar).padStart(3, '0')}:${String(beatInBar).padStart(2, '0')}:${String(tick).padStart(3, '0')}`;
}

export function formatSeconds(beatPos: number, bpm: number): string {
  const sec = Math.max(0, (beatPos / Math.max(20, bpm)) * 60);
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

export function detectChordLabel(pitches: number[]): string {
  if (pitches.length === 0) return '—';
  const uniquePcs = Array.from(new Set(pitches.map((p) => ((p % 12) + 12) % 12))).sort((a, b) => a - b);
  if (uniquePcs.length === 1) return NOTE_NAMES[uniquePcs[0]];
  if (uniquePcs.length === 2) return `${NOTE_NAMES[uniquePcs[0]]}5`;

  for (const root of uniquePcs) {
    const rel = new Set(uniquePcs.map((pc) => (pc - root + 12) % 12));
    if (rel.has(4) && rel.has(7)) {
      if (rel.has(11) && rel.has(2)) return `${NOTE_NAMES[root]}maj9`;
      if (rel.has(11)) return `${NOTE_NAMES[root]}maj7`;
      if (rel.has(10)) return `${NOTE_NAMES[root]}7`;
      return `${NOTE_NAMES[root]}`;
    }
    if (rel.has(3) && rel.has(7)) {
      if (rel.has(10) && rel.has(2)) return `${NOTE_NAMES[root]}m9`;
      if (rel.has(10)) return `${NOTE_NAMES[root]}m7`;
      return `${NOTE_NAMES[root]}m`;
    }
  }
  const sorted = [...pitches].sort((a, b) => a - b);
  return `${NOTE_NAMES[((sorted[0] % 12) + 12) % 12]} voicing`;
}
