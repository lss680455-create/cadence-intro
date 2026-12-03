import { app } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { CadenceWorkspace, ProjectSummary } from '../src/types/project';

const META_FILENAME = '_meta.json';
const writeQueues = new Map<string, Promise<unknown>>();

function getProjectsDir(): string {
  return path.join(app.getPath('userData'), 'projects');
}

function sanitizeProjectId(rawId: string): string {
  const clean = String(rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_');
  if (!clean || clean === '_meta' || clean === '.' || clean === '..') {
    throw new Error('Invalid project id');
  }
  return clean.slice(0, 96);
}

function getProjectFilePath(projectId: string): string {
  const safeId = sanitizeProjectId(projectId);
  return path.join(getProjectsDir(), `${safeId}.json`);
}

function getMetaFilePath(): string {
  return path.join(getProjectsDir(), META_FILENAME);
}

function withKeyLock<T>(key: string, task: () => Promise<T>): Promise<T> {
  const prev = writeQueues.get(key) ?? Promise.resolve();
  const next = prev.then(task, task);
  writeQueues.set(
    key,
    next.then(
      () => undefined,
      () => undefined,
    ),
  );
  return next;
}

async function atomicWriteJson(filePath: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmpPath, filePath);
}

function toSummary(ws: CadenceWorkspace): ProjectSummary {
  const threads = Array.isArray(ws.threads) ? ws.threads : [];
  const messageCount = threads.reduce(
    (acc, t) => acc + (Array.isArray(t.messages) ? t.messages.length : 0),
    0,
  );
  return {
    id: ws.id,
    name: ws.project?.meta?.name || 'Untitled Song',
    bpm: ws.project?.meta?.bpm || 120,
    timeSignature: ws.project?.meta?.timeSignature || [4, 4],
    keyRoot: ws.project?.meta?.keyRoot || 'C',
    scale: ws.project?.meta?.scale || 'Minor',
    totalBars: ws.project?.meta?.totalBars || 32,
    trackCount: Array.isArray(ws.project?.tracks) ? ws.project.tracks.length : 0,
    clipCount: Array.isArray(ws.project?.clips) ? ws.project.clips.length : 0,
    threadCount: threads.length,
    messageCount,
    createdAt: Number(ws.createdAt) || Date.now(),
    updatedAt: Number(ws.updatedAt) || Date.now(),
    lastOpenedAt: Number(ws.lastOpenedAt) || Date.now(),
  };
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const dir = getProjectsDir();
  try {
    await fs.mkdir(dir, { recursive: true });
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const summaries: ProjectSummary[] = [];

    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json') || entry.name === META_FILENAME) {
        continue;
      }
      try {
        const raw = await fs.readFile(path.join(dir, entry.name), 'utf8');
        const parsed = JSON.parse(raw) as CadenceWorkspace;
        if (parsed && parsed.id && parsed.project?.meta && Array.isArray(parsed.project.tracks)) {
          summaries.push(toSummary(parsed));
        }
      } catch {
        // Ignore corrupted individual files
      }
    }

    summaries.sort((a, b) => (b.lastOpenedAt || b.updatedAt) - (a.lastOpenedAt || a.updatedAt));
    return summaries;
  } catch {
    return [];
  }
}

export async function loadProjectWorkspace(projectId: string): Promise<CadenceWorkspace | null> {
  try {
    const filePath = getProjectFilePath(projectId);
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw) as CadenceWorkspace;
    if (!parsed || !parsed.project?.meta || !Array.isArray(parsed.project.tracks)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function saveProjectWorkspace(
  workspace: CadenceWorkspace,
): Promise<{ ok: boolean; updatedAt: number; error?: string }> {
  if (!workspace || typeof workspace !== 'object' || !workspace.id || !workspace.project?.meta) {
    return { ok: false, updatedAt: Date.now(), error: 'Invalid workspace payload' };
  }
  const safeId = sanitizeProjectId(workspace.id);
  const updatedAt = Number.isSafeInteger(workspace.updatedAt) && workspace.updatedAt > 0
    ? workspace.updatedAt
    : Date.now();
  const payload: CadenceWorkspace = {
    ...workspace,
    version: 1,
    id: safeId,
    project: {
      ...workspace.project,
      meta: {
        ...workspace.project.meta,
        id: safeId,
      },
    },
    updatedAt,
  };

  return withKeyLock(safeId, async () => {
    try {
      await atomicWriteJson(getProjectFilePath(safeId), payload);
      return { ok: true, updatedAt };
    } catch (err) {
      return {
        ok: false,
        updatedAt,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });
}

export async function deleteProjectWorkspace(
  projectId: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const safeId = sanitizeProjectId(projectId);
    return await withKeyLock(safeId, async () => {
      const filePath = getProjectFilePath(safeId);
      try {
        await fs.unlink(filePath);
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
          throw err;
        }
      }
      return { ok: true };
    });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function getActiveProjectId(): Promise<string | null> {
  try {
    const raw = await fs.readFile(getMetaFilePath(), 'utf8');
    const parsed = JSON.parse(raw) as { activeProjectId?: string };
    return typeof parsed?.activeProjectId === 'string' && parsed.activeProjectId
      ? parsed.activeProjectId
      : null;
  } catch {
    return null;
  }
}

export async function setActiveProjectId(projectId: string): Promise<void> {
  const safeId = sanitizeProjectId(projectId);
  await withKeyLock('_meta', async () => {
    await atomicWriteJson(getMetaFilePath(), { activeProjectId: safeId, updatedAt: Date.now() });
  });
}
