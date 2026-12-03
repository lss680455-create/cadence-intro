import type { AgentThread, AiOperationRecord } from './agent';
import type { Checkpoint, NoteRoot, ProductionContext, Project, ScaleType, SelectionContext } from './daw';

export type ProjectTemplateKind = 'empty' | 'starter' | 'demo';

export interface ProjectSummary {
  id: string;
  name: string;
  bpm: number;
  timeSignature: [number, number];
  keyRoot: NoteRoot;
  scale: ScaleType;
  totalBars: number;
  trackCount: number;
  clipCount: number;
  threadCount: number;
  messageCount: number;
  createdAt: number;
  updatedAt: number;
  lastOpenedAt: number;
}

export interface CadenceWorkspace {
  version: 1;
  id: string;
  createdAt: number;
  updatedAt: number;
  lastOpenedAt: number;
  project: Project;
  threads: AgentThread[];
  activeThreadId: string;
  checkpoints: Checkpoint[];
  aiHistoryLedger: AiOperationRecord[];
  pinnedTrackIds: string[];
  selection: SelectionContext;
  selectedClipIds: string[];
  selectedBusId: string | null;
  playheadBeat: number;
}

export interface CreateProjectOptions {
  name: string;
  bpm?: number;
  timeSignature?: [number, number];
  keyRoot?: NoteRoot;
  scale?: ScaleType;
  totalBars?: number;
  template?: ProjectTemplateKind;
  productionContext?: ProductionContext;
}

export interface CadenceExportBundle extends Project {
  _cadenceWorkspace?: {
    version: 1;
    threads: AgentThread[];
    activeThreadId: string;
    checkpoints: Checkpoint[];
    aiHistoryLedger: AiOperationRecord[];
  };
}
