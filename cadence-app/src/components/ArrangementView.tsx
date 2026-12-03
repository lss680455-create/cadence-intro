import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRightToLine,
  ChevronDown,
  ChevronUp,
  ChevronsLeftRight,
  Copy,
  Drum,
  Eraser,
  Flag,
  Info,
  Lock,
  Magnet,
  Merge,
  MousePointer2,
  Pencil,
  Piano,
  Plus,
  Scissors,
  Sliders,
  SquareDashed,
  Trash2,
  Unlock,
  VolumeX,
  Waves,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useDawStore } from '../store/useDawStore';
import { nextId } from '../data/demoProject';
import { applyCommand } from '../engine/commandBus';
import type { CubaseTool, MidiClip, Project, Track } from '../types/daw';
import { CUBASE_TOOL_META } from '../utils/cubaseTools';
import { clearActiveDragPayload, getActiveDragPayload, getDragPayload, setDragPayload } from '../utils/dnd';
import { getQuarterBeatsPerBar } from '../utils/musicTheory';
import { MAX_TOTAL_BARS } from '../engine/commandBus';
import { ArrangementSnapMode } from '../store/useDawStore';
import { ScrubNumber } from './ui/ScrubNumber';
import { StudioMeter } from './ui/StudioMeter';
import { StudioSelect } from './ui/StudioSelect';
import { ArrangerTrack } from './ArrangerTrack';
import { AutomationLaneCanvas, AutomationLaneHeader } from './AutomationLaneView';

const TRACK_COLORS = ['#60a5fa', '#34d399', '#f59e0b', '#a78bfa', '#f472b6', '#38bdf8', '#fb7185', '#2dd4bf'];
const HEADER_W = 248;

const ARRANGEMENT_TOOLS: Array<{
  id: CubaseTool;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'select', label: 'Object Selection', Icon: MousePointer2 },
  { id: 'range', label: 'Range', Icon: SquareDashed },
  { id: 'split', label: 'Split', Icon: Scissors },
  { id: 'glue', label: 'Glue', Icon: Merge },
  { id: 'erase', label: 'Erase', Icon: Eraser },
  { id: 'zoom', label: 'Zoom', Icon: ZoomIn },
  { id: 'mute', label: 'Mute', Icon: VolumeX },
  { id: 'draw', label: 'Draw', Icon: Pencil },
];

const TrackIcon: React.FC<{ track: Track; category?: string }> = ({ track, category }) => {
  if (track.type === 'drums' || category === 'Drums') {
    return <Drum className="w-3.5 h-3.5 shrink-0" style={{ color: track.color }} />;
  }
  if (category === 'Bass' || category === 'Synth') {
    return <Waves className="w-3.5 h-3.5 shrink-0" style={{ color: track.color }} />;
  }
  return <Piano className="w-3.5 h-3.5 shrink-0" style={{ color: track.color }} />;
};

export const ArrangementView: React.FC = () => {
  const project = useDawStore((s) => s.project);
  const pendingDiff = useDawStore((s) => s.pendingDiff);
  const previewingOriginal = useDawStore((s) => s.previewingOriginal);
  const activePreviewTake = useDawStore((s) => s.activePreviewTake);
  const liveMacroPreviewProject = useDawStore((s) => s.liveMacroPreviewProject);
  const automationExpandedTrackIds = useDawStore((s) => s.automationExpandedTrackIds);
  const toggleTrackAutomationExpanded = useDawStore((s) => s.toggleTrackAutomationExpanded);
  const selection = useDawStore((s) => s.selection);
  const selectedClipIds = useDawStore((s) => s.selectedClipIds);
  const playheadBeat = useDawStore((s) => s.playheadBeat);
  const isPlaying = useDawStore((s) => s.isPlaying);
  const trackMeters = useDawStore((s) => s.meters.tracks);
  const soundLibrary = useDawStore((s) => s.soundLibrary);
  const customChainPresets = useDawStore((s) => s.customChainPresets);
  const infoLineVisible = useDawStore((s) => s.infoLineVisible);

  const activePane = useDawStore((s) => s.activePane);
  const activeTool = useDawStore((s) => s.activeTool);
  const toolShortcuts = useDawStore((s) => s.toolShortcuts);
  const showCursorHud = useDawStore((s) => s.showCursorHud);
  const snapEnabled = useDawStore((s) => s.snapEnabled);
  const arrangementSnapMode = useDawStore((s) => s.arrangementSnapMode);
  const autoScroll = useDawStore((s) => s.autoScroll);
  const barWidth = useDawStore((s) => s.arrangementBarWidth);
  const trackHeight = useDawStore((s) => s.arrangementTrackHeight);

  const setActivePane = useDawStore((s) => s.setActivePane);
  const setActiveTool = useDawStore((s) => s.setActiveTool);
  const toggleSnap = useDawStore((s) => s.toggleSnap);
  const setArrangementSnapMode = useDawStore((s) => s.setArrangementSnapMode);
  const toggleAutoScroll = useDawStore((s) => s.toggleAutoScroll);
  const toggleInfoLine = useDawStore((s) => s.toggleInfoLine);
  const setBarWidth = useDawStore((s) => s.setArrangementBarWidth);
  const setTrackHeight = useDawStore((s) => s.setArrangementTrackHeight);
  const setLocatorsToSelection = useDawStore((s) => s.setLocatorsToSelection);
  const togglePlay = useDawStore((s) => s.togglePlay);
  const exclusiveSoloTrack = useDawStore((s) => s.exclusiveSoloTrack);
  const importMidiFile = useDawStore((s) => s.importMidiFile);

  const setSelection = useDawStore((s) => s.setSelection);
  const setSelectedClipIds = useDawStore((s) => s.setSelectedClipIds);
  const setBottomTab = useDawStore((s) => s.setBottomTab);
  const dispatchCommand = useDawStore((s) => s.dispatchCommand);
  const dispatchTransientCommand = useDawStore((s) => s.dispatchTransientCommand);
  const commitUndoSnapshot = useDawStore((s) => s.commitUndoSnapshot);
  const seekBeat = useDawStore((s) => s.seekBeat);

  const [addMenuPos, setAddMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [renamingTrackId, setRenamingTrackId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [renamingClipId, setRenamingClipId] = useState<string | null>(null);
  const [clipRenameDraft, setClipRenameDraft] = useState('');
  const [editingInfoClipName, setEditingInfoClipName] = useState(false);
  const [infoClipNameDraft, setInfoClipNameDraft] = useState('');
  const [editingChordBar, setEditingChordBar] = useState<number | null>(null);
  const [chordDraft, setChordDraft] = useState('');

  const [toolBoxPos, setToolBoxPos] = useState<{ x: number; y: number; clipId?: string } | null>(null);
  const [trackContextMenu, setTrackContextMenu] = useState<{ x: number; y: number; trackId: string } | null>(null);
  const [trackDropTarget, setTrackDropTarget] = useState<{
    trackId: string;
    kind: 'sound' | 'fx' | 'fx_chain' | 'track';
    pos?: 'above' | 'below';
  } | null>(null);
  const [emptyDropActive, setEmptyDropActive] = useState(false);
  const [midiFileDragOver, setMidiFileDragOver] = useState(false);
  const [marquee, setMarquee] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [rangePreview, setRangePreview] = useState<{ startBar: number; endBar: number } | null>(null);
  const [drawPreview, setDrawPreview] = useState<{
    trackId: string;
    startBar: number;
    lengthBars: number;
  } | null>(null);
  const [splitHover, setSplitHover] = useState<{ clipId: string; splitBar: number } | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [altHeld, setAltHeld] = useState(false);

  const rulerScrollRef = useRef<HTMLDivElement>(null);
  const arrangerScrollRef = useRef<HTMLDivElement>(null);
  const chordScrollRef = useRef<HTMLDivElement>(null);
  const bodyScrollRef = useRef<HTMLDivElement>(null);
  const lanesScrollRef = useRef<HTMLDivElement>(null);
  const lanesContentRef = useRef<HTMLDivElement>(null);
  const toolBoxRef = useRef<HTMLDivElement>(null);
  const trackMenuRef = useRef<HTMLDivElement>(null);
  const addBtnRef = useRef<HTMLButtonElement>(null);
  const addMenuRef = useRef<HTMLDivElement>(null);
  const chordCommittedRef = useRef(false);
  const infoSnapshotRef = useRef<Project | null>(null);
  const swipeRef = useRef<{
    field: 'mute' | 'solo' | 'armed';
    targetValue: boolean;
    beforeSnapshot: Project;
    changed: boolean;
  } | null>(null);

  const activeProject =
    previewingOriginal && pendingDiff
      ? pendingDiff.beforeProject
      : liveMacroPreviewProject
        ? liveMacroPreviewProject
        : activePreviewTake
          ? activePreviewTake.previewProject
          : project;
  const beatsPerBar = getQuarterBeatsPerBar(activeProject.meta.timeSignature);
  const totalBars = activeProject.meta.totalBars;
  const timelineWidth = totalBars * barWidth;
  const TIMELINE_TAIL_W = 88;
  const timelineRenderWidth = timelineWidth + TIMELINE_TAIL_W;

  const getSnapStepBars = (bypassSnap = false): number => {
    if (!snapEnabled || bypassSnap) {
      return Number(Math.max(0.0625, 0.25 / beatsPerBar).toFixed(4));
    }
    if (arrangementSnapMode === 'beat') {
      return Number((1 / beatsPerBar).toFixed(4));
    }
    if (arrangementSnapMode === 'half') {
      return 0.5;
    }
    return 1;
  };

  const syncScrollFromLanes = () => {
    const left = lanesScrollRef.current?.scrollLeft ?? 0;
    if (rulerScrollRef.current) rulerScrollRef.current.scrollLeft = left;
    if (arrangerScrollRef.current) arrangerScrollRef.current.scrollLeft = left;
    if (chordScrollRef.current) chordScrollRef.current.scrollLeft = left;
  };

  // Clear tool-specific previews when switching tools
  useEffect(() => {
    if (activeTool !== 'split') setSplitHover(null);
    if (activeTool !== 'range') setRangePreview(null);
  }, [activeTool]);

  // Track Alt key while Zoom tool is active for zoom-out cursor feedback
  useEffect(() => {
    if (activeTool !== 'zoom') {
      setAltHeld(false);
      return;
    }
    const onKey = (ev: KeyboardEvent) => setAltHeld(ev.altKey);
    const onBlur = () => setAltHeld(false);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      window.removeEventListener('blur', onBlur);
    };
  }, [activeTool]);

  // Close floating Tool Box / Track Context Menu / Add Track Menu on outside click or Escape
  useEffect(() => {
    if (!toolBoxPos && !trackContextMenu && !addMenuPos) return;
    const onMouseDown = (ev: MouseEvent) => {
      if (toolBoxPos && toolBoxRef.current && !toolBoxRef.current.contains(ev.target as Node)) {
        setToolBoxPos(null);
      }
      if (trackContextMenu && trackMenuRef.current && !trackMenuRef.current.contains(ev.target as Node)) {
        setTrackContextMenu(null);
      }
      if (
        addMenuPos &&
        addMenuRef.current &&
        !addMenuRef.current.contains(ev.target as Node) &&
        !addBtnRef.current?.contains(ev.target as Node)
      ) {
        setAddMenuPos(null);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.isComposing || ev.keyCode === 229) return;
      if (ev.key === 'Escape') {
        setToolBoxPos(null);
        setTrackContextMenu(null);
        setAddMenuPos(null);
      }
    };
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [toolBoxPos, trackContextMenu, addMenuPos]);

  // Native non-passive wheel listener for Cursor-Centered Ctrl/Cmd zoom & Shift horizontal scroll
  useEffect(() => {
    const el = lanesScrollRef.current;
    if (!el) return;
    const onWheel = (ev: WheelEvent) => {
      if (ev.ctrlKey || ev.metaKey) {
        ev.preventDefault();
        if (ev.shiftKey) {
          const curH = useDawStore.getState().arrangementTrackHeight;
          setTrackHeight(curH + (ev.deltaY < 0 ? 8 : -8));
        } else {
          const curW = useDawStore.getState().arrangementBarWidth;
          const nextW = Math.max(18, Math.min(180, curW + (ev.deltaY < 0 ? 10 : -10)));
          if (nextW !== curW) {
            const rect = el.getBoundingClientRect();
            const mouseX = Math.max(0, Math.min(el.clientWidth, ev.clientX - rect.left));
            const anchorBar = (el.scrollLeft + mouseX) / curW;
            setBarWidth(nextW);
            requestAnimationFrame(() => {
              const liveEl = lanesScrollRef.current;
              if (!liveEl) return;
              const maxScroll = Math.max(0, liveEl.scrollWidth - liveEl.clientWidth);
              liveEl.scrollLeft = Math.max(0, Math.min(maxScroll, anchorBar * nextW - mouseX));
              syncScrollFromLanes();
            });
          }
        }
      } else if (ev.shiftKey) {
        ev.preventDefault();
        const delta = ev.deltaY !== 0 ? ev.deltaY : ev.deltaX;
        el.scrollLeft += delta;
        syncScrollFromLanes();
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [setBarWidth, setTrackHeight]);

  // Cubase Auto-Scroll (Follow Playhead)
  const playheadBar = Math.floor(playheadBeat / beatsPerBar) + 1;
  const playheadX = (playheadBeat / beatsPerBar) * barWidth;

  useEffect(() => {
    if (!isPlaying || !autoScroll) return;
    const sc = lanesScrollRef.current;
    if (!sc) return;
    if (playheadX < sc.scrollLeft + 24 || playheadX > sc.scrollLeft + sc.clientWidth - 48) {
      sc.scrollLeft = Math.max(0, playheadX - sc.clientWidth * 0.25);
      syncScrollFromLanes();
    }
  }, [playheadBeat, playheadX, isPlaying, autoScroll, barWidth]);

  const handleRulerMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clickedX = Math.max(0, Math.min(timelineWidth, e.clientX - rect.left));
    const clickedBar = Math.max(1, Math.min(totalBars, Math.floor(clickedX / barWidth) + 1));

    // Ctrl/Cmd + Click sets Left Locator; Alt + Click sets Right Locator
    if (e.ctrlKey || e.metaKey) {
      const nextLeft = Math.min(clickedBar, activeProject.loopRange[1]);
      dispatchCommand({ type: 'SET_LOOP', enabled: true, range: [nextLeft, activeProject.loopRange[1]] });
      return;
    }
    if (e.altKey) {
      const nextRight = Math.max(clickedBar, activeProject.loopRange[0]);
      dispatchCommand({ type: 'SET_LOOP', enabled: true, range: [activeProject.loopRange[0], nextRight] });
      return;
    }

    const updateSeek = (clientX: number) => {
      const x = Math.max(0, Math.min(timelineWidth, clientX - rect.left));
      seekBeat((x / barWidth) * beatsPerBar);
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

  const handleLoopEdgeMouseDown = (e: React.MouseEvent, edge: 'start' | 'end' | 'move') => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    e.stopPropagation();
    const startX = e.clientX;
    const [origStart, origEnd] = activeProject.loopRange;
    const beforeSnapshot: Project = structuredClone(useDawStore.getState().project);
    let changed = false;

    const onMove = (ev: MouseEvent) => {
      const deltaBars = Math.round((ev.clientX - startX) / barWidth);
      if (deltaBars === 0) return;
      let nextStart = origStart;
      let nextEnd = origEnd;
      if (edge === 'start') {
        nextStart = Math.max(1, Math.min(origEnd, origStart + deltaBars));
      } else if (edge === 'end') {
        nextEnd = Math.min(totalBars, Math.max(origStart, origEnd + deltaBars));
      } else {
        const len = origEnd - origStart;
        nextStart = Math.max(1, Math.min(totalBars - len, origStart + deltaBars));
        nextEnd = nextStart + len;
      }
      changed = true;
      dispatchTransientCommand({ type: 'SET_LOOP', enabled: true, range: [nextStart, nextEnd] });
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (changed) commitUndoSnapshot(beforeSnapshot);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startMiddleMousePan = (e: React.MouseEvent) => {
    if (e.button !== 1) return;
    e.preventDefault();
    const scX = lanesScrollRef.current;
    const scY = bodyScrollRef.current;
    if (!scX && !scY) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const origLeft = scX?.scrollLeft ?? 0;
    const origTop = scY?.scrollTop ?? 0;
    setIsPanning(true);

    const onMove = (ev: MouseEvent) => {
      if (scX) {
        scX.scrollLeft = Math.max(0, origLeft - (ev.clientX - startX));
        syncScrollFromLanes();
      }
      if (scY) {
        scY.scrollTop = Math.max(0, origTop - (ev.clientY - startY));
      }
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setIsPanning(false);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleTimelineContextMenu = (e: React.MouseEvent, clipId?: string) => {
    e.preventDefault();
    e.stopPropagation();
    const popW = 192;
    const popH = clipId ? 430 : 296;
    const x = Math.max(8, Math.min(window.innerWidth - popW - 8, e.clientX));
    const y = Math.max(8, Math.min(window.innerHeight - popH - 8, e.clientY));
    setToolBoxPos({ x, y, clipId });
  };

  const handleLaneMouseDown = (e: React.MouseEvent<HTMLDivElement>, track: Track) => {
    if (e.button === 1) return; // handled by middle-mouse pan on container
    if (e.button !== 0) return;

    const contentEl = lanesContentRef.current;
    if (!contentEl) return;
    const contentRect = contentEl.getBoundingClientRect();

    // Zoom tool: Click to zoom in horizontally, Alt+Click to zoom out around clicked bar
    if (activeTool === 'zoom') {
      const sc = lanesScrollRef.current;
      const curW = useDawStore.getState().arrangementBarWidth;
      const isZoomOut = e.altKey;
      const nextBarWidth = Math.max(18, Math.min(180, isZoomOut ? curW - 18 : curW + 18));
      if (sc && nextBarWidth !== curW) {
        const scRect = sc.getBoundingClientRect();
        const mouseXInViewport = Math.max(0, Math.min(sc.clientWidth, e.clientX - scRect.left));
        const clickedFracBar = (sc.scrollLeft + mouseXInViewport) / curW;
        setBarWidth(nextBarWidth);
        requestAnimationFrame(() => {
          const liveSc = lanesScrollRef.current;
          if (!liveSc) return;
          const maxScroll = Math.max(0, liveSc.scrollWidth - liveSc.clientWidth);
          liveSc.scrollLeft = Math.max(
            0,
            Math.min(maxScroll, clickedFracBar * nextBarWidth - mouseXInViewport),
          );
          syncScrollFromLanes();
        });
      } else {
        setBarWidth(nextBarWidth);
      }
      showCursorHud({
        kind: 'action',
        toolId: 'zoom',
        label: isZoomOut ? `Zoom Out (${nextBarWidth}px)` : `Zoom In (${nextBarWidth}px)`,
        shortcut: (isZoomOut ? `Alt+${toolShortcuts.zoom}` : toolShortcuts.zoom).toUpperCase(),
        color: CUBASE_TOOL_META.zoom.color,
      });
      return;
    }

    // Range tool: drag across lanes to select [startBar, endBar] & overlapping clips across all tracks
    if (activeTool === 'range') {
      const anchorX = Math.max(0, Math.min(timelineWidth - 1, e.clientX - contentRect.left));
      const anchorBar = Math.max(1, Math.min(totalBars, Math.floor(anchorX / barWidth) + 1));
      const startClientX = e.clientX;
      let didDrag = false;
      let latest = { startBar: anchorBar, endBar: anchorBar };

      const applyRangeSelection = (startBar: number, endBar: number) => {
        const state = useDawStore.getState().project;
        const hits = state.clips.filter(
          (c) => c.startBar <= endBar && c.startBar + c.lengthBars - 1 >= startBar,
        );
        setSelectedClipIds(hits.map((c) => c.id));
        setSelection({
          trackId: hits[0]?.trackId ?? track.id,
          clipId: hits[0]?.id ?? null,
          barRange: [startBar, endBar],
          noteIds: [],
        });
        return hits;
      };

      const onMove = (ev: MouseEvent) => {
        const rect = lanesContentRef.current?.getBoundingClientRect() ?? contentRect;
        const curX = Math.max(0, Math.min(timelineWidth - 1, ev.clientX - rect.left));
        const hoverBar = Math.max(1, Math.min(totalBars, Math.floor(curX / barWidth) + 1));
        if (!didDrag && Math.abs(ev.clientX - startClientX) < 4 && hoverBar === anchorBar) return;
        didDrag = true;
        const startBar = Math.min(anchorBar, hoverBar);
        const endBar = Math.max(anchorBar, hoverBar);
        latest = { startBar, endBar };
        setRangePreview(latest);
        applyRangeSelection(startBar, endBar);
      };

      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        setRangePreview(null);
        if (didDrag) {
          const hits = applyRangeSelection(latest.startBar, latest.endBar);
          showCursorHud({
            kind: 'action',
            toolId: 'range',
            label: `Range Bars ${latest.startBar}–${latest.endBar} (${hits.length} clips)`,
            shortcut: (toolShortcuts.range ?? '2').toUpperCase(),
            color: CUBASE_TOOL_META.range.color,
          });
        } else {
          const curRange = useDawStore.getState().selection.barRange;
          if (!curRange || anchorBar < curRange[0] || anchorBar > curRange[1]) {
            applyRangeSelection(anchorBar, anchorBar);
          }
        }
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return;
    }

    // Draw tool: paint new clip from anchor to hover using active grid snap (Ctrl/Cmd fine)
    if (activeTool === 'draw') {
      const step = getSnapStepBars(e.ctrlKey || e.metaKey);
      const anchorX = Math.max(0, Math.min(timelineWidth - 1, e.clientX - contentRect.left));
      const rawAnchorOffset = Math.max(0, anchorX / barWidth);
      const snappedAnchorOffset = Math.floor(rawAnchorOffset / step) * step;
      const anchorBar = Number(
        Math.max(1, Math.min(totalBars + 1 - step, 1 + snappedAnchorOffset)).toFixed(4),
      );
      const initialLength = Number(Math.max(0.25, step).toFixed(4));
      let latest = { startBar: anchorBar, lengthBars: initialLength };
      setDrawPreview({ trackId: track.id, ...latest });

      const onMove = (ev: MouseEvent) => {
        const moveStep = getSnapStepBars(ev.ctrlKey || ev.metaKey);
        const rect = lanesContentRef.current?.getBoundingClientRect() ?? contentRect;
        const curX = Math.max(0, Math.min(timelineWidth - 1, ev.clientX - rect.left));
        const curOffset = Math.max(0, Math.min(totalBars, curX / barWidth));
        const hoverOffset = Math.floor(curOffset / moveStep) * moveStep;
        const startBar = Number(Math.max(1, Math.min(anchorBar, 1 + hoverOffset)).toFixed(4));
        const endBar = Number(
          Math.min(totalBars + 1, Math.max(anchorBar + moveStep, 1 + hoverOffset + moveStep)).toFixed(4),
        );
        const lengthBars = Number(Math.max(0.25, endBar - startBar).toFixed(4));
        latest = { startBar, lengthBars };
        setDrawPreview({ trackId: track.id, startBar, lengthBars });
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        setDrawPreview(null);
        dispatchCommand({
          type: 'CREATE_CLIP',
          clip: {
            id: nextId('clip'),
            trackId: track.id,
            name: `${track.name} Clip`,
            startBar: latest.startBar,
            lengthBars: latest.lengthBars,
          },
        });
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return;
    }

    // Select tool (or fallback): empty-lane marquee selection
    if (activeTool === 'select' || activeTool === 'line') {
      const totalHeight = activeProject.tracks.length * trackHeight;
      const startX = Math.max(0, Math.min(timelineWidth, e.clientX - contentRect.left));
      const startY = Math.max(0, Math.min(totalHeight, e.clientY - contentRect.top));
      let didDrag = false;

      const onMove = (ev: MouseEvent) => {
        const rect = lanesContentRef.current?.getBoundingClientRect() ?? contentRect;
        const curX = Math.max(0, Math.min(timelineWidth, ev.clientX - rect.left));
        const curY = Math.max(0, Math.min(totalHeight, ev.clientY - rect.top));
        if (!didDrag && Math.hypot(curX - startX, curY - startY) < 4) return;
        didDrag = true;

        const mRect = {
          x1: Math.min(startX, curX),
          y1: Math.min(startY, curY),
          x2: Math.max(startX, curX),
          y2: Math.max(startY, curY),
        };
        setMarquee(mRect);

        const state = useDawStore.getState().project;
        const minBar = mRect.x1 / barWidth + 1;
        const maxBar = mRect.x2 / barWidth + 1;
        const minTrackIdx = Math.max(0, Math.floor(mRect.y1 / trackHeight));
        const maxTrackIdx = Math.min(state.tracks.length - 1, Math.floor(mRect.y2 / trackHeight));
        const targetTrackIds = new Set(state.tracks.slice(minTrackIdx, maxTrackIdx + 1).map((t) => t.id));

        const hits = state.clips.filter(
          (c) =>
            targetTrackIds.has(c.trackId) &&
            c.startBar + c.lengthBars > minBar &&
            c.startBar < maxBar,
        );
        const hitIds = hits.map((c) => c.id);
        setSelectedClipIds(hitIds);
        if (hits.length > 0) {
          setSelection({
            trackId: hits[0].trackId,
            clipId: hits[0].id,
            barRange: [hits[0].startBar, hits[0].startBar + hits[0].lengthBars - 1],
            noteIds: [],
          });
        }
      };

      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        setMarquee(null);
        if (!didDrag) {
          setSelectedClipIds([]);
          setSelection({ trackId: track.id, clipId: null, noteIds: [] });
        }
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    }
  };

  const getSplitBarAtClientX = (clientX: number, bypassSnap = false): number | null => {
    const contentEl = lanesContentRef.current;
    if (!contentEl) return null;
    const rect = contentEl.getBoundingClientRect();
    const relX = Math.max(0, clientX - rect.left);
    const step = getSnapStepBars(bypassSnap);
    return Number((Math.round(relX / barWidth / step) * step + 1).toFixed(4));
  };

  const handleClipMouseDown = (
    e: React.MouseEvent,
    clip: MidiClip,
    mode: 'move' | 'resize-left' | 'resize-right',
  ) => {
    if (e.button === 1) return; // let middle-mouse pan bubble
    if (e.button !== 0) return;
    if (activeTool === 'range' || activeTool === 'zoom') return; // let timeline lane handle Range drag & Zoom click
    e.stopPropagation();

    // Tool-specific single-click actions
    if (activeTool === 'erase') {
      dispatchCommand({ type: 'DELETE_CLIP', clipId: clip.id });
      return;
    }

    if (activeTool === 'mute') {
      dispatchCommand({ type: 'MOVE_RESIZE_CLIP', clipId: clip.id, muted: !clip.muted });
      return;
    }

    if (activeTool === 'split') {
      const splitBar = getSplitBarAtClientX(e.clientX, e.ctrlKey || e.metaKey);
      if (splitBar !== null && splitBar > clip.startBar && splitBar < clip.startBar + clip.lengthBars) {
        dispatchCommand({
          type: 'SPLIT_CLIP',
          clipId: clip.id,
          splitBar,
          rightClipId: nextId('clip'),
        });
        setSplitHover(null);
      }
      return;
    }

    if (activeTool === 'glue') {
      const selectedOnTrack = activeProject.clips.filter(
        (c) => c.trackId === clip.trackId && selectedClipIds.includes(c.id),
      );
      if (selectedOnTrack.length >= 2 && selectedOnTrack.some((c) => c.id === clip.id)) {
        dispatchCommand({
          type: 'JOIN_CLIPS',
          clipIds: selectedOnTrack.map((c) => c.id),
          mergedClipId: nextId('clip'),
        });
        return;
      }
      const nextClip = activeProject.clips
        .filter((c) => c.trackId === clip.trackId && c.id !== clip.id && c.startBar >= clip.startBar)
        .sort((a, b) => a.startBar - b.startBar)[0];
      if (nextClip) {
        dispatchCommand({
          type: 'JOIN_CLIPS',
          clipIds: [clip.id, nextClip.id],
          mergedClipId: nextId('clip'),
        });
      }
      return;
    }

    if (activeTool === 'draw') {
      setSelectedClipIds([clip.id]);
      setSelection({
        trackId: clip.trackId,
        clipId: clip.id,
        barRange: [clip.startBar, clip.startBar + clip.lengthBars - 1],
        noteIds: [],
      });
      return;
    }

    // Select tool (or fallback): click / Shift+Click / multi-clip drag / Alt+Drag duplicate / left & right resize
    const wasMultiSelected = selectedClipIds.length > 1 && selectedClipIds.includes(clip.id);
    let activeClipIds = selectedClipIds;

    if (e.shiftKey) {
      const exists = selectedClipIds.includes(clip.id);
      const nextIds = exists ? selectedClipIds.filter((id) => id !== clip.id) : [...selectedClipIds, clip.id];
      activeClipIds = nextIds.length > 0 ? nextIds : [clip.id];
      setSelectedClipIds(activeClipIds);
    } else if (!selectedClipIds.includes(clip.id)) {
      activeClipIds = [clip.id];
      setSelectedClipIds(activeClipIds);
    }

    setSelection({
      trackId: clip.trackId,
      clipId: clip.id,
      barRange: [clip.startBar, clip.startBar + clip.lengthBars - 1],
      noteIds: [],
    });

    const startX = e.clientX;
    const startY = e.clientY;
    const beforeSnapshot: Project = structuredClone(useDawStore.getState().project);
    let changed = false;

    if (mode === 'resize-right') {
      const origLengthBars = clip.lengthBars;
      let lastLen = origLengthBars;

      const onMove = (ev: MouseEvent) => {
        const step = getSnapStepBars(ev.ctrlKey || ev.metaKey);
        const rawDelta = (ev.clientX - startX) / barWidth;
        const deltaBars = Math.round(rawDelta / step) * step;
        const minLen = Math.max(0.25, step < 1 ? step : 0.25);
        const targetLen = Number(Math.max(minLen, origLengthBars + deltaBars).toFixed(4));
        if (targetLen === lastLen) return;
        lastLen = targetLen;
        changed = true;
        dispatchTransientCommand({ type: 'MOVE_RESIZE_CLIP', clipId: clip.id, lengthBars: targetLen });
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

    if (mode === 'resize-left') {
      const origClip = structuredClone(clip);
      let lastDeltaBars = 0;

      const onMove = (ev: MouseEvent) => {
        const step = getSnapStepBars(ev.ctrlKey || ev.metaKey);
        const rawDeltaBars = Math.round(((ev.clientX - startX) / barWidth) / step) * step;
        const minDelta = 1 - origClip.startBar;
        const minLen = Math.max(0.25, step < 1 ? step : 0.25);
        const maxDelta = origClip.lengthBars - minLen;
        const deltaBars = Number(Math.max(minDelta, Math.min(maxDelta, rawDeltaBars)).toFixed(4));
        if (deltaBars === lastDeltaBars) return;
        lastDeltaBars = deltaBars;
        changed = true;

        const nextStartBar = Number((origClip.startBar + deltaBars).toFixed(4));
        const nextLengthBars = Number((origClip.lengthBars - deltaBars).toFixed(4));
        const shiftBeats = deltaBars * beatsPerBar;
        const shiftedNotes = origClip.notes.map((n) => ({
          ...n,
          startBeat: Number((n.startBeat - shiftBeats).toFixed(4)),
        }));

        dispatchTransientCommand({
          type: 'MOVE_RESIZE_CLIP',
          clipId: origClip.id,
          startBar: nextStartBar,
          lengthBars: nextLengthBars,
        });
        dispatchTransientCommand({
          type: 'REPLACE_CLIP_NOTES',
          clipId: origClip.id,
          notes: shiftedNotes,
        });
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

    // Move mode: multi-clip move + Alt+Drag duplicate-drag
    const isAltDuplicate = e.altKey;
    const initProject = useDawStore.getState().project;
    const dragItems = initProject.clips
      .filter((c) => activeClipIds.includes(c.id))
      .map((c) => ({
        id: c.id,
        origStartBar: c.startBar,
        origTrackIdx: Math.max(
          0,
          initProject.tracks.findIndex((t) => t.id === c.trackId),
        ),
      }));
    if (dragItems.length === 0) return;

    const minOrigStart = Math.min(...dragItems.map((d) => d.origStartBar));
    const minOrigTrack = Math.min(...dragItems.map((d) => d.origTrackIdx));
    const maxOrigTrack = Math.max(...dragItems.map((d) => d.origTrackIdx));

    let clonedOnDrag = false;
    let lastDeltaBars = 0;
    let lastDeltaTracks = 0;

    const onMove = (ev: MouseEvent) => {
      const liveTracks = useDawStore.getState().project.tracks;
      const step = getSnapStepBars(ev.ctrlKey || ev.metaKey);
      const rawDeltaBars = Math.round(((ev.clientX - startX) / barWidth) / step) * step;
      const rawDeltaTracks = Math.round((ev.clientY - startY) / trackHeight);

      const deltaBars = Number(Math.max(1 - minOrigStart, rawDeltaBars).toFixed(4));
      const deltaTracks = Math.max(-minOrigTrack, Math.min(liveTracks.length - 1 - maxOrigTrack, rawDeltaTracks));

      if (deltaBars === lastDeltaBars && deltaTracks === lastDeltaTracks) return;

      // Alt + Drag: clone dragged clips on first actual move delta
      if (isAltDuplicate && !clonedOnDrag) {
        clonedOnDrag = true;
        changed = true;
        let primaryCloneId = dragItems[0].id;
        dragItems.forEach((item) => {
          const cloneId = nextId('clip');
          if (item.id === clip.id) primaryCloneId = cloneId;
          dispatchTransientCommand({
            type: 'DUPLICATE_CLIP',
            clipId: item.id,
            newClipId: cloneId,
            targetStartBar: item.origStartBar,
          });
          item.id = cloneId;
        });
        const clonedIds = dragItems.map((d) => d.id);
        setSelectedClipIds(clonedIds);
        setSelection({
          clipId: primaryCloneId,
          noteIds: [],
        });
      }

      lastDeltaBars = deltaBars;
      lastDeltaTracks = deltaTracks;
      changed = true;

      const liveState = useDawStore.getState().project;
      dragItems.forEach((item) => {
        const liveClip = liveState.clips.find((c) => c.id === item.id);
        if (!liveClip) return;
        const targetBar = Number(Math.max(1, item.origStartBar + deltaBars).toFixed(4));
        const targetTrackIdx = Math.max(
          0,
          Math.min(liveState.tracks.length - 1, item.origTrackIdx + deltaTracks),
        );
        const targetTrackId = liveState.tracks[targetTrackIdx]?.id ?? liveClip.trackId;

        if (targetTrackId !== liveClip.trackId) {
          dispatchTransientCommand({
            type: 'MOVE_CLIP_TO_TRACK',
            clipId: item.id,
            targetTrackId,
            startBar: targetBar,
          });
        } else if (targetBar !== liveClip.startBar) {
          dispatchTransientCommand({
            type: 'MOVE_RESIZE_CLIP',
            clipId: item.id,
            startBar: targetBar,
          });
        }
      });
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (changed) {
        commitUndoSnapshot(beforeSnapshot);
      } else if (wasMultiSelected && !e.shiftKey && !e.altKey) {
        setSelectedClipIds([clip.id]);
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleAddTrack = (trackType: 'midi' | 'drums') => {
    const idx = activeProject.tracks.length;
    setAddMenuPos(null);
    dispatchCommand({
      type: 'CREATE_TRACK',
      track: {
        id: nextId('trk'),
        name: trackType === 'drums' ? `Drums ${idx + 1}` : `Track ${idx + 1}`,
        trackType,
        color: TRACK_COLORS[idx % TRACK_COLORS.length],
        instrumentId: trackType === 'drums' ? 'inst_boom_bap_kit' : 'inst_velvet_pad',
      },
    });
  };

  const handleMixSwipeStart = (
    e: React.MouseEvent,
    track: Track,
    field: 'mute' | 'solo' | 'armed',
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (field === 'solo' && e.altKey) {
      exclusiveSoloTrack(track.id);
      return;
    }
    const beforeSnapshot: Project = structuredClone(useDawStore.getState().project);
    const targetValue = !track[field];
    swipeRef.current = { field, targetValue, beforeSnapshot, changed: true };
    dispatchTransientCommand({ type: 'SET_TRACK_MIX', trackId: track.id, patch: { [field]: targetValue } });

    const onUp = () => {
      window.removeEventListener('mouseup', onUp);
      const cur = swipeRef.current;
      swipeRef.current = null;
      if (cur?.changed) {
        commitUndoSnapshot(cur.beforeSnapshot);
      }
    };
    window.addEventListener('mouseup', onUp);
  };

  const handleMixSwipeEnter = (track: Track, field: 'mute' | 'solo' | 'armed') => {
    const cur = swipeRef.current;
    if (!cur || cur.field !== field || track[field] === cur.targetValue) return;
    cur.changed = true;
    dispatchTransientCommand({ type: 'SET_TRACK_MIX', trackId: track.id, patch: { [field]: cur.targetValue } });
  };

  const applyDropPayloadToTrack = (e: React.DragEvent, targetTrackId: string, targetTrackIdx: number) => {
    const payload = getDragPayload(e.dataTransfer);
    setTrackDropTarget(null);
    clearActiveDragPayload();
    if (!payload) return;

    if (payload.kind === 'track') {
      if (payload.trackId !== targetTrackId) {
        const dropRect = e.currentTarget.getBoundingClientRect();
        const dropAfter = e.clientY - dropRect.top > dropRect.height / 2;
        const srcIdx = activeProject.tracks.findIndex((t) => t.id === payload.trackId);
        let nextIdx = dropAfter ? targetTrackIdx + 1 : targetTrackIdx;
        if (srcIdx !== -1 && srcIdx < nextIdx) nextIdx -= 1;
        nextIdx = Math.max(0, Math.min(activeProject.tracks.length - 1, nextIdx));
        if (srcIdx !== nextIdx) {
          dispatchCommand({ type: 'REORDER_TRACK', trackId: payload.trackId, targetIndex: nextIdx });
        }
      }
      return;
    }

    if (payload.kind === 'sound') {
      const before = structuredClone(useDawStore.getState().project);
      dispatchTransientCommand({
        type: 'SET_TRACK_INSTRUMENT',
        trackId: targetTrackId,
        instrumentId: payload.soundId,
      });
      if (payload.bank !== undefined && payload.program !== undefined) {
        dispatchTransientCommand({
          type: 'SET_TRACK_PRESET',
          trackId: targetTrackId,
          bank: payload.bank,
          program: payload.program,
        });
      }
      commitUndoSnapshot(before);
      setSelection({ trackId: targetTrackId });
      return;
    }

    if (payload.kind === 'fx') {
      dispatchCommand({ type: 'ADD_TRACK_FX', trackId: targetTrackId, fxTypeId: payload.fxTypeId });
      setSelection({ trackId: targetTrackId });
      return;
    }

    if (payload.kind === 'fx_chain') {
      if (!payload.isCustom) {
        dispatchCommand({
          type: 'APPLY_FX_CHAIN_PRESET',
          trackId: targetTrackId,
          chainPresetId: payload.chainPresetId,
        });
      } else {
        const custom = customChainPresets.find((c) => c.id === payload.chainPresetId);
        if (custom && custom.effects.length > 0) {
          const before = structuredClone(useDawStore.getState().project);
          custom.effects.forEach((ef) => {
            dispatchTransientCommand({
              type: 'ADD_TRACK_FX',
              trackId: targetTrackId,
              fxTypeId: ef.fxTypeId,
              presetName: ef.presetName,
            });
          });
          commitUndoSnapshot(before);
        }
      }
      setSelection({ trackId: targetTrackId });
    }
  };

  const createTrackFromSoundDrop = (e: React.DragEvent) => {
    const payload = getDragPayload(e.dataTransfer);
    setEmptyDropActive(false);
    clearActiveDragPayload();
    if (!payload || payload.kind !== 'sound') return;
    const idx = activeProject.tracks.length;
    const trackId = nextId('trk');
    const clipId = nextId('clip');
    const trackType = payload.category === 'Drums' ? 'drums' : 'midi';
    const before = structuredClone(useDawStore.getState().project);
    let nextProj = applyCommand(
      before,
      {
        type: 'CREATE_TRACK',
        track: {
          id: trackId,
          name: payload.name.slice(0, 22),
          trackType,
          color: TRACK_COLORS[idx % TRACK_COLORS.length],
          instrumentId: payload.soundId,
        },
      },
      soundLibrary,
    );
    if (payload.bank !== undefined && payload.program !== undefined) {
      nextProj = applyCommand(
        nextProj,
        { type: 'SET_TRACK_PRESET', trackId, bank: payload.bank, program: payload.program },
        soundLibrary,
      );
    }
    nextProj = applyCommand(
      nextProj,
      {
        type: 'CREATE_CLIP',
        clip: {
          id: clipId,
          trackId,
          name: `${payload.name.slice(0, 14)} Clip`,
          startBar: 1,
          lengthBars: 4,
        },
      },
      soundLibrary,
    );
    useDawStore.setState((s) => ({
      project: nextProj,
      past: [...s.past.slice(-39), before],
      future: [],
      selection: { ...s.selection, trackId, clipId, barRange: [1, 4], noteIds: [] },
      selectedClipIds: [clipId],
    }));
  };

  const handleTrackHeightResizeDown = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startY = e.clientY;
    const startH = useDawStore.getState().arrangementTrackHeight;
    const onMove = (ev: MouseEvent) => {
      setTrackHeight(startH + (ev.clientY - startY));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const selectedClip = activeProject.clips.find((c) => c.id === selection.clipId);
  const selectedTrackObj = activeProject.tracks.find((t) => t.id === selection.trackId) ?? activeProject.tracks[0];
  const multiSelectedClips = activeProject.clips.filter((c) => selectedClipIds.includes(c.id));
  const canJoin =
    selectedClipIds.length >= 2 &&
    new Set(
      activeProject.clips
        .filter((c) => selectedClipIds.includes(c.id))
        .map((c) => c.trackId),
    ).size === 1;

  const isPaneFocused = activePane === 'arrangement';
  const timelineCursorClass = isPanning
    ? 'cursor-grabbing'
    : activeTool === 'zoom'
      ? (altHeld ? 'cursor-zoom-out' : 'cursor-zoom-in')
      : activeTool === 'range' || activeTool === 'draw'
        ? 'cursor-crosshair'
        : 'cursor-default';

  const clipCursorClass =
    activeTool === 'select'
      ? 'cursor-grab active:cursor-grabbing'
      : activeTool === 'split'
        ? 'cursor-col-resize'
        : activeTool === 'erase' || activeTool === 'range'
          ? 'cursor-crosshair'
          : activeTool === 'zoom'
            ? (altHeld ? 'cursor-zoom-out' : 'cursor-zoom-in')
            : 'cursor-pointer';

  const activeRangeOverlay =
    rangePreview ??
    (activeTool === 'range' && selection.barRange
      ? { startBar: selection.barRange[0], endBar: selection.barRange[1] }
      : null);

  return (
    <section
      onMouseDown={() => {
        if (activePane !== 'arrangement') setActivePane('arrangement');
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          if (!midiFileDragOver) setMidiFileDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setMidiFileDragOver(false);
        }
      }}
      onDrop={async (e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setMidiFileDragOver(false);
        const file = Array.from(e.dataTransfer.files).find((f) => /\.midi?$/i.test(f.name));
        if (file) {
          const buf = await file.arrayBuffer();
          importMidiFile(new Uint8Array(buf), file.name);
        }
      }}
      className="flex-1 min-h-[180px] flex flex-col bg-[var(--bg-app)] overflow-hidden relative"
    >
      {midiFileDragOver && (
        <div className="absolute inset-0 z-50 bg-[var(--accent)]/12 border-2 border-dashed border-[var(--accent)] flex items-center justify-center pointer-events-none backdrop-blur-[1px]">
          <div className="px-4 py-2 rounded-xl bg-[var(--bg-panel)] border border-[var(--accent)] text-[12px] font-medium text-[var(--text-primary)] shadow-lg">
            Drop MIDI file (.mid / .midi) to import into session
          </div>
        </div>
      )}
      {/* Arrangement Toolbar */}
      <div
        className={`h-8 px-2.5 flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] shrink-0 whitespace-nowrap overflow-hidden border-t-2 transition-colors ${
          isPaneFocused ? 'border-t-[var(--accent)]' : 'border-t-transparent'
        }`}
      >
        <div className="flex items-center gap-1 min-w-0 flex-1 overflow-x-auto">
          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className={`w-1.5 h-1.5 rounded-full transition-colors ${
                isPaneFocused ? 'bg-[var(--accent)]' : 'bg-[var(--text-muted)]/40'
              }`}
            />
            <span
              className={`text-[11px] font-semibold uppercase tracking-wider ${
                isPaneFocused ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'
              }`}
            >
              Arrangement
            </span>
          </div>

          <span className="hidden 2xl:inline text-[10.5px] font-mono-tabular text-[var(--text-muted)] shrink-0">
            {activeProject.tracks.length}t · {activeProject.clips.length}c
          </span>

          {/* Cubase Tool Palette */}
          <div className="flex items-center gap-0.5 ml-1 pl-1.5 border-l border-[var(--border-subtle)] shrink-0">
            {ARRANGEMENT_TOOLS.map(({ id, label, Icon }) => {
              const active = activeTool === id;
              const boundKey = (toolShortcuts[id] ?? CUBASE_TOOL_META[id].defaultKey).toUpperCase();
              return (
                <button
                  key={id}
                  onClick={() => setActiveTool(id)}
                  title={`${label} (${boundKey})`}
                  className={`flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] transition-colors ${
                    active
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/40'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] border border-transparent'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span className="font-mono-tabular text-[9px] opacity-80">{boundKey}</span>
                </button>
              );
            })}
          </div>

          {/* Snap (J), Follow (F), Locators to Selection (P) */}
          <div className="flex items-center gap-0.5 ml-0.5 pl-1.5 border-l border-[var(--border-subtle)] shrink-0">
            <button
              onClick={toggleSnap}
              title="Toggle Grid Snap (J)"
              className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] transition-colors ${
                snapEnabled
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/40'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] border border-transparent'
              }`}
            >
              <Magnet className="w-3 h-3" />
              <span className="hidden 2xl:inline">Snap</span>
              <span className="font-mono-tabular text-[9px] opacity-75">J</span>
            </button>
            <StudioSelect
              size="xs"
              value={arrangementSnapMode}
              onChange={(val) => setArrangementSnapMode(val as ArrangementSnapMode)}
              options={[
                { value: 'bar', label: 'Bar' },
                { value: 'half', label: '1/2' },
                { value: 'beat', label: 'Beat' },
              ]}
              className="w-[54px]"
            />

            <button
              onClick={toggleAutoScroll}
              title="Auto-Scroll / Follow Playhead (F)"
              className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] transition-colors ${
                autoScroll
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/40'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] border border-transparent'
              }`}
            >
              <ArrowRightToLine className="w-3 h-3" />
              <span className="hidden 2xl:inline">Follow</span>
              <span className="font-mono-tabular text-[9px] opacity-75">F</span>
            </button>

            <button
              onClick={setLocatorsToSelection}
              title="Set Loop Locators to Selection (P)"
              className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] border border-transparent transition-colors"
            >
              <ChevronsLeftRight className="w-3 h-3" />
              <span className="hidden 2xl:inline">Loc</span>
              <span className="font-mono-tabular text-[9px] opacity-75">P</span>
            </button>
          </div>

          {selectedClip && (
            <div className="flex items-center gap-0.5 ml-0.5 pl-1.5 border-l border-[var(--border-subtle)] shrink-0">
              <button
                onClick={() => {
                  const splitAtPlayhead = Math.round(playheadBeat / beatsPerBar) + 1;
                  const insideClip =
                    splitAtPlayhead > selectedClip.startBar &&
                    splitAtPlayhead < selectedClip.startBar + selectedClip.lengthBars;
                  const splitBar = insideClip
                    ? splitAtPlayhead
                    : selectedClip.startBar + Math.max(1, Math.floor(selectedClip.lengthBars / 2));
                  if (splitBar < selectedClip.startBar + selectedClip.lengthBars) {
                    dispatchCommand({
                      type: 'SPLIT_CLIP',
                      clipId: selectedClip.id,
                      splitBar,
                      rightClipId: nextId('clip'),
                    });
                  }
                }}
                disabled={selectedClip.lengthBars < 2}
                title="Split Clip at Playhead (or Midpoint)"
                className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-35"
              >
                <Scissors className="w-3 h-3" />
                <span className="hidden 2xl:inline">Split</span>
              </button>
              {canJoin && (
                <button
                  onClick={() =>
                    dispatchCommand({
                      type: 'JOIN_CLIPS',
                      clipIds: selectedClipIds,
                      mergedClipId: nextId('clip'),
                    })
                  }
                  title="Join Selected Clips on Track"
                  className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-[var(--accent)] bg-[var(--accent-soft)]"
                >
                  <Merge className="w-3 h-3" />
                  <span>Join ({selectedClipIds.length})</span>
                </button>
              )}
              <button
                onClick={() =>
                  dispatchCommand({
                    type: 'DUPLICATE_CLIP',
                    clipId: selectedClip.id,
                    newClipId: nextId('clip'),
                  })
                }
                title="Duplicate Selected Clip (Ctrl+D)"
                className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                <Copy className="w-3 h-3" />
                <span className="hidden 2xl:inline">Dup</span>
              </button>
              <button
                onClick={() =>
                  dispatchCommand({
                    type: 'MOVE_RESIZE_CLIP',
                    clipId: selectedClip.id,
                    muted: !selectedClip.muted,
                  })
                }
                title="Mute / Unmute Clip"
                className={`p-1 rounded transition-colors ${
                  selectedClip.muted
                    ? 'text-amber-400 bg-amber-500/15'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <VolumeX className="w-3 h-3" />
              </button>
              <button
                onClick={() => dispatchCommand({ type: 'DELETE_CLIP', clipId: selectedClip.id })}
                title="Delete Selected Clip (Del)"
                className="p-1 rounded text-[var(--text-secondary)] hover:text-red-400 hover:bg-[var(--bg-hover)]"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={toggleInfoLine}
            title="Toggle Info Line (Ctrl+I)"
            className={`hidden md:flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] border transition-colors ${
              infoLineVisible
                ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]'
                : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Info className="w-3 h-3" />
            <span className="hidden 2xl:inline">Info</span>
          </button>
          <button
            onClick={() =>
              dispatchCommand({
                type: 'ADD_MARKER',
                marker: {
                  id: nextId('mk'),
                  bar: Math.max(1, Math.min(totalBars, playheadBar)),
                  label: `Sec ${playheadBar}`,
                  color: '#3b82f6',
                },
              })
            }
            title="Add Section Marker at Playhead"
            className="hidden sm:flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <Flag className="w-3 h-3" />
            <span className="hidden 2xl:inline">+Marker</span>
          </button>
          <button
            onClick={() => setBarWidth(Math.max(18, barWidth - 12))}
            title="Zoom Out Timeline"
            className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-[10px] font-mono-tabular text-[var(--text-muted)] w-8 text-center">
            {barWidth}px
          </span>
          <button
            onClick={() => setBarWidth(Math.min(180, barWidth + 12))}
            title="Zoom In Timeline"
            className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Cubase Info Line */}
      {infoLineVisible && (
        <div className="h-[24px] px-2.5 flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 shrink-0 text-[10.5px] whitespace-nowrap overflow-x-auto">
          {selectedClip && multiSelectedClips.length <= 1 ? (
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[9.5px] uppercase tracking-wider text-[var(--text-muted)]">Clip</span>
                {editingInfoClipName ? (
                  <input
                    autoFocus
                    value={infoClipNameDraft}
                    onChange={(e) => setInfoClipNameDraft(e.target.value)}
                    onBlur={() => {
                      if (infoClipNameDraft.trim()) {
                        dispatchCommand({
                          type: 'MOVE_RESIZE_CLIP',
                          clipId: selectedClip.id,
                          name: infoClipNameDraft.trim(),
                        });
                      }
                      setEditingInfoClipName(false);
                    }}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      if (e.key === 'Escape') setEditingInfoClipName(false);
                    }}
                    className="w-28 px-1 py-0 rounded bg-[var(--bg-input)] border border-[var(--accent)] text-[10.5px] text-[var(--text-primary)] outline-none"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setInfoClipNameDraft(selectedClip.name);
                      setEditingInfoClipName(true);
                    }}
                    title="Click to rename clip"
                    className="font-medium text-[var(--text-primary)] hover:text-[var(--accent)] truncate max-w-[140px]"
                  >
                    {selectedClip.name}
                  </button>
                )}
              </div>

              <span className="w-px h-3 bg-[var(--border-subtle)]" />

              <div className="flex items-center gap-1 text-[var(--text-muted)]" title="Start position in bars">
                <span>Start</span>
                <ScrubNumber
                  value={selectedClip.startBar}
                  min={1}
                  max={totalBars}
                  step={arrangementSnapMode === 'bar' ? 1 : arrangementSnapMode === 'half' ? 0.5 : Number((1 / beatsPerBar).toFixed(4))}
                  decimals={
                    arrangementSnapMode === 'bar' && Number.isInteger(selectedClip.startBar)
                      ? 0
                      : arrangementSnapMode === 'half' && Number.isInteger(selectedClip.startBar * 2)
                        ? 1
                        : 2
                  }
                  suffix="bar"
                  className="text-[10.5px] text-[var(--text-primary)]"
                  onDragStart={() => {
                    infoSnapshotRef.current = structuredClone(useDawStore.getState().project);
                  }}
                  onChange={(startBar) =>
                    dispatchTransientCommand({ type: 'MOVE_RESIZE_CLIP', clipId: selectedClip.id, startBar })
                  }
                  onCommit={() => {
                    if (infoSnapshotRef.current) {
                      commitUndoSnapshot(infoSnapshotRef.current);
                      infoSnapshotRef.current = null;
                    }
                  }}
                />
              </div>

              <div className="flex items-center gap-1 text-[var(--text-muted)]" title="Clip length in bars">
                <span>Len</span>
                <ScrubNumber
                  value={selectedClip.lengthBars}
                  min={0.25}
                  max={MAX_TOTAL_BARS}
                  step={arrangementSnapMode === 'bar' ? 1 : arrangementSnapMode === 'half' ? 0.5 : Number((1 / beatsPerBar).toFixed(4))}
                  decimals={
                    arrangementSnapMode === 'bar' && Number.isInteger(selectedClip.lengthBars)
                      ? 0
                      : arrangementSnapMode === 'half' && Number.isInteger(selectedClip.lengthBars * 2)
                        ? 1
                        : 2
                  }
                  suffix="bar"
                  className="text-[10.5px] text-[var(--text-primary)]"
                  onDragStart={() => {
                    infoSnapshotRef.current = structuredClone(useDawStore.getState().project);
                  }}
                  onChange={(lengthBars) =>
                    dispatchTransientCommand({ type: 'MOVE_RESIZE_CLIP', clipId: selectedClip.id, lengthBars })
                  }
                  onCommit={() => {
                    if (infoSnapshotRef.current) {
                      commitUndoSnapshot(infoSnapshotRef.current);
                      infoSnapshotRef.current = null;
                    }
                  }}
                />
              </div>

              <div className="flex items-center gap-1 text-[var(--text-muted)]" title="Loop pattern length in bars (0 = off)">
                <span>Loop</span>
                <ScrubNumber
                  value={selectedClip.loopLengthBars ?? 0}
                  min={0}
                  max={MAX_TOTAL_BARS}
                  step={arrangementSnapMode === 'bar' ? 1 : arrangementSnapMode === 'half' ? 0.5 : Number((1 / beatsPerBar).toFixed(4))}
                  decimals={
                    arrangementSnapMode === 'bar' && (!selectedClip.loopLengthBars || Number.isInteger(selectedClip.loopLengthBars))
                      ? 0
                      : arrangementSnapMode === 'half' && Number.isInteger((selectedClip.loopLengthBars ?? 0) * 2)
                        ? 1
                        : 2
                  }
                  suffix="bar"
                  className="text-[10.5px] text-[var(--text-primary)]"
                  onDragStart={() => {
                    infoSnapshotRef.current = structuredClone(useDawStore.getState().project);
                  }}
                  onChange={(loopBars) =>
                    dispatchTransientCommand({
                      type: 'MOVE_RESIZE_CLIP',
                      clipId: selectedClip.id,
                      loopLengthBars: loopBars > 0 ? loopBars : null,
                    })
                  }
                  onCommit={() => {
                    if (infoSnapshotRef.current) {
                      commitUndoSnapshot(infoSnapshotRef.current);
                      infoSnapshotRef.current = null;
                    }
                  }}
                />
              </div>

              <div className="flex items-center gap-1 text-[var(--text-muted)]">
                <span>Transpose</span>
                <ScrubNumber
                  value={selectedClip.transposeSemitones ?? 0}
                  min={-24}
                  max={24}
                  step={1}
                  suffix="st"
                  className="text-[10.5px] text-[var(--text-primary)]"
                  onDragStart={() => {
                    infoSnapshotRef.current = structuredClone(useDawStore.getState().project);
                  }}
                  onChange={(transposeSemitones) =>
                    dispatchTransientCommand({
                      type: 'MOVE_RESIZE_CLIP',
                      clipId: selectedClip.id,
                      transposeSemitones,
                    })
                  }
                  onCommit={() => {
                    if (infoSnapshotRef.current) {
                      commitUndoSnapshot(infoSnapshotRef.current);
                      infoSnapshotRef.current = null;
                    }
                  }}
                />
              </div>

              <span className="font-mono-tabular text-[var(--text-muted)]">
                {selectedClip.notes.length} notes
              </span>

              <button
                type="button"
                onClick={() =>
                  dispatchCommand({
                    type: 'MOVE_RESIZE_CLIP',
                    clipId: selectedClip.id,
                    muted: !selectedClip.muted,
                  })
                }
                className={`px-1.5 py-[1px] rounded font-mono-tabular text-[9.5px] border transition-colors ${
                  selectedClip.muted
                    ? 'bg-amber-500/20 text-amber-400 border-amber-500/50'
                    : 'bg-[var(--bg-panel)] text-[var(--text-muted)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                }`}
              >
                {selectedClip.muted ? 'Muted' : 'Active'}
              </button>
            </div>
          ) : multiSelectedClips.length > 1 ? (
            <div className="flex items-center gap-2.5">
              <span className="font-semibold text-[var(--text-primary)]">
                {multiSelectedClips.length} Clips Selected
              </span>
              <span className="font-mono-tabular text-[var(--text-muted)]">
                Bars {Math.min(...multiSelectedClips.map((c) => c.startBar))}–
                {Math.max(...multiSelectedClips.map((c) => c.startBar + c.lengthBars - 1))}
              </span>
              <button
                type="button"
                onClick={() => {
                  const before = structuredClone(useDawStore.getState().project);
                  multiSelectedClips.forEach((c) =>
                    dispatchTransientCommand({ type: 'MOVE_RESIZE_CLIP', clipId: c.id, muted: true }),
                  );
                  commitUndoSnapshot(before);
                }}
                className="px-1.5 py-[1px] rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Mute All
              </button>
              <button
                type="button"
                onClick={() => {
                  const before = structuredClone(useDawStore.getState().project);
                  multiSelectedClips.forEach((c) =>
                    dispatchTransientCommand({ type: 'MOVE_RESIZE_CLIP', clipId: c.id, muted: false }),
                  );
                  commitUndoSnapshot(before);
                }}
                className="px-1.5 py-[1px] rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Unmute All
              </button>
              <button
                type="button"
                onClick={setLocatorsToSelection}
                className="px-1.5 py-[1px] rounded bg-[var(--accent-soft)] text-[var(--accent)]"
              >
                Locators (P)
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-[var(--text-muted)]">
              <span>Track:</span>
              <span className="font-medium text-[var(--text-primary)]">{selectedTrackObj?.name ?? 'None'}</span>
              {selectedTrackObj && (
                <>
                  <span>·</span>
                  <span className="font-mono-tabular">
                    {selectedTrackObj.volumeDb.toFixed(1)} dB · Pan{' '}
                    {selectedTrackObj.pan === 0
                      ? 'C'
                      : selectedTrackObj.pan < 0
                        ? `L${Math.abs(selectedTrackObj.pan)}`
                        : `R${selectedTrackObj.pan}`}
                  </span>
                  <span>·</span>
                  <span>{selectedTrackObj.fxChain.length} FX</span>
                </>
              )}
            </div>
          )}
          <span className="hidden xl:inline text-[9.5px] font-mono-tabular text-[var(--text-muted)]">
            DblClick Lane: New Clip · DblClick Ruler: Play
          </span>
        </div>
      )}

      {/* Pinned Top Ruler Row */}
      <div className="h-9 flex shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)]">
        <div
          style={{ width: HEADER_W }}
          className="relative shrink-0 px-3 flex items-center justify-between border-r border-[var(--border-subtle)] text-[10.5px] text-[var(--text-muted)]"
        >
          <span className="font-semibold tracking-wider">TRACKS</span>
          <div className="relative">
            <button
              ref={addBtnRef}
              onClick={() => {
                if (addMenuPos) {
                  setAddMenuPos(null);
                  return;
                }
                const rect = addBtnRef.current?.getBoundingClientRect();
                if (!rect) return;
                const x = Math.max(8, Math.min(window.innerWidth - 144, rect.right + 6));
                const y = Math.max(8, Math.min(window.innerHeight - 92, rect.top));
                setAddMenuPos({ x, y });
              }}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
            >
              <Plus className="w-3 h-3" />
              <span>Add</span>
            </button>
            {addMenuPos &&
              createPortal(
                <div
                  ref={addMenuRef}
                  style={{ left: addMenuPos.x, top: addMenuPos.y, boxShadow: 'var(--shadow-popover)' }}
                  className="fixed z-50 w-32 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] py-1"
                >
                  <button
                    onClick={() => handleAddTrack('midi')}
                    className="w-full px-2.5 py-1.5 flex items-center gap-2 text-left text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    <Piano className="w-3 h-3 text-[var(--accent)]" />
                    <span>MIDI Track</span>
                  </button>
                  <button
                    onClick={() => handleAddTrack('drums')}
                    className="w-full px-2.5 py-1.5 flex items-center gap-2 text-left text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    <Drum className="w-3 h-3 text-amber-400" />
                    <span>Drum Track</span>
                  </button>
                </div>,
                document.body,
              )}
          </div>
        </div>

        <div ref={rulerScrollRef} className="flex-1 overflow-hidden relative">
          <div
            style={{ width: timelineRenderWidth }}
            onMouseDown={handleRulerMouseDown}
            onDoubleClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const x = Math.max(0, Math.min(timelineWidth, e.clientX - rect.left));
              seekBeat((x / barWidth) * beatsPerBar);
              togglePlay();
            }}
            title="Click/Drag: Scrub · Double-Click: Play from here · Ctrl+Click: Left Locator · Alt+Click: Right Locator"
            className="h-full relative cursor-pointer"
          >
            {activeProject.loopEnabled && (
              <div
                onMouseDown={(e) => handleLoopEdgeMouseDown(e, 'move')}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  dispatchCommand({ type: 'SET_LOOP', enabled: !activeProject.loopEnabled });
                }}
                style={{
                  left: (activeProject.loopRange[0] - 1) * barWidth,
                  width: (activeProject.loopRange[1] - activeProject.loopRange[0] + 1) * barWidth,
                }}
                title="Drag Loop Region or Edges · Double-Click to toggle"
                className="absolute top-0 h-2 bg-[var(--accent)]/85 hover:bg-[var(--accent)] cursor-grab active:cursor-grabbing z-10 rounded-b-[2px]"
              >
                <div
                  onMouseDown={(e) => handleLoopEdgeMouseDown(e, 'start')}
                  className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize"
                />
                <div
                  onMouseDown={(e) => handleLoopEdgeMouseDown(e, 'end')}
                  className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize"
                />
              </div>
            )}

            {Array.from({ length: totalBars }).map((_, i) => {
              const rulerLabelStep = barWidth >= 34 ? 1 : barWidth >= 22 ? 2 : 4;
              return (
                <div
                  key={i}
                  style={{ left: i * barWidth, width: barWidth }}
                  className="absolute top-0 bottom-0 border-l border-[var(--border-strong)]"
                >
                  {i % rulerLabelStep === 0 && (
                    <span className="absolute left-1.5 top-2.5 text-[10px] font-mono-tabular text-[var(--text-secondary)]">
                      {i + 1}
                    </span>
                  )}
                  {barWidth >= 68 &&
                    Array.from({ length: Math.max(0, Math.ceil(beatsPerBar) - 1) }).map((__, bIdx) => (
                      <span
                        key={bIdx}
                        style={{ left: ((bIdx + 1) / beatsPerBar) * barWidth }}
                        className="absolute bottom-0 h-1.5 w-px bg-[var(--border-subtle)] pointer-events-none"
                      />
                    ))}
                </div>
              );
            })}

            {totalBars < MAX_TOTAL_BARS && (
              <div
                style={{ left: timelineWidth, width: TIMELINE_TAIL_W }}
                onMouseDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                className="absolute top-0 bottom-0 border-l border-dashed border-[var(--border-strong)] flex items-center justify-center bg-[var(--bg-elevated)]/40"
              >
                <button
                  type="button"
                  onClick={() =>
                    dispatchCommand({
                      type: 'RESIZE_PROJECT',
                      totalBars: Math.min(MAX_TOTAL_BARS, totalBars + 16),
                    })
                  }
                  title="Append 16 Bars to Arrangement"
                  className="px-2 py-0.5 rounded text-[10px] font-medium bg-[var(--bg-elevated)] hover:bg-[var(--accent-soft)] text-[var(--text-secondary)] hover:text-[var(--accent)] border border-[var(--border-subtle)] transition-colors"
                >
                  +16 Bars
                </button>
              </div>
            )}

            {activeProject.markers.map((marker) => (
              <div
                key={marker.id}
                onMouseDown={(e) => e.stopPropagation()}
                style={{ left: (marker.bar - 1) * barWidth + 20 }}
                className="group/mk absolute top-2.5 flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-medium border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] leading-none"
              >
                <button
                  onClick={() => seekBeat((marker.bar - 1) * beatsPerBar)}
                  className="hover:text-[var(--accent)]"
                >
                  {marker.label}
                </button>
                <button
                  onClick={() => dispatchCommand({ type: 'REMOVE_MARKER', markerId: marker.id })}
                  className="opacity-0 group-hover/mk:opacity-100 text-[var(--text-muted)] hover:text-red-400"
                  title="Remove Marker"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </div>
            ))}

            <div
              style={{ left: playheadX - 5 }}
              className="absolute bottom-0 w-0 h-0 border-l-[5px] border-r-[5px] border-t-[7px] border-l-transparent border-r-transparent border-t-[var(--accent)] pointer-events-none z-20"
            />
          </div>
        </div>
      </div>

      {/* Pinned Arranger Structure Canvas (1:1 aligned with Ruler) */}
      <ArrangerTrack
        headerWidth={HEADER_W}
        barWidth={barWidth}
        totalBars={totalBars}
        timelineRenderWidth={timelineRenderWidth}
        playheadX={playheadX}
        scrollRef={arrangerScrollRef}
      />

      {/* Pinned Global Chord Track Strip */}
      <div className="h-6 flex shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60">
        <div
          style={{ width: HEADER_W }}
          className="shrink-0 px-3 flex items-center justify-between border-r border-[var(--border-subtle)] text-[9.5px] font-mono-tabular text-[var(--text-muted)]"
        >
          <span>CHORD TRACK</span>
          <span>Click bar to edit</span>
        </div>
        <div ref={chordScrollRef} className="flex-1 overflow-hidden">
          <div style={{ width: timelineRenderWidth }} className="h-full relative flex">
            {Array.from({ length: totalBars }).map((_, i) => {
              const barNum = i + 1;
              const chord = activeProject.chordTrack.find((c) => c.bar === barNum);
              const isEditing = editingChordBar === barNum;
              return (
                <div
                  key={barNum}
                  style={{ width: barWidth }}
                  onClick={() => {
                    chordCommittedRef.current = false;
                    setEditingChordBar(barNum);
                    setChordDraft(chord?.symbol ?? '');
                  }}
                  className="h-full border-l border-[var(--grid-line)] px-1.5 flex items-center cursor-pointer hover:bg-[var(--bg-hover)]/60"
                >
                  {isEditing ? (
                    <input
                      autoFocus
                      value={chordDraft}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setChordDraft(e.target.value)}
                      onBlur={() => {
                        if (chordCommittedRef.current) {
                          chordCommittedRef.current = false;
                          return;
                        }
                        chordCommittedRef.current = true;
                        const sym = chordDraft.trim();
                        const filtered = activeProject.chordTrack.filter((c) => c.bar !== barNum);
                        if (sym) {
                          dispatchCommand({
                            type: 'SET_CHORD_TRACK',
                            chords: [...filtered, { id: chord?.id ?? nextId('ch'), bar: barNum, symbol: sym }],
                          });
                        } else if (chord) {
                          dispatchCommand({ type: 'SET_CHORD_TRACK', chords: filtered });
                        }
                        setEditingChordBar(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (!chordCommittedRef.current) {
                            chordCommittedRef.current = true;
                            const sym = chordDraft.trim();
                            const filtered = activeProject.chordTrack.filter((c) => c.bar !== barNum);
                            if (sym) {
                              dispatchCommand({
                                type: 'SET_CHORD_TRACK',
                                chords: [...filtered, { id: chord?.id ?? nextId('ch'), bar: barNum, symbol: sym }],
                              });
                            } else if (chord) {
                              dispatchCommand({ type: 'SET_CHORD_TRACK', chords: filtered });
                            }
                          }
                          setEditingChordBar(null);
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          chordCommittedRef.current = true;
                          setEditingChordBar(null);
                        }
                      }}
                      className="w-full px-1 rounded bg-[var(--bg-input)] border border-[var(--accent)] text-[10px] font-mono-tabular text-[var(--text-primary)] outline-none"
                    />
                  ) : (
                    <span className="text-[10px] font-mono-tabular text-[var(--text-secondary)] truncate">
                      {chord?.symbol ?? ''}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Scrollable Body: Track Headers + Timeline Lanes (synchronized vertical scroll) */}
      <div ref={bodyScrollRef} className="flex-1 flex min-h-0 overflow-y-auto overflow-x-hidden">
        <div
          style={{ width: HEADER_W }}
          className="shrink-0 min-h-full flex flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-panel)]"
        >
          {activeProject.tracks.map((track, idx) => {
            const isSelected = selection.trackId === track.id;
            const sound = soundLibrary.find((s) => s.id === track.instrumentId);
            const meter = trackMeters[track.id] ?? 0;
            const dropInfo = trackDropTarget?.trackId === track.id ? trackDropTarget : null;
            const volRatio = Math.max(0, Math.min(1, (track.volumeDb + 60) / 66));
            const autoExpanded = automationExpandedTrackIds.includes(track.id);

            return (
              <React.Fragment key={track.id}>
              <div
                style={{ height: trackHeight }}
                draggable={renamingTrackId !== track.id}
                onDragStart={(e) => {
                  const target = e.target as HTMLElement | null;
                  if (target?.closest('button, input, [data-no-drag]')) {
                    e.preventDefault();
                    return;
                  }
                  e.dataTransfer.effectAllowed = 'move';
                  setDragPayload(e.dataTransfer, { kind: 'track', trackId: track.id });
                }}
                onDragEnd={() => {
                  setTrackDropTarget(null);
                  clearActiveDragPayload();
                }}
                onDragOver={(e) => {
                  const payload = getActiveDragPayload();
                  if (!payload) return;
                  if (
                    payload.kind === 'track' ||
                    payload.kind === 'sound' ||
                    payload.kind === 'fx' ||
                    payload.kind === 'fx_chain'
                  ) {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = payload.kind === 'track' ? 'move' : 'copy';
                    const rect = e.currentTarget.getBoundingClientRect();
                    const pos = e.clientY - rect.top > rect.height / 2 ? 'below' : 'above';
                    if (
                      trackDropTarget?.trackId !== track.id ||
                      trackDropTarget?.kind !== payload.kind ||
                      trackDropTarget?.pos !== pos
                    ) {
                      setTrackDropTarget({ trackId: track.id, kind: payload.kind, pos });
                    }
                  }
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node) && trackDropTarget?.trackId === track.id) {
                    setTrackDropTarget(null);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  applyDropPayloadToTrack(e, track.id, idx);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setSelection({ trackId: track.id });
                  const popW = 204;
                  const popH = 290;
                  setTrackContextMenu({
                    x: Math.max(8, Math.min(window.innerWidth - popW - 8, e.clientX)),
                    y: Math.max(8, Math.min(window.innerHeight - popH - 8, e.clientY)),
                    trackId: track.id,
                  });
                }}
                onClick={() => {
                  const firstClip = activeProject.clips.find((c) => c.trackId === track.id);
                  setSelection({
                    trackId: track.id,
                    clipId: firstClip?.id ?? selection.clipId,
                    noteIds: [],
                  });
                }}
                className={`group px-2.5 ${
                  trackHeight < 56 ? 'py-1' : 'py-2'
                } border-b border-[var(--border-subtle)] flex flex-col justify-between cursor-pointer transition-colors relative overflow-hidden ${
                  isSelected ? 'bg-[var(--bg-active)]/75' : 'hover:bg-[var(--bg-hover)]/50'
                } ${
                  dropInfo && dropInfo.kind !== 'track'
                    ? 'ring-1 ring-inset ring-[var(--accent)] bg-[var(--accent-soft)]/50'
                    : ''
                }`}
              >
                {dropInfo?.kind === 'track' && (
                  <div
                    className={`absolute left-0 right-0 h-[2px] bg-[var(--accent)] z-20 pointer-events-none ${
                      dropInfo.pos === 'above' ? 'top-0' : 'bottom-0'
                    }`}
                  />
                )}
                <div
                  className="absolute left-0 top-1 bottom-1 w-[3px] rounded-r"
                  style={{ backgroundColor: track.color }}
                />

                <div className="flex items-center justify-between gap-1 pl-1.5">
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <TrackIcon track={track} category={sound?.category} />
                    {renamingTrackId === track.id ? (
                      <input
                        autoFocus
                        value={renameDraft}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onBlur={() => {
                          if (renameDraft.trim()) {
                            dispatchCommand({ type: 'RENAME_TRACK', trackId: track.id, name: renameDraft.trim() });
                          }
                          setRenamingTrackId(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                          if (e.key === 'Enter') {
                            if (renameDraft.trim()) {
                              dispatchCommand({ type: 'RENAME_TRACK', trackId: track.id, name: renameDraft.trim() });
                            }
                            setRenamingTrackId(null);
                          } else if (e.key === 'Escape') {
                            setRenamingTrackId(null);
                          }
                        }}
                        className="w-full px-1 py-0.5 rounded bg-[var(--bg-input)] border border-[var(--accent)] text-[11.5px] text-[var(--text-primary)] outline-none"
                      />
                    ) : (
                      <span
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          setRenamingTrackId(track.id);
                          setRenameDraft(track.name);
                        }}
                        title="Double-click to rename · Drag header to reorder · Right-click for options"
                        className="text-[12px] font-medium text-[var(--text-primary)] truncate"
                      >
                        {track.name}
                      </span>
                    )}
                  </div>

                  {/* Consistent M | S | R | e + Lock + Hover Reorder/Dup/Del */}
                  <div data-no-drag="1" className="flex items-center gap-0.5 shrink-0">
                    <div className="hidden group-hover:flex items-center gap-0.5 mr-0.5">
                      <button
                        disabled={idx === 0}
                        onClick={(e) => {
                          e.stopPropagation();
                          dispatchCommand({ type: 'REORDER_TRACK', trackId: track.id, direction: 'up' });
                        }}
                        className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-25"
                        title="Move Track Up"
                      >
                        <ChevronUp className="w-3 h-3" />
                      </button>
                      <button
                        disabled={idx === activeProject.tracks.length - 1}
                        onClick={(e) => {
                          e.stopPropagation();
                          dispatchCommand({ type: 'REORDER_TRACK', trackId: track.id, direction: 'down' });
                        }}
                        className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-25"
                        title="Move Track Down"
                      >
                        <ChevronDown className="w-3 h-3" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          dispatchCommand({ type: 'DUPLICATE_TRACK', trackId: track.id, newTrackId: nextId('trk') });
                        }}
                        className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        title="Duplicate Track"
                      >
                        <Copy className="w-2.5 h-2.5" />
                      </button>
                      {activeProject.tracks.length > 1 && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            dispatchCommand({ type: 'DELETE_TRACK', trackId: track.id });
                          }}
                          className="p-0.5 rounded text-[var(--text-muted)] hover:text-red-400"
                          title="Delete Track"
                        >
                          <Trash2 className="w-2.5 h-2.5" />
                        </button>
                      )}
                    </div>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        dispatchCommand({ type: 'SET_TRACK_LOCK', trackId: track.id, locked: !track.locked });
                      }}
                      title={track.locked ? 'Unlock Track (Allow AI edits)' : 'Lock Track (Protect from AI)'}
                      className={`p-1 rounded transition-colors ${
                        track.locked
                          ? 'text-amber-400 bg-amber-500/15'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {track.locked ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5" />}
                    </button>
                    <button
                      onMouseDown={(e) => handleMixSwipeStart(e, track, 'mute')}
                      onMouseEnter={() => handleMixSwipeEnter(track, 'mute')}
                      onClick={(e) => e.stopPropagation()}
                      title="Mute (Click or swipe across tracks)"
                      className={`w-[17px] h-[17px] rounded text-[9px] font-mono-tabular font-semibold transition-colors ${
                        track.mute
                          ? 'bg-amber-500/20 text-amber-400 border border-amber-500/50'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      M
                    </button>
                    <button
                      onMouseDown={(e) => handleMixSwipeStart(e, track, 'solo')}
                      onMouseEnter={() => handleMixSwipeEnter(track, 'solo')}
                      onClick={(e) => e.stopPropagation()}
                      title="Solo (Click/swipe · Alt+Click: Exclusive Solo)"
                      className={`w-[17px] h-[17px] rounded text-[9px] font-mono-tabular font-semibold transition-colors ${
                        track.solo
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/50'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      S
                    </button>
                    <button
                      onMouseDown={(e) => handleMixSwipeStart(e, track, 'armed')}
                      onMouseEnter={() => handleMixSwipeEnter(track, 'armed')}
                      onClick={(e) => e.stopPropagation()}
                      title="Record Arm (Click or swipe across tracks)"
                      className={`w-[17px] h-[17px] rounded text-[9px] font-mono-tabular font-semibold transition-colors ${
                        track.armed
                          ? 'bg-red-500/20 text-red-400 border border-red-500/50'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      R
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleTrackAutomationExpanded(track.id);
                      }}
                      title="Toggle Automation Lane (A)"
                      className={`w-[17px] h-[17px] rounded text-[9px] font-mono-tabular font-semibold transition-colors ${
                        autoExpanded
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/50'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--accent)] hover:bg-[var(--accent-soft)]'
                      }`}
                    >
                      A
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelection({ trackId: track.id });
                        setBottomTab('fx_chain');
                      }}
                      title="Edit Instrument & FX Chain (e)"
                      className="w-[17px] h-[17px] rounded text-[9px] font-mono-tabular font-semibold transition-colors bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                    >
                      e
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pl-1.5">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelection({ trackId: track.id });
                      setBottomTab('fx_chain');
                    }}
                    title="Open Instrument & FX Chain"
                    className="text-[10.5px] text-[var(--text-secondary)] hover:text-[var(--accent)] truncate text-left flex-1 min-w-0"
                  >
                    {sound?.name ?? track.instrumentId}
                    {track.fxChain.length > 0 ? ` · ${track.fxChain.length} FX` : ''}
                  </button>

                  <div data-no-drag="1" className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <div
                      onMouseDown={(e) => {
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        const rect = e.currentTarget.getBoundingClientRect();
                        const before = structuredClone(useDawStore.getState().project);
                        const updateFromX = (clientX: number) => {
                          const r = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
                          const db = Math.round((-60 + r * 66) * 2) / 2;
                          dispatchTransientCommand({
                            type: 'SET_TRACK_MIX',
                            trackId: track.id,
                            patch: { volumeDb: Math.abs(db) < 0.4 ? 0 : db },
                          });
                        };
                        updateFromX(e.clientX);
                        const onMove = (ev: MouseEvent) => updateFromX(ev.clientX);
                        const onUp = () => {
                          window.removeEventListener('mousemove', onMove);
                          window.removeEventListener('mouseup', onUp);
                          commitUndoSnapshot(before);
                        };
                        window.addEventListener('mousemove', onMove);
                        window.addEventListener('mouseup', onUp);
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        dispatchCommand({ type: 'SET_TRACK_MIX', trackId: track.id, patch: { volumeDb: 0 } });
                      }}
                      title="Drag horizontally to adjust track volume · Double-click for 0.0 dB"
                      className="w-8 h-1.5 rounded-full studio-well overflow-hidden cursor-ew-resize relative hidden sm:block"
                    >
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${Math.round(volRatio * 100)}%`, backgroundColor: track.color }}
                      />
                    </div>
                    <ScrubNumber
                      value={track.volumeDb}
                      min={-60}
                      max={6}
                      step={0.5}
                      decimals={1}
                      suffix="dB"
                      className="text-[9.5px] text-[var(--text-muted)]"
                      onDragStart={() => {
                        infoSnapshotRef.current = structuredClone(useDawStore.getState().project);
                      }}
                      onChange={(volumeDb) =>
                        dispatchTransientCommand({ type: 'SET_TRACK_MIX', trackId: track.id, patch: { volumeDb } })
                      }
                      onCommit={() => {
                        if (infoSnapshotRef.current) {
                          commitUndoSnapshot(infoSnapshotRef.current);
                          infoSnapshotRef.current = null;
                        }
                      }}
                    />
                    <StudioMeter left={meter} orientation="horizontal" width={28} />
                  </div>
                </div>

                {/* Bottom Track Height Resize Handle */}
                <div
                  data-no-drag="1"
                  onMouseDown={handleTrackHeightResizeDown}
                  onClick={(e) => e.stopPropagation()}
                  title="Drag to resize track row height"
                  className="absolute bottom-0 left-0 right-0 h-1.5 cursor-ns-resize opacity-0 hover:opacity-100 bg-[var(--accent)]/40 transition-opacity"
                />
              </div>
              {autoExpanded && <AutomationLaneHeader track={track} />}
              </React.Fragment>
            );
          })}

          {/* Empty Area Drop Zone (Drop Sound to create Track + Clip) */}
          <div
            onDragOver={(e) => {
              const payload = getActiveDragPayload();
              if (payload?.kind === 'sound') {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
                if (!emptyDropActive) setEmptyDropActive(true);
              }
            }}
            onDragLeave={() => setEmptyDropActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              createTrackFromSoundDrop(e);
            }}
            className={`flex-1 min-h-[48px] flex items-center justify-center px-3 text-[10px] text-[var(--text-muted)] transition-colors ${
              emptyDropActive ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-t border-dashed border-[var(--accent)]' : ''
            }`}
          >
            {emptyDropActive ? 'Drop sound to create new track' : 'Drop Sound here for new track'}
          </div>
        </div>

        {/* Right Timeline Lanes */}
        <div
          ref={lanesScrollRef}
          data-cursor-tool-canvas="true"
          onScroll={syncScrollFromLanes}
          onMouseDown={startMiddleMousePan}
          onContextMenu={handleTimelineContextMenu}
          className={`flex-1 overflow-x-auto overflow-y-hidden relative bg-[var(--bg-app)] select-none ${timelineCursorClass}`}
        >
          <div ref={lanesContentRef} style={{ width: timelineRenderWidth }} className="relative min-h-full flex flex-col">
            <div className="absolute inset-0 pointer-events-none">
              {Array.from({ length: totalBars }).map((_, i) => (
                <div
                  key={i}
                  style={{
                    left: i * barWidth,
                    width: barWidth,
                    backgroundColor: Math.floor(i / 4) % 2 === 1 ? 'var(--grid-phrase-alt)' : 'transparent',
                  }}
                  className="absolute top-0 bottom-0 border-l border-[var(--grid-line)]"
                />
              ))}
            </div>

            {totalBars < MAX_TOTAL_BARS && (
              <div
                style={{ left: timelineWidth, width: TIMELINE_TAIL_W }}
                onMouseDown={(e) => e.stopPropagation()}
                className="absolute top-0 bottom-0 border-l border-dashed border-[var(--border-strong)] bg-[var(--bg-elevated)]/20 flex items-center justify-center z-10"
              >
                <button
                  type="button"
                  onClick={() =>
                    dispatchCommand({
                      type: 'RESIZE_PROJECT',
                      totalBars: Math.min(MAX_TOTAL_BARS, totalBars + 16),
                    })
                  }
                  title="Append 16 Bars to Arrangement"
                  className="px-2 py-1 rounded text-[10px] font-medium bg-[var(--bg-elevated)]/90 hover:bg-[var(--accent-soft)] text-[var(--text-secondary)] hover:text-[var(--accent)] border border-[var(--border-subtle)] shadow-sm transition-colors"
                >
                  +16 Bars
                </button>
              </div>
            )}

            {activeProject.tracks.length === 0 && (
              <div className="p-8 flex items-center justify-start">
                <div className="max-w-md rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-panel)]/75 p-5 space-y-2.5">
                  <div className="text-[13px] font-semibold text-[var(--text-primary)]">
                    空白工程画布
                  </div>
                  <p className="text-[11.5px] text-[var(--text-secondary)] leading-relaxed">
                    当前工程还没有音轨。你可以在右侧 AI 对话框描述想创作的曲风、情绪、BPM 与乐器，或者点击左侧 <span className="font-mono-tabular text-[var(--text-primary)]">+ Add Track</span> 手动添加分轨。
                  </p>
                </div>
              </div>
            )}

            {activeProject.tracks.map((track) => {
              const trackClips = activeProject.clips.filter((c) => c.trackId === track.id);
              const isDrawTrack = drawPreview?.trackId === track.id;
              const autoExpanded = automationExpandedTrackIds.includes(track.id);
              return (
                <React.Fragment key={track.id}>
                <div
                  style={{ height: trackHeight }}
                  onMouseDown={(e) => handleLaneMouseDown(e, track)}
                  onDragOver={(e) => {
                    const payload = getActiveDragPayload();
                    if (payload && (payload.kind === 'sound' || payload.kind === 'fx' || payload.kind === 'fx_chain')) {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'copy';
                    }
                  }}
                  onDrop={(e) => {
                    const payload = getDragPayload(e.dataTransfer);
                    if (payload && (payload.kind === 'sound' || payload.kind === 'fx' || payload.kind === 'fx_chain')) {
                      e.preventDefault();
                      const idx = activeProject.tracks.findIndex((t) => t.id === track.id);
                      applyDropPayloadToTrack(e, track.id, idx);
                    }
                  }}
                  onDoubleClick={(e) => {
                    if (activeTool === 'range') {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const bar = Math.max(1, Math.min(totalBars, Math.floor((e.clientX - rect.left) / barWidth) + 1));
                      const nextRange: [number, number] = selection.barRange
                        ? [
                            Math.max(1, Math.min(selection.barRange[0], selection.barRange[1])),
                            Math.min(totalBars, Math.max(selection.barRange[0], selection.barRange[1])),
                          ]
                        : [bar, bar];
                      dispatchCommand({ type: 'SET_LOOP', enabled: true, range: nextRange });
                      showCursorHud({
                        kind: 'action',
                        toolId: 'range',
                        label: `Loop Bars ${nextRange[0]}–${nextRange[1]}`,
                        shortcut: (toolShortcuts.range ?? '2').toUpperCase(),
                        color: CUBASE_TOOL_META.range.color,
                      });
                      return;
                    }
                    if (activeTool !== 'select') return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const bar = Math.max(1, Math.floor((e.clientX - rect.left) / barWidth) + 1);
                    dispatchCommand({
                      type: 'CREATE_CLIP',
                      clip: {
                        id: nextId('clip'),
                        trackId: track.id,
                        name: `${track.name} Clip`,
                        startBar: bar,
                        lengthBars: 4,
                      },
                    });
                  }}
                  className="border-b border-[var(--border-subtle)] relative"
                >
                  {trackClips.map((clip) => {
                    const isSelected = selectedClipIds.includes(clip.id) || selection.clipId === clip.id;
                    const diffEntry = pendingDiff?.noteDiffs[clip.id];
                    const clipLeft = (clip.startBar - 1) * barWidth + 1;
                    const clipW = clip.lengthBars * barWidth - 2;
                    const totalClipBeats = clip.lengthBars * beatsPerBar;
                    const svgH = Math.max(18, trackHeight - 28);

                    const pitches = clip.notes.map((n) => n.pitch);
                    const minP = pitches.length ? Math.min(...pitches) - 2 : 48;
                    const maxP = pitches.length ? Math.max(...pitches) + 2 : 72;
                    const spanP = Math.max(12, maxP - minP);
                    const showSplitLine =
                      activeTool === 'split' &&
                      splitHover?.clipId === clip.id &&
                      splitHover.splitBar > clip.startBar &&
                      splitHover.splitBar < clip.startBar + clip.lengthBars;

                    return (
                      <div
                        key={clip.id}
                        onMouseDown={(e) => handleClipMouseDown(e, clip, 'move')}
                        onContextMenu={(e) => handleTimelineContextMenu(e, clip.id)}
                        onMouseMove={(e) => {
                          if (activeTool !== 'split') return;
                          const splitBar = getSplitBarAtClientX(e.clientX, e.ctrlKey || e.metaKey);
                          if (
                            splitBar !== null &&
                            splitBar > clip.startBar &&
                            splitBar < clip.startBar + clip.lengthBars
                          ) {
                            if (splitHover?.clipId !== clip.id || splitHover.splitBar !== splitBar) {
                              setSplitHover({ clipId: clip.id, splitBar });
                            }
                          } else if (splitHover?.clipId === clip.id) {
                            setSplitHover(null);
                          }
                        }}
                        onMouseLeave={() => {
                          if (splitHover?.clipId === clip.id) setSplitHover(null);
                        }}
                        onDoubleClick={(e) => {
                          if (activeTool !== 'select') return;
                          e.stopPropagation();
                          setSelection({ trackId: track.id, clipId: clip.id });
                          setBottomTab('piano_roll');
                          setActivePane('piano_roll');
                        }}
                        style={{
                          left: clipLeft,
                          width: clipW,
                          borderColor: isSelected ? track.color : 'var(--border-strong)',
                        }}
                        className={`group/clip absolute top-1.5 bottom-1.5 rounded-md border overflow-hidden transition-opacity ${clipCursorClass} ${
                          clip.muted ? 'opacity-45' : 'opacity-100'
                        } ${
                          isSelected
                            ? 'bg-[var(--bg-active)] shadow-sm'
                            : 'bg-[var(--bg-elevated)]/90 hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <div
                          onDoubleClick={(e) => {
                            if (activeTool !== 'select') return;
                            e.stopPropagation();
                            setRenamingClipId(clip.id);
                            setClipRenameDraft(clip.name);
                          }}
                          className="h-4 px-1.5 flex items-center justify-between text-[10px] font-medium"
                          style={{ backgroundColor: `${track.color}28` }}
                        >
                          {renamingClipId === clip.id ? (
                            <input
                              autoFocus
                              value={clipRenameDraft}
                              onClick={(e) => e.stopPropagation()}
                              onMouseDown={(e) => e.stopPropagation()}
                              onChange={(e) => setClipRenameDraft(e.target.value)}
                              onBlur={() => {
                                if (clipRenameDraft.trim()) {
                                  dispatchCommand({
                                    type: 'MOVE_RESIZE_CLIP',
                                    clipId: clip.id,
                                    name: clipRenameDraft.trim(),
                                  });
                                }
                                setRenamingClipId(null);
                              }}
                              onKeyDown={(e) => {
                                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                                if (e.key === 'Escape') setRenamingClipId(null);
                              }}
                              className="w-full px-1 bg-[var(--bg-input)] text-[9.5px] text-[var(--text-primary)] outline-none rounded"
                            />
                          ) : (
                            <span className="truncate text-[var(--text-primary)]">
                              {clip.muted ? `[M] ${clip.name}` : clip.name}
                            </span>
                          )}
                          <div className="flex items-center gap-1 shrink-0">
                            {clip.loopLengthBars && clip.loopLengthBars > 0 && clip.loopLengthBars < clip.lengthBars && (
                              <span className="font-mono-tabular text-[8.5px] px-1 rounded bg-[var(--bg-panel)]/70 text-[var(--text-secondary)]">
                                ↻{clip.loopLengthBars}bar
                              </span>
                            )}
                            {clip.transposeSemitones !== undefined && clip.transposeSemitones !== 0 && (
                              <span className="font-mono-tabular text-[8.5px] px-1 rounded bg-[var(--bg-panel)]/70 text-[var(--accent)]">
                                {clip.transposeSemitones > 0 ? `+${clip.transposeSemitones}` : clip.transposeSemitones}st
                              </span>
                            )}
                            {diffEntry && (
                              <span className="font-mono-tabular text-[9px] px-1 rounded bg-emerald-500/20 text-emerald-400">
                                +{diffEntry.added.length}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Pattern Loop Repeat Dividers */}
                        {clip.loopLengthBars &&
                          clip.loopLengthBars > 0 &&
                          clip.loopLengthBars < clip.lengthBars &&
                          Array.from({
                            length: Math.floor((clip.lengthBars - 0.001) / clip.loopLengthBars),
                          }).map((_, loopIdx) => (
                            <div
                              key={loopIdx}
                              style={{ left: (loopIdx + 1) * clip.loopLengthBars! * barWidth }}
                              className="absolute top-4 bottom-0 w-px border-l border-dashed border-[var(--text-muted)]/55 pointer-events-none z-10"
                            />
                          ))}

                        <svg
                          viewBox="0 0 100 32"
                          preserveAspectRatio="none"
                          style={{ height: svgH }}
                          className="w-full block px-1 py-0.5 pointer-events-none"
                        >
                          {clip.notes
                            .filter((note) => note.startBeat >= 0 && note.startBeat < totalClipBeats)
                            .map((note) => {
                              const x = (note.startBeat / totalClipBeats) * 100;
                              const w = Math.max(1.2, (note.durationBeats / totalClipBeats) * 100);
                              const y = ((maxP - note.pitch) / spanP) * 28 + 1;
                              return (
                                <rect
                                  key={note.id}
                                  x={x}
                                  y={y}
                                  width={w}
                                  height={2.4}
                                  rx={0.6}
                                  fill={track.color}
                                  opacity={0.82}
                                />
                              );
                            })}
                        </svg>

                        {/* Split Tool Cut Line */}
                        {showSplitLine && (
                          <div
                            style={{ left: (splitHover.splitBar - clip.startBar) * barWidth - 1 }}
                            className="absolute top-0 bottom-0 w-[2px] bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.8)] pointer-events-none z-20"
                          >
                            <div className="absolute -top-0.5 -left-1.5 px-0.5 rounded bg-amber-400 text-black text-[8px] font-mono-tabular leading-tight">
                              <Scissors className="w-2.5 h-2.5" />
                            </div>
                          </div>
                        )}

                        {/* Left-Edge & Right-Edge Resize Handles (Select tool) */}
                        {activeTool === 'select' && (
                          <>
                            <div
                              onMouseDown={(e) => handleClipMouseDown(e, clip, 'resize-left')}
                              onDoubleClick={(e) => e.stopPropagation()}
                              className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize opacity-0 group-hover/clip:opacity-100 bg-[var(--accent)]/40 transition-opacity z-10"
                              title="Drag left edge to trim clip start"
                            />
                            <div
                              onMouseDown={(e) => handleClipMouseDown(e, clip, 'resize-right')}
                              onDoubleClick={(e) => e.stopPropagation()}
                              className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize opacity-0 group-hover/clip:opacity-100 bg-[var(--accent)]/40 transition-opacity z-10"
                              title="Drag right edge to resize clip length"
                            />
                          </>
                        )}
                      </div>
                    );
                  })}

                  {/* Draw Tool Preview Clip */}
                  {isDrawTrack && drawPreview && (
                    <div
                      style={{
                        left: (drawPreview.startBar - 1) * barWidth + 1,
                        width: drawPreview.lengthBars * barWidth - 2,
                        borderColor: track.color,
                        backgroundColor: `${track.color}30`,
                      }}
                      className="absolute top-1.5 bottom-1.5 rounded-md border-2 border-dashed pointer-events-none z-20 flex items-center px-2"
                    >
                      <span className="text-[10px] font-mono-tabular text-[var(--text-primary)]">
                        Bar {drawPreview.startBar} · {drawPreview.lengthBars} bar
                      </span>
                    </div>
                  )}
                </div>
                {autoExpanded && (
                  <AutomationLaneCanvas
                    track={track}
                    barWidth={barWidth}
                    totalBars={totalBars}
                    timelineRenderWidth={timelineRenderWidth}
                  />
                )}
                </React.Fragment>
              );
            })}

            {/* Empty Timeline Drop Zone for New Sound Track */}
            <div
              onDragOver={(e) => {
                const payload = getActiveDragPayload();
                if (payload?.kind === 'sound') {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'copy';
                  if (!emptyDropActive) setEmptyDropActive(true);
                }
              }}
              onDragLeave={() => setEmptyDropActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                createTrackFromSoundDrop(e);
              }}
              className={`flex-1 min-h-[48px] transition-colors ${
                emptyDropActive ? 'bg-[var(--accent-soft)]/50 border-t border-dashed border-[var(--accent)]' : ''
              }`}
            />

            {/* Range Tool Vertical Time Selection Overlay */}
            {activeRangeOverlay && (
              <div
                style={{
                  left: (activeRangeOverlay.startBar - 1) * barWidth,
                  width: (activeRangeOverlay.endBar - activeRangeOverlay.startBar + 1) * barWidth,
                }}
                className={`absolute top-0 bottom-0 border-x pointer-events-none z-[25] ${
                  rangePreview
                    ? 'border-sky-400 bg-sky-400/20'
                    : 'border-sky-400/75 bg-sky-400/12'
                }`}
              >
                <div className="sticky top-1 inline-flex items-center gap-1 ml-1 px-1.5 py-0.5 rounded bg-sky-500/85 text-white text-[9.5px] font-mono-tabular shadow-sm">
                  <span>
                    {activeRangeOverlay.startBar === activeRangeOverlay.endBar
                      ? `Bar ${activeRangeOverlay.startBar}`
                      : `Bars ${activeRangeOverlay.startBar}–${activeRangeOverlay.endBar}`}
                  </span>
                </div>
              </div>
            )}

            {/* Marquee Selection Overlay */}
            {marquee && (
              <div
                style={{
                  left: marquee.x1,
                  top: marquee.y1,
                  width: Math.max(1, marquee.x2 - marquee.x1),
                  height: Math.max(1, marquee.y2 - marquee.y1),
                }}
                className="absolute border border-[var(--accent)] bg-[var(--accent)]/15 rounded-[2px] pointer-events-none z-30"
              />
            )}

            <div
              style={{ left: playheadX }}
              className="absolute top-0 bottom-0 w-[1.5px] bg-[var(--accent)] pointer-events-none z-20"
            />
          </div>
        </div>
      </div>

      {/* Right-Click Floating Cubase Tool Box (+ Clip Actions when right-clicking a Clip) */}
      {toolBoxPos &&
        createPortal(
          <div
            ref={toolBoxRef}
            onMouseDown={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
            style={{
              left: toolBoxPos.x,
              top: toolBoxPos.y,
              boxShadow: 'var(--shadow-popover)',
            }}
            className="fixed z-50 w-[192px] rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)]/95 backdrop-blur-md py-1.5"
          >
            <div className="px-2.5 pb-1 mb-1 border-b border-[var(--border-subtle)] flex items-center justify-between text-[9.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <span>Cubase Tool Box</span>
              <span className="font-mono-tabular">Esc</span>
            </div>
            {ARRANGEMENT_TOOLS.map(({ id, label, Icon }) => {
              const active = activeTool === id;
              const boundKey = (toolShortcuts[id] ?? CUBASE_TOOL_META[id].defaultKey).toUpperCase();
              return (
                <button
                  key={id}
                  onClick={() => {
                    setActiveTool(id);
                    setToolBoxPos(null);
                  }}
                  className={`w-full px-2.5 py-1 flex items-center justify-between text-[11px] transition-colors ${
                    active
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                      : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </span>
                  <span className="px-1 rounded text-[9.5px] font-mono-tabular bg-[var(--bg-elevated)] text-[var(--text-muted)] border border-[var(--border-subtle)]">
                    {boundKey}
                  </span>
                </button>
              );
            })}

            {toolBoxPos.clipId &&
              (() => {
                const ctxClip = activeProject.clips.find((c) => c.id === toolBoxPos.clipId);
                if (!ctxClip) return null;
                return (
                  <div className="mt-1 pt-1 border-t border-[var(--border-subtle)]">
                    <div className="px-2.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)] truncate">
                      Clip: {ctxClip.name}
                    </div>
                    <button
                      onClick={() => {
                        setSelection({ trackId: ctxClip.trackId, clipId: ctxClip.id });
                        setBottomTab('piano_roll');
                        setActivePane('piano_roll');
                        setToolBoxPos(null);
                      }}
                      className="w-full px-2.5 py-1 flex items-center justify-between text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      <span>Edit in Key Editor</span>
                      <span className="text-[9.5px] font-mono-tabular text-[var(--text-muted)]">Enter</span>
                    </button>
                    <button
                      onClick={() => {
                        const splitAtPlayhead = Math.round(playheadBeat / beatsPerBar) + 1;
                        const splitBar =
                          splitAtPlayhead > ctxClip.startBar &&
                          splitAtPlayhead < ctxClip.startBar + ctxClip.lengthBars
                            ? splitAtPlayhead
                            : ctxClip.startBar + Math.max(1, Math.floor(ctxClip.lengthBars / 2));
                        if (splitBar < ctxClip.startBar + ctxClip.lengthBars) {
                          dispatchCommand({
                            type: 'SPLIT_CLIP',
                            clipId: ctxClip.id,
                            splitBar,
                            rightClipId: nextId('clip'),
                          });
                        }
                        setToolBoxPos(null);
                      }}
                      disabled={ctxClip.lengthBars < 2}
                      className="w-full px-2.5 py-1 flex items-center justify-between text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-35"
                    >
                      <span>Split at Playhead</span>
                      <span className="text-[9.5px] font-mono-tabular text-[var(--text-muted)]">Alt+X</span>
                    </button>
                    <button
                      onClick={() => {
                        dispatchCommand({
                          type: 'DUPLICATE_CLIP',
                          clipId: ctxClip.id,
                          newClipId: nextId('clip'),
                        });
                        setToolBoxPos(null);
                      }}
                      className="w-full px-2.5 py-1 flex items-center justify-between text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      <span>Duplicate Clip</span>
                      <span className="text-[9.5px] font-mono-tabular text-[var(--text-muted)]">Ctrl+D</span>
                    </button>
                    <button
                      onClick={() => {
                        dispatchCommand({
                          type: 'MOVE_RESIZE_CLIP',
                          clipId: ctxClip.id,
                          muted: !ctxClip.muted,
                        });
                        setToolBoxPos(null);
                      }}
                      className="w-full px-2.5 py-1 text-left text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      {ctxClip.muted ? 'Unmute Clip' : 'Mute Clip'}
                    </button>
                    <button
                      onClick={() => {
                        dispatchCommand({ type: 'DELETE_CLIP', clipId: ctxClip.id });
                        setToolBoxPos(null);
                      }}
                      className="w-full px-2.5 py-1 flex items-center justify-between text-[11px] text-red-400 hover:bg-red-500/15"
                    >
                      <span>Delete Clip</span>
                      <span className="text-[9.5px] font-mono-tabular">Del</span>
                    </button>
                  </div>
                );
              })()}
          </div>,
          document.body,
        )}

      {/* Track Header Right-Click Context Menu */}
      {trackContextMenu &&
        (() => {
          const ctxTrack = activeProject.tracks.find((t) => t.id === trackContextMenu.trackId);
          if (!ctxTrack) return null;
          return createPortal(
            <div
              ref={trackMenuRef}
              onMouseDown={(e) => e.stopPropagation()}
              onContextMenu={(e) => e.preventDefault()}
              style={{
                left: trackContextMenu.x,
                top: trackContextMenu.y,
                boxShadow: 'var(--shadow-popover)',
              }}
              className="fixed z-50 w-[204px] rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)]/95 backdrop-blur-md py-1.5"
            >
              <div className="px-2.5 pb-1.5 mb-1 border-b border-[var(--border-subtle)]">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-primary)] truncate">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: ctxTrack.color }} />
                  <span className="truncate">{ctxTrack.name}</span>
                </div>
                <div className="mt-1.5 flex items-center gap-1">
                  {TRACK_COLORS.map((col) => (
                    <button
                      key={col}
                      type="button"
                      onClick={() => {
                        dispatchCommand({ type: 'SET_TRACK_COLOR', trackId: ctxTrack.id, color: col });
                      }}
                      title={`Set track color ${col}`}
                      className={`w-4 h-4 rounded-full border transition-transform hover:scale-110 ${
                        ctxTrack.color === col ? 'border-white ring-1 ring-[var(--accent)]' : 'border-black/30'
                      }`}
                      style={{ backgroundColor: col }}
                    />
                  ))}
                </div>
              </div>

              <button
                onClick={() => {
                  setRenamingTrackId(ctxTrack.id);
                  setRenameDraft(ctxTrack.name);
                  setTrackContextMenu(null);
                }}
                className="w-full px-2.5 py-1 text-left text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                Rename Track
              </button>
              <button
                onClick={() => {
                  const startBar = Math.max(1, Math.min(totalBars, playheadBar));
                  dispatchCommand({
                    type: 'CREATE_CLIP',
                    clip: {
                      id: nextId('clip'),
                      trackId: ctxTrack.id,
                      name: `${ctxTrack.name} Clip`,
                      startBar,
                      lengthBars: 4,
                    },
                  });
                  setTrackContextMenu(null);
                }}
                className="w-full px-2.5 py-1 text-left text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                Create 4-Bar Clip at Playhead
              </button>
              <button
                onClick={() => {
                  dispatchCommand({ type: 'DUPLICATE_TRACK', trackId: ctxTrack.id, newTrackId: nextId('trk') });
                  setTrackContextMenu(null);
                }}
                className="w-full px-2.5 py-1 text-left text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                Duplicate Track
              </button>
              <button
                onClick={() => {
                  setSelection({ trackId: ctxTrack.id });
                  setBottomTab('fx_chain');
                  setTrackContextMenu(null);
                }}
                className="w-full px-2.5 py-1 flex items-center justify-between text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                <span className="flex items-center gap-1.5">
                  <Sliders className="w-3 h-3 text-[var(--accent)]" />
                  <span>Open Instrument &amp; FX</span>
                </span>
                <span className="text-[9.5px] font-mono-tabular text-[var(--text-muted)]">E</span>
              </button>
              <button
                onClick={() => {
                  exclusiveSoloTrack(ctxTrack.id);
                  setTrackContextMenu(null);
                }}
                className="w-full px-2.5 py-1 flex items-center justify-between text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                <span>Exclusive Solo</span>
                <span className="text-[9.5px] font-mono-tabular text-[var(--text-muted)]">Shift+S</span>
              </button>
              <button
                onClick={() => {
                  dispatchCommand({ type: 'SET_TRACK_LOCK', trackId: ctxTrack.id, locked: !ctxTrack.locked });
                  setTrackContextMenu(null);
                }}
                className="w-full px-2.5 py-1 text-left text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                {ctxTrack.locked ? 'Unlock Track (Allow AI)' : 'Lock Track (AI Guard)'}
              </button>
              {activeProject.tracks.length > 1 && (
                <button
                  onClick={() => {
                    dispatchCommand({ type: 'DELETE_TRACK', trackId: ctxTrack.id });
                    setTrackContextMenu(null);
                  }}
                  className="w-full px-2.5 py-1 text-left text-[11px] text-red-400 hover:bg-red-500/15 mt-0.5 border-t border-[var(--border-subtle)]"
                >
                  Delete Track
                </button>
              )}
            </div>,
            document.body,
          );
        })()}
    </section>
  );
};
