import type { CcNumber } from '../types/daw';

export interface MidiInputDevice {
  id: string;
  name: string;
  manufacturer: string;
}

export interface MidiInputCallbacks {
  onNoteOn: (pitch: number, velocity: number) => void;
  onNoteOff: (pitch: number) => void;
  onCc: (cc: Exclude<CcNumber, 0>, value: number) => void;
  onDevicesChange: (devices: MidiInputDevice[]) => void;
  onOctaveChange?: (octave: number) => void;
}

interface WebMidiMessageEvent {
  data: Uint8Array | null;
}

interface WebMidiInputPort {
  id: string;
  name?: string | null;
  manufacturer?: string | null;
  state?: string;
  onmidimessage: ((event: WebMidiMessageEvent) => void) | null;
}

interface WebMidiAccess {
  inputs: Map<string, WebMidiInputPort> | Iterable<[string, WebMidiInputPort]>;
  onstatechange: (() => void) | null;
}

interface NavigatorWithMidi {
  requestMIDIAccess?: (options?: { sysex?: boolean }) => Promise<WebMidiAccess>;
}

const CODE_SEMITONE_MAP: Record<string, number> = {
  KeyA: 0,
  KeyW: 1,
  KeyS: 2,
  KeyE: 3,
  KeyD: 4,
  KeyF: 5,
  KeyT: 6,
  KeyG: 7,
  KeyY: 8,
  KeyH: 9,
  KeyU: 10,
  KeyJ: 11,
  KeyK: 12,
  KeyO: 13,
  KeyL: 14,
  KeyP: 15,
  Semicolon: 16,
};

const SUPPORTED_CCS = new Set<number>([64, 11, 1, 74, 7]);
const IGNORED_TAG_NAMES = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export class MidiInputController {
  private callbacks: MidiInputCallbacks | null = null;
  private midiAccess: WebMidiAccess | null = null;
  private boundInputs = new Map<string, WebMidiInputPort>();
  private devices: MidiInputDevice[] = [];
  private selectedDeviceId = 'all';

  private musicalTypingEnabled = false;
  private octave = 4;
  private velocity = 100;
  private activeKeys = new Map<string, number>();
  private activeHardwareNotes = new Set<number>();
  private listenersAttached = false;

  /** Initializes WebMIDI access (if supported) and QWERTY musical typing listeners. */
  public async init(callbacks: MidiInputCallbacks): Promise<void> {
    this.callbacks = callbacks;
    this.attachWindowListeners();

    if (typeof navigator === 'undefined') {
      this.devices = [];
      this.callbacks?.onDevicesChange([]);
      return;
    }

    const nav = navigator as unknown as NavigatorWithMidi;
    if (typeof nav.requestMIDIAccess !== 'function') {
      this.devices = [];
      this.callbacks?.onDevicesChange([]);
      return;
    }

    try {
      const access = await nav.requestMIDIAccess({ sysex: false });
      // Guard against dispose() having been called while awaiting requestMIDIAccess
      if (!this.callbacks) return;
      this.midiAccess = access;
      access.onstatechange = () => {
        this.syncMidiInputs();
      };
      this.syncMidiInputs();
    } catch {
      this.devices = [];
      this.callbacks?.onDevicesChange([]);
    }
  }

  public getDevices(): MidiInputDevice[] {
    return [...this.devices];
  }

  public getSelectedDeviceId(): string {
    return this.selectedDeviceId;
  }

  public setSelectedDeviceId(deviceId: string): void {
    const nextId = deviceId || 'all';
    if (nextId !== this.selectedDeviceId) {
      this.releaseHardwareNotes();
    }
    this.selectedDeviceId = nextId;
  }

  public isMusicalTypingEnabled(): boolean {
    return this.musicalTypingEnabled;
  }

  public setMusicalTypingEnabled(enabled: boolean): void {
    this.musicalTypingEnabled = enabled;
    if (!enabled) {
      this.releaseAllNotes();
    }
  }

  public getOctave(): number {
    return this.octave;
  }

  public setOctave(octave: number): void {
    const next = clamp(Math.round(octave), 1, 7);
    if (next !== this.octave) {
      this.octave = next;
      this.callbacks?.onOctaveChange?.(this.octave);
    }
  }

  public getVelocity(): number {
    return this.velocity;
  }

  public setVelocity(velocity: number): void {
    this.velocity = clamp(Math.round(velocity), 30, 127);
  }

  /** Releases all currently held QWERTY keys cleanly via onNoteOff. */
  public releaseAllNotes(): void {
    if (this.activeKeys.size === 0) return;
    const pitches = Array.from(this.activeKeys.values());
    this.activeKeys.clear();
    for (const pitch of pitches) {
      this.callbacks?.onNoteOff(pitch);
    }
  }

  /** Releases all currently held hardware MIDI pitches cleanly via onNoteOff. */
  private releaseHardwareNotes(): void {
    if (this.activeHardwareNotes.size === 0) return;
    const pitches = Array.from(this.activeHardwareNotes);
    this.activeHardwareNotes.clear();
    for (const pitch of pitches) {
      this.callbacks?.onNoteOff(pitch);
    }
  }

  /** Tears down WebMIDI handlers, releases held notes, and removes window listeners. */
  public dispose(): void {
    this.releaseAllNotes();
    this.releaseHardwareNotes();
    this.detachWindowListeners();

    for (const port of this.boundInputs.values()) {
      port.onmidimessage = null;
    }
    this.boundInputs.clear();

    if (this.midiAccess) {
      this.midiAccess.onstatechange = null;
      this.midiAccess = null;
    }

    this.devices = [];
    this.callbacks = null;
  }

  private syncMidiInputs(): void {
    if (!this.midiAccess) return;

    const prevPortIds = new Set(this.boundInputs.keys());
    for (const port of this.boundInputs.values()) {
      port.onmidimessage = null;
    }
    this.boundInputs.clear();

    const nextDevices: MidiInputDevice[] = [];
    const entries = Array.from(this.midiAccess.inputs);
    for (const [id, input] of entries) {
      if (input.state === 'disconnected') continue;
      const portId = input.id || id;
      nextDevices.push({
        id: portId,
        name: input.name || 'MIDI Input',
        manufacturer: input.manufacturer || '',
      });
      input.onmidimessage = (event: WebMidiMessageEvent) => {
        this.handleMidiMessage(portId, event.data);
      };
      this.boundInputs.set(portId, input);
    }

    for (const prevId of prevPortIds) {
      if (!this.boundInputs.has(prevId)) {
        this.releaseHardwareNotes();
        break;
      }
    }

    this.devices = nextDevices;
    this.callbacks?.onDevicesChange(this.getDevices());
  }

  private handleMidiMessage(deviceId: string, data: Uint8Array | null): void {
    if (!data || data.length < 2 || !this.callbacks) return;
    if (this.selectedDeviceId === 'none') return;
    if (this.selectedDeviceId !== 'all' && this.selectedDeviceId !== deviceId) return;

    const status = data[0] & 0xf0;
    const d1 = data[1] & 0x7f;
    const d2 = (data[2] ?? 0) & 0x7f;

    switch (status) {
      case 0x90: {
        if (d2 > 0) {
          this.activeHardwareNotes.add(d1);
          this.callbacks.onNoteOn(d1, d2);
        } else {
          this.activeHardwareNotes.delete(d1);
          this.callbacks.onNoteOff(d1);
        }
        break;
      }
      case 0x80: {
        this.activeHardwareNotes.delete(d1);
        this.callbacks.onNoteOff(d1);
        break;
      }
      case 0xb0: {
        if (SUPPORTED_CCS.has(d1)) {
          this.callbacks.onCc(d1 as Exclude<CcNumber, 0>, d2);
        }
        break;
      }
      case 0xe0: {
        const raw14 = ((d2 & 0x7f) << 7) | (d1 & 0x7f);
        const val = clamp(Math.round((raw14 / 16383) * 127), 0, 127);
        this.callbacks.onCc(-1, val);
        break;
      }
      default:
        break;
    }
  }

  private attachWindowListeners(): void {
    if (this.listenersAttached || typeof window === 'undefined') return;
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    this.listenersAttached = true;
  }

  private detachWindowListeners(): void {
    if (!this.listenersAttached || typeof window === 'undefined') return;
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    this.listenersAttached = false;
  }

  private isEditableTarget(target: EventTarget | null): boolean {
    if (!target || typeof HTMLElement === 'undefined') return false;
    if (!(target instanceof HTMLElement)) return false;
    return IGNORED_TAG_NAMES.has(target.tagName) || target.isContentEditable;
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (e.isComposing || e.keyCode === 229) return;
    if (!this.musicalTypingEnabled) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (this.isEditableTarget(e.target)) return;
    if (e.repeat) return;

    const code = e.code;

    if (code === 'KeyZ') {
      e.preventDefault();
      this.setOctave(this.octave - 1);
      return;
    }
    if (code === 'KeyX') {
      e.preventDefault();
      this.setOctave(this.octave + 1);
      return;
    }
    if (code === 'KeyC') {
      e.preventDefault();
      this.setVelocity(this.velocity - 12);
      return;
    }
    if (code === 'KeyV') {
      e.preventDefault();
      this.setVelocity(this.velocity + 12);
      return;
    }

    const semitone = CODE_SEMITONE_MAP[code];
    if (semitone === undefined) return;
    if (this.activeKeys.has(code)) return;

    e.preventDefault();
    const pitch = clamp((this.octave + 1) * 12 + semitone, 0, 127);
    this.activeKeys.set(code, pitch);
    this.callbacks?.onNoteOn(pitch, this.velocity);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    const code = e.code;
    const pitch = this.activeKeys.get(code);
    if (pitch === undefined) return;
    this.activeKeys.delete(code);
    this.callbacks?.onNoteOff(pitch);
  };

  private handleWindowBlur = (): void => {
    this.releaseAllNotes();
  };
}

export const midiInput = new MidiInputController();
