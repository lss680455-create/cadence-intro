import { contextBridge, ipcRenderer } from 'electron';
import type {
  CadenceDesktopBridge,
  LlmStreamEvent,
  McpBridgeRequest,
} from '../src/types/electron';

const bridge: CadenceDesktopBridge = {
  isElectron: true,
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximizeWindow: () => ipcRenderer.invoke('window:maximize'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  isWindowMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  onMaximizedChange: (cb) => {
    const handler = (_event: Electron.IpcRendererEvent, maximized: boolean) => cb(maximized);
    ipcRenderer.on('window:maximized-changed', handler);
    return () => ipcRenderer.removeListener('window:maximized-changed', handler);
  },
  openSoundFileDialog: () => ipcRenderer.invoke('dialog:openSoundFile'),
  openMidiFileDialog: () => ipcRenderer.invoke('dialog:openMidiFile'),
  openAudioFileDialog: () => ipcRenderer.invoke('dialog:openAudioFile'),
  saveTextFileDialog: (options) => ipcRenderer.invoke('dialog:saveFile', options),
  scanLocalRuntime: () => ipcRenderer.invoke('library:scanLocalRuntime'),
  getLibraryRoots: () => ipcRenderer.invoke('library:getRoots'),
  addLibraryRootDialog: () => ipcRenderer.invoke('library:addRootDialog'),
  removeLibraryRoot: (dirPath) => ipcRenderer.invoke('library:removeRoot', dirPath),
  saveBinaryFileDialog: (options) => ipcRenderer.invoke('dialog:saveBinaryFile', options),
  openMidiFileWithData: () => ipcRenderer.invoke('dialog:openMidiWithData'),
  selectSaveAudioDialog: (options) => ipcRenderer.invoke('dialog:saveAudioFile', options),
  selectExportDirectory: () => ipcRenderer.invoke('dialog:selectExportDir'),
  renderProjectAudio: (req) => ipcRenderer.invoke('audio:renderProject', req),
  auditionInstrumentNative: (req) => ipcRenderer.invoke('audio:auditionNative', req),
  renderPreviewAudio: (req) => ipcRenderer.invoke('audio:renderPreview', req),
  llmStreamRequest: (req) => ipcRenderer.invoke('llm:stream', req),
  llmAbort: (requestId) => ipcRenderer.invoke('llm:abort', requestId),
  onLlmStreamEvent: (cb) => {
    const handler = (_event: Electron.IpcRendererEvent, ev: LlmStreamEvent) => cb(ev);
    ipcRenderer.on('llm:stream-event', handler);
    return () => ipcRenderer.removeListener('llm:stream-event', handler);
  },
  testLlmConnection: (opts) => ipcRenderer.invoke('llm:test', opts),
  saveApiKey: (provider, apiKey) => ipcRenderer.invoke('secrets:saveKey', provider, apiKey),
  getApiKeyStatus: (provider) => ipcRenderer.invoke('secrets:getKeyStatus', provider),
  clearApiKey: (provider) => ipcRenderer.invoke('secrets:clearKey', provider),
  analyzeAudioProject: (req) => ipcRenderer.invoke('audio:analyzeProject', req),
  analyzeReferenceAudio: (req) => ipcRenderer.invoke('audio:analyzeReference', req),
  transcribeAudioToMidi: (req) => ipcRenderer.invoke('audio:transcribeAudio', req),
  setMcpServerEnabled: (opts) => ipcRenderer.invoke('mcp:setEnabled', opts),
  getMcpServerStatus: () => ipcRenderer.invoke('mcp:getStatus'),
  onMcpToolRequest: (cb) => {
    const handler = (_event: Electron.IpcRendererEvent, req: McpBridgeRequest) => cb(req);
    ipcRenderer.on('mcp:tool-request', handler);
    return () => ipcRenderer.removeListener('mcp:tool-request', handler);
  },
  respondMcpToolRequest: (res) => ipcRenderer.send('mcp:tool-response', res),
  getAgyStatus: (proxyUrl) => ipcRenderer.invoke('agy:getStatus', proxyUrl),
  listAgyModels: (proxyUrl) => ipcRenderer.invoke('agy:listModels', proxyUrl),
  registerAgyMcp: (port) => ipcRenderer.invoke('agy:registerMcp', port),
  openProjectFileWithData: () => ipcRenderer.invoke('dialog:openProjectWithData'),
  listProjects: () => ipcRenderer.invoke('projects:list'),
  loadProjectWorkspace: (projectId) => ipcRenderer.invoke('projects:load', projectId),
  saveProjectWorkspace: (workspace) => ipcRenderer.invoke('projects:save', workspace),
  deleteProjectWorkspace: (projectId) => ipcRenderer.invoke('projects:delete', projectId),
  getActiveProjectId: () => ipcRenderer.invoke('projects:getActiveId'),
  setActiveProjectId: (projectId) => ipcRenderer.invoke('projects:setActiveId', projectId),
};

contextBridge.exposeInMainWorld('cadenceDesktop', bridge);
