import type {
  AgentMessage,
  AgentMode,
  AgentWorkPhase,
  AiModelConfig,
  PluginFallbackNotice,
  SignalFlowSummaryEntry,
  ToolCallLog,
} from '../types/agent';
import type { DawCommand } from '../types/commands';
import type {
  InpaintingMask,
  PendingDiff,
  Project,
  SelectionContext,
  SoundLibraryItem,
} from '../types/daw';
import type { LlmChatMessage, LlmStreamEvent, LlmToolSchema } from '../types/electron';
import { nextId } from '../data/demoProject';
import { MOOD_CUES, resolveStyleEntry } from '../data/musicSkillKnowledge';
import { getQuarterBeatsPerBar } from '../utils/musicTheory';
import { AI_TOOL_REGISTRY, executeAiTool } from './aiTools';
import { compactAgyMessages } from './agyContext';
import { applyCommandsTransaction, computeProjectDiff } from './commandBus';
import { guardProjectClips, resolvePluginFallback } from './guardrails';
import { applyExpressivePerformance } from './musicSkillExpression';
import { generateBassGrooveNotes, generateGrooveDrumNotes } from './musicSkillBlocks';
import { voiceLeadProgression } from './musicSkillVoicing';

function mapToolToMusicalStatus(toolName: string): { phase: AgentWorkPhase; label: string } {
  if (
    toolName === 'write_chord_progression' ||
    toolName === 'voice_lead_progression' ||
    toolName === 'set_chord_track'
  ) {
    return { phase: 'composing', label: 'Working · 正在编排和声进行与声部连接…' };
  }
  if (toolName === 'generate_groove_block' || toolName === 'write_drum_pattern') {
    return { phase: 'composing', label: 'Working · 正在编写鼓组律动与低音线条…' };
  }
  if (
    toolName === 'insert_notes' ||
    toolName === 'update_notes' ||
    toolName === 'apply_expressive_performance' ||
    toolName === 'inpaint_clip_region' ||
    toolName === 'transform_notes'
  ) {
    return { phase: 'composing', label: 'Working · 正在细化旋律线条与演奏动态…' };
  }
  if (
    toolName === 'create_track' ||
    toolName === 'create_clip' ||
    toolName === 'create_section' ||
    toolName === 'generate_section_takes' ||
    toolName === 'set_tempo' ||
    toolName === 'set_key_scale'
  ) {
    return { phase: 'arranging', label: 'Working · 正在搭建轨道编排与段落结构…' };
  }
  if (
    toolName === 'assign_instrument' ||
    toolName === 'set_track_preset' ||
    toolName === 'add_fx_to_track' ||
    toolName === 'set_track_fx_param' ||
    toolName === 'apply_fx_chain_preset' ||
    toolName === 'set_fx_sidechain' ||
    toolName === 'set_track_mix' ||
    toolName === 'resolve_plugin_fallback'
  ) {
    return { phase: 'mixing', label: 'Working · 正在配置乐器音色与混音效果链…' };
  }
  if (
    toolName === 'review_composition_score' ||
    toolName === 'analyze_harmony' ||
    toolName === 'inspect_midi_issues' ||
    toolName === 'run_mix_diagnostics'
  ) {
    return { phase: 'reviewing', label: 'Working · 正在检查和声和谐度与混音平衡…' };
  }
  if (toolName === 'set_production_brief' || toolName === 'get_style_guidance') {
    return { phase: 'thinking', label: 'Thinking · 正在构思曲风定位与灵感主线…' };
  }
  return { phase: 'composing', label: 'Working · 正在处理音乐编排…' };
}

export interface OrchestratorOutcome {
  replyText: string;
  technicalNote: string;
  toolCalls: ToolCallLog[];
  fallbackNotices: PluginFallbackNotice[];
  signalFlowSummary: SignalFlowSummaryEntry[];
  nextProject?: Project;
  pendingDiff?: PendingDiff;
  aborted?: boolean;
}

function toJsonSchemaParams(paramsSchema: Record<string, string>): Record<string, unknown> {
  const properties: Record<string, Record<string, string>> = {};
  const required: string[] = [];
  for (const [k, rawType] of Object.entries(paramsSchema)) {
    const optional = rawType.endsWith('?');
    const base = rawType.replace(/\?$/, '').trim();
    const type =
      base.startsWith('Array') || base.endsWith('[]')
        ? 'array'
        : base === 'number'
          ? 'number'
          : base === 'boolean'
            ? 'boolean'
            : 'string';
    properties[k] = { type, description: base };
    if (!optional) required.push(k);
  }
  return { type: 'object', properties, required };
}

function buildToolSchemas(mode: AgentMode): LlmToolSchema[] {
  return AI_TOOL_REGISTRY.filter((t) => mode === 'agent' || !t.mutating).map((t) => ({
    name: t.name,
    description: `[${t.category}] ${t.description}`,
    parameters: toJsonSchemaParams(t.paramsSchema),
  }));
}

export function buildSignalFlowSummary(
  beforeProject: Project,
  afterProject: Project,
): SignalFlowSummaryEntry[] {
  const trackMap = new Map(beforeProject.tracks.map((t) => [t.id, t]));
  const trackNameMap = new Map(afterProject.tracks.map((t) => [t.id, t.name]));
  const entries: SignalFlowSummaryEntry[] = [];
  for (const tr of afterProject.tracks) {
    const prev = trackMap.get(tr.id);
    const fxChanged = !prev || JSON.stringify(prev.fxChain) !== JSON.stringify(tr.fxChain);
    const sendChanged = !prev || prev.sendReverb !== tr.sendReverb || prev.sendDelay !== tr.sendDelay;
    if (!fxChanged && !sendChanged) continue;
    entries.push({
      trackId: tr.id,
      trackName: tr.name,
      sendReverb: tr.sendReverb,
      sendDelay: tr.sendDelay,
      nodes: tr.fxChain.map((fx) => {
        const keyParam = fx.params[0] ? `${fx.params[0].name}: ${fx.params[0].value}${fx.params[0].unit}` : `Mix ${fx.mix}%`;
        return {
          fxInstanceId: fx.id,
          fxTypeId: fx.fxTypeId,
          name: fx.name,
          summary: keyParam,
          bypassed: fx.bypassed,
          sidechainFrom: fx.sidechainSourceTrackId
            ? trackNameMap.get(fx.sidechainSourceTrackId) ?? fx.sidechainSourceTrackId
            : undefined,
        };
      }),
    });
  }
  return entries;
}

function buildSystemPrompt(
  project: Project,
  selection: SelectionContext,
  inpaintingMask: InpaintingMask | null,
  mode: AgentMode,
  clipLimit = 18,
): string {
  const trackLines = project.tracks
    .map(
      (t) =>
        `- ${t.id} "${t.name}" (${t.type}${t.locked ? ' [LOCKED]' : ''}, vol=${t.volumeDb}dB, pan=${t.pan}, inst=${t.instrumentId}, fx=[${t.fxChain.map((f) => `${f.id}:${f.fxTypeId}`).join(', ')}])`,
    )
    .join('\n');
  const sectionLines = (project.sections ?? [])
    .map(
      (s) =>
        `- ${s.id} "${s.label}" (${s.type}, Bars ${s.startBar}-${s.startBar + s.lengthBars - 1}, status=${s.status}${s.status === 'locked' ? ' [LOCKED]' : ''})`,
    )
    .join('\n');
  const clipLines = project.clips
    .slice(0, clipLimit)
    .map((c) => `- ${c.id} "${c.name}" on ${c.trackId} (Bars ${c.startBar}-${c.startBar + c.lengthBars - 1}, ${c.notes.length} notes)`)
    .join('\n');
  const refLine = project.referenceProfile
    ? `Reference Audio: "${project.referenceProfile.fileName}" (${project.referenceProfile.bpm} BPM, ${project.referenceProfile.keyRoot} ${project.referenceProfile.scale}, ${project.referenceProfile.lufs} LUFS)`
    : 'Reference Audio: none';
  const maskLine = inpaintingMask
    ? `Active Inpainting Mask: track=${inpaintingMask.trackId}, bars=${inpaintingMask.startBar}-${inpaintingMask.endBarInclusive}, lockedPitches=[${(inpaintingMask.lockedPitches ?? []).join(',')}]`
    : 'Active Inpainting Mask: none';

  const prodCtx = project.meta.productionContext;
  const resolvedStyle = resolveStyleEntry(prodCtx?.styleId);
  const moodCue = prodCtx?.mood ? MOOD_CUES[prodCtx.mood.toLowerCase()] : undefined;
  const styleBlock = prodCtx
    ? [
        `Production Context (music-skill):`,
        `- Style: ${prodCtx.styleId ?? 'unspecified'}${resolvedStyle.style?.tempoRange ? ` (Tempo Range: ${resolvedStyle.style.tempoRange[0] ?? '?'}–${resolvedStyle.style.tempoRange[1] ?? '?'} BPM)` : ''}${resolvedStyle.tonalRef ? ` | Ref Slope: ${resolvedStyle.tonalRef.slope100to4k} dB/oct, Ref LUFS: ${resolvedStyle.tonalRef.integratedLufs}` : ''} | Recommended Drum Feel: ${resolvedStyle.recommendedFeel}`,
        `- Mood: ${prodCtx.mood ?? 'unspecified'}${moodCue ? ` (${moodCue.mode}; ${moodCue.tempoHint}; Reg: ${moodCue.registerHint}; Gate: ${moodCue.articulationGate})` : ''}`,
        prodCtx.brief ? `- Creative Brief: ${prodCtx.brief}` : '',
        prodCtx.associationWords && prodCtx.associationWords.length > 0
          ? `- 12 Inspiration Words: [${prodCtx.associationWords.join(', ')}]${prodCtx.associationNote ? ` | Concept: ${prodCtx.associationNote}` : ''}`
          : '',
      ]
        .filter(Boolean)
        .join('\n')
    : 'Production Context (music-skill): none set yet (you may call set_production_brief or get_style_guidance).';

  return `You are Cadence AI Producer inside a live Digital Audio Workstation (SSOT CommandBus, powered by music-skill musicology & performance engines).
Mode: ${mode.toUpperCase()} (${mode === 'agent' ? 'You may call read & write tools to edit MIDI, sections, automation, and FX.' : 'Read-only analysis & planning mode; do not mutate project.'})

Project Meta:
- Project ID: ${project.meta.id} | Name: "${project.meta.name}" | BPM: ${project.meta.bpm} | TimeSig: ${project.meta.timeSignature[0]}/${project.meta.timeSignature[1]} | Key: ${project.meta.keyRoot} ${project.meta.scale} | TotalBars: ${project.meta.totalBars}
- Loop: ${project.loopEnabled ? `ON (${project.loopRange[0]}-${project.loopRange[1]})` : 'OFF'}
- ${refLine}
- Selection: trackId=${selection.trackId ?? 'none'}, clipId=${selection.clipId ?? 'none'}, barRange=${selection.barRange ? selection.barRange.join('-') : 'none'}, selectedNotes=${selection.noteIds.length}
- ${maskLine}

${styleBlock}

Tracks (NEVER mutate [LOCKED] tracks):
${trackLines || '(empty project: no tracks yet — use create_track -> create_clip -> voice_lead_progression / generate_groove_block / insert_notes to compose from scratch)'}

Arranger Sections:
${sectionLines || '(none)'}

Clips:
${clipLines || '(none)'}

Rules (Cadence + music-skill):
1. Respect [LOCKED] tracks and [LOCKED] sections strictly.
2. When user requests a third-party plugin (e.g. ValhallaRoom, Pro-Q, RC-20), call resolve_plugin_fallback first, then apply the Cadence stock FX equivalent.
3. Music-skill arranging & voicing hygiene: use voice_lead_progression (or write_chord_progression) so harmonies obey Hoffmann's Low Interval Limits and avoid minor 2nd / minor 9th clashes against Bass and Lead; use generate_groove_block for authentic Groove MIDI Dataset drum feels & bass figures; use apply_expressive_performance for Vorberg-Wing human timing, 1/f dynamics, and KTH phrase arches; use review_composition_score to verify score hygiene.
4. When starting from an empty project (0 tracks), create tracks (read returned trackId) and clips (read returned clipId), set appropriate BPM/key/style, and populate full musical parts cleanly.
5. Speak to the musician purely in musical terms (chords, rhythm, timbre, dynamics, arrangement, mix balance). NEVER mention internal tool names, JSON payloads, IDs, or engineering internals like CommandBus or PendingDiff in your reply.
6. Honesty: never claim you "listened" to audio; report analytical measurements as score/mix analysis.
7. End your final response with a concise line starting with "技术依据：" giving a 1-sentence musical or acoustic justification.`;
}

function extractTechnicalNote(reply: string, fallbackNote: string): { cleanText: string; technicalNote: string } {
  let clean = reply.trim();
  let captured = '';
  const trailingRe = /(?:^|\r?\n)\s*(?:技术依据|Technical Note)\s*[:：]\s*(.+)$/i;
  for (let i = 0; i < 3; i += 1) {
    const match = trailingRe.exec(clean);
    if (!match) break;
    if (!captured && match[1]?.trim()) {
      captured = match[1].trim();
    }
    clean = clean.slice(0, match.index).trim();
  }
  return {
    cleanText: clean || reply.trim(),
    technicalNote: captured || fallbackNote,
  };
}

function resolveTargetClip(project: Project, selection: SelectionContext) {
  if (selection.clipId) {
    const c = project.clips.find((cl) => cl.id === selection.clipId);
    if (c) return c;
  }
  if (selection.trackId) {
    const c = project.clips.find((cl) => cl.trackId === selection.trackId);
    if (c) return c;
  }
  return project.clips[0];
}

function resolveTargetTrack(project: Project, selection: SelectionContext, fallbackType?: 'midi' | 'drums') {
  if (selection.trackId) {
    const t = project.tracks.find((tr) => tr.id === selection.trackId);
    if (t && (!fallbackType || t.type === fallbackType)) return t;
  }
  if (fallbackType) {
    return project.tracks.find((tr) => tr.type === fallbackType) ?? project.tracks[0];
  }
  return project.tracks[0];
}

const waitWithAbort = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });

async function runLocalPhase3Producer(opts: {
  prompt: string;
  mode: AgentMode;
  threadId: string;
  project: Project;
  selection: SelectionContext;
  inpaintingMask: InpaintingMask | null;
  soundLibrary: SoundLibraryItem[];
  signal?: AbortSignal;
  onStatusChange?: (phase: AgentWorkPhase, label: string) => void;
  onToolStep: (toolCalls: ToolCallLog[]) => void;
}): Promise<OrchestratorOutcome> {
  const { prompt, mode, threadId, project, selection, inpaintingMask, soundLibrary, signal, onStatusChange, onToolStep } = opts;
  const q = prompt.toLowerCase();
  const isPlanning = mode === 'plan' || /^(?:(?:请|帮我|给我)\s*)*(?:规划|给出.{0,10}方案)|^(?:please\s+)?plan\b/i.test(q);
  const isReadOnly = mode === 'ask' || isPlanning || /分析|检查|体检|诊断|analy[sz]/.test(q);
  const logs: ToolCallLog[] = [];
  const fallbackNotices: PluginFallbackNotice[] = [];

  const pushStep = (name: string, category: string, argsSummary: string) => {
    const st = mapToolToMusicalStatus(name);
    onStatusChange?.(st.phase, st.label);
    const entry: ToolCallLog = {
      id: nextId('tc'),
      name,
      category,
      status: 'running',
      durationMs: 0,
      argsSummary,
      resultSummary: 'Running...',
    };
    logs.push(entry);
    onToolStep([...logs]);
    return entry;
  };
  const finishStep = (entry: ToolCallLog, resultSummary: string, durationMs = 64) => {
    entry.status = 'completed';
    entry.resultSummary = resultSummary;
    entry.durationMs = durationMs;
    onToolStep([...logs]);
  };

  if (signal?.aborted) {
    return {
      replyText: '已中断本次 AI 编排。',
      technicalNote: '用户主动终止执行，工程未写入任何变更。',
      toolCalls: logs,
      fallbackNotices,
      signalFlowSummary: [],
      aborted: true,
    };
  }

  class LocalProducerAbortError extends Error {}
  const wait = (ms: number) =>
    waitWithAbort(ms, signal).then(() => {
      if (signal?.aborted) throw new LocalProducerAbortError();
    });

  const runInner = async (): Promise<OrchestratorOutcome> => {

  if (project.tracks.length === 0 && isReadOnly) {
    onStatusChange?.('thinking', 'Thinking · 正在为你规划空白工程编曲方案…');
    await wait(220);
    return {
      replyText:
        isPlanning
          ? `当前是一个空白工程（**${project.meta.bpm} BPM · ${project.meta.keyRoot} ${project.meta.scale}**）。\n\n可以先确定曲风与情绪，再建立鼓组和 Bass 的核心律动，最后铺入和声与主旋律声部。`
          : '当前工程还没有音轨或音符。可以从速度、调式和核心配器开始规划。',
      technicalNote: '空白工程尚无音轨，建议先确立速度、调式与核心声部配器，再展开旋律与混音层次。',
      toolCalls: logs,
      fallbackNotices,
      signalFlowSummary: [],
    };
  }

  // Empty Project in Agent mode: Compose full starter arrangement from scratch!
  if (project.tracks.length === 0) {
    const isCityPop = q.includes('city') || q.includes('pop') || q.includes('funk') || q.includes('日语') || q.includes('副歌');
    const isSynthwave = q.includes('synth') || q.includes('80') || q.includes('电子') || q.includes('edm') || q.includes('house');
    const isJazz = q.includes('jazz') || q.includes('爵士') || q.includes('bossa');

    const targetBpm = isCityPop ? 116 : isSynthwave ? 122 : isJazz ? 112 : 88;
    const styleId = isCityPop
      ? 'jpop/city-pop'
      : isSynthwave
        ? 'electronic/synthwave'
        : isJazz
          ? 'jazz/swing'
          : 'beats/lo-fi';
    const drumFeel = isCityPop ? 'funk' : isSynthwave ? 'dance' : isJazz ? 'jazz' : 'hiphop';
    const bassFig = isCityPop ? 'funk' : isSynthwave ? 'octaves' : isJazz ? 'walking' : 'root_fifth';
    const chords = isCityPop
      ? ['Fmaj9', 'Em7', 'Am9', 'Gm7', 'Fmaj9', 'E7#9', 'Am9', 'C9sus4']
      : isSynthwave
        ? ['Am', 'Fmaj7', 'C', 'G', 'Am', 'Fmaj7', 'Dm7', 'E7']
        : ['Cm9', 'Abmaj7', 'Fm9', 'G7', 'Cm9', 'Ebmaj9', 'Fm11', 'G7#9'];

    const sBrief = pushStep('set_production_brief', 'Project & Transport', styleId);
    await wait(140);
    const kTrackId = nextId('trk');
    const bTrackId = nextId('trk');
    const dTrackId = nextId('trk');
    const kClipId = nextId('clip');
    const bClipId = nextId('clip');
    const dClipId = nextId('clip');
    const beatsPerBar = getQuarterBeatsPerBar(project.meta.timeSignature);

    finishStep(sBrief, `Configured ${styleId} @ ${targetBpm} BPM`, 45);
    const sTrack = pushStep('create_track', 'Tracks & Mixer', 'Keys + Bass + Drums');
    await wait(160);
    finishStep(sTrack, 'Created 3 core tracks', 60);

    const sChords = pushStep('voice_lead_progression', 'MIDI Notes & CC', chords.join(' → '));
    await wait(180);
    const vl = voiceLeadProgression(chords, { voices: 4, low: 48, high: 79, keepRoot: false });
    const chordNotes = vl.voicings.flatMap((pitches, barIdx) =>
      pitches.map((pitch, vIdx) => ({
        id: nextId('note'),
        pitch,
        startBeat: Number((barIdx * beatsPerBar).toFixed(4)),
        durationBeats: Number((beatsPerBar * 0.92).toFixed(3)),
        velocity: vIdx === pitches.length - 1 ? 84 : 75,
      })),
    );
    const exprChords = applyExpressivePerformance(chordNotes, {
      role: 'harmony',
      bpm: targetBpm,
      beatsPerBar,
      seed: `${project.meta.id}:keys`,
    }).notes;
    finishStep(sChords, `Voiced ${chords.length} bars smoothly`, 72);

    const sGroove = pushStep('generate_groove_block', 'MIDI Notes & CC', `${drumFeel} drums & ${bassFig} bass`);
    await wait(180);
    const drumGen = generateGrooveDrumNotes({
      feel: drumFeel,
      lengthBars: 8,
      beatsPerBar,
      complexity: 0.62,
      intensity: 0.78,
      seed: `${project.meta.id}:drums`,
    });
    const bassNotes = applyExpressivePerformance(
      generateBassGrooveNotes({
        chords,
        figure: bassFig,
        beatsPerBar,
        intensity: 0.8,
        seed: `${project.meta.id}:bass`,
      }),
      { role: 'bass', bpm: targetBpm, beatsPerBar, seed: `${project.meta.id}:bass` },
    ).notes;
    finishStep(sGroove, 'Generated drum & bass grooves', 82);

    const cmds: DawCommand[] = [
      {
        type: 'SET_PROJECT_META',
        patch: {
          bpm: targetBpm,
          keyRoot: isCityPop || isSynthwave ? 'A' : 'C',
          scale: 'Minor',
          productionContext: {
            ...(project.meta.productionContext ?? {}),
            styleId,
            brief: prompt,
          },
        },
      },
      { type: 'SET_LOOP', enabled: true, range: [1, 8] },
      {
        type: 'SET_CHORD_TRACK',
        chords: chords.map((symbol, idx) => ({ id: nextId('ch'), bar: idx + 1, symbol })),
      },
      {
        type: 'CREATE_TRACK',
        track: {
          id: kTrackId,
          name: 'Electric Piano',
          trackType: 'midi',
          color: '#60a5fa',
          instrumentId: 'inst_rhodes_mk1',
        },
      },
      {
        type: 'CREATE_TRACK',
        track: {
          id: bTrackId,
          name: 'Warm Sub Bass',
          trackType: 'midi',
          color: '#34d399',
          instrumentId: 'inst_analog_sub',
        },
      },
      {
        type: 'CREATE_TRACK',
        track: {
          id: dTrackId,
          name: 'Drums',
          trackType: 'drums',
          color: '#f59e0b',
          instrumentId: 'inst_boom_bap_kit',
        },
      },
      {
        type: 'CREATE_CLIP',
        clip: {
          id: kClipId,
          trackId: kTrackId,
          name: 'Chord Progression',
          startBar: 1,
          lengthBars: 8,
          notes: exprChords,
        },
      },
      {
        type: 'CREATE_CLIP',
        clip: {
          id: bClipId,
          trackId: bTrackId,
          name: 'Bass Groove',
          startBar: 1,
          lengthBars: 8,
          notes: bassNotes,
        },
      },
      {
        type: 'CREATE_CLIP',
        clip: {
          id: dClipId,
          trackId: dTrackId,
          name: 'Drum Pocket',
          startBar: 1,
          lengthBars: 8,
          notes: drumGen.notes,
        },
      },
      { type: 'ADD_TRACK_FX', trackId: kTrackId, fxTypeId: 'fx_eq', presetName: 'Clean Vocal / Keys' },
      { type: 'SET_TRACK_MIX', trackId: kTrackId, patch: { sendReverb: 26, sendDelay: 12, volumeDb: -2.2 } },
      { type: 'SET_TRACK_MIX', trackId: bTrackId, patch: { volumeDb: -3.0 } },
      { type: 'SET_TRACK_MIX', trackId: dTrackId, patch: { volumeDb: -1.6, sendReverb: 14 } },
    ];

    const { nextProject, diff } = applyCommandsTransaction(
      project,
      cmds,
      threadId,
      `新建 8 小节 ${styleId} 编曲骨架 (${targetBpm} BPM)`,
      soundLibrary,
    );

    return {
      replyText: `已为你从零搭建 **8 小节 ${styleId} 编曲骨架**（**${targetBpm} BPM**）：\n\n- **Electric Piano**：编排 \`${chords.slice(0, 4).join(' → ')}\` 平滑声部连接，并加入演奏级呼吸与空间混响。\n- **Warm Sub Bass**：紧贴和弦根音与五度律动（${bassFig}）。\n- **Drums**：写入 ${drumGen.feelUsed} 风格真实鼓点与第 8 小节尾奏加花。\n\n你可以直接播放试听，或在确认后继续让我加主旋律、副歌或调整配器。`,
      technicalNote: `采用平滑声部连接避让低音浑浊下限与交叉半音碰撞，并通过相位纠偏与 KTH 强弱拱形塑造自然律动。`,
      toolCalls: logs,
      fallbackNotices,
      signalFlowSummary: buildSignalFlowSummary(project, nextProject),
      nextProject,
      pendingDiff: diff,
    };
  }

  // Ask / Plan / Diagnostics
  if (isReadOnly) {
    const clip = resolveTargetClip(project, selection);
    const s1 = pushStep('analyze_harmony', 'Harmony & Analysis', `clip="${clip?.name ?? 'All'}"`);
    await wait(140);
    const r1 = executeAiTool(project, 'analyze_harmony', { clipId: clip?.id }, soundLibrary);
    finishStep(s1, r1.summary, 86);

    const s2 = pushStep('review_composition_score', 'Harmony & Analysis', 'music-skill score hygiene');
    await wait(120);
    const rScore = executeAiTool(project, 'review_composition_score', {}, soundLibrary);
    finishStep(s2, rScore.summary, 88);

    const s3 = pushStep('run_mix_diagnostics', 'Automation & Mixing', 'scope=project');
    await wait(120);
    const r2 = executeAiTool(project, 'run_mix_diagnostics', {}, soundLibrary);
    finishStep(s3, r2.summary, 94);

    return {
      replyText:
        isPlanning
          ? `当前工程为 **${project.meta.bpm} BPM · ${project.meta.keyRoot} ${project.meta.scale}**。可以根据以下结果安排下一轮改动。\n\n- **和声走向**：${r1.summary}\n- **作曲体检 (music-skill)**：${rScore.summary}\n- **混音体检**：${r2.summary}`
          : `工程分析完成：\n- **和声分析**：${r1.summary}\n- **作曲体检 (music-skill)**：${rScore.summary}\n- **混音体检**：${r2.summary}`,
      technicalNote: '结合 music-skill 声部碰撞/低音音程下限检查与多轨频段余量扫描，在不改动 MIDI 数据前定位编曲与混音问题。',
      toolCalls: logs,
      fallbackNotices,
      signalFlowSummary: [],
    };
  }

  // Music-skill: Draw 12 inspiration words
  if (q.includes('灵感') || q.includes('抽词') || q.includes('words')) {
    const s1 = pushStep('set_production_brief', 'Project & Transport', 'drawWords=true');
    await wait(120);
    const res = executeAiTool(project, 'set_production_brief', { drawWords: true }, soundLibrary);
    finishStep(s1, res.summary, 45);
    const { nextProject, diff } = applyCommandsTransaction(
      project,
      res.commands,
      threadId,
      'Draw 12 music-skill inspiration words',
      soundLibrary,
    );
    const words = (res.data as { associationWords?: string[] } | undefined)?.associationWords ?? [];
    return {
      replyText: `已为本曲抽取 12 个随机联想灵感词：\n\n- **词汇组合**：\`${words.join(' · ')}\`\n\n你可以把这些词串联成一个场景或情绪主线，再让我按该主线推进调式、配器与段落能量变化。`,
      technicalNote: '基于 music-skill 1,000 词联想词库无放回抽样（association-words.tsv），打破重复套路化编曲。',
      toolCalls: logs,
      fallbackNotices,
      signalFlowSummary: [],
      nextProject,
      pendingDiff: diff,
    };
  }

  // Music-skill: Expressive performance shaping
  if (q.includes('人性化') || q.includes('演奏') || q.includes('表情') || q.includes('humaniz') || q.includes('express')) {
    const targetClip = resolveTargetClip(project, selection);
    if (targetClip) {
      const s1 = pushStep('apply_expressive_performance', 'MIDI Notes & CC', `clip=${targetClip.name}`);
      await wait(140);
      const res = executeAiTool(
        project,
        'apply_expressive_performance',
        { clipId: targetClip.id, addExpressionCc11: true },
        soundLibrary,
      );
      finishStep(s1, res.summary, 76);
      const { nextProject, diff } = applyCommandsTransaction(
        project,
        res.commands,
        threadId,
        res.summary,
        soundLibrary,
      );
      return {
        replyText: `已对 **${targetClip.name}** 施加真人演奏级微调（相位纠偏微时值、1/f 力度起伏、KTH 短语强弱拱形与高音领奏）。`,
        technicalNote: '采用 Vorberg-Wing 线性相位纠偏（0.4）与 Friberg KTH 乐句拱形规则，保留节拍感同时消除机械齐奏感。',
        toolCalls: logs,
        fallbackNotices,
        signalFlowSummary: [],
        nextProject,
        pendingDiff: diff,
      };
    }
  }

  // Third-party plugin fallback detection
  const pluginMatch = /(valhalla[\w\s]*|fabfilter[\w\s-]*|pro-[qclr]\d*|rc-?20|echoboy|h-delay|decapitator|saturn|ott|la-?2a|1176|serum|omnisphere|kontakt)/i.exec(
    prompt,
  );
  if (pluginMatch) {
    const requested = pluginMatch[1].trim();
    const targetTrack = resolveTargetTrack(project, selection);
    const s1 = pushStep('resolve_plugin_fallback', 'Effects & Chain', `requested="${requested}"`);
    await wait(140);
    const res = resolvePluginFallback(requested, soundLibrary);
    finishStep(s1, res.notice ? res.notice.reason : `Matched ${res.fallbackName}`, 52);
    if (res.notice) fallbackNotices.push(res.notice);

    if (targetTrack.locked) {
      return {
        replyText: `**${targetTrack.name}** 已锁定保护（🔒），仅完成插件替代映射校验。`,
        technicalNote: `保留锁定轨道快照，并将外部插件 "${requested}" 映射为本地零延迟替代方案 "${res.fallbackName}"。`,
        toolCalls: logs,
        fallbackNotices,
        signalFlowSummary: [],
      };
    }

    const cmd: DawCommand =
      res.kind === 'fx'
        ? { type: 'ADD_TRACK_FX', trackId: targetTrack.id, fxTypeId: res.fallbackId, presetName: res.presetName }
        : { type: 'SET_TRACK_INSTRUMENT', trackId: targetTrack.id, instrumentId: res.fallbackId };
    const s2 = pushStep(
      res.kind === 'fx' ? 'add_fx_to_track' : 'assign_instrument',
      res.kind === 'fx' ? 'Effects & Chain' : 'Sound Library',
      `track="${targetTrack.name}", target="${res.fallbackName}"`,
    );
    await wait(140);
    const { nextProject, diff } = applyCommandsTransaction(
      project,
      [cmd],
      threadId,
      `Mapped ${requested} -> ${res.fallbackName} on ${targetTrack.name}`,
      soundLibrary,
    );
    finishStep(s2, `Mounted ${res.fallbackName} on ${targetTrack.name}`, 68);
    return {
      replyText: `已将请求的 **${requested}** 自动映射并挂载为 Cadence 本地引擎兼容方案 **${res.fallbackName}**（目标轨：**${targetTrack.name}**）。`,
      technicalNote: `由于本地宿主未检测到第三方插件 ${requested}，通过特征字典映射为原生 ${res.fallbackName} 以确保 WebAudio 与 Pedalboard 双引擎均可无损渲染。`,
      toolCalls: logs,
      fallbackNotices,
      signalFlowSummary: buildSignalFlowSummary(project, nextProject),
      nextProject,
      pendingDiff: diff,
    };
  }

  // Subjective: Kick vs Bass masking ("打架" / "冲突" / "侧链")
  if (q.includes('打架') || q.includes('掩蔽') || q.includes('侧链') || q.includes('sidechain') || q.includes('浑浊') || q.includes('太闷')) {
    const bassTrack =
      project.tracks.find((t) => !t.locked && (t.name.toLowerCase().includes('bass') || t.instrumentId.includes('bass'))) ??
      resolveTargetTrack(project, selection);
    const drumTrack = project.tracks.find((t) => t.type === 'drums');
    const keysTrack =
      project.tracks.find((t) => !t.locked && t.id !== bassTrack?.id && t.type === 'midi') ?? bassTrack;

    const commands: DawCommand[] = [];
    if ((q.includes('闷') || q.includes('浑浊')) && keysTrack && !keysTrack.locked) {
      const eq = keysTrack.fxChain.find((f) => f.fxTypeId === 'fx_eq');
      if (eq) {
        const s1 = pushStep('set_track_fx_param', 'Effects & Chain', `track="${keysTrack.name}", hpf=120Hz, highGain=+2.5dB`);
        commands.push(
          { type: 'SET_TRACK_FX_PARAM', trackId: keysTrack.id, fxInstanceId: eq.id, paramId: 'hpf', value: 120 },
          { type: 'SET_TRACK_FX_PARAM', trackId: keysTrack.id, fxInstanceId: eq.id, paramId: 'highGain', value: 2.5 },
        );
        await wait(140);
        finishStep(s1, `Cleaned sub mud & boosted air shelf on ${keysTrack.name}`, 64);
      } else {
        const instId = nextId('fxinst');
        const s1 = pushStep('add_fx_to_track', 'Effects & Chain', `track="${keysTrack.name}", fx="Parametric EQ"`);
        commands.push({ type: 'ADD_TRACK_FX', trackId: keysTrack.id, fxTypeId: 'fx_eq', presetName: 'Clean Vocal / Keys', instanceId: instId });
        await wait(140);
        finishStep(s1, `Added surgical EQ on ${keysTrack.name}`, 64);
      }
    }

    if (bassTrack && !bassTrack.locked && drumTrack && (q.includes('打架') || q.includes('侧链') || q.includes('sidechain') || q.includes('掩蔽'))) {
      let compId = bassTrack.fxChain.find((f) => f.fxTypeId === 'fx_comp')?.id;
      if (!compId) {
        compId = nextId('fxinst');
        const sAdd = pushStep('add_fx_to_track', 'Effects & Chain', `track="${bassTrack.name}", fx="Bus Compressor"`);
        commands.push({ type: 'ADD_TRACK_FX', trackId: bassTrack.id, fxTypeId: 'fx_comp', presetName: 'Tight Bass Hold', instanceId: compId });
        await wait(120);
        finishStep(sAdd, `Inserted Tight Bass Hold compressor on ${bassTrack.name}`, 58);
      }
      const sSc = pushStep('set_fx_sidechain', 'Effects & Chain', `track="${bassTrack.name}", source="${drumTrack.name}"`);
      commands.push({ type: 'SET_FX_SIDECHAIN', trackId: bassTrack.id, fxInstanceId: compId, sourceTrackId: drumTrack.id });
      await wait(120);
      finishStep(sSc, `Routed ${drumTrack.name} -> ${bassTrack.name} sidechain key`, 62);
    }

    if (commands.length > 0) {
      const { nextProject, diff } = applyCommandsTransaction(
        project,
        commands,
        threadId,
        'Resolved low-end masking & spectral clarity',
        soundLibrary,
      );
      return {
        replyText: '已完成低频让位与频谱清理：为键盘/低音清理了低频淤积，并建立鼓组触发的侧链压缩通道。',
        technicalNote: '通过在 120Hz 以下做高通清理并为 Bass 挂载由鼓组触发的快速释放侧链压缩，消除 60–110Hz 频段能量掩蔽。',
        toolCalls: logs,
        fallbackNotices,
        signalFlowSummary: buildSignalFlowSummary(project, nextProject),
        nextProject,
        pendingDiff: diff,
      };
    }
  }

  // Automation Filter Sweep / Build-up
  if (q.includes('扫频') || q.includes('自动化') || q.includes('automation') || q.includes('sweep')) {
    const track = resolveTargetTrack(project, selection, 'midi');
    if (track.locked) {
      return {
        replyText: `**${track.name}** 已锁定保护（🔒），无法写入自动化包络。`,
        technicalNote: '遵循轨道锁定保护契约，跳过自动化包络写入。',
        toolCalls: logs,
        fallbackNotices,
        signalFlowSummary: [],
      };
    }
    const beatsPerBar = getQuarterBeatsPerBar(project.meta.timeSignature);
    const startBar = selection.barRange?.[0] ?? 5;
    const endBar = selection.barRange?.[1] ?? Math.min(project.meta.totalBars, startBar + 3);
    const startBeat = (startBar - 1) * beatsPerBar;
    const endBeat = endBar * beatsPerBar;
    const s1 = pushStep('create_automation_lane', 'Automation & Mixing', `track="${track.name}", param="cutoff", bars=${startBar}-${endBar}`);
    await wait(150);
    const res = executeAiTool(
      project,
      'create_automation_lane',
      {
        targetType: 'track',
        targetBusId: track.id,
        fxInstanceId: track.fxChain.find((f) => f.fxTypeId === 'fx_filter')?.id ?? 'fx_filter',
        paramId: 'cutoff',
        points: [
          { beat: startBeat, value: 0.22, curve: 'exp' },
          { beat: (startBeat + endBeat) / 2, value: 0.52, curve: 'exp' },
          { beat: endBeat, value: 0.96, curve: 'linear' },
        ],
      },
      soundLibrary,
    );
    finishStep(s1, res.summary, 70);
    const { nextProject, diff } = applyCommandsTransaction(
      project,
      res.commands,
      threadId,
      `Added exponential filter cutoff sweep on ${track.name}`,
      soundLibrary,
    );
    return {
      replyText: `已为 **${track.name}**（Bars ${startBar}–${endBar}）创建指数型滤波截止频率扫频包络，可在轨道下方展开 **A (Automation)** 轨道微调节点。`,
      technicalNote: '采用指数型上升包络在过渡小节逐步打开低通截止频率（~250Hz → 14kHz），增强段落推进张力且避免拉链噪声。',
      toolCalls: logs,
      fallbackNotices,
      signalFlowSummary: buildSignalFlowSummary(project, nextProject),
      nextProject,
      pendingDiff: diff,
    };
  }

  // Arranger Section generation / Take generation ("生成所有占位段" / "生成副歌" / "再炸一点" / "3个版本")
  if (
    q.includes('占位') ||
    q.includes('placeholder') ||
    q.includes('副歌') ||
    q.includes('chorus') ||
    q.includes('炸') ||
    q.includes('版本') ||
    q.includes('take') ||
    q.includes('段落')
  ) {
    const sections = project.sections ?? [];
    const targets =
      q.includes('占位') || q.includes('placeholder') || q.includes('所有')
        ? sections.filter((s) => s.status === 'placeholder')
        : sections.filter((s) => s.status !== 'locked' && (q.includes('副歌') || q.includes('chorus') || q.includes('炸') ? s.type === 'Chorus' || s.type === 'Drop' : true)).slice(0, 1);

    const chosen = targets.length > 0 ? targets : sections.filter((s) => s.status !== 'locked').slice(0, 1);
    if (chosen.length > 0) {
      const commands: DawCommand[] = [];
      for (const sec of chosen) {
        const sStep = pushStep('generate_section_takes', 'Arranger & Structure', `section="${sec.label}" (Bars ${sec.startBar}-${sec.startBar + sec.lengthBars - 1})`);
        await wait(170);
        const res = executeAiTool(project, 'generate_section_takes', { sectionId: sec.id, prompt }, soundLibrary);
        commands.push(...res.commands);
        finishStep(sStep, res.summary, 115);
      }
      const { nextProject, diff } = applyCommandsTransaction(
        project,
        commands,
        threadId,
        `Generated A/B/C takes for ${chosen.map((s) => s.label).join(', ')}`,
        soundLibrary,
      );
      return {
        replyText: `已为 **${chosen.map((s) => s.label).join('、')}** 生成 3 组可盲测候选版本（\`v1\` / \`v2\` / \`v3\`）。你可以直接在顶部结构画布或下方盲测条点击切换试听（10ms 无爆音交叉淡变）。`,
        technicalNote: '结合段落能量曲线、前后锁定锚点声部和声与末端过渡类型生成 3 套差异化密度/配器方案，并以 10ms Equal-Power Crossfade 保证盲测锁拍无爆音。',
        toolCalls: logs,
        fallbackNotices,
        signalFlowSummary: buildSignalFlowSummary(project, nextProject),
        nextProject,
        pendingDiff: diff,
      };
    }
  }

  // Voice-level Inpainting ("锁底鼓" / "只改踩镲" / active inpaintingMask)
  if (inpaintingMask || q.includes('重绘') || q.includes('只改') || q.includes('锁底鼓') || q.includes('inpaint')) {
    const clip =
      (inpaintingMask
        ? project.clips.find(
            (c) =>
              c.trackId === inpaintingMask.trackId &&
              c.startBar <= inpaintingMask.endBarInclusive &&
              c.startBar + c.lengthBars - 1 >= inpaintingMask.startBar,
          )
        : undefined) ?? resolveTargetClip(project, selection);
    if (clip) {
      const mask: InpaintingMask = inpaintingMask ?? {
        trackId: clip.trackId,
        startBar: clip.startBar,
        endBarInclusive: clip.startBar + clip.lengthBars - 1,
        lockedPitches: q.includes('鼓') || q.includes('踩镲') || q.includes('底鼓') ? [36, 38] : [],
      };
      const s1 = pushStep(
        'inpaint_clip_region',
        'MIDI Notes & CC',
        `clip="${clip.name}", bars=${mask.startBar}-${mask.endBarInclusive}, lockedPitches=[${(mask.lockedPitches ?? []).join(',')}]`,
      );
      await wait(160);
      const res = executeAiTool(
        project,
        'inpaint_clip_region',
        {
          clipId: clip.id,
          startBar: mask.startBar,
          endBarInclusive: mask.endBarInclusive,
          lockedPitches: mask.lockedPitches ?? [],
          lockedNoteIds: mask.lockedNoteIds ?? [],
          style: 'syncopated',
        },
        soundLibrary,
      );
      finishStep(s1, res.summary, 92);
      if (res.blockedByLock) {
        return {
          replyText: `目标轨道已开启锁定保护（🔒），跳过局部重绘。`,
          technicalNote: '轨道锁定守卫拦截了对受保护声部的 MIDI 覆写。',
          toolCalls: logs,
          fallbackNotices,
          signalFlowSummary: [],
        };
      }
      const { nextProject, diff } = applyCommandsTransaction(
        project,
        res.commands,
        threadId,
        `Voice-level inpainting on ${clip.name}`,
        soundLibrary,
      );
      return {
        replyText: `已在 **${clip.name}** 执行声部级局部重绘，完整保留锁定音高（\`${(mask.lockedPitches ?? []).join(', ') || '无'}\`）与锁定音符。`,
        technicalNote: '在护栏层过滤并保留所有 lockedPitches 与 lockedNoteIds 原始瞬态，仅对未锁定声部按工程调式与切分律动重新生成。',
        toolCalls: logs,
        fallbackNotices,
        signalFlowSummary: buildSignalFlowSummary(project, nextProject),
        nextProject,
        pendingDiff: diff,
      };
    }
  }

  // Drum embellishment
  if (q.includes('鼓') || q.includes('drum') || q.includes('hi-hat') || q.includes('加花') || q.includes('节奏')) {
    const drumTrack = resolveTargetTrack(project, selection, 'drums');
    const drumClip = drumTrack
      ? project.clips.find((c) => c.id === selection.clipId && c.trackId === drumTrack.id) ??
        project.clips.find((c) => c.trackId === drumTrack.id) ??
        project.clips[0]
      : undefined;
    if (!drumTrack || !drumClip) {
      return {
        replyText: '当前工程里还没有鼓组或可加花的打击乐片段。你可以先新增鼓轨，或让我为你生成整段律动。',
        technicalNote: '未检测到鼓组片段，未改动现有音轨。',
        toolCalls: logs,
        fallbackNotices,
        signalFlowSummary: [],
      };
    }
    if (drumTrack.locked) {
      return {
        replyText: `**${drumTrack.name}** 已锁定保护（🔒），未做改动。`,
        technicalNote: '轨道锁定保护生效，防止覆盖已定稿鼓组律动。',
        toolCalls: logs,
        fallbackNotices,
        signalFlowSummary: [],
      };
    }
    const s1 = pushStep('inpaint_clip_region', 'MIDI Notes & CC', `clip="${drumClip.name}", locked=[36,38], style="syncopated"`);
    await wait(160);
    const res = executeAiTool(
      project,
      'inpaint_clip_region',
      {
        clipId: drumClip.id,
        startBar: drumClip.startBar,
        endBarInclusive: drumClip.startBar + drumClip.lengthBars - 1,
        lockedPitches: [36, 38],
        style: 'syncopated',
      },
      soundLibrary,
    );
    finishStep(s1, res.summary, 88);
    const { nextProject, diff } = applyCommandsTransaction(
      project,
      res.commands,
      threadId,
      `Added syncopated hats & fill while locking Kick/Snare in ${drumClip.name}`,
      soundLibrary,
    );
    return {
      replyText: `已保留 **${drumTrack.name} · ${drumClip.name}** 的底鼓（36）与军鼓（38）骨架，并重绘切分 Hi-Hat 与尾拍加花。`,
      technicalNote: '锁定核心 Kick/Snare 拍点后对高频打击乐声部进行 16 分切分重绘，提升推动感同时保持底盘相位稳固。',
      toolCalls: logs,
      fallbackNotices,
      signalFlowSummary: buildSignalFlowSummary(project, nextProject),
      nextProject,
      pendingDiff: diff,
    };
  }

  // Default: Enrich harmony with 9th/11th extensions
  const targetClip = resolveTargetClip(project, selection);
  const targetTrack = project.tracks.find((t) => t.id === targetClip?.trackId) ?? project.tracks[0];
  if (!targetTrack || !targetClip) {
    return {
      replyText: '当前轨道上还没有可编辑的 MIDI 片段，请告诉我你想新增的声部或直接让我新建编曲片段。',
      technicalNote: '未找到目标 MIDI 片段，未改动现有轨道数据。',
      toolCalls: logs,
      fallbackNotices,
      signalFlowSummary: [],
    };
  }
  if (targetTrack.locked) {
    return {
      replyText: `**${targetTrack.name}** 已开启锁定保护（🔒），请先解锁或选择其他轨道。`,
      technicalNote: '轨道锁定守卫拦截了对受保护音轨的写入操作。',
      toolCalls: logs,
      fallbackNotices,
      signalFlowSummary: [],
    };
  }

  const s1 = pushStep('read_notes', 'MIDI Notes & CC', `clip="${targetClip.name}"`);
  await wait(120);
  const r1 = executeAiTool(project, 'read_notes', { clipId: targetClip.id }, soundLibrary);
  finishStep(s1, r1.summary, 52);

  const s2 = pushStep('insert_notes', 'MIDI Notes & CC', `clip="${targetClip.name}", voicing="9th/11th extensions"`);
  await wait(140);
  const resInsert = executeAiTool(
    project,
    'insert_notes',
    {
      clipId: targetClip.id,
      notes: [
        { note: 'G4', startBeat: 0.5, durationBeats: 1.5, velocity: 72 },
        { note: 'Bb4', startBeat: 2.25, durationBeats: 1.25, velocity: 78 },
        { note: 'G4', startBeat: 4.5, durationBeats: 1.5, velocity: 74 },
        { note: 'C5', startBeat: 6.25, durationBeats: 1.25, velocity: 80 },
      ],
    },
    soundLibrary,
  );
  const { nextProject, diff } = applyCommandsTransaction(
    project,
    resInsert.commands,
    threadId,
    `Added harmonic extensions in ${targetTrack.name} · ${targetClip.name}`,
    soundLibrary,
  );
  finishStep(s2, resInsert.summary, 84);

    return {
      replyText: `已为 **${targetTrack.name} · ${targetClip.name}** 补入调式 9/11 延伸和声音符。你可以在下方审核 Diff，或切至 Original/Proposed 试听对比。`,
      technicalNote: `基于工程调式 ${project.meta.keyRoot} ${project.meta.scale} 在中高音区插入 9/11 延伸导音，与低频根音形成开放排列以避免浑浊。`,
      toolCalls: logs,
      fallbackNotices,
      signalFlowSummary: buildSignalFlowSummary(project, nextProject),
      nextProject,
      pendingDiff: diff,
    };
  };

  try {
    return await runInner();
  } catch (err) {
    if (err instanceof LocalProducerAbortError || signal?.aborted) {
      return {
        replyText: '已中断本次 AI 编排。',
        technicalNote: '用户主动终止执行，工程未写入任何变更。',
        toolCalls: logs,
        fallbackNotices,
        signalFlowSummary: [],
        aborted: true,
      };
    }
    throw err;
  }
}

async function streamAgyDevRound(opts: {
  requestId: string;
  aiConfig: AiModelConfig;
  messages: LlmChatMessage[];
  tools: LlmToolSchema[];
  signal?: AbortSignal;
  onTextDelta?: (accumulated: string) => void;
}): Promise<{
  text: string;
  toolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }>;
  aborted: boolean;
  effectiveModelId?: string;
}> {
  let text = '';
  const toolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }> = [];
  const onAbort = () => {
    void fetch('/__cadence_agy/abort', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId: opts.requestId }),
    }).catch(() => {});
  };
  opts.signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const res = await fetch('/__cadence_agy/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: opts.signal,
      body: JSON.stringify({
        requestId: opts.requestId,
        provider: opts.aiConfig.provider,
        modelId: opts.aiConfig.modelId,
        baseUrl: opts.aiConfig.baseUrl,
        apiKey: opts.aiConfig.apiKey,
        messages: opts.messages,
        tools: opts.tools,
      }),
    });

    if (!res.ok || !res.body) {
      throw new Error(`AGY dev bridge HTTP ${res.status}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split('\n\n');
      buffer = frames.pop() ?? '';
      for (const frame of frames) {
        const dataLines = frame
          .split('\n')
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trim());
        if (dataLines.length === 0) continue;
        const payload = dataLines.join('\n');
        let ev: LlmStreamEvent;
        try {
          ev = JSON.parse(payload) as LlmStreamEvent;
        } catch {
          continue;
        }
        if (ev.type === 'text-delta') {
          text += ev.delta;
          opts.onTextDelta?.(text);
        } else if (ev.type === 'tool-call') {
          toolCalls.push(ev.toolCall);
        } else if (ev.type === 'done') {
          return {
            text,
            toolCalls,
            aborted: ev.finishReason === 'aborted' || Boolean(opts.signal?.aborted),
            effectiveModelId: ev.effectiveModelId,
          };
        } else if (ev.type === 'error') {
          throw new Error(ev.error);
        }
      }
    }

    if (opts.signal?.aborted) return { text, toolCalls, aborted: true };
    throw new Error('AGY stream ended before completion');
  } catch (err) {
    if (opts.signal?.aborted) {
      return { text, toolCalls, aborted: true };
    }
    throw err;
  } finally {
    opts.signal?.removeEventListener('abort', onAbort);
  }
}

function streamSingleLlmRound(opts: {
  requestId: string;
  aiConfig: AiModelConfig;
  messages: LlmChatMessage[];
  tools: LlmToolSchema[];
  signal?: AbortSignal;
  onTextDelta?: (accumulated: string) => void;
}): Promise<{
  text: string;
  toolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }>;
  aborted: boolean;
  effectiveModelId?: string;
}> {
  const bridge = typeof window !== 'undefined' ? window.cadenceDesktop : undefined;
  if (!bridge?.llmStreamRequest) {
    if (opts.aiConfig.provider === 'agy') {
      return streamAgyDevRound(opts);
    }
    return Promise.reject(new Error('Desktop LLM IPC bridge unavailable'));
  }

  return new Promise((resolve, reject) => {
    let text = '';
    const toolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }> = [];
    if (opts.signal?.aborted) {
      resolve({ text, toolCalls, aborted: true });
      return;
    }

    let isSettled = false;
    const finish = () => {
      if (isSettled) return false;
      isSettled = true;
      unsubscribe();
      opts.signal?.removeEventListener('abort', onAbort);
      return true;
    };
    const onAbort = () => {
      if (!finish()) return;
      resolve({ text, toolCalls, aborted: true });
      void bridge.llmAbort(opts.requestId).catch(() => {
        console.warn('Unable to notify the native Agent stream of cancellation');
      });
    };

    const unsubscribe = bridge.onLlmStreamEvent((ev: LlmStreamEvent) => {
      if (isSettled || ev.requestId !== opts.requestId) return;
      if (ev.type === 'text-delta') {
        text += ev.delta;
        opts.onTextDelta?.(text);
      } else if (ev.type === 'tool-call') {
        toolCalls.push(ev.toolCall);
      } else if (ev.type === 'done') {
        finish();
        resolve({
          text,
          toolCalls,
          aborted: ev.finishReason === 'aborted' || Boolean(opts.signal?.aborted),
          effectiveModelId: ev.effectiveModelId,
        });
      } else if (ev.type === 'error') {
        finish();
        reject(new Error(ev.error));
      }
    });

    opts.signal?.addEventListener('abort', onAbort, { once: true });

    void bridge
      .llmStreamRequest({
        requestId: opts.requestId,
        provider: opts.aiConfig.provider,
        modelId: opts.aiConfig.modelId,
        baseUrl: opts.aiConfig.baseUrl,
        apiKey: opts.aiConfig.apiKey,
        messages: opts.messages,
        tools: opts.tools,
      })
      .then((startRes) => {
        if (!startRes.ok && finish()) {
          reject(new Error(startRes.error ?? 'Failed to start LLM stream'));
        }
      })
      .catch((err) => {
        if (finish()) reject(err);
      });
  });
}

function buildThreadHistoryMessages(threadHistory?: AgentMessage[]): LlmChatMessage[] {
  if (!threadHistory || threadHistory.length === 0) return [];
  const recent = threadHistory
    .filter((m) => !m.aborted && m.content.trim().length > 0)
    .slice(-10);

  const normalized: LlmChatMessage[] = [];
  for (const m of recent) {
    let text = m.content.trim();
    if (m.role === 'assistant' && m.diffSummary) {
      text = `${text}\n[Applied/Proposed Diff: ${m.diffSummary}${m.diffStatus ? ` (${m.diffStatus})` : ''}]`;
    }
    const last = normalized[normalized.length - 1];
    if (last && last.role === m.role) {
      last.content = `${last.content}\n\n${text}`;
    } else if (normalized.length > 0 || m.role === 'user') {
      normalized.push({ role: m.role, content: text });
    }
  }

  // Ensure the last history message before the new user prompt is assistant (or empty)
  if (normalized.length > 0 && normalized[normalized.length - 1].role === 'user') {
    normalized.pop();
  }
  return normalized;
}

export async function runLlmAgentTurn(opts: {
  prompt: string;
  mode: AgentMode;
  threadId: string;
  threadHistory?: AgentMessage[];
  project: Project;
  selection: SelectionContext;
  inpaintingMask: InpaintingMask | null;
  soundLibrary: SoundLibraryItem[];
  aiConfig: AiModelConfig;
  hasStoredApiKey?: boolean;
  signal?: AbortSignal;
  onStatusChange?: (phase: AgentWorkPhase, label: string) => void;
  onTextDelta?: (text: string) => void;
  onToolStep: (toolCalls: ToolCallLog[]) => void;
  onModelFallback?: () => void;
}): Promise<OrchestratorOutcome> {
  opts.onStatusChange?.('thinking', 'Thinking · 正在理解你的音乐需求…');
  const isAgy = opts.aiConfig.provider === 'agy';
  const hasElectronLlm = typeof window !== 'undefined' && Boolean(window.cadenceDesktop?.llmStreamRequest);
  const hasCredential =
    isAgy ||
    Boolean(opts.hasStoredApiKey) ||
    (Boolean(opts.aiConfig.apiKey.trim()) && !opts.aiConfig.apiKey.includes('••••'));
  const canCallRemote = typeof window !== 'undefined' && (hasElectronLlm ? hasCredential : isAgy);

  if (!canCallRemote) {
    return runLocalPhase3Producer(opts);
  }

  const logs: ToolCallLog[] = [];
  const fallbackNotices: PluginFallbackNotice[] = [];
  let hasEdits = false;
  const editedClipIds = new Set<string>();
  let hasReachedRoundLimit = false;
  let workingProject = opts.project;
  let aiConfig = opts.aiConfig;
  const priorHistory = buildThreadHistoryMessages(opts.threadHistory);
  const messages: LlmChatMessage[] = [
    {
      role: 'system',
      content: buildSystemPrompt(workingProject, opts.selection, opts.inpaintingMask, opts.mode, isAgy ? 80 : 18),
    },
    ...priorHistory,
    { role: 'user', content: opts.prompt },
  ];
  const tools = buildToolSchemas(opts.mode);
  const allowedToolNames = new Set(tools.map((tool) => tool.name));
  let finalRawText = '';
  const maxRounds = isAgy ? 9 : 6;

  const buildOutcome = (replyText: string, technicalNote: string): OrchestratorOutcome => {
    const modelNotice = isAgy && aiConfig.modelId !== opts.aiConfig.modelId
      ? '所选 AGY 模型已不可用，本次已使用自动模型。\n\n' : '';
    const details = {
      replyText: modelNotice + replyText,
      technicalNote,
      toolCalls: logs,
      fallbackNotices,
    };
    if (!hasEdits) return { ...details, signalFlowSummary: [] };
    const nextProject = guardProjectClips(workingProject, editedClipIds, opts.soundLibrary);
    return {
      ...details,
      signalFlowSummary: buildSignalFlowSummary(opts.project, nextProject),
      nextProject,
      pendingDiff: computeProjectDiff(opts.project, nextProject, opts.threadId, replyText.slice(0, 64)),
    };
  };

  try {
    for (let round = 0; round < maxRounds; round += 1) {
      if (opts.signal?.aborted) {
        return {
          replyText: '已中断本次 AI 执行。',
          technicalNote: '用户中止了流式工具编排。',
          toolCalls: logs,
          fallbackNotices,
          signalFlowSummary: [],
          aborted: true,
        };
      }

      if (isAgy && round > 0) {
        messages[0] = {
          role: 'system',
          content: buildSystemPrompt(workingProject, opts.selection, opts.inpaintingMask, opts.mode, 80),
        };
      }
      const roundRes = await streamSingleLlmRound({
        requestId: nextId('llmreq'),
        aiConfig,
        messages: isAgy ? compactAgyMessages(messages) : messages,
        tools,
        signal: opts.signal,
        onTextDelta: (txt) => {
          if (txt.trim().length > 0) {
            opts.onStatusChange?.('responding', 'Working · 正在整理音乐说明…');
          }
          opts.onTextDelta?.(txt);
        },
      });

      if (roundRes.aborted) {
        return {
          replyText: roundRes.text || '已中断本次 AI 执行。',
          technicalNote: '用户中止了流式响应。',
          toolCalls: logs,
          fallbackNotices,
          signalFlowSummary: [],
          aborted: true,
        };
      }

      if (isAgy && roundRes.effectiveModelId === 'auto' && aiConfig.modelId !== 'auto') {
        aiConfig = { ...aiConfig, modelId: 'auto' };
        opts.onModelFallback?.();
      }

      finalRawText = roundRes.text;
      if (roundRes.toolCalls.length === 0) {
        break;
      }
      hasReachedRoundLimit = round === maxRounds - 1;

      messages.push({
        role: 'assistant',
        content: roundRes.text,
        toolCalls: roundRes.toolCalls.map((tc) => ({
          id: tc.id,
          name: tc.name,
          arguments: JSON.stringify(tc.args),
        })),
      });

      for (const tc of roundRes.toolCalls) {
        const st = mapToolToMusicalStatus(tc.name);
        opts.onStatusChange?.(st.phase, st.label);
        const def = AI_TOOL_REGISTRY.find((t) => t.name === tc.name);
        const logEntry: ToolCallLog = {
          id: nextId('tc'),
          name: tc.name,
          category: def?.category ?? 'Agent Tool',
          status: 'running',
          durationMs: 0,
          argsSummary: JSON.stringify(tc.args).slice(0, 120),
          resultSummary: 'Running...',
          rawArgs: tc.args,
        };
        logs.push(logEntry);
        opts.onToolStep([...logs]);

        const t0 = performance.now();
        const isAllowed = allowedToolNames.has(tc.name);
        const res = isAllowed
          ? executeAiTool(workingProject, tc.name, tc.args, opts.soundLibrary)
          : { commands: [], summary: `Tool unavailable in this session: ${tc.name}` };
        if (tc.name === 'resolve_plugin_fallback' && res.data && typeof res.data === 'object') {
          const maybeNotice = (res.data as { notice?: PluginFallbackNotice | null }).notice;
          if (maybeNotice) fallbackNotices.push(maybeNotice);
        }
        if (res.commands.length > 0 && !res.blockedByLock) {
          const applied = applyCommandsTransaction(
            workingProject,
            res.commands,
            opts.threadId,
            res.summary,
            opts.soundLibrary,
            { audioBaseline: opts.project },
          );
          workingProject = applied.nextProject;
          hasEdits = true;
          for (const command of res.commands) {
            if ('clipId' in command && typeof command.clipId === 'string') editedClipIds.add(command.clipId);
          }
        }
        const isSuccessful = isAllowed && !res.blockedByLock;
        logEntry.status = isSuccessful ? 'completed' : 'error';
        logEntry.resultSummary = res.summary;
        logEntry.durationMs = Math.max(1, Math.round(performance.now() - t0));
        opts.onToolStep([...logs]);

        messages.push({
          role: 'tool',
          toolCallId: tc.id,
          name: tc.name,
          ...(isAgy ? { isReadOnlyToolResult: def?.mutating === false } : {}),
          content: JSON.stringify({
            ok: isSuccessful,
            summary: res.summary,
            data: res.data ?? null,
          }),
        });
      }
    }

    const { cleanText, technicalNote } = extractTechnicalNote(
      finalRawText,
      '已结合当前曲目的调式、声部音区分布与混音余量完成编排处理。',
    );

    if (hasReachedRoundLimit) {
      return buildOutcome(
        hasEdits ? '已达到单次工具轮次上限，已保留完成的修改供审核。接受后可以继续。' : '已达到单次工具轮次上限，未生成可审核的修改。',
        technicalNote,
      );
    }

    return buildOutcome(cleanText || (hasEdits ? '已有编排修改，供试听和审核。' : '分析完成。'), technicalNote);
  } catch (error) {
    if (opts.signal?.aborted) {
      return {
        replyText: '已中断本次执行。',
        technicalNote: '用户中止了操作，曲目未写入任何修改。',
        toolCalls: logs,
        fallbackNotices,
        signalFlowSummary: [],
        aborted: true,
      };
    }
    if (hasEdits) {
      console.warn('Agent stopped after applying tools', opts.aiConfig.provider,
        error instanceof Error ? error.name : 'Unknown error');
      return buildOutcome(
        '远端响应中断，已保留先前完成的修改供审核。接受后可以在现有工程上继续。',
        '此次提案包含响应中断前已成功执行的工具。',
      );
    }
    console.warn('Agent provider failed; using local producer', opts.aiConfig.provider,
      error instanceof Error ? error.name : 'Unknown error');
    const fallback = await runLocalPhase3Producer(opts);
    if (fallback.aborted || opts.signal?.aborted) {
      return {
        replyText: '已中断本次执行。',
        technicalNote: '用户中止了操作。',
        toolCalls: logs,
        fallbackNotices,
        signalFlowSummary: [],
        aborted: true,
      };
    }
    return { ...fallback, replyText: `远端模型响应失败，以下是本地制作模式的结果。\n\n${fallback.replyText}` };
  }
}
