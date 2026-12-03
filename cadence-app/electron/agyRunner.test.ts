import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { test, type TestContext } from 'node:test';
import type { LlmStreamEvent, LlmStreamRequest } from '../src/types/electron';
import { setAgyFixture } from './agyRunner.fixture';
import { streamAgyTurn } from './agyRunner';

function request(id: string, modelId = 'auto'): LlmStreamRequest {
  return {
    requestId: id, provider: 'agy', modelId, baseUrl: 'http://127.0.0.1:10808',
    messages: [{ role: 'user', content: 'Compose a short motif' }],
  };
}

function useFixtureExecutable(context: TestContext): void {
  const original = process.env.AGY_BIN;
  process.env.AGY_BIN = process.execPath;
  context.after(() => {
    if (original === undefined) delete process.env.AGY_BIN;
    else process.env.AGY_BIN = original;
  });
}

function schemaPath(args: string[]): string {
  const file = args[args.indexOf('--json-schema') + 1];
  assert.ok(file);
  return file;
}

test('concurrent AGY requests use independent schemas and remove both', async (context) => {
  useFixtureExecutable(context);
  const paths: string[] = [];
  setAgyFixture(async (args) => {
    paths.push(schemaPath(args));
    const schema = JSON.parse(await readFile(schemaPath(args), 'utf8'));
    assert.deepEqual(schema.required, ['reply', 'technicalNote', 'toolCalls']);
    return { response: 'done' };
  });
  const events: LlmStreamEvent[] = [];
  await Promise.all(['first', 'second'].map((id) => streamAgyTurn(request(id), (event) => events.push(event))));

  assert.equal(new Set(paths).size, 2);
  assert.equal(events.filter((event) => event.type === 'done').length, 2);
  for (const path of paths) await assert.rejects(access(path), { code: 'ENOENT' });
});

test('an unavailable AGY model retries once with Auto and signals the effective model', async (context) => {
  useFixtureExecutable(context);
  context.mock.method(console, 'info', () => {});
  const selectedModels: Array<string | undefined> = [];
  const paths: string[] = [];
  setAgyFixture(async (args) => {
    paths.push(schemaPath(args));
    const model = args.includes('--model') ? args[args.indexOf('--model') + 1] : undefined;
    selectedModels.push(model);
    return model ? { error: 'invalid model selection: model not recognized' } : { response: 'done' };
  });
  const events: LlmStreamEvent[] = [];
  await streamAgyTurn(request('stale', 'retired-model'), (event) => events.push(event));

  assert.deepEqual(selectedModels, ['retired-model', undefined]);
  assert.equal(events.filter((event) => event.type === 'error').length, 0);
  assert.deepEqual(events.at(-1), { requestId: 'stale', type: 'done', finishReason: 'stop', effectiveModelId: 'auto' });
  for (const path of paths) await assert.rejects(access(path), { code: 'ENOENT' });
});

test('AGY passes through unrelated CLI errors without retrying or leaving a schema', async (context) => {
  useFixtureExecutable(context);
  const paths: string[] = [];
  setAgyFixture(async (args) => {
    paths.push(schemaPath(args));
    return { error: 'provider connection was closed' };
  });
  const events: LlmStreamEvent[] = [];
  await streamAgyTurn(request('network', 'existing-model'), (event) => events.push(event));

  assert.equal(paths.length, 1);
  assert.deepEqual(events, [{ requestId: 'network', type: 'error', error: 'provider connection was closed' }]);
  await assert.rejects(access(paths[0]), { code: 'ENOENT' });
});

test('AGY includes user instructions and recent tool results without replaying old note payloads', async (context) => {
  useFixtureExecutable(context);
  let prompt = '';
  setAgyFixture(async (_args, input) => {
    prompt = (JSON.parse(input) as { message: { content: string } }).message.content;
    return { response: 'done' };
  });
  const messages: LlmStreamRequest['messages'] = [
    { role: 'system', content: 'Current project snapshot: track_id=live_bass' },
    { role: 'user', content: 'Write a bass part' },
    { role: 'assistant', content: '', toolCalls: [{ id: 'old', name: 'insert_notes', arguments: 'old notes' }] },
    { role: 'tool', name: 'insert_notes', toolCallId: 'old', content: 'old bulk result' },
    { role: 'tool', name: 'read_notes', toolCallId: 'read', content: 'early observation: bass is centered on F#', isReadOnlyToolResult: true },
    { role: 'assistant', content: '', toolCalls: [{ id: 'new', name: 'create_clip', arguments: '{}' }] },
    { role: 'tool', name: 'create_clip', toolCallId: 'new', content: 'latest result: clip_id=live_clip' },
    { role: 'user', content: 'Keep the bass on a single track' },
  ];
  await streamAgyTurn({ ...request('context'), messages }, () => {});

  assert.match(prompt, /live_bass/);
  assert.match(prompt, /live_clip/);
  assert.match(prompt, /bass is centered on F#/);
  assert.match(prompt, /Keep the bass on a single track/);
  assert.doesNotMatch(prompt, /old bulk result|old notes/);
});
