import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { deleteProjectWorkspace, loadProjectWorkspace, saveProjectWorkspace } from '../../electron/projectStore';
import type { CadenceWorkspace } from '../types/project';
import { buildProjectSummary } from '../utils/projectWorkspace';
import { registerAgentRunTests } from './agentRun.test';

const storage = new Map<string, string>();
const disk = new Map<string, CadenceWorkspace>();
const indexKey = 'cadence.projects.index.v1';
const autosaveKey = 'cadence.autosave.v1';
let diskActiveProjectId: string | undefined;
let canWriteLocally = true;

const desk = {
  saveProjectWorkspace: async (workspace: CadenceWorkspace) => {
    disk.set(workspace.id, structuredClone(workspace));
    return { ok: true, updatedAt: workspace.updatedAt };
  },
  loadProjectWorkspace: async (id: string) => disk.get(id) ?? null,
  listProjects: async () => [...disk.values()].map(buildProjectSummary),
  getActiveProjectId: async () => diskActiveProjectId,
  setActiveProjectId: async (id: string) => { diskActiveProjectId = id; },
};

Object.defineProperty(globalThis, 'window', {
  value: {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (!canWriteLocally) throw new Error('Storage quota exceeded');
        storage.set(key, value);
      },
    },
    setTimeout: () => 1,
    clearTimeout: () => {},
    cadenceDesktop: { ...desk },
  },
});

const { useDawStore } = await import('./useDawStore');
const initialStorage = [...storage];

beforeEach(() => {
  storage.clear();
  initialStorage.forEach(([key, value]) => storage.set(key, value));
  disk.clear();
  diskActiveProjectId = undefined;
  canWriteLocally = true;
  Object.assign(window.cadenceDesktop!, desk);
  useDawStore.setState(useDawStore.getInitialState(), true);
});

registerAgentRunTests(useDawStore);

test('renaming a closed project leaves the current project active in both stores', async () => {
  const closedId = useDawStore.getState().activeProjectId;
  const activeId = await useDawStore.getState().createNewProject({ name: 'Open project' });
  await useDawStore.getState().renameProject(closedId, 'Renamed project');

  assert.equal(disk.get(closedId)?.project.meta.name, 'Renamed project');
  assert.equal(useDawStore.getState().activeProjectId, activeId);
  assert.equal(diskActiveProjectId, activeId);
  assert.equal(JSON.parse(storage.get(indexKey)!).activeProjectId, activeId);
  assert.equal(JSON.parse(storage.get(autosaveKey)!).meta.id, activeId);
});

test('manual save leaves edits made during the disk write dirty', async () => {
  const store = useDawStore.getState();
  let finishWrite!: () => void;
  const waitingForDisk = new Promise<void>((resolve) => { finishWrite = resolve; });
  window.cadenceDesktop!.saveProjectWorkspace = async (workspace) => {
    await waitingForDisk;
    return desk.saveProjectWorkspace(workspace);
  };

  store.dispatchCommand({ type: 'SET_PROJECT_META', patch: { name: 'First edit' } });
  const saving = store.saveProjectQuick();
  store.dispatchCommand({ type: 'SET_PROJECT_META', patch: { name: 'Second edit' } });
  finishWrite();
  await saving;

  assert.equal(disk.get(store.activeProjectId)?.project.meta.name, 'First edit');
  assert.equal(useDawStore.getState().project.meta.name, 'Second edit');
  assert.equal(useDawStore.getState().isDirty, true);
});

test('manual save reports failure when both storage backends fail', async (context) => {
  const warnings = context.mock.method(console, 'warn', () => {});
  const store = useDawStore.getState();
  const savedAt = store.lastSavedAt;
  canWriteLocally = false;
  window.cadenceDesktop!.saveProjectWorkspace = async () => ({
    ok: false,
    updatedAt: Date.now(),
    error: 'Disk write failed',
  });

  store.dispatchCommand({ type: 'SET_PROJECT_META', patch: { name: 'Unsaved edit' } });
  await store.saveProjectQuick();

  assert.equal(useDawStore.getState().isDirty, true);
  assert.equal(useDawStore.getState().lastSavedAt, savedAt);
  assert.match(useDawStore.getState().cursorHud?.label ?? '', /Save failed/);
  assert.equal(diskActiveProjectId, undefined);
  assert.equal(warnings.mock.callCount(), 2);
});

test('startup recovers a newer browser backup after a native write fails', async (context) => {
  context.mock.method(console, 'warn', () => {});
  const store = useDawStore.getState();
  await store.saveProjectQuick();
  await desk.setActiveProjectId(store.activeProjectId);
  const diskWorkspace = disk.get(store.activeProjectId)!;
  disk.set(store.activeProjectId, { ...diskWorkspace, updatedAt: 1 });
  window.cadenceDesktop!.saveProjectWorkspace = async () => ({
    ok: false,
    updatedAt: Date.now(),
    error: 'Disk write failed',
  });

  store.dispatchCommand({ type: 'SET_PROJECT_META', patch: { name: 'Browser backup' } });
  await store.saveProjectQuick();
  assert.equal(useDawStore.getState().isDirty, false);
  await store.hydrateProjectsFromStorage();

  assert.equal(useDawStore.getState().project.meta.name, 'Browser backup');
});

test('ordinary saves skip updating the native active project index', async (context) => {
  const activeId = await useDawStore.getState().createNewProject({ name: 'Open project' });
  const setActive = context.mock.fn(desk.setActiveProjectId);
  window.cadenceDesktop!.setActiveProjectId = setActive;

  await useDawStore.getState().saveProjectQuick();

  assert.equal(diskActiveProjectId, activeId);
  assert.equal(setActive.mock.callCount(), 0);
});

test('native storage keeps the snapshot time even when the write arrives later', async () => {
  const store = useDawStore.getState();
  await store.saveProjectQuick();
  const workspace = { ...disk.get(store.activeProjectId)!, updatedAt: 1_000 };

  try {
    const outcome = await saveProjectWorkspace(workspace);
    assert.equal(outcome.ok, true, outcome.error);
    assert.equal((await loadProjectWorkspace(workspace.id))?.updatedAt, workspace.updatedAt);
  } finally {
    await deleteProjectWorkspace(workspace.id);
  }
});

test('the next successful save retries the active project index after a native write failure', async (context) => {
  context.mock.method(console, 'warn', () => {});
  const previousId = useDawStore.getState().activeProjectId;
  const currentId = await useDawStore.getState().createNewProject({ name: 'Current project' });
  window.cadenceDesktop!.saveProjectWorkspace = async (workspace) => workspace.id === previousId
    ? { ok: false, updatedAt: workspace.updatedAt, error: 'Disk write failed' }
    : desk.saveProjectWorkspace(workspace);

  assert.equal(await useDawStore.getState().switchProject(previousId), true);
  assert.equal(diskActiveProjectId, currentId);
  window.cadenceDesktop!.saveProjectWorkspace = desk.saveProjectWorkspace;
  await useDawStore.getState().saveProjectQuick();

  assert.equal(diskActiveProjectId, previousId);
});

test('renaming a closed project preserves a switch already written to the browser index', async () => {
  const store = useDawStore.getState();
  const closedId = store.activeProjectId;
  const targetId = await store.createNewProject({ name: 'Switch target' });
  await store.createNewProject({ name: 'Current project' });
  let startSwitch!: () => void;
  const switchStarted = new Promise<void>((resolve) => { startSwitch = resolve; });
  let finishSwitch!: () => void;
  const pendingSwitch = new Promise<void>((resolve) => { finishSwitch = resolve; });
  window.cadenceDesktop!.saveProjectWorkspace = async (workspace) => {
    if (workspace.id === targetId) {
      startSwitch();
      await pendingSwitch;
    }
    return desk.saveProjectWorkspace(workspace);
  };

  const switching = store.switchProject(targetId);
  await switchStarted;
  try {
    await store.renameProject(closedId, 'Closed project renamed');
    assert.equal(JSON.parse(storage.get(indexKey)!).activeProjectId, targetId);
  } finally {
    finishSwitch();
    await switching;
  }
});
