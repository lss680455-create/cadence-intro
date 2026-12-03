import { buildFxInstance, nextId } from '../data/demoProject';
import type {
  CcEvent,
  CcNumber,
  MidiClip,
  MidiNote,
  NoteRoot,
  Project,
  ScaleType,
  SectionMarker,
  SoundCategory,
  SoundLibraryItem,
  Track,
} from '../types/daw';
import { getQuarterBeatsPerBar } from '../utils/musicTheory';

const TRACK_COLORS = [
  '#60a5fa',
  '#34d399',
  '#f59e0b',
  '#a78bfa',
  '#f472b6',
  '#38bdf8',
  '#fb7185',
  '#4ade80',
];

const MARKER_COLORS = ['#64748b', '#3b82f6', '#8b5cf6', '#10b981', '#f59e0b'];

const MELODIC_CHANNELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15];

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_LOOKUP = (() => {
  const table = new Int16Array(256);
  table.fill(-1);
  for (let i = 0; i < B64_ALPHABET.length; i += 1) {
    table[B64_ALPHABET.charCodeAt(i)] = i;
  }
  table['='.charCodeAt(0)] = -2;
  return table;
})();

const MAJOR_KEY_TO_SF: Record<NoteRoot, number> = {
  C: 0,
  'C#': -5,
  D: 2,
  'D#': -3,
  E: 4,
  F: -1,
  'F#': 6,
  G: 1,
  'G#': -4,
  A: 3,
  'A#': -2,
  B: 5,
};

const MINOR_KEY_TO_SF: Record<NoteRoot, number> = {
  A: 0,
  E: 1,
  B: 2,
  'F#': 3,
  'C#': 4,
  'G#': 5,
  'D#': 6,
  'A#': -5,
  F: -4,
  C: -3,
  G: -2,
  D: -1,
};

const SF_TO_MAJOR_KEY: Record<number, NoteRoot> = {
  '-7': 'B',
  '-6': 'F#',
  '-5': 'C#',
  '-4': 'G#',
  '-3': 'D#',
  '-2': 'A#',
  '-1': 'F',
  0: 'C',
  1: 'G',
  2: 'D',
  3: 'A',
  4: 'E',
  5: 'B',
  6: 'F#',
  7: 'C#',
};

const SF_TO_MINOR_KEY: Record<number, NoteRoot> = {
  '-7': 'G#',
  '-6': 'D#',
  '-5': 'A#',
  '-4': 'F',
  '-3': 'C',
  '-2': 'G',
  '-1': 'D',
  0: 'A',
  1: 'E',
  2: 'B',
  3: 'F#',
  4: 'C#',
  5: 'G#',
  6: 'D#',
  7: 'A#',
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function clamp7(v: number): number {
  return clamp(Math.round(v), 0, 127);
}

/** Browser- and Node-safe Base64 encoder for arbitrary Uint8Array payloads. */
export function uint8ToBase64(bytes: Uint8Array): string {
  const len = bytes.length;
  if (len === 0) return '';
  let out = '';
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const hasB1 = i + 1 < len;
    const hasB2 = i + 2 < len;
    const b1 = hasB1 ? bytes[i + 1] : 0;
    const b2 = hasB2 ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += B64_ALPHABET[(triplet >> 18) & 0x3f];
    out += B64_ALPHABET[(triplet >> 12) & 0x3f];
    out += hasB1 ? B64_ALPHABET[(triplet >> 6) & 0x3f] : '=';
    out += hasB2 ? B64_ALPHABET[triplet & 0x3f] : '=';
  }
  return out;
}

/** Browser- and Node-safe Base64 decoder returning a fresh Uint8Array. */
export function base64ToUint8(b64: string): Uint8Array {
  const clean = b64.replace(/[\s\-_]/g, (ch) => (ch === '-' ? '+' : ch === '_' ? '/' : ''));
  if (clean.length === 0) return new Uint8Array(0);

  const values: number[] = [];
  for (let i = 0; i < clean.length; i += 1) {
    const code = clean.charCodeAt(i);
    if (code >= 256) continue;
    const val = B64_LOOKUP[code];
    if (val === -2) break; // '=' padding
    if (val >= 0) values.push(val);
  }

  const byteLen = Math.floor((values.length * 3) / 4);
  const out = new Uint8Array(byteLen);
  let outIdx = 0;
  for (let i = 0; i + 1 < values.length; i += 4) {
    const v0 = values[i];
    const v1 = values[i + 1];
    const v2 = i + 2 < values.length ? values[i + 2] : 0;
    const v3 = i + 3 < values.length ? values[i + 3] : 0;

    if (outIdx < byteLen) out[outIdx++] = ((v0 << 2) | (v1 >> 4)) & 0xff;
    if (i + 2 < values.length && outIdx < byteLen) out[outIdx++] = (((v1 & 0x0f) << 4) | (v2 >> 2)) & 0xff;
    if (i + 3 < values.length && outIdx < byteLen) out[outIdx++] = (((v2 & 0x03) << 6) | v3) & 0xff;
  }
  return out;
}

const textEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
const textDecoder = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8', { fatal: false }) : null;

function encodeUtf8(str: string): number[] {
  if (textEncoder) {
    return Array.from(textEncoder.encode(str));
  }
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i += 1) {
    bytes.push(str.charCodeAt(i) & 0xff);
  }
  return bytes;
}

function decodeUtf8(bytes: Uint8Array): string {
  if (textDecoder) {
    return textDecoder.decode(bytes);
  }
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function encodeVlq(value: number): number[] {
  let v = Math.max(0, Math.floor(value));
  const out = [v & 0x7f];
  v >>>= 7;
  while (v > 0) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.reverse();
  return out;
}

function pushUint16BE(buf: number[], val: number): void {
  buf.push((val >> 8) & 0xff, val & 0xff);
}

function pushUint32BE(buf: number[], val: number): void {
  buf.push((val >>> 24) & 0xff, (val >>> 16) & 0xff, (val >>> 8) & 0xff, val & 0xff);
}

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    (((bytes[offset] ?? 0) << 24) |
      ((bytes[offset + 1] ?? 0) << 16) |
      ((bytes[offset + 2] ?? 0) << 8) |
      (bytes[offset + 3] ?? 0)) >>>
    0
  );
}

function volumeDbToCc7(volumeDb: number): number {
  if (volumeDb <= -60) return 0;
  return clamp7(100 * Math.pow(10, clamp(volumeDb, -60, 6) / 40));
}

function cc7ToVolumeDb(cc: number): number {
  if (cc <= 0) return -60;
  return clamp(Math.round(40 * Math.log10(cc / 100) * 10) / 10, -60, 6);
}

function panToCc10(pan: number): number {
  return clamp7(((clamp(pan, -100, 100) + 100) / 200) * 127);
}

function cc10ToPan(cc: number): number {
  if (cc === 64) return 0;
  return clamp(Math.round((cc / 127) * 200 - 100), -100, 100);
}

function isMinorScale(scale: ScaleType): boolean {
  return scale === 'Minor' || scale === 'Dorian' || scale === 'Harmonic Minor' || scale === 'Pentatonic Minor';
}

function encodeKeySignature(keyRoot: NoteRoot, scale: ScaleType): [number, number] {
  const minor = isMinorScale(scale);
  const sf = minor ? (MINOR_KEY_TO_SF[keyRoot] ?? 0) : (MAJOR_KEY_TO_SF[keyRoot] ?? 0);
  return [sf & 0xff, minor ? 1 : 0];
}

function decodeKeySignature(sfByte: number, miByte: number): { keyRoot: NoteRoot; scale: ScaleType } {
  const sf = sfByte > 127 ? sfByte - 256 : sfByte;
  const clampedSf = clamp(sf, -7, 7);
  if (miByte === 1) {
    return { keyRoot: SF_TO_MINOR_KEY[clampedSf] ?? 'A', scale: 'Minor' };
  }
  return { keyRoot: SF_TO_MAJOR_KEY[clampedSf] ?? 'C', scale: 'Major' };
}

interface SmfEvent {
  tick: number;
  rank: number;
  bytes: number[];
}

function serializeTrackChunk(events: SmfEvent[]): number[] {
  const sorted = [...events].sort((a, b) => a.tick - b.tick || a.rank - b.rank);
  const body: number[] = [];
  let prevTick = 0;
  for (const ev of sorted) {
    const tick = Math.max(prevTick, ev.tick);
    const delta = tick - prevTick;
    prevTick = tick;
    body.push(...encodeVlq(delta), ...ev.bytes);
  }
  // End of Track meta event
  body.push(0x00, 0xff, 0x2f, 0x00);

  const chunk: number[] = [0x4d, 0x54, 0x72, 0x6b]; // 'MTrk'
  pushUint32BE(chunk, body.length);
  chunk.push(...body);
  return chunk;
}

function makeMetaEvent(metaType: number, payload: number[]): number[] {
  return [0xff, metaType & 0x7f, ...encodeVlq(payload.length), ...payload];
}

/**
 * Encodes a Cadence Project into a Standard MIDI File (SMF Format 1).
 */
export function encodeProjectToSmf(project: Project, soundLibrary: SoundLibraryItem[]): Uint8Array {
  const ppq = clamp(Math.round(project.meta.ppq || 480), 1, 32767);
  const beatsPerBar = getQuarterBeatsPerBar(project.meta.timeSignature);
  const [tsNum, tsDen] = project.meta.timeSignature;

  // Track 0: Conductor
  const conductorEvents: SmfEvent[] = [];
  conductorEvents.push({
    tick: 0,
    rank: 0,
    bytes: makeMetaEvent(0x03, encodeUtf8(project.meta.name || 'Cadence Project')),
  });

  const usPerQuarter = Math.max(1, Math.min(0xffffff, Math.round(60_000_000 / Math.max(20, project.meta.bpm))));
  conductorEvents.push({
    tick: 0,
    rank: 1,
    bytes: [0xff, 0x51, 0x03, (usPerQuarter >> 16) & 0xff, (usPerQuarter >> 8) & 0xff, usPerQuarter & 0xff],
  });

  const dd = Math.max(0, Math.round(Math.log2(Math.max(1, tsDen))));
  const ccMetronome = tsDen === 8 && tsNum % 3 === 0 ? 36 : 24;
  conductorEvents.push({
    tick: 0,
    rank: 2,
    bytes: [0xff, 0x58, 0x04, tsNum & 0xff, dd & 0xff, ccMetronome, 8],
  });

  const [sfByte, miByte] = encodeKeySignature(project.meta.keyRoot, project.meta.scale);
  conductorEvents.push({
    tick: 0,
    rank: 3,
    bytes: [0xff, 0x59, 0x02, sfByte, miByte],
  });

  for (const marker of project.markers) {
    const tick = Math.max(0, Math.round((marker.bar - 1) * beatsPerBar * ppq));
    conductorEvents.push({
      tick,
      rank: 4,
      bytes: makeMetaEvent(0x06, encodeUtf8(marker.label)),
    });
  }

  const trackChunks: number[][] = [serializeTrackChunk(conductorEvents)];

  let melodicChannelIdx = 0;
  for (const track of project.tracks) {
    const sound = soundLibrary.find((s) => s.id === track.instrumentId);
    const rawBank = Math.round(track.bank ?? sound?.bank ?? 0);
    const isDrums = track.type === 'drums' || rawBank === 128;
    const ch = isDrums
      ? 9
      : MELODIC_CHANNELS[melodicChannelIdx++ % MELODIC_CHANNELS.length];
    const cc0Bank = ch === 9 && rawBank === 128 ? 0 : clamp7(rawBank);
    const program = clamp7(track.program ?? sound?.program ?? 0);

    const events: SmfEvent[] = [
      { tick: 0, rank: 0, bytes: makeMetaEvent(0x03, encodeUtf8(track.name || 'Track')) },
      { tick: 0, rank: 1, bytes: [0xb0 | ch, 0, cc0Bank] },
      { tick: 0, rank: 2, bytes: [0xb0 | ch, 32, 0] },
      { tick: 0, rank: 3, bytes: [0xc0 | ch, program] },
      { tick: 0, rank: 4, bytes: [0xb0 | ch, 7, volumeDbToCc7(track.volumeDb)] },
      { tick: 0, rank: 5, bytes: [0xb0 | ch, 10, panToCc10(track.pan)] },
      { tick: 0, rank: 6, bytes: [0xb0 | ch, 91, clamp7((track.sendReverb / 100) * 127)] },
      { tick: 0, rank: 7, bytes: [0xb0 | ch, 94, clamp7((track.sendDelay / 100) * 127)] },
    ];

    const trackClips = project.clips.filter((c) => c.trackId === track.id && !c.muted);
    for (const clip of trackClips) {
      const clipStartBeats = (clip.startBar - 1) * beatsPerBar;
      const clipLengthBeats = Math.max(0, clip.lengthBars * beatsPerBar);
      if (clipLengthBeats <= 0) continue;

      const hasExplicitLoop = Boolean(clip.loopLengthBars && clip.loopLengthBars > 0 && clip.loopLengthBars < clip.lengthBars);
      const loopBeats = hasExplicitLoop ? (clip.loopLengthBars as number) * beatsPerBar : clipLengthBeats;
      const numRepeats = hasExplicitLoop ? Math.ceil(clipLengthBeats / loopBeats) : 1;
      const transpose = clip.transposeSemitones ?? 0;

      for (let rep = 0; rep < numRepeats; rep += 1) {
        const repOffsetBeats = rep * loopBeats;

        for (const note of clip.notes) {
          if (note.muted || note.startBeat < 0) continue;
          if (hasExplicitLoop && note.startBeat >= loopBeats) continue;
          const relStart = repOffsetBeats + note.startBeat;
          if (relStart >= clipLengthBeats) continue;

          const relEnd = Math.min(
            clipLengthBeats,
            repOffsetBeats + loopBeats,
            relStart + Math.max(0.01, note.durationBeats),
          );
          const startTick = Math.max(0, Math.round((clipStartBeats + relStart) * ppq));
          const endTick = Math.max(startTick + 1, Math.round((clipStartBeats + relEnd) * ppq));
          const pitch = clamp7(note.pitch + transpose);
          const velocity = clamp(Math.round(note.velocity), 1, 127);

          events.push({ tick: startTick, rank: 20, bytes: [0x90 | ch, pitch, velocity] });
          events.push({ tick: endTick, rank: 10, bytes: [0x80 | ch, pitch, 0] });
        }

        for (const ccEv of clip.ccEvents) {
          if (ccEv.beat < 0) continue;
          if (hasExplicitLoop && ccEv.beat >= loopBeats) continue;
          const relBeat = repOffsetBeats + ccEv.beat;
          if (relBeat >= clipLengthBeats) continue;

          const tick = Math.max(0, Math.round((clipStartBeats + relBeat) * ppq));
          const val = clamp7(ccEv.value);
          if (ccEv.cc === -1) {
            const raw14 = val === 64 ? 8192 : clamp(Math.round((val / 127) * 16383), 0, 16383);
            events.push({ tick, rank: 15, bytes: [0xe0 | ch, raw14 & 0x7f, (raw14 >> 7) & 0x7f] });
          } else {
            events.push({ tick, rank: 15, bytes: [0xb0 | ch, ccEv.cc & 0x7f, val] });
          }
        }
      }
    }

    trackChunks.push(serializeTrackChunk(events));
  }

  const header: number[] = [0x4d, 0x54, 0x68, 0x64]; // 'MThd'
  pushUint32BE(header, 6);
  pushUint16BE(header, 1); // Format 1
  pushUint16BE(header, trackChunks.length);
  pushUint16BE(header, ppq);

  let totalSize = header.length;
  for (const chunk of trackChunks) totalSize += chunk.length;
  const result = new Uint8Array(totalSize);
  let offset = 0;
  result.set(header, offset);
  offset += header.length;
  for (const chunk of trackChunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

interface ParsedNote {
  pitch: number;
  startTick: number;
  endTick: number;
  velocity: number;
}

interface ParsedCc {
  cc: Exclude<CcNumber, 0>;
  tick: number;
  value: number;
}

interface ChannelState {
  channel: number;
  trackName?: string;
  bank: number;
  program: number;
  volumeCc?: number;
  panCc?: number;
  reverbCc?: number;
  delayCc?: number;
  notes: ParsedNote[];
  ccEvents: ParsedCc[];
  activeNotes: Map<number, Array<{ startTick: number; velocity: number }>>;
  maxTick: number;
}

function gmProgramToCategory(program: number): SoundCategory {
  if (program <= 23) return 'Keys';
  if (program <= 31) return 'Guitar';
  if (program <= 39) return 'Bass';
  if (program <= 55) return 'Strings';
  if (program <= 95) return 'Synth';
  if (program <= 103) return 'FX';
  if (program <= 111) return 'Guitar';
  if (program <= 119) return 'Drums';
  return 'FX';
}

function matchSoundForChannel(
  isDrums: boolean,
  bank: number,
  program: number,
  soundLibrary: SoundLibraryItem[],
): SoundLibraryItem | undefined {
  if (soundLibrary.length === 0) return undefined;
  if (isDrums) {
    return (
      soundLibrary.find((s) => s.category === 'Drums' && s.bank === bank && s.program === program) ??
      soundLibrary.find((s) => s.category === 'Drums' && s.program === program) ??
      soundLibrary.find((s) => s.category === 'Drums' || s.synthProfile === 'drums') ??
      soundLibrary[0]
    );
  }

  // Exact bank + program match on item or its preset list
  const exact = soundLibrary.find(
    (s) =>
      s.category !== 'Drums' &&
      ((s.bank === bank && s.program === program) ||
        s.presets?.some((p) => p.bank === bank && p.program === program)),
  );
  if (exact) return exact;

  // Program-only match
  const byProg = soundLibrary.find(
    (s) =>
      s.category !== 'Drums' &&
      (s.program === program || s.presets?.some((p) => p.program === program)),
  );
  if (byProg) return byProg;

  // GM category match (with electric piano preference for GM 4-5)
  const category = gmProgramToCategory(program);
  if (category === 'Keys' && (program === 4 || program === 5)) {
    const ep = soundLibrary.find((s) => s.category === 'Keys' && s.synthProfile === 'epiano');
    if (ep) return ep;
  }
  return soundLibrary.find((s) => s.category === category) ?? soundLibrary[0];
}

function cleanBaseName(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  const stripped = base.replace(/\.(mid|midi)$/i, '').trim();
  return stripped || 'Imported MIDI';
}

/**
 * Decodes an SMF Format 0 or Format 1 binary buffer into a Cadence Project.
 */
export function decodeSmfToProject(
  bytes: Uint8Array,
  fileName: string,
  soundLibrary: SoundLibraryItem[],
): Project {
  if (bytes.length < 14) {
    throw new Error('Invalid MIDI file: file is too short.');
  }
  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (magic !== 'MThd') {
    throw new Error('Invalid MIDI file: missing MThd header.');
  }

  const headerLen = readUint32BE(bytes, 4);
  if (headerLen < 6 || 8 + headerLen > bytes.length) {
    throw new Error('Invalid MIDI file: corrupted MThd header length.');
  }

  const format = readUint16BE(bytes, 8);
  if (format !== 0 && format !== 1 && format !== 2) {
    throw new Error(`Unsupported SMF format: ${format}`);
  }
  const ntrks = readUint16BE(bytes, 10);
  const division = readUint16BE(bytes, 12);
  let ppq = 480;
  if ((division & 0x8000) === 0) {
    ppq = Math.max(1, division);
  } else {
    const fps = 256 - ((division >> 8) & 0xff);
    const subframes = division & 0xff;
    ppq = Math.max(1, Math.round((fps * subframes) / 2));
  }

  let bpm: number | null = null;
  let timeSignature: [number, number] = [4, 4];
  let hasTimeSig = false;
  let keyRoot: NoteRoot = 'C';
  let scale: ScaleType = 'Minor';
  let hasKeySig = false;
  let conductorName: string | undefined;
  const rawMarkers: { tick: number; label: string }[] = [];
  const allChannelBuckets: ChannelState[] = [];

  let pos = 8 + headerLen;
  let parsedTracks = 0;

  while (pos + 8 <= bytes.length && parsedTracks < ntrks) {
    const chunkId = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
    const chunkLen = readUint32BE(bytes, pos + 4);
    const chunkStart = pos + 8;
    const chunkEnd = Math.min(bytes.length, chunkStart + chunkLen);
    pos = chunkEnd;

    if (chunkId !== 'MTrk') {
      continue;
    }
    parsedTracks += 1;

    const perChannel = new Map<number, ChannelState>();
    const getBucket = (ch: number): ChannelState => {
      let bucket = perChannel.get(ch);
      if (!bucket) {
        bucket = {
          channel: ch,
          bank: 0,
          program: 0,
          notes: [],
          ccEvents: [],
          activeNotes: new Map(),
          maxTick: 0,
        };
        perChannel.set(ch, bucket);
      }
      return bucket;
    };

    let trackName: string | undefined;
    let cursor = chunkStart;
    let tick = 0;
    let runningStatus = 0;

    while (cursor < chunkEnd) {
      // Read VLQ delta time
      let delta = 0;
      for (let i = 0; i < 4 && cursor < chunkEnd; i += 1) {
        const b = bytes[cursor++];
        delta = (delta << 7) | (b & 0x7f);
        if ((b & 0x80) === 0) break;
      }
      tick += delta;

      if (cursor >= chunkEnd) break;
      const peek = bytes[cursor];

      if (peek === 0xff) {
        cursor += 1;
        if (cursor >= chunkEnd) break;
        const metaType = bytes[cursor++];
        let metaLen = 0;
        for (let i = 0; i < 4 && cursor < chunkEnd; i += 1) {
          const b = bytes[cursor++];
          metaLen = (metaLen << 7) | (b & 0x7f);
          if ((b & 0x80) === 0) break;
        }
        const dataStart = cursor;
        const dataEnd = Math.min(chunkEnd, dataStart + metaLen);
        const metaData = bytes.subarray(dataStart, dataEnd);
        cursor = dataEnd;
        runningStatus = 0;

        if (metaType === 0x2f) {
          break; // End of track
        } else if (metaType === 0x03) {
          const name = decodeUtf8(metaData).trim();
          if (name) {
            trackName = name;
            if (parsedTracks === 1 && !conductorName) conductorName = name;
          }
        } else if (metaType === 0x06) {
          const label = decodeUtf8(metaData).trim();
          if (label) rawMarkers.push({ tick, label });
        } else if (metaType === 0x51 && metaData.length >= 3) {
          if (bpm === null || tick === 0) {
            const us = (metaData[0] << 16) | (metaData[1] << 8) | metaData[2];
            if (us > 0) {
              bpm = clamp(Math.round(60_000_000 / us), 20, 300);
            }
          }
        } else if (metaType === 0x58 && metaData.length >= 2) {
          if (!hasTimeSig || tick === 0) {
            const num = Math.max(1, metaData[0]);
            const den = Math.pow(2, clamp(metaData[1], 0, 6));
            timeSignature = [num, den];
            hasTimeSig = true;
          }
        } else if (metaType === 0x59 && metaData.length >= 2) {
          if (!hasKeySig || tick === 0) {
            const decoded = decodeKeySignature(metaData[0], metaData[1]);
            keyRoot = decoded.keyRoot;
            scale = decoded.scale;
            hasKeySig = true;
          }
        }
        continue;
      }

      if (peek === 0xf0 || peek === 0xf7) {
        cursor += 1;
        let sysexLen = 0;
        for (let i = 0; i < 4 && cursor < chunkEnd; i += 1) {
          const b = bytes[cursor++];
          sysexLen = (sysexLen << 7) | (b & 0x7f);
          if ((b & 0x80) === 0) break;
        }
        cursor = Math.min(chunkEnd, cursor + sysexLen);
        runningStatus = 0;
        continue;
      }

      if (peek > 0xf0) {
        cursor += 1;
        if (peek === 0xf2) cursor = Math.min(chunkEnd, cursor + 2);
        else if (peek === 0xf1 || peek === 0xf3) cursor = Math.min(chunkEnd, cursor + 1);
        runningStatus = 0;
        continue;
      }

      if ((peek & 0x80) !== 0) {
        runningStatus = peek;
        cursor += 1;
      } else if (runningStatus === 0) {
        cursor += 1;
        continue;
      }

      const cmd = runningStatus & 0xf0;
      const ch = runningStatus & 0x0f;
      const oneDataByte = cmd === 0xc0 || cmd === 0xd0;
      if (cursor + (oneDataByte ? 1 : 2) > chunkEnd) break;

      const d1 = bytes[cursor++] & 0x7f;
      const d2 = oneDataByte ? 0 : bytes[cursor++] & 0x7f;
      const bucket = getBucket(ch);
      if (tick > bucket.maxTick) bucket.maxTick = tick;

      const closeOldestNote = (pitch: number, endTick: number): void => {
        const queue = bucket.activeNotes.get(pitch);
        const open = queue?.shift();
        if (open) {
          bucket.notes.push({
            pitch,
            startTick: open.startTick,
            endTick: Math.max(open.startTick + 1, endTick),
            velocity: open.velocity,
          });
          if (queue && queue.length === 0) {
            bucket.activeNotes.delete(pitch);
          }
        }
      };

      switch (cmd) {
        case 0x80: {
          closeOldestNote(d1, tick);
          break;
        }
        case 0x90: {
          if (d2 === 0) {
            closeOldestNote(d1, tick);
          } else {
            let queue = bucket.activeNotes.get(d1);
            if (!queue) {
              queue = [];
              bucket.activeNotes.set(d1, queue);
            }
            queue.push({ startTick: tick, velocity: d2 });
          }
          break;
        }
        case 0xb0: {
          if (d1 === 0) {
            bucket.bank = d2;
          } else if (d1 === 7) {
            if (bucket.volumeCc === undefined && tick === 0) {
              bucket.volumeCc = d2;
            } else {
              if (bucket.volumeCc === undefined) bucket.volumeCc = d2;
              bucket.ccEvents.push({ cc: 7, tick, value: d2 });
            }
          } else if (d1 === 10) {
            if (bucket.panCc === undefined) bucket.panCc = d2;
          } else if (d1 === 91) {
            if (bucket.reverbCc === undefined) bucket.reverbCc = d2;
          } else if (d1 === 94) {
            if (bucket.delayCc === undefined) bucket.delayCc = d2;
          } else if (d1 === 64 || d1 === 11 || d1 === 1 || d1 === 74) {
            bucket.ccEvents.push({ cc: d1, tick, value: d2 });
          }
          break;
        }
        case 0xc0: {
          bucket.program = d1;
          break;
        }
        case 0xe0: {
          const raw14 = ((d2 & 0x7f) << 7) | (d1 & 0x7f);
          const val = clamp7((raw14 / 16383) * 127);
          bucket.ccEvents.push({ cc: -1, tick, value: val });
          break;
        }
        default:
          break;
      }
    }

    // Close any unclosed notes at track end
    for (const [, bucket] of perChannel) {
      const closeTick = Math.max(bucket.maxTick, tick);
      for (const [pitch, queue] of bucket.activeNotes) {
        for (const open of queue) {
          bucket.notes.push({
            pitch,
            startTick: open.startTick,
            endTick: Math.max(open.startTick + Math.max(1, Math.round(ppq / 4)), closeTick),
            velocity: open.velocity,
          });
        }
      }
      bucket.activeNotes.clear();
      if (bucket.notes.length > 0 || bucket.ccEvents.length > 0) {
        if (trackName && perChannel.size === 1) {
          bucket.trackName = trackName;
        }
        allChannelBuckets.push(bucket);
      }
    }
  }

  const beatsPerBar = getQuarterBeatsPerBar(timeSignature);
  let maxTickGlobal = 0;
  for (const b of allChannelBuckets) {
    for (const n of b.notes) {
      if (n.endTick > maxTickGlobal) maxTickGlobal = n.endTick;
    }
    for (const c of b.ccEvents) {
      if (c.tick > maxTickGlobal) maxTickGlobal = c.tick;
    }
  }
  for (const mk of rawMarkers) {
    if (mk.tick > maxTickGlobal) maxTickGlobal = mk.tick;
  }

  const maxBeatGlobal = maxTickGlobal / ppq;
  const rawBars = Math.max(1, Math.ceil(maxBeatGlobal / beatsPerBar));
  const totalBars = clamp(Math.ceil(rawBars / 4) * 4, 8, 256);

  const tracks: Track[] = [];
  const clips: MidiClip[] = [];

  if (allChannelBuckets.length === 0) {
    const fallbackSound = soundLibrary[0];
    const macros: Record<string, number> = {};
    for (const m of fallbackSound?.defaultMacros ?? []) macros[m.id] = m.value;
    tracks.push({
      id: nextId('trk'),
      name: 'MIDI Track 1',
      type: 'midi',
      color: TRACK_COLORS[0],
      instrumentId: fallbackSound?.id ?? 'inst_rhodes_mk1',
      bank: fallbackSound?.bank ?? 0,
      program: fallbackSound?.program ?? 0,
      instrumentMacros: macros,
      fxChain: [],
      volumeDb: 0,
      pan: 0,
      mute: false,
      solo: false,
      armed: true,
      locked: false,
      sendReverb: 18,
      sendDelay: 0,
    });
  } else {
    allChannelBuckets.forEach((bucket, idx) => {
      const isDrums = bucket.channel === 9;
      const matchedSound = matchSoundForChannel(isDrums, bucket.bank, bucket.program, soundLibrary);
      const macros: Record<string, number> = {};
      for (const m of matchedSound?.defaultMacros ?? []) {
        macros[m.id] = m.value;
      }

      const trackId = nextId('trk');
      const fallbackName = isDrums
        ? 'Drums'
        : matchedSound?.name ?? `Channel ${bucket.channel + 1}`;
      const trackName = bucket.trackName ?? fallbackName;

      tracks.push({
        id: trackId,
        name: trackName,
        type: isDrums ? 'drums' : 'midi',
        color: TRACK_COLORS[idx % TRACK_COLORS.length],
        instrumentId: matchedSound?.id ?? (isDrums ? 'inst_boom_bap_kit' : 'inst_rhodes_mk1'),
        bank: isDrums ? (matchedSound?.bank ?? 128) : bucket.bank,
        program: bucket.program,
        instrumentMacros: macros,
        fxChain: [],
        volumeDb: bucket.volumeCc !== undefined ? cc7ToVolumeDb(bucket.volumeCc) : 0,
        pan: bucket.panCc !== undefined ? cc10ToPan(bucket.panCc) : 0,
        mute: false,
        solo: false,
        armed: idx === 0,
        locked: false,
        sendReverb:
          bucket.reverbCc !== undefined ? clamp(Math.round((bucket.reverbCc / 127) * 100), 0, 100) : 18,
        sendDelay:
          bucket.delayCc !== undefined ? clamp(Math.round((bucket.delayCc / 127) * 100), 0, 100) : 0,
      });

      let trackMaxTick = 0;
      for (const n of bucket.notes) {
        if (n.endTick > trackMaxTick) trackMaxTick = n.endTick;
      }
      for (const c of bucket.ccEvents) {
        if (c.tick > trackMaxTick) trackMaxTick = c.tick;
      }
      const clipBars = clamp(
        Math.ceil(Math.max(beatsPerBar, trackMaxTick / ppq) / beatsPerBar),
        1,
        totalBars,
      );

      const notes: MidiNote[] = bucket.notes
        .sort((a, b) => a.startTick - b.startTick || a.pitch - b.pitch)
        .map((n) => ({
          id: nextId('note'),
          pitch: clamp7(n.pitch),
          startBeat: Math.max(0, n.startTick / ppq),
          durationBeats: Math.max(0.05, (n.endTick - n.startTick) / ppq),
          velocity: clamp(n.velocity, 1, 127),
        }));

      const ccEvents: CcEvent[] = bucket.ccEvents
        .sort((a, b) => a.tick - b.tick || a.cc - b.cc)
        .map((c) => ({
          id: nextId('cc'),
          cc: c.cc,
          beat: Math.max(0, c.tick / ppq),
          value: clamp7(c.value),
        }));

      clips.push({
        id: nextId('clip'),
        trackId,
        name: trackName,
        startBar: 1,
        lengthBars: clipBars,
        muted: false,
        notes,
        ccEvents,
      });
    });
  }

  const markers: SectionMarker[] =
    rawMarkers.length > 0
      ? rawMarkers.map((m, i) => ({
          id: nextId('mk'),
          bar: clamp(Math.round(m.tick / ppq / beatsPerBar) + 1, 1, totalBars),
          label: m.label,
          color: MARKER_COLORS[i % MARKER_COLORS.length],
        }))
      : [{ id: nextId('mk'), bar: 1, label: 'Start', color: '#64748b' }];

  return {
    meta: {
      id: nextId('proj'),
      name: cleanBaseName(fileName) || conductorName || 'Imported MIDI',
      bpm: bpm ?? 120,
      timeSignature,
      keyRoot,
      scale,
      totalBars,
      ppq,
    },
    loopEnabled: false,
    loopRange: [1, Math.min(8, totalBars)],
    markers,
    chordTrack: [],
    tracks,
    returnBuses: [
      {
        id: 'ret_reverb',
        name: 'Return A · Reverb',
        color: '#38bdf8',
        volumeDb: -4.0,
        pan: 0,
        mute: false,
        fxChain: [buildFxInstance('fx_reverb', 'Lush Rhodes Plate', 100)],
      },
      {
        id: 'ret_delay',
        name: 'Return B · Delay',
        color: '#c084fc',
        volumeDb: -6.0,
        pan: 0,
        mute: false,
        fxChain: [buildFxInstance('fx_delay', 'Dotted 8th Bounce', 100)],
      },
    ],
    master: {
      volumeDb: 0,
      mono: false,
      fxChain: [
        buildFxInstance('fx_comp', 'Gentle Glue', 65),
        buildFxInstance('fx_limiter', 'Mastering Safe', 100),
      ],
    },
    clips,
  };
}
