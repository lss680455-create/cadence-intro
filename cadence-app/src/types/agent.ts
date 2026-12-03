import type { Project } from './daw';

export type AgentMode = 'ask' | 'plan' | 'agent';

export type AgentWorkPhase =
  | 'thinking'
  | 'composing'
  | 'arranging'
  | 'mixing'
  | 'reviewing'
  | 'responding';

export interface AgentWorkStatus {
  threadId: string;
  messageId: string;
  phase: AgentWorkPhase;
  label: string;
  startedAt: number;
}

export type ModelProvider = 'agy' | 'openai' | 'anthropic' | 'gemini' | 'deepseek' | 'custom';

export interface AiModelConfig {
  provider: ModelProvider;
  modelId: string;
  apiKey: string;
  baseUrl: string;
  mcpEnabled: boolean;
  mcpPort: number;
}

export interface MacroControlValues {
  rhythmDensity: number; // -50 ~ +50
  swingPercent: number;  // 0 ~ 75
  brightness: number;    // -50 ~ +50
  fxWetMix: number;      // 0 ~ 100
}

export interface MixingDiagnosticIssue {
  id: string;
  severity: 'info' | 'warning' | 'critical';
  category: 'masking' | 'dynamics' | 'phase' | 'loudness' | 'clipping';
  title: string;
  detail: string;
  affectedTrackIds: string[];
  barRange: [number, number];
  suggestedTools: { name: string; args: Record<string, unknown> }[];
}

export interface PluginFallbackNotice {
  requested: string;
  fallbackId: string;
  fallbackName: string;
  reason: string;
}

export interface SignalFlowNodeBadge {
  fxInstanceId: string;
  fxTypeId: string;
  name: string;
  summary: string;
  bypassed: boolean;
  sidechainFrom?: string;
}

export interface SignalFlowSummaryEntry {
  trackId: string;
  trackName: string;
  nodes: SignalFlowNodeBadge[];
  sendReverb: number;
  sendDelay: number;
}

export interface AiOperationRecord {
  id: string;
  threadId: string;
  messageId: string;
  summary: string;
  technicalNote: string;
  appliedAt: number;
  touchedClipIds: string[];
  touchedTrackIds: string[];
  afterClipHashes: Record<string, string>;
  afterTrackHashes: Record<string, string>;
  globalChanged?: boolean;
  afterGlobalHash?: string;
  beforeProject: Project;
  rolledBack?: boolean;
}

export type ToolCallStatus = 'running' | 'completed' | 'error';

export interface ToolCallLog {
  id: string;
  name: string;
  category: string;
  status: ToolCallStatus;
  durationMs: number;
  argsSummary: string;
  resultSummary: string;
  rawArgs?: Record<string, unknown>;
}

export interface AgentMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  contextChips?: string[];
  toolCalls?: ToolCallLog[];
  diffId?: string;
  diffStatus?: 'pending' | 'accepted' | 'reverted';
  diffSummary?: string;
  technicalNote?: string;
  fallbackNotices?: PluginFallbackNotice[];
  operationId?: string;
  signalFlowSummary?: SignalFlowSummaryEntry[];
  aborted?: boolean;
}

export interface AgentThread {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  mode: AgentMode;
  messages: AgentMessage[];
}

export interface AiToolDefinition {
  name: string;
  category:
    | 'Project & Transport'
    | 'Tracks & Mixer'
    | 'Clips'
    | 'MIDI Notes & CC'
    | 'Harmony & Analysis'
    | 'Sound Library'
    | 'Effects & Chain'
    | 'Checkpoints & I/O'
    | 'Arranger & Structure'
    | 'Automation & Mixing';
  description: string;
  mutating: boolean;
  paramsSchema: Record<string, string>;
}
