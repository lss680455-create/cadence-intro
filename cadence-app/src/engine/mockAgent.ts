import type { AgentMode, ToolCallLog } from '../types/agent';
import type { DawCommand } from '../types/commands';
import type { PendingDiff, Project, SelectionContext, SoundLibraryItem } from '../types/daw';
import { executeAiTool } from './aiTools';
import { applyCommandsTransaction } from './commandBus';
import { nextId } from '../data/demoProject';
import { getQuarterBeatsPerBar } from '../utils/musicTheory';

export interface MockAgentOutcome {
  replyText: string;
  toolCalls: ToolCallLog[];
  nextProject?: Project;
  pendingDiff?: PendingDiff;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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

export async function runMockAgentTurn(opts: {
  prompt: string;
  mode: AgentMode;
  threadId: string;
  project: Project;
  selection: SelectionContext;
  soundLibrary: SoundLibraryItem[];
  onToolStep: (toolCalls: ToolCallLog[]) => void;
}): Promise<MockAgentOutcome> {
  const { prompt, mode, threadId, project, selection, soundLibrary, onToolStep } = opts;
  const q = prompt.toLowerCase();
  const logs: ToolCallLog[] = [];

  const pushRunning = (name: string, category: string, argsSummary: string) => {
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

  const finishStep = (entry: ToolCallLog, resultSummary: string, durationMs: number) => {
    entry.status = 'completed';
    entry.resultSummary = resultSummary;
    entry.durationMs = durationMs;
    onToolStep([...logs]);
  };

  if (mode === 'ask' || mode === 'plan' || q.includes('分析') || q.includes('检查') || q.includes('analyz')) {
    const clip = resolveTargetClip(project, selection);
    const s1 = pushRunning('analyze_harmony', 'Harmony & Analysis', `clip="${clip?.name ?? 'All'}"`);
    await wait(220);
    const res1 = executeAiTool(project, 'analyze_harmony', { clipId: clip?.id }, soundLibrary);
    finishStep(s1, res1.summary, 108);

    const s2 = pushRunning('inspect_midi_issues', 'Harmony & Analysis', 'scope=project');
    await wait(200);
    const res2 = executeAiTool(project, 'inspect_midi_issues', {}, soundLibrary);
    finishStep(s2, res2.summary, 76);

    return {
      replyText:
        mode === 'plan'
          ? `已根据当前工程（**${project.meta.bpm} BPM · ${project.meta.keyRoot} ${project.meta.scale}**）制定编曲方案：\n\n1. **和声分析**：${res1.summary}。\n2. **MIDI 体检**：${res2.summary}\n3. **下一步建议**：可在第 8 小节末尾加入 16 分音符 Snare 滚奏，并给 Bass 挂载压缩器侧链由鼓组触发。切换到 **Agent** 模式即可直接生成 Diff 预览。`
          : `工程和声与 MIDI 检查完成：\n- **和声走向**：${res1.summary}\n- **体检结果**：${res2.summary}`,
      toolCalls: logs,
    };
  }

  // FX / Sound / Sidechain changes
  if (
    q.includes('音色') ||
    q.includes('效果') ||
    q.includes('混响') ||
    q.includes('侧链') ||
    q.includes('lo-fi') ||
    q.includes('lofi') ||
    q.includes('fx') ||
    q.includes('sound') ||
    q.includes('reverb') ||
    q.includes('钢琴')
  ) {
    const track = resolveTargetTrack(project, selection);
    if (track.locked) {
      const sLock = pushRunning('set_track_fx_mix', 'Effects & Chain', `track="${track.name}"`);
      await wait(160);
      finishStep(sLock, `Blocked: Track "${track.name}" is locked`, 24);
      return {
        replyText: `**${track.name}** 当前处于锁定保护状态（🔒），已跳过修改以防止误改定稿音色或效果链。如需修改，请先在轨道头解锁该轨。`,
        toolCalls: logs,
      };
    }

    const s1 = pushRunning('search_instruments', 'Sound Library', 'query="warm piano felt"');
    await wait(210);
    const r1 = executeAiTool(project, 'search_instruments', { query: 'felt' }, soundLibrary);
    finishStep(s1, r1.summary, 68);

    const commands: DawCommand[] = [];
    if (track.type !== 'drums' && (q.includes('音色') || q.includes('钢琴') || q.includes('sound'))) {
      const targetSound =
        soundLibrary.find((s) => s.id === 'inst_felt_piano' && track.instrumentId !== 'inst_felt_piano') ??
        soundLibrary.find((s) => s.category === 'Keys' && s.id !== track.instrumentId) ??
        soundLibrary[0];
      const s3 = pushRunning('assign_instrument', 'Sound Library', `track="${track.name}", sound="${targetSound.name}"`);
      await wait(200);
      commands.push({ type: 'SET_TRACK_INSTRUMENT', trackId: track.id, instrumentId: targetSound.id });
      finishStep(s3, `Switched ${track.name} -> ${targetSound.name}`, 58);
    }

    const s4 = pushRunning('apply_fx_chain_preset', 'Effects & Chain', `track="${track.name}", chain="Lo-Fi Warm Keys"`);
    await wait(210);
    commands.push({ type: 'APPLY_FX_CHAIN_PRESET', trackId: track.id, chainPresetId: 'chain_lofi_keys' });
    finishStep(s4, 'Mounted EQ -> Lo-Fi Tape Machine -> Plate Reverb', 71);

    const { nextProject, diff } = applyCommandsTransaction(
      project,
      commands,
      threadId,
      `Updated ${track.name} sound & Lo-Fi FX chain`,
      soundLibrary,
    );

    return {
      replyText: `已为 **${track.name}** 更新音色与效果链，你可以直接播放对比听感，或点击下方 **Accept / Revert** 确认更改。`,
      toolCalls: logs,
      nextProject,
      pendingDiff: diff,
    };
  }

  // Drum pattern / fill / hats
  if (q.includes('鼓') || q.includes('drum') || q.includes('hi-hat') || q.includes('加花') || q.includes('节奏')) {
    const drumTrack = resolveTargetTrack(project, selection, 'drums');
    const drumClip =
      project.clips.find((c) => c.id === selection.clipId && c.trackId === drumTrack.id) ??
      project.clips.find((c) => c.trackId === drumTrack.id) ??
      project.clips[0];

    if (drumTrack.locked) {
      const sLock = pushRunning('write_drum_pattern', 'Harmony & Analysis', `clip="${drumClip.name}"`);
      await wait(160);
      finishStep(sLock, `Blocked: Track "${drumTrack.name}" is locked`, 22);
      return {
        replyText: `**${drumTrack.name}** 已锁定保护（🔒），未对鼓组做任何改动。`,
        toolCalls: logs,
      };
    }

    const s1 = pushRunning('read_notes', 'MIDI Notes & CC', `clip="${drumClip.name}"`);
    await wait(200);
    const r1 = executeAiTool(project, 'read_notes', { clipId: drumClip.id }, soundLibrary);
    finishStep(s1, r1.summary, 64);

    const s2 = pushRunning('write_drum_pattern', 'Harmony & Analysis', `clip="${drumClip.name}", style="syncopated_fill"`);
    await wait(260);

    const beatsTotal = drumClip.lengthBars * getQuarterBeatsPerBar(project.meta.timeSignature);
    const extraHats = [];
    for (let b = 0.25; b < beatsTotal; b += 1) {
      if (Math.round(b * 4) % 4 === 1) {
        extraHats.push({ id: nextId('note'), pitch: 42, startBeat: b, durationBeats: 0.2, velocity: 46 });
      }
    }
    const fillStart = Math.max(0, beatsTotal - 1);
    extraHats.push(
      { id: nextId('note'), pitch: 38, startBeat: fillStart + 0.25, durationBeats: 0.2, velocity: 68 },
      { id: nextId('note'), pitch: 38, startBeat: fillStart + 0.5, durationBeats: 0.2, velocity: 82 },
      { id: nextId('note'), pitch: 38, startBeat: fillStart + 0.75, durationBeats: 0.2, velocity: 98 },
    );

    const commands: DawCommand[] = [{ type: 'INSERT_NOTES', clipId: drumClip.id, notes: extraHats }];
    const { nextProject, diff } = applyCommandsTransaction(
      project,
      commands,
      threadId,
      `Added syncopated hats & end-of-bar snare fill in ${drumClip.name}`,
      soundLibrary,
    );
    finishStep(s2, `Added ${extraHats.length} ghost hats & snare fill notes`, 118);

    return {
      replyText: `已在 **${drumTrack.name} · ${drumClip.name}** 中加入切分 16 分轻拍 Hi-Hat 与尾拍军鼓加花（Piano Roll 中绿色音符为本次新增）。`,
      toolCalls: logs,
      nextProject,
      pendingDiff: diff,
    };
  }

  // Transpose / Quantize / Humanize / Strum / Legato
  if (
    q.includes('移调') ||
    q.includes('八度') ||
    q.includes('量化') ||
    q.includes('人性') ||
    q.includes('扫弦') ||
    q.includes('连音') ||
    q.includes('transpose') ||
    q.includes('quantize')
  ) {
    const clip = resolveTargetClip(project, selection);
    const track = project.tracks.find((t) => t.id === clip.trackId);
    if (track?.locked) {
      const sLock = pushRunning('transform_notes', 'MIDI Notes & CC', `clip="${clip.name}"`);
      await wait(160);
      finishStep(sLock, `Blocked: Track "${track.name}" is locked`, 20);
      return {
        replyText: `**${track.name}** 处于锁定保护状态（🔒），已跳过批量 MIDI 变换。`,
        toolCalls: logs,
      };
    }

    const isOctUp = q.includes('升') || q.includes('高');
    const isOctDown = q.includes('降') || q.includes('低');
    const transform = q.includes('量化') || q.includes('quantize')
      ? 'quantize'
      : q.includes('人性') || q.includes('human')
        ? 'humanize'
        : q.includes('扫弦')
          ? 'strum'
          : q.includes('连音')
            ? 'legato'
            : 'transpose';
    const semitones = isOctUp ? 12 : isOctDown ? -12 : 2;

    const s1 = pushRunning('read_notes', 'MIDI Notes & CC', `clip="${clip.name}"`);
    await wait(190);
    const r1 = executeAiTool(project, 'read_notes', { clipId: clip.id }, soundLibrary);
    finishStep(s1, r1.summary, 48);

    const s2 = pushRunning(
      'transform_notes',
      'MIDI Notes & CC',
      `clip="${clip.name}", transform="${transform}"${transform === 'transpose' ? `, semitones=${semitones}` : ''}`,
    );
    await wait(220);
    const commands: DawCommand[] = [
      {
        type: 'TRANSFORM_NOTES',
        clipId: clip.id,
        transform,
        semitones: transform === 'transpose' ? semitones : undefined,
        gridBeats: 0.25,
      },
    ];
    const { nextProject, diff } = applyCommandsTransaction(
      project,
      commands,
      threadId,
      `${transform} applied to ${clip.name}`,
      soundLibrary,
    );
    finishStep(s2, `Modified ${clip.notes.length} notes in "${clip.name}"`, 72);

    return {
      replyText: `已对 **${clip.name}** 执行 \`${transform}\`，琥珀色标记显示位置或音高发生变化，原位置保留幽灵线便于对比。`,
      toolCalls: logs,
      nextProject,
      pendingDiff: diff,
    };
  }

  // Default: Enrich harmony / add extensions
  const targetClip = resolveTargetClip(project, selection);
  const targetTrack = project.tracks.find((t) => t.id === targetClip.trackId) ?? project.tracks[0];
  if (targetTrack.locked) {
    const sLock = pushRunning('insert_notes', 'MIDI Notes & CC', `clip="${targetClip.name}"`);
    await wait(160);
    finishStep(sLock, `Blocked: Track "${targetTrack.name}" is locked`, 22);
    return {
      replyText: `**${targetTrack.name}** 已开启锁定保护（🔒），无法自动写入和声扩展音。请先解锁或切换到其他轨道。`,
      toolCalls: logs,
    };
  }

  const s1 = pushRunning('read_notes', 'MIDI Notes & CC', `clip="${targetClip.name}"`);
  await wait(200);
  const r1 = executeAiTool(project, 'read_notes', { clipId: targetClip.id }, soundLibrary);
  finishStep(s1, r1.summary, 64);

  const s2 = pushRunning('analyze_harmony', 'Harmony & Analysis', `key="${project.meta.keyRoot} ${project.meta.scale}"`);
  await wait(190);
  const r2 = executeAiTool(project, 'analyze_harmony', { clipId: targetClip.id }, soundLibrary);
  finishStep(s2, r2.summary, 84);

  const s3 = pushRunning('insert_notes', 'MIDI Notes & CC', `clip="${targetClip.name}", voicing="9th/11th extensions + melodic turnaround"`);
  await wait(250);

  const newExtensions = [
    { id: nextId('note'), pitch: 67, startBeat: 0.5, durationBeats: 1.5, velocity: 72 },
    { id: nextId('note'), pitch: 70, startBeat: 2.25, durationBeats: 1.25, velocity: 78 },
    { id: nextId('note'), pitch: 67, startBeat: 4.5, durationBeats: 1.5, velocity: 74 },
    { id: nextId('note'), pitch: 72, startBeat: 6.25, durationBeats: 1.25, velocity: 80 },
    { id: nextId('note'), pitch: 67, startBeat: 8.5, durationBeats: 1.5, velocity: 76 },
    { id: nextId('note'), pitch: 70, startBeat: 10.25, durationBeats: 1.25, velocity: 82 },
    { id: nextId('note'), pitch: 66, startBeat: 12.5, durationBeats: 1.25, velocity: 75 },
    { id: nextId('note'), pitch: 71, startBeat: 14.5, durationBeats: 1.25, velocity: 85 },
  ];

  const commands: DawCommand[] = [{ type: 'INSERT_NOTES', clipId: targetClip.id, notes: newExtensions }];
  if (targetClip.notes.length >= 2) {
    commands.push({
      type: 'UPDATE_NOTES',
      clipId: targetClip.id,
      updates: targetClip.notes.slice(0, 2).map((note) => ({
        id: note.id,
        velocity: Math.min(120, note.velocity + 10),
        durationBeats: Number((note.durationBeats + 0.25).toFixed(2)),
      })),
    });
  }

  const { nextProject, diff } = applyCommandsTransaction(
    project,
    commands,
    threadId,
    `Added 9th/11th harmonic extensions in ${targetTrack.name} · ${targetClip.name}`,
    soundLibrary,
  );
  finishStep(s3, `Added ${newExtensions.length} extension tones and refined ${Math.min(2, targetClip.notes.length)} note phrases`, 125);

  const s4 = pushRunning('inspect_midi_issues', 'Harmony & Analysis', `clip="${targetClip.name}"`);
  await wait(150);
  const r4 = executeAiTool(nextProject, 'inspect_midi_issues', {}, soundLibrary);
  finishStep(s4, r4.summary, 49);

  return {
    replyText: `已为 **${targetTrack.name} · ${targetClip.name}** 补入 9/11 延伸音与小节尾声呼应句。Piano Roll 中**绿色**为新增音符、**琥珀色**为延音与力度微调。\n\n你可以在下方 Diff 卡片按片段单独确认，或切换 **Original / Proposed** 试听对比。`,
    toolCalls: logs,
    nextProject,
    pendingDiff: diff,
  };
}
