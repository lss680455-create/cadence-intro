import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Eraser,
  LocateFixed,
  Magnet,
  Merge,
  Minus,
  MousePointer2,
  Pencil,
  Plus,
  Scan,
  Scissors,
  Sparkles,
  TrendingUp,
  VolumeX,
  Wand2,
  ZoomIn,
} from 'lucide-react';
import { useDawStore } from '../store/useDawStore';
import { nextId } from '../data/demoProject';
import { audioEngine } from '../engine/audioEngine';
import {
  DRUM_LANES,
  detectChordLabel,
  getQuarterBeatsPerBar,
  isBlackKey,
  isInScale,
  midiToNoteName,
} from '../utils/musicTheory';
import type { CcNumber, CubaseTool, MidiNote, Project } from '../types/daw';
import { ScrubNumber } from './ui/ScrubNumber';
import { StudioSelect } from './ui/StudioSelect';

type DiffViewMode = 'diff' | 'proposed' | 'original';
type NoteHitEdge = 'left' | 'right' | 'body';
type GridCursor =
  | 'default'
  | 'crosshair'
  | 'grab'
  | 'grabbing'
  | 'ew-resize'
  | 'ns-resize'
  | 'col-resize'
  | 'pointer'
  | 'zoom-in'
  | 'zoom-out';

const MELODIC_KEY_COL_W = 72;
const DRUM_KEY_COL_W = 88;
const RULER_H = 24;
const MIN_PITCH = 21; // A0
const MAX_PITCH = 108; // C8

const CUBASE_TOOLS: ReadonlyArray<{
  id: CubaseTool;
  label: string;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'select', label: 'Select', title: 'Select / Marquee / Resize / Alt-Drag Duplicate', icon: MousePointer2 },
  { id: 'range', label: 'Range', title: 'Range Selection (Select Notes in Time Range)', icon: Scan },
  { id: 'split', label: 'Split', title: 'Split Note', icon: Scissors },
  { id: 'glue', label: 'Glue', title: 'Glue Notes', icon: Merge },
  { id: 'erase', label: 'Erase', title: 'Erase Notes', icon: Eraser },
  { id: 'zoom', label: 'Zoom', title: 'Zoom Horizontally (Click In, Alt+Click Out)', icon: ZoomIn },
  { id: 'mute', label: 'Mute', title: 'Mute / Unmute Notes', icon: VolumeX },
  { id: 'draw', label: 'Draw', title: 'Draw Note (Click & drag length)', icon: Pencil },
  { id: 'line', label: 'Line', title: 'Line Tool (CC / Velocity Ramp)', icon: TrendingUp },
];

export const PianoRollView: React.FC = () => {
  const theme = useDawStore((s) => s.theme);
  const project = useDawStore((s) => s.project);
  const pendingDiff = useDawStore((s) => s.pendingDiff);
  const previewingOriginal = useDawStore((s) => s.previewingOriginal);
  const selection = useDawStore((s) => s.selection);
  const playheadBeat = useDawStore((s) => s.playheadBeat);
  const soundLibrary = useDawStore((s) => s.soundLibrary);
  const liveActivePitches = useDawStore((s) => s.liveActivePitches);
  const isPlaying = useDawStore((s) => s.isPlaying);

  const activePane = useDawStore((s) => s.activePane);
  const activeTool = useDawStore((s) => s.activeTool);
  const toolShortcuts = useDawStore((s) => s.toolShortcuts);
  const snapEnabled = useDawStore((s) => s.snapEnabled);
  const snapBeats = useDawStore((s) => s.snapBeats);
  const swingPercent = useDawStore((s) => s.swingPercent);
  const quantizeStrength = useDawStore((s) => s.quantizeStrength);
  const autoScroll = useDawStore((s) => s.autoScroll);
  const beatWidth = useDawStore((s) => s.pianoRollBeatWidth);
  const pitchRowH = useDawStore((s) => s.pianoRollRowHeight);
  const ccHeight = useDawStore((s) => s.pianoRollCcHeight);
  const infoLineVisible = useDawStore((s) => s.infoLineVisible);

  const setActivePane = useDawStore((s) => s.setActivePane);
  const setActiveTool = useDawStore((s) => s.setActiveTool);
  const toggleSnap = useDawStore((s) => s.toggleSnap);
  const setSnapBeats = useDawStore((s) => s.setSnapBeats);
  const setSwingPercent = useDawStore((s) => s.setSwingPercent);
  const setQuantizeStrength = useDawStore((s) => s.setQuantizeStrength);
  const toggleAutoScroll = useDawStore((s) => s.toggleAutoScroll);
  const setPianoRollBeatWidth = useDawStore((s) => s.setPianoRollBeatWidth);
  const setPianoRollRowHeight = useDawStore((s) => s.setPianoRollRowHeight);
  const setPianoRollCcHeight = useDawStore((s) => s.setPianoRollCcHeight);
  const togglePlay = useDawStore((s) => s.togglePlay);

  const setSelection = useDawStore((s) => s.setSelection);
  const setPreviewingOriginal = useDawStore((s) => s.setPreviewingOriginal);
  const dispatchCommand = useDawStore((s) => s.dispatchCommand);
  const dispatchTransientCommand = useDawStore((s) => s.dispatchTransientCommand);
  const commitUndoSnapshot = useDawStore((s) => s.commitUndoSnapshot);
  const seekBeat = useDawStore((s) => s.seekBeat);

  const [scaleHighlight, setScaleHighlight] = useState(true);
  const [scaleFold, setScaleFold] = useState(false);
  const [ghostSource, setGhostSource] = useState<string>('off'); // 'off' | 'all' | trackId
  const [ccLane, setCcLane] = useState<CcNumber>(0);
  const [showCcLane, setShowCcLane] = useState(true);
  const [diffMode, setDiffMode] = useState<DiffViewMode>('diff');
  const [activeKeyPitch, setActiveKeyPitch] = useState<number | null>(null);
  const [hoverPitch, setHoverPitch] = useState<number | null>(null);
  const [hoverBeat, setHoverBeat] = useState<number | null>(null);
  const [gridCursor, setGridCursor] = useState<GridCursor>('default');
  const [marquee, setMarquee] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [beatRangePreview, setBeatRangePreview] = useState<{ startBeat: number; endBeat: number } | null>(null);
  const [hoverGuideBeat, setHoverGuideBeat] = useState<number | null>(null);
  const [ccLinePreview, setCcLinePreview] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [toolBoxPos, setToolBoxPos] = useState<{ x: number; y: number } | null>(null);
  const [velocityHud, setVelocityHud] = useState<{ x: number; y: number; value: number } | null>(null);

  const rulerScrollRef = useRef<HTMLDivElement>(null);
  const keysScrollRef = useRef<HTMLDivElement>(null);
  const gridScrollRef = useRef<HTMLDivElement>(null);
  const ccScrollRef = useRef<HTMLDivElement>(null);
  const toolBoxRef = useRef<HTMLDivElement>(null);

  const rulerCanvasRef = useRef<HTMLCanvasElement>(null);
  const keysCanvasRef = useRef<HTMLCanvasElement>(null);
  const gridCanvasRef = useRef<HTMLCanvasElement>(null);
  const ccCanvasRef = useRef<HTMLCanvasElement>(null);
  const prevRowHRef = useRef(pitchRowH);
  const lastDurationRef = useRef(0.5);
  const lastVelocityRef = useRef(92);
  const infoSnapshotRef = useRef<Project | null>(null);

  const activeProject = previewingOriginal && pendingDiff ? pendingDiff.beforeProject : project;
  const clip =
    activeProject.clips.find((c) => c.id === selection.clipId) ??
    activeProject.clips.find((c) => c.trackId === selection.trackId) ??
    activeProject.clips[0];
  const track = activeProject.tracks.find((t) => t.id === clip?.trackId);
  const sound = soundLibrary.find((s) => s.id === track?.instrumentId);
  const isDrums = track?.type === 'drums';

  const beatsPerBar = getQuarterBeatsPerBar(activeProject.meta.timeSignature);
  const totalBeats = (clip?.lengthBars ?? 4) * beatsPerBar;
  const gridWidth = Math.max(680, totalBeats * beatWidth);

  const pitchRows = useMemo(() => {
    if (isDrums) return DRUM_LANES.map((d) => d.pitch);
    const arr: number[] = [];
    for (let p = MAX_PITCH; p >= MIN_PITCH; p -= 1) {
      if (scaleFold && !isInScale(p, activeProject.meta.keyRoot, activeProject.meta.scale)) continue;
      arr.push(p);
    }
    return arr;
  }, [isDrums, scaleFold, activeProject.meta.keyRoot, activeProject.meta.scale]);

  const keyColW = isDrums ? DRUM_KEY_COL_W : MELODIC_KEY_COL_W;
  const rowH = isDrums ? 22 : pitchRowH;
  const gridHeight = pitchRows.length * rowH;
  const clipDiff = clip && pendingDiff ? pendingDiff.noteDiffs[clip.id] : undefined;

  const selectedNotes = useMemo(() => {
    if (!clip || selection.noteIds.length === 0) return [];
    const setIds = new Set(selection.noteIds);
    return clip.notes.filter((n) => setIds.has(n.id));
  }, [clip, selection.noteIds]);

  const selectedSingleNote = selectedNotes.length === 1 ? selectedNotes[0] : null;
  const leadSelectedNote = selectedNotes[0] ?? null;

  const activatePane = () => {
    if (activePane !== 'piano_roll') setActivePane('piano_roll');
  };

  // Center around A4 on clip switch ONLY (never jump when zooming H+/-)
  useEffect(() => {
    const sc = gridScrollRef.current;
    if (!sc || isDrums) return;
    const idx = pitchRows.indexOf(69); // A4
    const targetRow = idx >= 0 ? idx : Math.floor(pitchRows.length / 2);
    sc.scrollTop = Math.max(0, targetRow * rowH);
    if (keysScrollRef.current) keysScrollRef.current.scrollTop = sc.scrollTop;
  }, [clip?.id, isDrums]);

  // Preserve center pitch when changing pitchRowH
  useEffect(() => {
    const sc = gridScrollRef.current;
    const oldH = prevRowHRef.current;
    prevRowHRef.current = pitchRowH;
    if (!sc || isDrums || oldH === pitchRowH) return;
    const centerRatio = (sc.scrollTop + sc.clientHeight / 2) / Math.max(1, pitchRows.length * oldH);
    const nextTop = Math.max(0, centerRatio * (pitchRows.length * pitchRowH) - sc.clientHeight / 2);
    sc.scrollTop = nextTop;
    if (keysScrollRef.current) keysScrollRef.current.scrollTop = nextTop;
  }, [pitchRowH, isDrums, pitchRows.length]);

  // Auto-Scroll during playback
  useEffect(() => {
    if (!isPlaying || !autoScroll || !clip) return;
    const sc = gridScrollRef.current;
    if (!sc) return;
    const clipStartBeat = (clip.startBar - 1) * beatsPerBar;
    const relPlayhead = playheadBeat - clipStartBeat;
    if (relPlayhead < 0 || relPlayhead > totalBeats) return;
    const px = relPlayhead * beatWidth;
    const viewLeft = sc.scrollLeft;
    const viewRight = viewLeft + sc.clientWidth;
    if (px < viewLeft + 24 || px > viewRight - 48) {
      sc.scrollTo({ left: Math.max(0, px - sc.clientWidth * 0.2), behavior: 'smooth' });
    }
  }, [playheadBeat, isPlaying, autoScroll, beatWidth, clip, beatsPerBar, totalBeats]);

  // Cubase Wheel Navigation (Cursor-Centered Ctrl+Wheel H-Zoom, Ctrl+Shift+Wheel V-Zoom, Shift+Wheel H-Scroll)
  useEffect(() => {
    const sc = gridScrollRef.current;
    if (!sc) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        if (e.shiftKey) {
          if (!isDrums) {
            const curH = useDawStore.getState().pianoRollRowHeight;
            const nextH = Math.max(10, Math.min(26, curH + (e.deltaY < 0 ? 2 : -2)));
            if (nextH !== curH) {
              const rect = sc.getBoundingClientRect();
              const mouseY = Math.max(0, Math.min(sc.clientHeight, e.clientY - rect.top));
              const anchorRow = (sc.scrollTop + mouseY) / curH;
              setPianoRollRowHeight(nextH);
              requestAnimationFrame(() => {
                const liveSc = gridScrollRef.current;
                if (!liveSc) return;
                const maxTop = Math.max(0, liveSc.scrollHeight - liveSc.clientHeight);
                liveSc.scrollTop = Math.max(0, Math.min(maxTop, anchorRow * nextH - mouseY));
                if (keysScrollRef.current) keysScrollRef.current.scrollTop = liveSc.scrollTop;
              });
            }
          }
        } else {
          const curW = useDawStore.getState().pianoRollBeatWidth;
          const nextW = Math.max(20, Math.min(120, curW + (e.deltaY < 0 ? 8 : -8)));
          if (nextW !== curW) {
            const rect = sc.getBoundingClientRect();
            const mouseX = Math.max(0, Math.min(sc.clientWidth, e.clientX - rect.left));
            const anchorBeat = (sc.scrollLeft + mouseX) / curW;
            setPianoRollBeatWidth(nextW);
            requestAnimationFrame(() => {
              const liveSc = gridScrollRef.current;
              if (!liveSc) return;
              const maxLeft = Math.max(0, liveSc.scrollWidth - liveSc.clientWidth);
              liveSc.scrollLeft = Math.max(0, Math.min(maxLeft, anchorBeat * nextW - mouseX));
              if (rulerScrollRef.current) rulerScrollRef.current.scrollLeft = liveSc.scrollLeft;
              if (ccScrollRef.current) ccScrollRef.current.scrollLeft = liveSc.scrollLeft;
            });
          }
        }
        return;
      }
      if (e.shiftKey) {
        e.preventDefault();
        sc.scrollLeft += e.deltaY !== 0 ? e.deltaY : e.deltaX;
      }
    };
    sc.addEventListener('wheel', onWheel, { passive: false });
    return () => sc.removeEventListener('wheel', onWheel);
  }, [isDrums, setPianoRollBeatWidth, setPianoRollRowHeight]);

  // Close right-click Tool Box on outside click or Escape
  useEffect(() => {
    if (!toolBoxPos) return;
    const onDown = (e: MouseEvent) => {
      if (toolBoxRef.current && !toolBoxRef.current.contains(e.target as Node)) {
        setToolBoxPos(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setToolBoxPos(null);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [toolBoxPos]);

  // Clear transient tool previews when switching tools
  useEffect(() => {
    if (activeTool !== 'split' && hoverGuideBeat !== null) {
      setHoverGuideBeat(null);
    }
    if (activeTool !== 'range' && beatRangePreview !== null) {
      setBeatRangePreview(null);
    }
  }, [activeTool, hoverGuideBeat, beatRangePreview]);

  const syncGridScroll = () => {
    const sc = gridScrollRef.current;
    if (!sc) return;
    if (rulerScrollRef.current) rulerScrollRef.current.scrollLeft = sc.scrollLeft;
    if (ccScrollRef.current) ccScrollRef.current.scrollLeft = sc.scrollLeft;
    if (keysScrollRef.current) keysScrollRef.current.scrollTop = sc.scrollTop;
  };

  const snap = (b: number, bypassSnap = false) => {
    if (!snapEnabled || snapBeats <= 0 || bypassSnap) {
      return Math.max(0, Number(b.toFixed(4)));
    }
    return Math.max(0, Math.round(b / snapBeats) * snapBeats);
  };

  // Ghost notes from other tracks overlapping active clip
  const ghostNotes = useMemo(() => {
    if (!clip || ghostSource === 'off') return [];
    const clipStartBeat = (clip.startBar - 1) * beatsPerBar;
    const clipEndBeat = clipStartBeat + clip.lengthBars * beatsPerBar;
    const list: { pitch: number; startBeat: number; durationBeats: number; color: string }[] = [];

    for (const c of activeProject.clips) {
      if (c.id === clip.id || c.trackId === clip.trackId || c.muted) continue;
      if (ghostSource !== 'all' && c.trackId !== ghostSource) continue;
      const tr = activeProject.tracks.find((t) => t.id === c.trackId);
      if (!tr) continue;
      const cStart = (c.startBar - 1) * beatsPerBar;
      for (const n of c.notes) {
        const absStart = cStart + n.startBeat;
        const absEnd = absStart + n.durationBeats;
        if (absEnd > clipStartBeat && absStart < clipEndBeat) {
          list.push({
            pitch: n.pitch,
            startBeat: absStart - clipStartBeat,
            durationBeats: n.durationBeats,
            color: tr.color,
          });
        }
      }
    }
    return list;
  }, [clip, ghostSource, activeProject.clips, activeProject.tracks, beatsPerBar]);

  const findNoteAt = (beat: number, pitch: number): { note: MidiNote; edge: NoteHitEdge } | null => {
    if (!clip) return null;
    for (let i = clip.notes.length - 1; i >= 0; i -= 1) {
      const n = clip.notes[i];
      if (n.pitch === pitch && beat >= n.startBeat && beat <= n.startBeat + n.durationBeats) {
        const notePxWidth = n.durationBeats * beatWidth;
        const pxFromStart = (beat - n.startBeat) * beatWidth;
        const pxFromEnd = (n.startBeat + n.durationBeats - beat) * beatWidth;
        let edge: NoteHitEdge = 'body';
        if (notePxWidth >= 16) {
          if (pxFromEnd <= 7) edge = 'right';
          else if (pxFromStart <= 7) edge = 'left';
        } else if (notePxWidth >= 10 && pxFromEnd <= 5) {
          edge = 'right';
        }
        return { note: n, edge };
      }
    }
    return null;
  };

  // 1. Pinned Top Ruler
  useEffect(() => {
    const canvas = rulerCanvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = gridWidth * dpr;
    canvas.height = RULER_H * dpr;
    canvas.style.width = `${gridWidth}px`;
    canvas.style.height = `${RULER_H}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);

    const styles = getComputedStyle(document.documentElement);
    const bgPanel = styles.getPropertyValue('--bg-panel').trim();
    const textPrimary = styles.getPropertyValue('--text-primary').trim();
    const textMuted = styles.getPropertyValue('--text-muted').trim();
    const borderStrong = styles.getPropertyValue('--border-strong').trim();
    const borderSubtle = styles.getPropertyValue('--border-subtle').trim();
    const accent = styles.getPropertyValue('--accent').trim();

    ctx.fillStyle = bgPanel;
    ctx.fillRect(0, 0, gridWidth, RULER_H);

    for (let b = 0; b <= totalBeats; b += 1) {
      const x = b * beatWidth;
      const isBar = Math.abs(b % beatsPerBar) < 0.001;
      ctx.strokeStyle = isBar ? borderStrong : borderSubtle;
      ctx.beginPath();
      ctx.moveTo(x, isBar ? 0 : RULER_H - 6);
      ctx.lineTo(x, RULER_H);
      ctx.stroke();
    }

    if (clip) {
      if (activeProject.loopEnabled) {
        const clipStartBar = clip.startBar;
        const clipEndBar = clip.startBar + clip.lengthBars - 1;
        const ovStart = Math.max(clipStartBar, activeProject.loopRange[0]);
        const ovEnd = Math.min(clipEndBar, activeProject.loopRange[1]);
        if (ovStart <= ovEnd) {
          const lx = (ovStart - clipStartBar) * beatsPerBar * beatWidth;
          const lw = (ovEnd - ovStart + 1) * beatsPerBar * beatWidth;
          ctx.fillStyle = accent;
          ctx.globalAlpha = 0.72;
          ctx.fillRect(lx, 0, lw, 4);
          ctx.globalAlpha = 1;
        }
      }

      for (let bar = 0; bar < clip.lengthBars; bar += 1) {
        const x = bar * beatsPerBar * beatWidth;
        const barStart = bar * beatsPerBar;
        const barNotes = clip.notes.filter((n) => n.startBeat >= barStart && n.startBeat < barStart + beatsPerBar);
        const absBar = Math.floor(clip.startBar + bar);
        const chordObj = activeProject.chordTrack.find((c) => c.bar === absBar);
        const chord = isDrums ? 'Drums' : (chordObj?.symbol ?? detectChordLabel(barNotes.map((n) => n.pitch)));

        ctx.fillStyle = textMuted;
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${absBar}`, x + 5, RULER_H / 2 + 1);

        ctx.fillStyle = textPrimary;
        ctx.font = '10.5px sans-serif';
        ctx.fillText(chord, x + 26, RULER_H / 2 + 1);
      }

      if (clip.loopLengthBars && clip.loopLengthBars > 0 && clip.loopLengthBars < clip.lengthBars) {
        const loopEndX = clip.loopLengthBars * beatsPerBar * beatWidth;
        ctx.save();
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(loopEndX, 0);
        ctx.lineTo(loopEndX, RULER_H);
        ctx.stroke();

        const badgeX = Math.max(2, Math.min(gridWidth - 34, loopEndX + 4));
        ctx.fillStyle = 'rgba(245, 158, 11, 0.2)';
        ctx.fillRect(badgeX, 3, 30, 12);
        ctx.fillStyle = '#f59e0b';
        ctx.font = 'bold 8.5px "JetBrains Mono", monospace';
        ctx.textBaseline = 'middle';
        ctx.fillText('LOOP', badgeX + 3, 9.5);
        ctx.restore();
      }

      const clipStartBeat = (clip.startBar - 1) * beatsPerBar;
      const relPlayhead = playheadBeat - clipStartBeat;
      if (relPlayhead >= 0 && relPlayhead <= totalBeats) {
        const px = relPlayhead * beatWidth;
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.moveTo(px - 5, RULER_H - 7);
        ctx.lineTo(px + 5, RULER_H - 7);
        ctx.lineTo(px, RULER_H);
        ctx.closePath();
        ctx.fill();
      }
    }
  }, [
    theme,
    clip,
    activeProject.chordTrack,
    activeProject.loopEnabled,
    activeProject.loopRange,
    gridWidth,
    beatWidth,
    totalBeats,
    beatsPerBar,
    playheadBeat,
    isDrums,
  ]);

  // 2. Pinned Left Piano Keyboard / 14 GM Drum Pads
  useEffect(() => {
    const canvas = keysCanvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = keyColW * dpr;
    canvas.height = gridHeight * dpr;
    canvas.style.width = `${keyColW}px`;
    canvas.style.height = `${gridHeight}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);

    const styles = getComputedStyle(document.documentElement);
    const keyWhite = styles.getPropertyValue('--key-white').trim();
    const keyWhiteHover = styles.getPropertyValue('--key-white-hover').trim();
    const keyBlack = styles.getPropertyValue('--key-black').trim();
    const keyBlackHover = styles.getPropertyValue('--key-black-hover').trim();
    const keyActive = styles.getPropertyValue('--key-active').trim();
    const keyBorder = styles.getPropertyValue('--key-border').trim();
    const bgElevated = styles.getPropertyValue('--bg-elevated').trim();
    const bgHover = styles.getPropertyValue('--bg-hover').trim();
    const textPrimary = styles.getPropertyValue('--text-primary').trim();
    const textMuted = styles.getPropertyValue('--text-muted').trim();
    const borderSubtle = styles.getPropertyValue('--border-subtle').trim();

    const blackW = Math.round(keyColW * 0.62);

    if (isDrums) {
      pitchRows.forEach((pitch, idx) => {
        const y = idx * rowH;
        const isPressed = activeKeyPitch === pitch || liveActivePitches.includes(pitch);
        const isHovered = hoverPitch === pitch;
        ctx.fillStyle = isPressed ? keyActive : isHovered ? bgHover : bgElevated;
        ctx.fillRect(0, y, keyColW, rowH);
        ctx.strokeStyle = borderSubtle;
        ctx.strokeRect(0, y, keyColW, rowH);

        const lane = DRUM_LANES.find((d) => d.pitch === pitch);
        ctx.fillStyle = isPressed ? '#ffffff' : textPrimary;
        ctx.font = '9.5px "JetBrains Mono", monospace';
        ctx.textBaseline = 'middle';
        ctx.fillText(lane?.name ?? String(pitch), 5, y + rowH / 2);
      });
      return;
    }

    if (scaleFold) {
      pitchRows.forEach((pitch, idx) => {
        const y = idx * rowH;
        const black = isBlackKey(pitch);
        const isPressed = activeKeyPitch === pitch || liveActivePitches.includes(pitch);
        const isHovered = hoverPitch === pitch;
        ctx.fillStyle = isPressed
          ? keyActive
          : isHovered
            ? (black ? keyBlackHover : keyWhiteHover)
            : (black ? keyBlack : keyWhite);
        ctx.fillRect(0, y, keyColW, rowH);
        ctx.strokeStyle = keyBorder;
        ctx.lineWidth = pitch % 12 === 0 ? 1.2 : 0.75;
        ctx.beginPath();
        ctx.moveTo(0, y + rowH);
        ctx.lineTo(keyColW, y + rowH);
        ctx.stroke();

        ctx.fillStyle = isPressed ? '#ffffff' : black ? '#f1f5f9' : pitch % 12 === 0 ? '#1e293b' : textMuted;
        ctx.font = '9.5px "JetBrains Mono", monospace';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'right';
        ctx.fillText(midiToNoteName(pitch), keyColW - 4, y + rowH / 2);
        ctx.textAlign = 'left';
      });
      return;
    }

    // Chromatic Mode: Pass 1 — White keys only (7 per octave, spanning adjacent black-key halves)
    pitchRows.forEach((pitch, idx) => {
      if (isBlackKey(pitch)) return;
      const y = idx * rowH;
      const topY = idx > 0 && isBlackKey(pitch + 1) ? y - rowH * 0.5 : y;
      const bottomY = idx < pitchRows.length - 1 && isBlackKey(pitch - 1) ? y + rowH * 1.5 : y + rowH;
      const isPressed = activeKeyPitch === pitch || liveActivePitches.includes(pitch);
      const isHovered = hoverPitch === pitch;

      ctx.fillStyle = isPressed ? keyActive : isHovered ? keyWhiteHover : keyWhite;
      ctx.fillRect(0, topY, keyColW, bottomY - topY);

      ctx.strokeStyle = keyBorder;
      ctx.lineWidth = pitch % 12 === 0 ? 1.2 : 0.75;
      ctx.beginPath();
      ctx.moveTo(0, bottomY);
      ctx.lineTo(keyColW, bottomY);
      ctx.stroke();

      if (pitch % 12 === 0 || isPressed || isHovered) {
        ctx.fillStyle = isPressed ? '#ffffff' : '#1e293b';
        ctx.font = '9.5px "JetBrains Mono", monospace';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'right';
        ctx.fillText(midiToNoteName(pitch), keyColW - 4, y + rowH * 0.5);
        ctx.textAlign = 'left';
      }
    });

    // Chromatic Mode: Pass 2 — Black keys overlaid cleanly on top (5 per octave)
    pitchRows.forEach((pitch, idx) => {
      if (!isBlackKey(pitch)) return;
      const y = idx * rowH;
      const isPressed = activeKeyPitch === pitch || liveActivePitches.includes(pitch);
      const isHovered = hoverPitch === pitch;

      ctx.fillStyle = isPressed ? keyActive : isHovered ? keyBlackHover : keyBlack;
      ctx.beginPath();
      ctx.roundRect(0, y + 0.5, blackW, rowH - 1, [0, 2, 2, 0]);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 0.75;
      ctx.stroke();

      if (isPressed || isHovered) {
        ctx.fillStyle = '#ffffff';
        ctx.font = '9px "JetBrains Mono", monospace';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'right';
        ctx.fillText(midiToNoteName(pitch), blackW - 4, y + rowH * 0.5);
        ctx.textAlign = 'left';
      }
    });
  }, [theme, pitchRows, rowH, gridHeight, isDrums, keyColW, activeKeyPitch, hoverPitch, liveActivePitches, scaleFold]);

  // 3. Note Grid + Ghost Notes + Live Diff + Muted Notes + Split Guide + Marquee
  useEffect(() => {
    const canvas = gridCanvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = gridWidth * dpr;
    canvas.height = gridHeight * dpr;
    canvas.style.width = `${gridWidth}px`;
    canvas.style.height = `${gridHeight}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);

    const styles = getComputedStyle(document.documentElement);
    const bgApp = styles.getPropertyValue('--bg-app').trim();
    const gridLine = styles.getPropertyValue('--grid-line').trim();
    const gridBeat = styles.getPropertyValue('--grid-beat').trim();
    const gridBar = styles.getPropertyValue('--grid-bar').trim();
    const scaleBg = styles.getPropertyValue('--grid-scale-bg').trim();
    const nonScaleBg = styles.getPropertyValue('--grid-nonscale-bg').trim();
    const accent = styles.getPropertyValue('--accent').trim();

    ctx.fillStyle = bgApp;
    ctx.fillRect(0, 0, gridWidth, gridHeight);

    pitchRows.forEach((pitch, idx) => {
      const y = idx * rowH;
      const inScale = isDrums || isInScale(pitch, activeProject.meta.keyRoot, activeProject.meta.scale);
      ctx.fillStyle = scaleHighlight
        ? inScale
          ? scaleBg
          : nonScaleBg
        : !isDrums && isBlackKey(pitch)
          ? nonScaleBg
          : bgApp;
      ctx.fillRect(0, y, gridWidth, rowH);

      ctx.strokeStyle = pitch % 12 === 0 && !isDrums ? gridBeat : gridLine;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y + rowH);
      ctx.lineTo(gridWidth, y + rowH);
      ctx.stroke();
    });

    const gridStep = snapBeats > 0 ? snapBeats : 0.25;
    for (let b = 0; b <= totalBeats; b = Number((b + gridStep).toFixed(4))) {
      const x = b * beatWidth;
      const isBar = Math.abs(b % beatsPerBar) < 0.001;
      const isBeat = Math.abs(b % 1) < 0.001;
      ctx.strokeStyle = isBar ? gridBar : isBeat ? gridBeat : gridLine;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, gridHeight);
      ctx.stroke();
    }

    // Draw Ghost Notes from other tracks behind active clip
    for (const gn of ghostNotes) {
      const rowIdx = pitchRows.indexOf(gn.pitch);
      if (rowIdx === -1) continue;
      const x = gn.startBeat * beatWidth + 0.5;
      const y = rowIdx * rowH + 2;
      const w = Math.max(4, gn.durationBeats * beatWidth - 1);
      const h = Math.max(4, rowH - 4);
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = gn.color;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 2);
      ctx.fill();
      ctx.restore();
    }

    const drawNoteRect = (
      note: MidiNote,
      fill: string,
      stroke: string,
      dashed = false,
      alpha = 1,
      showLabel = true,
      isMutedStyle = false,
    ) => {
      const rowIdx = pitchRows.indexOf(note.pitch);
      if (rowIdx === -1) return;
      const x = note.startBeat * beatWidth + 0.5;
      const y = rowIdx * rowH + 1;
      const w = Math.max(5, note.durationBeats * beatWidth - 1);
      const h = rowH - 2;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = isMutedStyle ? 'rgba(128,128,128,0.32)' : fill;
      ctx.strokeStyle = isMutedStyle && stroke !== '#ffffff' ? 'rgba(156,163,175,0.75)' : stroke;
      ctx.lineWidth = 1.2;
      if (dashed || isMutedStyle) ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 3);
      ctx.fill();
      ctx.stroke();

      if (isMutedStyle) {
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(209,213,219,0.45)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x + 2, y + 2);
        ctx.lineTo(x + w - 2, y + h - 2);
        ctx.stroke();
      } else if (!dashed && h >= 10) {
        const velW = Math.max(2, (w - 4) * (note.velocity / 127));
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.fillRect(x + 2, y + h - 2.5, velW, 1.5);
      }

      if (showLabel && h >= 11) {
        if (isMutedStyle && w >= 20) {
          ctx.fillStyle = 'rgba(229,231,235,0.85)';
          ctx.font = '8.5px "JetBrains Mono", monospace';
          ctx.textBaseline = 'middle';
          const label = !isDrums && w >= 44 ? `[M] ${midiToNoteName(note.pitch)}` : '[M]';
          ctx.fillText(label, x + 3, y + h / 2);
        } else if (!isMutedStyle && !isDrums && w >= 28) {
          ctx.fillStyle = '#ffffff';
          ctx.font = '9px "JetBrains Mono", monospace';
          ctx.textBaseline = 'middle';
          ctx.fillText(midiToNoteName(note.pitch), x + 4, y + h / 2);
        }
      }
      ctx.restore();
    };

    if (clip) {
      const addedSet = new Set(clipDiff?.added.map((n) => n.id) ?? []);
      const modMap = new Map(clipDiff?.modified.map((m) => [m.after.id, m.before]) ?? []);
      const selectedSet = new Set(selection.noteIds);
      const trackColor = track?.color ?? '#60a5fa';
      const activeDiffMode: DiffViewMode = previewingOriginal ? 'original' : diffMode;

      if (clipDiff && activeDiffMode === 'diff') {
        for (const rem of clipDiff.removed) {
          drawNoteRect(rem, 'rgba(239, 68, 68, 0.16)', '#ef4444', true, 0.85, false);
        }
      }

      const notesToRender =
        activeDiffMode === 'original' && pendingDiff
          ? pendingDiff.beforeProject.clips.find((c) => c.id === clip.id)?.notes ?? clip.notes
          : clip.notes;

      for (const note of notesToRender) {
        const isSel = selectedSet.has(note.id);
        const isAdded = activeDiffMode === 'diff' && addedSet.has(note.id);
        const modBefore = activeDiffMode === 'diff' ? modMap.get(note.id) : undefined;
        const muted = Boolean(note.muted);

        if (modBefore) {
          drawNoteRect(modBefore, 'rgba(245, 158, 11, 0.12)', '#f59e0b', true, 0.55, false);
        }
        if (isAdded) {
          drawNoteRect(note, 'rgba(34, 197, 94, 0.45)', '#22c55e', false, 1, true, muted);
        } else if (modBefore) {
          drawNoteRect(note, 'rgba(245, 158, 11, 0.45)', '#f59e0b', false, 1, true, muted);
        } else {
          const velAlpha = 0.52 + (note.velocity / 127) * 0.48;
          drawNoteRect(
            note,
            isSel ? accent : trackColor,
            isSel ? '#ffffff' : trackColor,
            false,
            isSel ? 1 : velAlpha,
            true,
            muted,
          );
        }
      }

      if (clip.loopLengthBars && clip.loopLengthBars > 0 && clip.loopLengthBars < clip.lengthBars) {
        const loopEndX = clip.loopLengthBars * beatsPerBar * beatWidth;
        if (loopEndX < gridWidth) {
          ctx.save();
          ctx.fillStyle = theme === 'light' ? 'rgba(100, 116, 139, 0.16)' : 'rgba(15, 23, 42, 0.36)';
          ctx.fillRect(loopEndX, 0, gridWidth - loopEndX, gridHeight);

          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(loopEndX, 0);
          ctx.lineTo(loopEndX, gridHeight);
          ctx.stroke();

          ctx.setLineDash([]);
          ctx.fillStyle = '#f59e0b';
          ctx.font = 'bold 10px "JetBrains Mono", monospace';
          ctx.textBaseline = 'top';
          if (gridWidth - loopEndX >= 96) {
            ctx.fillText('LOOPED REGION', loopEndX + 8, 8);
          }
          ctx.restore();
        }
      }

      const clipStartBeat = (clip.startBar - 1) * beatsPerBar;
      const relPlayhead = playheadBeat - clipStartBeat;
      if (relPlayhead >= 0 && relPlayhead <= totalBeats) {
        const px = relPlayhead * beatWidth;
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(px, 0);
        ctx.lineTo(px, gridHeight);
        ctx.stroke();
      }
    }

    if (activeTool === 'split' && hoverGuideBeat !== null) {
      const gx = hoverGuideBeat * beatWidth;
      ctx.save();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, gridHeight);
      ctx.stroke();
      ctx.restore();
    }

    if (beatRangePreview) {
      const minB = Math.min(beatRangePreview.startBeat, beatRangePreview.endBeat);
      const maxB = Math.max(beatRangePreview.startBeat, beatRangePreview.endBeat);
      const rx = minB * beatWidth;
      const rw = Math.max(2, (maxB - minB) * beatWidth);
      ctx.save();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.fillRect(rx, 0, rw, gridHeight);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(rx, 0);
      ctx.lineTo(rx, gridHeight);
      ctx.moveTo(rx + rw, 0);
      ctx.lineTo(rx + rw, gridHeight);
      ctx.stroke();
      ctx.restore();
    }

    if (marquee) {
      const mx = Math.min(marquee.x1, marquee.x2);
      const my = Math.min(marquee.y1, marquee.y2);
      const mw = Math.abs(marquee.x2 - marquee.x1);
      const mh = Math.abs(marquee.y2 - marquee.y1);
      ctx.fillStyle = 'rgba(59, 130, 246, 0.16)';
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1;
      ctx.fillRect(mx, my, mw, mh);
      ctx.strokeRect(mx, my, mw, mh);
    }
  }, [
    theme,
    clip,
    track,
    pitchRows,
    rowH,
    gridWidth,
    gridHeight,
    beatWidth,
    snapBeats,
    totalBeats,
    beatsPerBar,
    scaleHighlight,
    activeProject.meta.keyRoot,
    activeProject.meta.scale,
    selection.noteIds,
    clipDiff,
    diffMode,
    previewingOriginal,
    pendingDiff,
    playheadBeat,
    isDrums,
    marquee,
    beatRangePreview,
    ghostNotes,
    activeTool,
    hoverGuideBeat,
  ]);

  // 4. Synchronized Velocity / Pitch Bend / CC Lane + Line Tool Preview
  useEffect(() => {
    if (!showCcLane) return;
    const canvas = ccCanvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = gridWidth * dpr;
    canvas.height = ccHeight * dpr;
    canvas.style.width = `${gridWidth}px`;
    canvas.style.height = `${ccHeight}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);

    const styles = getComputedStyle(document.documentElement);
    const bgWell = styles.getPropertyValue('--bg-well').trim();
    const gridBeat = styles.getPropertyValue('--grid-beat').trim();
    const gridLine = styles.getPropertyValue('--grid-line').trim();
    const accent = styles.getPropertyValue('--accent').trim();

    ctx.fillStyle = bgWell;
    ctx.fillRect(0, 0, gridWidth, ccHeight);

    [0.2, 0.5, 0.8].forEach((r) => {
      ctx.strokeStyle = gridLine;
      ctx.beginPath();
      ctx.moveTo(0, ccHeight * r);
      ctx.lineTo(gridWidth, ccHeight * r);
      ctx.stroke();
    });

    for (let b = 0; b <= totalBeats; b += 1) {
      const x = b * beatWidth;
      ctx.strokeStyle = gridBeat;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, ccHeight);
      ctx.stroke();
    }

    if (!clip) return;
    const trackColor = track?.color ?? '#60a5fa';

    if (ccLane === 0) {
      for (const note of clip.notes) {
        const x = note.startBeat * beatWidth;
        const barH = Math.max(4, (note.velocity / 127) * (ccHeight - 10));
        const isSel = selection.noteIds.includes(note.id);
        ctx.fillStyle = note.muted ? 'rgba(156,163,175,0.45)' : isSel ? accent : trackColor;
        ctx.globalAlpha = note.muted ? 0.5 : isSel ? 1 : 0.72;
        ctx.fillRect(x, ccHeight - barH, 5, barH);
        ctx.beginPath();
        ctx.arc(x + 2.5, ccHeight - barH, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    } else {
      const evs = clip.ccEvents.filter((e) => e.cc === ccLane);
      if (evs.length > 0) {
        ctx.strokeStyle = trackColor;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        evs.forEach((ev, idx) => {
          const x = ev.beat * beatWidth;
          const y = ccHeight - 4 - (ev.value / 127) * (ccHeight - 10);
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
        evs.forEach((ev) => {
          const x = ev.beat * beatWidth;
          const y = ccHeight - 4 - (ev.value / 127) * (ccHeight - 10);
          ctx.fillStyle = trackColor;
          ctx.beginPath();
          ctx.arc(x, y, 3, 0, Math.PI * 2);
          ctx.fill();
        });
      }
    }

    if (ccLinePreview) {
      ctx.save();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.shadowColor = accent;
      ctx.shadowBlur = 6;
      ctx.beginPath();
      ctx.moveTo(ccLinePreview.x1, ccLinePreview.y1);
      ctx.lineTo(ccLinePreview.x2, ccLinePreview.y2);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(ccLinePreview.x1, ccLinePreview.y1, 3.5, 0, Math.PI * 2);
      ctx.arc(ccLinePreview.x2, ccLinePreview.y2, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    const clipStartBeat = (clip.startBar - 1) * beatsPerBar;
    const relPlayhead = playheadBeat - clipStartBeat;
    if (relPlayhead >= 0 && relPlayhead <= totalBeats) {
      const px = relPlayhead * beatWidth;
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, ccHeight);
      ctx.stroke();
    }
  }, [
    theme,
    showCcLane,
    ccHeight,
    ccLane,
    clip,
    track,
    gridWidth,
    beatWidth,
    totalBeats,
    beatsPerBar,
    selection.noteIds,
    playheadBeat,
    ccLinePreview,
  ]);

  const handleRulerMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!clip || e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clipStartBeat = (clip.startBar - 1) * beatsPerBar;
    const updateSeek = (clientX: number) => {
      const x = Math.max(0, Math.min(gridWidth, clientX - rect.left));
      seekBeat(clipStartBeat + x / beatWidth);
    };
    updateSeek(e.clientX);
    const onMove = (ev: MouseEvent) => updateSeek(ev.clientX);
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const resolveKeyPitchAt = (localX: number, localY: number): number | undefined => {
    const rowIdx = Math.floor(localY / rowH);
    const rowPitch = pitchRows[rowIdx];
    if (rowPitch === undefined) return undefined;
    if (isDrums || scaleFold || !isBlackKey(rowPitch)) return rowPitch;
    const blackW = Math.round(keyColW * 0.62);
    if (localX <= blackW) return rowPitch;
    const inRowY = localY - rowIdx * rowH;
    return inRowY < rowH * 0.5 ? (pitchRows[rowIdx - 1] ?? rowPitch) : (pitchRows[rowIdx + 1] ?? rowPitch);
  };

  const handleKeysMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pitch = resolveKeyPitchAt(e.clientX - rect.left, e.clientY - rect.top);
    if (pitch === undefined) return;

    let lastPitch = pitch;
    setActiveKeyPitch(pitch);
    audioEngine.auditionInstrument(sound, {
      pitch,
      bank: track?.bank,
      program: track?.program,
      isDrums,
    });
    const onMove = (ev: MouseEvent) => {
      const nextPitch = resolveKeyPitchAt(ev.clientX - rect.left, ev.clientY - rect.top);
      if (nextPitch !== undefined && nextPitch !== lastPitch) {
        lastPitch = nextPitch;
        setActiveKeyPitch(nextPitch);
        audioEngine.auditionInstrument(sound, {
          pitch: nextPitch,
          bank: track?.bank,
          program: track?.program,
          isDrums,
        });
      }
    };
    const onUp = () => {
      setActiveKeyPitch(null);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleGridMouseMoveCursor = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const beat = Math.max(0, (e.clientX - rect.left) / beatWidth);
    const pitch = pitchRows[Math.floor((e.clientY - rect.top) / rowH)];
    if (pitch !== hoverPitch) setHoverPitch(pitch ?? null);
    const snappedHoverBeat = Number(beat.toFixed(2));
    if (hoverBeat === null || Math.abs(snappedHoverBeat - hoverBeat) >= 0.05) {
      setHoverBeat(snappedHoverBeat);
    }

    if (activeTool === 'split') {
      setHoverGuideBeat(snap(Math.min(totalBeats, beat), e.ctrlKey || e.metaKey));
      setGridCursor('crosshair');
      return;
    }
    if (hoverGuideBeat !== null) setHoverGuideBeat(null);

    if (activeTool === 'zoom') {
      setGridCursor(e.altKey ? 'zoom-out' : 'zoom-in');
      return;
    }

    if (activeTool === 'range' || activeTool === 'draw' || activeTool === 'line') {
      setGridCursor('crosshair');
      return;
    }

    if (pitch === undefined) {
      setGridCursor('default');
      return;
    }

    const hit = findNoteAt(beat, pitch);
    if (activeTool === 'erase' || activeTool === 'mute' || activeTool === 'glue') {
      setGridCursor(hit ? 'pointer' : 'default');
      return;
    }

    // Select tool
    if (hit) {
      if (hit.edge === 'left' || hit.edge === 'right') setGridCursor('ew-resize');
      else if ((e.ctrlKey || e.metaKey) && e.shiftKey) setGridCursor('ns-resize');
      else setGridCursor('grab');
    } else {
      setGridCursor(e.altKey ? 'crosshair' : 'default');
    }
  };

  const handleGridContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const BOX_W = 156;
    const BOX_H = 292;
    const x = Math.max(8, Math.min(window.innerWidth - BOX_W - 8, e.clientX));
    const y = Math.max(8, Math.min(window.innerHeight - BOX_H - 8, e.clientY));
    setToolBoxPos({ x, y });
  };

  const handleGridMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    activatePane();
    if (toolBoxPos) setToolBoxPos(null);

    // Middle-click 2D Hand Pan
    if (e.button === 1) {
      e.preventDefault();
      const sc = gridScrollRef.current;
      if (!sc) return;
      const startX = e.clientX;
      const startY = e.clientY;
      const startLeft = sc.scrollLeft;
      const startTop = sc.scrollTop;
      setGridCursor('grabbing');
      const onMove = (ev: MouseEvent) => {
        sc.scrollLeft = startLeft - (ev.clientX - startX);
        sc.scrollTop = startTop - (ev.clientY - startY);
      };
      const onUp = () => {
        setGridCursor('default');
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return;
    }

    if (!clip || e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const localX = e.clientX - rect.left;
    const localY = e.clientY - rect.top;

    // Zoom (6) — Click to zoom in horizontally, Alt+Click to zoom out (cursor-anchored)
    if (activeTool === 'zoom') {
      const sc = gridScrollRef.current;
      const nextWidth = Math.max(20, Math.min(120, e.altKey ? beatWidth - 12 : beatWidth + 12));
      if (sc && nextWidth !== beatWidth) {
        const scRect = sc.getBoundingClientRect();
        const mouseX = Math.max(0, Math.min(sc.clientWidth, e.clientX - scRect.left));
        const anchorBeat = (sc.scrollLeft + mouseX) / beatWidth;
        setPianoRollBeatWidth(nextWidth);
        requestAnimationFrame(() => {
          const liveSc = gridScrollRef.current;
          if (!liveSc) return;
          const maxLeft = Math.max(0, liveSc.scrollWidth - liveSc.clientWidth);
          liveSc.scrollLeft = Math.max(0, Math.min(maxLeft, anchorBeat * nextWidth - mouseX));
          if (rulerScrollRef.current) rulerScrollRef.current.scrollLeft = liveSc.scrollLeft;
          if (ccScrollRef.current) ccScrollRef.current.scrollLeft = liveSc.scrollLeft;
        });
      } else {
        setPianoRollBeatWidth(nextWidth);
      }
      return;
    }

    // Range (2) — Drag time range to select all overlapping notes
    if (activeTool === 'range') {
      const clampBeat = (clientX: number) =>
        Math.max(0, Math.min(totalBeats, (clientX - rect.left) / beatWidth));
      const startBeat = snap(clampBeat(e.clientX), e.ctrlKey || e.metaKey);
      setBeatRangePreview({ startBeat, endBeat: startBeat });

      const onMove = (ev: MouseEvent) => {
        const endBeat = snap(clampBeat(ev.clientX), ev.ctrlKey || ev.metaKey);
        setBeatRangePreview({ startBeat, endBeat });
      };

      const onUp = (ev: MouseEvent) => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        const endBeat = snap(clampBeat(ev.clientX), ev.ctrlKey || ev.metaKey);
        const minBeat = Math.min(startBeat, endBeat);
        const maxBeat = Math.max(startBeat, endBeat);
        const noteIds = clip.notes
          .filter((n) => n.startBeat + n.durationBeats > minBeat && n.startBeat < maxBeat)
          .map((n) => n.id);
        if (ev.shiftKey) {
          setSelection({ noteIds: Array.from(new Set([...selection.noteIds, ...noteIds])) });
        } else {
          setSelection({ noteIds });
        }
        setBeatRangePreview(null);
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return;
    }

    const rowIdx = Math.floor(localY / rowH);
    const pitch = pitchRows[rowIdx];
    if (pitch === undefined) return;

    const beat = localX / beatWidth;
    const hit = findNoteAt(beat, pitch);
    const bypass = e.ctrlKey || e.metaKey;

    // Split (3)
    if (activeTool === 'split') {
      if (hit) {
        const splitBeat = snap(beat, bypass);
        const origEnd = hit.note.startBeat + hit.note.durationBeats;
        if (splitBeat > hit.note.startBeat + 0.03 && splitBeat < origEnd - 0.03) {
          dispatchCommand({
            type: 'SPLIT_NOTE',
            clipId: clip.id,
            noteId: hit.note.id,
            splitBeat,
            rightNoteId: nextId('note'),
          });
        }
      }
      return;
    }

    // Glue (4)
    if (activeTool === 'glue') {
      if (hit) {
        const selectedSamePitch = clip.notes.filter(
          (n) => selection.noteIds.includes(n.id) && n.pitch === hit.note.pitch,
        );
        let targetIds: string[] = [];
        if (selectedSamePitch.length >= 2) {
          targetIds = selectedSamePitch.map((n) => n.id);
        } else {
          const samePitchSorted = clip.notes
            .filter((n) => n.pitch === hit.note.pitch)
            .sort((a, b) => a.startBeat - b.startBeat);
          const idx = samePitchSorted.findIndex((n) => n.id === hit.note.id);
          if (idx !== -1 && idx + 1 < samePitchSorted.length) {
            targetIds = [samePitchSorted[idx].id, samePitchSorted[idx + 1].id];
          }
        }
        if (targetIds.length >= 2) {
          const mergedNoteId = nextId('note');
          dispatchCommand({
            type: 'GLUE_NOTES',
            clipId: clip.id,
            noteIds: targetIds,
            mergedNoteId,
          });
          setSelection({ noteIds: [mergedNoteId] });
        }
      }
      return;
    }

    // Erase (5) — Click or drag sweep across notes in 1 atomic Undo snapshot
    if (activeTool === 'erase') {
      const beforeSnapshot: Project = structuredClone(useDawStore.getState().project);
      const erasedIds = new Set<string>();

      const eraseAt = (clientX: number, clientY: number) => {
        const b = (clientX - rect.left) / beatWidth;
        const r = Math.floor((clientY - rect.top) / rowH);
        const p = pitchRows[r];
        if (p === undefined) return;
        const latestClip = useDawStore.getState().project.clips.find((c) => c.id === clip.id);
        if (!latestClip) return;
        for (let i = latestClip.notes.length - 1; i >= 0; i -= 1) {
          const n = latestClip.notes[i];
          if (n.pitch === p && b >= n.startBeat && b <= n.startBeat + n.durationBeats) {
            if (!erasedIds.has(n.id)) {
              erasedIds.add(n.id);
              dispatchTransientCommand({ type: 'DELETE_NOTES', clipId: clip.id, noteIds: [n.id] });
            }
            break;
          }
        }
      };

      eraseAt(e.clientX, e.clientY);
      const onMove = (ev: MouseEvent) => eraseAt(ev.clientX, ev.clientY);
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        if (erasedIds.size > 0) {
          // Clean selection & commit 1 atomic Undo snapshot
          const currentSel = useDawStore.getState().selection.noteIds.filter((id) => !erasedIds.has(id));
          setSelection({ noteIds: currentSel });
          commitUndoSnapshot(beforeSnapshot);
        }
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return;
    }

    // Mute (7) — Click or drag across notes to toggle muted in 1 atomic Undo snapshot
    if (activeTool === 'mute') {
      const beforeSnapshot: Project = structuredClone(useDawStore.getState().project);
      const origMutedMap = new Map(clip.notes.map((n) => [n.id, Boolean(n.muted)]));
      const toggledIds = new Set<string>();

      const muteAt = (clientX: number, clientY: number) => {
        const b = (clientX - rect.left) / beatWidth;
        const r = Math.floor((clientY - rect.top) / rowH);
        const p = pitchRows[r];
        if (p === undefined) return;
        const latestClip = useDawStore.getState().project.clips.find((c) => c.id === clip.id);
        if (!latestClip) return;
        for (let i = latestClip.notes.length - 1; i >= 0; i -= 1) {
          const n = latestClip.notes[i];
          if (n.pitch === p && b >= n.startBeat && b <= n.startBeat + n.durationBeats) {
            if (!toggledIds.has(n.id)) {
              toggledIds.add(n.id);
              dispatchTransientCommand({
                type: 'UPDATE_NOTES',
                clipId: clip.id,
                updates: [{ id: n.id, muted: !origMutedMap.get(n.id) }],
              });
            }
            break;
          }
        }
      };

      muteAt(e.clientX, e.clientY);
      const onMove = (ev: MouseEvent) => muteAt(ev.clientX, ev.clientY);
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        if (toggledIds.size > 0) commitUndoSnapshot(beforeSnapshot);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return;
    }

    // Select (1) on existing note
    if (hit && activeTool !== 'draw') {
      let activeIds = selection.noteIds;
      const isDirectVelGesture = (e.ctrlKey || e.metaKey) && e.shiftKey;

      if (e.shiftKey && !isDirectVelGesture) {
        activeIds = activeIds.includes(hit.note.id)
          ? activeIds.filter((id) => id !== hit.note.id)
          : [...activeIds, hit.note.id];
      } else if (!activeIds.includes(hit.note.id)) {
        activeIds = isDirectVelGesture && e.shiftKey ? [...activeIds, hit.note.id] : [hit.note.id];
      }
      setSelection({ noteIds: activeIds });
      lastDurationRef.current = hit.note.durationBeats;
      lastVelocityRef.current = hit.note.velocity;
      audioEngine.auditionNote(hit.note.pitch, isDrums ? 'drums' : (sound?.synthProfile ?? 'epiano'));

      const startX = e.clientX;
      const startY = e.clientY;
      const origNotes = clip.notes.filter((n) => activeIds.includes(n.id)).map((n) => ({ ...n }));
      const beforeSnapshot: Project = structuredClone(useDawStore.getState().project);
      let changed = false;

      // Ctrl/Cmd + Shift + Vertical Drag = Direct On-Note Velocity Edit
      if (isDirectVelGesture) {
        setVelocityHud({ x: e.clientX, y: e.clientY, value: hit.note.velocity });
        let lastDeltaVel = 0;
        const onMove = (ev: MouseEvent) => {
          const deltaVel = Math.round((startY - ev.clientY) * 0.6);
          const hudVel = Math.max(1, Math.min(127, hit.note.velocity + deltaVel));
          lastVelocityRef.current = hudVel;
          setVelocityHud({ x: ev.clientX, y: ev.clientY, value: hudVel });
          if (deltaVel === lastDeltaVel) return;
          lastDeltaVel = deltaVel;
          changed = true;
          dispatchTransientCommand({
            type: 'UPDATE_NOTES',
            clipId: clip.id,
            updates: origNotes.map((orig) => ({
              id: orig.id,
              velocity: Math.max(1, Math.min(127, orig.velocity + deltaVel)),
            })),
          });
        };
        const onUp = () => {
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
          setVelocityHud(null);
          if (changed) commitUndoSnapshot(beforeSnapshot);
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
        return;
      }

      const kind: NoteHitEdge = hit.edge;
      const isAltDuplicate = kind === 'body' && e.altKey;
      let clonedNotes: MidiNote[] | null = null;
      let lastDeltaBeats = 0;
      let lastDeltaRows = 0;

      const onMove = (ev: MouseEvent) => {
        const moveBypass = ev.ctrlKey || ev.metaKey;
        const step = snapEnabled && snapBeats > 0 && !moveBypass ? snapBeats : 0.0625;
        const rawDeltaBeats = (ev.clientX - startX) / beatWidth;
        const snappedDeltaBeats = Math.round(rawDeltaBeats / step) * step;
        const deltaRows = Math.round((ev.clientY - startY) / rowH);
        if (snappedDeltaBeats === lastDeltaBeats && deltaRows === lastDeltaRows) return;

        if (kind === 'body' && deltaRows !== lastDeltaRows) {
          const leadOrigIdx = pitchRows.indexOf(hit.note.pitch);
          const leadNextPitch = pitchRows[Math.max(0, Math.min(pitchRows.length - 1, leadOrigIdx + deltaRows))];
          if (leadNextPitch !== undefined) {
            audioEngine.auditionNote(leadNextPitch, isDrums ? 'drums' : (sound?.synthProfile ?? 'epiano'));
          }
        }

        lastDeltaBeats = snappedDeltaBeats;
        lastDeltaRows = deltaRows;
        changed = true;

        if (kind === 'right') {
          const nextLeadDur = Math.max(0.0625, Number((hit.note.durationBeats + snappedDeltaBeats).toFixed(4)));
          lastDurationRef.current = nextLeadDur;
          dispatchTransientCommand({
            type: 'UPDATE_NOTES',
            clipId: clip.id,
            updates: origNotes.map((orig) => ({
              id: orig.id,
              durationBeats: Math.max(0.0625, Number((orig.durationBeats + snappedDeltaBeats).toFixed(4))),
            })),
          });
        } else if (kind === 'left') {
          dispatchTransientCommand({
            type: 'UPDATE_NOTES',
            clipId: clip.id,
            updates: origNotes.map((orig) => {
              const origEnd = orig.startBeat + orig.durationBeats;
              const nextStart = Math.max(0, Math.min(origEnd - 0.0625, orig.startBeat + snappedDeltaBeats));
              const nextDur = Math.max(0.0625, Number((origEnd - nextStart).toFixed(4)));
              return {
                id: orig.id,
                startBeat: Number(nextStart.toFixed(4)),
                durationBeats: nextDur,
              };
            }),
          });
        } else if (isAltDuplicate) {
          const computeMoved = (src: MidiNote[]) =>
            src.map((orig, idx) => {
              const origRowIdx = pitchRows.indexOf(origNotes[idx].pitch);
              const nextRowIdx = Math.max(0, Math.min(pitchRows.length - 1, origRowIdx + deltaRows));
              return {
                ...orig,
                startBeat: Math.max(0, Math.min(totalBeats - 0.125, origNotes[idx].startBeat + snappedDeltaBeats)),
                pitch: pitchRows[nextRowIdx] ?? origNotes[idx].pitch,
              };
            });

          if (!clonedNotes) {
            clonedNotes = origNotes.map((orig) => ({ ...orig, id: nextId('note') }));
            const movedClones = computeMoved(clonedNotes);
            dispatchTransientCommand({
              type: 'INSERT_NOTES',
              clipId: clip.id,
              notes: movedClones,
            });
            setSelection({ noteIds: clonedNotes.map((n) => n.id) });
          } else {
            const movedClones = computeMoved(clonedNotes);
            dispatchTransientCommand({
              type: 'UPDATE_NOTES',
              clipId: clip.id,
              updates: movedClones.map((n) => ({
                id: n.id,
                startBeat: n.startBeat,
                pitch: n.pitch,
              })),
            });
          }
        } else {
          dispatchTransientCommand({
            type: 'UPDATE_NOTES',
            clipId: clip.id,
            updates: origNotes.map((orig) => {
              const origRowIdx = pitchRows.indexOf(orig.pitch);
              const nextRowIdx = Math.max(0, Math.min(pitchRows.length - 1, origRowIdx + deltaRows));
              return {
                id: orig.id,
                startBeat: Math.max(0, Math.min(totalBeats - 0.125, orig.startBeat + snappedDeltaBeats)),
                pitch: pitchRows[nextRowIdx] ?? orig.pitch,
              };
            }),
          });
        }
      };

      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        if (changed) commitUndoSnapshot(beforeSnapshot);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return;
    }

    // Draw (8) or Alt+Click / Double-click in Select tool
    if (activeTool === 'draw' || (activeTool === 'select' && (e.altKey || e.detail === 2))) {
      const step = snapEnabled && snapBeats > 0 && !bypass ? snapBeats : 0.25;
      const snappedStart = Math.max(0, Math.min(totalBeats - step, snap(beat, bypass)));
      const newId = nextId('note');
      const initDur = isDrums ? 0.25 : Math.max(0.125, lastDurationRef.current || step);
      const initVel = Math.max(1, Math.min(127, lastVelocityRef.current || 92));
      const beforeSnapshot: Project = structuredClone(useDawStore.getState().project);

      dispatchTransientCommand({
        type: 'INSERT_NOTES',
        clipId: clip.id,
        notes: [{ id: newId, pitch, startBeat: snappedStart, durationBeats: initDur, velocity: initVel }],
      });
      setSelection({ noteIds: [newId] });
      audioEngine.auditionNote(pitch, isDrums ? 'drums' : (sound?.synthProfile ?? 'epiano'));

      const startX = e.clientX;
      const onMove = (ev: MouseEvent) => {
        const dxBeats = (ev.clientX - startX) / beatWidth;
        if (Math.abs(dxBeats) < 0.08) return;
        const moveBypass = ev.ctrlKey || ev.metaKey;
        const moveStep = snapEnabled && snapBeats > 0 && !moveBypass ? snapBeats : 0.0625;
        const dur = Math.max(0.0625, Math.round((initDur + dxBeats) / moveStep) * moveStep);
        lastDurationRef.current = dur;
        dispatchTransientCommand({
          type: 'UPDATE_NOTES',
          clipId: clip.id,
          updates: [{ id: newId, durationBeats: dur }],
        });
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        commitUndoSnapshot(beforeSnapshot);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return;
    }

    // Marquee Box Selection
    const startX = localX;
    const startY = localY;
    setMarquee({ x1: startX, y1: startY, x2: startX, y2: startY });

    const onMove = (ev: MouseEvent) => {
      const x2 = Math.max(0, Math.min(gridWidth, ev.clientX - rect.left));
      const y2 = Math.max(0, Math.min(gridHeight, ev.clientY - rect.top));
      setMarquee({ x1: startX, y1: startY, x2, y2 });
    };

    const onUp = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      const x2 = Math.max(0, Math.min(gridWidth, ev.clientX - rect.left));
      const y2 = Math.max(0, Math.min(gridHeight, ev.clientY - rect.top));
      const minB = Math.min(startX, x2) / beatWidth;
      const maxB = Math.max(startX, x2) / beatWidth;
      const minR = Math.floor(Math.min(startY, y2) / rowH);
      const maxR = Math.floor(Math.max(startY, y2) / rowH);
      const selected = clip.notes
        .filter((n) => {
          const r = pitchRows.indexOf(n.pitch);
          return r >= minR && r <= maxR && n.startBeat + n.durationBeats >= minB && n.startBeat <= maxB;
        })
        .map((n) => n.id);
      if (ev.shiftKey) {
        const merged = Array.from(new Set([...selection.noteIds, ...selected]));
        setSelection({ noteIds: merged });
      } else {
        setSelection({ noteIds: selected });
      }
      setMarquee(null);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleCcMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    activatePane();
    if (!clip || e.button === 1) return;
    const rect = e.currentTarget.getBoundingClientRect();

    // Right-click or Alt+click deletes nearest CC point (when not in Line tool)
    if (ccLane !== 0 && (e.button === 2 || e.altKey)) {
      e.preventDefault();
      const beat = (e.clientX - rect.left) / beatWidth;
      const evs = clip.ccEvents.filter((ev) => ev.cc === ccLane);
      const nearest = evs.find((ev) => Math.abs(ev.beat - beat) < 0.4);
      if (nearest) {
        dispatchCommand({ type: 'DELETE_CC_EVENT', clipId: clip.id, ccEventId: nearest.id });
      }
      return;
    }

    if (e.button !== 0) return;

    const yToVal = (y: number, minVal: number) =>
      Math.max(minVal, Math.min(127, Math.round(((ccHeight - 4 - y) / Math.max(10, ccHeight - 10)) * 127)));

    // Line Tool (9) — Linear ramp on Velocity or CC lane
    if (activeTool === 'line') {
      const x1 = Math.max(0, Math.min(gridWidth, e.clientX - rect.left));
      const y1 = Math.max(0, Math.min(ccHeight, e.clientY - rect.top));
      setCcLinePreview({ x1, y1, x2: x1, y2: y1 });

      const onMove = (ev: MouseEvent) => {
        const x2 = Math.max(0, Math.min(gridWidth, ev.clientX - rect.left));
        const y2 = Math.max(0, Math.min(ccHeight, ev.clientY - rect.top));
        setCcLinePreview({ x1, y1, x2, y2 });
      };

      const onUp = (ev: MouseEvent) => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        setCcLinePreview(null);

        const x2 = Math.max(0, Math.min(gridWidth, ev.clientX - rect.left));
        const y2 = Math.max(0, Math.min(ccHeight, ev.clientY - rect.top));
        const b1 = x1 / beatWidth;
        const b2 = x2 / beatWidth;
        const minBeat = Math.min(b1, b2);
        const maxBeat = Math.max(b1, b2);
        const latestClip = useDawStore.getState().project.clips.find((c) => c.id === clip.id);
        if (!latestClip) return;

        const minVal = ccLane === 0 ? 1 : 0;
        const v1 = yToVal(y1, minVal);
        const v2 = yToVal(y2, minVal);
        const interpAt = (beat: number) => {
          if (Math.abs(b2 - b1) < 0.001) return v2;
          const t = Math.max(0, Math.min(1, (beat - b1) / (b2 - b1)));
          return Math.max(minVal, Math.min(127, Math.round(v1 + (v2 - v1) * t)));
        };

        if (ccLane === 0) {
          const targets = latestClip.notes.filter(
            (n) => n.startBeat >= minBeat - 0.001 && n.startBeat <= maxBeat + 0.001,
          );
          if (targets.length > 0) {
            dispatchCommand({
              type: 'UPDATE_NOTES',
              clipId: clip.id,
              updates: targets.map((n) => ({ id: n.id, velocity: interpAt(n.startBeat) })),
            });
          }
        } else {
          const keptSameCc = latestClip.ccEvents.filter(
            (item) => item.cc === ccLane && (item.beat < minBeat - 0.001 || item.beat > maxBeat + 0.001),
          );
          const ramp: typeof keptSameCc = [];
          const step = 0.25;
          for (let b = minBeat; b <= maxBeat + 0.0001; b = Number((b + step).toFixed(4))) {
            const clampedBeat = Number(Math.min(maxBeat, b).toFixed(4));
            ramp.push({
              id: nextId('cc'),
              cc: ccLane,
              beat: clampedBeat,
              value: interpAt(clampedBeat),
            });
          }
          if (ramp.length === 0 || Math.abs(ramp[ramp.length - 1].beat - maxBeat) > 0.01) {
            const finalBeat = Number(maxBeat.toFixed(4));
            ramp.push({
              id: nextId('cc'),
              cc: ccLane,
              beat: finalBeat,
              value: interpAt(finalBeat),
            });
          }
          dispatchCommand({
            type: 'SET_CC_EVENTS',
            clipId: clip.id,
            cc: ccLane,
            events: [...keptSameCc, ...ramp].sort((a, b) => a.beat - b.beat),
          });
        }
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return;
    }

    // Standard Freehand CC / Velocity Painting
    const beforeSnapshot: Project = structuredClone(useDawStore.getState().project);
    let changed = false;

    const paintAt = (clientX: number, clientY: number, bypass: boolean) => {
      const x = Math.max(0, Math.min(gridWidth, clientX - rect.left));
      const y = Math.max(0, Math.min(ccHeight, clientY - rect.top));
      const beat = x / beatWidth;
      const val = yToVal(y, 0);
      const latestClip = useDawStore.getState().project.clips.find((c) => c.id === clip.id);
      if (!latestClip) return;

      if (ccLane === 0) {
        const velVal = Math.max(1, val);
        const targets =
          selection.noteIds.length > 0
            ? latestClip.notes.filter((n) => selection.noteIds.includes(n.id) && Math.abs(n.startBeat - beat) < 0.75)
            : latestClip.notes.filter((n) => Math.abs(n.startBeat - beat) < 0.35);
        if (targets.length > 0) {
          changed = true;
          dispatchTransientCommand({
            type: 'UPDATE_NOTES',
            clipId: clip.id,
            updates: targets.map((n) => ({ id: n.id, velocity: velVal })),
          });
        }
      } else {
        const snappedBeat = snap(beat, bypass);
        const existing = latestClip.ccEvents.filter((ev) => ev.cc === ccLane && Math.abs(ev.beat - snappedBeat) > 0.05);
        changed = true;
        dispatchTransientCommand({
          type: 'SET_CC_EVENTS',
          clipId: clip.id,
          cc: ccLane,
          events: [...existing, { id: nextId('cc'), cc: ccLane, beat: snappedBeat, value: val }],
        });
      }
    };

    paintAt(e.clientX, e.clientY, e.ctrlKey || e.metaKey);
    const onMove = (ev: MouseEvent) => paintAt(ev.clientX, ev.clientY, ev.ctrlKey || ev.metaKey);
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (changed) commitUndoSnapshot(beforeSnapshot);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  if (!clip) {
    return (
      <div
        onMouseDown={activatePane}
        className="h-full flex items-center justify-center text-[var(--text-muted)]"
      >
        Select or double-click a MIDI clip in the Arrangement to edit notes.
      </div>
    );
  }

  const otherTrackOptions = [
    { value: 'off', label: 'Ghost' },
    { value: 'all', label: 'Ghost: All' },
    ...activeProject.tracks
      .filter((t) => t.id !== track?.id)
      .map((t) => ({ value: t.id, label: `Ghost: ${t.name}` })),
  ];

  return (
    <div
      onMouseDown={activatePane}
      className="h-full flex flex-col bg-[var(--bg-app)] overflow-hidden"
    >
      {/* Ultra-Compact Cubase Key Editor Toolbar */}
      <div className="h-9 px-2 flex items-center justify-between gap-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] shrink-0 whitespace-nowrap overflow-x-auto">
        <div className="flex items-center gap-1 shrink-0">
          {/* 9-Tool Cubase Palette */}
          <div className="flex items-center bg-[var(--bg-elevated)] rounded-md p-0.5 border border-[var(--border-subtle)]">
            {CUBASE_TOOLS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTool === item.id;
              const shortcutKey = toolShortcuts[item.id].toUpperCase();
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTool(item.id)}
                  title={`${shortcutKey} · ${item.title}`}
                  className={`p-0.5 rounded transition-colors ${
                    isActive
                      ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                </button>
              );
            })}
          </div>

          {/* J (Snap) Toggle + Grid Resolution */}
          <button
            type="button"
            onClick={toggleSnap}
            title="Snap to Grid (J) · Hold Ctrl/Cmd to temporarily bypass"
            className={`px-1.5 py-0.5 rounded text-[10px] font-mono-tabular border flex items-center gap-0.5 transition-colors ${
              snapEnabled
                ? 'border-[var(--accent)]/50 bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                : 'border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Magnet className="w-2.5 h-2.5" />
            <span>J</span>
          </button>

          <StudioSelect
            value={String(snapBeats > 0 ? snapBeats : 0.25)}
            options={[
              { value: '1', label: '1/4' },
              { value: '0.5', label: '1/8' },
              { value: '0.3333', label: '1/8T' },
              { value: '0.25', label: '1/16' },
              { value: '0.1667', label: '1/16T' },
              { value: '0.125', label: '1/32' },
            ]}
            onChange={(v) => setSnapBeats(Number(v))}
          />

          <StudioSelect
            className={clipDiff ? 'hidden 2xl:block' : ''}
            value={String(swingPercent)}
            options={[
              { value: '0', label: 'Sw 0%' },
              { value: '54', label: 'Sw 54%' },
              { value: '58', label: 'Sw 58%' },
              { value: '62', label: 'Sw 62%' },
              { value: '66', label: 'Sw 66%' },
            ]}
            onChange={(v) => setSwingPercent(Number(v))}
          />

          {!isDrums && (
            <>
              <button
                type="button"
                onClick={() => setScaleHighlight((v) => !v)}
                title="Highlight Scale Notes"
                className={`px-1.5 py-0.5 rounded text-[10px] border transition-colors ${
                  scaleHighlight
                    ? 'border-[var(--accent)]/50 bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                    : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {clipDiff ? (
                  <>
                    <span className="2xl:hidden">S</span>
                    <span className="hidden 2xl:inline">Scale</span>
                  </>
                ) : (
                  'Scale'
                )}
              </button>
              <button
                type="button"
                onClick={() => setScaleFold((v) => !v)}
                title="Hide non-scale pitch rows"
                className={`px-1.5 py-0.5 rounded text-[10px] border transition-colors ${
                  scaleFold
                    ? 'border-[var(--accent)]/50 bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                    : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {clipDiff ? (
                  <>
                    <span className="2xl:hidden">F</span>
                    <span className="hidden 2xl:inline">Fold</span>
                  </>
                ) : (
                  'Fold'
                )}
              </button>
            </>
          )}

          <StudioSelect
            className={clipDiff ? 'hidden 2xl:block' : ''}
            value={ghostSource}
            options={otherTrackOptions}
            onChange={setGhostSource}
          />

          {/* Batch MIDI Transforms */}
          <div className="hidden lg:flex items-center gap-1 pl-1 border-l border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() =>
                dispatchCommand({
                  type: 'TRANSFORM_NOTES',
                  clipId: clip.id,
                  noteIds: selection.noteIds,
                  transform: 'quantize',
                  gridBeats: snapBeats > 0 ? snapBeats : 0.25,
                  swingPercent,
                  amount: quantizeStrength / 100,
                })
              }
              title={`Quantize (Q) · Strength ${quantizeStrength}%`}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)]"
            >
              <Wand2 className="w-3 h-3" />
              <span className="hidden 2xl:inline">Quantize</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const steps = [100, 75, 50, 25];
                const idx = steps.indexOf(quantizeStrength);
                setQuantizeStrength(steps[(idx + 1) % steps.length]);
              }}
              title="Cycle Quantize Strength (100% / 75% / 50% / 25%)"
              className="px-1 py-0.5 rounded text-[9.5px] font-mono-tabular bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)]"
            >
              {quantizeStrength}%
            </button>
            <button
              type="button"
              onClick={() =>
                dispatchCommand({
                  type: 'TRANSFORM_NOTES',
                  clipId: clip.id,
                  noteIds: selection.noteIds,
                  transform: 'humanize',
                })
              }
              title="Humanize Velocity & Timing"
              className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)]"
            >
              <Sparkles className="w-3 h-3" />
              <span className="hidden 2xl:inline">Humanize</span>
            </button>
            <StudioSelect
              value=""
              options={[
                { value: '', label: 'Transform' },
                { value: 'legato', label: 'Legato' },
                { value: 'strum', label: 'Strum' },
                { value: '-12', label: 'Octave -12' },
                { value: '12', label: 'Octave +12' },
              ]}
              onChange={(val) => {
                if (!val) return;
                if (val === 'legato' || val === 'strum') {
                  dispatchCommand({
                    type: 'TRANSFORM_NOTES',
                    clipId: clip.id,
                    noteIds: selection.noteIds,
                    transform: val,
                  });
                } else if (val === '-12' || val === '12') {
                  dispatchCommand({
                    type: 'TRANSFORM_NOTES',
                    clipId: clip.id,
                    noteIds: selection.noteIds,
                    transform: 'transpose',
                    semitones: Number(val),
                  });
                }
              }}
            />
          </div>

          {!clipDiff && selectedSingleNote && (
            <span className="hidden 2xl:inline-flex items-center px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[10px] font-mono-tabular text-[var(--text-secondary)]">
              {midiToNoteName(selectedSingleNote.pitch)} · v{selectedSingleNote.velocity}
              {selectedSingleNote.muted ? ' · M' : ''}
            </span>
          )}
        </div>

        {/* Right: Diff Status + CC/PitchBend Lane + AutoScroll + Zoom */}
        <div className="flex items-center gap-1 shrink-0">
          {clipDiff && (
            <div className="flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-[10px] font-mono-tabular">
              <span className="text-emerald-500">+{clipDiff.added.length}</span>
              <span className="text-amber-500">~{clipDiff.modified.length}</span>
              <span className="text-red-500">-{clipDiff.removed.length}</span>
              <StudioSelect
                value={previewingOriginal ? 'original' : diffMode}
                options={[
                  { value: 'diff', label: 'Diff' },
                  { value: 'proposed', label: 'New' },
                  { value: 'original', label: 'Orig' },
                ]}
                align="right"
                onChange={(val) => {
                  const v = val as DiffViewMode;
                  setDiffMode(v);
                  setPreviewingOriginal(v === 'original');
                }}
              />
            </div>
          )}

          <StudioSelect
            value={showCcLane ? String(ccLane) : 'off'}
            options={[
              { value: '0', label: 'Vel' },
              { value: '-1', label: 'Bend' },
              { value: '64', label: 'CC64 Sust' },
              { value: '11', label: 'CC11 Expr' },
              { value: '1', label: 'CC1 Mod' },
              { value: '74', label: 'CC74 Cut' },
              { value: 'off', label: 'Hide CC' },
            ]}
            align="right"
            onChange={(v) => {
              if (v === 'off') setShowCcLane(false);
              else {
                setShowCcLane(true);
                setCcLane(Number(v) as CcNumber);
              }
            }}
          />

          <button
            type="button"
            onClick={toggleAutoScroll}
            title="Auto-Scroll Follow Playhead (F)"
            className={`p-1 rounded border transition-colors ${
              autoScroll
                ? 'border-[var(--accent)]/50 bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <LocateFixed className="w-3 h-3" />
          </button>

          <div className="flex items-center bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-md p-0.5">
            <button
              type="button"
              onClick={() => setPianoRollBeatWidth(Math.max(24, beatWidth - 8))}
              title="Zoom Out Horizontally (Ctrl+Wheel)"
              className="p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Minus className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => setPianoRollBeatWidth(Math.min(96, beatWidth + 8))}
              title="Zoom In Horizontally (Ctrl+Wheel)"
              className="p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
          {!isDrums && (
            <div className="hidden lg:flex items-center bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-md p-0.5">
              <button
                type="button"
                onClick={() => setPianoRollRowHeight(Math.max(11, pitchRowH - 2))}
                title="Shrink Row Height (Ctrl+Shift+Wheel)"
                className="px-1 text-[10px] font-mono-tabular text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                H-
              </button>
              <button
                type="button"
                onClick={() => setPianoRollRowHeight(Math.min(22, pitchRowH + 2))}
                title="Expand Row Height (Ctrl+Shift+Wheel)"
                className="px-1 text-[10px] font-mono-tabular text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                H+
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Cubase Key Editor Info Line */}
      {infoLineVisible && (
        <div className="h-[24px] px-2.5 flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 shrink-0 text-[10.5px] whitespace-nowrap overflow-x-auto">
          {leadSelectedNote ? (
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex items-center gap-1">
                <span className="text-[9.5px] uppercase tracking-wider text-[var(--text-muted)]">Pitch</span>
                <button
                  type="button"
                  onClick={() =>
                    dispatchCommand({
                      type: 'TRANSFORM_NOTES',
                      clipId: clip.id,
                      noteIds: selection.noteIds,
                      transform: 'transpose',
                      semitones: -12,
                    })
                  }
                  title="Octave Down (-12)"
                  className="px-1 py-0 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[9px] font-mono-tabular text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  -12
                </button>
                <button
                  type="button"
                  onClick={() =>
                    dispatchCommand({
                      type: 'TRANSFORM_NOTES',
                      clipId: clip.id,
                      noteIds: selection.noteIds,
                      transform: 'transpose',
                      semitones: -1,
                    })
                  }
                  title="Semitone Down (-1)"
                  className="px-1 py-0 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[9px] font-mono-tabular text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  -1
                </button>
                <span className="px-1.5 font-mono-tabular font-semibold text-[var(--text-primary)]">
                  {midiToNoteName(leadSelectedNote.pitch)}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    dispatchCommand({
                      type: 'TRANSFORM_NOTES',
                      clipId: clip.id,
                      noteIds: selection.noteIds,
                      transform: 'transpose',
                      semitones: 1,
                    })
                  }
                  title="Semitone Up (+1)"
                  className="px-1 py-0 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[9px] font-mono-tabular text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  +1
                </button>
                <button
                  type="button"
                  onClick={() =>
                    dispatchCommand({
                      type: 'TRANSFORM_NOTES',
                      clipId: clip.id,
                      noteIds: selection.noteIds,
                      transform: 'transpose',
                      semitones: 12,
                    })
                  }
                  title="Octave Up (+12)"
                  className="px-1 py-0 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[9px] font-mono-tabular text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  +12
                </button>
              </div>

              <span className="w-px h-3 bg-[var(--border-subtle)]" />

              <div className="flex items-center gap-1 text-[var(--text-muted)]">
                <span>Start</span>
                <ScrubNumber
                  value={leadSelectedNote.startBeat}
                  min={0}
                  max={Math.max(0, totalBeats - 0.125)}
                  step={0.25}
                  decimals={2}
                  suffix="b"
                  className="text-[10.5px] text-[var(--text-primary)]"
                  onDragStart={() => {
                    infoSnapshotRef.current = structuredClone(useDawStore.getState().project);
                  }}
                  onChange={(nextStart) => {
                    const base = infoSnapshotRef.current?.clips.find((c) => c.id === clip.id);
                    const origLead = base?.notes.find((n) => n.id === leadSelectedNote.id) ?? leadSelectedNote;
                    const delta = nextStart - origLead.startBeat;
                    const srcNotes = (base?.notes ?? clip.notes).filter((n) => selection.noteIds.includes(n.id));
                    dispatchTransientCommand({
                      type: 'UPDATE_NOTES',
                      clipId: clip.id,
                      updates: srcNotes.map((n) => ({
                        id: n.id,
                        startBeat: Math.max(0, Math.min(totalBeats - 0.125, Number((n.startBeat + delta).toFixed(4)))),
                      })),
                    });
                  }}
                  onCommit={() => {
                    if (infoSnapshotRef.current) {
                      commitUndoSnapshot(infoSnapshotRef.current);
                      infoSnapshotRef.current = null;
                    }
                  }}
                />
              </div>

              <div className="flex items-center gap-1 text-[var(--text-muted)]">
                <span>Len</span>
                <ScrubNumber
                  value={leadSelectedNote.durationBeats}
                  min={0.0625}
                  max={totalBeats}
                  step={0.25}
                  decimals={2}
                  suffix="b"
                  className="text-[10.5px] text-[var(--text-primary)]"
                  onDragStart={() => {
                    infoSnapshotRef.current = structuredClone(useDawStore.getState().project);
                  }}
                  onChange={(nextDur) => {
                    lastDurationRef.current = nextDur;
                    const base = infoSnapshotRef.current?.clips.find((c) => c.id === clip.id);
                    const origLead = base?.notes.find((n) => n.id === leadSelectedNote.id) ?? leadSelectedNote;
                    const delta = nextDur - origLead.durationBeats;
                    const srcNotes = (base?.notes ?? clip.notes).filter((n) => selection.noteIds.includes(n.id));
                    dispatchTransientCommand({
                      type: 'UPDATE_NOTES',
                      clipId: clip.id,
                      updates: srcNotes.map((n) => ({
                        id: n.id,
                        durationBeats: Math.max(0.0625, Number((n.durationBeats + delta).toFixed(4))),
                      })),
                    });
                  }}
                  onCommit={() => {
                    if (infoSnapshotRef.current) {
                      commitUndoSnapshot(infoSnapshotRef.current);
                      infoSnapshotRef.current = null;
                    }
                  }}
                />
              </div>

              <div className="flex items-center gap-1 text-[var(--text-muted)]">
                <span>Vel</span>
                <ScrubNumber
                  value={leadSelectedNote.velocity}
                  min={1}
                  max={127}
                  step={1}
                  decimals={0}
                  className="text-[10.5px] text-[var(--text-primary)]"
                  onDragStart={() => {
                    infoSnapshotRef.current = structuredClone(useDawStore.getState().project);
                  }}
                  onChange={(nextVel) => {
                    lastVelocityRef.current = nextVel;
                    const base = infoSnapshotRef.current?.clips.find((c) => c.id === clip.id);
                    const origLead = base?.notes.find((n) => n.id === leadSelectedNote.id) ?? leadSelectedNote;
                    const delta = nextVel - origLead.velocity;
                    const srcNotes = (base?.notes ?? clip.notes).filter((n) => selection.noteIds.includes(n.id));
                    dispatchTransientCommand({
                      type: 'UPDATE_NOTES',
                      clipId: clip.id,
                      updates: srcNotes.map((n) => ({
                        id: n.id,
                        velocity: Math.max(1, Math.min(127, Math.round(n.velocity + delta))),
                      })),
                    });
                  }}
                  onCommit={() => {
                    if (infoSnapshotRef.current) {
                      commitUndoSnapshot(infoSnapshotRef.current);
                      infoSnapshotRef.current = null;
                    }
                  }}
                />
              </div>

              <button
                type="button"
                onClick={() =>
                  dispatchCommand({
                    type: 'UPDATE_NOTES',
                    clipId: clip.id,
                    updates: selectedNotes.map((n) => ({ id: n.id, muted: !leadSelectedNote.muted })),
                  })
                }
                className={`px-1.5 py-[1px] rounded font-mono-tabular text-[9.5px] border transition-colors ${
                  leadSelectedNote.muted
                    ? 'bg-amber-500/20 text-amber-400 border-amber-500/50'
                    : 'bg-[var(--bg-panel)] text-[var(--text-muted)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                }`}
              >
                {leadSelectedNote.muted ? 'Muted' : 'Active'}
              </button>

              {selectedNotes.length > 1 && (
                <span className="px-1.5 py-[1px] rounded bg-[var(--accent-soft)] text-[var(--accent)] font-mono-tabular text-[9.5px]">
                  {selectedNotes.length} notes
                </span>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2 text-[var(--text-muted)] min-w-0">
              <span className="font-medium text-[var(--text-primary)] truncate max-w-[140px]">
                {clip.name}
              </span>
              <span>·</span>
              <span className="font-mono-tabular">
                Bar {clip.startBar}–{clip.startBar + clip.lengthBars - 1}
              </span>
              <span>·</span>
              <span className="font-mono-tabular">{clip.notes.length} notes</span>
              <span>·</span>
              <span>
                {activeProject.meta.keyRoot} {activeProject.meta.scale}
              </span>
            </div>
          )}

          <div className="hidden lg:flex items-center gap-2 font-mono-tabular text-[9.5px] text-[var(--text-muted)] shrink-0">
            {hoverPitch !== null && hoverBeat !== null ? (
              <span>
                Hover: {midiToNoteName(hoverPitch)} · Beat {hoverBeat.toFixed(2)}
              </span>
            ) : (
              <span>DblClick Ruler: Play · Ctrl+Wheel: Zoom</span>
            )}
          </div>
        </div>
      )}

      {/* 1. Pinned Top Ruler Row */}
      <div className="h-[24px] flex shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)]">
        <div
          style={{ width: keyColW }}
          className="shrink-0 border-r border-[var(--border-subtle)] flex items-center justify-center text-[9.5px] font-mono-tabular text-[var(--text-muted)]"
        >
          {isDrums ? 'GM DRUMS' : 'A0–C8'}
        </div>
        <div ref={rulerScrollRef} className="flex-1 overflow-hidden">
          <canvas
            ref={rulerCanvasRef}
            onMouseDown={handleRulerMouseDown}
            onDoubleClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const clipStartBeat = (clip.startBar - 1) * beatsPerBar;
              const x = Math.max(0, Math.min(gridWidth, e.clientX - rect.left));
              seekBeat(clipStartBeat + x / beatWidth);
              togglePlay();
            }}
            title="Click or drag to scrub · Double-click to Play from here"
            className="block cursor-pointer"
          />
        </div>
      </div>

      {/* 2. Middle Synchronized Keyboard + Grid Row */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div
          ref={keysScrollRef}
          style={{ width: keyColW }}
          className="shrink-0 overflow-hidden border-r border-[var(--border-subtle)]"
        >
          <canvas
            ref={keysCanvasRef}
            onMouseDown={handleKeysMouseDown}
            title="Click key to audition note"
            className="block cursor-pointer"
          />
        </div>

        <div
          ref={gridScrollRef}
          onScroll={syncGridScroll}
          data-cursor-tool-canvas="true"
          className="flex-1 overflow-auto relative"
        >
          <canvas
            ref={gridCanvasRef}
            style={{ cursor: gridCursor }}
            onMouseMove={handleGridMouseMoveCursor}
            onMouseLeave={() => {
              setHoverGuideBeat(null);
              setHoverPitch(null);
              setHoverBeat(null);
            }}
            onMouseDown={handleGridMouseDown}
            onContextMenu={handleGridContextMenu}
            className="block"
          />
        </div>
      </div>

      {/* 3. Resizable Synchronized Velocity / Pitch Bend / CC Bottom Lane */}
      {showCcLane && (
        <>
          <div
            onMouseDown={(e) => {
              e.preventDefault();
              const startY = e.clientY;
              const startH = useDawStore.getState().pianoRollCcHeight;
              const onMove = (ev: MouseEvent) => {
                setPianoRollCcHeight(startH + (startY - ev.clientY));
              };
              const onUp = () => {
                window.removeEventListener('mousemove', onMove);
                window.removeEventListener('mouseup', onUp);
              };
              window.addEventListener('mousemove', onMove);
              window.addEventListener('mouseup', onUp);
            }}
            title="Drag to resize Velocity / CC lane height"
            className="h-1.5 shrink-0 cursor-ns-resize hover:bg-[var(--accent)]/40 transition-colors border-t border-[var(--border-subtle)] bg-[var(--bg-panel)]"
          />
          <div style={{ height: ccHeight }} className="flex shrink-0 bg-[var(--bg-well)]">
            <div
              style={{ width: keyColW }}
              className="shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-panel)] px-1.5 py-1 flex flex-col justify-between text-[9.5px] font-mono-tabular text-[var(--text-muted)]"
            >
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-secondary)] font-semibold">
                  {ccLane === 0 ? 'VEL' : ccLane === -1 ? 'BND' : `CC${ccLane}`}
                </span>
                <span className="text-[8.5px]">{ccLane === -1 ? '±8k' : '127'}</span>
              </div>
              <div className="grid grid-cols-2 gap-0.5">
                {(
                  [
                    [0, 'Vel'],
                    [-1, 'Bnd'],
                    [1, 'Mod'],
                    [64, 'Sus'],
                  ] as const
                ).map(([laneVal, laneLbl]) => (
                  <button
                    key={laneVal}
                    type="button"
                    onClick={() => setCcLane(laneVal)}
                    className={`py-[1px] rounded text-[8.5px] leading-tight transition-colors ${
                      ccLane === laneVal
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                        : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {laneLbl}
                  </button>
                ))}
              </div>
            </div>
            <div ref={ccScrollRef} data-cursor-tool-canvas="true" className="flex-1 overflow-hidden">
              <canvas
                ref={ccCanvasRef}
                onMouseDown={handleCcMouseDown}
                onContextMenu={(e) => e.preventDefault()}
                title={
                  activeTool === 'line'
                    ? 'Line Tool: Drag to draw linear velocity / CC ramp'
                    : 'Drag to paint · Alt+Click or Right-Click to delete CC point'
                }
                className="block cursor-crosshair"
              />
            </div>
          </div>
        </>
      )}

      {/* Right-Click Floating Cubase Tool Box */}
      {toolBoxPos &&
        createPortal(
          <div
            ref={toolBoxRef}
            style={{ left: toolBoxPos.x, top: toolBoxPos.y }}
            onContextMenu={(e) => e.preventDefault()}
            className="fixed z-50 w-[156px] rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-2xl p-1 flex flex-col gap-0.5"
          >
            <div className="px-2 py-1 text-[9.5px] uppercase tracking-wider font-semibold text-[var(--text-muted)] border-b border-[var(--border-subtle)] mb-0.5">
              Tool Box
            </div>
            {CUBASE_TOOLS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTool === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTool(item.id);
                    setToolBoxPos(null);
                  }}
                  className={`flex items-center justify-between px-2 py-1 rounded text-[11px] transition-colors ${
                    isActive
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Icon className="w-3.5 h-3.5" />
                    <span>{item.label}</span>
                  </span>
                  <span className="text-[10px] font-mono-tabular text-[var(--text-muted)]">
                    {toolShortcuts[item.id].toUpperCase()}
                  </span>
                </button>
              );
            })}
          </div>,
          document.body,
        )}

      {/* Direct On-Note Velocity Edit Floating HUD */}
      {velocityHud &&
        createPortal(
          <div
            style={{ left: velocityHud.x + 14, top: velocityHud.y - 12 }}
            className="fixed z-50 pointer-events-none px-2 py-0.5 rounded bg-[var(--bg-panel)] border border-[var(--accent)] text-[10.5px] font-mono-tabular font-semibold text-[var(--text-primary)] shadow-lg"
          >
            Vel: {velocityHud.value}
          </div>,
          document.body,
        )}
    </div>
  );
};
