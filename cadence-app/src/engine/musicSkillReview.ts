// Ported & adapted from oweovan-dev/music-skill (musiclib/review.py + references/style-maps.json, MIT)
import { resolveStyleEntry } from '../data/musicSkillKnowledge';
import type { Project } from '../types/daw';
import { getQuarterBeatsPerBar, midiToNoteName } from '../utils/musicTheory';
import { LOW_INTERVAL_LIMITS } from './musicSkillVoicing';

export interface ScoreReviewFinding {
  id: string;
  ruleId:
    | 'vertical_clash'
    | 'low_intervals'
    | 'parallel_fifths_octaves'
    | 'block_stiffness'
    | 'melody_flat_velocity'
    | 'melody_flat_rhythm'
    | 'arrival_thinner'
    | 'tempo_range'
    | 'widespread_lowpass';
  severity: 'info' | 'warning' | 'critical';
  title: string;
  detail: string;
  source: string;
  bar?: number;
  trackIds: string[];
  suggestion?: string;
}

interface AbsNote {
  trackId: string;
  trackName: string;
  pitch: number;
  onBeat: number;
  endBeat: number;
  velocity: number;
  isLead: boolean;
}

function isRuleDisabled(styleId: string | undefined, ruleKey: string): boolean {
  const { style, family } = resolveStyleEntry(styleId);
  if (style?.checks?.[ruleKey]?.ask === false) return true;
  if (style?.checks?.[ruleKey]?.ask === true) return false;
  if (family?.checks?.[ruleKey]?.ask === false) return true;
  return false;
}

export function reviewCompositionScore(project: Project, explicitStyleId?: string): {
  findings: ScoreReviewFinding[];
  stats: {
    pitchedTracks: number;
    totalNotes: number;
    verticalClashes: number;
    lowIntervalViolations: number;
    parallelMotions: number;
  };
} {
  const styleId = explicitStyleId ?? project.meta.productionContext?.styleId;
  const beatsPerBar = getQuarterBeatsPerBar(project.meta.timeSignature);
  const findings: ScoreReviewFinding[] = [];

  const trackById = new Map(project.tracks.map((t) => [t.id, t]));
  const absNotesByTrack = new Map<string, AbsNote[]>();
  const allPitched: AbsNote[] = [];

  for (const clip of project.clips) {
    if (clip.muted) continue;
    const track = trackById.get(clip.trackId);
    if (!track || track.type === 'drums' || track.mute) continue;
    const isLead = /lead|melody|vocal|sax|flute|violin|erhu|pluck/i.test(track.name);
    const clipOffset = (clip.startBar - 1) * beatsPerBar;
    const list = absNotesByTrack.get(track.id) ?? [];
    for (const n of clip.notes) {
      if (n.muted) continue;
      const item: AbsNote = {
        trackId: track.id,
        trackName: track.name,
        pitch: n.pitch,
        onBeat: clipOffset + n.startBeat,
        endBeat: clipOffset + n.startBeat + n.durationBeats,
        velocity: n.velocity,
        isLead,
      };
      list.push(item);
      allPitched.push(item);
    }
    absNotesByTrack.set(track.id, list);
  }

  // 1. Cross-part minor 2nd / minor 9th clashes (vertical: sustain >= 0.75, overlap >= 0.5, diff in {1, 13})
  let verticalClashes = 0;
  const clashExamples: string[] = [];
  const clashTrackIds = new Set<string>();
  let firstClashBar: number | undefined;

  if (!isRuleDisabled(styleId, 'vertical')) {
    const sorted = [...allPitched].sort((a, b) => a.onBeat - b.onBeat || a.pitch - b.pitch);
    for (let i = 0; i < sorted.length; i += 1) {
      const a = sorted[i];
      const aDur = a.endBeat - a.onBeat;
      if (aDur < 0.5) continue;
      for (let j = i + 1; j < sorted.length; j += 1) {
        const b = sorted[j];
        if (b.onBeat >= a.endBeat - 0.49) break;
        if (a.trackId === b.trackId) continue; // check cross-part vertical hygiene
        const bDur = b.endBeat - b.onBeat;
        if (Math.max(aDur, bDur) < 0.75) continue;
        const overlap = Math.min(a.endBeat, b.endBeat) - Math.max(a.onBeat, b.onBeat);
        if (overlap < 0.5) continue;
        const diff = Math.abs(a.pitch - b.pitch);
        if (diff === 1 || diff === 13) {
          verticalClashes += 1;
          clashTrackIds.add(a.trackId);
          clashTrackIds.add(b.trackId);
          const bar = Math.floor(b.onBeat / beatsPerBar) + 1;
          if (firstClashBar === undefined) firstClashBar = bar;
          if (clashExamples.length < 4) {
            clashExamples.push(
              `Bar ${bar}: ${a.trackName}(${midiToNoteName(a.pitch)}) vs ${b.trackName}(${midiToNoteName(b.pitch)})`,
            );
          }
        }
      }
    }
    if (verticalClashes > 0) {
      findings.push({
        id: 'score_vertical_clash',
        ruleId: 'vertical_clash',
        severity: verticalClashes >= 4 ? 'critical' : 'warning',
        title: `跨声部小二度/小九度碰撞 (${verticalClashes} 处)`,
        detail: `检测到长音与另一声部形成 1 或 13 半音刺耳碰撞：${clashExamples.join('；')}。`,
        source: 'music-skill/arrangement.md · Avoid-note & Vertical Hygiene (Sethares 1993)',
        bar: firstClashBar,
        trackIds: Array.from(clashTrackIds),
        suggestion: '使用 voice_lead_progression（开启避让现有轨道）重排和声，或将冲突声部八度/声位错开。',
      });
    }
  }

  // 2. Hoffmann's Low Interval Limits
  let lowIntervalViolations = 0;
  const lowExamples: string[] = [];
  const lowTrackIds = new Set<string>();
  if (!isRuleDisabled(styleId, 'low_intervals')) {
    for (const [tid, notes] of absNotesByTrack.entries()) {
      const sorted = [...notes].sort((a, b) => a.onBeat - b.onBeat || a.pitch - b.pitch);
      for (let i = 0; i < sorted.length; i += 1) {
        const low = sorted[i];
        if (low.pitch >= 52) continue;
        for (let j = i + 1; j < sorted.length; j += 1) {
          const high = sorted[j];
          if (high.onBeat >= low.endBeat - 0.2) break;
          const interval = high.pitch - low.pitch;
          if (interval <= 0 || interval > 16) continue;
          const limit = LOW_INTERVAL_LIMITS[interval];
          if (limit !== undefined && low.pitch < limit) {
            lowIntervalViolations += 1;
            lowTrackIds.add(tid);
            if (lowExamples.length < 3) {
              const bar = Math.floor(low.onBeat / beatsPerBar) + 1;
              lowExamples.push(
                `Bar ${bar} ${low.trackName}: ${midiToNoteName(low.pitch)}-${midiToNoteName(high.pitch)} (低音下限 ${midiToNoteName(limit)})`,
              );
            }
          }
        }
      }
    }
    if (lowIntervalViolations > 0) {
      findings.push({
        id: 'score_low_intervals',
        ruleId: 'low_intervals',
        severity: 'warning',
        title: `低音区密集音程浑浊 (${lowIntervalViolations} 处)`,
        detail: `低频和声超过 Robin Hoffmann 低音音程下限，易导致 120–300Hz 浑浊：${lowExamples.join('；')}。`,
        source: 'music-skill/voicing.py · Hoffmann Low Interval Limits',
        trackIds: Array.from(lowTrackIds),
        suggestion: '用 voice_lead_progression 将低音区窄音程改为开放排列或上移八度（低音只留根音/五度）。',
      });
    }
  }

  // 3. Parallel 5ths & Octaves between independent single-line voices
  let parallelMotions = 0;
  if (!isRuleDisabled(styleId, 'parallels')) {
    const singleLineTracks = Array.from(absNotesByTrack.entries())
      .filter(([, notes]) => {
        if (notes.length < 4) return false;
        const sorted = [...notes].sort((a, b) => a.onBeat - b.onBeat);
        let simCount = 0;
        for (let i = 1; i < sorted.length; i += 1) {
          if (Math.abs(sorted[i].onBeat - sorted[i - 1].onBeat) < 0.05) simCount += 1;
        }
        return simCount / sorted.length < 0.15;
      })
      .map(([tid, notes]) => ({ tid, notes: [...notes].sort((a, b) => a.onBeat - b.onBeat) }));

    const parTracks = new Set<string>();
    for (let aIdx = 0; aIdx < singleLineTracks.length; aIdx += 1) {
      for (let bIdx = aIdx + 1; bIdx < singleLineTracks.length; bIdx += 1) {
        const ta = singleLineTracks[aIdx];
        const tb = singleLineTracks[bIdx];
        // Pair notes with matching onsets
        const pairs: Array<{ pA: number; pB: number }> = [];
        let j = 0;
        for (const na of ta.notes) {
          while (j < tb.notes.length && tb.notes[j].onBeat < na.onBeat - 0.05) j += 1;
          if (j < tb.notes.length && Math.abs(tb.notes[j].onBeat - na.onBeat) <= 0.05) {
            pairs.push({ pA: na.pitch, pB: tb.notes[j].pitch });
          }
        }
        for (let k = 1; k < pairs.length; k += 1) {
          const prevIv = (((pairs[k - 1].pB - pairs[k - 1].pA) % 12) + 12) % 12;
          const curIv = (((pairs[k].pB - pairs[k].pA) % 12) + 12) % 12;
          const dirA = Math.sign(pairs[k].pA - pairs[k - 1].pA);
          const dirB = Math.sign(pairs[k].pB - pairs[k - 1].pB);
          if (dirA !== 0 && dirA === dirB && prevIv === curIv && (curIv === 0 || curIv === 7)) {
            parallelMotions += 1;
            parTracks.add(ta.tid);
            parTracks.add(tb.tid);
          }
        }
      }
    }
    if (parallelMotions >= 3) {
      findings.push({
        id: 'score_parallels',
        ruleId: 'parallel_fifths_octaves',
        severity: 'info',
        title: `独立声部存在平行五度/八度 (${parallelMotions} 处)`,
        detail: '两条单音线条同向连续走平行五度或八度，声部独立性偏弱（摇滚强力和弦或印象派平行和声可忽略）。',
        source: 'music-skill/review.py · Open Music Theory First-Species Counterpoint',
        trackIds: Array.from(parTracks),
        suggestion: '可调整副旋律走向形成反向或斜向进行。',
      });
    }
  }

  // 4. Block chord stiffness & Flat melody velocity / rhythm
  for (const [tid, notes] of absNotesByTrack.entries()) {
    const track = trackById.get(tid);
    if (!track) continue;

    // Chord block stiffness check
    const groups = new Map<number, number>();
    for (const n of notes) {
      const bucket = Math.round(n.onBeat * 8) / 8;
      groups.set(bucket, (groups.get(bucket) ?? 0) + 1);
    }
    const chordGroups = Array.from(groups.values()).filter((cnt) => cnt >= 3);
    if (chordGroups.length >= 8 && !isRuleDisabled(styleId, 'stiffness')) {
      const velSet = new Set(notes.map((n) => n.velocity));
      if (velSet.size <= 3) {
        findings.push({
          id: `score_stiffness_${tid}`,
          ruleId: 'block_stiffness',
          severity: 'info',
          title: `「${track.name}」柱式和弦偏机械 (${chordGroups.length} 个齐奏块)`,
          detail: '和弦力度几乎完全一致且缺乏声部微错开/呼吸，听感容易像“一块一块贴上去”。',
          source: 'music-skill/review.py & expression.py · Keyboard spread & KTH arch',
          trackIds: [tid],
          suggestion: '对该轨执行 apply_expressive_performance（加入高音领奏、微错开与短语拱形力度）。',
        });
      }
    }

    // Melody flatness check
    if (notes[0]?.isLead && notes.length >= 8) {
      const vels = new Set(notes.map((n) => n.velocity));
      const durs = new Set(notes.map((n) => Math.round((n.endBeat - n.onBeat) * 8) / 8));
      if (vels.size < 4) {
        findings.push({
          id: `score_flat_vel_${tid}`,
          ruleId: 'melody_flat_velocity',
          severity: 'warning',
          title: `主旋律「${track.name}」力度几乎无起伏 (${vels.size} 种力度)`,
          detail: '旋律缺乏乐句强弱拱形与高音强调（KTH High-Loud 规则），容易出现“单指点按”感。',
          source: 'music-skill/review.py · Friberg et al. 2006 KTH Rules',
          trackIds: [tid],
          suggestion: '执行 apply_expressive_performance（role=melody）赋予 KTH 乐句强弱与 1/f 动态呼吸。',
        });
      }
      if (durs.size < 3) {
        findings.push({
          id: `score_flat_dur_${tid}`,
          ruleId: 'melody_flat_rhythm',
          severity: 'info',
          title: `主旋律「${track.name}」时值单一 (${durs.size} 种音长)`,
          detail: '长音呼吸与切分短音对比不足，建议加入句尾留白与切分抢拍（Anticipation）。',
          source: 'music-skill/arrangement.md · Perricone 2000 & Tan et al. 2019',
          trackIds: [tid],
        });
      }
    }
  }

  // 5. Section arrival energy check (Chorus/Drop vs preceding Verse/Build)
  const sections = [...(project.sections ?? [])].sort((a, b) => a.startBar - b.startBar);
  for (let i = 1; i < sections.length; i += 1) {
    const prevSec = sections[i - 1];
    const curSec = sections[i];
    if (curSec.type !== 'Chorus' && curSec.type !== 'Drop') continue;
    const countDensity = (startBar: number, lenBars: number) => {
      const startBeat = (startBar - 1) * beatsPerBar;
      const endBeat = startBeat + lenBars * beatsPerBar;
      const slice = allPitched.filter((n) => n.onBeat >= startBeat && n.onBeat < endBeat);
      const meanVel = slice.length > 0 ? slice.reduce((s, x) => s + x.velocity, 0) / slice.length : 0;
      return { notesPerBar: slice.length / Math.max(1, lenBars), meanVel };
    };
    const prevD = countDensity(prevSec.startBar, prevSec.lengthBars);
    const curD = countDensity(curSec.startBar, curSec.lengthBars);
    if (prevD.notesPerBar > 0 && curD.notesPerBar < prevD.notesPerBar * 0.85 && curD.meanVel <= prevD.meanVel) {
      findings.push({
        id: `score_arrival_${curSec.id}`,
        ruleId: 'arrival_thinner',
        severity: 'warning',
        title: `高潮段「${curSec.label}」能量弱于前段「${prevSec.label}」`,
        detail: `${curSec.label} 每小节音符密度 (${curD.notesPerBar.toFixed(1)}) 与力度均低于前序 ${prevSec.label} (${prevD.notesPerBar.toFixed(1)})。`,
        source: 'music-skill/moods.md · Summach 2012 (Chorus intensity)',
        bar: curSec.startBar,
        trackIds: curSec.activeTrackIds,
        suggestion: '在副歌/Drop 段抬高电钢/主旋律八度、补充打击乐层或提高宏观亮度与密度。',
      });
    }
  }

  // 6. Style Tempo Range Check (including half/double time)
  const { style } = resolveStyleEntry(styleId);
  if (style?.tempoRange) {
    const [lo, hi] = style.tempoRange;
    const bpm = project.meta.bpm;
    const readings = lo !== null && hi !== null ? [bpm, bpm * 2, bpm / 2] : [bpm];
    const inside = readings.some((r) => (lo === null || r >= lo) && (hi === null || r <= hi));
    if (!inside) {
      findings.push({
        id: 'score_tempo_range',
        ruleId: 'tempo_range',
        severity: 'info',
        title: `当前速度 ${bpm} BPM 超出风格 ${style.id} 常见区间`,
        detail: `风格 ${style.id} 文献参考速度范围为 ${lo ?? '—'}–${hi ?? '—'} BPM（含半速/倍速）。`,
        source: `music-skill/style-maps.json · ${style.id}`,
        trackIds: [],
      });
    }
  }

  // 7. Widespread Lowpass Check (>50% non-bass tracks low-passed <= 12kHz)
  const nonBass = project.tracks.filter((t) => t.type !== 'drums' && !/bass|sub/i.test(t.name));
  const lpTracks = nonBass.filter((t) =>
    t.fxChain.some(
      (fx) =>
        !fx.bypassed &&
        fx.fxTypeId === 'fx_eq' &&
        (fx.params.find((p) => p.id === 'lpf')?.value ?? 20000) <= 12000,
    ),
  );
  if (nonBass.length >= 3 && lpTracks.length >= nonBass.length * 0.5) {
    findings.push({
      id: 'score_widespread_lpf',
      ruleId: 'widespread_lowpass',
      severity: 'warning',
      title: `过多音轨被低通截止在 12kHz 以下 (${lpTracks.length}/${nonBass.length} 轨)`,
      detail: '大面积对非贝斯轨做 ≤12kHz 低通容易让整体混音发闷，空气感（12–20kHz）流失。',
      source: 'music-skill/review.py · Senior 2012 (Sound On Sound)',
      trackIds: lpTracks.map((t) => t.id),
      suggestion: '仅对需要退后或去刺耳的铺底轨保留低通，主旋律与空气感乐器放开至 16–20kHz。',
    });
  }

  return {
    findings,
    stats: {
      pitchedTracks: absNotesByTrack.size,
      totalNotes: allPitched.length,
      verticalClashes,
      lowIntervalViolations,
      parallelMotions,
    },
  };
}
