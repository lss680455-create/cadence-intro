import type {
  CcEvent,
  NoteRoot,
  Project,
  ScaleType,
  SoundLibraryItem,
  SynthProfile,
  Track,
} from '../types/daw';
import { getQuarterBeatsPerBar, getScaleAuditionChord } from '../utils/musicTheory';
import { evaluateAutomationValue } from './commandBus';

interface TrackTakeBus {
  slotA: GainNode;
  slotB: GainNode;
  activeSlot: 'A' | 'B';
  autoFilter: BiquadFilterNode;
  autoHpf: BiquadFilterNode;
  autoGain: GainNode;
  autoPan: StereoPannerNode;
  autoRevSend: GainNode;
  autoDelSend: GainNode;
}

export interface MeterSnapshot {
  masterL: number;
  masterR: number;
  tracks: Record<string, number>;
  tracksL: Record<string, number>;
  tracksR: Record<string, number>;
}

export interface AuditionInstrumentOptions {
  pitch?: number;
  chord?: boolean;
  keyRoot?: NoteRoot;
  scale?: ScaleType;
  bank?: number;
  program?: number;
  isDrums?: boolean;
}

export interface AudioEngine {
  bindCallbacks(opts: {
    getProject: () => Project;
    getSounds: () => SoundLibraryItem[];
    getMetronome: () => boolean;
    getRecording?: () => boolean;
    onAutoExtendBars?: (minBars: number) => void;
    onPlaybackEnd?: () => void;
    onBeatUpdate: (beat: number) => void;
    onMeterUpdate: (meters: MeterSnapshot) => void;
  }): void;
  setPlayheadBeat(beat: number): void;
  start(startBeat: number): void;
  pause(): void;
  stop(): void;
  auditionNote(pitch: number, profile?: SynthProfile): void;
  auditionChord(profile?: SynthProfile, keyRoot?: NoteRoot, scale?: ScaleType): void;
  noteOn(pitch: number, velocity: number, sound?: SoundLibraryItem, track?: Track, mono?: boolean): void;
  noteOff(pitch: number): void;
  allNotesOff(): void;
  auditionInstrument(sound: SoundLibraryItem | undefined, opts: AuditionInstrumentOptions): void;
  startWithCountIn(
    startBeat: number,
    onCountInBeat: (remainingBeats: number) => void,
    onReady: () => void,
  ): void;
  cancelCountIn(): void;
  playRenderedPreview(
    wavBase64: string,
    startBeat: number,
    durationSec: number,
    bpm: number,
    onEnded?: () => void,
  ): Promise<void>;
  stopRenderedPreview(): void;
  crossfadeTake(fadeMs?: number): void;
}

interface ClipCcState {
  volCcGain: number;
  exprCcGain: number;
  sustainHeld: boolean;
  cutoffHz: number | null;
  pitchBendSemitones: number;
}

interface TrackFxShaping {
  hpfHz: number | null;
  highShelfDb: number;
  lowShelfDb: number;
  filterCutoffHz: number | null;
  filterQ: number | null;
  satDrive: number;
  satTrimDb: number;
  lofiCutoffHz: number | null;
}

interface VoiceCreationOptions {
  pitch: number;
  level: number;
  profile: SynthProfile;
  track?: Track;
  mono?: boolean;
  cutoffOverrideHz?: number | null;
  durationSec?: number;
}

/**
 * Real-time WebAudio studio DSP & hybrid native playback engine for Cadence DAW.
 * Manages the master/return bus graph, multi-oscillator synth voices, live MIDI/QWERTY voices,
 * native SF2/Surge audition caching, count-in scheduling, and HQ rendered preview playback.
 */
class StudioAudioEngine implements AudioEngine {
  private ctx: AudioContext | null = null;

  // Master & return bus DSP graph
  private masterIn: GainNode | null = null;
  private masterStereoPath: GainNode | null = null;
  private masterMonoSum: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private masterSplitter: ChannelSplitterNode | null = null;
  private analyserL: AnalyserNode | null = null;
  private analyserR: AnalyserNode | null = null;

  private returnReverbIn: GainNode | null = null;
  private returnReverbGain: GainNode | null = null;

  private returnDelayIn: GainNode | null = null;
  private delayNode: DelayNode | null = null;
  private delayFilter: BiquadFilterNode | null = null;
  private delayFeedback: GainNode | null = null;
  private returnDelayGain: GainNode | null = null;

  private meterBufL = new Float32Array(new ArrayBuffer(256 * 4));
  private meterBufR = new Float32Array(new ArrayBuffer(256 * 4));
  private shaperCurveCache = new Map<number, Float32Array<ArrayBuffer>>();

  // Transport & scheduling state
  private isPlaying = false;
  private rafId: number | null = null;
  private lastTickMs = 0;
  private lastScheduledBeat = -1;
  private currentBeat = 0;
  private trackLevels: Record<string, number> = {};

  // Callbacks
  private getProject: (() => Project) | null = null;
  private getSounds: (() => SoundLibraryItem[]) | null = null;
  private getMetronome: (() => boolean) | null = null;
  private getRecording: (() => boolean) | null = null;
  private onAutoExtendBars: ((minBars: number) => void) | null = null;
  private onPlaybackEnd: (() => void) | null = null;
  private onBeatUpdate: ((beat: number) => void) | null = null;
  private onMeterUpdate: ((meters: MeterSnapshot) => void) | null = null;

  // Live interactive voices (MIDI / QWERTY)
  private activeLiveVoices = new Map<number, () => void>();

  // Native instrument audition LRU cache (max 64 entries)
  private auditionCache = new Map<string, AudioBuffer>();
  private readonly maxAuditionCacheEntries = 64;
  private auditionRequestSeq = 0;

  // Count-in timers
  private countInTimers: ReturnType<typeof setTimeout>[] = [];

  // Shared white-noise buffer for drum synthesis (1s cached per AudioContext)
  private noiseBuffer: AudioBuffer | null = null;

  // Per-track persistent dual-slot crossfade & automation buses
  private trackBuses = new Map<string, TrackTakeBus>();
  private activeTakeSlot: 'A' | 'B' = 'A';

  // HQ Native Preview playback state
  private previewSource: AudioBufferSourceNode | null = null;
  private previewRafId: number | null = null;
  private previewSeq = 0;
  private previewStartCtxTime = 0;
  private previewStartBeat = 0;
  private previewDurationSec = 0;
  private previewBpm = 120;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.initDspGraph(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private initDspGraph(ctx: AudioContext): void {
    // Master summing & mono/stereo toggle bus
    const masterIn = ctx.createGain();
    const masterStereoPath = ctx.createGain();
    const masterMonoSum = ctx.createGain();
    masterMonoSum.channelCount = 1;
    masterMonoSum.channelCountMode = 'explicit';
    masterMonoSum.channelInterpretation = 'speakers';
    masterStereoPath.gain.value = 1;
    masterMonoSum.gain.value = 0;

    const masterGain = ctx.createGain();
    masterGain.gain.value = 1;

    const masterLimiter = ctx.createDynamicsCompressor();
    masterLimiter.threshold.value = -1;
    masterLimiter.knee.value = 6;
    masterLimiter.ratio.value = 12;
    masterLimiter.attack.value = 0.002;
    masterLimiter.release.value = 0.08;

    const masterSplitter = ctx.createChannelSplitter(2);
    const analyserL = ctx.createAnalyser();
    const analyserR = ctx.createAnalyser();
    analyserL.fftSize = 256;
    analyserR.fftSize = 256;
    analyserL.smoothingTimeConstant = 0.6;
    analyserR.smoothingTimeConstant = 0.6;

    masterIn.connect(masterStereoPath);
    masterIn.connect(masterMonoSum);
    masterStereoPath.connect(masterGain);
    masterMonoSum.connect(masterGain);
    masterGain.connect(masterLimiter);
    masterLimiter.connect(ctx.destination);
    masterLimiter.connect(masterSplitter);
    masterSplitter.connect(analyserL, 0);
    masterSplitter.connect(analyserR, 1);

    // Return A: Studio Plate Reverb (2.2s exponentially decaying filtered stereo IR)
    const returnReverbIn = ctx.createGain();
    const reverbConvolver = ctx.createConvolver();
    reverbConvolver.buffer = this.createPlateImpulseResponse(ctx, 2.2);
    const returnReverbGain = ctx.createGain();
    returnReverbGain.gain.value = this.dbToGain(-4);

    returnReverbIn.connect(reverbConvolver);
    reverbConvolver.connect(returnReverbGain);
    returnReverbGain.connect(masterIn);

    // Return B: Tempo-Synced Tape Delay (dotted-8th default at 120 BPM)
    const returnDelayIn = ctx.createGain();
    const delayNode = ctx.createDelay(2.5);
    delayNode.delayTime.value = 0.375;
    const delayFilter = ctx.createBiquadFilter();
    delayFilter.type = 'lowpass';
    delayFilter.frequency.value = 2400;
    const delayFeedback = ctx.createGain();
    delayFeedback.gain.value = 0.34;
    const returnDelayGain = ctx.createGain();
    returnDelayGain.gain.value = this.dbToGain(-6);

    returnDelayIn.connect(delayNode);
    delayNode.connect(delayFilter);
    delayFilter.connect(delayFeedback);
    delayFeedback.connect(delayNode);
    delayFilter.connect(returnDelayGain);
    returnDelayGain.connect(masterIn);

    this.masterIn = masterIn;
    this.masterStereoPath = masterStereoPath;
    this.masterMonoSum = masterMonoSum;
    this.masterGain = masterGain;
    this.masterSplitter = masterSplitter;
    this.analyserL = analyserL;
    this.analyserR = analyserR;

    this.returnReverbIn = returnReverbIn;
    this.returnReverbGain = returnReverbGain;

    this.returnDelayIn = returnDelayIn;
    this.delayNode = delayNode;
    this.delayFilter = delayFilter;
    this.delayFeedback = delayFeedback;
    this.returnDelayGain = returnDelayGain;
  }

  private createPlateImpulseResponse(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch += 1) {
      const data = buffer.getChannelData(ch);
      let lp = 0;
      const attackSamples = Math.floor(ctx.sampleRate * 0.012);
      for (let i = 0; i < length; i += 1) {
        const white = Math.random() * 2 - 1;
        lp = lp * 0.62 + white * 0.38;
        const progress = i / length;
        const fadeIn = i < attackSamples ? i / Math.max(1, attackSamples) : 1;
        const decay = Math.exp(-progress * 5.2) * (1 - progress * 0.25);
        data[i] = lp * fadeIn * decay * 0.45;
      }
    }
    return buffer;
  }

  private syncMasterAndReturns(project: Project | undefined): void {
    const ctx = this.ctx;
    if (!ctx || !project) return;
    const now = ctx.currentTime;
    const tc = 0.015;

    const isMono = Boolean(project.master?.mono);
    const masterGainVal = this.dbToGain(project.master?.volumeDb ?? 0);
    this.masterStereoPath?.gain.setTargetAtTime(isMono ? 0 : 1, now, tc);
    this.masterMonoSum?.gain.setTargetAtTime(isMono ? 1 : 0, now, tc);
    this.masterGain?.gain.setTargetAtTime(masterGainVal, now, tc);

    const retReverb = project.returnBuses?.find((b) => b.id === 'ret_reverb');
    const reverbGainVal = retReverb?.mute ? 0 : this.dbToGain(retReverb?.volumeDb ?? -4);
    this.returnReverbGain?.gain.setTargetAtTime(reverbGainVal, now, tc);

    const retDelay = project.returnBuses?.find((b) => b.id === 'ret_delay');
    const delayGainVal = retDelay?.mute ? 0 : this.dbToGain(retDelay?.volumeDb ?? -6);
    this.returnDelayGain?.gain.setTargetAtTime(delayGainVal, now, tc);

    // Sync tape delay time to BPM (default dotted-8th = 3 sixteenths)
    const bpm = Math.max(30, project.meta?.bpm ?? 120);
    const activeDelayFx = retDelay?.fxChain.find((f) => f.fxTypeId === 'fx_delay' && !f.bypassed);
    const division = this.getFxParam(activeDelayFx, 'division', 3);
    const delaySec = Math.max(0.04, Math.min(2.4, (division / 4) * (60 / bpm)));
    this.delayNode?.delayTime.setTargetAtTime(delaySec, now, tc);

    if (activeDelayFx) {
      const fb = Math.max(0, Math.min(0.85, this.getFxParam(activeDelayFx, 'feedback', 34) / 100));
      const tone = this.getFxParam(activeDelayFx, 'tone', 46);
      const cutoff = 900 + (tone / 100) * 4200;
      this.delayFeedback?.gain.setTargetAtTime(fb, now, tc);
      this.delayFilter?.frequency.setTargetAtTime(cutoff, now, tc);
    } else {
      this.delayFeedback?.gain.setTargetAtTime(0.34, now, tc);
      this.delayFilter?.frequency.setTargetAtTime(2400, now, tc);
    }
  }

  public bindCallbacks(opts: {
    getProject: () => Project;
    getSounds: () => SoundLibraryItem[];
    getMetronome: () => boolean;
    getRecording?: () => boolean;
    onAutoExtendBars?: (minBars: number) => void;
    onPlaybackEnd?: () => void;
    onBeatUpdate: (beat: number) => void;
    onMeterUpdate: (meters: MeterSnapshot) => void;
  }): void {
    this.getProject = opts.getProject;
    this.getSounds = opts.getSounds;
    this.getMetronome = opts.getMetronome;
    this.getRecording = opts.getRecording ?? null;
    this.onAutoExtendBars = opts.onAutoExtendBars ?? null;
    this.onPlaybackEnd = opts.onPlaybackEnd ?? null;
    this.onBeatUpdate = opts.onBeatUpdate;
    this.onMeterUpdate = opts.onMeterUpdate;
  }

  public setPlayheadBeat(beat: number): void {
    this.currentBeat = Math.max(0, beat);
    this.lastScheduledBeat = this.currentBeat - 0.001;
  }

  public start(startBeat: number): void {
    this.previewSeq += 1;
    this.stopRenderedPreview();
    this.cancelCountIn();
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    this.ensureContext();
    const startProject = this.getProject?.();
    this.pruneTrackBuses(startProject);
    this.syncMasterAndReturns(startProject);
    this.isPlaying = true;
    this.currentBeat = Math.max(0, startBeat);
    this.lastScheduledBeat = this.currentBeat - 0.001;
    this.lastTickMs = performance.now();
    this.loop();
  }

  public pause(): void {
    this.cancelCountIn();
    this.stopRenderedPreview();
    this.isPlaying = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.decayMetersToZero();
  }

  public stop(): void {
    this.pause();
    this.allNotesOff();
    this.currentBeat = 0;
    this.lastScheduledBeat = -1;
    this.onBeatUpdate?.(0);
    this.decayMetersToZero();
  }

  private decayMetersToZero(): void {
    const empty: Record<string, number> = {};
    for (const k of Object.keys(this.trackLevels)) empty[k] = 0;
    this.trackLevels = empty;
    this.onMeterUpdate?.({ masterL: 0, masterR: 0, tracks: empty, tracksL: empty, tracksR: empty });
  }

  private readAnalyserLevel(analyser: AnalyserNode | null, buf: Float32Array<ArrayBuffer>): number {
    if (!analyser) return 0;
    analyser.getFloatTimeDomainData(buf);
    let sumSq = 0;
    let peak = 0;
    for (let i = 0; i < buf.length; i += 1) {
      const v = Math.abs(buf[i]);
      sumSq += v * v;
      if (v > peak) peak = v;
    }
    const rms = Math.sqrt(sumSq / buf.length);
    const level = Math.max(rms * 1.9, peak * 0.85);
    return level < 0.001 ? 0 : Math.min(0.99, level);
  }

  private loop = (): void => {
    if (!this.isPlaying || !this.getProject) return;
    const now = performance.now();
    const dtSec = Math.min(0.08, Math.max(0, (now - this.lastTickMs) / 1000));
    this.lastTickMs = now;

    const project = this.getProject();
    this.syncMasterAndReturns(project);
    this.syncAutomationAtBeat(project, this.currentBeat);

    const beatsPerBar = getQuarterBeatsPerBar(project.meta.timeSignature);
    const beatsPerSec = project.meta.bpm / 60;
    const prevBeat = this.currentBeat;
    let nextBeat = prevBeat + dtSec * beatsPerSec;

    const totalBeats = project.meta.totalBars * beatsPerBar;
    const loopStartBeat = (project.loopRange[0] - 1) * beatsPerBar;
    const loopEndBeat = project.loopRange[1] * beatsPerBar;

    if (project.loopEnabled && prevBeat < loopEndBeat && nextBeat >= loopEndBeat) {
      this.triggerRange(project, prevBeat, loopEndBeat);
      nextBeat = loopStartBeat + (nextBeat - loopEndBeat);
      this.lastScheduledBeat = loopStartBeat - 0.001;
      this.triggerRange(project, loopStartBeat - 0.001, nextBeat);
    } else if (
      !project.loopEnabled &&
      this.getRecording?.() &&
      nextBeat >= totalBeats - beatsPerBar * 2 &&
      project.meta.totalBars < 999
    ) {
      this.onAutoExtendBars?.(Math.min(999, project.meta.totalBars + 16));
      this.triggerRange(project, prevBeat, nextBeat);
    } else if (!project.loopEnabled && nextBeat >= totalBeats) {
      this.triggerRange(project, prevBeat, totalBeats);
      this.currentBeat = totalBeats;
      if (this.getRecording?.()) {
        this.onBeatUpdate?.(totalBeats);
      } else {
        this.pause();
        this.onBeatUpdate?.(totalBeats);
        this.onPlaybackEnd?.();
        return;
      }
    } else {
      this.triggerRange(project, prevBeat, nextBeat);
    }

    this.currentBeat = nextBeat;
    this.onBeatUpdate?.(nextBeat);

    const masterGain = this.dbToGain(project.master?.volumeDb ?? 0);
    const isMono = Boolean(project.master?.mono);
    const tracksL: Record<string, number> = {};
    const tracksR: Record<string, number> = {};
    let maxL = 0;
    let maxR = 0;

    for (const tr of project.tracks) {
      const prevLvl = this.trackLevels[tr.id] ?? 0;
      const decayed = Math.max(0, prevLvl - dtSec * 1.9);
      this.trackLevels[tr.id] = decayed;

      const panNorm = tr.pan / 100;
      const gainL = isMono ? 0.85 : Math.min(1, 1 - Math.max(0, panNorm) * 0.78);
      const gainR = isMono ? 0.85 : Math.min(1, 1 - Math.max(0, -panNorm) * 0.78);
      tracksL[tr.id] = decayed * gainL;
      tracksR[tr.id] = decayed * gainR;
      if (tracksL[tr.id] > maxL) maxL = tracksL[tr.id];
      if (tracksR[tr.id] > maxR) maxR = tracksR[tr.id];
    }

    const realL = this.readAnalyserLevel(this.analyserL, this.meterBufL);
    const realR = this.readAnalyserLevel(this.analyserR, this.meterBufR);
    const mL = Math.min(0.99, Math.max(realL, maxL * masterGain * 0.65));
    const mR = Math.min(0.99, Math.max(realR, maxR * masterGain * 0.65));

    this.onMeterUpdate?.({
      masterL: isMono ? (mL + mR) / 2 : mL,
      masterR: isMono ? (mL + mR) / 2 : mR,
      tracks: { ...this.trackLevels },
      tracksL,
      tracksR,
    });

    this.rafId = requestAnimationFrame(this.loop);
  };

  private triggerRange(project: Project, fromBeat: number, toBeat: number): void {
    const beatsPerBar = getQuarterBeatsPerBar(project.meta.timeSignature);
    const beatStep = 4 / Math.max(1, project.meta.timeSignature[1]);
    const hasSolo = project.tracks.some((t) => t.solo);
    const sounds = this.getSounds?.() ?? [];
    const safeBpm = Math.max(30, project.meta.bpm);

    if (this.getMetronome?.()) {
      const firstIdx = Math.ceil(fromBeat / beatStep);
      const endIdx = Math.floor(toBeat / beatStep);
      for (let idx = firstIdx; idx <= endIdx; idx += 1) {
        const b = idx * beatStep;
        if (b >= fromBeat && b < toBeat && b >= this.lastScheduledBeat) {
          this.playMetronomeClick(Math.abs(b % beatsPerBar) < 0.001);
        }
      }
    }

    for (const clip of project.clips) {
      if (clip.muted) continue;
      const track = project.tracks.find((t) => t.id === clip.trackId);
      if (!track) continue;
      const audible = !track.mute && (!hasSolo || track.solo);
      if (!audible) continue;

      const clipStartBeat = (clip.startBar - 1) * beatsPerBar;
      const clipLengthBeats = Math.max(0, clip.lengthBars * beatsPerBar);
      const clipEndBeat = clipStartBeat + clipLengthBeats;
      if (toBeat <= clipStartBeat || fromBeat >= clipEndBeat) continue;

      const sound = sounds.find((s) => s.id === track.instrumentId);
      const profile: SynthProfile = track.type === 'drums' ? 'drums' : (sound?.synthProfile ?? 'epiano');
      const transpose = clip.transposeSemitones ?? 0;
      const sortedCc =
        clip.ccEvents.length > 0 ? [...clip.ccEvents].sort((a, b) => a.beat - b.beat) : [];

      const hasExplicitLoop = Boolean(
        clip.loopLengthBars && clip.loopLengthBars > 0 && clip.loopLengthBars < clip.lengthBars,
      );
      const loopBeats = hasExplicitLoop ? (clip.loopLengthBars as number) * beatsPerBar : clipLengthBeats;
      const numRepeats = hasExplicitLoop ? Math.ceil(clipLengthBeats / loopBeats) : 1;
      const loopSortedCc = hasExplicitLoop
        ? sortedCc.filter((ev) => ev.beat >= 0 && ev.beat < loopBeats)
        : sortedCc;

      for (let rep = 0; rep < numRepeats; rep += 1) {
        const repOffsetBeats = rep * loopBeats;
        const iterEndBeat = Math.min(clipEndBeat, clipStartBeat + repOffsetBeats + loopBeats);
        if (toBeat <= clipStartBeat + repOffsetBeats || fromBeat >= iterEndBeat) continue;

        for (const note of clip.notes) {
          if (note.muted || note.startBeat < 0) continue;
          if (hasExplicitLoop && note.startBeat >= loopBeats) continue;
          const absBeat = clipStartBeat + repOffsetBeats + note.startBeat;
          if (absBeat >= fromBeat && absBeat < toBeat && absBeat >= clipStartBeat && absBeat < iterEndBeat) {
            const ccState = this.evaluateCcAt(loopSortedCc, note.startBeat);
            const maxAvailBeats = Math.max(0.01, iterEndBeat - absBeat);
            let effectiveBeats = Math.min(Math.max(0.01, note.durationBeats), maxAvailBeats);

            if (ccState.sustainHeld) {
              const releaseEv = loopSortedCc.find(
                (ev) => ev.cc === 64 && ev.beat > note.startBeat + 0.001 && ev.value < 64,
              );
              if (releaseEv) {
                effectiveBeats = Math.min(
                  maxAvailBeats,
                  Math.max(effectiveBeats, releaseEv.beat - note.startBeat),
                );
              } else {
                effectiveBeats = Math.min(maxAvailBeats, Math.max(effectiveBeats, 4));
              }
            }

            const durSec = Math.max(0.06, Math.min(8, (effectiveBeats / safeBpm) * 60));
            const trackGain =
              this.dbToGain(track.volumeDb) *
              (note.velocity / 127) *
              ccState.volCcGain *
              ccState.exprCcGain;

            this.createVoice({
              pitch: note.pitch + transpose + ccState.pitchBendSemitones,
              level: trackGain,
              profile,
              track,
              mono: project.master?.mono,
              cutoffOverrideHz: ccState.cutoffHz,
              durationSec: durSec,
            });

            this.trackLevels[track.id] = Math.min(
              0.96,
              Math.max(this.trackLevels[track.id] ?? 0, trackGain * 0.95),
            );
          }
        }
      }
    }
    this.lastScheduledBeat = toBeat;
  }

  private evaluateCcAt(sortedCc: CcEvent[], beat: number): ClipCcState {
    let volCcGain = 1;
    let exprCcGain = 1;
    let sustainHeld = false;
    let cutoffHz: number | null = null;
    let pitchBendSemitones = 0;

    for (const ev of sortedCc) {
      if (ev.beat > beat + 0.001) break;
      if (ev.cc === 7) {
        volCcGain = Math.max(0, Math.min(1, ev.value / 127));
      } else if (ev.cc === 11) {
        exprCcGain = Math.max(0, Math.min(1, ev.value / 127));
      } else if (ev.cc === 64) {
        sustainHeld = ev.value >= 64;
      } else if (ev.cc === 74) {
        cutoffHz = 180 * Math.pow(80, Math.max(0, Math.min(127, ev.value)) / 127);
      } else if (ev.cc === -1) {
        pitchBendSemitones = ((Math.max(0, Math.min(127, ev.value)) - 64) / 64) * 2;
      }
    }

    return { volCcGain, exprCcGain, sustainHeld, cutoffHz, pitchBendSemitones };
  }

  private dbToGain(db: number): number {
    if (db <= -58) return 0;
    return Math.min(1.4, Math.pow(10, db / 20));
  }

  private midiToFreq(pitch: number): number {
    return 440 * Math.pow(2, (pitch - 69) / 12);
  }

  private getFxParam(
    fx: Track['fxChain'][number] | undefined,
    paramId: string,
    fallback: number,
  ): number {
    if (!fx) return fallback;
    const found = fx.params.find((p) => p.id === paramId);
    return found ? found.value : fallback;
  }

  private resolveTrackFx(track?: Track): TrackFxShaping {
    const shaping: TrackFxShaping = {
      hpfHz: null,
      highShelfDb: 0,
      lowShelfDb: 0,
      filterCutoffHz: null,
      filterQ: null,
      satDrive: 0,
      satTrimDb: 0,
      lofiCutoffHz: null,
    };
    if (!track?.fxChain?.length) return shaping;

    for (const fx of track.fxChain) {
      if (fx.bypassed || fx.mix <= 0) continue;
      const mixFactor = Math.max(0, Math.min(1, fx.mix / 100));

      if (fx.fxTypeId === 'fx_eq') {
        const hpf = this.getFxParam(fx, 'hpf', 20);
        if (hpf > 24) {
          shaping.hpfHz = shaping.hpfHz ? Math.max(shaping.hpfHz, hpf) : hpf;
        }
        shaping.lowShelfDb += this.getFxParam(fx, 'lowGain', 0) * mixFactor;
        shaping.highShelfDb += this.getFxParam(fx, 'highGain', 0) * mixFactor;
      } else if (fx.fxTypeId === 'fx_filter') {
        const cutoff = this.getFxParam(fx, 'cutoff', 4200);
        const res = this.getFxParam(fx, 'res', 18);
        shaping.filterCutoffHz =
          shaping.filterCutoffHz !== null ? Math.min(shaping.filterCutoffHz, cutoff) : cutoff;
        shaping.filterQ = 0.7 + (res / 100) * 9.5;
      } else if (fx.fxTypeId === 'fx_sat') {
        const drive = this.getFxParam(fx, 'drive', 0) * mixFactor;
        shaping.satDrive = Math.min(100, shaping.satDrive + drive);
        shaping.satTrimDb += this.getFxParam(fx, 'output', 0) * mixFactor;
      } else if (fx.fxTypeId === 'fx_lofi') {
        const age = this.getFxParam(fx, 'age', 0) * mixFactor;
        const lofiCutoff = Math.max(1400, 12500 - age * 88);
        shaping.lofiCutoffHz =
          shaping.lofiCutoffHz !== null ? Math.min(shaping.lofiCutoffHz, lofiCutoff) : lofiCutoff;
        shaping.satDrive = Math.min(100, shaping.satDrive + age * 0.35);
      }
    }

    return shaping;
  }

  private getSaturationCurve(drive: number): Float32Array<ArrayBuffer> {
    const key = Math.max(1, Math.min(100, Math.round(drive)));
    const existing = this.shaperCurveCache.get(key);
    if (existing) return existing;

    const samples = 1024;
    const curve = new Float32Array(new ArrayBuffer(samples * 4));
    const k = (key / 100) * 18;
    const norm = Math.tanh(1 + k * 0.35);
    for (let i = 0; i < samples; i += 1) {
      const x = (i * 2) / (samples - 1) - 1;
      curve[i] = Math.tanh(x * (1 + k * 0.35)) / norm;
    }
    this.shaperCurveCache.set(key, curve);
    return curve;
  }

  private playMetronomeClick(accent: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(accent ? 1320 : 880, now);
    gain.gain.setValueAtTime(accent ? 0.16 : 0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  private connectPostVoiceToOutputs(
    ctx: AudioContext,
    sourceNode: AudioNode,
    track?: Track,
    mono?: boolean,
  ): () => void {
    const masterDest = this.masterIn ?? ctx.destination;
    const fx = this.resolveTrackFx(track);
    const cleanupNodes: AudioNode[] = [];

    let tail: AudioNode = sourceNode;

    if (fx.hpfHz !== null) {
      const hpf = ctx.createBiquadFilter();
      hpf.type = 'highpass';
      hpf.frequency.value = fx.hpfHz;
      tail.connect(hpf);
      tail = hpf;
      cleanupNodes.push(hpf);
    }

    if (Math.abs(fx.lowShelfDb) > 0.2) {
      const low = ctx.createBiquadFilter();
      low.type = 'lowshelf';
      low.frequency.value = 140;
      low.gain.value = fx.lowShelfDb;
      tail.connect(low);
      tail = low;
      cleanupNodes.push(low);
    }

    if (Math.abs(fx.highShelfDb) > 0.2) {
      const high = ctx.createBiquadFilter();
      high.type = 'highshelf';
      high.frequency.value = 6200;
      high.gain.value = fx.highShelfDb;
      tail.connect(high);
      tail = high;
      cleanupNodes.push(high);
    }

    if (fx.lofiCutoffHz !== null) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = fx.lofiCutoffHz;
      tail.connect(lp);
      tail = lp;
      cleanupNodes.push(lp);
    }

    if (fx.satDrive > 2) {
      const shaper = ctx.createWaveShaper();
      shaper.curve = this.getSaturationCurve(fx.satDrive);
      shaper.oversample = '2x';
      tail.connect(shaper);
      tail = shaper;
      cleanupNodes.push(shaper);

      if (Math.abs(fx.satTrimDb) > 0.2) {
        const trim = ctx.createGain();
        trim.gain.value = this.dbToGain(fx.satTrimDb);
        tail.connect(trim);
        tail = trim;
        cleanupNodes.push(trim);
      }
    }

    const trackBus = track ? this.ensureTrackBus(ctx, track, mono) : null;
    if (trackBus) {
      const slotNode = this.activeTakeSlot === 'A' ? trackBus.slotA : trackBus.slotB;
      tail.connect(slotNode);
      cleanupNodes.push(tail);
    } else {
      if (ctx.createStereoPanner && track && !mono) {
        const panner = ctx.createStereoPanner();
        panner.pan.value = Math.max(-1, Math.min(1, track.pan / 100));
        tail.connect(panner);
        panner.connect(masterDest);
        cleanupNodes.push(panner);
      } else {
        tail.connect(masterDest);
      }

      if (track && track.sendReverb > 0 && this.returnReverbIn) {
        const revSend = ctx.createGain();
        revSend.gain.value = Math.max(0, Math.min(1, track.sendReverb / 100));
        tail.connect(revSend);
        revSend.connect(this.returnReverbIn);
        cleanupNodes.push(revSend);
      }

      if (track && track.sendDelay > 0 && this.returnDelayIn) {
        const delSend = ctx.createGain();
        delSend.gain.value = Math.max(0, Math.min(1, track.sendDelay / 100));
        tail.connect(delSend);
        delSend.connect(this.returnDelayIn);
        cleanupNodes.push(delSend);
      }
    }

    return () => {
      for (const n of cleanupNodes) {
        try {
          n.disconnect();
        } catch {
          // Ignore already-disconnected nodes
        }
      }
    };
  }

  private pruneTrackBuses(project: Project | undefined): void {
    if (!project) return;
    const validTrackIds = new Set(project.tracks.map((t) => t.id));
    for (const [trackId, bus] of this.trackBuses.entries()) {
      if (validTrackIds.has(trackId)) continue;
      for (const node of [
        bus.slotA,
        bus.slotB,
        bus.autoFilter,
        bus.autoHpf,
        bus.autoGain,
        bus.autoPan,
        bus.autoRevSend,
        bus.autoDelSend,
      ]) {
        try {
          node.disconnect();
        } catch {
          // Ignore already disconnected node
        }
      }
      this.trackBuses.delete(trackId);
    }
  }

  private ensureTrackBus(ctx: AudioContext, track: Track, mono?: boolean): TrackTakeBus {
    let bus = this.trackBuses.get(track.id);
    if (!bus) {
      const slotA = ctx.createGain();
      const slotB = ctx.createGain();
      slotA.gain.value = this.activeTakeSlot === 'A' ? 1 : 0;
      slotB.gain.value = this.activeTakeSlot === 'B' ? 1 : 0;

      const autoFilter = ctx.createBiquadFilter();
      autoFilter.type = 'lowpass';
      autoFilter.frequency.value = 18000;

      const autoHpf = ctx.createBiquadFilter();
      autoHpf.type = 'highpass';
      autoHpf.frequency.value = 20;

      const autoGain = ctx.createGain();
      autoGain.gain.value = 1;

      const autoPan = ctx.createStereoPanner();
      autoPan.pan.value = mono ? 0 : Math.max(-1, Math.min(1, track.pan / 100));

      const autoRevSend = ctx.createGain();
      autoRevSend.gain.value = Math.max(0, Math.min(1, track.sendReverb / 100));

      const autoDelSend = ctx.createGain();
      autoDelSend.gain.value = Math.max(0, Math.min(1, track.sendDelay / 100));

      slotA.connect(autoFilter);
      slotB.connect(autoFilter);
      autoFilter.connect(autoHpf);
      autoHpf.connect(autoGain);
      autoGain.connect(autoPan);
      autoPan.connect(this.masterIn ?? ctx.destination);

      if (this.returnReverbIn) {
        autoGain.connect(autoRevSend);
        autoRevSend.connect(this.returnReverbIn);
      }
      if (this.returnDelayIn) {
        autoGain.connect(autoDelSend);
        autoDelSend.connect(this.returnDelayIn);
      }

      bus = {
        slotA,
        slotB,
        activeSlot: this.activeTakeSlot,
        autoFilter,
        autoHpf,
        autoGain,
        autoPan,
        autoRevSend,
        autoDelSend,
      };
      this.trackBuses.set(track.id, bus);
    } else {
      const now = ctx.currentTime;
      bus.autoPan.pan.setTargetAtTime(mono ? 0 : Math.max(-1, Math.min(1, track.pan / 100)), now, 0.015);
      bus.autoRevSend.gain.setTargetAtTime(Math.max(0, Math.min(1, track.sendReverb / 100)), now, 0.015);
      bus.autoDelSend.gain.setTargetAtTime(Math.max(0, Math.min(1, track.sendDelay / 100)), now, 0.015);
    }
    return bus;
  }

  /**
   * 10ms Equal-Power Crossfade between active take buffers (A <-> B) without interrupting transport.
   */
  public crossfadeTake(fadeMs = 10): void {
    const ctx = this.ctx;
    const nextSlot: 'A' | 'B' = this.activeTakeSlot === 'A' ? 'B' : 'A';
    this.activeTakeSlot = nextSlot;
    if (!ctx || this.trackBuses.size === 0) return;

    const durSec = Math.max(0.004, Math.min(0.05, fadeMs / 1000));
    const now = ctx.currentTime;
    const steps = 16;
    const fadeInCurve = new Float32Array(steps);
    const fadeOutCurve = new Float32Array(steps);
    for (let i = 0; i < steps; i += 1) {
      const t = i / (steps - 1);
      fadeInCurve[i] = Math.sin(t * Math.PI * 0.5);
      fadeOutCurve[i] = Math.cos(t * Math.PI * 0.5);
    }

    for (const bus of this.trackBuses.values()) {
      const incoming = nextSlot === 'A' ? bus.slotA : bus.slotB;
      const outgoing = nextSlot === 'A' ? bus.slotB : bus.slotA;
      try {
        incoming.gain.cancelScheduledValues(now);
        outgoing.gain.cancelScheduledValues(now);
        incoming.gain.setValueCurveAtTime(fadeInCurve, now, durSec);
        outgoing.gain.setValueCurveAtTime(fadeOutCurve, now, durSec);
      } catch {
        incoming.gain.setTargetAtTime(1, now, durSec * 0.35);
        outgoing.gain.setTargetAtTime(0, now, durSec * 0.35);
      }
      bus.activeSlot = nextSlot;
    }
  }

  private syncAutomationAtBeat(project: Project | undefined, beat: number): void {
    const ctx = this.ctx;
    if (!ctx || !project) return;
    this.pruneTrackBuses(project);
    const now = ctx.currentTime;
    const tc = 0.015;
    const lanes = project.automationLanes ?? [];

    for (const tr of project.tracks) {
      const bus = this.ensureTrackBus(ctx, tr, project.master?.mono);
      const trLanes = lanes.filter(
        (l) => !l.bypassed && l.targetType === 'track' && l.targetBusId === tr.id && l.points.length > 0,
      );

      let gainFactor = 1;
      let panVal = project.master?.mono ? 0 : Math.max(-1, Math.min(1, tr.pan / 100));
      let cutoffHz = 18000;
      let hpfHz = 20;
      let revSend = Math.max(0, Math.min(1, tr.sendReverb / 100));
      let delSend = Math.max(0, Math.min(1, tr.sendDelay / 100));

      for (const lane of trLanes) {
        const val = evaluateAutomationValue(lane, beat);
        if (val === null) continue;
        if (lane.paramId === 'volume') {
          const autoDb = -60 + val * 66;
          const baseGain = Math.max(0.001, this.dbToGain(tr.volumeDb));
          gainFactor = this.dbToGain(autoDb) / baseGain;
        } else if (lane.paramId === 'pan') {
          panVal = project.master?.mono ? 0 : Math.max(-1, Math.min(1, -1 + val * 2));
        } else if (lane.paramId === 'cutoff') {
          cutoffHz = 120 * Math.pow(140, val);
        } else if (lane.paramId === 'hpf') {
          hpfHz = 20 * Math.pow(400, val);
        } else if (lane.paramId === 'sendReverb') {
          revSend = val;
        } else if (lane.paramId === 'sendDelay') {
          delSend = val;
        }
      }

      bus.autoGain.gain.setTargetAtTime(Math.max(0, Math.min(4, gainFactor)), now, tc);
      bus.autoPan.pan.setTargetAtTime(panVal, now, tc);
      bus.autoFilter.frequency.setTargetAtTime(Math.max(80, Math.min(18000, cutoffHz)), now, tc);
      bus.autoHpf.frequency.setTargetAtTime(Math.max(20, Math.min(8000, hpfHz)), now, tc);
      bus.autoRevSend.gain.setTargetAtTime(revSend, now, tc);
      bus.autoDelSend.gain.setTargetAtTime(delSend, now, tc);
    }

    // Apply master and return volume automation lanes when present
    const masterVolLane = lanes.find(
      (l) => !l.bypassed && l.targetType === 'master' && l.paramId === 'volume' && l.points.length > 0,
    );
    if (masterVolLane && this.masterGain) {
      const mVal = evaluateAutomationValue(masterVolLane, beat);
      if (mVal !== null) {
        const autoDb = -60 + mVal * 66;
        this.masterGain.gain.setTargetAtTime(this.dbToGain(autoDb), now, tc);
      }
    }

    const revRetLane = lanes.find(
      (l) =>
        !l.bypassed &&
        l.targetType === 'return' &&
        (l.targetBusId === 'ret_reverb' || l.targetBusId === 'return_reverb') &&
        l.paramId === 'volume' &&
        l.points.length > 0,
    );
    if (revRetLane && this.returnReverbGain) {
      const rVal = evaluateAutomationValue(revRetLane, beat);
      if (rVal !== null) {
        const autoDb = -60 + rVal * 66;
        this.returnReverbGain.gain.setTargetAtTime(this.dbToGain(autoDb), now, tc);
      }
    }

    const delRetLane = lanes.find(
      (l) =>
        !l.bypassed &&
        l.targetType === 'return' &&
        (l.targetBusId === 'ret_delay' || l.targetBusId === 'return_delay') &&
        l.paramId === 'volume' &&
        l.points.length > 0,
    );
    if (delRetLane && this.returnDelayGain) {
      const dVal = evaluateAutomationValue(delRetLane, beat);
      if (dVal !== null) {
        const autoDb = -60 + dVal * 66;
        this.returnDelayGain.gain.setTargetAtTime(this.dbToGain(autoDb), now, tc);
      }
    }
  }

  private createVoice(opts: VoiceCreationOptions): (() => void) | null {
    const ctx = this.ensureContext();
    if (!ctx) return null;

    if (opts.profile === 'drums') {
      this.playDrumHit(ctx, Math.round(opts.pitch), opts.level, opts.track, opts.mono);
      return null;
    }

    const now = ctx.currentTime;
    const clampedPitch = Math.max(0, Math.min(127, opts.pitch));
    const freq = this.midiToFreq(clampedPitch);
    const fx = this.resolveTrackFx(opts.track);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const envGain = ctx.createGain();
    const oscs: OscillatorNode[] = [];
    const extraNodes: AudioNode[] = [];

    let peakGain = Math.min(0.26, Math.max(0.002, opts.level * 0.22));
    let attack = 0.01;
    let release = 0.28;
    let baseCutoff = 2600;

    if (opts.profile === 'epiano') {
      // Carrier + modulator FM Rhodes tine bell
      const carrier = ctx.createOscillator();
      const mod = ctx.createOscillator();
      const modGain = ctx.createGain();
      carrier.type = 'sine';
      carrier.frequency.setValueAtTime(freq, now);
      mod.type = 'sine';
      mod.frequency.setValueAtTime(freq * 2, now);
      modGain.gain.setValueAtTime(freq * 1.35, now);
      modGain.gain.exponentialRampToValueAtTime(Math.max(12, freq * 0.14), now + 0.22);

      mod.connect(modGain);
      modGain.connect(carrier.frequency);
      carrier.connect(filter);
      oscs.push(carrier, mod);
      extraNodes.push(modGain);

      baseCutoff = 2800;
      filter.frequency.setValueAtTime(baseCutoff, now);
      filter.frequency.exponentialRampToValueAtTime(1050, now + 0.55);
      attack = 0.006;
      release = 0.34;
    } else if (opts.profile === 'piano') {
      // Warm dual-oscillator acoustic hammer + octave harmonic
      const bodyOsc = ctx.createOscillator();
      const harmOsc = ctx.createOscillator();
      const harmGain = ctx.createGain();
      bodyOsc.type = 'triangle';
      bodyOsc.frequency.setValueAtTime(freq, now);
      harmOsc.type = 'sine';
      harmOsc.frequency.setValueAtTime(freq * 2, now);
      harmOsc.detune.setValueAtTime(3, now);
      harmGain.gain.setValueAtTime(0.32, now);
      harmGain.gain.exponentialRampToValueAtTime(0.08, now + 0.35);

      bodyOsc.connect(filter);
      harmOsc.connect(harmGain);
      harmGain.connect(filter);
      oscs.push(bodyOsc, harmOsc);
      extraNodes.push(harmGain);

      baseCutoff = 4000;
      filter.frequency.setValueAtTime(baseCutoff, now);
      filter.frequency.exponentialRampToValueAtTime(1400, now + 0.45);
      attack = 0.004;
      release = 0.28;
    } else if (opts.profile === 'bass') {
      // Sub sine + lowpassed saw
      const subOsc = ctx.createOscillator();
      const sawOsc = ctx.createOscillator();
      const subGain = ctx.createGain();
      const sawGain = ctx.createGain();
      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(freq, now);
      sawOsc.type = 'sawtooth';
      sawOsc.frequency.setValueAtTime(freq, now);
      subGain.gain.value = 0.65;
      sawGain.gain.value = 0.52;

      subOsc.connect(subGain);
      sawOsc.connect(sawGain);
      subGain.connect(filter);
      sawGain.connect(filter);
      oscs.push(subOsc, sawOsc);
      extraNodes.push(subGain, sawGain);

      baseCutoff = 840;
      filter.Q.value = 2.0;
      filter.frequency.setValueAtTime(baseCutoff, now);
      filter.frequency.exponentialRampToValueAtTime(210, now + 0.24);
      peakGain = Math.min(0.3, Math.max(0.002, opts.level * 0.27));
      attack = 0.005;
      release = 0.14;
    } else if (opts.profile === 'pad' || opts.profile === 'strings') {
      // Stereo detuned dual oscillators with smooth envelope
      const oscL = ctx.createOscillator();
      const oscR = ctx.createOscillator();
      const detune = opts.profile === 'strings' ? 11 : 8;
      oscL.type = 'sawtooth';
      oscR.type = 'sawtooth';
      oscL.frequency.setValueAtTime(freq, now);
      oscR.frequency.setValueAtTime(freq, now);
      oscL.detune.setValueAtTime(-detune, now);
      oscR.detune.setValueAtTime(detune, now);

      if (ctx.createStereoPanner && !opts.mono) {
        const panL = ctx.createStereoPanner();
        const panR = ctx.createStereoPanner();
        panL.pan.value = -0.32;
        panR.pan.value = 0.32;
        oscL.connect(panL);
        oscR.connect(panR);
        panL.connect(filter);
        panR.connect(filter);
        extraNodes.push(panL, panR);
      } else {
        oscL.connect(filter);
        oscR.connect(filter);
      }
      oscs.push(oscL, oscR);

      baseCutoff = opts.profile === 'strings' ? 2100 : 1450;
      filter.frequency.setValueAtTime(baseCutoff, now);
      attack = opts.profile === 'strings' ? 0.1 : 0.08;
      release = 0.48;
      peakGain = Math.min(0.18, Math.max(0.002, opts.level * 0.14));
    } else if (opts.profile === 'pluck') {
      // Bright transient decay
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      osc1.type = 'triangle';
      osc2.type = 'sawtooth';
      osc1.frequency.setValueAtTime(freq, now);
      osc2.frequency.setValueAtTime(freq, now);
      osc2.detune.setValueAtTime(4, now);
      osc1.connect(filter);
      osc2.connect(filter);
      oscs.push(osc1, osc2);

      baseCutoff = 5200;
      filter.Q.value = 1.8;
      filter.frequency.setValueAtTime(baseCutoff, now);
      filter.frequency.exponentialRampToValueAtTime(620, now + 0.19);
      attack = 0.003;
      release = 0.22;
      peakGain = Math.min(0.22, Math.max(0.002, opts.level * 0.19));
    } else {
      // Lead: warm saw + triangle
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc2.type = 'triangle';
      osc1.frequency.setValueAtTime(freq, now);
      osc2.frequency.setValueAtTime(freq, now);
      osc1.detune.setValueAtTime(-4, now);
      osc2.detune.setValueAtTime(4, now);
      osc1.connect(filter);
      osc2.connect(filter);
      oscs.push(osc1, osc2);

      baseCutoff = 3400;
      filter.Q.value = 1.4;
      filter.frequency.setValueAtTime(baseCutoff, now);
      attack = 0.008;
      release = 0.18;
      peakGain = Math.min(0.22, Math.max(0.002, opts.level * 0.19));
    }

    // Macro / CC74 / fx_filter cutoff modulation
    const toneVal = opts.track?.instrumentMacros?.tone ?? opts.track?.instrumentMacros?.cutoff;
    let resolvedCutoff: number | null = null;
    if (toneVal !== undefined) {
      resolvedCutoff = 450 + (toneVal / 100) * 4400;
    }
    if (opts.cutoffOverrideHz !== undefined && opts.cutoffOverrideHz !== null) {
      resolvedCutoff =
        resolvedCutoff !== null ? Math.min(resolvedCutoff, opts.cutoffOverrideHz) : opts.cutoffOverrideHz;
    }
    if (fx.filterCutoffHz !== null) {
      resolvedCutoff =
        resolvedCutoff !== null ? Math.min(resolvedCutoff, fx.filterCutoffHz) : fx.filterCutoffHz;
    }
    if (resolvedCutoff !== null) {
      filter.frequency.cancelScheduledValues(now);
      filter.frequency.setValueAtTime(Math.max(80, Math.min(18000, resolvedCutoff)), now);
    }
    if (fx.filterQ !== null) {
      filter.Q.value = fx.filterQ;
    }

    filter.connect(envGain);
    const disconnectOutputs = this.connectPostVoiceToOutputs(ctx, envGain, opts.track, opts.mono);

    for (const osc of oscs) {
      osc.start(now);
    }

    if (opts.durationSec !== undefined) {
      const effectiveRelease = Math.min(release, Math.max(0.06, opts.durationSec * 0.65));
      const stopTime = now + Math.max(attack + 0.05, opts.durationSec + effectiveRelease);
      envGain.gain.setValueAtTime(0.0001, now);
      envGain.gain.linearRampToValueAtTime(peakGain, now + attack);
      envGain.gain.exponentialRampToValueAtTime(0.0008, stopTime);

      const primaryOsc = oscs[0];
      primaryOsc.onended = () => {
        disconnectOutputs();
        for (const n of extraNodes) {
          try {
            n.disconnect();
          } catch {
            // Ignore cleanup error
          }
        }
        try {
          filter.disconnect();
          envGain.disconnect();
        } catch {
          // Ignore cleanup error
        }
      };

      for (const osc of oscs) {
        osc.stop(stopTime + 0.03);
      }
      return null;
    }

    // Sustained live voice (released later via noteOff / allNotesOff)
    envGain.gain.setValueAtTime(0.0001, now);
    envGain.gain.linearRampToValueAtTime(peakGain, now + attack);
    envGain.gain.setTargetAtTime(peakGain * 0.82, now + attack, 0.12);

    let released = false;
    return () => {
      if (released) return;
      released = true;
      const relStart = ctx.currentTime;
      const relDur = Math.max(0.06, Math.min(0.28, release));
      const endAt = relStart + relDur;
      envGain.gain.cancelScheduledValues(relStart);
      envGain.gain.setValueAtTime(Math.max(0.0008, envGain.gain.value), relStart);
      envGain.gain.exponentialRampToValueAtTime(0.0001, endAt);

      oscs[0].onended = () => {
        disconnectOutputs();
        for (const n of extraNodes) {
          try {
            n.disconnect();
          } catch {
            // Ignore cleanup error
          }
        }
        try {
          filter.disconnect();
          envGain.disconnect();
        } catch {
          // Ignore cleanup error
        }
      };

      for (const osc of oscs) {
        try {
          osc.stop(endAt + 0.02);
        } catch {
          // Ignore if already stopped
        }
      }
    };
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = Math.max(1, Math.floor(ctx.sampleRate * 1.0));
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private playDrumHit(
    ctx: AudioContext,
    pitch: number,
    level: number,
    track?: Track,
    mono?: boolean,
  ): void {
    const now = ctx.currentTime;
    const amp = Math.min(0.42, Math.max(0.04, level * 0.36));
    const drumBus = ctx.createGain();
    const disconnectOutputs = this.connectPostVoiceToOutputs(ctx, drumBus, track, mono);
    let maxDuration = 0.25;

    const triggerOsc = (
      type: OscillatorType,
      fStart: number,
      fEnd: number,
      sweepDur: number,
      decay: number,
      gainScale: number,
    ) => {
      maxDuration = Math.max(maxDuration, decay + 0.04);
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(fStart, now);
      if (fEnd !== fStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, fEnd), now + sweepDur);
      }
      g.gain.setValueAtTime(amp * gainScale, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + decay);
      osc.connect(g);
      g.connect(drumBus);
      osc.start(now);
      osc.stop(now + decay + 0.02);
    };

    const triggerNoise = (
      filterType: BiquadFilterType,
      freq: number,
      q: number,
      delayOffset: number,
      decay: number,
      gainScale: number,
    ) => {
      maxDuration = Math.max(maxDuration, delayOffset + decay + 0.04);
      const noise = ctx.createBufferSource();
      noise.buffer = this.getNoiseBuffer(ctx);
      noise.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.setValueAtTime(freq, now + delayOffset);
      filter.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(amp * gainScale, now + delayOffset);
      g.gain.exponentialRampToValueAtTime(0.0008, now + delayOffset + decay);
      noise.connect(filter);
      filter.connect(g);
      g.connect(drumBus);
      noise.start(now + delayOffset);
      noise.stop(now + delayOffset + decay + 0.02);
    };

    if (pitch === 36) {
      // Kick Drum
      triggerOsc('sine', 148, 42, 0.11, 0.24, 1.18);
      triggerNoise('bandpass', 1300, 1.4, 0, 0.018, 0.32);
    } else if (pitch === 38) {
      // Snare Drum
      triggerOsc('triangle', 195, 118, 0.075, 0.13, 0.62);
      triggerNoise('bandpass', 1950, 0.9, 0, 0.17, 0.72);
      triggerNoise('highpass', 3200, 0.7, 0, 0.12, 0.38);
    } else if (pitch === 37) {
      // Rimshot
      triggerOsc('triangle', 490, 320, 0.025, 0.05, 0.75);
      triggerNoise('bandpass', 2200, 2.2, 0, 0.035, 0.45);
    } else if (pitch === 39) {
      // Hand Clap (multi-burst)
      triggerNoise('bandpass', 1280, 1.6, 0, 0.03, 0.55);
      triggerNoise('bandpass', 1320, 1.6, 0.011, 0.03, 0.55);
      triggerNoise('bandpass', 1250, 1.4, 0.022, 0.18, 0.72);
    } else if (pitch === 42) {
      // Closed Hi-Hat
      triggerNoise('highpass', 7200, 0.9, 0, 0.055, 0.42);
    } else if (pitch === 44) {
      // Pedal Hi-Hat
      triggerNoise('highpass', 5800, 1.0, 0, 0.078, 0.38);
    } else if (pitch === 46) {
      // Open Hi-Hat
      triggerNoise('highpass', 6400, 0.8, 0, 0.32, 0.45);
    } else if (pitch === 43 || pitch === 45 || pitch === 47 || pitch === 50) {
      // Toms: Floor 43, Low 45, Mid 47, High 50
      const baseFreq = pitch === 43 ? 82 : pitch === 45 ? 104 : pitch === 47 ? 132 : 172;
      triggerOsc('sine', baseFreq * 1.5, baseFreq, 0.09, 0.22, 0.95);
      triggerNoise('bandpass', baseFreq * 5, 1.4, 0, 0.04, 0.25);
    } else if (pitch === 49) {
      // Crash Cymbal
      triggerNoise('highpass', 4300, 0.7, 0, 0.65, 0.48);
      triggerNoise('bandpass', 7800, 1.1, 0, 0.55, 0.32);
    } else if (pitch === 51) {
      // Ride Cymbal
      triggerOsc('sine', 640, 640, 0.05, 0.24, 0.22);
      triggerOsc('sine', 1490, 1490, 0.05, 0.2, 0.14);
      triggerNoise('highpass', 5300, 0.9, 0, 0.42, 0.38);
    } else if (pitch === 56) {
      // Cowbell / Perc
      triggerOsc('square', 540, 540, 0.02, 0.14, 0.36);
      triggerOsc('triangle', 810, 810, 0.02, 0.12, 0.32);
    } else {
      // Generic perc fallback
      triggerNoise('bandpass', 1400 + (pitch % 24) * 140, 1.2, 0, 0.14, 0.45);
    }

    setTimeout(() => {
      disconnectOutputs();
      try {
        drumBus.disconnect();
      } catch {
        // Ignore cleanup error
      }
    }, Math.ceil((maxDuration + 0.08) * 1000));
  }

  public auditionNote(pitch: number, profile: SynthProfile = 'epiano'): void {
    this.syncMasterAndReturns(this.getProject?.());
    this.createVoice({
      pitch,
      level: 0.78,
      profile,
      durationSec: 0.35,
    });
  }

  public auditionChord(
    profile: SynthProfile = 'epiano',
    keyRoot: NoteRoot = 'C',
    scale: ScaleType = 'Minor',
  ): void {
    this.syncMasterAndReturns(this.getProject?.());
    if (profile === 'drums') {
      this.auditionNote(36, 'drums');
      setTimeout(() => this.auditionNote(42, 'drums'), 120);
      setTimeout(() => this.auditionNote(38, 'drums'), 240);
      return;
    }
    const chord = getScaleAuditionChord(keyRoot, scale);
    if (profile === 'bass') {
      this.createVoice({ pitch: chord[0] - 12, level: 0.85, profile: 'bass', durationSec: 0.45 });
      setTimeout(
        () => this.createVoice({ pitch: chord[1] - 12, level: 0.8, profile: 'bass', durationSec: 0.35 }),
        180,
      );
      return;
    }
    chord.forEach((p, idx) => {
      setTimeout(() => {
        this.createVoice({ pitch: p, level: 0.7, profile, durationSec: 0.85 });
      }, idx * 35);
    });
  }

  public noteOn(
    pitch: number,
    velocity: number,
    sound?: SoundLibraryItem,
    track?: Track,
    mono?: boolean,
  ): void {
    const safePitch = Math.max(0, Math.min(127, Math.round(pitch)));
    const safeVel = Math.max(1, Math.min(127, velocity));
    this.noteOff(safePitch);

    this.syncMasterAndReturns(this.getProject?.());
    const profile: SynthProfile = track?.type === 'drums' ? 'drums' : (sound?.synthProfile ?? 'epiano');
    const level = (track ? this.dbToGain(track.volumeDb) : 1) * (safeVel / 127) * 0.9;

    const stopFn = this.createVoice({
      pitch: safePitch,
      level,
      profile,
      track,
      mono,
    });

    if (stopFn) {
      this.activeLiveVoices.set(safePitch, stopFn);
    }

    if (track) {
      this.trackLevels[track.id] = Math.min(
        0.96,
        Math.max(this.trackLevels[track.id] ?? 0, level * 0.95),
      );
    }
  }

  public noteOff(pitch: number): void {
    const safePitch = Math.max(0, Math.min(127, Math.round(pitch)));
    const stopFn = this.activeLiveVoices.get(safePitch);
    if (stopFn) {
      this.activeLiveVoices.delete(safePitch);
      stopFn();
    }
  }

  public allNotesOff(): void {
    for (const stopFn of this.activeLiveVoices.values()) {
      stopFn();
    }
    this.activeLiveVoices.clear();
  }

  private getCachedAuditionBuffer(key: string): AudioBuffer | undefined {
    const hit = this.auditionCache.get(key);
    if (!hit) return undefined;
    this.auditionCache.delete(key);
    this.auditionCache.set(key, hit);
    return hit;
  }

  private setCachedAuditionBuffer(key: string, buffer: AudioBuffer): void {
    if (this.auditionCache.has(key)) {
      this.auditionCache.delete(key);
    } else if (this.auditionCache.size >= this.maxAuditionCacheEntries) {
      const oldestKey = this.auditionCache.keys().next().value;
      if (oldestKey !== undefined) {
        this.auditionCache.delete(oldestKey);
      }
    }
    this.auditionCache.set(key, buffer);
  }

  private playBufferToMaster(buffer: AudioBuffer): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.syncMasterAndReturns(this.getProject?.());
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = 0.88;
    src.connect(gain);
    gain.connect(this.masterIn ?? ctx.destination);
    src.onended = () => {
      try {
        src.disconnect();
        gain.disconnect();
      } catch {
        // Ignore cleanup error
      }
    };
    src.start(0);
  }

  private decodeBase64ToArrayBuffer(base64: string): ArrayBuffer {
    const binary = atob(base64);
    const buf = new ArrayBuffer(binary.length);
    const bytes = new Uint8Array(buf);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return buf;
  }

  public auditionInstrument(
    sound: SoundLibraryItem | undefined,
    opts: AuditionInstrumentOptions,
  ): void {
    const reqSeq = ++this.auditionRequestSeq;
    const profile: SynthProfile = opts.isDrums ? 'drums' : (sound?.synthProfile ?? 'epiano');
    const isDrums = profile === 'drums';
    const keyRoot = opts.keyRoot ?? 'C';
    const scale = opts.scale ?? 'Minor';

    let pitches: number[];
    if (isDrums) {
      pitches = opts.chord ? [36, 42, 38] : [opts.pitch ?? 36];
    } else if (opts.chord) {
      const chord = getScaleAuditionChord(keyRoot, scale);
      pitches = profile === 'bass' ? [chord[0] - 12] : chord;
    } else {
      pitches = [opts.pitch ?? 60];
    }

    const playFallback = () => {
      if (opts.chord) {
        this.auditionChord(profile, keyRoot, scale);
      } else {
        this.auditionNote(pitches[0], profile);
      }
    };

    const canUseNative =
      typeof window !== 'undefined' &&
      Boolean(window.cadenceDesktop?.auditionInstrumentNative) &&
      Boolean(sound && (sound.source === 'sf2' || sound.source === 'surge'));

    if (!canUseNative || !sound || !window.cadenceDesktop) {
      playFallback();
      return;
    }

    const bank = opts.bank ?? sound.bank ?? 0;
    const program = opts.program ?? sound.program ?? 0;
    const cacheKey = `${sound.id}:${bank}:${program}:${pitches.join(',')}:${isDrums ? 'd' : 'm'}`;
    const cachedBuffer = this.getCachedAuditionBuffer(cacheKey);
    if (cachedBuffer) {
      this.playBufferToMaster(cachedBuffer);
      return;
    }

    const bpm = this.getProject?.().meta.bpm ?? 120;

    void window.cadenceDesktop
      .auditionInstrumentNative({
        sound,
        bank,
        program,
        pitches,
        bpm,
        isDrums,
      })
      .then(async (res) => {
        if (!res.ok || !res.wavBase64) {
          if (reqSeq === this.auditionRequestSeq) playFallback();
          return;
        }
        const ctx = this.ensureContext();
        if (!ctx) return;
        const arrayBuf = this.decodeBase64ToArrayBuffer(res.wavBase64);
        const audioBuf = await ctx.decodeAudioData(arrayBuf);
        this.setCachedAuditionBuffer(cacheKey, audioBuf);
        if (reqSeq === this.auditionRequestSeq) {
          this.playBufferToMaster(audioBuf);
        }
      })
      .catch(() => {
        if (reqSeq === this.auditionRequestSeq) playFallback();
      });
  }

  public startWithCountIn(
    startBeat: number,
    onCountInBeat: (remainingBeats: number) => void,
    onReady: () => void,
  ): void {
    this.cancelCountIn();
    this.ensureContext();

    const project = this.getProject?.();
    const bpm = Math.max(20, project?.meta.bpm ?? 120);
    const timeSig = project?.meta.timeSignature ?? [4, 4];
    const beatsPerBar = getQuarterBeatsPerBar(timeSig);
    const beatStep = 4 / Math.max(1, timeSig[1]);
    const totalCountBeats = Math.max(1, Math.round(beatsPerBar / beatStep));
    const stepMs = (beatStep / bpm) * 60 * 1000;

    for (let i = 0; i < totalCountBeats; i += 1) {
      const remaining = totalCountBeats - i;
      const delayMs = i * stepMs;
      if (i === 0) {
        this.playMetronomeClick(true);
        onCountInBeat(remaining);
      } else {
        const timer = setTimeout(() => {
          this.playMetronomeClick(false);
          onCountInBeat(remaining);
        }, delayMs);
        this.countInTimers.push(timer);
      }
    }

    const readyTimer = setTimeout(() => {
      this.countInTimers = [];
      void startBeat;
      onReady();
    }, totalCountBeats * stepMs);
    this.countInTimers.push(readyTimer);
  }

  public cancelCountIn(): void {
    for (const timer of this.countInTimers) {
      clearTimeout(timer);
    }
    this.countInTimers = [];
  }

  public async playRenderedPreview(
    wavBase64: string,
    startBeat: number,
    durationSec: number,
    bpm: number,
    onEnded?: () => void,
  ): Promise<void> {
    this.stopRenderedPreview();
    const seq = ++this.previewSeq;
    this.cancelCountIn();
    if (this.isPlaying) {
      this.isPlaying = false;
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    }

    const ctx = this.ensureContext();
    if (!ctx) {
      onEnded?.();
      return;
    }
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (seq !== this.previewSeq) return;

    const project = this.getProject?.();
    this.syncMasterAndReturns(project);

    const audioBuf = await ctx.decodeAudioData(this.decodeBase64ToArrayBuffer(wavBase64));
    if (seq !== this.previewSeq) return;

    const source = ctx.createBufferSource();
    source.buffer = audioBuf;
    source.connect(ctx.destination);
    if (this.masterSplitter) {
      source.connect(this.masterSplitter);
    }

    this.previewSource = source;
    this.previewStartBeat = Math.max(0, startBeat);
    this.previewDurationSec = durationSec > 0 ? durationSec : audioBuf.duration;
    this.previewBpm = Math.max(20, bpm);
    this.previewStartCtxTime = ctx.currentTime;

    source.onended = () => {
      if (this.previewSource !== source) return;
      this.previewSource = null;
      if (this.previewRafId !== null) {
        cancelAnimationFrame(this.previewRafId);
        this.previewRafId = null;
      }
      try {
        source.disconnect();
      } catch {
        // Ignore cleanup error
      }
      this.decayMetersToZero();
      onEnded?.();
    };

    source.start(0);

    const previewLoop = () => {
      if (this.previewSource !== source || !this.ctx) return;
      const elapsedSec = Math.max(0, this.ctx.currentTime - this.previewStartCtxTime);
      const currentBeat = this.previewStartBeat + elapsedSec * (this.previewBpm / 60);
      this.currentBeat = currentBeat;
      this.onBeatUpdate?.(currentBeat);

      const curProject = this.getProject?.();
      this.syncMasterAndReturns(curProject);
      const isMono = Boolean(curProject?.master?.mono);
      const mL = this.readAnalyserLevel(this.analyserL, this.meterBufL);
      const mR = this.readAnalyserLevel(this.analyserR, this.meterBufR);
      this.onMeterUpdate?.({
        masterL: isMono ? (mL + mR) / 2 : mL,
        masterR: isMono ? (mL + mR) / 2 : mR,
        tracks: {},
        tracksL: {},
        tracksR: {},
      });

      if (elapsedSec < this.previewDurationSec + 0.1) {
        this.previewRafId = requestAnimationFrame(previewLoop);
      }
    };

    this.previewRafId = requestAnimationFrame(previewLoop);
  }

  public stopRenderedPreview(): void {
    this.previewSeq += 1;
    if (this.previewRafId !== null) {
      cancelAnimationFrame(this.previewRafId);
      this.previewRafId = null;
    }
    const src = this.previewSource;
    if (src) {
      this.previewSource = null;
      src.onended = null;
      try {
        src.stop();
      } catch {
        // Ignore if already stopped
      }
      try {
        src.disconnect();
      } catch {
        // Ignore cleanup error
      }
      this.decayMetersToZero();
    }
  }
}

export const audioEngine: AudioEngine = new StudioAudioEngine();
