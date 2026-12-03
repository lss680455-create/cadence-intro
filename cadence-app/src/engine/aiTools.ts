import type { AiToolDefinition, MacroControlValues, MixingDiagnosticIssue } from '../types/agent';
import type { DawCommand } from '../types/commands';
import type {
  ArrangerSection,
  AutomationCurveType,
  AutomationLane,
  AutomationPoint,
  CcNumber,
  ChordEvent,
  InpaintingMask,
  MidiClip,
  MidiNote,
  NoteRoot,
  Project,
  ScaleType,
  SectionStatus,
  SectionTake,
  SectionType,
  SoundLibraryItem,
  TransitionType,
} from '../types/daw';
import { FX_CHAIN_PRESETS, FX_LIBRARY } from '../data/fxLibrary';
import { INITIAL_SOUND_LIBRARY } from '../data/soundLibrary';
import { nextId } from '../data/demoProject';
import {
  detectChordLabel,
  getQuarterBeatsPerBar,
  getScaleNoteSet,
  isInScale,
  midiToNoteName,
  noteNameToMidi,
  NOTE_NAMES,
} from '../utils/musicTheory';
import { resolvePluginFallback } from './guardrails';
import { applyMacrosToProject, DEFAULT_MACRO_VALUES } from './macroProcessor';
import {
  CHARACTER_WORD_CUES,
  DRUM_FEEL_PROFILES,
  MOOD_CUES,
  STYLE_MAP_ENTRIES,
  SURGE_CURATED_ROLES,
  drawInspirationWords,
  resolveStyleEntry,
} from '../data/musicSkillKnowledge';
import { generateBassGrooveNotes, generateGrooveDrumNotes, type BassFigureType } from './musicSkillBlocks';
import {
  applyExpressivePerformance,
  inferExpressionRole,
  type ExpressionRole,
} from './musicSkillExpression';
import { reviewCompositionScore } from './musicSkillReview';
import { collectAgainstPitchesByBar, voiceLeadProgression } from './musicSkillVoicing';

export const AI_TOOL_REGISTRY: AiToolDefinition[] = [
  {
    name: 'get_project_overview',
    category: 'Project & Transport',
    description: 'Inspect project BPM, time signature, key/scale, chord track, markers, tracks, and clip bounds.',
    mutating: false,
    paramsSchema: {},
  },
  {
    name: 'set_tempo',
    category: 'Project & Transport',
    description: 'Set project tempo in BPM (30-260).',
    mutating: true,
    paramsSchema: { bpm: 'number' },
  },
  {
    name: 'set_project_name',
    category: 'Project & Transport',
    description: 'Rename the current DAW project.',
    mutating: true,
    paramsSchema: { name: 'string' },
  },
  {
    name: 'resize_project',
    category: 'Project & Transport',
    description: 'Resize total timeline length in bars (4-999).',
    mutating: true,
    paramsSchema: { totalBars: 'number' },
  },
  {
    name: 'set_time_signature',
    category: 'Project & Transport',
    description: 'Update global time signature (e.g. 4/4, 3/4, 6/8, 5/4, 7/8).',
    mutating: true,
    paramsSchema: { numerator: 'number', denominator: 'number' },
  },
  {
    name: 'set_key_scale',
    category: 'Project & Transport',
    description: 'Update global root note and scale.',
    mutating: true,
    paramsSchema: { keyRoot: 'NoteRoot', scale: 'ScaleType' },
  },
  {
    name: 'set_loop_range',
    category: 'Project & Transport',
    description: 'Enable/disable loop and set bar range [startBar, endBar].',
    mutating: true,
    paramsSchema: { enabled: 'boolean', startBar: 'number', endBar: 'number' },
  },
  {
    name: 'set_section_markers',
    category: 'Project & Transport',
    description: 'Add a section marker (Intro, Verse, Chorus, Bridge, Outro) at a bar.',
    mutating: true,
    paramsSchema: { bar: 'number', label: 'string' },
  },
  {
    name: 'remove_section_marker',
    category: 'Project & Transport',
    description: 'Remove an existing section marker by ID.',
    mutating: true,
    paramsSchema: { markerId: 'string' },
  },
  {
    name: 'set_chord_track',
    category: 'Harmony & Analysis',
    description: 'Set or update the global bar-by-bar Chord Track.',
    mutating: true,
    paramsSchema: { chords: 'Array<{ bar: number, symbol: string }>' },
  },
  {
    name: 'list_tracks',
    category: 'Tracks & Mixer',
    description: 'List all tracks (including lock status, instruments, FX chains, volume, pan, sends).',
    mutating: false,
    paramsSchema: {},
  },
  {
    name: 'create_track',
    category: 'Tracks & Mixer',
    description: 'Create a new MIDI or Drum track and assign an initial sound.',
    mutating: true,
    paramsSchema: { name: 'string', trackType: '"midi" | "drums"', instrumentId: 'string' },
  },
  {
    name: 'duplicate_track',
    category: 'Tracks & Mixer',
    description: 'Duplicate an existing track along with its instrument, FX chain, and clips.',
    mutating: true,
    paramsSchema: { trackId: 'string' },
  },
  {
    name: 'delete_track',
    category: 'Tracks & Mixer',
    description: 'Delete a track and its clips (if unlocked).',
    mutating: true,
    paramsSchema: { trackId: 'string' },
  },
  {
    name: 'rename_track',
    category: 'Tracks & Mixer',
    description: 'Rename an existing track.',
    mutating: true,
    paramsSchema: { trackId: 'string', name: 'string' },
  },
  {
    name: 'reorder_track',
    category: 'Tracks & Mixer',
    description: 'Reorder a track up/down or to an explicit 0-based targetIndex.',
    mutating: true,
    paramsSchema: { trackId: 'string', direction: '"up" | "down"?', targetIndex: 'number?' },
  },
  {
    name: 'set_track_lock',
    category: 'Tracks & Mixer',
    description: 'Lock or unlock a track to protect it from unintended AI edits.',
    mutating: true,
    paramsSchema: { trackId: 'string', locked: 'boolean' },
  },
  {
    name: 'set_track_color',
    category: 'Tracks & Mixer',
    description: 'Set a track header/clip hex color.',
    mutating: true,
    paramsSchema: { trackId: 'string', color: 'string' },
  },
  {
    name: 'clear_all_solo',
    category: 'Tracks & Mixer',
    description: 'Clear solo state across all tracks.',
    mutating: true,
    paramsSchema: {},
  },
  {
    name: 'clear_all_mute',
    category: 'Tracks & Mixer',
    description: 'Clear mute state across all tracks and return buses.',
    mutating: true,
    paramsSchema: {},
  },
  {
    name: 'exclusive_solo_track',
    category: 'Tracks & Mixer',
    description: 'Solo only the specified track while un-soloing all others.',
    mutating: true,
    paramsSchema: { trackId: 'string' },
  },
  {
    name: 'set_track_mix',
    category: 'Tracks & Mixer',
    description: 'Update track volumeDb, pan, mute, solo, sendReverb, or sendDelay.',
    mutating: true,
    paramsSchema: {
      trackId: 'string',
      volumeDb: 'number?',
      pan: 'number?',
      mute: 'boolean?',
      solo: 'boolean?',
      sendReverb: 'number?',
      sendDelay: 'number?',
    },
  },
  {
    name: 'set_return_mix',
    category: 'Tracks & Mixer',
    description: 'Update Return bus volume, pan, or mute.',
    mutating: true,
    paramsSchema: { returnId: 'string', volumeDb: 'number?', pan: 'number?', mute: 'boolean?' },
  },
  {
    name: 'set_master_mix',
    category: 'Tracks & Mixer',
    description: 'Update Master bus volumeDb or Mono sum check toggle.',
    mutating: true,
    paramsSchema: { volumeDb: 'number?', mono: 'boolean?' },
  },
  {
    name: 'create_clip',
    category: 'Clips',
    description: 'Create a MIDI clip on a track (supports fractional startBar/lengthBars for beat-level pickup/fills).',
    mutating: true,
    paramsSchema: { trackId: 'string', name: 'string', startBar: 'number', lengthBars: 'number' },
  },
  {
    name: 'move_resize_clip',
    category: 'Clips',
    description: 'Update clip startBar, lengthBars (fractional supported), name, muted, loopLengthBars (null to clear), or transposeSemitones.',
    mutating: true,
    paramsSchema: {
      clipId: 'string',
      startBar: 'number?',
      lengthBars: 'number?',
      name: 'string?',
      muted: 'boolean?',
      loopLengthBars: 'number | null?',
      transposeSemitones: 'number?',
    },
  },
  {
    name: 'move_clip_to_track',
    category: 'Clips',
    description: 'Move a clip onto another track (optionally at a new bar position).',
    mutating: true,
    paramsSchema: { clipId: 'string', targetTrackId: 'string', startBar: 'number?' },
  },
  {
    name: 'duplicate_clip',
    category: 'Clips',
    description:
      'Duplicate an existing clip onto targetStartBar (fractional supported) or auto-place into the next free non-overlapping slot on the track when omitted.',
    mutating: true,
    paramsSchema: { clipId: 'string', targetStartBar: 'number?' },
  },
  {
    name: 'split_clip',
    category: 'Clips',
    description: 'Split a clip at a fractional bar (splitBar) or relative beat offset (splitBeat), preserving notes and CC events.',
    mutating: true,
    paramsSchema: { clipId: 'string', splitBar: 'number?', splitBeat: 'number?' },
  },
  {
    name: 'join_clips',
    category: 'Clips',
    description: 'Join multiple clips on the same track into one contiguous clip.',
    mutating: true,
    paramsSchema: { clipIds: 'string[]' },
  },
  {
    name: 'delete_clip',
    category: 'Clips',
    description: 'Delete a clip from its track.',
    mutating: true,
    paramsSchema: { clipId: 'string' },
  },
  {
    name: 'read_notes',
    category: 'MIDI Notes & CC',
    description: 'Read MIDI notes inside a clip in music-friendly notation.',
    mutating: false,
    paramsSchema: { clipId: 'string' },
  },
  {
    name: 'insert_notes',
    category: 'MIDI Notes & CC',
    description: 'Insert MIDI notes into a clip using note names or MIDI numbers.',
    mutating: true,
    paramsSchema: { clipId: 'string', notes: 'Array<{ note: string | number, startBeat: number, durationBeats: number, velocity?: number }>' },
  },
  {
    name: 'update_notes',
    category: 'MIDI Notes & CC',
    description: 'Modify pitch, timing, duration, velocity, or mute state of existing notes.',
    mutating: true,
    paramsSchema: { clipId: 'string', updates: 'Array<{ id: string, pitch?, startBeat?, durationBeats?, velocity?, muted? }>' },
  },
  {
    name: 'split_note',
    category: 'MIDI Notes & CC',
    description: 'Split a MIDI note at a specific beat offset inside a clip.',
    mutating: true,
    paramsSchema: { clipId: 'string', noteId: 'string', splitBeat: 'number' },
  },
  {
    name: 'glue_notes',
    category: 'MIDI Notes & CC',
    description: 'Glue multiple notes of the same pitch into one continuous note.',
    mutating: true,
    paramsSchema: { clipId: 'string', noteIds: 'string[]' },
  },
  {
    name: 'mute_notes',
    category: 'MIDI Notes & CC',
    description: 'Mute or unmute specified MIDI notes inside a clip.',
    mutating: true,
    paramsSchema: { clipId: 'string', noteIds: 'string[]', muted: 'boolean' },
  },
  {
    name: 'delete_notes',
    category: 'MIDI Notes & CC',
    description: 'Remove specified notes by ID from a clip.',
    mutating: true,
    paramsSchema: { clipId: 'string', noteIds: 'string[]' },
  },
  {
    name: 'transform_notes',
    category: 'MIDI Notes & CC',
    description: 'Batch quantize (with grid, swing & 0..1 strength amount), humanize, transpose, legato, or strum notes.',
    mutating: true,
    paramsSchema: {
      clipId: 'string',
      noteIds: 'string[]?',
      transform: '"quantize" | "humanize" | "transpose" | "legato" | "strum"',
      semitones: 'number?',
      gridBeats: 'number?',
      swingPercent: 'number?',
      amount: 'number?',
    },
  },
  {
    name: 'set_cc_curve',
    category: 'MIDI Notes & CC',
    description: 'Write Pitch Bend (-1), Sustain (64), Expr (11), Mod (1), Cutoff (74), or Volume (7) points.',
    mutating: true,
    paramsSchema: { clipId: 'string', cc: '-1 | 64 | 11 | 1 | 74 | 7', events: 'Array<{ beat: number, value: number }>' },
  },
  {
    name: 'write_chord_progression',
    category: 'Harmony & Analysis',
    description: 'Generate voiced chords across a clip aligned to the project key.',
    mutating: true,
    paramsSchema: { clipId: 'string', chords: 'string[]' },
  },
  {
    name: 'write_drum_pattern',
    category: 'Harmony & Analysis',
    description: 'Write or embellish a drum pattern (kick, snare, hats, fills).',
    mutating: true,
    paramsSchema: { clipId: 'string', style: '"boom_bap" | "syncopated" | "chorus_fill"' },
  },
  {
    name: 'analyze_harmony',
    category: 'Harmony & Analysis',
    description: 'Detect per-bar chord symbols, note density, and key adherence.',
    mutating: false,
    paramsSchema: { clipId: 'string?' },
  },
  {
    name: 'inspect_midi_issues',
    category: 'Harmony & Analysis',
    description: 'Check for out-of-scale notes and duplicate overlaps.',
    mutating: false,
    paramsSchema: {},
  },
  {
    name: 'search_instruments',
    category: 'Sound Library',
    description: 'Semantic search across Built-in, SF2, SFZ, Surge XT, and Sample libraries.',
    mutating: false,
    paramsSchema: { query: 'string' },
  },
  {
    name: 'assign_instrument',
    category: 'Sound Library',
    description: 'Load a sound from the Sound Library onto a track.',
    mutating: true,
    paramsSchema: { trackId: 'string', instrumentId: 'string' },
  },
  {
    name: 'set_track_preset',
    category: 'Sound Library',
    description: 'Select an SF2/SF3 SoundFont Bank & Program preset on a track.',
    mutating: true,
    paramsSchema: { trackId: 'string', bank: 'number', program: 'number' },
  },
  {
    name: 'set_instrument_macro',
    category: 'Sound Library',
    description: 'Adjust an instrument macro parameter.',
    mutating: true,
    paramsSchema: { trackId: 'string', macroId: 'string', value: 'number' },
  },
  {
    name: 'search_effects',
    category: 'Effects & Chain',
    description: 'List available DSP effects and Track FX Chain presets.',
    mutating: false,
    paramsSchema: { query: 'string?' },
  },
  {
    name: 'add_fx_to_track',
    category: 'Effects & Chain',
    description: 'Append an effect unit to a track.',
    mutating: true,
    paramsSchema: { trackId: 'string', fxTypeId: 'string', presetName: 'string?' },
  },
  {
    name: 'set_track_fx_param',
    category: 'Effects & Chain',
    description: 'Set a specific DSP parameter value on a track FX unit.',
    mutating: true,
    paramsSchema: { trackId: 'string', fxInstanceId: 'string', paramId: 'string', value: 'number' },
  },
  {
    name: 'set_track_fx_mix',
    category: 'Effects & Chain',
    description: 'Adjust Dry/Wet mix (0-100) on a track FX unit.',
    mutating: true,
    paramsSchema: { trackId: 'string', fxInstanceId: 'string', mix: 'number' },
  },
  {
    name: 'toggle_track_fx_bypass',
    category: 'Effects & Chain',
    description: 'Bypass or enable a track FX unit.',
    mutating: true,
    paramsSchema: { trackId: 'string', fxInstanceId: 'string' },
  },
  {
    name: 'remove_track_fx',
    category: 'Effects & Chain',
    description: 'Remove an effect unit from a track FX chain.',
    mutating: true,
    paramsSchema: { trackId: 'string', fxInstanceId: 'string' },
  },
  {
    name: 'reorder_track_fx',
    category: 'Effects & Chain',
    description: 'Move an effect unit left/right or to an explicit 0-based targetIndex in the signal chain.',
    mutating: true,
    paramsSchema: { trackId: 'string', fxInstanceId: 'string', direction: '"left" | "right"?', targetIndex: 'number?' },
  },
  {
    name: 'set_fx_sidechain',
    category: 'Effects & Chain',
    description: 'Route another track as the sidechain trigger for a Compressor.',
    mutating: true,
    paramsSchema: { trackId: 'string', fxInstanceId: 'string', sourceTrackId: 'string | null' },
  },
  {
    name: 'apply_fx_chain_preset',
    category: 'Effects & Chain',
    description: 'Apply a curated multi-effect chain preset onto a track.',
    mutating: true,
    paramsSchema: { trackId: 'string', chainPresetId: 'string' },
  },
  {
    name: 'add_master_fx',
    category: 'Effects & Chain',
    description: 'Append an effect unit onto the Master bus chain.',
    mutating: true,
    paramsSchema: { fxTypeId: 'string', presetName: 'string?' },
  },
  {
    name: 'create_checkpoint',
    category: 'Checkpoints & I/O',
    description: 'Snapshot the current project state before major edits.',
    mutating: true,
    paramsSchema: { label: 'string' },
  },
  // Phase 3: Arranger & Structure (6)
  {
    name: 'create_section',
    category: 'Arranger & Structure',
    description: 'Create an ArrangerSection block (Intro, Verse, Pre-Chorus, Build-up, Chorus, Drop, Breakdown, Bridge, Outro, Custom).',
    mutating: true,
    paramsSchema: {
      type: 'SectionType',
      label: 'string?',
      startBar: 'number',
      lengthBars: 'number',
      status: '"placeholder" | "generated" | "locked"?',
      energyCurve: 'number[]?',
      activeTrackIds: 'string[]?',
      chordHint: 'string[]?',
      prompt: 'string?',
      transitionOutType: 'TransitionType?',
      syncMarkers: 'boolean?',
    },
  },
  {
    name: 'update_section',
    category: 'Arranger & Structure',
    description: 'Update an unlocked ArrangerSection bounds, energyCurve, activeTrackIds, chordHint, prompt, or transitionOut.',
    mutating: true,
    paramsSchema: {
      sectionId: 'string',
      type: 'SectionType?',
      label: 'string?',
      startBar: 'number?',
      lengthBars: 'number?',
      energyCurve: 'number[]?',
      activeTrackIds: 'string[]?',
      chordHint: 'string[]?',
      prompt: 'string?',
      transitionOutType: 'TransitionType?',
      transitionOutBars: 'number?',
      syncMarkers: 'boolean?',
    },
  },
  {
    name: 'delete_section',
    category: 'Arranger & Structure',
    description: 'Delete an unlocked ArrangerSection block from the structure canvas.',
    mutating: true,
    paramsSchema: { sectionId: 'string', syncMarkers: 'boolean?' },
  },
  {
    name: 'set_section_lock',
    category: 'Arranger & Structure',
    description: 'Lock or unlock an ArrangerSection anchor block to protect it and guide adjacent infilling.',
    mutating: true,
    paramsSchema: { sectionId: 'string', locked: 'boolean' },
  },
  {
    name: 'select_section_take',
    category: 'Arranger & Structure',
    description: 'Apply a specific SectionTake (v1/v2/v3) into the section timeline clips and FX.',
    mutating: true,
    paramsSchema: { sectionId: 'string', takeId: 'string' },
  },
  {
    name: 'generate_section_takes',
    category: 'Arranger & Structure',
    description: 'Generate 3 A/B/C SectionTake variations for an ArrangerSection respecting adjacent locked anchors, energyCurve, and activeTrackIds.',
    mutating: true,
    paramsSchema: {
      sectionId: 'string',
      prompt: 'string?',
      applyFirstTake: 'boolean?',
    },
  },
  // Phase 3: Voice-Level Inpainting & Macro (2)
  {
    name: 'inpaint_clip_region',
    category: 'MIDI Notes & CC',
    description: 'Regenerate unlocked voices in a clip bar range while strictly preserving lockedPitches and lockedNoteIds.',
    mutating: true,
    paramsSchema: {
      clipId: 'string',
      startBar: 'number',
      endBarInclusive: 'number',
      lockedPitches: 'number[]?',
      lockedNoteIds: 'string[]?',
      preserveChordTone: 'boolean?',
      style: '"tight" | "dense" | "syncopated" | "sparse"?',
    },
  },
  {
    name: 'apply_macro_adjustments',
    category: 'Automation & Mixing',
    description: 'Commit deterministic 4-macro transformations (rhythmDensity, swingPercent, brightness, fxWetMix) across project or scope.',
    mutating: true,
    paramsSchema: {
      rhythmDensity: 'number?',
      swingPercent: 'number?',
      brightness: 'number?',
      fxWetMix: 'number?',
      trackIds: 'string[]?',
      barRange: '[number, number]?',
    },
  },
  // Phase 3: Automation Lanes (3)
  {
    name: 'create_automation_lane',
    category: 'Automation & Mixing',
    description: 'Create an AutomationLane for track/return/master volume, pan, sendReverb, sendDelay, or FX parameter sweeps.',
    mutating: true,
    paramsSchema: {
      targetType: '"track" | "return" | "master"',
      targetBusId: 'string',
      fxInstanceId: 'string',
      paramId: 'string',
      points: 'Array<{ beat: number, value: number, curve?: "linear" | "exp" | "step" }>?',
    },
  },
  {
    name: 'set_automation_points',
    category: 'Automation & Mixing',
    description: 'Write or replace normalized (0..1) time-envelope points on an AutomationLane.',
    mutating: true,
    paramsSchema: {
      laneId: 'string',
      points: 'Array<{ beat: number, value: number, curve?: "linear" | "exp" | "step" }>',
      bypassed: 'boolean?',
    },
  },
  {
    name: 'clear_automation_lane',
    category: 'Automation & Mixing',
    description: 'Clear points from an AutomationLane or remove the lane completely.',
    mutating: true,
    paramsSchema: { laneId: 'string', removeLane: 'boolean?' },
  },
  // Phase 3: Mix Diagnostics & Plugin Fallback (2)
  {
    name: 'run_mix_diagnostics',
    category: 'Automation & Mixing',
    description: 'Scan tracks for low-end masking conflicts, missing HPF/sidechain, gain staging headroom, and stereo/dynamics issues.',
    mutating: false,
    paramsSchema: { barRange: '[number, number]?' },
  },
  {
    name: 'resolve_plugin_fallback',
    category: 'Effects & Chain',
    description: 'Map a requested third-party plugin or synth name to the closest Cadence built-in DSP FX or local SF2/Surge XT preset.',
    mutating: false,
    paramsSchema: { requestedName: 'string' },
  },
  // Music-Skill Compositional & Production Intelligence (6)
  {
    name: 'set_production_brief',
    category: 'Project & Transport',
    description: 'Set project style map ID (e.g. beats/lo-fi, jpop/city-pop, game/town, electronic/synthwave), mood, creative brief, or draw 12 inspiration words (music-skill workflow).',
    mutating: true,
    paramsSchema: {
      styleId: 'string?',
      mood: 'string?',
      brief: 'string?',
      drawWords: 'boolean?',
      associationWords: 'string[]?',
      associationNote: 'string?',
      seed: 'number?',
    },
  },
  {
    name: 'get_style_guidance',
    category: 'Harmony & Analysis',
    description: 'Look up music-skill style map constraints, tempo range, target spectral slope/LUFS, mood cues, character cues, and Surge XT role presets.',
    mutating: false,
    paramsSchema: { styleId: 'string?', mood: 'string?' },
  },
  {
    name: 'voice_lead_progression',
    category: 'MIDI Notes & CC',
    description: 'Write a smooth DP voice-led chord progression obeying Hoffmann low interval limits and avoiding minor 2nd/9th clashes against existing bass/lead tracks.',
    mutating: true,
    paramsSchema: {
      clipId: 'string',
      chords: 'string[]',
      voices: 'number?',
      lowMidi: 'number?',
      highMidi: 'number?',
      avoidParallels: 'boolean?',
      replaceExisting: 'boolean?',
    },
  },
  {
    name: 'apply_expressive_performance',
    category: 'MIDI Notes & CC',
    description: 'Apply player-like timing (Vorberg-Wing phase correction), 1/f dynamics, KTH phrase arch, top-note lead or guitar strum, and optional CC11 swell to a clip.',
    mutating: true,
    paramsSchema: {
      clipId: 'string',
      role: '"melody" | "countermelody" | "harmony" | "texture" | "rhythm" | "bass" | "drums" | "accent"?',
      amount: 'number?',
      strumMs: 'number?',
      addExpressionCc11: 'boolean?',
    },
  },
  {
    name: 'generate_groove_block',
    category: 'MIDI Notes & CC',
    description: 'Generate Groove MIDI Dataset drum groove (hiphop/funk/jazz/rock/dance/latin/soul) or chord-synced bassline (root_fifth/octaves/funk/bossa/walking/kick_sync) into a clip.',
    mutating: true,
    paramsSchema: {
      clipId: 'string',
      kind: '"drums" | "bass"',
      feel: 'string?',
      bassFigure: 'string?',
      chords: 'string[]?',
      complexity: 'number?',
      intensity: 'number?',
      replaceExisting: 'boolean?',
    },
  },
  {
    name: 'review_composition_score',
    category: 'Harmony & Analysis',
    description: 'Run music-skill musicological score review: cross-part m2/m9 clashes, Hoffmann low interval limits, parallel 5ths/8ves, block stiffness, melody dynamics, and arrival contrast.',
    mutating: false,
    paramsSchema: { styleId: 'string?' },
  },
];

export interface AiToolExecutionResult {
  commands: DawCommand[];
  summary: string;
  data?: unknown;
  blockedByLock?: boolean;
}

function isTrackLocked(project: Project, trackId?: string): string | null {
  if (!trackId) return null;
  const tr = project.tracks.find((t) => t.id === trackId);
  return tr?.locked ? tr.name : null;
}

function isClipTrackLocked(project: Project, clipId?: string): string | null {
  if (!clipId) return null;
  const clip = project.clips.find((c) => c.id === clipId);
  return clip ? isTrackLocked(project, clip.trackId) : null;
}

const ROOT_PC_MAP: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

function parseRootPitchClass(token: string): number | null {
  const m = /^([A-Ga-g])([#b]?)$/.exec(token.trim());
  if (!m) return null;
  const base = ROOT_PC_MAP[m[1].toUpperCase()];
  if (base === undefined) return null;
  const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  return ((base + acc) % 12 + 12) % 12;
}

/** Parses a chord symbol (e.g. "Cm9", "Abmaj7", "G7", "F#m7b5", "C/E") into sorted MIDI pitches. */
function chordSymbolToMidiVoicing(symbol: string): number[] {
  const cleaned = symbol.trim();
  if (!cleaned) return [];

  const [chordPart, slashBass] = cleaned.split('/');
  const match = /^([A-Ga-g])([#b]?)(.*)$/.exec(chordPart.trim());
  if (!match) return [];

  const rootPc = parseRootPitchClass(`${match[1]}${match[2]}`);
  if (rootPc === null) return [];
  const q = match[3].trim();
  const qLower = q.toLowerCase();

  let intervals: number[];
  if (qLower === '' || qLower === 'maj') {
    intervals = [0, 4, 7];
  } else if (q === 'M9' || qLower === 'maj9' || q === 'Δ9') {
    intervals = [0, 4, 7, 11, 14];
  } else if (q === 'M7' || qLower === 'maj7' || q === 'Δ7' || q === 'Δ') {
    intervals = [0, 4, 7, 11];
  } else if (qLower === '6/9' || qLower === '69') {
    intervals = [0, 4, 7, 9, 14];
  } else if (qLower === '6' || qLower === 'maj6') {
    intervals = [0, 4, 7, 9];
  } else if (qLower === 'm(maj7)' || qLower === 'mmaj7' || qLower === 'minmaj7') {
    intervals = [0, 3, 7, 11];
  } else if (qLower === 'm7b5' || qLower === 'min7b5' || qLower === 'ø7' || qLower === 'ø') {
    intervals = [0, 3, 6, 10];
  } else if (qLower === 'm11' || qLower === 'min11' || q === '-11') {
    intervals = [0, 3, 7, 10, 14, 17];
  } else if (qLower === 'm9' || qLower === 'min9' || q === '-9') {
    intervals = [0, 3, 7, 10, 14];
  } else if (qLower === 'm7' || qLower === 'min7' || q === '-7') {
    intervals = [0, 3, 7, 10];
  } else if (qLower === 'm6' || qLower === 'min6') {
    intervals = [0, 3, 7, 9];
  } else if (qLower === 'madd9' || qLower === 'minadd9') {
    intervals = [0, 3, 7, 14];
  } else if (qLower === 'm' || qLower === 'min' || q === '-') {
    intervals = [0, 3, 7];
  } else if (qLower === 'dim7' || q === '°7') {
    intervals = [0, 3, 6, 9];
  } else if (qLower === 'dim' || q === '°') {
    intervals = [0, 3, 6];
  } else if (qLower === 'aug' || q === '+') {
    intervals = [0, 4, 8];
  } else if (qLower === '7sus4' || qLower === '7sus') {
    intervals = [0, 5, 7, 10];
  } else if (qLower === 'sus4' || qLower === 'sus') {
    intervals = [0, 5, 7];
  } else if (qLower === 'sus2') {
    intervals = [0, 2, 7];
  } else if (qLower === 'add9') {
    intervals = [0, 4, 7, 14];
  } else if (qLower === '13') {
    intervals = [0, 4, 7, 10, 14, 21];
  } else if (qLower === '11') {
    intervals = [0, 4, 7, 10, 14, 17];
  } else if (qLower === '9') {
    intervals = [0, 4, 7, 10, 14];
  } else if (qLower === '7') {
    intervals = [0, 4, 7, 10];
  } else if (qLower === '5') {
    intervals = [0, 7, 12];
  } else {
    intervals = [0, 4, 7];
  }

  const rootMidi = 48 + rootPc;
  const pitches = new Set<number>(intervals.map((iv) => Math.max(0, Math.min(127, rootMidi + iv))));

  if (slashBass) {
    const bassPc = parseRootPitchClass(slashBass);
    if (bassPc !== null) {
      let bassMidi = 48 + bassPc;
      if (bassMidi >= rootMidi) bassMidi -= 12;
      pitches.add(Math.max(0, Math.min(127, bassMidi)));
    }
  }

  return Array.from(pitches).sort((a, b) => a - b);
}

function buildSectionTakeClips(
  project: Project,
  sec: ArrangerSection,
  variantIndex: number,
  promptText: string,
): MidiClip[] {
  const beatsPerBar = getQuarterBeatsPerBar(project.meta.timeSignature);
  const scaleSet = getScaleNoteSet(project.meta.keyRoot, project.meta.scale);
  const rootPc = Math.max(0, NOTE_NAMES.indexOf(project.meta.keyRoot));
  const avgEnergy =
    sec.energyCurve.length > 0
      ? sec.energyCurve.reduce((a, b) => a + b, 0) / sec.energyCurve.length
      : 0.6;
  const activeSet = new Set(
    sec.activeTrackIds.length > 0 ? sec.activeTrackIds : project.tracks.map((t) => t.id),
  );

  // Bidirectional Infilling: inspect adjacent locked anchors for chord continuity
  const sortedSections = (project.sections ?? []).slice().sort((a, b) => a.startBar - b.startBar);
  const secIdx = sortedSections.findIndex((s) => s.id === sec.id);
  const prevLocked = secIdx > 0 && sortedSections[secIdx - 1]?.status === 'locked' ? sortedSections[secIdx - 1] : null;
  const nextLocked =
    secIdx >= 0 && secIdx < sortedSections.length - 1 && sortedSections[secIdx + 1]?.status === 'locked'
      ? sortedSections[secIdx + 1]
      : null;

  const fallbackChord = `${project.meta.keyRoot}${project.meta.scale === 'Minor' || project.meta.scale === 'Dorian' ? 'm9' : 'maj7'}`;
  const defaultBarChords = Array.from({ length: Math.max(1, Math.round(sec.lengthBars)) }, (_, barIdx) => {
    if (sec.chordHint && sec.chordHint[barIdx]) return sec.chordHint[barIdx];
    const absBar = sec.startBar + barIdx;
    const fromTrack = project.chordTrack.find((c) => c.bar === absBar)?.symbol;
    if (fromTrack) return fromTrack;
    if (barIdx === 0 && prevLocked?.chordHint?.length) {
      return prevLocked.chordHint[prevLocked.chordHint.length - 1];
    }
    if (barIdx === Math.max(1, Math.round(sec.lengthBars)) - 1 && nextLocked?.chordHint?.length) {
      return nextLocked.chordHint[0];
    }
    return fallbackChord;
  });

  const qLower = promptText.toLowerCase();
  const isLifted = variantIndex === 1 || qLower.includes('炸') || qLower.includes('lift') || sec.type === 'Chorus' || sec.type === 'Drop';
  const isSyncopated = variantIndex === 2 || qLower.includes('切分') || qLower.includes('fill') || qLower.includes('groove');

  const generatedClips: MidiClip[] = [];
  for (const track of project.tracks) {
    if (track.locked || !activeSet.has(track.id)) continue;

    const notes: MidiNote[] = [];
    const barCount = Math.max(1, Math.round(sec.lengthBars));
    for (let barIdx = 0; barIdx < barCount; barIdx += 1) {
      const barEnergy =
        sec.energyCurve[Math.min(sec.energyCurve.length - 1, Math.floor((barIdx / Math.max(1, barCount)) * sec.energyCurve.length))] ??
        avgEnergy;
      const velBase = Math.max(52, Math.min(118, Math.round(58 + barEnergy * 48 + variantIndex * 4)));
      const barOffset = barIdx * beatsPerBar;
      const chordSymbol = defaultBarChords[barIdx % defaultBarChords.length];
      const voicing = chordSymbolToMidiVoicing(chordSymbol);
      const rootMidi = voicing[0] ?? 48 + rootPc;

      if (track.type === 'drums') {
        notes.push({
          id: nextId('note'),
          pitch: 36,
          startBeat: barOffset,
          durationBeats: 0.35,
          velocity: Math.min(122, velBase + 12),
          salience: 'core',
        });
        if (beatsPerBar >= 2.5) {
          notes.push({
            id: nextId('note'),
            pitch: 36,
            startBeat: Number((barOffset + (isSyncopated ? 1.75 : 2.5)).toFixed(3)),
            durationBeats: 0.3,
            velocity: Math.max(60, velBase - 4),
            salience: 'guide',
          });
        }
        if (beatsPerBar >= 2) {
          notes.push({
            id: nextId('note'),
            pitch: 38,
            startBeat: barOffset + 1,
            durationBeats: 0.3,
            velocity: Math.min(118, velBase + 6),
            salience: 'core',
          });
        }
        if (beatsPerBar >= 4) {
          notes.push({
            id: nextId('note'),
            pitch: 38,
            startBeat: barOffset + 3,
            durationBeats: 0.3,
            velocity: Math.min(120, velBase + 8),
            salience: 'core',
          });
        }
        const hatStep = isSyncopated || barEnergy > 0.72 ? 0.25 : 0.5;
        for (let b = 0; b < beatsPerBar - 0.05; b += hatStep) {
          if (isSyncopated && Math.round(b * 4) % 4 === 2 && b > 1) continue;
          notes.push({
            id: nextId('note'),
            pitch: b >= beatsPerBar - 0.5 && barIdx === barCount - 1 ? 46 : 42,
            startBeat: Number((barOffset + b).toFixed(3)),
            durationBeats: 0.18,
            velocity: Math.round(b % 1 === 0 ? velBase * 0.85 : velBase * 0.58),
            salience: b % 0.5 === 0 ? 'guide' : 'ghost',
          });
        }
        // End-of-section transition drum fill
        if (
          barIdx === barCount - 1 &&
          (sec.transitionOut.type === 'drum_fill' || sec.transitionOut.type === 'drum_fill_and_sub_drop')
        ) {
          for (let f = 0; f < 4; f += 1) {
            notes.push({
              id: nextId('note'),
              pitch: f < 2 ? 38 : 47,
              startBeat: Number((barOffset + Math.max(0, beatsPerBar - 1) + f * 0.25).toFixed(3)),
              durationBeats: 0.2,
              velocity: Math.min(122, 68 + f * 12),
              salience: 'fill',
            });
          }
        }
      } else if (track.name.toLowerCase().includes('bass') || track.instrumentId.includes('bass') || track.instrumentId.includes('sub')) {
        const bassRoot = rootMidi >= 43 ? rootMidi - 12 : rootMidi;
        notes.push({
          id: nextId('note'),
          pitch: Math.max(28, bassRoot),
          startBeat: barOffset,
          durationBeats: isLifted ? 1.25 : 1.75,
          velocity: Math.min(115, velBase + 8),
          salience: 'core',
        });
        if (beatsPerBar >= 3) {
          notes.push({
            id: nextId('note'),
            pitch: Math.max(28, bassRoot + (isSyncopated ? 7 : 0)),
            startBeat: Number((barOffset + (isSyncopated ? 2.25 : 2.0)).toFixed(3)),
            durationBeats: Math.max(0.5, beatsPerBar - 2.25),
            velocity: Math.max(60, velBase - 4),
            salience: 'guide',
          });
        }
      } else if (track.name.toLowerCase().includes('pluck') || track.name.toLowerCase().includes('lead') || track.instrumentId.includes('pluck')) {
        const topPitches = voicing.map((p) => (p < 60 ? p + 12 : p));
        const steps = isSyncopated ? [0.5, 1.25, 2.0, 2.75, 3.5] : [0, 1.5, 2.5, 3.25];
        steps.forEach((stepBeat, sIdx) => {
          if (stepBeat >= beatsPerBar - 0.1) return;
          const p = topPitches[(barIdx + sIdx + variantIndex) % Math.max(1, topPitches.length)] ?? 72;
          const safePitch = scaleSet.has(((p % 12) + 12) % 12) ? p : p + 1;
          notes.push({
            id: nextId('note'),
            pitch: Math.max(48, Math.min(96, safePitch)),
            startBeat: Number((barOffset + stepBeat).toFixed(3)),
            durationBeats: isLifted ? 0.65 : 0.45,
            velocity: Math.max(54, velBase - (sIdx % 2) * 8),
            salience: sIdx === 0 ? 'core' : 'guide',
          });
        });
      } else {
        // Keys / Pad chordal bed
        const octaveShift = isLifted ? 12 : 0;
        const chordHits = isSyncopated ? [0, 2.25] : [0];
        chordHits.forEach((hitOffset, hitIdx) => {
          if (hitOffset >= beatsPerBar - 0.25) return;
          const dur = hitIdx === 0 && chordHits.length > 1 ? 1.85 : Math.max(0.5, beatsPerBar - hitOffset - 0.2);
          voicing.forEach((p, vIdx) => {
            notes.push({
              id: nextId('note'),
              pitch: Math.max(36, Math.min(96, p + (vIdx > 0 ? octaveShift : 0))),
              startBeat: Number((barOffset + hitOffset + vIdx * 0.02).toFixed(3)),
              durationBeats: Number(dur.toFixed(3)),
              velocity: Math.max(52, velBase - (vIdx === 0 ? 0 : 6)),
              salience: vIdx === 0 ? 'core' : 'guide',
            });
          });
        });
      }
    }

    generatedClips.push({
      id: nextId('clip'),
      trackId: track.id,
      name: `${sec.label} · ${track.name.split(' ')[0]}`,
      startBar: sec.startBar,
      lengthBars: sec.lengthBars,
      muted: false,
      notes,
      ccEvents: [],
    });
  }

  return generatedClips;
}

export function runHeuristicMixDiagnostics(project: Project): MixingDiagnosticIssue[] {
  const issues: MixingDiagnosticIssue[] = [];
  const totalBars = Math.max(1, project.meta.totalBars);

  const bassTracks = project.tracks.filter(
    (t) => !t.mute && (t.name.toLowerCase().includes('bass') || t.instrumentId.includes('bass') || t.instrumentId.includes('sub')),
  );
  const drumTracks = project.tracks.filter((t) => !t.mute && t.type === 'drums');
  const keysTracks = project.tracks.filter(
    (t) => !t.mute && t.type === 'midi' && !bassTracks.some((b) => b.id === t.id),
  );

  // 1. Low-end masking between Bass and Drums (missing sidechain)
  if (bassTracks.length > 0 && drumTracks.length > 0) {
    for (const bass of bassTracks) {
      const hasSidechain = bass.fxChain.some(
        (fx) => fx.fxTypeId === 'fx_comp' && !fx.bypassed && Boolean(fx.sidechainSourceTrackId),
      );
      if (!hasSidechain) {
        issues.push({
          id: nextId('diag'),
          severity: 'warning',
          category: 'masking',
          title: `60–110Hz 低频掩蔽风险：${drumTracks[0].name} vs ${bass.name}`,
          detail: `${bass.name} 未挂载由鼓组触发的侧链压缩（Sidechain Ducking），底鼓瞬态易与 Sub Bass 能量叠加。`,
          affectedTrackIds: [bass.id, drumTracks[0].id],
          barRange: [1, totalBars],
          suggestedTools: [
            {
              name: 'add_fx_to_track',
              args: { trackId: bass.id, fxTypeId: 'fx_comp', presetName: 'Tight Bass Hold' },
            },
          ],
        });
      }
    }
  }

  // 2. Keys / Plucks low-mid mud (no HPF >= 60Hz)
  for (const keys of keysTracks) {
    const eq = keys.fxChain.find((fx) => fx.fxTypeId === 'fx_eq' && !fx.bypassed);
    const hpfVal = eq?.params.find((p) => p.id === 'hpf')?.value ?? 20;
    const hasLowNotes = project.clips
      .filter((c) => c.trackId === keys.id && !c.muted)
      .some((c) => c.notes.some((n) => n.pitch < 55));
    if (hasLowNotes && hpfVal < 70) {
      issues.push({
        id: nextId('diag'),
        severity: 'warning',
        category: 'masking',
        title: `120–260Hz 中低频浑浊风险：${keys.name}`,
        detail: `${keys.name} 包含低于 G3 的低音区音符且低切（HPF=${hpfVal}Hz）偏低，可能挤压 Bass 与军鼓主体空间。`,
        affectedTrackIds: [keys.id],
        barRange: [1, totalBars],
        suggestedTools: eq
          ? [{ name: 'set_track_fx_param', args: { trackId: keys.id, fxInstanceId: eq.id, paramId: 'hpf', value: 115 } }]
          : [{ name: 'add_fx_to_track', args: { trackId: keys.id, fxTypeId: 'fx_eq', presetName: 'Clean Vocal / Keys' } }],
      });
    }
  }

  // 3. Hot gain staging / Master headroom
  for (const tr of project.tracks) {
    if (!tr.mute && tr.volumeDb > 1.5) {
      issues.push({
        id: nextId('diag'),
        severity: 'info',
        category: 'loudness',
        title: `轨道推子增益偏高：${tr.name} (${tr.volumeDb.toFixed(1)} dB)`,
        detail: `建议保留 2–4 dB 混音余量，防止后续效果器与总线限幅过载。`,
        affectedTrackIds: [tr.id],
        barRange: [1, totalBars],
        suggestedTools: [{ name: 'set_track_mix', args: { trackId: tr.id, volumeDb: -2.0 } }],
      });
    }
  }

  // 4. Music-skill score hygiene check (widespread lowpass + low-interval mud)
  const scoreReview = reviewCompositionScore(project);
  for (const f of scoreReview.findings) {
    if (f.ruleId === 'widespread_lowpass' || f.ruleId === 'low_intervals') {
      issues.push({
        id: nextId('diag'),
        severity: f.severity,
        category: 'masking',
        title: f.title,
        detail: `${f.detail}（${f.source}）`,
        affectedTrackIds: f.trackIds,
        barRange: [1, totalBars],
        suggestedTools: [],
      });
    }
  }

  if (issues.length === 0) {
    issues.push({
      id: nextId('diag'),
      severity: 'info',
      category: 'loudness',
      title: '当前工程频率与动态结构健康',
      detail: '未检测到明显低频冲突或推子过载；可在连接本地音频渲染后运行 Python STFT 深度体检。',
      affectedTrackIds: [],
      barRange: [1, totalBars],
      suggestedTools: [],
    });
  }

  return issues;
}

export function executeAiTool(
  project: Project,
  toolName: string,
  args: Record<string, unknown>,
  soundLibrary: SoundLibraryItem[] = INITIAL_SOUND_LIBRARY,
): AiToolExecutionResult {
  const def = AI_TOOL_REGISTRY.find((t) => t.name === toolName);
  if (def?.mutating && toolName !== 'set_track_lock' && toolName !== 'set_section_lock') {
    const resolvedTargetType =
      toolName === 'create_automation_lane' ? String(args.targetType ?? 'track') : String(args.targetType ?? '');
    const resolvedTargetBusId =
      toolName === 'create_automation_lane' && resolvedTargetType === 'track'
        ? String(args.targetBusId ?? project.tracks[0]?.id ?? '')
        : args.targetBusId
          ? String(args.targetBusId)
          : '';
    const laneTrackId = args.laneId
      ? (() => {
          const lane = (project.automationLanes ?? []).find((l) => l.id === String(args.laneId));
          return lane?.targetType === 'track' ? lane.targetBusId : undefined;
        })()
      : undefined;

    let lockedTrack =
      isTrackLocked(project, args.trackId ? String(args.trackId) : undefined) ??
      isTrackLocked(project, args.targetTrackId ? String(args.targetTrackId) : undefined) ??
      isTrackLocked(project, resolvedTargetType === 'track' && resolvedTargetBusId ? resolvedTargetBusId : undefined) ??
      isTrackLocked(project, laneTrackId) ??
      isClipTrackLocked(project, args.clipId ? String(args.clipId) : undefined);
    if (!lockedTrack && Array.isArray(args.clipIds)) {
      for (const cid of args.clipIds) {
        lockedTrack = isClipTrackLocked(project, String(cid));
        if (lockedTrack) break;
      }
    }
    if (lockedTrack) {
      return {
        commands: [],
        blockedByLock: true,
        summary: `Blocked: Track "${lockedTrack}" is locked for AI protection`,
      };
    }

    if (
      args.sectionId &&
      ['update_section', 'delete_section', 'generate_section_takes', 'select_section_take'].includes(toolName)
    ) {
      const sec = (project.sections ?? []).find((s) => s.id === String(args.sectionId));
      if (sec?.status === 'locked') {
        return {
          commands: [],
          blockedByLock: true,
          summary: `Blocked: Section "${sec.label}" is locked as an arrangement anchor`,
        };
      }
    }

    // Block clip/note mutations on clips that overlap a locked arrangement section
    const touchedClipIdList: string[] = [];
    if (args.clipId) touchedClipIdList.push(String(args.clipId));
    if (Array.isArray(args.clipIds)) {
      for (const cid of args.clipIds) touchedClipIdList.push(String(cid));
    }
    if (touchedClipIdList.length > 0 && (project.sections ?? []).some((s) => s.status === 'locked')) {
      for (const cid of touchedClipIdList) {
        const c = project.clips.find((cl) => cl.id === cid);
        if (!c) continue;
        const cEnd = c.startBar + c.lengthBars;
        const lockedSec = (project.sections ?? []).find(
          (s) =>
            s.status === 'locked' &&
            c.startBar < s.startBar + s.lengthBars - 0.001 &&
            cEnd > s.startBar + 0.001 &&
            (s.activeTrackIds.length === 0 || s.activeTrackIds.includes(c.trackId)),
        );
        if (lockedSec) {
          return {
            commands: [],
            blockedByLock: true,
            summary: `Blocked: Clip "${c.name}" overlaps locked section "${lockedSec.label}"`,
          };
        }
      }
    }
  }

  switch (toolName) {
    case 'get_project_overview':
      return {
        commands: [],
        summary: `${project.meta.name}: ${project.meta.bpm} BPM, ${project.meta.timeSignature[0]}/${project.meta.timeSignature[1]}, ${project.meta.keyRoot} ${project.meta.scale}, ${project.meta.totalBars} bars, ${project.tracks.length} tracks`,
        data: project.meta,
      };

    case 'set_tempo': {
      const bpm = Math.max(30, Math.min(260, Number(args.bpm ?? project.meta.bpm)));
      return {
        commands: [{ type: 'SET_PROJECT_META', patch: { bpm } }],
        summary: `Set tempo to ${bpm} BPM`,
      };
    }

    case 'set_project_name': {
      const name = String(args.name ?? '').trim() || project.meta.name;
      return {
        commands: [{ type: 'SET_PROJECT_META', patch: { name } }],
        summary: `Renamed project to "${name}"`,
      };
    }

    case 'resize_project': {
      const totalBars = Math.max(4, Math.min(999, Math.round(Number(args.totalBars ?? project.meta.totalBars))));
      return {
        commands: [{ type: 'RESIZE_PROJECT', totalBars }],
        summary: `Resized timeline to ${totalBars} bars`,
      };
    }

    case 'set_time_signature': {
      const num = Math.max(1, Math.min(16, Math.round(Number(args.numerator ?? project.meta.timeSignature[0]))));
      const denRaw = Math.round(Number(args.denominator ?? project.meta.timeSignature[1]));
      const den = denRaw === 8 ? 8 : 4;
      return {
        commands: [{ type: 'SET_PROJECT_META', patch: { timeSignature: [num, den] } }],
        summary: `Set time signature to ${num}/${den}`,
      };
    }

    case 'set_key_scale': {
      const keyRoot = (args.keyRoot as NoteRoot) ?? project.meta.keyRoot;
      const scale = (args.scale as ScaleType) ?? project.meta.scale;
      return {
        commands: [{ type: 'SET_KEY_SCALE', keyRoot, scale }],
        summary: `Set key to ${keyRoot} ${scale}`,
      };
    }

    case 'set_loop_range': {
      const enabled = args.enabled !== undefined ? Boolean(args.enabled) : project.loopEnabled;
      const start = Number(args.startBar ?? project.loopRange[0]);
      const end = Number(args.endBar ?? project.loopRange[1]);
      return {
        commands: [{ type: 'SET_LOOP', enabled, range: [start, end] }],
        summary: `Loop ${enabled ? 'enabled' : 'disabled'} (${start}–${end})`,
      };
    }

    case 'set_section_markers': {
      const bar = Math.max(1, Number(args.bar ?? 1));
      const label = String(args.label ?? 'Section');
      return {
        commands: [{ type: 'ADD_MARKER', marker: { id: nextId('mk'), bar, label, color: '#3b82f6' } }],
        summary: `Added marker "${label}" at Bar ${bar}`,
      };
    }

    case 'remove_section_marker': {
      const markerId = String(args.markerId);
      return {
        commands: [{ type: 'REMOVE_MARKER', markerId }],
        summary: `Removed section marker ${markerId}`,
      };
    }

    case 'set_chord_track': {
      const raw = (args.chords as Array<{ bar: number; symbol: string }>) ?? [];
      const chords: ChordEvent[] = raw.map((c) => ({ id: nextId('ch'), bar: c.bar, symbol: c.symbol }));
      return {
        commands: [{ type: 'SET_CHORD_TRACK', chords }],
        summary: `Updated Chord Track (${chords.length} chords)`,
      };
    }

    case 'list_tracks':
      return {
        commands: [],
        summary: project.tracks
          .map((t) => `${t.name}${t.locked ? ' [LOCKED]' : ''} (${t.fxChain.length} FX)`)
          .join(', '),
        data: project.tracks,
      };

    case 'create_track': {
      const id = nextId('trk');
      const name = String(args.name ?? 'New Track');
      const trackType = args.trackType === 'drums' ? 'drums' : 'midi';
      const instrumentId = String(args.instrumentId ?? (trackType === 'drums' ? 'inst_boom_bap_kit' : 'inst_rhodes_mk1'));
      return {
        commands: [{ type: 'CREATE_TRACK', track: { id, name, trackType, color: '#38bdf8', instrumentId } }],
        summary: `Created ${trackType} track "${name}"`,
        data: { trackId: id, name, trackType, instrumentId },
      };
    }

    case 'duplicate_track': {
      const trackId = String(args.trackId);
      return {
        commands: [{ type: 'DUPLICATE_TRACK', trackId, newTrackId: nextId('trk') }],
        summary: `Duplicated track ${trackId}`,
      };
    }

    case 'delete_track': {
      const trackId = String(args.trackId);
      return {
        commands: [{ type: 'DELETE_TRACK', trackId }],
        summary: `Deleted track ${trackId}`,
      };
    }

    case 'rename_track': {
      const trackId = String(args.trackId);
      const name = String(args.name ?? '').trim();
      return {
        commands: name ? [{ type: 'RENAME_TRACK', trackId, name }] : [],
        summary: name ? `Renamed track ${trackId} to "${name}"` : `Skipped empty track name`,
      };
    }

    case 'reorder_track': {
      const trackId = String(args.trackId);
      const targetIndex = typeof args.targetIndex === 'number' ? Math.round(args.targetIndex) : undefined;
      const direction = args.direction === 'up' ? 'up' : args.direction === 'down' ? 'down' : undefined;
      return {
        commands: [{ type: 'REORDER_TRACK', trackId, direction, targetIndex }],
        summary: `Reordered track ${trackId}`,
      };
    }

    case 'set_track_lock': {
      const trackId = String(args.trackId);
      const locked = Boolean(args.locked);
      return {
        commands: [{ type: 'SET_TRACK_LOCK', trackId, locked }],
        summary: `${locked ? 'Locked' : 'Unlocked'} track ${trackId}`,
      };
    }

    case 'set_track_color': {
      const trackId = String(args.trackId);
      const color = String(args.color ?? '#3b82f6');
      return {
        commands: [{ type: 'SET_TRACK_COLOR', trackId, color }],
        summary: `Updated track ${trackId} color to ${color}`,
      };
    }

    case 'clear_all_solo':
      return {
        commands: [{ type: 'CLEAR_ALL_SOLO' }],
        summary: 'Cleared solo on all tracks',
      };

    case 'clear_all_mute':
      return {
        commands: [{ type: 'CLEAR_ALL_MUTE' }],
        summary: 'Cleared mute on all tracks and return buses',
      };

    case 'exclusive_solo_track': {
      const trackId = String(args.trackId);
      return {
        commands: [
          { type: 'CLEAR_ALL_SOLO' },
          { type: 'SET_TRACK_MIX', trackId, patch: { solo: true } },
        ],
        summary: `Exclusive solo on track ${trackId}`,
      };
    }

    case 'set_track_mix': {
      const trackId = String(args.trackId);
      const patch: Record<string, unknown> = {};
      for (const k of ['volumeDb', 'pan', 'mute', 'solo', 'sendReverb', 'sendDelay']) {
        if (args[k] !== undefined) patch[k] = args[k];
      }
      return {
        commands: [{ type: 'SET_TRACK_MIX', trackId, patch }],
        summary: `Updated mix for ${trackId}`,
      };
    }

    case 'set_return_mix': {
      const returnId = String(args.returnId);
      const patch: Record<string, unknown> = {};
      for (const k of ['volumeDb', 'pan', 'mute']) {
        if (args[k] !== undefined) patch[k] = args[k];
      }
      return {
        commands: [{ type: 'SET_RETURN_MIX', returnId, patch }],
        summary: `Updated return bus ${returnId}`,
      };
    }

    case 'set_master_mix': {
      const patch: { volumeDb?: number; mono?: boolean } = {};
      if (typeof args.volumeDb === 'number') patch.volumeDb = args.volumeDb;
      if (typeof args.mono === 'boolean') patch.mono = args.mono;
      return {
        commands: [{ type: 'SET_MASTER_MIX', patch }],
        summary: `Updated Master bus (${Object.keys(patch).join(', ')})`,
      };
    }

    case 'create_clip': {
      const clipId = nextId('clip');
      const trackId = String(args.trackId);
      const name = String(args.name ?? 'New Clip');
      const startBar = Number(args.startBar ?? 1);
      const lengthBars = Number(args.lengthBars ?? 4);
      return {
        commands: [
          {
            type: 'CREATE_CLIP',
            clip: {
              id: clipId,
              trackId,
              name,
              startBar,
              lengthBars,
            },
          },
        ],
        summary: `Created clip "${name}"`,
        data: { clipId, trackId, name, startBar, lengthBars },
      };
    }

    case 'move_resize_clip': {
      return {
        commands: [
          {
            type: 'MOVE_RESIZE_CLIP',
            clipId: String(args.clipId),
            startBar: typeof args.startBar === 'number' ? args.startBar : undefined,
            lengthBars: typeof args.lengthBars === 'number' ? args.lengthBars : undefined,
            name: typeof args.name === 'string' ? args.name : undefined,
            muted: typeof args.muted === 'boolean' ? args.muted : undefined,
            loopLengthBars:
              args.loopLengthBars === null
                ? null
                : typeof args.loopLengthBars === 'number'
                  ? args.loopLengthBars
                  : undefined,
            transposeSemitones:
              typeof args.transposeSemitones === 'number' ? Math.round(args.transposeSemitones) : undefined,
          },
        ],
        summary: `Updated clip ${String(args.clipId)}`,
      };
    }

    case 'move_clip_to_track': {
      return {
        commands: [
          {
            type: 'MOVE_CLIP_TO_TRACK',
            clipId: String(args.clipId),
            targetTrackId: String(args.targetTrackId),
            startBar: typeof args.startBar === 'number' ? args.startBar : undefined,
          },
        ],
        summary: `Moved clip ${String(args.clipId)} to track ${String(args.targetTrackId)}`,
      };
    }

    case 'duplicate_clip': {
      return {
        commands: [
          {
            type: 'DUPLICATE_CLIP',
            clipId: String(args.clipId),
            newClipId: nextId('clip'),
            targetStartBar: args.targetStartBar !== undefined ? Number(args.targetStartBar) : undefined,
          },
        ],
        summary: `Duplicated clip ${String(args.clipId)}`,
      };
    }

    case 'split_clip': {
      return {
        commands: [
          {
            type: 'SPLIT_CLIP',
            clipId: String(args.clipId),
            splitBar: typeof args.splitBar === 'number' ? args.splitBar : undefined,
            splitBeat: typeof args.splitBeat === 'number' ? args.splitBeat : undefined,
            rightClipId: nextId('clip'),
          },
        ],
        summary: `Split clip ${String(args.clipId)}`,
      };
    }

    case 'join_clips': {
      const clipIds = (args.clipIds as string[]) ?? [];
      return {
        commands: [{ type: 'JOIN_CLIPS', clipIds, mergedClipId: nextId('clip') }],
        summary: `Joined ${clipIds.length} clips`,
      };
    }

    case 'delete_clip':
      return {
        commands: [{ type: 'DELETE_CLIP', clipId: String(args.clipId) }],
        summary: `Deleted clip ${String(args.clipId)}`,
      };

    case 'read_notes': {
      const clipId = String(args.clipId ?? project.clips[0]?.id ?? '');
      const clip = project.clips.find((c) => c.id === clipId);
      if (!clip) return { commands: [], summary: `Clip ${clipId} not found` };
      const preview = clip.notes
        .slice(0, 6)
        .map((n) => `${midiToNoteName(n.pitch)}@${n.startBeat.toFixed(2)}`)
        .join(', ');
      return {
        commands: [],
        summary: `Read ${clip.notes.length} notes from "${clip.name}" (${preview}${clip.notes.length > 6 ? '...' : ''})`,
        data: clip.notes,
      };
    }

    case 'analyze_harmony': {
      const clipId = args.clipId ? String(args.clipId) : undefined;
      const targetClips = clipId
        ? project.clips.filter((c) => c.id === clipId)
        : project.clips.filter((c) => project.tracks.find((t) => t.id === c.trackId)?.type === 'midi');
      const chordMap: Record<number, number[]> = {};
      const beatsPerBar = getQuarterBeatsPerBar(project.meta.timeSignature);
      for (const clip of targetClips) {
        for (const note of clip.notes) {
          const absBar = clip.startBar + Math.floor(note.startBeat / beatsPerBar);
          if (!chordMap[absBar]) chordMap[absBar] = [];
          chordMap[absBar].push(note.pitch);
        }
      }
      const progression = Object.keys(chordMap)
        .map(Number)
        .sort((a, b) => a - b)
        .slice(0, 8)
        .map((bar) => `Bar ${bar}: ${detectChordLabel(chordMap[bar])}`)
        .join(' | ');
      return {
        commands: [],
        summary: progression || `Analyzed key ${project.meta.keyRoot} ${project.meta.scale}`,
        data: chordMap,
      };
    }

    case 'inspect_midi_issues': {
      let outOfScale = 0;
      let overlaps = 0;
      for (const clip of project.clips) {
        const track = project.tracks.find((t) => t.id === clip.trackId);
        if (!track || track.type === 'drums') continue;
        for (let i = 0; i < clip.notes.length; i += 1) {
          const n = clip.notes[i];
          if (!isInScale(n.pitch, project.meta.keyRoot, project.meta.scale)) outOfScale += 1;
          for (let j = i + 1; j < clip.notes.length; j += 1) {
            const m = clip.notes[j];
            if (n.pitch === m.pitch && Math.abs(n.startBeat - m.startBeat) < 0.05) overlaps += 1;
          }
        }
      }
      const review = reviewCompositionScore(project);
      const topFinding = review.findings[0]?.title ?? 'Score vertical hygiene clean';
      return {
        commands: [],
        summary: `Scanned ${project.clips.length} clips: ${outOfScale} non-scale notes, ${overlaps} overlaps, ${review.stats.verticalClashes} cross-part m2/m9 clashes, ${review.stats.lowIntervalViolations} low-interval warnings. Top: ${topFinding}`,
        data: { outOfScale, overlaps, review },
      };
    }

    case 'search_instruments': {
      const q = String(args.query ?? '').toLowerCase();
      const matches = soundLibrary.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.category.toLowerCase().includes(q) ||
          s.source.toLowerCase().includes(q) ||
          s.tags.some((tag) => tag.toLowerCase().includes(q)) ||
          (s.presets?.some((p) => p.name.toLowerCase().includes(q)) ?? false),
      );
      const list = (matches.length > 0 ? matches : soundLibrary.slice(0, 4)).slice(0, 6);
      return {
        commands: [],
        summary: `Matched ${list.length} sounds: ${list
          .map((s) => {
            const matchedPresets = q
              ? (s.presets ?? []).filter((p) => p.name.toLowerCase().includes(q)).slice(0, 3)
              : [];
            const presetNote =
              matchedPresets.length > 0
                ? ` · presets: ${matchedPresets.map((p) => `${p.name} (${p.bank}:${p.program})`).join(', ')}`
                : s.presets && s.presets.length > 1
                  ? ` · ${s.presets.length} presets`
                  : '';
            return `${s.name} [${s.source}${presetNote}]`;
          })
          .join(', ')}`,
        data: list,
      };
    }

    case 'search_effects': {
      const q = String(args.query ?? '').toLowerCase();
      const fxMatches = FX_LIBRARY.filter(
        (f) => f.name.toLowerCase().includes(q) || f.category.toLowerCase().includes(q),
      );
      const chainMatches = FX_CHAIN_PRESETS.filter(
        (c) => c.name.toLowerCase().includes(q) || c.tags.some((t) => t.includes(q)),
      );
      return {
        commands: [],
        summary: `Found ${fxMatches.length} effects & ${chainMatches.length} chain presets`,
      };
    }

    case 'insert_notes': {
      const clipId = String(args.clipId);
      const rawNotes = (args.notes as Array<{
        note: string | number;
        startBeat: number;
        durationBeats: number;
        velocity?: number;
      }>) ?? [];
      const notes = rawNotes.map((rn) => ({
        id: nextId('note'),
        pitch: typeof rn.note === 'number' ? rn.note : noteNameToMidi(rn.note),
        startBeat: rn.startBeat,
        durationBeats: rn.durationBeats,
        velocity: rn.velocity ?? 84,
      }));
      return {
        commands: notes.length > 0 ? [{ type: 'INSERT_NOTES', clipId, notes }] : [],
        summary: `Inserted ${notes.length} MIDI notes into clip ${clipId}`,
      };
    }

    case 'write_chord_progression': {
      const clipId = String(args.clipId);
      const rawNotes = args.notes as Array<{
        note: string | number;
        startBeat: number;
        durationBeats: number;
        velocity?: number;
      }> | undefined;

      if (Array.isArray(rawNotes) && rawNotes.length > 0) {
        const notes = rawNotes.map((rn) => ({
          id: nextId('note'),
          pitch: typeof rn.note === 'number' ? rn.note : noteNameToMidi(rn.note),
          startBeat: rn.startBeat,
          durationBeats: rn.durationBeats,
          velocity: rn.velocity ?? 84,
        }));
        return {
          commands: [{ type: 'INSERT_NOTES', clipId, notes }],
          summary: `Inserted ${notes.length} MIDI notes into clip ${clipId}`,
        };
      }

      const chords = Array.isArray(args.chords) ? args.chords.map(String).filter(Boolean) : [];
      const beatsPerBar = getQuarterBeatsPerBar(project.meta.timeSignature);
      const durationBeats = Math.max(0.25, Number((beatsPerBar * 0.94).toFixed(3)));
      const targetClip = project.clips.find((c) => c.id === clipId);
      const useVoiceLead = args.voiceLead !== false && chords.length > 0;
      let voicings: number[][] = [];
      if (useVoiceLead && targetClip) {
        const ctx = collectAgainstPitchesByBar(
          project,
          targetClip.trackId,
          targetClip.startBar,
          chords.length,
          beatsPerBar,
        );
        voicings = voiceLeadProgression(chords, {
          voices: 4,
          low: 48,
          high: 79,
          against: ctx.against,
          ceilings: ctx.ceilings,
          keepRoot: !ctx.hasBass,
        }).voicings;
      }
      const notes = chords.flatMap((symbol, barIdx) => {
        const pitches =
          voicings[barIdx] && voicings[barIdx].length > 0
            ? voicings[barIdx]
            : chordSymbolToMidiVoicing(symbol);
        const startBeat = Number((barIdx * beatsPerBar).toFixed(4));
        return pitches.map((pitch, voiceIdx) => ({
          id: nextId('note'),
          pitch,
          startBeat,
          durationBeats,
          velocity: voiceIdx === pitches.length - 1 ? 84 : voiceIdx === 0 ? 80 : 75,
        }));
      });
      return {
        commands: notes.length > 0 ? [{ type: 'INSERT_NOTES', clipId, notes }] : [],
        summary:
          notes.length > 0
            ? `Voice-led ${chords.length} chords (${chords.join(' - ')}) as ${notes.length} notes into clip ${clipId}`
            : `No valid chords provided for clip ${clipId}`,
      };
    }

    case 'write_drum_pattern': {
      const clipId = String(args.clipId);
      return {
        commands: [
          {
            type: 'INSERT_NOTES',
            clipId,
            notes: [
              { id: nextId('note'), pitch: 42, startBeat: 0.25, durationBeats: 0.2, velocity: 50 },
              { id: nextId('note'), pitch: 38, startBeat: 3.75, durationBeats: 0.2, velocity: 82 },
            ],
          },
        ],
        summary: `Added drum pattern variation to ${clipId}`,
      };
    }

    case 'update_notes':
      return {
        commands: [
          {
            type: 'UPDATE_NOTES',
            clipId: String(args.clipId),
            updates: (args.updates as Array<{ id: string; pitch?: number; startBeat?: number; durationBeats?: number; velocity?: number; muted?: boolean }>) ?? [],
          },
        ],
        summary: `Updated notes in clip ${String(args.clipId)}`,
      };

    case 'split_note': {
      const clipId = String(args.clipId);
      const noteId = String(args.noteId);
      const splitBeat = Number(args.splitBeat ?? 0);
      return {
        commands: [{ type: 'SPLIT_NOTE', clipId, noteId, splitBeat, rightNoteId: nextId('note') }],
        summary: `Split note ${noteId} at beat ${splitBeat}`,
      };
    }

    case 'glue_notes': {
      const clipId = String(args.clipId);
      const noteIds = Array.isArray(args.noteIds) ? args.noteIds.map(String) : [];
      return {
        commands: [{ type: 'GLUE_NOTES', clipId, noteIds, mergedNoteId: nextId('note') }],
        summary: `Glued ${noteIds.length} notes in clip ${clipId}`,
      };
    }

    case 'mute_notes': {
      const clipId = String(args.clipId);
      const noteIds = Array.isArray(args.noteIds) ? args.noteIds.map(String) : [];
      const muted = Boolean(args.muted);
      return {
        commands: [{ type: 'UPDATE_NOTES', clipId, updates: noteIds.map((id) => ({ id, muted })) }],
        summary: `${muted ? 'Muted' : 'Unmuted'} ${noteIds.length} notes in clip ${clipId}`,
      };
    }

    case 'delete_notes':
      return {
        commands: [{ type: 'DELETE_NOTES', clipId: String(args.clipId), noteIds: (args.noteIds as string[]) ?? [] }],
        summary: `Deleted notes from clip ${String(args.clipId)}`,
      };

    case 'transform_notes': {
      const clipId = String(args.clipId);
      const transform = args.transform as 'quantize' | 'humanize' | 'transpose' | 'legato' | 'strum';
      const noteIds = Array.isArray(args.noteIds) ? args.noteIds.map(String) : undefined;
      return {
        commands: [
          {
            type: 'TRANSFORM_NOTES',
            clipId,
            noteIds,
            transform,
            semitones: typeof args.semitones === 'number' ? args.semitones : undefined,
            gridBeats: typeof args.gridBeats === 'number' ? args.gridBeats : undefined,
            swingPercent: typeof args.swingPercent === 'number' ? args.swingPercent : undefined,
            amount: typeof args.amount === 'number' ? args.amount : undefined,
          },
        ],
        summary: `Applied ${transform} to clip ${clipId}`,
      };
    }

    case 'set_cc_curve':
      return {
        commands: [
          {
            type: 'SET_CC_EVENTS',
            clipId: String(args.clipId),
            cc: Number(args.cc ?? 64) as Exclude<CcNumber, 0>,
            events: ((args.events as Array<{ beat: number; value: number }>) ?? []).map((e) => ({
              id: nextId('cc'),
              cc: Number(args.cc ?? 64) as Exclude<CcNumber, 0>,
              beat: e.beat,
              value: e.value,
            })),
          },
        ],
        summary: `Updated CC${String(args.cc ?? 64)} curve`,
      };

    case 'assign_instrument': {
      const trackId = String(args.trackId);
      const instrumentId = String(args.instrumentId);
      const sound = soundLibrary.find((s) => s.id === instrumentId);
      return {
        commands: [{ type: 'SET_TRACK_INSTRUMENT', trackId, instrumentId }],
        summary: `Loaded "${sound?.name ?? instrumentId}" onto track`,
      };
    }

    case 'set_track_preset': {
      const trackId = String(args.trackId);
      const bank = Math.max(0, Math.min(128, Math.round(Number(args.bank ?? 0))));
      const program = Math.max(0, Math.min(127, Math.round(Number(args.program ?? 0))));
      return {
        commands: [{ type: 'SET_TRACK_PRESET', trackId, bank, program }],
        summary: `Selected Bank ${bank} / Program ${program} on track ${trackId}`,
      };
    }

    case 'set_instrument_macro':
      return {
        commands: [
          {
            type: 'SET_INSTRUMENT_MACRO',
            trackId: String(args.trackId),
            macroId: String(args.macroId),
            value: Number(args.value ?? 50),
          },
        ],
        summary: `Adjusted macro ${String(args.macroId)}`,
      };

    case 'add_fx_to_track':
      return {
        commands: [
          {
            type: 'ADD_TRACK_FX',
            trackId: String(args.trackId),
            fxTypeId: String(args.fxTypeId),
            presetName: args.presetName ? String(args.presetName) : undefined,
          },
        ],
        summary: `Added ${String(args.fxTypeId)} to track`,
      };

    case 'set_track_fx_param':
      return {
        commands: [
          {
            type: 'SET_TRACK_FX_PARAM',
            trackId: String(args.trackId),
            fxInstanceId: String(args.fxInstanceId),
            paramId: String(args.paramId),
            value: Number(args.value ?? 0),
          },
        ],
        summary: `Set ${String(args.paramId)} = ${String(args.value)}`,
      };

    case 'set_track_fx_mix':
      return {
        commands: [
          {
            type: 'SET_TRACK_FX_MIX',
            trackId: String(args.trackId),
            fxInstanceId: String(args.fxInstanceId),
            mix: Number(args.mix ?? 100),
          },
        ],
        summary: `Set FX mix to ${String(args.mix)}%`,
      };

    case 'toggle_track_fx_bypass':
      return {
        commands: [
          {
            type: 'TOGGLE_TRACK_FX_BYPASS',
            trackId: String(args.trackId),
            fxInstanceId: String(args.fxInstanceId),
          },
        ],
        summary: `Toggled FX bypass`,
      };

    case 'remove_track_fx':
      return {
        commands: [
          {
            type: 'REMOVE_TRACK_FX',
            trackId: String(args.trackId),
            fxInstanceId: String(args.fxInstanceId),
          },
        ],
        summary: `Removed FX instance`,
      };

    case 'reorder_track_fx':
      return {
        commands: [
          {
            type: 'REORDER_TRACK_FX',
            trackId: String(args.trackId),
            fxInstanceId: String(args.fxInstanceId),
            direction: args.direction === 'left' ? 'left' : args.direction === 'right' ? 'right' : undefined,
            targetIndex: typeof args.targetIndex === 'number' ? Math.round(args.targetIndex) : undefined,
          },
        ],
        summary: `Reordered FX instance`,
      };

    case 'set_fx_sidechain':
      return {
        commands: [
          {
            type: 'SET_FX_SIDECHAIN',
            trackId: String(args.trackId),
            fxInstanceId: String(args.fxInstanceId),
            sourceTrackId: args.sourceTrackId ? String(args.sourceTrackId) : null,
          },
        ],
        summary: `Updated FX sidechain source`,
      };

    case 'apply_fx_chain_preset': {
      const trackId = String(args.trackId);
      const chainPresetId = String(args.chainPresetId);
      const chain = FX_CHAIN_PRESETS.find((c) => c.id === chainPresetId);
      return {
        commands: [{ type: 'APPLY_FX_CHAIN_PRESET', trackId, chainPresetId }],
        summary: `Applied FX Chain "${chain?.name ?? chainPresetId}"`,
      };
    }

    case 'add_master_fx':
      return {
        commands: [
          {
            type: 'ADD_MASTER_FX',
            fxTypeId: String(args.fxTypeId),
            presetName: args.presetName ? String(args.presetName) : undefined,
          },
        ],
        summary: `Added ${String(args.fxTypeId)} to Master Bus`,
      };

    case 'create_checkpoint':
      return {
        commands: [],
        summary: `Checkpoint "${String(args.label ?? 'Snapshot')}" recorded`,
      };

    // Phase 3: Arranger Sections & Takes
    case 'create_section': {
      const type = (args.type as SectionType) ?? 'Verse';
      const label = String(args.label ?? type);
      const startBar = Math.max(1, Number(args.startBar ?? 1));
      const lengthBars = Math.max(1, Number(args.lengthBars ?? 4));
      const status = (args.status as SectionStatus) ?? 'placeholder';
      const energyCurve = Array.isArray(args.energyCurve) && args.energyCurve.length > 0
        ? args.energyCurve.map((v) => Math.max(0, Math.min(1, Number(v))))
        : [0.5, 0.65, 0.7];
      const activeTrackIds = Array.isArray(args.activeTrackIds)
        ? args.activeTrackIds.map(String)
        : project.tracks.map((t) => t.id);
      const chordHint = Array.isArray(args.chordHint) ? args.chordHint.map(String) : undefined;
      const section: ArrangerSection = {
        id: nextId('sec'),
        type,
        label,
        startBar,
        lengthBars,
        status,
        energyCurve,
        activeTrackIds,
        chordHint,
        prompt: String(args.prompt ?? `${label} arrangement`),
        transitionOut: {
          type: (args.transitionOutType as TransitionType) ?? 'none',
          lengthBars: 1,
        },
        takes: [],
        activeTakeId: null,
      };
      return {
        commands: [{ type: 'CREATE_SECTION', section, syncMarkers: args.syncMarkers !== false }],
        summary: `Created section "${label}" (Bars ${startBar}–${startBar + lengthBars - 1})`,
        data: section,
      };
    }

    case 'update_section': {
      const sectionId = String(args.sectionId);
      const patch: Partial<Omit<ArrangerSection, 'id'>> = {};
      if (args.type) patch.type = args.type as SectionType;
      if (args.label !== undefined) patch.label = String(args.label);
      if (typeof args.startBar === 'number') patch.startBar = args.startBar;
      if (typeof args.lengthBars === 'number') patch.lengthBars = args.lengthBars;
      if (Array.isArray(args.energyCurve)) {
        patch.energyCurve = args.energyCurve.map((v) => Math.max(0, Math.min(1, Number(v))));
      }
      if (Array.isArray(args.activeTrackIds)) patch.activeTrackIds = args.activeTrackIds.map(String);
      if (Array.isArray(args.chordHint)) patch.chordHint = args.chordHint.map(String);
      if (args.prompt !== undefined) patch.prompt = String(args.prompt);
      if (args.transitionOutType !== undefined || typeof args.transitionOutBars === 'number') {
        const cur = (project.sections ?? []).find((s) => s.id === sectionId);
        patch.transitionOut = {
          type: (args.transitionOutType as TransitionType) ?? cur?.transitionOut.type ?? 'none',
          lengthBars: typeof args.transitionOutBars === 'number' ? Math.max(1, args.transitionOutBars) : (cur?.transitionOut.lengthBars ?? 1),
        };
      }
      return {
        commands: [{ type: 'UPDATE_SECTION', sectionId, patch, syncMarkers: Boolean(args.syncMarkers) }],
        summary: `Updated section ${sectionId}`,
      };
    }

    case 'delete_section':
      return {
        commands: [{ type: 'DELETE_SECTION', sectionId: String(args.sectionId), syncMarkers: args.syncMarkers !== false }],
        summary: `Deleted section ${String(args.sectionId)}`,
      };

    case 'set_section_lock': {
      const sectionId = String(args.sectionId);
      const locked = Boolean(args.locked);
      return {
        commands: [{ type: 'SET_SECTION_LOCK', sectionId, locked }],
        summary: `${locked ? 'Locked' : 'Unlocked'} section ${sectionId}`,
      };
    }

    case 'select_section_take': {
      const sectionId = String(args.sectionId);
      const takeId = String(args.takeId);
      return {
        commands: [{ type: 'SELECT_SECTION_TAKE', sectionId, takeId }],
        summary: `Selected take ${takeId} for section ${sectionId}`,
      };
    }

    case 'generate_section_takes': {
      const sectionId = String(args.sectionId);
      const sec = (project.sections ?? []).find((s) => s.id === sectionId);
      if (!sec) return { commands: [], summary: `Section ${sectionId} not found` };
      const promptText = String(args.prompt ?? sec.prompt ?? sec.label);
      const labels = ['v1 · Tight Groove', 'v2 · Lifted Energy', 'v3 · Syncopated Fill'];
      const takes: SectionTake[] = labels.map((label, idx) => ({
        id: nextId('take'),
        label,
        createdAt: Date.now() + idx,
        summary: `${sec.label}: ${label}`,
        clipsSnapshot: buildSectionTakeClips(project, sec, idx, promptText),
      }));
      const cmds: DawCommand[] = [
        { type: 'ADD_SECTION_TAKES', sectionId, takes, activeTakeId: takes[0].id },
      ];
      if (args.applyFirstTake !== false) {
        cmds.push({ type: 'SELECT_SECTION_TAKE', sectionId, takeId: takes[0].id });
      }
      return {
        commands: cmds,
        summary: `Generated ${takes.length} A/B/C takes for "${sec.label}"`,
        data: takes,
      };
    }

    // Phase 3: Voice-level Inpainting & Macros
    case 'inpaint_clip_region': {
      const clipId = String(args.clipId);
      const clip = project.clips.find((c) => c.id === clipId);
      if (!clip) return { commands: [], summary: `Clip ${clipId} not found` };
      const track = project.tracks.find((t) => t.id === clip.trackId);
      const beatsPerBar = getQuarterBeatsPerBar(project.meta.timeSignature);
      const startBar = Math.max(clip.startBar, Number(args.startBar ?? clip.startBar));
      const endBarInclusive = Math.min(
        clip.startBar + clip.lengthBars - 1,
        Math.max(startBar, Number(args.endBarInclusive ?? clip.startBar + clip.lengthBars - 1)),
      );
      const lockedPitches = Array.isArray(args.lockedPitches) ? args.lockedPitches.map(Number) : [];
      const lockedNoteIds = Array.isArray(args.lockedNoteIds) ? args.lockedNoteIds.map(String) : [];
      const mask: InpaintingMask = {
        trackId: clip.trackId,
        startBar,
        endBarInclusive,
        lockedPitches,
        lockedNoteIds,
        preserveChordTone: Boolean(args.preserveChordTone),
      };

      const style = String(args.style ?? 'syncopated');
      const newNotes: MidiNote[] = [];
      const lockedPitchSet = new Set(lockedPitches);
      const relStartBeat = Math.max(0, (startBar - clip.startBar) * beatsPerBar);
      const relEndBeat = Math.max(relStartBeat + 1, (endBarInclusive + 1 - clip.startBar) * beatsPerBar);

      if (track?.type === 'drums') {
        const step = style === 'dense' ? 0.25 : style === 'sparse' ? 1.0 : 0.5;
        for (let b = relStartBeat; b < relEndBeat - 0.05; b += step) {
          const isOpen = Math.round(b * 4) % 16 === 14;
          const targetPitch = isOpen && !lockedPitchSet.has(46) ? 46 : 42;
          if (!lockedPitchSet.has(targetPitch)) {
            newNotes.push({
              id: nextId('note'),
              pitch: targetPitch,
              startBeat: Number(b.toFixed(3)),
              durationBeats: 0.18,
              velocity: style === 'syncopated' && Math.round(b * 4) % 4 === 2 ? 48 : 76,
              salience: b % 1 === 0 ? 'guide' : 'ghost',
            });
          }
          if (style === 'syncopated' && Math.abs((b % beatsPerBar) - (beatsPerBar - 0.5)) < 0.05 && !lockedPitchSet.has(38)) {
            newNotes.push({
              id: nextId('note'),
              pitch: 38,
              startBeat: Number((b + 0.25).toFixed(3)),
              durationBeats: 0.18,
              velocity: 74,
              salience: 'fill',
            });
          }
        }
      } else {
        const scaleSet = getScaleNoteSet(project.meta.keyRoot, project.meta.scale);
        const step = style === 'dense' ? 0.5 : 1.0;
        let idx = 0;
        for (let b = relStartBeat; b < relEndBeat - 0.1; b += step) {
          const base = 60 + ((idx * 2) % 12);
          let pitch = base;
          while (!scaleSet.has(((pitch % 12) + 12) % 12) && pitch < 84) pitch += 1;
          if (!lockedPitchSet.has(pitch)) {
            newNotes.push({
              id: nextId('note'),
              pitch,
              startBeat: Number(b.toFixed(3)),
              durationBeats: Number(Math.max(0.25, step * 0.8).toFixed(3)),
              velocity: 78 + (idx % 3) * 6,
              salience: b % beatsPerBar === 0 ? 'core' : 'guide',
            });
          }
          idx += 1;
        }
      }

      return {
        commands: [{ type: 'INPAINT_CLIP_REGION', clipId, mask, newNotes }],
        summary: `Inpainted ${clip.name} (Bars ${startBar}–${endBarInclusive}, locked ${lockedPitches.length} pitches)`,
      };
    }

    case 'apply_macro_adjustments': {
      const macros: MacroControlValues = {
        rhythmDensity: typeof args.rhythmDensity === 'number' ? args.rhythmDensity : DEFAULT_MACRO_VALUES.rhythmDensity,
        swingPercent: typeof args.swingPercent === 'number' ? args.swingPercent : DEFAULT_MACRO_VALUES.swingPercent,
        brightness: typeof args.brightness === 'number' ? args.brightness : DEFAULT_MACRO_VALUES.brightness,
        fxWetMix: typeof args.fxWetMix === 'number' ? args.fxWetMix : DEFAULT_MACRO_VALUES.fxWetMix,
      };
      const trackIds = Array.isArray(args.trackIds) ? args.trackIds.map(String) : undefined;
      const barRange =
        Array.isArray(args.barRange) && args.barRange.length === 2
          ? ([Number(args.barRange[0]), Number(args.barRange[1])] as [number, number])
          : undefined;
      const transformed = applyMacrosToProject(project, macros, { trackIds, barRange });
      const commands: DawCommand[] = [];
      for (const afterClip of transformed.clips) {
        const beforeClip = project.clips.find((c) => c.id === afterClip.id);
        if (beforeClip && JSON.stringify(beforeClip.notes) !== JSON.stringify(afterClip.notes)) {
          commands.push({ type: 'REPLACE_CLIP_NOTES', clipId: afterClip.id, notes: afterClip.notes });
        }
      }
      for (const afterTr of transformed.tracks) {
        const beforeTr = project.tracks.find((t) => t.id === afterTr.id);
        if (!beforeTr) continue;
        if (beforeTr.sendReverb !== afterTr.sendReverb || beforeTr.sendDelay !== afterTr.sendDelay) {
          commands.push({
            type: 'SET_TRACK_MIX',
            trackId: afterTr.id,
            patch: { sendReverb: afterTr.sendReverb, sendDelay: afterTr.sendDelay },
          });
        }
        afterTr.fxChain.forEach((fx, i) => {
          const prevFx = beforeTr.fxChain[i];
          if (!prevFx) return;
          if (fx.mix !== prevFx.mix) {
            commands.push({ type: 'SET_TRACK_FX_MIX', trackId: afterTr.id, fxInstanceId: fx.id, mix: fx.mix });
          }
          fx.params.forEach((p, pIdx) => {
            if (prevFx.params[pIdx] && p.value !== prevFx.params[pIdx].value) {
              commands.push({
                type: 'SET_TRACK_FX_PARAM',
                trackId: afterTr.id,
                fxInstanceId: fx.id,
                paramId: p.id,
                value: p.value,
              });
            }
          });
        });
      }
      return {
        commands,
        summary: `Applied macro adjustments (Density ${macros.rhythmDensity}, Swing ${macros.swingPercent}%, Bright ${macros.brightness}, Wet ${macros.fxWetMix}%)`,
      };
    }

    // Phase 3: Automation Lanes
    case 'create_automation_lane': {
      const targetType = (args.targetType as AutomationLane['targetType']) ?? 'track';
      const targetBusId = String(args.targetBusId ?? project.tracks[0]?.id ?? 'trk_keys');
      const fxInstanceId = String(args.fxInstanceId ?? 'volume');
      const paramId = String(args.paramId ?? fxInstanceId);
      const rawPoints = Array.isArray(args.points)
        ? (args.points as Array<{ beat: number; value: number; curve?: AutomationCurveType }>)
        : [];
      const points: AutomationPoint[] = rawPoints.map((p) => ({
        id: nextId('apt'),
        beat: Math.max(0, Number(p.beat)),
        value: Math.max(0, Math.min(1, Number(p.value))),
        curve: p.curve ?? 'linear',
      }));
      const lane: AutomationLane = {
        id: nextId('auto'),
        targetType,
        targetBusId,
        fxInstanceId,
        paramId,
        armed: false,
        bypassed: false,
        points,
      };
      return {
        commands: [{ type: 'CREATE_AUTOMATION_LANE', lane }],
        summary: `Created automation lane for ${targetBusId} (${paramId})`,
        data: lane,
      };
    }

    case 'set_automation_points': {
      const laneId = String(args.laneId);
      const rawPoints = Array.isArray(args.points)
        ? (args.points as Array<{ beat: number; value: number; curve?: AutomationCurveType }>)
        : [];
      const points: AutomationPoint[] = rawPoints.map((p) => ({
        id: nextId('apt'),
        beat: Math.max(0, Number(p.beat)),
        value: Math.max(0, Math.min(1, Number(p.value))),
        curve: p.curve ?? 'linear',
      }));
      return {
        commands: [
          {
            type: 'SET_AUTOMATION_POINTS',
            laneId,
            points,
            bypassed: typeof args.bypassed === 'boolean' ? args.bypassed : undefined,
          },
        ],
        summary: `Updated ${points.length} automation points on lane ${laneId}`,
      };
    }

    case 'clear_automation_lane':
      return {
        commands: [
          {
            type: 'CLEAR_AUTOMATION_LANE',
            laneId: String(args.laneId),
            removeLane: Boolean(args.removeLane),
          },
        ],
        summary: `${args.removeLane ? 'Removed' : 'Cleared'} automation lane ${String(args.laneId)}`,
      };

    // Phase 3: Mix Diagnostics & Plugin Fallback
    case 'run_mix_diagnostics': {
      const issues = runHeuristicMixDiagnostics(project);
      return {
        commands: [],
        summary: `Mix scan found ${issues.length} insight(s): ${issues[0]?.title ?? 'Clean'}`,
        data: issues,
      };
    }

    case 'resolve_plugin_fallback': {
      const requestedName = String(args.requestedName ?? '');
      const resolution = resolvePluginFallback(requestedName, soundLibrary);
      return {
        commands: [],
        summary: resolution.notice
          ? resolution.notice.reason
          : `Matched native plugin/sound: ${resolution.fallbackName}`,
        data: resolution,
      };
    }

    // Music-Skill Compositional & Production Intelligence
    case 'set_production_brief': {
      const prevCtx = project.meta.productionContext ?? {};
      const nextCtx = { ...prevCtx };
      if (args.styleId !== undefined) nextCtx.styleId = String(args.styleId).trim() || undefined;
      if (args.mood !== undefined) nextCtx.mood = String(args.mood).trim() || undefined;
      if (args.brief !== undefined) nextCtx.brief = String(args.brief).trim() || undefined;
      if (args.associationNote !== undefined) {
        nextCtx.associationNote = String(args.associationNote).trim() || undefined;
      }
      if (Array.isArray(args.associationWords)) {
        nextCtx.associationWords = args.associationWords.map(String).filter(Boolean).slice(0, 24);
      } else if (args.drawWords) {
        const drawn = drawInspirationWords(
          args.seed !== undefined ? Number(args.seed) : prevCtx.seed,
          12,
        );
        nextCtx.seed = drawn.seed;
        nextCtx.associationWords = drawn.words;
      }
      return {
        commands: [{ type: 'SET_PROJECT_META', patch: { productionContext: nextCtx } }],
        summary: `Updated production brief (style=${nextCtx.styleId ?? 'unset'}, mood=${nextCtx.mood ?? 'unset'}, words=${nextCtx.associationWords?.length ?? 0})`,
        data: nextCtx,
      };
    }

    case 'get_style_guidance': {
      const styleId = args.styleId
        ? String(args.styleId)
        : project.meta.productionContext?.styleId;
      const moodKey = args.mood
        ? String(args.mood).toLowerCase()
        : project.meta.productionContext?.mood?.toLowerCase();
      const resolved = resolveStyleEntry(styleId);
      const moodCue = moodKey ? MOOD_CUES[moodKey] ?? null : null;
      return {
        commands: [],
        summary: resolved.style
          ? `Style ${resolved.style.id}: tempo=${resolved.style.tempoRange?.join('-') ?? 'free'} BPM, feel=${resolved.recommendedFeel}, slope=${resolved.tonalRef?.slope100to4k ?? resolved.family?.publishedSlope ?? 'default'}`
          : `Loaded music-skill guidance (${Object.keys(STYLE_MAP_ENTRIES).length} styles, ${Object.keys(DRUM_FEEL_PROFILES).length} drum feels)`,
        data: {
          ...resolved,
          moodCue,
          characterCues: CHARACTER_WORD_CUES,
          surgeRoles: SURGE_CURATED_ROLES,
          availableStylesSample: Object.keys(STYLE_MAP_ENTRIES).slice(0, 25),
        },
      };
    }

    case 'voice_lead_progression': {
      const clipId = String(args.clipId);
      const targetClip = project.clips.find((c) => c.id === clipId);
      if (!targetClip) return { commands: [], summary: `Clip ${clipId} not found` };
      const chords = Array.isArray(args.chords) ? args.chords.map(String).filter(Boolean) : [];
      if (chords.length === 0) return { commands: [], summary: 'No chords provided' };

      const beatsPerBar = getQuarterBeatsPerBar(project.meta.timeSignature);
      const ctx = collectAgainstPitchesByBar(
        project,
        targetClip.trackId,
        targetClip.startBar,
        chords.length,
        beatsPerBar,
      );
      const res = voiceLeadProgression(chords, {
        voices: args.voices !== undefined ? Number(args.voices) : 4,
        low: args.lowMidi !== undefined ? Number(args.lowMidi) : 48,
        high: args.highMidi !== undefined ? Number(args.highMidi) : 79,
        against: ctx.against,
        ceilings: ctx.ceilings,
        keepRoot: !ctx.hasBass,
        avoidParallels: Boolean(args.avoidParallels),
      });

      const dur = Math.max(0.25, Number((beatsPerBar * 0.94).toFixed(3)));
      const notes: MidiNote[] = res.voicings.flatMap((pitches, barIdx) =>
        pitches.map((pitch, vIdx) => ({
          id: nextId('note'),
          pitch,
          startBeat: Number((barIdx * beatsPerBar).toFixed(4)),
          durationBeats: dur,
          velocity: vIdx === pitches.length - 1 ? 84 : vIdx === 0 ? 80 : 74,
        })),
      );

      const cmd: DawCommand =
        args.replaceExisting !== false
          ? { type: 'REPLACE_CLIP_NOTES', clipId, notes }
          : { type: 'INSERT_NOTES', clipId, notes };
      return {
        commands: [cmd],
        summary: `Voice-led ${chords.length} chords (${chords.join(' → ')}) avoiding cross-part clashes${res.warnings.length > 0 ? ` (${res.warnings.length} range notes)` : ''}`,
        data: { voicings: res.voicings, warnings: res.warnings },
      };
    }

    case 'apply_expressive_performance': {
      const clipId = String(args.clipId);
      const targetClip = project.clips.find((c) => c.id === clipId);
      if (!targetClip) return { commands: [], summary: `Clip ${clipId} not found` };
      const track = project.tracks.find((t) => t.id === targetClip.trackId);
      const role = (args.role as ExpressionRole | undefined) ??
        (track ? inferExpressionRole(track.name, track.type, track.instrumentId) : 'harmony');
      const beatsPerBar = getQuarterBeatsPerBar(project.meta.timeSignature);
      const { notes, cc11Events } = applyExpressivePerformance(targetClip.notes, {
        role,
        bpm: project.meta.bpm,
        beatsPerBar,
        amount: args.amount !== undefined ? Number(args.amount) : 1,
        strumMs: args.strumMs !== undefined ? Number(args.strumMs) : undefined,
        seed: `${project.meta.id}:${targetClip.id}`,
        addExpressionCc11: Boolean(args.addExpressionCc11),
      });
      const cmds: DawCommand[] = [{ type: 'REPLACE_CLIP_NOTES', clipId, notes }];
      if (cc11Events.length > 0) {
        cmds.push({ type: 'SET_CC_EVENTS', clipId, cc: 11, events: cc11Events });
      }
      return {
        commands: cmds,
        summary: `Applied music-skill expressive performance (role=${role}, ${notes.length} notes${cc11Events.length > 0 ? `, +${cc11Events.length} CC11` : ''})`,
      };
    }

    case 'generate_groove_block': {
      const clipId = String(args.clipId);
      const targetClip = project.clips.find((c) => c.id === clipId);
      if (!targetClip) return { commands: [], summary: `Clip ${clipId} not found` };
      const kind = String(args.kind ?? 'drums');
      const beatsPerBar = getQuarterBeatsPerBar(project.meta.timeSignature);
      const seed = `${project.meta.id}:${project.meta.name}:${clipId}`;
      let notes: MidiNote[];
      let label: string;

      if (kind === 'bass') {
        const chordsArg = Array.isArray(args.chords) ? args.chords.map(String).filter(Boolean) : [];
        const fallbackChords =
          project.chordTrack.length > 0
            ? project.chordTrack
                .filter(
                  (ch) =>
                    ch.bar >= targetClip.startBar &&
                    ch.bar < targetClip.startBar + targetClip.lengthBars,
                )
                .map((ch) => ch.symbol)
            : [];
        const chords =
          chordsArg.length > 0
            ? chordsArg
            : fallbackChords.length > 0
              ? fallbackChords
              : Array.from(
                  { length: Math.max(1, Math.round(targetClip.lengthBars)) },
                  () => `${project.meta.keyRoot}${project.meta.scale.includes('Minor') ? 'm7' : 'maj7'}`,
                );
        const figure = (args.bassFigure as BassFigureType | undefined) ?? 'root_fifth';
        notes = generateBassGrooveNotes({
          chords,
          figure,
          beatsPerBar,
          intensity: args.intensity !== undefined ? Number(args.intensity) : 0.78,
          seed,
        });
        label = `Generated ${figure} bass groove (${notes.length} notes)`;
      } else {
        const feel = args.feel
          ? String(args.feel)
          : resolveStyleEntry(project.meta.productionContext?.styleId).recommendedFeel;
        const gen = generateGrooveDrumNotes({
          feel,
          lengthBars: Math.max(1, Math.round(targetClip.lengthBars)),
          beatsPerBar,
          complexity: args.complexity !== undefined ? Number(args.complexity) : 0.58,
          intensity: args.intensity !== undefined ? Number(args.intensity) : 0.76,
          seed,
        });
        notes = gen.notes;
        label = `Generated Groove MIDI "${gen.feelUsed}" drum block (${notes.length} hits)`;
      }

      const cmd: DawCommand =
        args.replaceExisting !== false
          ? { type: 'REPLACE_CLIP_NOTES', clipId, notes }
          : { type: 'INSERT_NOTES', clipId, notes };
      return { commands: [cmd], summary: label };
    }

    case 'review_composition_score': {
      const styleId = args.styleId ? String(args.styleId) : undefined;
      const review = reviewCompositionScore(project, styleId);
      return {
        commands: [],
        summary:
          review.findings.length > 0
            ? `Score review (${review.findings.length} findings): ${review.findings.map((f) => f.title).slice(0, 3).join(' | ')}`
            : `Score review clean: ${review.stats.pitchedTracks} pitched tracks, ${review.stats.totalNotes} notes, 0 vertical clashes.`,
        data: review,
      };
    }

    default:
      return { commands: [], summary: `Executed ${toolName}` };
  }
}
