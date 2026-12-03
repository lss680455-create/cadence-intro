import type {
  ArrangerSection,
  AutomationLane,
  AutomationPoint,
  CcEvent,
  CcNumber,
  ChordEvent,
  InpaintingMask,
  MidiNote,
  NoteRoot,
  ProjectMeta,
  ReferenceAudioProfile,
  ScaleType,
  SectionMarker,
  SectionTake,
} from './daw';

export type DawCommand =
  | { type: 'SET_PROJECT_META'; patch: Partial<ProjectMeta> }
  | { type: 'RESIZE_PROJECT'; totalBars: number }
  | { type: 'SET_KEY_SCALE'; keyRoot: NoteRoot; scale: ScaleType }
  | { type: 'SET_LOOP'; enabled?: boolean; range?: [number, number] }
  | { type: 'ADD_MARKER'; marker: SectionMarker }
  | { type: 'REMOVE_MARKER'; markerId: string }
  | { type: 'SET_CHORD_TRACK'; chords: ChordEvent[] }
  | { type: 'CREATE_TRACK'; track: { id: string; name: string; trackType: 'midi' | 'drums'; color: string; instrumentId: string } }
  | { type: 'DUPLICATE_TRACK'; trackId: string; newTrackId: string }
  | { type: 'REORDER_TRACK'; trackId: string; direction?: 'up' | 'down'; targetIndex?: number }
  | { type: 'DELETE_TRACK'; trackId: string }
  | { type: 'RENAME_TRACK'; trackId: string; name: string }
  | { type: 'SET_TRACK_COLOR'; trackId: string; color: string }
  | { type: 'SET_TRACK_LOCK'; trackId: string; locked: boolean }
  | { type: 'CLEAR_ALL_SOLO' }
  | { type: 'CLEAR_ALL_MUTE' }
  | { type: 'SET_TRACK_MIX'; trackId: string; patch: { volumeDb?: number; pan?: number; mute?: boolean; solo?: boolean; armed?: boolean; sendReverb?: number; sendDelay?: number } }
  | { type: 'SET_TRACK_INSTRUMENT'; trackId: string; instrumentId: string; macros?: Record<string, number> }
  | { type: 'SET_TRACK_PRESET'; trackId: string; bank: number; program: number }
  | { type: 'SET_INSTRUMENT_MACRO'; trackId: string; macroId: string; value: number }
  | { type: 'ADD_TRACK_FX'; trackId: string; fxTypeId: string; presetName?: string; instanceId?: string }
  | { type: 'REMOVE_TRACK_FX'; trackId: string; fxInstanceId: string }
  | { type: 'REORDER_TRACK_FX'; trackId: string; fxInstanceId: string; direction?: 'left' | 'right'; targetIndex?: number }
  | { type: 'TOGGLE_TRACK_FX_BYPASS'; trackId: string; fxInstanceId: string }
  | { type: 'SET_TRACK_FX_MIX'; trackId: string; fxInstanceId: string; mix: number }
  | { type: 'SET_TRACK_FX_PARAM'; trackId: string; fxInstanceId: string; paramId: string; value: number }
  | { type: 'APPLY_TRACK_FX_PRESET'; trackId: string; fxInstanceId: string; presetName: string }
  | { type: 'APPLY_FX_CHAIN_PRESET'; trackId: string; chainPresetId: string }
  | { type: 'SET_FX_SIDECHAIN'; trackId: string; fxInstanceId: string; sourceTrackId: string | null }
  | { type: 'SET_RETURN_MIX'; returnId: string; patch: { volumeDb?: number; pan?: number; mute?: boolean } }
  | { type: 'ADD_RETURN_FX'; returnId: string; fxTypeId: string; presetName?: string; instanceId?: string }
  | { type: 'REMOVE_RETURN_FX'; returnId: string; fxInstanceId: string }
  | { type: 'REORDER_RETURN_FX'; returnId: string; fxInstanceId: string; direction?: 'left' | 'right'; targetIndex?: number }
  | { type: 'TOGGLE_RETURN_FX_BYPASS'; returnId: string; fxInstanceId: string }
  | { type: 'SET_RETURN_FX_MIX'; returnId: string; fxInstanceId: string; mix: number }
  | { type: 'SET_RETURN_FX_PARAM'; returnId: string; fxInstanceId: string; paramId: string; value: number }
  | { type: 'APPLY_RETURN_FX_PRESET'; returnId: string; fxInstanceId: string; presetName: string }
  | { type: 'SET_MASTER_MIX'; patch: { volumeDb?: number; mono?: boolean } }
  | { type: 'ADD_MASTER_FX'; fxTypeId: string; presetName?: string; instanceId?: string }
  | { type: 'REMOVE_MASTER_FX'; fxInstanceId: string }
  | { type: 'REORDER_MASTER_FX'; fxInstanceId: string; direction?: 'left' | 'right'; targetIndex?: number }
  | { type: 'TOGGLE_MASTER_FX_BYPASS'; fxInstanceId: string }
  | { type: 'SET_MASTER_FX_MIX'; fxInstanceId: string; mix: number }
  | { type: 'SET_MASTER_FX_PARAM'; fxInstanceId: string; paramId: string; value: number }
  | { type: 'APPLY_MASTER_FX_PRESET'; fxInstanceId: string; presetName: string }
  | { type: 'CREATE_CLIP'; clip: { id: string; trackId: string; name: string; startBar: number; lengthBars: number; notes?: MidiNote[] } }
  | { type: 'DELETE_CLIP'; clipId: string }
  | { type: 'DUPLICATE_CLIP'; clipId: string; newClipId: string; targetStartBar?: number }
  | { type: 'SPLIT_CLIP'; clipId: string; splitBar?: number; splitBeat?: number; rightClipId: string }
  | { type: 'JOIN_CLIPS'; clipIds: string[]; mergedClipId: string }
  | { type: 'MOVE_CLIP_TO_TRACK'; clipId: string; targetTrackId: string; startBar?: number }
  | { type: 'MOVE_RESIZE_CLIP'; clipId: string; startBar?: number; lengthBars?: number; name?: string; muted?: boolean; loopLengthBars?: number | null; transposeSemitones?: number }
  | { type: 'INSERT_NOTES'; clipId: string; notes: MidiNote[] }
  | { type: 'UPDATE_NOTES'; clipId: string; updates: Array<{ id: string; pitch?: number; startBeat?: number; durationBeats?: number; velocity?: number; muted?: boolean }> }
  | { type: 'SPLIT_NOTE'; clipId: string; noteId: string; splitBeat: number; rightNoteId: string }
  | { type: 'GLUE_NOTES'; clipId: string; noteIds: string[]; mergedNoteId: string }
  | { type: 'DELETE_NOTES'; clipId: string; noteIds: string[] }
  | { type: 'REPLACE_CLIP_NOTES'; clipId: string; notes: MidiNote[] }
  | { type: 'TRANSFORM_NOTES'; clipId: string; noteIds?: string[]; transform: 'quantize' | 'humanize' | 'transpose' | 'legato' | 'strum'; gridBeats?: number; semitones?: number; amount?: number; swingPercent?: number }
  | { type: 'SET_CC_EVENTS'; clipId: string; cc: Exclude<CcNumber, 0>; events: CcEvent[] }
  | { type: 'DELETE_CC_EVENT'; clipId: string; ccEventId: string }
  | { type: 'CREATE_SECTION'; section: ArrangerSection; syncMarkers?: boolean }
  | { type: 'UPDATE_SECTION'; sectionId: string; patch: Partial<Omit<ArrangerSection, 'id'>>; syncMarkers?: boolean }
  | { type: 'DELETE_SECTION'; sectionId: string; syncMarkers?: boolean }
  | { type: 'SET_SECTION_LOCK'; sectionId: string; locked: boolean }
  | { type: 'ADD_SECTION_TAKES'; sectionId: string; takes: SectionTake[]; activeTakeId?: string }
  | { type: 'SELECT_SECTION_TAKE'; sectionId: string; takeId: string }
  | { type: 'SYNC_MARKERS_FROM_SECTIONS' }
  | { type: 'INPAINT_CLIP_REGION'; clipId: string; mask: InpaintingMask; newNotes: MidiNote[] }
  | { type: 'CREATE_AUTOMATION_LANE'; lane: AutomationLane }
  | { type: 'SET_AUTOMATION_POINTS'; laneId: string; points: AutomationPoint[]; bypassed?: boolean }
  | { type: 'CLEAR_AUTOMATION_LANE'; laneId: string; removeLane?: boolean }
  | { type: 'SET_REFERENCE_PROFILE'; profile: ReferenceAudioProfile | null };
