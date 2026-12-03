import type { MidiNote, NoteRoot, Project, ReferenceAudioProfile, ScaleType, SoundLibraryItem } from './daw';
import type { AiToolDefinition, MixingDiagnosticIssue, ModelProvider } from './agent';
import type { CadenceWorkspace, ProjectSummary } from './project';

export interface SelectedFileMeta {
  name: string;
  path: string;
  size: number;
  ext: string;
}

export interface RuntimeToolInfo {
  ok: boolean;
  path: string;
  version?: string;
}

export interface RuntimeStatus {
  configPath: string;
  python: RuntimeToolInfo;
  fluidsynth: RuntimeToolInfo;
  ffmpeg: RuntimeToolInfo;
  surge: RuntimeToolInfo;
  pedalboard: RuntimeToolInfo;
  defaultSoundfont: RuntimeToolInfo;
  sf2BankCount: number;
  sf2PresetCount: number;
  surgePatchCount: number;
}

export interface RuntimeScanResult {
  status: RuntimeStatus;
  items: SoundLibraryItem[];
  roots: string[];
}

export interface RenderProjectRequest {
  project: Project;
  soundLibrary: SoundLibraryItem[];
  format: 'wav' | 'flac' | 'mp3';
  sampleRate: 44100 | 48000;
  bitDepth: 16 | 24;
  range: 'full' | 'loop';
  normalizeLufs: boolean;
  exportStems: boolean;
  outputPath: string;
  stemsDir?: string;
}

export interface RenderProjectResult {
  ok: boolean;
  outputPath?: string;
  stems?: string[];
  durationSec?: number;
  peakDb?: number;
  rmsDb?: number;
  enginesUsed?: string[];
  error?: string;
}

export interface NativeAuditionRequest {
  sound: SoundLibraryItem;
  bank?: number;
  program?: number;
  pitches: number[];
  bpm?: number;
  isDrums?: boolean;
}

export interface RenderPreviewRequest {
  project: Project;
  soundLibrary: SoundLibraryItem[];
  range: 'full' | 'loop';
}

export interface LlmChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  toolCallId?: string;
  name?: string;
  toolCalls?: Array<{ id: string; name: string; arguments: string }>;
  isReadOnlyToolResult?: boolean;
}

export interface LlmToolSchema {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface LlmStreamRequest {
  requestId: string;
  provider: ModelProvider;
  modelId: string;
  baseUrl: string;
  apiKey?: string;
  messages: LlmChatMessage[];
  tools?: LlmToolSchema[];
  temperature?: number;
}

export type LlmStreamEvent =
  | { requestId: string; type: 'text-delta'; delta: string }
  | {
      requestId: string;
      type: 'tool-call';
      toolCall: { id: string; name: string; args: Record<string, unknown> };
    }
  | { requestId: string; type: 'done'; finishReason: string; effectiveModelId?: string }
  | { requestId: string; type: 'error'; error: string };

export interface ApiKeyStatus {
  hasKey: boolean;
  maskedKey: string;
  encrypted: boolean;
  provider?: ModelProvider;
}

export interface AnalyzeAudioRequest {
  project: Project;
  soundLibrary: SoundLibraryItem[];
  range: 'full' | 'loop';
}

export interface AnalyzeAudioResult {
  ok: boolean;
  issues: MixingDiagnosticIssue[];
  metrics?: {
    masterLufs?: number;
    masterTruePeakDb?: number;
    phaseCorrelation?: number;
    trackMetrics?: Array<{
      trackId: string;
      trackName: string;
      rmsDb: number;
      peakDb: number;
      crestDb: number;
      correlation: number;
      bands: Record<string, number>;
    }>;
  };
  error?: string;
}

export interface ReferenceAudioResult {
  ok: boolean;
  profile?: ReferenceAudioProfile;
  error?: string;
}

export interface TranscribeAudioResult {
  ok: boolean;
  notes?: MidiNote[];
  detectedBpm?: number;
  error?: string;
}

export interface McpServerStatus {
  running: boolean;
  port: number;
  url: string;
  toolCount: number;
  lastError?: string;
}

export interface McpBridgeRequest {
  callId: string;
  toolName: string;
  args: Record<string, unknown>;
}

export interface McpBridgeResponse {
  callId: string;
  ok: boolean;
  summary?: string;
  data?: unknown;
  error?: string;
}

export interface AgyStatus {
  installed: boolean;
  exePath: string;
  version: string;
  proxyUrl: string;
  proxyOk: boolean;
  mcpRegistered: boolean;
}

export interface AgyModelOption {
  id: string;
  label: string;
}

export interface CadenceDesktopBridge {
  isElectron: true;
  minimizeWindow: () => Promise<void>;
  toggleMaximizeWindow: () => Promise<boolean>;
  closeWindow: () => Promise<void>;
  isWindowMaximized: () => Promise<boolean>;
  onMaximizedChange: (cb: (maximized: boolean) => void) => () => void;
  openSoundFileDialog: () => Promise<SelectedFileMeta | null>;
  openMidiFileDialog: () => Promise<SelectedFileMeta | null>;
  openAudioFileDialog: () => Promise<SelectedFileMeta | null>;
  saveTextFileDialog: (options: {
    defaultName: string;
    content: string;
    filters?: { name: string; extensions: string[] }[];
  }) => Promise<string | null>;
  scanLocalRuntime: () => Promise<RuntimeScanResult>;
  getLibraryRoots: () => Promise<string[]>;
  addLibraryRootDialog: () => Promise<string[]>;
  removeLibraryRoot: (dirPath: string) => Promise<string[]>;
  saveBinaryFileDialog: (options: {
    defaultName: string;
    dataBase64: string;
    filters?: { name: string; extensions: string[] }[];
  }) => Promise<string | null>;
  openMidiFileWithData: () => Promise<{ name: string; path: string; dataBase64: string } | null>;
  selectSaveAudioDialog: (options: {
    defaultName: string;
    format: 'wav' | 'flac' | 'mp3';
  }) => Promise<string | null>;
  selectExportDirectory: () => Promise<string | null>;
  renderProjectAudio: (req: RenderProjectRequest) => Promise<RenderProjectResult>;
  auditionInstrumentNative: (
    req: NativeAuditionRequest,
  ) => Promise<{ ok: boolean; wavBase64?: string; cached?: boolean; error?: string }>;
  renderPreviewAudio: (
    req: RenderPreviewRequest,
  ) => Promise<{ ok: boolean; wavBase64?: string; durationSec?: number; startBeat?: number; error?: string }>;
  llmStreamRequest: (req: LlmStreamRequest) => Promise<{ ok: boolean; error?: string }>;
  llmAbort: (requestId: string) => Promise<void>;
  onLlmStreamEvent: (cb: (event: LlmStreamEvent) => void) => () => void;
  testLlmConnection: (opts: {
    provider: ModelProvider;
    modelId: string;
    baseUrl: string;
    apiKey?: string;
  }) => Promise<{ ok: boolean; message: string }>;
  saveApiKey: (provider: ModelProvider, apiKey: string) => Promise<ApiKeyStatus>;
  getApiKeyStatus: (provider: ModelProvider) => Promise<ApiKeyStatus>;
  clearApiKey: (provider: ModelProvider) => Promise<ApiKeyStatus>;
  analyzeAudioProject: (req: AnalyzeAudioRequest) => Promise<AnalyzeAudioResult>;
  analyzeReferenceAudio: (req: { filePath: string }) => Promise<ReferenceAudioResult>;
  transcribeAudioToMidi: (req: {
    filePath: string;
    bpm: number;
    keyRoot: NoteRoot;
    scale: ScaleType;
  }) => Promise<TranscribeAudioResult>;
  setMcpServerEnabled: (opts: {
    enabled: boolean;
    port: number;
    tools?: AiToolDefinition[];
  }) => Promise<McpServerStatus>;
  getMcpServerStatus: () => Promise<McpServerStatus>;
  onMcpToolRequest: (cb: (req: McpBridgeRequest) => void) => () => void;
  respondMcpToolRequest: (res: McpBridgeResponse) => void;
  getAgyStatus: (proxyUrl?: string) => Promise<AgyStatus>;
  listAgyModels: (proxyUrl?: string) => Promise<AgyModelOption[]>;
  registerAgyMcp: (port?: number) => Promise<{ ok: boolean; message: string; mcpRegistered: boolean }>;
  openProjectFileWithData?: () => Promise<{ name: string; path: string; dataBase64: string; ext: string } | null>;
  listProjects?: () => Promise<ProjectSummary[]>;
  loadProjectWorkspace?: (projectId: string) => Promise<CadenceWorkspace | null>;
  saveProjectWorkspace?: (workspace: CadenceWorkspace) => Promise<{ ok: boolean; updatedAt: number; error?: string }>;
  deleteProjectWorkspace?: (projectId: string) => Promise<{ ok: boolean; error?: string }>;
  getActiveProjectId?: () => Promise<string | null>;
  setActiveProjectId?: (projectId: string) => Promise<void>;
}

declare global {
  interface Window {
    cadenceDesktop?: CadenceDesktopBridge;
  }
}
