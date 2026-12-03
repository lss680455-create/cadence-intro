// Ported & adapted from oweovan-dev/music-skill (musiclib/voicing.py & musiclib/harmony.py, MIT)
import type { Project } from '../types/daw';

const PCS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

export const CHORD_QUALITIES: Record<string, number[]> = {
  '': [0, 4, 7],
  maj: [0, 4, 7],
  M: [0, 4, 7],
  m: [0, 3, 7],
  min: [0, 3, 7],
  '-': [0, 3, 7],
  '5': [0, 7],
  '6': [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  '7': [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  M7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  min7: [0, 3, 7, 10],
  '-7': [0, 3, 7, 10],
  mMaj7: [0, 3, 7, 11],
  mmaj7: [0, 3, 7, 11],
  '9': [0, 4, 7, 10, 2],
  maj9: [0, 4, 7, 11, 2],
  M9: [0, 4, 7, 11, 2],
  m9: [0, 3, 7, 10, 2],
  add9: [0, 4, 7, 2],
  madd9: [0, 3, 7, 2],
  '6/9': [0, 4, 7, 9, 2],
  '69': [0, 4, 7, 9, 2],
  '11': [0, 4, 7, 10, 2, 5],
  m11: [0, 3, 7, 10, 2, 5],
  '13': [0, 4, 7, 10, 2, 9],
  maj13: [0, 4, 7, 11, 2, 9],
  m13: [0, 3, 7, 10, 2, 9],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  sus: [0, 5, 7],
  '7sus4': [0, 5, 7, 10],
  '7sus': [0, 5, 7, 10],
  '9sus4': [0, 5, 7, 10, 2],
  dim: [0, 3, 6],
  o: [0, 3, 6],
  dim7: [0, 3, 6, 9],
  o7: [0, 3, 6, 9],
  m7b5: [0, 3, 6, 10],
  ø: [0, 3, 6, 10],
  ø7: [0, 3, 6, 10],
  aug: [0, 4, 8],
  '+': [0, 4, 8],
  '7#5': [0, 4, 8, 10],
  '+7': [0, 4, 8, 10],
  '7b5': [0, 4, 6, 10],
  '7b9': [0, 4, 7, 10, 1],
  '7#9': [0, 4, 7, 10, 3],
  '7#11': [0, 4, 7, 10, 6],
  'maj7#11': [0, 4, 7, 11, 6],
  '7b13': [0, 4, 7, 10, 8],
  '9#11': [0, 4, 7, 10, 2, 6],
  'maj9#11': [0, 4, 7, 11, 2, 6],
  'maj13#11': [0, 4, 7, 11, 2, 6, 9],
  '6/9#11': [0, 4, 7, 9, 2, 6],
  '69#11': [0, 4, 7, 9, 2, 6],
  '13sus': [0, 5, 7, 10, 2, 9],
  '13sus4': [0, 5, 7, 10, 2, 9],
};

// Robin Hoffmann's low interval limits: lowest MIDI pitch for the lower note of an interval (semitones)
export const LOW_INTERVAL_LIMITS: Record<number, number> = {
  1: 52,
  2: 51,
  3: 48,
  4: 46,
  5: 46,
  6: 46,
  7: 34,
  8: 43,
  9: 41,
  10: 41,
  11: 41,
  13: 40,
  14: 39,
  15: 36,
  16: 34,
};

export interface ParsedChord {
  symbol: string;
  sounding: string;
  root: number;
  bass: number;
  quality: string;
  intervals: number[];
  pcs: Set<number>;
}

function parsePitchClass(name: string): number {
  let v = PCS[name[0].toUpperCase()] ?? 0;
  for (const ch of name.slice(1)) {
    if (ch === '#' || ch === '♯') v += 1;
    else if (ch === 'b' || ch === '♭') v -= 1;
  }
  return ((v % 12) + 12) % 12;
}

export function parseChordSymbol(symbol: string, transpose = 0): ParsedChord | null {
  const cleaned = symbol.trim().replace(/Δ/g, 'maj');
  const m = /^([A-Ga-g][#b♯♭]?)(.*?)(?:\/([A-Ga-g][#b♯♭]?))?$/.exec(cleaned);
  if (!m) return null;
  const quality = m[2];
  const iv = CHORD_QUALITIES[quality];
  if (!iv) return null;
  const root = (((parsePitchClass(m[1]) + transpose) % 12) + 12) % 12;
  const bass = m[3] ? (((parsePitchClass(m[3]) + transpose) % 12) + 12) % 12 : root;
  const sounding =
    transpose === 0
      ? symbol
      : `${NAMES[root]}${quality}${m[3] ? `/${NAMES[bass]}` : ''}`;
  const pcs = new Set<number>(iv.map((i) => (root + i) % 12));
  pcs.add(bass);
  return { symbol, sounding, root, bass, quality, intervals: iv, pcs };
}

export function selectChordPitchClasses(
  symbol: string,
  voices: number,
  options?: { keepRoot?: boolean; thin?: boolean; omit?: number },
): number[] {
  const parsed = parseChordSymbol(symbol);
  if (!parsed) return [0, 4, 7, 10].slice(0, Math.max(1, voices));
  const iv = Array.from(new Set(parsed.intervals));
  const hasThird = iv.some((i) => i === 3 || i === 4);
  const hasColour = iv.some((i) => i === 9 || i === 10 || i === 11);
  const hasMaj7 = iv.includes(11);
  const keepRoot = options?.keepRoot ?? false;

  const rank = (i: number): number => {
    if (i === 7) return hasMaj7 ? 0.5 : 0;
    if (i === 0) return keepRoot ? 9 : hasMaj7 ? 0 : 1;
    if (i === 5 && hasThird) return 2;
    if (i === 2 && hasThird && hasColour) return 3;
    return 9;
  };

  let keep = [...iv].sort((a, b) => rank(a) - rank(b));
  while (keep.length > voices && rank(keep[0]) < 9) {
    keep.shift();
  }
  if (keep.length > voices) {
    const third = [4, 3, 5].find((t) => iv.includes(t)) ?? -1;
    const seventh = [10, 11, 9].find((s) => iv.includes(s)) ?? -1;
    const namedRank = (i: number) =>
      keepRoot && i === 0 ? 0 : i === third ? 1 : i === seventh ? 2 : 3;
    keep = keep.sort((a, b) => namedRank(a) - namedRank(b)).slice(0, voices);
  }
  const omit = options?.omit ?? 0;
  for (let k = 0; k < omit; k += 1) {
    if (keep.length > 1 && rank(keep[0]) < 9) {
      keep.shift();
    }
  }

  const order = [
    ...[0, 7].filter((i) => keep.includes(i)),
    ...keep.filter((i) => i !== 0 && i !== 7 && i !== 3 && i !== 4),
    ...keep.filter((i) => i === 3 || i === 4),
  ];
  const clear = order.filter(
    (i) => !keep.some((j) => j !== i && ((((i - j) % 12) + 12) % 12 === 1 || (((i - j) % 12) + 12) % 12 === 11)),
  );
  const doubling = clear.length > 0 ? clear : order;
  const out = [...keep];
  let rot = 0;
  while (out.length < voices && doubling.length > 0) {
    out.push(doubling[rot % doubling.length]);
    rot += 1;
  }
  return out.map((i) => (parsed.root + i) % 12);
}

function isRub(a: number, b: number): boolean {
  const d = Math.abs(a - b);
  return d === 1 || d === 13;
}

function generateCandidatesForPcs(
  pcs: number[],
  low: number,
  high: number,
  maxGap: number,
  limits: boolean,
  against: number[],
  unisons: boolean,
): number[][] {
  const options = pcs.map((pc) => {
    const list: number[] = [];
    for (let p = low; p <= high; p += 1) {
      if (((p % 12) + 12) % 12 === pc) list.push(p);
    }
    return list;
  });

  const seen = new Set<string>();
  const results: number[][] = [];

  const recurse = (idx: number, current: number[]) => {
    if (results.length >= 240) return;
    if (idx === options.length) {
      const sorted = [...current].sort((a, b) => a - b);
      for (let i = 0; i < sorted.length - 1; i += 1) {
        const diff = sorted[i + 1] - sorted[i];
        if (diff === 0 || diff > maxGap) return;
        if (limits && sorted[i] < (LOW_INTERVAL_LIMITS[diff] ?? 0)) return;
      }
      if (limits) {
        for (let i = 0; i < sorted.length; i += 1) {
          for (let j = i + 1; j < sorted.length; j += 1) {
            if (isRub(sorted[i], sorted[j])) return;
          }
          for (const ag of against) {
            if (isRub(sorted[i], ag) || (!unisons && sorted[i] === ag)) return;
          }
        }
      }
      const key = sorted.join(',');
      if (!seen.has(key)) {
        seen.add(key);
        results.push(sorted);
      }
      return;
    }

    for (const p of options[idx]) {
      if (current.includes(p)) continue;
      current.push(p);
      recurse(idx + 1, current);
      current.pop();
    }
  };

  recurse(0, []);
  return results;
}

function countParallels(a: number[], b: number[]): number {
  let count = 0;
  for (let i = 0; i < a.length; i += 1) {
    for (let j = i + 1; j < a.length; j += 1) {
      const ia = (((a[j] - a[i]) % 12) + 12) % 12;
      const ib = (((b[j] - b[i]) % 12) + 12) % 12;
      if (ia === ib && (ia === 0 || ia === 7)) {
        const si = Math.sign(b[i] - a[i]);
        const sj = Math.sign(b[j] - a[j]);
        if (si !== 0 && si === sj) count += 1;
      }
    }
  }
  return count;
}

const TOP_WEIGHT = 1.5;
const LEAP_COST = 1.0;
const DRIFT_COST = 0.3;
const PARALLEL_COST = 1e6;

export interface VoiceLeadOptions {
  voices?: number;
  low?: number;
  high?: number;
  maxGap?: number;
  against?: number[][];
  ceilings?: (number | null)[];
  keepRoot?: boolean;
  avoidParallels?: boolean;
}

export interface VoiceLeadResult {
  voicings: number[][];
  warnings: string[];
}

export function voiceLeadProgression(symbols: string[], opts?: VoiceLeadOptions): VoiceLeadResult {
  if (symbols.length === 0) return { voicings: [], warnings: [] };
  const voices = Math.max(1, Math.min(6, opts?.voices ?? 4));
  const low = opts?.low ?? 48;
  const high = Math.max(low + 12, opts?.high ?? 79);
  const maxGap = opts?.maxGap ?? 12;
  const keepRoot = opts?.keepRoot ?? false;
  const avoidParallels = opts?.avoidParallels ?? false;
  const warnings: string[] = [];

  const poolPerChord: number[][][] = symbols.map((sym, idx) => {
    const ceiling = opts?.ceilings?.[idx];
    const chordHigh = ceiling !== null && ceiling !== undefined ? Math.max(low + 7, Math.min(high, ceiling)) : high;
    const against = opts?.against?.[idx] ?? [];
    const pcs = selectChordPitchClasses(sym, voices, { keepRoot, thin: true });

    let cand = generateCandidatesForPcs(pcs, low, chordHigh, maxGap, true, against, false);
    if (cand.length > 0) return cand;

    cand = generateCandidatesForPcs(pcs, low, chordHigh, maxGap, true, against, true);
    if (cand.length > 0) return cand;

    cand = generateCandidatesForPcs(pcs, low, chordHigh, maxGap, true, [], true);
    if (cand.length > 0) {
      warnings.push(`${sym}: relaxed cross-part distance to fit range ${low}-${chordHigh}`);
      return cand;
    }

    cand = generateCandidatesForPcs(pcs, low, chordHigh, Math.max(maxGap, 16), false, [], true);
    if (cand.length > 0) {
      warnings.push(`${sym}: relaxed low-interval limits to fit range ${low}-${chordHigh}`);
      return cand;
    }

    // Ultimate deterministic fallback
    const parsed = parseChordSymbol(sym);
    const root = parsed?.root ?? 0;
    const fallbackBase = Math.max(low, Math.min(chordHigh - 12, 48 + root));
    const ivs = (parsed?.intervals ?? [0, 4, 7]).slice(0, voices);
    return [ivs.map((iv) => Math.min(chordHigh, fallbackBase + iv)).sort((a, b) => a - b)];
  });

  const center = (low + high) / 2;
  const nChords = poolPerChord.length;
  const dpCost: number[][] = poolPerChord.map((cands) =>
    cands.map((v) => {
      const mean = v.reduce((a, b) => a + b, 0) / v.length;
      return DRIFT_COST * Math.abs(mean - center);
    }),
  );
  const dpPrev: number[][] = poolPerChord.map((cands) => new Array(cands.length).fill(-1));

  for (let t = 1; t < nChords; t += 1) {
    const prevCands = poolPerChord[t - 1];
    const curCands = poolPerChord[t];
    for (let j = 0; j < curCands.length; j += 1) {
      const b = curCands[j];
      const bMean = b.reduce((s, x) => s + x, 0) / b.length;
      let bestCost = Infinity;
      let bestPrev = 0;
      for (let i = 0; i < prevCands.length; i += 1) {
        const a = prevCands[i];
        let move = 0;
        const kLen = Math.min(a.length, b.length);
        for (let k = 0; k < kLen; k += 1) {
          const d = Math.abs(b[k] - a[k]);
          const w = k === kLen - 1 ? TOP_WEIGHT : 1;
          const leap = d > 5 ? LEAP_COST * (d - 5) : 0;
          move += w * d + leap;
        }
        const par = avoidParallels ? countParallels(a, b) * PARALLEL_COST : 0;
        const total = dpCost[t - 1][i] + move + DRIFT_COST * Math.abs(bMean - center) + par;
        if (total < bestCost) {
          bestCost = total;
          bestPrev = i;
        }
      }
      dpCost[t][j] = bestCost;
      dpPrev[t][j] = bestPrev;
    }
  }

  let bestLast = 0;
  let bestLastCost = Infinity;
  const lastCosts = dpCost[nChords - 1];
  for (let j = 0; j < lastCosts.length; j += 1) {
    if (lastCosts[j] < bestLastCost) {
      bestLastCost = lastCosts[j];
      bestLast = j;
    }
  }

  const chosen: number[][] = new Array(nChords);
  let curIdx = bestLast;
  for (let t = nChords - 1; t >= 0; t -= 1) {
    chosen[t] = poolPerChord[t][curIdx] ?? poolPerChord[t][0];
    curIdx = dpPrev[t][curIdx] >= 0 ? dpPrev[t][curIdx] : 0;
  }

  return { voicings: chosen, warnings };
}

export function collectAgainstPitchesByBar(
  project: Project,
  excludeTrackId: string,
  startBar: number,
  barCount: number,
  beatsPerBar: number,
): { against: number[][]; ceilings: (number | null)[]; hasBass: boolean } {
  const against: number[][] = Array.from({ length: barCount }, () => []);
  const ceilings: (number | null)[] = Array.from({ length: barCount }, () => null);
  let hasBass = false;

  for (const track of project.tracks) {
    if (track.id === excludeTrackId || track.type === 'drums' || track.mute) continue;
    const isBass = /bass|sub/i.test(track.name) || /bass|sub/i.test(track.instrumentId);
    const isLead = /lead|melody|vocal|pluck|sax|violin|flute/i.test(track.name);
    if (isBass) hasBass = true;

    for (const clip of project.clips) {
      if (clip.trackId !== track.id || clip.muted) continue;
      for (const note of clip.notes) {
        if (note.muted) continue;
        const absBar = clip.startBar + Math.floor(note.startBeat / beatsPerBar);
        const relBar = absBar - startBar;
        if (relBar < 0 || relBar >= barCount) continue;
        against[relBar].push(note.pitch);
        if (isLead && note.pitch >= 58) {
          const prevCeil = ceilings[relBar];
          const candidateCeil = note.pitch - 2;
          ceilings[relBar] = prevCeil === null ? candidateCeil : Math.min(prevCeil, candidateCeil);
        }
      }
    }
  }

  return { against, ceilings, hasBass };
}
