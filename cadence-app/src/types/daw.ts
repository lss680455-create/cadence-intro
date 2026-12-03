export type ScaleType =
  | 'Major'
  | 'Minor'
  | 'Dorian'
  | 'Mixolydian'
  | 'Harmonic Minor'
  | 'Pentatonic Minor'
  | 'Pentatonic Major';

export type NoteRoot = 'C' | 'C#' | 'D' | 'D#' | 'E' | 'F' | 'F#' | 'G' | 'G#' | 'A' | 'A#' | 'B';

export interface ProductionContext {
  styleId?: string;
  mood?: string;
  brief?: string;
  associationWords?: string[];
  associationNote?: string;
  seed?: number;
}

export interface ProjectMeta {
  id: string;
  name: string;
  bpm: number;
  timeSignature: [number, number];
  keyRoot: NoteRoot;
  scale: ScaleType;
  totalBars: number;
  ppq: number;
  productionContext?: ProductionContext;
}

export interface SectionMarker {
  id: string;
  bar: number;
  label: string;
  color: string;
}

export interface ChordEvent {
  id: string;
  bar: number;
  symbol: string;
}

export interface MidiNote {
  id: string;
  pitch: number; // 0-127 (MIDI note number)
  startBeat: number; // relative to clip start (0-indexed in quarter beats)
  durationBeats: number;
  velocity: number; // 1-127
  muted?: boolean;
  salience?: 'core' | 'guide' | 'ghost' | 'fill';
}

export type CubaseTool = 'select' | 'range' | 'split' | 'glue' | 'erase' | 'zoom' | 'mute' | 'draw' | 'line';
export type ActiveDawPane = 'arrangement' | 'piano_roll';

// 0 = Velocity lane, -1 = Pitch Bend (0..127 centered at 64), 64 = Sustain, 11 = Expression, 1 = Mod, 74 = Filter Cutoff, 7 = Volume
export type CcNumber = 0 | -1 | 64 | 11 | 1 | 74 | 7;

export interface CcEvent {
  id: string;
  cc: Exclude<CcNumber, 0>;
  beat: number; // relative to clip start
  value: number; // 0-127
}

export interface MidiClip {
  id: string;
  trackId: string;
  name: string;
  startBar: number; // 1-indexed bar on timeline
  lengthBars: number;
  loopLengthBars?: number;
  transposeSemitones?: number;
  muted: boolean;
  notes: MidiNote[];
  ccEvents: CcEvent[];
}

export type SoundCategory = 'Keys' | 'Synth' | 'Bass' | 'Guitar' | 'Strings' | 'Drums' | 'FX';
export type SoundSource = 'builtin' | 'sf2' | 'sfz' | 'samples' | 'surge';
export type SynthProfile =
  | 'epiano'
  | 'piano'
  | 'bass'
  | 'pluck'
  | 'pad'
  | 'drums'
  | 'lead'
  | 'strings';

export interface SoundPresetEntry {
  name: string;
  bank: number;
  program: number;
}

export interface InstrumentMacro {
  id: string;
  name: string;
  value: number;
  min: number;
  max: number;
  unit: string;
}

export interface SoundLibraryItem {
  id: string;
  name: string;
  category: SoundCategory;
  source: SoundSource;
  filePath?: string;
  fileSizeLabel?: string;
  bank?: number;
  program?: number;
  presets?: SoundPresetEntry[];
  runtimeKey?: string;
  pitchRange: [string, string];
  tags: string[];
  description: string;
  favorite: boolean;
  synthProfile: SynthProfile;
  defaultMacros: InstrumentMacro[];
}

export type FxCategory = 'Dynamics' | 'EQ & Filter' | 'Space' | 'Modulation' | 'Color';

export interface FxParam {
  id: string;
  name: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
}

export interface FxPreset {
  name: string;
  params: Record<string, number>;
}

export interface FxLibraryItem {
  id: string;
  type: string;
  name: string;
  category: FxCategory;
  description: string;
  defaultParams: FxParam[];
  presets: FxPreset[];
}

export interface TrackFxInstance {
  id: string;
  fxTypeId: string;
  name: string;
  category: FxCategory;
  bypassed: boolean;
  mix: number; // 0-100
  presetName: string;
  params: FxParam[];
  sidechainSourceTrackId?: string | null;
}

export interface FxChainPreset {
  id: string;
  name: string;
  tags: string[];
  description: string;
  effects: {
    fxTypeId: string;
    presetName: string;
    mix: number;
    params: Record<string, number>;
  }[];
}

export interface Track {
  id: string;
  name: string;
  type: 'midi' | 'drums';
  color: string;
  instrumentId: string;
  bank?: number;
  program?: number;
  instrumentMacros: Record<string, number>;
  fxChain: TrackFxInstance[];
  volumeDb: number; // -60 to +6
  pan: number; // -100 to +100
  mute: boolean;
  solo: boolean;
  armed: boolean;
  locked: boolean;
  sendReverb: number; // 0-100 -> ret_reverb
  sendDelay: number; // 0-100 -> ret_delay
}

export interface ReturnBus {
  id: string;
  name: string;
  color: string;
  volumeDb: number;
  pan: number;
  mute: boolean;
  fxChain: TrackFxInstance[];
}

export interface MasterBus {
  volumeDb: number;
  mono: boolean;
  fxChain: TrackFxInstance[];
}

export type SectionType =
  | 'Intro'
  | 'Verse'
  | 'Pre-Chorus'
  | 'Build-up'
  | 'Chorus'
  | 'Drop'
  | 'Breakdown'
  | 'Bridge'
  | 'Outro'
  | 'Custom';

export type SectionStatus = 'placeholder' | 'generated' | 'locked';

export type TransitionType =
  | 'none'
  | 'drum_fill'
  | 'sub_drop'
  | 'riser_sweep'
  | 'filter_open'
  | 'offbeat_pause'
  | 'drum_fill_and_sub_drop';

export type AutomationCurveType = 'linear' | 'exp' | 'step';

export interface AutomationPoint {
  id: string;
  beat: number;
  value: number; // normalized 0.0 - 1.0
  curve: AutomationCurveType;
}

export interface AutomationLane {
  id: string;
  targetType: 'track' | 'return' | 'master';
  targetBusId: string;
  fxInstanceId: string; // 'volume' | 'pan' | 'sendReverb' | 'sendDelay' or specific fx.id
  paramId: string;
  armed: boolean;
  bypassed: boolean;
  points: AutomationPoint[];
}

export interface SectionTake {
  id: string;
  label: string;
  createdAt: number;
  summary: string;
  clipsSnapshot: MidiClip[];
  fxPatch?: Record<string, { mix?: number; params?: Record<string, number> }>;
  automationPatch?: AutomationPoint[];
}

export interface ArrangerSection {
  id: string;
  type: SectionType;
  label: string;
  startBar: number;
  lengthBars: number;
  status: SectionStatus;
  energyCurve: number[];
  activeTrackIds: string[];
  chordHint?: string[];
  prompt: string;
  transitionOut: {
    type: TransitionType;
    lengthBars: number;
  };
  takes: SectionTake[];
  activeTakeId: string | null;
}

export interface InpaintingMask {
  trackId: string;
  startBar: number;
  endBarInclusive: number;
  lockedPitches?: number[];
  lockedNoteIds?: string[];
  preserveChordTone?: boolean;
}

export interface ReferenceAudioProfile {
  id: string;
  fileName: string;
  bpm: number;
  keyRoot: NoteRoot;
  scale: ScaleType;
  lufs: number;
  chords: Array<{ bar: number; symbol: string }>;
  grooveOffsets: number[];
  spectralBands: Record<string, number>;
}

export interface Project {
  meta: ProjectMeta;
  loopEnabled: boolean;
  loopRange: [number, number]; // [startBar, endBarInclusive]
  markers: SectionMarker[];
  chordTrack: ChordEvent[];
  tracks: Track[];
  returnBuses: ReturnBus[];
  master: MasterBus;
  clips: MidiClip[];
  sections?: ArrangerSection[];
  automationLanes?: AutomationLane[];
  referenceProfile?: ReferenceAudioProfile | null;
}

export interface Checkpoint {
  id: string;
  label: string;
  timestamp: number;
  source: 'manual' | 'ai';
  snapshot: Project;
}

export interface SelectionContext {
  trackId: string | null;
  clipId: string | null;
  barRange: [number, number] | null;
  noteIds: string[];
}

export interface NoteDiffEntry {
  added: MidiNote[];
  removed: MidiNote[];
  modified: { before: MidiNote; after: MidiNote }[];
}

export interface PendingDiff {
  id: string;
  threadId: string;
  summary: string;
  beforeProject: Project;
  afterProject: Project;
  noteDiffs: Record<string, NoteDiffEntry>;
  trackChanges: string[];
  fxChanges: string[];
}
