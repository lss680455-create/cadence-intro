import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {
  AnalyzeAudioRequest,
  AnalyzeAudioResult,
  NativeAuditionRequest,
  ReferenceAudioResult,
  RenderPreviewRequest,
  RenderProjectRequest,
  RenderProjectResult,
  TranscribeAudioResult,
} from '../src/types/electron';
import { getRuntimePaths } from './libraryScanner';

const PREFERRED_JOBS_DIR = 'D:\\AIformusic\\.cadence-tmp\\jobs';
const RENDER_PROJECT_TIMEOUT_MS = 300_000;
const AUDITION_TIMEOUT_MS = 25_000;
const RENDER_PREVIEW_TIMEOUT_MS = 90_000;
const ANALYZER_TIMEOUT_MS = 90_000;

type RenderEngineMode =
  | 'render_project'
  | 'audition'
  | 'render_preview'
  | 'analyze_project'
  | 'analyze_reference'
  | 'transcribe_audio';

interface PythonBaseResult {
  ok?: boolean;
  error?: string;
}

interface PythonAuditionResult extends PythonBaseResult {
  wavPath?: string;
  wavBase64?: string;
  cached?: boolean;
}

interface PythonPreviewResult extends PythonBaseResult {
  wavPath?: string;
  wavBase64?: string;
  durationSec?: number;
  startBeat?: number;
}

async function fileExists(targetPath: string): Promise<boolean> {
  try {
    const st = await fs.stat(targetPath);
    return st.isFile();
  } catch {
    return false;
  }
}

async function resolvePythonScript(scriptName: 'render_engine.py' | 'audio_analyzer.py'): Promise<string> {
  const candidates = [
    path.join(__dirname, `../backend/${scriptName}`),
    path.join(process.cwd(), `backend/${scriptName}`),
  ];

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const electronMod = require('electron') as { app?: { getAppPath?: () => string } };
    const appPath = electronMod?.app?.getAppPath?.();
    if (appPath) {
      candidates.push(path.join(appPath, `backend/${scriptName}`));
    }
  } catch {
    // Ignore when running outside Electron
  }

  for (const candidate of candidates) {
    if (await fileExists(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    `Python script ${scriptName} not found. Checked: ${candidates.join(', ')}`,
  );
}

async function resolveJobsDirectory(): Promise<string> {
  try {
    const rootStat = await fs.stat('D:\\AIformusic');
    if (rootStat.isDirectory()) {
      await fs.mkdir(PREFERRED_JOBS_DIR, { recursive: true });
      return PREFERRED_JOBS_DIR;
    }
  } catch {
    // Fallback to OS temp directory when D:\AIformusic is unavailable.
  }

  const fallbackDir = path.join(os.tmpdir(), 'cadence-tmp', 'jobs');
  await fs.mkdir(fallbackDir, { recursive: true });
  return fallbackDir;
}

function parseLastJsonLine<T extends PythonBaseResult>(stdout: string): T | null {
  const lines = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (!line.startsWith('{') && !line.startsWith('[')) continue;
    try {
      const parsed = JSON.parse(line) as T;
      if (parsed && typeof parsed === 'object') {
        return parsed;
      }
    } catch {
      // Keep scanning upward in case a trailing non-JSON log line appeared.
    }
  }
  return null;
}

function spawnPythonProcess(
  pythonPath: string,
  scriptPath: string,
  jobPath: string,
  timeoutMs: number,
): Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean }> {
  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;

    const child = spawn(pythonPath, [scriptPath, '--job', jobPath], {
      shell: false,
      windowsHide: true,
      env: {
        ...process.env,
        PYTHONIOENCODING: 'utf-8',
        PYTHONUTF8: '1',
      },
    });

    const timer = setTimeout(() => {
      timedOut = true;
      if (process.platform === 'win32' && child.pid) {
        try {
          const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
            shell: false,
            windowsHide: true,
          });
          killer.on('error', () => {
            try {
              child.kill();
            } catch {
              // Ignore kill error
            }
          });
          return;
        } catch {
          // Fall through to child.kill()
        }
      }
      try {
        child.kill();
      } catch {
        // Ignore kill error
      }
    }, timeoutMs);

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');

    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });

    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    });
  });
}

async function runPythonJob<T extends PythonBaseResult>(
  mode: RenderEngineMode,
  payload: Record<string, unknown>,
  timeoutMs: number,
  scriptName: 'render_engine.py' | 'audio_analyzer.py' = 'render_engine.py',
): Promise<T> {
  const runtimePaths = await getRuntimePaths();
  if (!(await fileExists(runtimePaths.pythonPath))) {
    return {
      ok: false,
      error: `Python executable not found at ${runtimePaths.pythonPath}`,
    } as T;
  }

  let scriptPath: string;
  try {
    scriptPath = await resolvePythonScript(scriptName);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    } as T;
  }

  const jobsDir = await resolveJobsDirectory();
  const jobPath = path.join(jobsDir, `job-${mode}-${Date.now()}-${crypto.randomUUID()}.json`);
  const jobBody = {
    mode,
    configPath: runtimePaths.configPath,
    ...payload,
  };

  try {
    await fs.writeFile(jobPath, JSON.stringify(jobBody), 'utf8');

    const { code, stdout, stderr, timedOut } = await spawnPythonProcess(
      runtimePaths.pythonPath,
      scriptPath,
      jobPath,
      timeoutMs,
    );

    if (timedOut) {
      return {
        ok: false,
        error: `Render engine (${mode}) timed out after ${Math.round(timeoutMs / 1000)}s`,
      } as T;
    }

    const parsed = parseLastJsonLine<T>(stdout);
    if (!parsed) {
      const detail = stderr.trim() || stdout.trim() || `Exit code ${code ?? 'unknown'}`;
      return {
        ok: false,
        error: `Render engine (${mode}) returned invalid output: ${detail}`,
      } as T;
    }

    if (code !== 0 && parsed.ok !== true) {
      return {
        ...parsed,
        ok: false,
        error: parsed.error || stderr.trim() || `Render engine exited with code ${code}`,
      };
    }

    return parsed;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    } as T;
  } finally {
    await fs.unlink(jobPath).catch(() => {});
  }
}

async function readWavAsBase64(wavPath?: string, existingBase64?: string): Promise<string | undefined> {
  if (existingBase64) return existingBase64;
  if (!wavPath) return undefined;
  const buf = await fs.readFile(wavPath);
  return buf.toString('base64');
}

export async function renderProjectAudio(
  req: RenderProjectRequest,
): Promise<RenderProjectResult> {
  const result = await runPythonJob<RenderProjectResult>(
    'render_project',
    req as unknown as Record<string, unknown>,
    RENDER_PROJECT_TIMEOUT_MS,
  );
  return {
    ok: Boolean(result.ok),
    outputPath: result.outputPath,
    stems: result.stems,
    durationSec: result.durationSec,
    peakDb: result.peakDb,
    rmsDb: result.rmsDb,
    enginesUsed: result.enginesUsed,
    error: result.error,
  };
}

export async function auditionInstrumentNative(
  req: NativeAuditionRequest,
): Promise<{ ok: boolean; wavBase64?: string; cached?: boolean; error?: string }> {
  const result = await runPythonJob<PythonAuditionResult>(
    'audition',
    req as unknown as Record<string, unknown>,
    AUDITION_TIMEOUT_MS,
  );

  if (!result.ok) {
    return { ok: false, error: result.error ?? 'Native audition failed' };
  }

  try {
    const wavBase64 = await readWavAsBase64(result.wavPath, result.wavBase64);
    if (!wavBase64) {
      return { ok: false, error: 'Native audition did not produce WAV audio' };
    }
    return {
      ok: true,
      wavBase64,
      cached: Boolean(result.cached),
    };
  } catch (err) {
    return {
      ok: false,
      error: `Failed to read audition WAV: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function renderPreviewAudio(
  req: RenderPreviewRequest,
): Promise<{ ok: boolean; wavBase64?: string; durationSec?: number; startBeat?: number; error?: string }> {
  const result = await runPythonJob<PythonPreviewResult>(
    'render_preview',
    req as unknown as Record<string, unknown>,
    RENDER_PREVIEW_TIMEOUT_MS,
  );

  if (!result.ok) {
    return { ok: false, error: result.error ?? 'Preview render failed' };
  }

  try {
    const wavBase64 = await readWavAsBase64(result.wavPath, result.wavBase64);
    if (!wavBase64) {
      return { ok: false, error: 'Preview render did not produce WAV audio' };
    }
    return {
      ok: true,
      wavBase64,
      durationSec: result.durationSec,
      startBeat: result.startBeat,
    };
  } catch (err) {
    return {
      ok: false,
      error: `Failed to read preview WAV: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function analyzeAudioProject(req: AnalyzeAudioRequest): Promise<AnalyzeAudioResult> {
  const result = await runPythonJob<AnalyzeAudioResult>(
    'analyze_project',
    req as unknown as Record<string, unknown>,
    ANALYZER_TIMEOUT_MS,
    'audio_analyzer.py',
  );
  return {
    ok: Boolean(result.ok),
    issues: Array.isArray(result.issues) ? result.issues : [],
    metrics: result.metrics,
    error: result.error,
  };
}

export async function analyzeReferenceAudio(req: { filePath: string }): Promise<ReferenceAudioResult> {
  const result = await runPythonJob<ReferenceAudioResult>(
    'analyze_reference',
    req as unknown as Record<string, unknown>,
    ANALYZER_TIMEOUT_MS,
    'audio_analyzer.py',
  );
  return {
    ok: Boolean(result.ok),
    profile: result.profile,
    error: result.error,
  };
}

export async function transcribeAudioToMidi(req: {
  filePath: string;
  bpm: number;
  keyRoot: string;
  scale: string;
}): Promise<TranscribeAudioResult> {
  const result = await runPythonJob<TranscribeAudioResult>(
    'transcribe_audio',
    req as unknown as Record<string, unknown>,
    ANALYZER_TIMEOUT_MS,
    'audio_analyzer.py',
  );
  return {
    ok: Boolean(result.ok),
    notes: result.notes,
    detectedBpm: result.detectedBpm,
    error: result.error,
  };
}
