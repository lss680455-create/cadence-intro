import type { FxChainPreset, FxLibraryItem } from '../types/daw';

export const FX_LIBRARY: FxLibraryItem[] = [
  {
    id: 'fx_eq',
    type: 'parametric_eq',
    name: 'Parametric EQ',
    category: 'EQ & Filter',
    description: 'Clean 3-band surgical tone shaper with high-pass cleanup.',
    defaultParams: [
      { id: 'hpf', name: 'Low Cut', value: 80, min: 20, max: 400, step: 5, unit: 'Hz' },
      { id: 'lowGain', name: 'Low', value: 0, min: -12, max: 12, step: 0.5, unit: 'dB' },
      { id: 'midGain', name: 'Mid', value: 1.5, min: -12, max: 12, step: 0.5, unit: 'dB' },
      { id: 'highGain', name: 'Air', value: 1.0, min: -12, max: 12, step: 0.5, unit: 'dB' },
    ],
    presets: [
      { name: 'Clean Vocal / Keys', params: { hpf: 90, lowGain: -1.5, midGain: 1.5, highGain: 2.0 } },
      { name: 'Warm Telephone', params: { hpf: 260, lowGain: -6, midGain: 4, highGain: -8 } },
      { name: 'Sub Tightener', params: { hpf: 30, lowGain: 2.5, midGain: -1, highGain: -2 } },
    ],
  },
  {
    id: 'fx_comp',
    type: 'compressor',
    name: 'Bus Compressor',
    category: 'Dynamics',
    description: 'Transparent VCA dynamics control for transient glue.',
    defaultParams: [
      { id: 'threshold', name: 'Threshold', value: -16, min: -40, max: 0, step: 0.5, unit: 'dB' },
      { id: 'ratio', name: 'Ratio', value: 3.0, min: 1.2, max: 12, step: 0.2, unit: ':1' },
      { id: 'attack', name: 'Attack', value: 12, min: 1, max: 80, step: 1, unit: 'ms' },
      { id: 'release', name: 'Release', value: 110, min: 20, max: 500, step: 10, unit: 'ms' },
    ],
    presets: [
      { name: 'Gentle Glue', params: { threshold: -14, ratio: 2.2, attack: 20, release: 140 } },
      { name: 'Drum Punch', params: { threshold: -18, ratio: 4.0, attack: 18, release: 75 } },
      { name: 'Tight Bass Hold', params: { threshold: -20, ratio: 4.5, attack: 6, release: 110 } },
    ],
  },
  {
    id: 'fx_limiter',
    type: 'limiter',
    name: 'Transparent Limiter',
    category: 'Dynamics',
    description: 'Zero-overshoot peak limiter for track or master loudness.',
    defaultParams: [
      { id: 'ceiling', name: 'Ceiling', value: -0.8, min: -6, max: 0, step: 0.1, unit: 'dB' },
      { id: 'gain', name: 'Drive', value: 2.5, min: 0, max: 14, step: 0.5, unit: 'dB' },
      { id: 'release', name: 'Release', value: 80, min: 10, max: 300, step: 5, unit: 'ms' },
    ],
    presets: [
      { name: 'Mastering Safe', params: { ceiling: -1.0, gain: 3.0, release: 90 } },
      { name: 'Loud Clip', params: { ceiling: -0.3, gain: 6.5, release: 45 } },
      { name: 'Peak Catcher', params: { ceiling: -0.5, gain: 1.0, release: 60 } },
    ],
  },
  {
    id: 'fx_reverb',
    type: 'plate_reverb',
    name: 'Plate Reverb',
    category: 'Space',
    description: 'Smooth studio plate reverb with pre-delay and high damping.',
    defaultParams: [
      { id: 'decay', name: 'Decay', value: 1.8, min: 0.3, max: 8.0, step: 0.1, unit: 's' },
      { id: 'preDelay', name: 'Pre-Delay', value: 18, min: 0, max: 120, step: 2, unit: 'ms' },
      { id: 'damping', name: 'Damping', value: 52, min: 0, max: 100, step: 1, unit: '%' },
    ],
    presets: [
      { name: 'Intimate Room', params: { decay: 0.9, preDelay: 10, damping: 65 } },
      { name: 'Lush Rhodes Plate', params: { decay: 2.1, preDelay: 22, damping: 48 } },
      { name: 'Cathedral Bloom', params: { decay: 5.2, preDelay: 36, damping: 32 } },
    ],
  },
  {
    id: 'fx_delay',
    type: 'tape_delay',
    name: 'Tape Echo',
    category: 'Space',
    description: 'Warm tempo-synced echo with analog flutter and feedback filter.',
    defaultParams: [
      { id: 'division', name: 'Time (1/16ths)', value: 3, min: 1, max: 16, step: 1, unit: 'step' },
      { id: 'feedback', name: 'Feedback', value: 34, min: 0, max: 88, step: 1, unit: '%' },
      { id: 'tone', name: 'Tape Tone', value: 46, min: 0, max: 100, step: 1, unit: '%' },
    ],
    presets: [
      { name: 'Dotted 8th Bounce', params: { division: 3, feedback: 38, tone: 48 } },
      { name: 'Slapback Space', params: { division: 1, feedback: 16, tone: 60 } },
      { name: 'Dub Trails', params: { division: 4, feedback: 64, tone: 34 } },
    ],
  },
  {
    id: 'fx_chorus',
    type: 'stereo_chorus',
    name: 'Juno Chorus',
    category: 'Modulation',
    description: 'Classic BBD stereo ensemble widener for keys, pads, and bass.',
    defaultParams: [
      { id: 'rate', name: 'Rate', value: 0.65, min: 0.1, max: 5.0, step: 0.05, unit: 'Hz' },
      { id: 'depth', name: 'Depth', value: 44, min: 0, max: 100, step: 1, unit: '%' },
      { id: 'width', name: 'Stereo', value: 78, min: 0, max: 100, step: 1, unit: '%' },
    ],
    presets: [
      { name: 'Mode I Subtle', params: { rate: 0.5, depth: 36, width: 72 } },
      { name: 'Mode II Lush', params: { rate: 0.85, depth: 62, width: 92 } },
      { name: 'Slow Ensemble', params: { rate: 0.3, depth: 48, width: 85 } },
    ],
  },
  {
    id: 'fx_sat',
    type: 'analog_sat',
    name: 'Analog Saturator',
    category: 'Color',
    description: 'Triode tube harmonics for weight, warmth, and density.',
    defaultParams: [
      { id: 'drive', name: 'Drive', value: 24, min: 0, max: 100, step: 1, unit: '%' },
      { id: 'bias', name: 'Even/Odd', value: 40, min: 0, max: 100, step: 1, unit: '%' },
      { id: 'output', name: 'Trim', value: -1.0, min: -12, max: 6, step: 0.5, unit: 'dB' },
    ],
    presets: [
      { name: 'Subtle Console', params: { drive: 18, bias: 32, output: -0.5 } },
      { name: 'Warm Bass Grit', params: { drive: 42, bias: 58, output: -2.0 } },
      { name: 'Crunch Drum Bus', params: { drive: 54, bias: 68, output: -3.0 } },
    ],
  },
  {
    id: 'fx_lofi',
    type: 'lofi_tape',
    name: 'Lo-Fi Tape Machine',
    category: 'Color',
    description: 'Wow/flutter pitch drift, cassette hiss, and warm high-cut.',
    defaultParams: [
      { id: 'wobble', name: 'Flutter', value: 26, min: 0, max: 100, step: 1, unit: '%' },
      { id: 'age', name: 'Tape Age', value: 38, min: 0, max: 100, step: 1, unit: '%' },
      { id: 'noise', name: 'Vinyl Dust', value: 14, min: 0, max: 100, step: 1, unit: '%' },
    ],
    presets: [
      { name: 'Cassette Warmth', params: { wobble: 24, age: 36, noise: 12 } },
      { name: 'Drunken Rhodes', params: { wobble: 56, age: 52, noise: 22 } },
      { name: 'Dusty 90s Vinyl', params: { wobble: 18, age: 68, noise: 38 } },
    ],
  },
  {
    id: 'fx_filter',
    type: 'state_filter',
    name: 'State Variable Filter',
    category: 'EQ & Filter',
    description: 'Resonant low-pass / band-pass sweep filter for movement.',
    defaultParams: [
      { id: 'cutoff', name: 'Cutoff', value: 4200, min: 80, max: 18000, step: 40, unit: 'Hz' },
      { id: 'res', name: 'Resonance', value: 18, min: 0, max: 90, step: 1, unit: '%' },
      { id: 'drive', name: 'Drive', value: 10, min: 0, max: 100, step: 1, unit: '%' },
    ],
    presets: [
      { name: 'Dark Background', params: { cutoff: 1400, res: 14, drive: 8 } },
      { name: 'Warm Open', params: { cutoff: 6400, res: 16, drive: 12 } },
      { name: 'Resonant Pluck', params: { cutoff: 2600, res: 48, drive: 20 } },
    ],
  },
];

export const FX_CHAIN_PRESETS: FxChainPreset[] = [
  {
    id: 'chain_lofi_keys',
    name: 'Lo-Fi Warm Keys',
    tags: ['lofi', 'warm', 'rhodes', 'vintage'],
    description: 'EQ cleanup + cassette flutter + lush studio plate.',
    effects: [
      { fxTypeId: 'fx_eq', presetName: 'Clean Vocal / Keys', mix: 100, params: { hpf: 110, lowGain: -1.5, midGain: 1.5, highGain: -1.0 } },
      { fxTypeId: 'fx_lofi', presetName: 'Cassette Warmth', mix: 68, params: { wobble: 28, age: 40, noise: 12 } },
      { fxTypeId: 'fx_reverb', presetName: 'Lush Rhodes Plate', mix: 28, params: { decay: 2.0, preDelay: 20, damping: 52 } },
    ],
  },
  {
    id: 'chain_punch_drums',
    name: 'Punchy Boom-Bap Bus',
    tags: ['drums', 'punch', 'hiphop', 'glue'],
    description: 'Tube warmth + transient-preserving drum compressor.',
    effects: [
      { fxTypeId: 'fx_sat', presetName: 'Crunch Drum Bus', mix: 45, params: { drive: 38, bias: 54, output: -1.5 } },
      { fxTypeId: 'fx_comp', presetName: 'Drum Punch', mix: 85, params: { threshold: -18, ratio: 4.0, attack: 18, release: 75 } },
    ],
  },
  {
    id: 'chain_wide_pad',
    name: 'Wide Dreamy Ambient',
    tags: ['wide', 'ambient', 'pad', 'pluck', 'space'],
    description: 'Juno chorus stereo spread + dotted-8th tape echo + bloom reverb.',
    effects: [
      { fxTypeId: 'fx_chorus', presetName: 'Mode II Lush', mix: 55, params: { rate: 0.75, depth: 56, width: 90 } },
      { fxTypeId: 'fx_delay', presetName: 'Dotted 8th Bounce', mix: 26, params: { division: 3, feedback: 40, tone: 44 } },
      { fxTypeId: 'fx_reverb', presetName: 'Cathedral Bloom', mix: 34, params: { decay: 4.2, preDelay: 32, damping: 40 } },
    ],
  },
  {
    id: 'chain_tight_bass',
    name: 'Tight Sub & Grit',
    tags: ['bass', 'sub', 'clean', 'punch'],
    description: 'Sub EQ tighten + harmonic saturator + tight compressor.',
    effects: [
      { fxTypeId: 'fx_eq', presetName: 'Sub Tightener', mix: 100, params: { hpf: 28, lowGain: 2.0, midGain: -1.0, highGain: -2.0 } },
      { fxTypeId: 'fx_sat', presetName: 'Warm Bass Grit', mix: 36, params: { drive: 34, bias: 48, output: -1.5 } },
      { fxTypeId: 'fx_comp', presetName: 'Tight Bass Hold', mix: 90, params: { threshold: -19, ratio: 4.2, attack: 6, release: 105 } },
    ],
  },
];
