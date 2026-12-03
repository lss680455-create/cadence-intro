import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {
  InstrumentMacro,
  SoundCategory,
  SoundLibraryItem,
  SoundPresetEntry,
  SynthProfile,
} from '../src/types/daw';
import type { RuntimeScanResult, RuntimeStatus, RuntimeToolInfo } from '../src/types/electron';

const STUDIO_CONFIG_PATH = 'D:\\AIformusic\\local-config.studio.json';
const FALLBACK_CONFIG_PATH = 'D:\\AIformusic\\local-config.json';
const DEFAULT_PYTHON_PATH = 'D:\\AIformusic\\.venv\\Scripts\\python.exe';
const DEFAULT_SURGE_PATCHES_DIR = 'D:\\AIformusic\\.runtime\\surge_patches';
const ROOTS_FILENAME = 'cadence-library-roots.json';
const MAX_SCAN_DEPTH = 3;

interface LocalToolConfigEntry {
  path?: string;
  binary?: string;
  version?: string;
  patches?: string;
}

interface LocalConfigJson {
  fluidsynth?: LocalToolConfigEntry;
  ffmpeg?: LocalToolConfigEntry;
  soundfont?: LocalToolConfigEntry;
  surge?: LocalToolConfigEntry;
  pedalboard?: LocalToolConfigEntry;
  soundfonts?: Record<string, LocalToolConfigEntry>;
}

interface SurgeFilesIndex {
  files?: Record<string, [number, ...number[]]>;
}

export interface RuntimePaths {
  configPath: string;
  pythonPath: string;
  fluidsynthPath: string;
  ffmpegPath: string;
  surgePath: string;
  surgePatchesDir: string;
  pedalboardPath: string;
  defaultSoundfontPath: string;
}

interface CuratedSoundfontMeta {
  name: string;
  category: SoundCategory;
  synthProfile: SynthProfile;
  pitchRange: [string, string];
  tags: string[];
  description: string;
  defaultMacros: InstrumentMacro[];
  favorite?: boolean;
}

const keysMacros = (tone = 54, attack = 6, release = 42, width = 28): InstrumentMacro[] => [
  { id: 'tone', name: 'Tone', value: tone, min: 0, max: 100, unit: '%' },
  { id: 'attack', name: 'Attack', value: attack, min: 0, max: 100, unit: 'ms' },
  { id: 'release', name: 'Release', value: release, min: 5, max: 100, unit: '%' },
  { id: 'width', name: 'Stereo', value: width, min: 0, max: 100, unit: '%' },
];

const synthMacros = (cutoff = 62, res = 24, attack = 14, release = 48): InstrumentMacro[] => [
  { id: 'cutoff', name: 'Cutoff', value: cutoff, min: 0, max: 100, unit: '%' },
  { id: 'resonance', name: 'Resonance', value: res, min: 0, max: 100, unit: '%' },
  { id: 'attack', name: 'Attack', value: attack, min: 0, max: 100, unit: 'ms' },
  { id: 'release', name: 'Release', value: release, min: 0, max: 100, unit: '%' },
];

const drumMacros = (punch = 64, tone = 48, decay = 55, room = 22): InstrumentMacro[] => [
  { id: 'punch', name: 'Punch', value: punch, min: 0, max: 100, unit: '%' },
  { id: 'tone', name: 'Tone', value: tone, min: 0, max: 100, unit: '%' },
  { id: 'decay', name: 'Tightness', value: decay, min: 0, max: 100, unit: '%' },
  { id: 'room', name: 'Room', value: room, min: 0, max: 100, unit: '%' },
];

const surgeMacros = (m1 = 50, m2 = 35, m3 = 25, m4 = 40): InstrumentMacro[] => [
  { id: 'm1', name: 'Cutoff / Tone', value: m1, min: 0, max: 100, unit: '%' },
  { id: 'm2', name: 'Drive / Res', value: m2, min: 0, max: 100, unit: '%' },
  { id: 'm3', name: 'Attack / Mod', value: m3, min: 0, max: 100, unit: '%' },
  { id: 'm4', name: 'Space / Release', value: m4, min: 0, max: 100, unit: '%' },
];

const CURATED_SOUNDFONTS: Record<string, CuratedSoundfontMeta> = {
  soundfont: {
    name: 'MS Basic General MIDI',
    category: 'Keys',
    synthProfile: 'piano',
    pitchRange: ['A0', 'C8'],
    tags: ['gm', 'general-midi', 'sf3', 'musescore', 'all-in-one', 'orchestral', 'piano'],
    description: 'MuseScore Basic General MIDI SF3 bank with 128+ GM instruments, ensembles, and drum kits.',
    defaultMacros: keysMacros(64, 4, 46, 26),
    favorite: true,
  },
  piano_osiris: {
    name: 'Osiris Concert Piano',
    category: 'Keys',
    synthProfile: 'piano',
    pitchRange: ['A0', 'C8'],
    tags: ['piano', 'acoustic', 'grand', 'karoryfer', 'expressive', 'ballad'],
    description: 'Multi-velocity sampled acoustic grand piano by Karoryfer Samples.',
    defaultMacros: keysMacros(68, 2, 52, 24),
    favorite: true,
  },
  vcsl_keys: {
    name: 'VCSL Keys & Mallets',
    category: 'Keys',
    synthProfile: 'epiano',
    pitchRange: ['C1', 'C7'],
    tags: ['harpsichord', 'celesta', 'mallets', 'keys', 'vcsl', 'baroque', 'vintage'],
    description: 'Versilian Community Sample Library keyboards, harpsichords, and tuned mallets.',
    defaultMacros: keysMacros(58, 4, 44, 30),
  },
  organ_vcsl: {
    name: 'VCSL Cathedral Pipe Organ',
    category: 'Keys',
    synthProfile: 'pad',
    pitchRange: ['C1', 'C7'],
    tags: ['organ', 'pipe-organ', 'cathedral', 'baroque', 'vcsl', 'church'],
    description: 'Sampled church pipe organ stops from VCSL by Simon Dalzell / Versilian Studios.',
    defaultMacros: synthMacros(60, 12, 18, 56),
  },
  bass_finger: {
    name: 'Finger Bass YR',
    category: 'Bass',
    synthProfile: 'bass',
    pitchRange: ['E1', 'G4'],
    tags: ['bass', 'fingerstyle', 'electric-bass', 'freepats', 'groove', 'funk'],
    description: 'Warm fingerstyle electric bass sampled by Andrea Biasior (FreePats).',
    defaultMacros: synthMacros(54, 14, 3, 24),
    favorite: true,
  },
  bass_pick: {
    name: 'Picked Bass YR',
    category: 'Bass',
    synthProfile: 'bass',
    pitchRange: ['E1', 'G4'],
    tags: ['bass', 'picked', 'rock', 'indie', 'electric-bass', 'freepats'],
    description: 'Articulate picked electric bass with crisp attack for rock, pop, and punk.',
    defaultMacros: synthMacros(66, 18, 2, 20),
  },
  bass_darkblack: {
    name: 'Black & Blue Electric Basses',
    category: 'Bass',
    synthProfile: 'bass',
    pitchRange: ['B0', 'G4'],
    tags: ['bass', 'heavy', 'rock', 'metal', 'karoryfer', 'deep'],
    description: 'Black and Blue electric basses by Karoryfer Samples with rich low-end growl.',
    defaultMacros: synthMacros(58, 22, 2, 22),
  },
  bass_sneaky: {
    name: 'Sneaky Upright & Jazz Bass',
    category: 'Bass',
    synthProfile: 'bass',
    pitchRange: ['E1', 'G4'],
    tags: ['bass', 'upright', 'jazz', 'acoustic', 'karoryfer', 'walking'],
    description: 'Expressive acoustic upright and jazz bass by Karoryfer Samples.',
    defaultMacros: synthMacros(48, 12, 5, 30),
  },
  fsbs_clean: {
    name: 'FSBS Electric Guitar (Clean)',
    category: 'Guitar',
    synthProfile: 'pluck',
    pitchRange: ['E2', 'E6'],
    tags: ['guitar', 'electric', 'clean', 'bridge', 'freepats', 'funk', 'pop'],
    description: 'FreePats Electric Guitar FSBS clean bridge pickup multi-sample bank.',
    defaultMacros: keysMacros(62, 2, 40, 20),
  },
  fsbs_direct: {
    name: 'FSBS Electric Guitar (Direct)',
    category: 'Guitar',
    synthProfile: 'pluck',
    pitchRange: ['E2', 'E6'],
    tags: ['guitar', 'electric', 'direct', 'di', 'freepats', 'clean'],
    description: 'FreePats Electric Guitar FSBS direct DI recording ready for amp and cabinet FX.',
    defaultMacros: keysMacros(56, 2, 38, 16),
  },
  fsbs_dist1: {
    name: 'FSBS Electric Guitar (Overdrive)',
    category: 'Guitar',
    synthProfile: 'lead',
    pitchRange: ['E2', 'E6'],
    tags: ['guitar', 'electric', 'overdrive', 'rock', 'crunch', 'freepats'],
    description: 'FreePats Electric Guitar FSBS medium overdrive distortion bridge tone.',
    defaultMacros: synthMacros(68, 20, 4, 32),
  },
  fsbs_dist2: {
    name: 'FSBS Electric Guitar (Heavy Dist)',
    category: 'Guitar',
    synthProfile: 'lead',
    pitchRange: ['E2', 'E6'],
    tags: ['guitar', 'electric', 'distortion', 'metal', 'rock', 'high-gain', 'freepats'],
    description: 'FreePats Electric Guitar FSBS high-gain saturated distortion bridge tone.',
    defaultMacros: synthMacros(74, 26, 3, 30),
  },
  guitar_shiny: {
    name: 'Shiny Acoustic & Steel Guitar',
    category: 'Guitar',
    synthProfile: 'pluck',
    pitchRange: ['E2', 'E6'],
    tags: ['guitar', 'acoustic', 'steel-string', 'karoryfer', 'bright', 'strum'],
    description: 'Crisp steel-string acoustic guitar by Karoryfer Samples.',
    defaultMacros: keysMacros(64, 2, 46, 22),
  },
  iowa_guitar: {
    name: 'Iowa Concert Nylon Guitar',
    category: 'Guitar',
    synthProfile: 'pluck',
    pitchRange: ['E2', 'B5'],
    tags: ['guitar', 'nylon', 'classical', 'acoustic', 'iowa', 'intimate'],
    description: 'University of Iowa Electronic Music Studios classical acoustic guitar.',
    defaultMacros: keysMacros(52, 3, 44, 18),
  },
  rusty: {
    name: 'Big Rusty Drum Kit',
    category: 'Drums',
    synthProfile: 'drums',
    pitchRange: ['C1', 'C4'],
    tags: ['drums', 'acoustic', 'rock', 'raw', 'karoryfer', 'kit'],
    description: 'Punchy, characterful acoustic drum kit by Karoryfer Samples.',
    defaultMacros: drumMacros(70, 52, 50, 28),
    favorite: true,
  },
  iowa_perc: {
    name: 'Iowa Concert Percussion',
    category: 'Drums',
    synthProfile: 'drums',
    pitchRange: ['C1', 'C7'],
    tags: ['percussion', 'orchestral', 'timpani', 'marimba', 'cymbals', 'iowa'],
    description: 'University of Iowa orchestral and concert percussion collection.',
    defaultMacros: drumMacros(58, 56, 48, 36),
  },
  vsco: {
    name: 'VSCO 2 CE Full Orchestra',
    category: 'Strings',
    synthProfile: 'strings',
    pitchRange: ['C1', 'C8'],
    tags: ['orchestra', 'strings', 'brass', 'winds', 'vsco', 'cinematic'],
    description: 'Versilian Studios Chamber Orchestra 2 Community Edition full orchestral bank.',
    defaultMacros: synthMacros(62, 12, 36, 60),
    favorite: true,
  },
  vsco_strings: {
    name: 'VSCO 2 CE Strings',
    category: 'Strings',
    synthProfile: 'strings',
    pitchRange: ['C2', 'C7'],
    tags: ['strings', 'violin', 'viola', 'cello', 'contrabass', 'vsco', 'chamber'],
    description: 'Dedicated chamber strings section presets from VSCO 2 Community Edition.',
    defaultMacros: synthMacros(60, 10, 44, 64),
  },
  vsco_extra: {
    name: 'VSCO 2 CE Solo & Harp Extra',
    category: 'Strings',
    synthProfile: 'strings',
    pitchRange: ['C1', 'C7'],
    tags: ['harp', 'solo', 'orchestral', 'vsco', 'cinematic', 'extra'],
    description: 'Additional solo instruments, harp, and ensemble articulations from VSCO 2 CE.',
    defaultMacros: synthMacros(64, 12, 24, 58),
  },
  vsco_colors: {
    name: 'VSCO 2 CE Orchestral Colors',
    category: 'FX',
    synthProfile: 'pad',
    pitchRange: ['C1', 'C7'],
    tags: ['textures', 'orchestral', 'fx', 'colors', 'vsco', 'ambient'],
    description: 'Special orchestral textures, sustains, and tonal colors from VSCO 2 CE.',
    defaultMacros: synthMacros(54, 18, 52, 70),
  },
  vcsl: {
    name: 'VCSL World & Historical Ensemble',
    category: 'Strings',
    synthProfile: 'strings',
    pitchRange: ['C1', 'C7'],
    tags: ['vcsl', 'world', 'historical', 'ensemble', 'chamber', 'acoustic'],
    description: 'Versilian Community Sample Library historical, folk, and chamber instruments.',
    defaultMacros: synthMacros(60, 14, 28, 52),
  },
  cello_bigcat: {
    name: 'Bigcat Solo Cello',
    category: 'Strings',
    synthProfile: 'strings',
    pitchRange: ['C2', 'A5'],
    tags: ['cello', 'solo', 'strings', 'karoryfer', 'bigcat', 'expressive'],
    description: 'Expressive solo cello by Karoryfer and bigcat instruments.',
    defaultMacros: synthMacros(56, 12, 40, 58),
  },
  iowa_strings: {
    name: 'Iowa Solo & Section Strings',
    category: 'Strings',
    synthProfile: 'strings',
    pitchRange: ['C1', 'C7'],
    tags: ['strings', 'violin', 'viola', 'cello', 'bass', 'iowa', 'solo'],
    description: 'University of Iowa MIS solo string recordings (violin, viola, cello, double bass).',
    defaultMacros: synthMacros(58, 10, 42, 60),
  },
  iowa_brass: {
    name: 'Iowa Orchestral Brass',
    category: 'Strings',
    synthProfile: 'pad',
    pitchRange: ['E1', 'C6'],
    tags: ['brass', 'horn', 'trumpet', 'trombone', 'tuba', 'iowa', 'orchestral'],
    description: 'University of Iowa MIS orchestral brass collection (horn, trumpet, trombone, tuba).',
    defaultMacros: synthMacros(66, 16, 22, 46),
  },
  iowa_winds: {
    name: 'Iowa Woodwinds',
    category: 'Strings',
    synthProfile: 'lead',
    pitchRange: ['B1', 'C7'],
    tags: ['woodwinds', 'flute', 'clarinet', 'oboe', 'bassoon', 'sax', 'iowa'],
    description: 'University of Iowa MIS woodwinds (flute, oboe, clarinet, bassoon, saxophone).',
    defaultMacros: synthMacros(64, 14, 18, 44),
  },
};

function getRootsStorePath(): string {
  try {
    // Dynamic require avoids crashing if libraryScanner is tested in plain Node outside Electron.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const electronMod = require('electron') as { app?: { getPath?: (name: string) => string } };
    const userData = electronMod?.app?.getPath?.('userData');
    if (userData) {
      return path.join(userData, ROOTS_FILENAME);
    }
  } catch {
    // Fallback when running under plain Node CLI verification.
  }
  return path.join(os.homedir(), '.cadence-daw', ROOTS_FILENAME);
}

async function statSafe(targetPath: string): Promise<import('node:fs').Stats | null> {
  if (!targetPath) return null;
  try {
    return await fs.stat(targetPath);
  } catch {
    return null;
  }
}

async function checkTool(targetPath: string, version?: string): Promise<RuntimeToolInfo> {
  const st = await statSafe(targetPath);
  return {
    ok: st !== null,
    path: targetPath,
    ...(version ? { version } : {}),
  };
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function shortPathHash(target: string, len = 12): string {
  return crypto.createHash('sha1').update(target).digest('hex').slice(0, len);
}

async function locateConfigFile(): Promise<{ configPath: string; config: LocalConfigJson }> {
  const candidates = [
    process.env.CADENCE_RUNTIME_CONFIG,
    STUDIO_CONFIG_PATH,
    FALLBACK_CONFIG_PATH,
  ].filter((p): p is string => Boolean(p));

  for (const candidate of candidates) {
    try {
      const raw = await fs.readFile(candidate, 'utf8');
      const parsed = JSON.parse(raw) as LocalConfigJson;
      return { configPath: candidate, config: parsed };
    } catch {
      // Try next candidate
    }
  }
  return { configPath: STUDIO_CONFIG_PATH, config: {} };
}

/**
 * Pure-Node RIFF `sfbk` `phdr` header parser for .sf2 and .sf3 SoundFonts.
 * Reads only RIFF/LIST/pdta chunk headers and the `phdr` preset table.
 */
export async function parseSf2Presets(filePath: string): Promise<SoundPresetEntry[]> {
  let fh: fs.FileHandle | null = null;
  try {
    fh = await fs.open(filePath, 'r');
    const stat = await fh.stat();
    const fileSize = stat.size;
    if (fileSize < 12) return [];

    const riffHeader = Buffer.allocUnsafe(12);
    const { bytesRead: headerRead } = await fh.read(riffHeader, 0, 12, 0);
    if (headerRead < 12) return [];
    if (riffHeader.toString('ascii', 0, 4) !== 'RIFF' || riffHeader.toString('ascii', 8, 12) !== 'sfbk') {
      return [];
    }

    const riffEnd = Math.min(fileSize, 8 + riffHeader.readUInt32LE(4));
    const chunkBuf = Buffer.allocUnsafe(12);
    let offset = 12;

    while (offset + 8 <= riffEnd) {
      const { bytesRead } = await fh.read(chunkBuf, 0, 8, offset);
      if (bytesRead < 8) break;

      const chunkId = chunkBuf.toString('ascii', 0, 4);
      const chunkSize = chunkBuf.readUInt32LE(4);
      const payloadStart = offset + 8;
      const chunkEnd = Math.min(riffEnd, payloadStart + chunkSize);

      if (chunkId === 'LIST' && chunkSize >= 4 && payloadStart + 4 <= riffEnd) {
        const { bytesRead: typeRead } = await fh.read(chunkBuf, 0, 4, payloadStart);
        if (typeRead === 4 && chunkBuf.toString('ascii', 0, 4) === 'pdta') {
          let subOffset = payloadStart + 4;
          while (subOffset + 8 <= chunkEnd) {
            const { bytesRead: subRead } = await fh.read(chunkBuf, 0, 8, subOffset);
            if (subRead < 8) break;

            const subId = chunkBuf.toString('ascii', 0, 4);
            const subSize = chunkBuf.readUInt32LE(4);
            const subPayloadStart = subOffset + 8;

            const MAX_PHDR_BYTES = 8 * 1024 * 1024;
            if (subId === 'phdr' && subSize >= 38) {
              if (subSize > MAX_PHDR_BYTES) return [];
              const safeSize = Math.min(subSize, chunkEnd - subPayloadStart, MAX_PHDR_BYTES);
              const phdrBuf = Buffer.allocUnsafe(safeSize);
              const { bytesRead: phdrRead } = await fh.read(phdrBuf, 0, safeSize, subPayloadStart);
              const recordCount = Math.floor(phdrRead / 38);
              const presets: SoundPresetEntry[] = [];

              for (let i = 0; i < recordCount; i++) {
                const base = i * 38;
                const nameSlice = phdrBuf.subarray(base, base + 20);
                const nullIdx = nameSlice.indexOf(0);
                const name = nameSlice
                  .subarray(0, nullIdx >= 0 ? nullIdx : 20)
                  .toString('latin1')
                  .trim();
                const program = phdrBuf.readUInt16LE(base + 20);
                const bank = phdrBuf.readUInt16LE(base + 22);

                // Final record in `phdr` is the SoundFont `EOP` sentinel.
                if (i === recordCount - 1 && (name.trim().toUpperCase() === 'EOP' || name === '')) {
                  continue;
                }
                if (!name) continue;
                presets.push({ name, bank, program });
              }

              presets.sort((a, b) => a.bank - b.bank || a.program - b.program);
              return presets;
            }

            subOffset = subPayloadStart + subSize + (subSize & 1);
          }
        }
      }

      offset = payloadStart + chunkSize + (chunkSize & 1);
    }

    return [];
  } catch {
    return [];
  } finally {
    await fh?.close().catch(() => {});
  }
}

function mapSurgeFolder(folder: string): {
  category: SoundCategory;
  synthProfile: SynthProfile;
  pitchRange: [string, string];
  defaultMacros: InstrumentMacro[];
} {
  switch (folder) {
    case 'Basses':
      return {
        category: 'Bass',
        synthProfile: 'bass',
        pitchRange: ['C1', 'G4'],
        defaultMacros: surgeMacros(54, 42, 12, 30),
      };
    case 'Keys':
      return {
        category: 'Keys',
        synthProfile: 'epiano',
        pitchRange: ['C2', 'C7'],
        defaultMacros: surgeMacros(60, 24, 15, 45),
      };
    case 'Leads':
      return {
        category: 'Synth',
        synthProfile: 'lead',
        pitchRange: ['C3', 'C7'],
        defaultMacros: surgeMacros(68, 36, 18, 38),
      };
    case 'Pads':
      return {
        category: 'Synth',
        synthProfile: 'pad',
        pitchRange: ['C2', 'C7'],
        defaultMacros: surgeMacros(50, 28, 62, 68),
      };
    case 'Plucks':
      return {
        category: 'Synth',
        synthProfile: 'pluck',
        pitchRange: ['C2', 'C7'],
        defaultMacros: surgeMacros(64, 30, 8, 42),
      };
    case 'Brass':
    case 'Polysynths':
    case 'Winds':
    default:
      return {
        category: 'Synth',
        synthProfile: 'pad',
        pitchRange: ['C2', 'C7'],
        defaultMacros: surgeMacros(58, 32, 28, 48),
      };
  }
}

function inferCustomItemProfile(filePath: string): {
  category: SoundCategory;
  synthProfile: SynthProfile;
  pitchRange: [string, string];
  defaultMacros: InstrumentMacro[];
} {
  const lower = filePath.toLowerCase();
  if (/drum|perc|kit|808|909|snare|kick/.test(lower)) {
    return {
      category: 'Drums',
      synthProfile: 'drums',
      pitchRange: ['C1', 'C4'],
      defaultMacros: drumMacros(),
    };
  }
  if (/bass|sub|808bass/.test(lower)) {
    return {
      category: 'Bass',
      synthProfile: 'bass',
      pitchRange: ['C1', 'G4'],
      defaultMacros: synthMacros(54, 18, 4, 26),
    };
  }
  if (/guitar|gtr|nylon|strat|tele/.test(lower)) {
    return {
      category: 'Guitar',
      synthProfile: 'pluck',
      pitchRange: ['E2', 'E6'],
      defaultMacros: keysMacros(60, 3, 42, 20),
    };
  }
  if (/string|violin|viola|cello|orch|brass|wind|flute|horn/.test(lower)) {
    return {
      category: 'Strings',
      synthProfile: 'strings',
      pitchRange: ['C2', 'C7'],
      defaultMacros: synthMacros(60, 12, 42, 60),
    };
  }
  if (/piano|epiano|rhodes|wurli|organ|keys|harpsi|clav/.test(lower)) {
    return {
      category: 'Keys',
      synthProfile: /piano/.test(lower) ? 'piano' : 'epiano',
      pitchRange: ['A0', 'C8'],
      defaultMacros: keysMacros(),
    };
  }
  if (lower.endsWith('.fxp') || /synth|lead|pad|pluck|poly|arp/.test(lower)) {
    const profile: SynthProfile = /lead/.test(lower)
      ? 'lead'
      : /pluck/.test(lower)
        ? 'pluck'
        : 'pad';
    return {
      category: 'Synth',
      synthProfile: profile,
      pitchRange: ['C2', 'C7'],
      defaultMacros: lower.endsWith('.fxp') ? surgeMacros() : synthMacros(),
    };
  }
  return {
    category: 'Keys',
    synthProfile: 'piano',
    pitchRange: ['A0', 'C8'],
    defaultMacros: keysMacros(),
  };
}

async function scanDirectoryRecursive(
  dirPath: string,
  depth: number,
  collected: string[],
): Promise<void> {
  if (depth > MAX_SCAN_DEPTH) return;
  let entries: import('node:fs').Dirent[];
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      if (entry.name.startsWith('.')) continue;
      await scanDirectoryRecursive(fullPath, depth + 1, collected);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (ext === '.sf2' || ext === '.sf3' || ext === '.sfz' || ext === '.fxp') {
        collected.push(fullPath);
      }
    }
  }
}

export async function getLibraryRoots(): Promise<string[]> {
  const storePath = getRootsStorePath();
  try {
    const raw = await fs.readFile(storePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const roots: string[] = [];
    for (const item of parsed) {
      if (typeof item !== 'string' || !item.trim()) continue;
      const resolved = path.resolve(item);
      const key = resolved.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        roots.push(resolved);
      }
    }
    return roots;
  } catch {
    return [];
  }
}

async function saveLibraryRoots(roots: string[]): Promise<void> {
  const storePath = getRootsStorePath();
  await fs.mkdir(path.dirname(storePath), { recursive: true });
  await fs.writeFile(storePath, JSON.stringify(roots, null, 2), 'utf8');
}

export async function addLibraryRoot(dirPath: string): Promise<string[]> {
  const resolved = path.resolve(dirPath);
  const current = await getLibraryRoots();
  if (!current.some((root) => root.toLowerCase() === resolved.toLowerCase())) {
    current.push(resolved);
    await saveLibraryRoots(current);
  }
  return current;
}

export async function removeLibraryRoot(dirPath: string): Promise<string[]> {
  const resolved = path.resolve(dirPath);
  const current = await getLibraryRoots();
  const next = current.filter((root) => root.toLowerCase() !== resolved.toLowerCase());
  await saveLibraryRoots(next);
  return next;
}

export async function getRuntimePaths(): Promise<RuntimePaths> {
  const { configPath, config } = await locateConfigFile();
  return {
    configPath,
    pythonPath: process.env.CADENCE_PYTHON_PATH || DEFAULT_PYTHON_PATH,
    fluidsynthPath: config.fluidsynth?.path ?? '',
    ffmpegPath: config.ffmpeg?.path ?? '',
    surgePath: config.surge?.binary || config.surge?.path || '',
    surgePatchesDir: config.surge?.patches || DEFAULT_SURGE_PATCHES_DIR,
    pedalboardPath: config.pedalboard?.path ?? '',
    defaultSoundfontPath: config.soundfont?.path ?? '',
  };
}

export async function scanLocalRuntime(): Promise<RuntimeScanResult> {
  const { configPath, config } = await locateConfigFile();
  const runtimePaths = await getRuntimePaths();

  const [python, fluidsynth, ffmpeg, surge, pedalboard, defaultSoundfont] = await Promise.all([
    checkTool(runtimePaths.pythonPath),
    checkTool(runtimePaths.fluidsynthPath, '2.6.1'),
    checkTool(runtimePaths.ffmpegPath, '9.0.2'),
    checkTool(runtimePaths.surgePath, '1.3.4'),
    checkTool(runtimePaths.pedalboardPath, '0.9.26'),
    checkTool(runtimePaths.defaultSoundfontPath, config.soundfont?.version),
  ]);

  const items: SoundLibraryItem[] = [];
  const seenFilePaths = new Set<string>();

  const soundfontEntries: Array<{ key: string; filePath: string }> = [];
  const rawSoundfontMap = new Map<string, string>();
  if (config.soundfont?.path) {
    rawSoundfontMap.set('soundfont', config.soundfont.path);
  }
  if (config.soundfonts) {
    for (const [key, entry] of Object.entries(config.soundfonts)) {
      if (entry?.path) {
        rawSoundfontMap.set(key, entry.path);
      }
    }
  }
  for (const key of Object.keys(CURATED_SOUNDFONTS)) {
    const filePath = rawSoundfontMap.get(key);
    if (filePath) {
      soundfontEntries.push({ key, filePath });
      rawSoundfontMap.delete(key);
    }
  }
  for (const [key, filePath] of rawSoundfontMap.entries()) {
    soundfontEntries.push({ key, filePath });
  }

  let sf2BankCount = 0;
  let sf2PresetCount = 0;

  const scannedSoundfonts = await Promise.all(
    soundfontEntries.map(async ({ key, filePath }): Promise<SoundLibraryItem | null> => {
      const st = await statSafe(filePath);
      if (!st || !st.isFile()) return null;

      const presets = await parseSf2Presets(filePath);
      const defaultPreset = presets[0];
      const meta = CURATED_SOUNDFONTS[key];

      return {
        id: `sf_${key}`,
        name: meta?.name ?? path.basename(filePath, path.extname(filePath)),
        category: meta?.category ?? 'Keys',
        source: 'sf2',
        filePath,
        fileSizeLabel: formatFileSize(st.size),
        bank: defaultPreset?.bank ?? 0,
        program: defaultPreset?.program ?? 0,
        presets,
        runtimeKey: key,
        pitchRange: meta?.pitchRange ?? ['A0', 'C8'],
        tags: meta?.tags ?? ['sf2', key],
        description: meta?.description ?? `SoundFont bank (${key}).`,
        favorite: Boolean(meta?.favorite),
        synthProfile: meta?.synthProfile ?? 'piano',
        defaultMacros: meta?.defaultMacros ?? keysMacros(),
      };
    }),
  );

  for (const item of scannedSoundfonts) {
    if (!item || !item.filePath) continue;
    seenFilePaths.add(path.resolve(item.filePath).toLowerCase());
    sf2BankCount += 1;
    sf2PresetCount += Math.max(1, item.presets?.length ?? 0);
    items.push(item);
  }

  // Index curated Surge XT .fxp patches from files.json
  let surgePatchCount = 0;
  const surgePatchesDir = runtimePaths.surgePatchesDir;
  const surgeIndexPath = path.join(surgePatchesDir, 'files.json');

  try {
    const rawIndex = await fs.readFile(surgeIndexPath, 'utf8');
    const parsedIndex = JSON.parse(rawIndex) as SurgeFilesIndex;
    const filesMap = parsedIndex.files ?? {};

    for (const [relPath, metaTuple] of Object.entries(filesMap)) {
      const fullPath = path.join(surgePatchesDir, ...relPath.split('/'));
      const st = await statSafe(fullPath);
      if (!st || !st.isFile()) continue;

      seenFilePaths.add(path.resolve(fullPath).toLowerCase());

      const parts = relPath.split('/');
      const folder = parts.length > 1 ? parts[0] : 'Polysynths';
      const patchName = path.basename(relPath, path.extname(relPath));
      const slug = slugify(relPath.replace(/\.fxp$/i, ''));
      const patchIdSuffix = slug || shortPathHash(relPath.toLowerCase(), 12);
      const mapped = mapSurgeFolder(folder);
      const sizeBytes = Array.isArray(metaTuple) && typeof metaTuple[0] === 'number' ? metaTuple[0] : st.size;

      surgePatchCount += 1;
      items.push({
        id: `surge_${patchIdSuffix}`,
        name: patchName,
        category: mapped.category,
        source: 'surge',
        filePath: fullPath,
        fileSizeLabel: formatFileSize(sizeBytes),
        pitchRange: mapped.pitchRange,
        tags: [
          'surge',
          'surge-xt',
          folder.toLowerCase(),
          ...patchName.toLowerCase().split(/\s+/).filter(Boolean),
        ],
        description: `Surge XT curated ${folder} patch (${patchName}).`,
        favorite: false,
        synthProfile: mapped.synthProfile,
        defaultMacros: mapped.defaultMacros,
      });
    }
  } catch {
    // Surge patches index unavailable; continue gracefully.
  }

  // Scan user-configured library roots (max depth 3)
  const roots = await getLibraryRoots();
  for (const root of roots) {
    const discoveredFiles: string[] = [];
    await scanDirectoryRecursive(root, 0, discoveredFiles);

    for (const filePath of discoveredFiles) {
      const normalized = path.resolve(filePath).toLowerCase();
      if (seenFilePaths.has(normalized)) continue;
      seenFilePaths.add(normalized);

      const st = await statSafe(filePath);
      if (!st || !st.isFile()) continue;

      const ext = path.extname(filePath).toLowerCase();
      const baseName = path.basename(filePath, ext);
      const inferred = inferCustomItemProfile(filePath);
      const slug = slugify(baseName);
      const hash12 = shortPathHash(normalized, 12);
      const idSuffix = `${hash12}_${slug || 'custom'}`;

      if (ext === '.sf2' || ext === '.sf3') {
        const presets = await parseSf2Presets(filePath);
        const first = presets[0];
        sf2BankCount += 1;
        sf2PresetCount += Math.max(1, presets.length);
        items.push({
          id: `user_sf_${idSuffix}`,
          name: baseName,
          category: inferred.category,
          source: 'sf2',
          filePath,
          fileSizeLabel: formatFileSize(st.size),
          bank: first?.bank ?? 0,
          program: first?.program ?? 0,
          presets,
          pitchRange: inferred.pitchRange,
          tags: ['custom', ext.slice(1), inferred.category.toLowerCase()],
          description: `Custom SoundFont from ${path.basename(root)}.`,
          favorite: false,
          synthProfile: inferred.synthProfile,
          defaultMacros: inferred.defaultMacros,
        });
      } else if (ext === '.sfz') {
        items.push({
          id: `user_sfz_${idSuffix}`,
          name: baseName,
          category: inferred.category,
          source: 'sfz',
          filePath,
          fileSizeLabel: formatFileSize(st.size),
          pitchRange: inferred.pitchRange,
          tags: ['custom', 'sfz', inferred.category.toLowerCase()],
          description: `Custom SFZ instrument from ${path.basename(root)}.`,
          favorite: false,
          synthProfile: inferred.synthProfile,
          defaultMacros: inferred.defaultMacros,
        });
      } else if (ext === '.fxp') {
        surgePatchCount += 1;
        items.push({
          id: `user_surge_${idSuffix}`,
          name: baseName,
          category: inferred.category,
          source: 'surge',
          filePath,
          fileSizeLabel: formatFileSize(st.size),
          pitchRange: inferred.pitchRange,
          tags: ['custom', 'surge', 'fxp', inferred.category.toLowerCase()],
          description: `Custom Surge XT patch from ${path.basename(root)}.`,
          favorite: false,
          synthProfile: inferred.synthProfile,
          defaultMacros: surgeMacros(),
        });
      }
    }
  }

  const status: RuntimeStatus = {
    configPath,
    python,
    fluidsynth,
    ffmpeg,
    surge,
    pedalboard,
    defaultSoundfont,
    sf2BankCount,
    sf2PresetCount,
    surgePatchCount,
  };

  return {
    status,
    items,
    roots,
  };
}
