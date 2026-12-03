import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import type { LlmStreamEvent, LlmStreamRequest } from '../types/electron';
import { applyCommand } from '../engine/commandBus';

type DawStore = typeof import('./useDawStore').useDawStore;
type StreamHandler = (request: LlmStreamRequest, emit: (event: LlmStreamEvent) => void) => void;

function mockAgentBridge(context: TestContext, handleRequest: StreamHandler) {
  const original = window.cadenceDesktop;
  const listeners = new Set<(event: LlmStreamEvent) => void>();
  const requests: LlmStreamRequest[] = [];
  const aborts: string[] = [];
  window.cadenceDesktop = {
    ...original!,
    llmStreamRequest: async (request) => {
      requests.push(structuredClone(request));
      handleRequest(request, (event) => listeners.forEach((listener) => listener(event)));
      return { ok: true };
    },
    onLlmStreamEvent: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    llmAbort: async (id) => { aborts.push(id); },
  };
  context.after(() => { window.cadenceDesktop = original; });
  return { listeners, requests, aborts };
}

function answerWithTool(request: LlmStreamRequest, emit: Parameters<StreamHandler>[1], name: string) {
  const requestId = request.requestId;
  if (!request.messages.some((entry) => entry.role === 'tool')) {
    emit({ requestId, type: 'tool-call', toolCall: { id: 'tool-1', name, args: { bpm: 143 } } });
    emit({ requestId, type: 'done', finishReason: 'tool_calls' });
    return;
  }
  emit({ requestId, type: 'text-delta', delta: '已生成修改。' });
  emit({ requestId, type: 'done', finishReason: 'stop' });
}

export function registerAgentRunTests(store: DawStore): void {
  test('legacy Ask and Plan sessions retain their messages when imported into Agent', async () => {
    const initial = store.getState();
    const threads = (['ask', 'plan'] as const).map((mode) => ({
      ...initial.threads[0],
      id: `legacy_${mode}`,
      mode,
      messages: [{ id: `msg_${mode}`, role: 'user' as const, content: `History from ${mode}`, timestamp: 1 }],
    }));

    await initial.importProjectAsNew(initial.project, { importedWorkspace: { threads } });

    assert.deepEqual(store.getState().threads.map((thread) => thread.mode), ['agent', 'agent']);
    assert.deepEqual(store.getState().threads.map((thread) => thread.messages[0].content), [
      'History from ask', 'History from plan',
    ]);
  });

  test('a new prompt leaves the existing Agent proposal pending', async (context) => {
    const bridge = mockAgentBridge(context, (request, emit) => answerWithTool(request, emit, 'set_tempo'));
    const initial = store.getState();
    await initial.sendAgentPrompt('Set the tempo to 143 BPM');
    const proposal = store.getState().pendingDiff;
    assert.ok(proposal);
    assert.equal(store.getState().project.meta.bpm, 143);

    await initial.sendAgentPrompt('Change it again');

    assert.equal(store.getState().pendingDiff?.id, proposal.id);
    assert.equal(store.getState().past.length, initial.past.length);
    assert.equal(bridge.requests.length, 2);
    store.getState().acceptPendingDiff();
    assert.equal(store.getState().past.length, initial.past.length + 1);
  });

  test('offline analysis of an empty project stays read-only in Agent', async () => {
    const initial = store.getState();
    initial.updateAiConfig({ provider: 'custom', apiKey: '' });
    await initial.sendAgentPrompt('请分析当前空白工程');

    assert.equal(store.getState().project, initial.project);
    assert.equal(store.getState().pendingDiff, null);
  });

  test('an Agent result cannot overwrite edits made while the model is responding', async (context) => {
    const initial = store.getState();
    mockAgentBridge(context, (request, emit) => {
      if (!request.messages.some((message) => message.role === 'tool')) {
        initial.dispatchCommand({ type: 'SET_PROJECT_META', patch: { name: 'Manual edit' } });
      }
      answerWithTool(request, emit, 'set_tempo');
    });

    await initial.sendAgentPrompt('Change the tempo');

    const current = store.getState();
    assert.equal(current.project.meta.name, 'Manual edit');
    assert.equal(current.project.meta.bpm, initial.project.meta.bpm);
    assert.equal(current.pendingDiff, null);
    assert.match(current.threads[0].messages.at(-1)?.content ?? '', /工程已更改/);
  });

  test('Stop cancels the originating message after switching threads and releases its IPC listener', async (context) => {
    let requestStarted!: (requestId: string) => void;
    const started = new Promise<string>((resolve) => { requestStarted = resolve; });
    const bridge = mockAgentBridge(context, (request, emit) => {
      if (request.messages.at(-1)?.content === 'Finish a reply') {
        emit({ requestId: request.requestId, type: 'text-delta', delta: 'Completed' });
        emit({ requestId: request.requestId, type: 'done', finishReason: 'stop' });
      } else {
        emit({ requestId: request.requestId, type: 'text-delta', delta: 'Partial' });
        requestStarted(request.requestId);
      }
    });
    const initial = store.getState();
    const originId = initial.activeThreadId;
    initial.createNewThread();
    const otherId = store.getState().activeThreadId;
    await initial.sendAgentPrompt('Finish a reply');
    initial.setActiveThread(originId);
    const running = initial.sendAgentPrompt('Keep streaming');
    const requestId = await started;
    initial.setActiveThread(otherId);
    initial.deleteThread(originId);
    initial.abortAgent();

    assert.equal(await Promise.race([running.then(() => 'done'), delay(150, 'pending', { ref: false })]), 'done');
    const current = store.getState();
    const origin = current.threads.find((thread) => thread.id === originId);
    const other = current.threads.find((thread) => thread.id === otherId);
    assert.equal(origin?.messages.at(-1)?.content, 'Partial');
    assert.equal(origin?.messages.at(-1)?.aborted, true);
    assert.equal(other?.messages.at(-1)?.content, 'Completed');
    assert.equal(other?.messages.at(-1)?.aborted, undefined);
    assert.equal(current.agentRunning, false);
    assert.equal(bridge.listeners.size, 0);
    assert.deepEqual(bridge.aborts, [requestId]);
  });

  test('unavailable tools return an error to the Agent and never become project changes', async (context) => {
    const bridge = mockAgentBridge(context, (request, emit) => answerWithTool(request, emit, 'missing_tool'));

    await store.getState().sendAgentPrompt('Use an unavailable tool');

    const toolReply = bridge.requests[1]?.messages.find((entry) => entry.role === 'tool');
    assert.equal(JSON.parse(toolReply?.content ?? '{}').ok, false);
    assert.equal(store.getState().threads[0].messages.at(-1)?.toolCalls?.[0].status, 'error');
    assert.equal(store.getState().pendingDiff, null);
  });

  test('an AGY timeout preserves completed edits as an uncommitted proposal', async (context) => {
    context.mock.method(console, 'warn', () => {});
    const initial = store.getState();
    mockAgentBridge(context, (request, emit) => {
      const requestId = request.requestId;
      if (request.messages.some((entry) => entry.role === 'tool')) {
        emit({ requestId, type: 'error', error: 'AGY CLI timed out after 180s' });
        return;
      }
      emit({ requestId, type: 'tool-call', toolCall: { id: 'tempo', name: 'set_tempo', args: { bpm: 143 } } });
      emit({ requestId, type: 'done', finishReason: 'tool_calls' });
    });

    await initial.sendAgentPrompt('Set tempo and continue arranging');

    const current = store.getState();
    assert.equal(current.project.meta.bpm, 143);
    assert.equal(current.project.tracks.length, initial.project.tracks.length);
    assert.equal(current.pendingDiff?.beforeProject.meta.bpm, initial.project.meta.bpm);
    assert.equal(current.past.length, initial.past.length);
    assert.match(current.threads[0].messages.at(-1)?.content ?? '', /保留/);
  });

  test('AGY sees the latest track identifiers in the next round', async (context) => {
    const bridge = mockAgentBridge(context, (request, emit) => {
      const requestId = request.requestId;
      if (!request.messages.some((entry) => entry.role === 'tool')) {
        emit({ requestId, type: 'tool-call', toolCall: {
          id: 'track', name: 'create_track',
          args: { name: 'Pulse Bass', trackType: 'midi', instrumentId: 'inst_juno_bass' },
        } });
        emit({ requestId, type: 'done', finishReason: 'tool_calls' });
        return;
      }
      emit({ requestId, type: 'done', finishReason: 'stop' });
    });

    await store.getState().sendAgentPrompt('Create a bass track');

    const trackId = store.getState().project.tracks.find((track) => track.name === 'Pulse Bass')?.id;
    assert.ok(trackId);
    assert.ok(bridge.requests[1]?.messages[0].content.includes(trackId));
  });

  test('a fallback to Auto is reused on later rounds and reflected in settings', async (context) => {
    store.getState().updateAiConfig({ provider: 'agy', modelId: 'removed-model' });
    const bridge = mockAgentBridge(context, (request, emit) => {
      const requestId = request.requestId;
      if (request.modelId === 'removed-model') {
        emit({ requestId, type: 'tool-call', toolCall: { id: 'tempo', name: 'set_tempo', args: { bpm: 143 } } });
        emit({ requestId, type: 'done', finishReason: 'tool_calls', effectiveModelId: 'auto' });
        return;
      }
      emit({ requestId, type: 'done', finishReason: 'stop' });
    });

    await store.getState().sendAgentPrompt('Set tempo');

    assert.deepEqual(bridge.requests.map((request) => request.modelId), ['removed-model', 'auto']);
    assert.equal(store.getState().aiConfig.modelId, 'auto');
    assert.match(store.getState().threads[0].messages.at(-1)?.content ?? '', /自动模型/);
  });

  test('the whole Agent turn shares a single audio safety baseline', async (context) => {
    await store.getState().createNewProject({ name: 'Gain test', template: 'starter' });
    const initial = store.getState();
    const trackId = initial.project.tracks[0].id;
    initial.dispatchCommand({ type: 'SET_TRACK_MIX', trackId, patch: { volumeDb: -30 } });
    mockAgentBridge(context, (request, emit) => {
      const requestId = request.requestId;
      if (!request.messages.some((entry) => entry.role === 'tool')) {
        for (const id of ['mix-1', 'mix-2']) {
          emit({ requestId, type: 'tool-call', toolCall: {
            id, name: 'set_track_mix', args: { trackId, volumeDb: 6 },
          } });
        }
      }
      emit({ requestId, type: 'done', finishReason: 'stop' });
    });

    await initial.sendAgentPrompt('Raise the track level');

    assert.equal(store.getState().project.tracks[0].volumeDb, -18);
  });

  test('the proposal checks new notes against the final instrument range', async (context) => {
    await store.getState().createNewProject({ name: 'Range test', template: 'starter' });
    const initial = store.getState();
    const trackId = initial.project.tracks[0].id;
    initial.dispatchCommand({ type: 'CREATE_CLIP', clip: {
      id: 'range_clip', trackId, name: 'Range', startBar: 1, lengthBars: 2,
    } });
    mockAgentBridge(context, (request, emit) => {
      const requestId = request.requestId;
      if (!request.messages.some((entry) => entry.role === 'tool')) {
        emit({ requestId, type: 'tool-call', toolCall: {
          id: 'notes', name: 'insert_notes',
          args: { clipId: 'range_clip', notes: [{ note: 84, startBeat: 0, durationBeats: 1 }] },
        } });
        emit({ requestId, type: 'tool-call', toolCall: {
          id: 'instrument', name: 'assign_instrument', args: { trackId, instrumentId: 'inst_analog_sub' },
        } });
      }
      emit({ requestId, type: 'done', finishReason: 'stop' });
    });
    await initial.sendAgentPrompt('Write a note and switch to the sub bass');

    assert.equal(store.getState().project.clips.find((clip) => clip.id === 'range_clip')?.notes[0].pitch, 48);
  });

  test('a clip that fits a 60-bar arrangement does not append silent bars', () => {
    const project = applyCommand(store.getState().project, { type: 'RESIZE_PROJECT', totalBars: 60 });
    const ending = applyCommand(project, { type: 'CREATE_CLIP', clip: {
      id: 'outro', trackId: 'track', name: 'Outro', startBar: 57, lengthBars: 4,
    } });
    assert.equal(ending.meta.totalBars, 60);
    const extended = applyCommand(ending, {
      type: 'MOVE_RESIZE_CLIP', clipId: 'outro', lengthBars: 4.5,
    });
    assert.equal(extended.meta.totalBars, 61);
  });
}
