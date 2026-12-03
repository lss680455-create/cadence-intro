import type { AgentThread } from '../types/agent';
import type { Checkpoint, MidiNote, Project, TrackFxInstance } from '../types/daw';
import { FX_LIBRARY } from './fxLibrary';

let idCounter = 1000;
export function nextId(prefix: string): string {
  idCounter += 1;
  return `${prefix}_${idCounter}_${Math.random().toString(36).slice(2, 6)}`;
}

export function buildFxInstance(
  fxTypeId: string,
  presetName?: string,
  mix = 100,
  overrideParams?: Record<string, number>,
  instanceId?: string,
): TrackFxInstance {
  const def = FX_LIBRARY.find((f) => f.id === fxTypeId) ?? FX_LIBRARY[0];
  const chosenPreset =
    (presetName ? def.presets.find((p) => p.name === presetName) : undefined) ?? def.presets[0];
  return {
    id: instanceId ?? nextId('fxinst'),
    fxTypeId: def.id,
    name: def.name,
    category: def.category,
    bypassed: false,
    mix,
    presetName: chosenPreset?.name ?? 'Default',
    sidechainSourceTrackId: null,
    params: def.defaultParams.map((p) => ({
      ...p,
      value: overrideParams?.[p.id] ?? chosenPreset?.params[p.id] ?? p.value,
    })),
  };
}

function n(pitch: number, startBeat: number, durationBeats: number, velocity = 84): MidiNote {
  return { id: nextId('note'), pitch, startBeat, durationBeats, velocity };
}

function createRhodesVerseNotes(): MidiNote[] {
  return [
    n(48, 0, 3.75, 78),
    n(55, 0.03, 3.7, 72),
    n(58, 0.05, 3.6, 75),
    n(62, 0.08, 3.5, 82),
    n(63, 1.5, 1.25, 68),
    n(44, 4, 3.75, 76),
    n(51, 4.02, 3.6, 70),
    n(55, 4.04, 3.6, 74),
    n(60, 4.06, 3.5, 80),
    n(62, 6.5, 1.0, 65),
    n(41, 8, 3.75, 79),
    n(48, 8.03, 3.6, 72),
    n(51, 8.05, 3.6, 74),
    n(55, 8.07, 3.5, 81),
    n(56, 10.5, 1.0, 70),
    n(43, 12, 2.0, 76),
    n(50, 12.02, 1.9, 71),
    n(53, 12.04, 1.9, 75),
    n(60, 12.06, 1.5, 79),
    n(43, 14, 1.75, 82),
    n(53, 14.02, 1.7, 76),
    n(59, 14.04, 1.7, 84),
  ];
}

function createRhodesChorusNotes(): MidiNote[] {
  return [
    n(48, 0, 1.75, 86),
    n(58, 0.02, 1.7, 80),
    n(62, 0.04, 1.7, 84),
    n(63, 0.06, 1.7, 88),
    n(67, 2.0, 1.75, 78),
    n(62, 2.02, 1.7, 74),
    n(51, 4, 3.5, 82),
    n(58, 4.02, 3.4, 76),
    n(62, 4.04, 3.4, 80),
    n(65, 4.06, 3.3, 85),
    n(41, 8, 3.5, 84),
    n(51, 8.02, 3.4, 76),
    n(55, 8.04, 3.4, 79),
    n(60, 8.06, 3.3, 82),
    n(43, 12, 3.75, 85),
    n(53, 12.03, 3.6, 78),
    n(59, 12.05, 3.6, 84),
    n(63, 12.08, 3.4, 86),
  ];
}

function createSubBassNotes(): MidiNote[] {
  return [
    n(36, 0, 1.5, 96),
    n(36, 1.75, 0.75, 84),
    n(43, 3.0, 0.75, 80),
    n(32, 4.0, 2.5, 94),
    n(39, 7.0, 0.75, 82),
    n(41, 8.0, 1.5, 96),
    n(41, 10.0, 1.25, 88),
    n(43, 12.0, 1.75, 92),
    n(31, 14.5, 1.25, 90),
  ];
}

function createDrumGrooveNotes(): MidiNote[] {
  const notes: MidiNote[] = [];
  for (let bar = 0; bar < 4; bar += 1) {
    const o = bar * 4;
    notes.push(n(36, o + 0, 0.35, 104));
    notes.push(n(36, o + 1.5, 0.25, 86));
    notes.push(n(36, o + 2.5, 0.35, 98));
    if (bar % 2 === 1) notes.push(n(36, o + 3.5, 0.25, 84));
    notes.push(n(38, o + 1.0, 0.3, 96));
    notes.push(n(38, o + 3.0, 0.3, 100));
    if (bar === 3) notes.push(n(38, o + 3.75, 0.2, 74));
    for (let i = 0; i < 8; i += 1) {
      if (bar === 3 && i === 7) continue;
      notes.push(n(42, o + i * 0.5, 0.2, i % 2 === 0 ? 78 : 54));
    }
    if (bar === 1 || bar === 3) {
      notes.push(n(46, o + 3.5, 0.45, 76));
    }
  }
  return notes;
}

function createPluckMotifNotes(): MidiNote[] {
  return [
    n(72, 0.5, 0.5, 78),
    n(74, 1.5, 0.5, 74),
    n(75, 2.5, 1.0, 86),
    n(79, 5.0, 0.5, 80),
    n(75, 6.0, 0.5, 72),
    n(74, 7.0, 0.75, 76),
    n(72, 8.5, 0.5, 82),
    n(70, 9.5, 0.5, 74),
    n(67, 10.5, 1.25, 84),
    n(71, 13.0, 0.75, 78),
    n(74, 14.5, 1.0, 82),
  ];
}

export function createDemoProject(): Project {
  const track1Id = 'trk_keys';
  const track2Id = 'trk_bass';
  const track3Id = 'trk_drums';
  const track4Id = 'trk_pluck';

  return {
    meta: {
      id: 'proj_midnight_sketch',
      name: 'Midnight Sketch',
      bpm: 92,
      timeSignature: [4, 4],
      keyRoot: 'C',
      scale: 'Minor',
      totalBars: 64,
      ppq: 480,
    },
    loopEnabled: true,
    loopRange: [1, 8],
    markers: [
      { id: 'mk_1', bar: 1, label: 'Intro', color: '#64748b' },
      { id: 'mk_2', bar: 5, label: 'Verse A', color: '#3b82f6' },
      { id: 'mk_3', bar: 9, label: 'Chorus', color: '#8b5cf6' },
      { id: 'mk_4', bar: 13, label: 'Outro', color: '#64748b' },
    ],
    chordTrack: [
      { id: 'ch_1', bar: 1, symbol: 'Cm9' },
      { id: 'ch_2', bar: 2, symbol: 'Abmaj7' },
      { id: 'ch_3', bar: 3, symbol: 'Fm9' },
      { id: 'ch_4', bar: 4, symbol: 'G7' },
      { id: 'ch_5', bar: 5, symbol: 'Cm9' },
      { id: 'ch_6', bar: 6, symbol: 'Abmaj7' },
      { id: 'ch_7', bar: 7, symbol: 'Fm9' },
      { id: 'ch_8', bar: 8, symbol: 'G7' },
      { id: 'ch_9', bar: 9, symbol: 'Cm9' },
      { id: 'ch_10', bar: 10, symbol: 'Ebmaj9' },
      { id: 'ch_11', bar: 11, symbol: 'Fm11' },
      { id: 'ch_12', bar: 12, symbol: 'G7#9' },
    ],
    tracks: [
      {
        id: track1Id,
        name: 'Electric Piano',
        type: 'midi',
        color: '#60a5fa',
        instrumentId: 'inst_rhodes_mk1',
        instrumentMacros: { tone: 58, attack: 4, release: 46, width: 34 },
        fxChain: [
          buildFxInstance('fx_eq', 'Clean Vocal / Keys', 100),
          buildFxInstance('fx_lofi', 'Cassette Warmth', 62),
        ],
        volumeDb: -2.4,
        pan: -8,
        mute: false,
        solo: false,
        armed: true,
        locked: false,
        sendReverb: 28,
        sendDelay: 12,
      },
      {
        id: track2Id,
        name: 'Warm Sub Bass',
        type: 'midi',
        color: '#34d399',
        instrumentId: 'inst_analog_sub',
        instrumentMacros: { cutoff: 46, resonance: 16, attack: 4, release: 28 },
        fxChain: [
          buildFxInstance('fx_eq', 'Sub Tightener', 100),
          buildFxInstance('fx_sat', 'Warm Bass Grit', 35),
        ],
        volumeDb: -3.2,
        pan: 0,
        mute: false,
        solo: false,
        armed: false,
        locked: false,
        sendReverb: 0,
        sendDelay: 0,
      },
      {
        id: track3Id,
        name: 'Dusty Drums',
        type: 'drums',
        color: '#f59e0b',
        instrumentId: 'inst_boom_bap_kit',
        instrumentMacros: { punch: 64, tone: 48, decay: 55, room: 22 },
        fxChain: [buildFxInstance('fx_comp', 'Drum Punch', 80)],
        volumeDb: -1.6,
        pan: 0,
        mute: false,
        solo: false,
        armed: false,
        locked: false,
        sendReverb: 16,
        sendDelay: 0,
      },
      {
        id: track4Id,
        name: 'Glass Pluck',
        type: 'midi',
        color: '#a78bfa',
        instrumentId: 'inst_sine_pluck',
        instrumentMacros: { cutoff: 70, resonance: 18, attack: 2, release: 42 },
        fxChain: [buildFxInstance('fx_chorus', 'Mode I Subtle', 45)],
        volumeDb: -5.8,
        pan: 18,
        mute: false,
        solo: false,
        armed: false,
        locked: false,
        sendReverb: 34,
        sendDelay: 30,
      },
    ],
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
    clips: [
      {
        id: 'clip_keys_1',
        trackId: track1Id,
        name: 'Cm9 Progression',
        startBar: 1,
        lengthBars: 4,
        muted: false,
        notes: createRhodesVerseNotes(),
        ccEvents: [
          { id: nextId('cc'), cc: 64, beat: 0, value: 110 },
          { id: nextId('cc'), cc: 64, beat: 3.8, value: 0 },
          { id: nextId('cc'), cc: 64, beat: 4, value: 112 },
          { id: nextId('cc'), cc: 64, beat: 7.8, value: 0 },
          { id: nextId('cc'), cc: 64, beat: 8, value: 115 },
          { id: nextId('cc'), cc: 64, beat: 11.8, value: 0 },
          { id: nextId('cc'), cc: 64, beat: 12, value: 108 },
          { id: nextId('cc'), cc: 64, beat: 15.7, value: 0 },
        ],
      },
      {
        id: 'clip_keys_2',
        trackId: track1Id,
        name: 'Verse Lift',
        startBar: 5,
        lengthBars: 4,
        muted: false,
        notes: createRhodesVerseNotes(),
        ccEvents: [],
      },
      {
        id: 'clip_keys_3',
        trackId: track1Id,
        name: 'Chorus Voicings',
        startBar: 9,
        lengthBars: 4,
        muted: false,
        notes: createRhodesChorusNotes(),
        ccEvents: [],
      },
      {
        id: 'clip_bass_1',
        trackId: track2Id,
        name: 'Sub Groove A',
        startBar: 5,
        lengthBars: 4,
        muted: false,
        notes: createSubBassNotes(),
        ccEvents: [],
      },
      {
        id: 'clip_bass_2',
        trackId: track2Id,
        name: 'Sub Groove B',
        startBar: 9,
        lengthBars: 4,
        muted: false,
        notes: createSubBassNotes(),
        ccEvents: [],
      },
      {
        id: 'clip_drums_1',
        trackId: track3Id,
        name: 'Boom-Bap Loop',
        startBar: 1,
        lengthBars: 4,
        muted: false,
        notes: createDrumGrooveNotes(),
        ccEvents: [],
      },
      {
        id: 'clip_drums_2',
        trackId: track3Id,
        name: 'Main Pocket',
        startBar: 5,
        lengthBars: 4,
        muted: false,
        notes: createDrumGrooveNotes(),
        ccEvents: [],
      },
      {
        id: 'clip_drums_3',
        trackId: track3Id,
        name: 'Chorus Pocket',
        startBar: 9,
        lengthBars: 4,
        muted: false,
        notes: createDrumGrooveNotes(),
        ccEvents: [],
      },
      {
        id: 'clip_pluck_1',
        trackId: track4Id,
        name: 'Top Motif',
        startBar: 5,
        lengthBars: 4,
        muted: false,
        notes: createPluckMotifNotes(),
        ccEvents: [],
      },
    ],
    sections: [
      {
        id: 'sec_intro',
        type: 'Intro',
        label: 'Intro',
        startBar: 1,
        lengthBars: 4,
        status: 'generated',
        energyCurve: [0.35, 0.4, 0.5],
        activeTrackIds: [track1Id, track3Id],
        chordHint: ['Cm9', 'Abmaj7', 'Fm9', 'G7'],
        prompt: 'Warm Rhodes chords with dusty boom-bap groove',
        transitionOut: { type: 'drum_fill', lengthBars: 1 },
        takes: [],
        activeTakeId: null,
      },
      {
        id: 'sec_verse_a',
        type: 'Verse',
        label: 'Verse A',
        startBar: 5,
        lengthBars: 4,
        status: 'generated',
        energyCurve: [0.55, 0.62, 0.7],
        activeTrackIds: [track1Id, track2Id, track3Id, track4Id],
        chordHint: ['Cm9', 'Abmaj7', 'Fm9', 'G7'],
        prompt: 'Sub bass enters with glass pluck top motif',
        transitionOut: { type: 'filter_open', lengthBars: 1 },
        takes: [],
        activeTakeId: null,
      },
      {
        id: 'sec_chorus',
        type: 'Chorus',
        label: 'Chorus',
        startBar: 9,
        lengthBars: 4,
        status: 'generated',
        energyCurve: [0.82, 0.9, 0.85],
        activeTrackIds: [track1Id, track2Id, track3Id],
        chordHint: ['Cm9', 'Ebmaj9', 'Fm11', 'G7#9'],
        prompt: 'Wider lifted chord voicings and punchy chorus pocket',
        transitionOut: { type: 'sub_drop', lengthBars: 1 },
        takes: [],
        activeTakeId: null,
      },
      {
        id: 'sec_outro',
        type: 'Outro',
        label: 'Outro',
        startBar: 13,
        lengthBars: 4,
        status: 'placeholder',
        energyCurve: [0.55, 0.35, 0.2],
        activeTrackIds: [track1Id, track4Id],
        chordHint: ['Cm9', 'Abmaj7', 'Fm9', 'Cm9'],
        prompt: 'Tapering Rhodes and ambient pluck resolution',
        transitionOut: { type: 'none', lengthBars: 1 },
        takes: [],
        activeTakeId: null,
      },
    ],
    automationLanes: [],
    referenceProfile: null,
  };
}

export function createInitialCheckpoints(project: Project): Checkpoint[] {
  return [
    {
      id: 'chk_initial',
      label: 'Initial Sketch (4 Tracks)',
      timestamp: Date.now() - 1000 * 60 * 18,
      source: 'manual',
      snapshot: structuredClone(project),
    },
  ];
}

export function createInitialThreads(): AgentThread[] {
  const now = Date.now();
  return [
    {
      id: 'thread_main',
      title: 'Midnight Sketch — Arrangement',
      createdAt: now - 1000 * 60 * 14,
      updatedAt: now - 1000 * 60 * 3,
      mode: 'agent',
      messages: [
        {
          id: 'msg_demo_1',
          role: 'user',
          content: '在 C Minor 92 BPM 下搭一个温暖的 Neo-Soul / Lo-Fi 骨架，电钢挂点磁带感，再加个玻璃感弹拨副旋律。',
          timestamp: now - 1000 * 60 * 10,
          contextChips: ['@Midnight Sketch', '@92 BPM · C Minor'],
        },
        {
          id: 'msg_demo_2',
          role: 'assistant',
          content:
            '已完成 4 轨编排骨架：`Electric Piano` 使用 **Cm9 → Abmaj7 → Fm9 → G7** 进行并挂载了 `Parametric EQ → Lo-Fi Tape Machine`（同时发送至 `Return A · Reverb`），`Dusty Drums` 与 `Warm Sub Bass` 对齐了律动点，`Glass Pluck` 从第 5 小节切入提供上行呼应。\n\n你可以选中任意轨或小节片段，让我继续改写和声、调节效果器参数、或锁定已定稿轨道。',
          timestamp: now - 1000 * 60 * 9,
          toolCalls: [
            {
              id: 'tc_init_1',
              name: 'write_chord_progression',
              category: 'Harmony & Analysis',
              status: 'completed',
              durationMs: 142,
              argsSummary: 'track=Electric Piano, bars=1-4, chords=[Cm9, Abmaj7, Fm9, G7]',
              resultSummary: 'Inserted 22 voiced MIDI notes with sustain pedal CC64',
            },
            {
              id: 'tc_init_2',
              name: 'apply_fx_chain_preset',
              category: 'Effects & Chain',
              status: 'completed',
              durationMs: 68,
              argsSummary: 'track=Electric Piano, preset="Lo-Fi Warm Keys"',
              resultSummary: 'Mounted EQ & Lo-Fi Tape and routed Return A Reverb send',
            },
            {
              id: 'tc_init_3',
              name: 'inspect_midi_issues',
              category: 'Harmony & Analysis',
              status: 'completed',
              durationMs: 54,
              argsSummary: 'scope=all_tracks',
              resultSummary: '0 note overlaps, 0 out-of-range pitches, bass-keys low-end clear',
            },
          ],
          diffStatus: 'accepted',
          diffSummary: '+4 tracks · +94 MIDI notes · 2 Return buses',
        },
      ],
    },
    {
      id: 'thread_chorus_ideas',
      title: 'Chorus Drum Fill & Lift',
      createdAt: now - 1000 * 60 * 40,
      updatedAt: now - 1000 * 60 * 35,
      mode: 'agent',
      messages: [
        {
          id: 'msg_demo_3',
          role: 'user',
          content: '进 Bar 9 副歌前帮我设计一个更有推进感的过渡。',
          timestamp: now - 1000 * 60 * 38,
          contextChips: ['@Dusty Drums · Bars 5-8'],
        },
        {
          id: 'msg_demo_4',
          role: 'assistant',
          content:
            '建议分三步强化 Bar 8 → Bar 9 的能量落差：\n1. 第 8 小节最后两拍在 `Dusty Drums` 加入 16 分音符 Snare 滚奏。\n2. 第 8 小节最后一拍把 `Warm Sub Bass` 抽空半拍制造呼吸。\n3. 副歌 `Chorus`（Bar 9）把 `Electric Piano` 整体抬高八度或改用更亮的 **Studio Grand C7**。',
          timestamp: now - 1000 * 60 * 35,
        },
      ],
    },
  ];
}
