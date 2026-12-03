import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  session,
  type OpenDialogOptions,
  type SaveDialogOptions,
} from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { AiToolDefinition, ModelProvider } from '../src/types/agent';
import type {
  AnalyzeAudioRequest,
  LlmStreamRequest,
  McpBridgeResponse,
  NativeAuditionRequest,
  RenderPreviewRequest,
  RenderProjectRequest,
} from '../src/types/electron';
import {
  analyzeAudioProject,
  analyzeReferenceAudio,
  auditionInstrumentNative,
  renderPreviewAudio,
  renderProjectAudio,
  transcribeAudioToMidi,
} from './audioBridge';
import {
  abortAllLlmStreams,
  abortLlmStream,
  clearApiKey,
  getApiKeyStatus,
  saveApiKey,
  startLlmStream,
  testLlmConnection,
} from './llmBridge';
import {
  flushPendingMcpCalls,
  getMcpServerStatus,
  handleMcpToolResponse,
  startMcpServer,
  stopMcpServer,
} from './mcpServer';
import {
  getAgyStatus,
  listAgyModels,
  registerCadenceMcpInAgy,
} from './agyRunner';
import {
  addLibraryRoot,
  getLibraryRoots,
  removeLibraryRoot,
  scanLocalRuntime,
} from './libraryScanner';
import {
  deleteProjectWorkspace,
  getActiveProjectId,
  listProjects,
  loadProjectWorkspace,
  saveProjectWorkspace,
  setActiveProjectId,
} from './projectStore';
import type { CadenceWorkspace } from '../src/types/project';

let mainWindow: BrowserWindow | null = null;

function openDialog(options: OpenDialogOptions) {
  return mainWindow ? dialog.showOpenDialog(mainWindow, options) : dialog.showOpenDialog(options);
}

function saveDialog(options: SaveDialogOptions) {
  return mainWindow ? dialog.showSaveDialog(mainWindow, options) : dialog.showSaveDialog(options);
}

const VALID_PROVIDERS = new Set<ModelProvider>(['agy', 'openai', 'anthropic', 'gemini', 'deepseek', 'custom']);

function isAllowedAppUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'file:') return true;
    const host = parsed.hostname.toLowerCase();
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]')
    );
  } catch {
    return false;
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1180,
    minHeight: 720,
    frame: false,
    backgroundColor: '#0c0d10',
    show: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
    mainWindow?.focus();
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isAllowedAppUrl(targetUrl)) {
      event.preventDefault();
    }
  });
  mainWindow.webContents.on('did-start-loading', () => {
    flushPendingMcpCalls('Renderer reloading');
  });
  mainWindow.webContents.on('render-process-gone', () => {
    flushPendingMcpCalls('Renderer exited');
  });

  mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => {
    console.error('[cadence] did-fail-load:', code, desc, url);
  });

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window:maximized-changed', true);
  });
  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window:maximized-changed', false);
  });
  mainWindow.on('closed', () => {
    flushPendingMcpCalls('Window closed');
    abortAllLlmStreams();
    mainWindow = null;
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl && isAllowedAppUrl(devUrl)) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.whenReady().then(async () => {
  await session.defaultSession
    .setProxy({ proxyBypassRules: 'localhost,127.0.0.1,<local>' })
    .catch(() => {});
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  abortAllLlmStreams();
  void stopMcpServer();
});

ipcMain.handle('window:minimize', () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize();
});

ipcMain.handle('window:maximize', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
    return false;
  }
  mainWindow.maximize();
  return true;
});

ipcMain.handle('window:close', () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
});

ipcMain.handle('window:isMaximized', () => {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow.isMaximized() : false;
});

ipcMain.handle('dialog:openSoundFile', async () => {
  const result = await openDialog({
    title: 'Import SoundFont, Surge Patch, or Sample Pack',
    properties: ['openFile'],
    filters: [
      {
        name: 'Audio, SoundFonts & Patches',
        extensions: ['sf2', 'sf3', 'sfz', 'fxp', 'wav', 'mp3', 'flac'],
      },
      { name: 'All Files', extensions: ['*'] },
    ],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  const filePath = result.filePaths[0];
  const stat = await fs.stat(filePath);
  return {
    name: path.basename(filePath),
    path: filePath,
    size: stat.size,
    ext: path.extname(filePath).replace('.', '').toLowerCase(),
  };
});

ipcMain.handle('dialog:openMidiFile', async () => {
  const result = await openDialog({
    title: 'Import MIDI File',
    properties: ['openFile'],
    filters: [{ name: 'MIDI Files', extensions: ['mid', 'midi'] }],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  const filePath = result.filePaths[0];
  const stat = await fs.stat(filePath);
  return {
    name: path.basename(filePath),
    path: filePath,
    size: stat.size,
    ext: path.extname(filePath).replace('.', '').toLowerCase(),
  };
});

ipcMain.handle('dialog:openMidiWithData', async () => {
  const result = await openDialog({
    title: 'Import MIDI File',
    properties: ['openFile'],
    filters: [{ name: 'MIDI Files', extensions: ['mid', 'midi'] }],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  const filePath = result.filePaths[0];
  const data = await fs.readFile(filePath);
  return {
    name: path.basename(filePath),
    path: filePath,
    dataBase64: data.toString('base64'),
  };
});

ipcMain.handle(
  'dialog:saveFile',
  async (
    _event,
    options: { defaultName: string; content: string; filters?: { name: string; extensions: string[] }[] },
  ) => {
    const result = await saveDialog({
      title: 'Export File',
      defaultPath: options.defaultName,
      filters: options.filters ?? [{ name: 'All Files', extensions: ['*'] }],
    });
    if (result.canceled || !result.filePath) return null;
    await fs.writeFile(result.filePath, options.content, 'utf8');
    return result.filePath;
  },
);

ipcMain.handle(
  'dialog:saveBinaryFile',
  async (
    _event,
    options: { defaultName: string; dataBase64: string; filters?: { name: string; extensions: string[] }[] },
  ) => {
    const result = await saveDialog({
      title: 'Export File',
      defaultPath: options.defaultName,
      filters: options.filters ?? [{ name: 'All Files', extensions: ['*'] }],
    });
    if (result.canceled || !result.filePath) return null;
    const buffer = Buffer.from(options.dataBase64, 'base64');
    await fs.writeFile(result.filePath, buffer);
    return result.filePath;
  },
);

ipcMain.handle(
  'dialog:saveAudioFile',
  async (_event, options: { defaultName: string; format: 'wav' | 'flac' | 'mp3' }) => {
    const formatLabels: Record<'wav' | 'flac' | 'mp3', string> = {
      wav: 'WAV Audio',
      flac: 'FLAC Lossless Audio',
      mp3: 'MP3 Audio',
    };
    const result = await saveDialog({
      title: 'Export Audio Mixdown',
      defaultPath: options.defaultName,
      filters: [
        { name: formatLabels[options.format], extensions: [options.format] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    if (result.canceled || !result.filePath) return null;
    return result.filePath;
  },
);

ipcMain.handle('dialog:selectExportDir', async () => {
  const result = await openDialog({
    title: 'Select Stems Export Directory',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0];
});

ipcMain.handle('library:scanLocalRuntime', () => {
  return scanLocalRuntime();
});

ipcMain.handle('library:getRoots', () => {
  return getLibraryRoots();
});

ipcMain.handle('library:addRootDialog', async () => {
  const result = await openDialog({
    title: 'Add Sound Library Folder',
    properties: ['openDirectory'],
  });
  if (result.canceled || result.filePaths.length === 0) {
    return getLibraryRoots();
  }
  return addLibraryRoot(result.filePaths[0]);
});

ipcMain.handle('library:removeRoot', (_event, dirPath: string) => {
  return removeLibraryRoot(dirPath);
});

ipcMain.handle('audio:renderProject', (_event, req: RenderProjectRequest) => {
  return renderProjectAudio(req);
});

ipcMain.handle('audio:auditionNative', (_event, req: NativeAuditionRequest) => {
  return auditionInstrumentNative(req);
});

ipcMain.handle('audio:renderPreview', (_event, req: RenderPreviewRequest) => {
  return renderPreviewAudio(req);
});

ipcMain.handle('dialog:openAudioFile', async () => {
  const result = await openDialog({
    title: 'Select Audio File (WAV / MP3 / FLAC)',
    properties: ['openFile'],
    filters: [
      { name: 'Audio Files', extensions: ['wav', 'mp3', 'flac', 'ogg'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  const filePath = result.filePaths[0];
  const stat = await fs.stat(filePath);
  return {
    name: path.basename(filePath),
    path: filePath,
    size: stat.size,
    ext: path.extname(filePath).replace('.', '').toLowerCase(),
  };
});

ipcMain.handle('audio:analyzeProject', (_event, req: AnalyzeAudioRequest) => {
  return analyzeAudioProject(req);
});

ipcMain.handle('audio:analyzeReference', (_event, req: { filePath: string }) => {
  return analyzeReferenceAudio(req);
});

ipcMain.handle(
  'audio:transcribeAudio',
  (_event, req: { filePath: string; bpm: number; keyRoot: string; scale: string }) => {
    return transcribeAudioToMidi(req);
  },
);

function assertValidProvider(provider: unknown): ModelProvider {
  if (typeof provider !== 'string' || !VALID_PROVIDERS.has(provider as ModelProvider)) {
    throw new Error(`Unsupported provider: ${String(provider)}`);
  }
  return provider as ModelProvider;
}

ipcMain.handle('llm:stream', (event, req: LlmStreamRequest) => {
  if (!req || typeof req !== 'object' || typeof req.requestId !== 'string' || !Array.isArray(req.messages)) {
    return { ok: false, error: 'Invalid llm:stream request payload' };
  }
  assertValidProvider(req.provider);
  return startLlmStream(event.sender, req);
});

ipcMain.handle('llm:abort', (_event, requestId: string) => {
  if (typeof requestId === 'string' && requestId) {
    abortLlmStream(requestId);
  }
});

ipcMain.handle(
  'llm:test',
  (_event, opts: { provider: ModelProvider; modelId: string; baseUrl: string; apiKey?: string }) => {
    if (!opts || typeof opts !== 'object') {
      return { ok: false, message: 'Invalid llm:test payload' };
    }
    assertValidProvider(opts.provider);
    return testLlmConnection(opts);
  },
);

ipcMain.handle('secrets:saveKey', (_event, provider: ModelProvider, apiKey: string) => {
  return saveApiKey(assertValidProvider(provider), typeof apiKey === 'string' ? apiKey : '');
});

ipcMain.handle('secrets:getKeyStatus', (_event, provider: ModelProvider) => {
  return getApiKeyStatus(assertValidProvider(provider));
});

ipcMain.handle('secrets:clearKey', (_event, provider: ModelProvider) => {
  return clearApiKey(assertValidProvider(provider));
});

ipcMain.handle(
  'mcp:setEnabled',
  (_event, opts: { enabled: boolean; port: number; tools?: AiToolDefinition[] }) => {
    if (opts?.enabled) {
      return startMcpServer(Number(opts.port) || 3842, () => mainWindow, opts.tools);
    }
    return stopMcpServer();
  },
);

ipcMain.handle('mcp:getStatus', () => {
  return getMcpServerStatus();
});

ipcMain.on('mcp:tool-response', (_event, res: McpBridgeResponse) => {
  if (!res || typeof res !== 'object' || typeof res.callId !== 'string') return;
  handleMcpToolResponse(res);
});

ipcMain.handle('agy:getStatus', (_event, proxyUrl?: string) => {
  return getAgyStatus(proxyUrl);
});

ipcMain.handle('agy:listModels', (_event, proxyUrl?: string) => {
  return listAgyModels(proxyUrl);
});

ipcMain.handle('agy:registerMcp', (_event, port?: number) => {
  return registerCadenceMcpInAgy(port);
});

ipcMain.handle('dialog:openProjectWithData', async () => {
  const result = await openDialog({
    title: 'Open Cadence Project or MIDI File',
    properties: ['openFile'],
    filters: [
      { name: 'Cadence Project & MIDI', extensions: ['json', 'mid', 'midi'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  const filePath = result.filePaths[0];
  const data = await fs.readFile(filePath);
  return {
    name: path.basename(filePath),
    path: filePath,
    dataBase64: data.toString('base64'),
    ext: path.extname(filePath).replace('.', '').toLowerCase(),
  };
});

ipcMain.handle('projects:list', () => {
  return listProjects();
});

ipcMain.handle('projects:load', (_event, projectId: string) => {
  return loadProjectWorkspace(projectId);
});

ipcMain.handle('projects:save', (_event, workspace: CadenceWorkspace) => {
  return saveProjectWorkspace(workspace);
});

ipcMain.handle('projects:delete', (_event, projectId: string) => {
  return deleteProjectWorkspace(projectId);
});

ipcMain.handle('projects:getActiveId', () => {
  return getActiveProjectId();
});

ipcMain.handle('projects:setActiveId', (_event, projectId: string) => {
  return setActiveProjectId(projectId);
});
