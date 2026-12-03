// Ported & adapted from oweovan-dev/music-skill (musiclib/expression.py, MIT)
// Implements:
// 1. Vorberg & Wing (1996) linear phase correction timing drift (correction = 0.4)
// 2. 1/f^beta long-range correlated loudness drift (Raesaenen et al. 2015) + 2-bar cymbal cycle
// 3. KTH phrase arch (peak at 60%) & high-loud rule (Friberg et al. 2006)
// 4. Keyboard top-note lead / chord spread & alternating down/up guitar strumming
// 5. Optional CC11 bow-like expression swells on held notes

import { nextId } from '../data/demoProject';
import type { CcEvent, MidiNote } from '../types/daw';

export type ExpressionRole =
  | 'melody'
  | 'countermelody'
  | 'harmony'
  | 'texture'
  | 'rhythm'
  | 'bass'
  | 'drums'
  | 'accent';

export interface RoleExpressionProfile {
  timingSdMs: number;
  shortSdMs: number;
  feelMs: number;
  velPct: number;
  highLoud: number;
  arch: number;
  spreadMs: number;
  leadMs: number;
  gateSd: number;
  cymbalCycle: number;
  strumMs: number;
  strumGrid: number;
}

export const ROLE_EXPRESSION_DEFAULTS: Record<ExpressionRole, RoleExpressionProfile> = {
  melody: { timingSdMs: 6, shortSdMs: 2, feelMs: 0, velPct: 3, highLoud: 0.3, arch: 6, spreadMs: 0, leadMs: 0, gateSd: 0.02, cymbalCycle: 0, strumMs: 0, strumGrid: 0.5 },
  countermelody: { timingSdMs: 6, shortSdMs: 2, feelMs: 0, velPct: 3, highLoud: 0.2, arch: 4, spreadMs: 8, leadMs: 0, gateSd: 0, cymbalCycle: 0, strumMs: 0, strumGrid: 0.5 },
  harmony: { timingSdMs: 5, shortSdMs: 2, feelMs: 0, velPct: 3, highLoud: 0, arch: 4, spreadMs: 10, leadMs: 10, gateSd: 0.01, cymbalCycle: 0, strumMs: 0, strumGrid: 0.5 },
  texture: { timingSdMs: 5, shortSdMs: 2, feelMs: 0, velPct: 4, highLoud: 0, arch: 3, spreadMs: 6, leadMs: 6, gateSd: 0.03, cymbalCycle: 0, strumMs: 0, strumGrid: 0.5 },
  rhythm: { timingSdMs: 4, shortSdMs: 1.5, feelMs: 0, velPct: 3, highLoud: 0, arch: 3, spreadMs: 0, leadMs: 0, gateSd: 0.03, cymbalCycle: 0, strumMs: 0, strumGrid: 0.5 },
  bass: { timingSdMs: 3.5, shortSdMs: 1.5, feelMs: 4, velPct: 3, highLoud: 0, arch: 3, spreadMs: 0, leadMs: 0, gateSd: 0.02, cymbalCycle: 0, strumMs: 0, strumGrid: 0.5 },
  drums: { timingSdMs: 2.5, shortSdMs: 1.5, feelMs: 0, velPct: 3, highLoud: 0, arch: 0, spreadMs: 0, leadMs: 0, gateSd: 0, cymbalCycle: 4, strumMs: 0, strumGrid: 0.5 },
  accent: { timingSdMs: 4, shortSdMs: 1.5, feelMs: 0, velPct: 3, highLoud: 0, arch: 0, spreadMs: 6, leadMs: 0, gateSd: 0, cymbalCycle: 0, strumMs: 0, strumGrid: 0.5 },
};

const PHASE_CORRECTION = 0.4;
const CYMBAL_PITCHES = new Set([42, 44, 46, 51, 53, 59]);

function makeRng(seedKey: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seedKey.length; i += 1) {
    h ^= seedKey.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let s = (h >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randn(rng: () => number): number {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function normalizeZeroMeanUnitStd(arr: number[]): number[] {
  if (arr.length < 2) return arr.map(() => 0);
  const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
  const centered = arr.map((x) => x - mean);
  const variance = centered.reduce((a, b) => a + b * b, 0) / arr.length;
  const std = Math.sqrt(variance);
  return std > 1e-9 ? centered.map((x) => x / std) : centered;
}

// Vorberg & Wing (1996) linear phase correction across onset gaps
function keptToTheBeat(gaps: number[], rng: () => number, share = PHASE_CORRECTION): number[] {
  const n = gaps.length + 1;
  if (n < 2) return [0];
  const out = new Array<number>(n);
  out[0] = randn(rng);
  for (let i = 1; i < n; i += 1) {
    const gap = Math.max(0, gaps[i - 1]);
    const kept = Math.pow(1 - share, gap);
    out[i] = kept * out[i - 1] + Math.sqrt(Math.max(0, 1 - kept * kept)) * randn(rng);
  }
  return normalizeZeroMeanUnitStd(out);
}

// Approximate 1/f^beta long-range correlated noise via multi-octave cosine/random walk synthesis
function longRangeCorrelated(n: number, rng: () => number, beta = 0.8): number[] {
  if (n < 2) return new Array(n).fill(0);
  const half = Math.max(4, Math.min(64, Math.floor(n / 2)));
  const phases = Array.from({ length: half }, () => rng() * Math.PI * 2);
  const amps = Array.from({ length: half }, (_, k) => Math.pow(k + 1, -beta / 2) * (0.6 + rng() * 0.8));
  const out = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i += 1) {
    let val = 0;
    for (let k = 0; k < half; k += 1) {
      val += amps[k] * Math.cos((2 * Math.PI * (k + 1) * i) / n + phases[k]);
    }
    out[i] = val;
  }
  return normalizeZeroMeanUnitStd(out);
}

// KTH phrase arch: rises to peak at 60% of phrase, falls toward release
function archShape(x: number): number {
  const clamped = Math.min(1, Math.max(0, x));
  return Math.sin(Math.PI * Math.pow(clamped, 1.357)) - 0.5;
}

export function inferExpressionRole(trackName: string, trackType: 'midi' | 'drums', instrumentId: string): ExpressionRole {
  if (trackType === 'drums') return 'drums';
  const text = `${trackName} ${instrumentId}`.toLowerCase();
  if (/bass|sub|808/.test(text)) return 'bass';
  if (/lead|melody|vocal|sax|flute|violin|erhu|solo/.test(text)) return 'melody';
  if (/counter|pluck|arp|bell/.test(text)) return 'countermelody';
  if (/pad|string|choir|organ/.test(text)) return 'texture';
  if (/guitar|clav|rhythm/.test(text)) return 'rhythm';
  return 'harmony';
}

export interface ExpressiveHumanizeOptions {
  role?: ExpressionRole;
  bpm: number;
  beatsPerBar?: number;
  amount?: number; // 0..2, default 1.0
  strumMs?: number;
  seed?: string;
  addExpressionCc11?: boolean;
}

export function applyExpressivePerformance(
  rawNotes: MidiNote[],
  opts: ExpressiveHumanizeOptions,
): { notes: MidiNote[]; cc11Events: CcEvent[] } {
  if (rawNotes.length === 0) return { notes: [], cc11Events: [] };
  const role = opts.role ?? 'harmony';
  const prof: RoleExpressionProfile = {
    ...ROLE_EXPRESSION_DEFAULTS[role],
    ...(opts.strumMs !== undefined ? { strumMs: opts.strumMs } : {}),
  };
  const amt = Math.max(0, Math.min(2, opts.amount ?? 1));
  const bpm = Math.max(30, Math.min(260, opts.bpm || 120));
  const beatsPerBar = opts.beatsPerBar ?? 4;
  const msToBeats = (ms: number) => (ms / 1000) * (bpm / 60);
  const rng = makeRng(`${opts.seed ?? 'cadence'}:${role}`);

  const sorted = [...rawNotes].sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);

  // Group simultaneous notes (chords / drum hits within 1/32 beat)
  const groups: MidiNote[][] = [];
  for (const n of sorted) {
    const last = groups[groups.length - 1];
    if (last && Math.abs(n.startBeat - last[0].startBeat) <= 0.04) {
      last.push(n);
    } else {
      groups.push([n]);
    }
  }

  const gaps: number[] = [];
  for (let i = 1; i < groups.length; i += 1) {
    gaps.push(groups[i][0].startBeat - groups[i - 1][0].startBeat);
  }

  const phaseDrift = keptToTheBeat(gaps, rng);
  const loudnessLine = longRangeCorrelated(groups.length, rng, 0.8);

  // Compute phrase positions (rest >= 1 beat for melodic roles, 4-bar phrase otherwise)
  const phrasePos = new Map<string, number>();
  if (role === 'melody' || role === 'countermelody') {
    const phrases: MidiNote[][] = [];
    let cur: MidiNote[] = [];
    let curEnd = 0;
    for (const n of sorted) {
      if (cur.length > 0 && n.startBeat - curEnd >= 1.0 - 1e-6) {
        phrases.push(cur);
        cur = [];
      }
      cur.push(n);
      curEnd = Math.max(curEnd, n.startBeat + n.durationBeats);
    }
    if (cur.length > 0) phrases.push(cur);
    for (const ph of phrases) {
      const a = ph[0].startBeat;
      const b = Math.max(...ph.map((x) => x.startBeat + x.durationBeats));
      const span = Math.max(1e-6, b - a);
      for (const n of ph) phrasePos.set(n.id, (n.startBeat - a) / span);
    }
  } else {
    const span = 4 * beatsPerBar;
    for (const n of sorted) {
      phrasePos.set(n.id, (n.startBeat % span) / span);
    }
  }

  const meanPitch = sorted.reduce((acc, n) => acc + n.pitch, 0) / sorted.length;
  const resultMap = new Map<string, MidiNote>();
  const cc11Events: CcEvent[] = [];

  for (let gIdx = 0; gIdx < groups.length; gIdx += 1) {
    const grp = groups[gIdx];
    const onset = grp[0].startBeat;
    const groupTimingMs =
      (prof.feelMs + phaseDrift[gIdx] * prof.timingSdMs) * amt;
    const slowVelFactor = 1 + (loudnessLine[gIdx] * prof.velPct * amt) / 100;

    // Guitar alternating downstroke/upstroke if strumMs > 0
    const strumActive = prof.strumMs > 0 && grp.length > 1;
    const step = onset / prof.strumGrid;
    const isUpstroke = Math.round(step) % 2 === 1 && Math.abs(step - Math.round(step)) < 0.25;
    const orderedGrp = isUpstroke ? [...grp].sort((a, b) => b.pitch - a.pitch) : [...grp].sort((a, b) => a.pitch - b.pitch);

    let strumAccMs = 0;
    for (let k = 0; k < orderedGrp.length; k += 1) {
      const n = orderedGrp[k];
      let noteDelayMs = groupTimingMs + randn(rng) * prof.shortSdMs * amt;
      let velMult = slowVelFactor;

      if (strumActive) {
        if (k > 0) {
          strumAccMs += prof.strumMs * (isUpstroke ? 0.8 : 1.0) * (1 + 0.15 * (rng() * 2 - 1));
        }
        noteDelayMs += strumAccMs;
        if (isUpstroke) velMult *= 0.92;
      } else if (grp.length > 1 && prof.spreadMs > 0) {
        // Keyboard / section chord spread with top-note lead
        const isTop = k === orderedGrp.length - 1;
        noteDelayMs += (randn(rng) * prof.spreadMs * 0.5) * amt;
        if (isTop && prof.leadMs > 0) {
          noteDelayMs -= prof.leadMs * 0.5 * amt;
          velMult *= 1 + 0.06 * amt;
        }
      }

      // KTH phrase arch + High-loud rule
      const pos = phrasePos.get(n.id) ?? 0.5;
      const archVel = prof.arch * archShape(pos) * amt;
      const highLoudVel = prof.highLoud * (n.pitch - meanPitch) * amt;

      // 2-bar hi-hat/ride accent cycle (Raesaenen et al. 2015)
      let cymbalDelta = 0;
      if (role === 'drums' && prof.cymbalCycle > 0 && CYMBAL_PITCHES.has(n.pitch)) {
        const twoBarPhase = (n.startBeat % (2 * beatsPerBar)) / (2 * beatsPerBar);
        cymbalDelta = prof.cymbalCycle * Math.sin(twoBarPhase * Math.PI * 2) * amt;
      }

      const nextStart = Math.max(0, Number((n.startBeat + msToBeats(noteDelayMs)).toFixed(4)));
      const gateMult = prof.gateSd > 0 ? Math.max(0.7, Math.min(1.25, 1 + randn(rng) * prof.gateSd * amt)) : 1;
      const nextDur = Math.max(0.08, Number((n.durationBeats * gateMult).toFixed(4)));
      const nextVel = Math.max(16, Math.min(125, Math.round(n.velocity * velMult + archVel + highLoudVel + cymbalDelta)));

      resultMap.set(n.id, {
        ...n,
        startBeat: nextStart,
        durationBeats: nextDur,
        velocity: nextVel,
      });
    }

    // Optional CC11 bow-like expression swell on sustained chords/notes (>= 2 beats)
    if (opts.addExpressionCc11) {
      const maxDur = Math.max(...grp.map((n) => n.durationBeats));
      if (maxDur >= 2.0) {
        const steps = 4;
        for (let s = 0; s <= steps; s += 1) {
          const frac = s / steps;
          const val = Math.round(76 + 38 * Math.sin(frac * Math.PI));
          cc11Events.push({
            id: nextId('cc'),
            cc: 11,
            beat: Number((onset + frac * maxDur).toFixed(3)),
            value: Math.max(20, Math.min(125, val)),
          });
        }
      }
    }
  }

  return {
    notes: rawNotes.map((n) => resultMap.get(n.id) ?? n),
    cc11Events,
  };
}
