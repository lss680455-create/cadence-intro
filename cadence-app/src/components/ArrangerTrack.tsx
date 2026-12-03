import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Lock,
  Plus,
  Sparkles,
  Trash2,
  Unlock,
  Wand2,
  X,
} from 'lucide-react';
import { nextId } from '../data/demoProject';
import { useDawStore } from '../store/useDawStore';
import type {
  ArrangerSection,
  Project,
  SectionType,
  TransitionType,
} from '../types/daw';
import { StudioSelect } from './ui/StudioSelect';

interface ArrangerTrackProps {
  headerWidth: number;
  barWidth: number;
  totalBars: number;
  timelineRenderWidth: number;
  playheadX: number;
  scrollRef: React.RefObject<HTMLDivElement | null>;
}

const SECTION_TYPES: SectionType[] = [
  'Intro',
  'Verse',
  'Pre-Chorus',
  'Build-up',
  'Chorus',
  'Drop',
  'Breakdown',
  'Bridge',
  'Outro',
  'Custom',
];

const TRANSITION_LABELS: Array<{ value: TransitionType; label: string }> = [
  { value: 'none', label: 'None (Clean Cut)' },
  { value: 'drum_fill', label: 'Drum Fill (1 Bar)' },
  { value: 'sub_drop', label: 'Sub Drop' },
  { value: 'riser_sweep', label: 'White-Noise Riser' },
  { value: 'filter_open', label: 'Filter Sweep Open' },
  { value: 'offbeat_pause', label: 'Offbeat Pause' },
  { value: 'drum_fill_and_sub_drop', label: 'Drum Fill + Sub Drop' },
];

const SECTION_TEMPLATES: Record<
  string,
  Array<{ type: SectionType; label: string; lengthBars: number; energy: number[]; transition: TransitionType }>
> = {
  pop_ababcb: [
    { type: 'Intro', label: 'Intro', lengthBars: 4, energy: [0.25, 0.35, 0.45], transition: 'drum_fill' },
    { type: 'Verse', label: 'Verse 1', lengthBars: 8, energy: [0.45, 0.55, 0.62], transition: 'filter_open' },
    { type: 'Chorus', label: 'Chorus 1', lengthBars: 8, energy: [0.85, 0.92, 0.88], transition: 'sub_drop' },
    { type: 'Verse', label: 'Verse 2', lengthBars: 8, energy: [0.5, 0.6, 0.68], transition: 'drum_fill' },
    { type: 'Chorus', label: 'Chorus 2', lengthBars: 8, energy: [0.88, 0.95, 0.9], transition: 'riser_sweep' },
    { type: 'Outro', label: 'Outro', lengthBars: 4, energy: [0.55, 0.35, 0.18], transition: 'none' },
  ],
  lofi_32: [
    { type: 'Intro', label: 'Tape Intro', lengthBars: 4, energy: [0.3, 0.38, 0.44], transition: 'offbeat_pause' },
    { type: 'Verse', label: 'A Pocket', lengthBars: 8, energy: [0.52, 0.58, 0.62], transition: 'drum_fill' },
    { type: 'Breakdown', label: 'Rhodes Break', lengthBars: 8, energy: [0.4, 0.45, 0.58], transition: 'filter_open' },
    { type: 'Chorus', label: 'B Lift', lengthBars: 8, energy: [0.74, 0.8, 0.72], transition: 'none' },
    { type: 'Outro', label: 'Fade', lengthBars: 4, energy: [0.45, 0.3, 0.15], transition: 'none' },
  ],
  edm_drop: [
    { type: 'Intro', label: 'Intro', lengthBars: 4, energy: [0.3, 0.4, 0.5], transition: 'filter_open' },
    { type: 'Build-up', label: 'Build-up', lengthBars: 4, energy: [0.55, 0.78, 0.96], transition: 'riser_sweep' },
    { type: 'Drop', label: 'Drop', lengthBars: 8, energy: [0.95, 1.0, 0.92], transition: 'sub_drop' },
    { type: 'Breakdown', label: 'Breakdown', lengthBars: 4, energy: [0.32, 0.38, 0.45], transition: 'drum_fill_and_sub_drop' },
  ],
};

function getSectionAccent(type: SectionType): string {
  switch (type) {
    case 'Intro':
    case 'Outro':
      return '#64748b';
    case 'Verse':
      return '#3b82f6';
    case 'Pre-Chorus':
      return '#06b6d4';
    case 'Build-up':
      return '#f59e0b';
    case 'Chorus':
      return '#8b5cf6';
    case 'Drop':
      return '#ec4899';
    case 'Breakdown':
      return '#14b8a6';
    case 'Bridge':
      return '#6366f1';
    default:
      return '#38bdf8';
  }
}

export const ArrangerTrack: React.FC<ArrangerTrackProps> = ({
  headerWidth,
  barWidth,
  totalBars,
  timelineRenderWidth,
  playheadX,
  scrollRef,
}) => {
  const sections = useDawStore((s) => s.project.sections ?? []);
  const tracks = useDawStore((s) => s.project.tracks);
  const arrangerTrackVisible = useDawStore((s) => s.arrangerTrackVisible);
  const activePreviewTake = useDawStore((s) => s.activePreviewTake);
  const agentRunning = useDawStore((s) => s.agentRunning);

  const setArrangerTrackVisible = useDawStore((s) => s.setArrangerTrackVisible);
  const dispatchCommand = useDawStore((s) => s.dispatchCommand);
  const dispatchTransientCommand = useDawStore((s) => s.dispatchTransientCommand);
  const commitUndoSnapshot = useDawStore((s) => s.commitUndoSnapshot);
  const previewSectionTake = useDawStore((s) => s.previewSectionTake);
  const applySectionTake = useDawStore((s) => s.applySectionTake);
  const generateSectionTakesAction = useDawStore((s) => s.generateSectionTakesAction);
  const sendAgentPrompt = useDawStore((s) => s.sendAgentPrompt);

  const [blockCard, setBlockCard] = useState<{ sectionId: string; x: number; y: number } | null>(null);
  const [transitionMenu, setTransitionMenu] = useState<{ sectionId: string; x: number; y: number } | null>(null);
  const [templateMenuPos, setTemplateMenuPos] = useState<{ x: number; y: number } | null>(null);

  const blockCardRef = useRef<HTMLDivElement>(null);
  const transitionMenuRef = useRef<HTMLDivElement>(null);
  const templateMenuRef = useRef<HTMLDivElement>(null);
  const templateBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!blockCard && !transitionMenu && !templateMenuPos) return;
    const onMouseDown = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (blockCard && blockCardRef.current && !blockCardRef.current.contains(target)) {
        // Ignore clicks inside Portal StudioSelect dropdowns
        if (!(target as HTMLElement)?.closest?.('[data-studio-select-menu]')) {
          setBlockCard(null);
        }
      }
      if (transitionMenu && transitionMenuRef.current && !transitionMenuRef.current.contains(target)) {
        setTransitionMenu(null);
      }
      if (
        templateMenuPos &&
        templateMenuRef.current &&
        !templateMenuRef.current.contains(target) &&
        !templateBtnRef.current?.contains(target)
      ) {
        setTemplateMenuPos(null);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.isComposing || ev.keyCode === 229) return;
      if (ev.key === 'Escape') {
        setBlockCard(null);
        setTransitionMenu(null);
        setTemplateMenuPos(null);
      }
    };
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [blockCard, transitionMenu, templateMenuPos]);

  const applyTemplate = (templateKey: string) => {
    const items = SECTION_TEMPLATES[templateKey];
    if (!items) return;
    const before: Project = structuredClone(useDawStore.getState().project);
    const trackIds = tracks.map((t) => t.id);
    // Remove unlocked sections and append template cleanly
    const lockedSections = sections.filter((s) => s.status === 'locked');
    for (const sec of sections) {
      if (sec.status !== 'locked') {
        dispatchTransientCommand({ type: 'DELETE_SECTION', sectionId: sec.id, syncMarkers: false });
      }
    }
    let cursorBar = lockedSections.length > 0
      ? Math.max(...lockedSections.map((s) => s.startBar + s.lengthBars))
      : 1;
    for (const item of items) {
      const sec: ArrangerSection = {
        id: nextId('sec'),
        type: item.type,
        label: item.label,
        startBar: cursorBar,
        lengthBars: item.lengthBars,
        status: 'placeholder',
        energyCurve: item.energy,
        activeTrackIds: trackIds,
        prompt: `${item.label} arrangement`,
        transitionOut: { type: item.transition, lengthBars: 1 },
        takes: [],
        activeTakeId: null,
      };
      dispatchTransientCommand({ type: 'CREATE_SECTION', section: sec, syncMarkers: false });
      cursorBar += item.lengthBars;
    }
    dispatchTransientCommand({ type: 'SYNC_MARKERS_FROM_SECTIONS' });
    commitUndoSnapshot(before);
    setTemplateMenuPos(null);
  };

  const growAdjacentSection = (anchor: ArrangerSection, direction: 'prev' | 'next') => {
    const sorted = sections.slice().sort((a, b) => a.startBar - b.startBar);
    const idx = sorted.findIndex((s) => s.id === anchor.id);
    if (direction === 'next') {
      const nextStart = anchor.startBar + anchor.lengthBars;
      const nextType: SectionType =
        anchor.type === 'Intro'
          ? 'Verse'
          : anchor.type === 'Verse'
            ? 'Chorus'
            : anchor.type === 'Build-up'
              ? 'Drop'
              : anchor.type === 'Chorus'
                ? 'Bridge'
                : 'Outro';
      const newSec: ArrangerSection = {
        id: nextId('sec'),
        type: nextType,
        label: nextType,
        startBar: nextStart,
        lengthBars: 4,
        status: 'placeholder',
        energyCurve:
          nextType === 'Chorus' || nextType === 'Drop' ? [0.8, 0.9, 0.85] : [0.5, 0.55, 0.6],
        activeTrackIds: tracks.map((t) => t.id),
        prompt: `Continue seamlessly from ${anchor.label}`,
        transitionOut: { type: 'none', lengthBars: 1 },
        takes: [],
        activeTakeId: null,
      };
      dispatchCommand({ type: 'CREATE_SECTION', section: newSec, syncMarkers: true });
      generateSectionTakesAction(newSec.id, newSec.prompt);
      return;
    }

    // Prepend before anchor
    const prevEnd = idx > 0 ? sorted[idx - 1].startBar + sorted[idx - 1].lengthBars : 1;
    const avail = anchor.startBar - prevEnd;
    if (avail >= 2) {
      const len = Math.min(4, avail);
      const prevType: SectionType = anchor.type === 'Chorus' ? 'Build-up' : 'Intro';
      const newSec: ArrangerSection = {
        id: nextId('sec'),
        type: prevType,
        label: prevType,
        startBar: anchor.startBar - len,
        lengthBars: len,
        status: 'placeholder',
        energyCurve: [0.3, 0.5, 0.72],
        activeTrackIds: tracks.map((t) => t.id),
        prompt: `Lead smoothly into ${anchor.label}`,
        transitionOut: { type: 'drum_fill', lengthBars: 1 },
        takes: [],
        activeTakeId: null,
      };
      dispatchCommand({ type: 'CREATE_SECTION', section: newSec, syncMarkers: true });
      generateSectionTakesAction(newSec.id, newSec.prompt);
      return;
    }

    // Shift unlocked blocks right by 4 bars to make room for Intro/Build-up
    const before: Project = structuredClone(useDawStore.getState().project);
    const shift = 4;
    for (let i = sorted.length - 1; i >= idx; i -= 1) {
      const s = sorted[i];
      if (s.status !== 'locked') {
        dispatchTransientCommand({
          type: 'UPDATE_SECTION',
          sectionId: s.id,
          patch: { startBar: s.startBar + shift },
        });
      }
    }
    const newSec: ArrangerSection = {
      id: nextId('sec'),
      type: anchor.type === 'Chorus' ? 'Build-up' : 'Intro',
      label: anchor.type === 'Chorus' ? 'Build-up' : 'Intro',
      startBar: anchor.startBar,
      lengthBars: shift,
      status: 'placeholder',
      energyCurve: [0.3, 0.55, 0.78],
      activeTrackIds: tracks.map((t) => t.id),
      prompt: `Pre-roll leading into ${anchor.label}`,
      transitionOut: { type: 'riser_sweep', lengthBars: 1 },
      takes: [],
      activeTakeId: null,
    };
    dispatchTransientCommand({ type: 'CREATE_SECTION', section: newSec, syncMarkers: true });
    commitUndoSnapshot(before);
    generateSectionTakesAction(newSec.id, newSec.prompt);
  };

  const handleBlockMoveOrResize = (
    e: React.MouseEvent,
    sec: ArrangerSection,
    mode: 'move' | 'resize',
  ) => {
    if (e.button !== 0 || sec.status === 'locked') return;
    e.stopPropagation();
    const startX = e.clientX;
    const origStart = sec.startBar;
    const origLen = sec.lengthBars;
    const before: Project = structuredClone(useDawStore.getState().project);
    let moved = false;

    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startX;
      if (Math.abs(dx) < 4 && !moved) return;
      moved = true;
      const deltaBars = Math.round(dx / barWidth);
      if (mode === 'move') {
        const nextStart = Math.max(1, Math.min(totalBars, origStart + deltaBars));
        dispatchTransientCommand({
          type: 'UPDATE_SECTION',
          sectionId: sec.id,
          patch: { startBar: nextStart },
        });
      } else {
        const nextLen = Math.max(1, Math.min(totalBars - origStart + 1, origLen + deltaBars));
        dispatchTransientCommand({
          type: 'UPDATE_SECTION',
          sectionId: sec.id,
          patch: { lengthBars: nextLen },
        });
      }
    };

    const onUp = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (moved) {
        dispatchTransientCommand({ type: 'SYNC_MARKERS_FROM_SECTIONS' });
        commitUndoSnapshot(before);
      } else if (mode === 'move') {
        const popW = 286;
        const popH = 340;
        setBlockCard({
          sectionId: sec.id,
          x: Math.max(8, Math.min(window.innerWidth - popW - 8, ev.clientX - 60)),
          y: Math.max(8, Math.min(window.innerHeight - popH - 8, ev.clientY + 12)),
        });
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleEnergyPointDrag = (
    e: React.MouseEvent,
    sec: ArrangerSection,
    ptIdx: number,
  ) => {
    e.stopPropagation();
    if (sec.status === 'locked') return;
    const svgEl = (e.currentTarget as SVGCircleElement).ownerSVGElement;
    if (!svgEl) return;
    const rect = svgEl.getBoundingClientRect();
    const before: Project = structuredClone(useDawStore.getState().project);
    let changed = false;

    const onMove = (ev: MouseEvent) => {
      const relY = Math.max(0, Math.min(rect.height, ev.clientY - rect.top));
      const nextVal = Number((1 - relY / Math.max(1, rect.height)).toFixed(2));
      const nextCurve = sec.energyCurve.map((v, i) => (i === ptIdx ? nextVal : v));
      changed = true;
      dispatchTransientCommand({
        type: 'UPDATE_SECTION',
        sectionId: sec.id,
        patch: { energyCurve: nextCurve },
      });
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (changed) commitUndoSnapshot(before);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  if (!arrangerTrackVisible) {
    return (
      <div className="h-5 flex shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)]/90">
        <div
          style={{ width: headerWidth }}
          className="shrink-0 px-3 flex items-center justify-between border-r border-[var(--border-subtle)] text-[9.5px] font-mono-tabular text-[var(--text-muted)]"
        >
          <span>ARRANGER ({sections.length})</span>
          <button
            type="button"
            onClick={() => setArrangerTrackVisible(true)}
            className="flex items-center gap-0.5 hover:text-[var(--accent)]"
            title="Expand AI Arranger Track"
          >
            <ChevronDown className="w-3 h-3" />
            <span>Show</span>
          </button>
        </div>
        <div className="flex-1 bg-[var(--bg-elevated)]/30" />
      </div>
    );
  }

  const activeCardSec = blockCard ? sections.find((s) => s.id === blockCard.sectionId) : null;
  const activeTransSec = transitionMenu ? sections.find((s) => s.id === transitionMenu.sectionId) : null;
  const placeholderCount = sections.filter((s) => s.status === 'placeholder').length;

  return (
    <div className="h-[44px] flex shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70">
      <div
        style={{ width: headerWidth }}
        className="shrink-0 px-2.5 flex items-center justify-between gap-1 border-r border-[var(--border-subtle)] text-[9.5px] font-mono-tabular text-[var(--text-muted)]"
      >
        <div className="flex items-center gap-1 min-w-0">
          <Sparkles className="w-3 h-3 text-[var(--accent)] shrink-0" />
          <span className="font-semibold text-[var(--text-secondary)] truncate">ARRANGER</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            ref={templateBtnRef}
            type="button"
            onClick={() => {
              if (templateMenuPos) {
                setTemplateMenuPos(null);
                return;
              }
              const r = templateBtnRef.current?.getBoundingClientRect();
              if (!r) return;
              setTemplateMenuPos({
                x: Math.max(8, Math.min(window.innerWidth - 180, r.left)),
                y: Math.max(8, Math.min(window.innerHeight - 130, r.bottom + 4)),
              });
            }}
            title="Load Song Structure Template"
            className="px-1.5 py-0.5 rounded bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[9.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            Preset
          </button>

          <button
            type="button"
            disabled={agentRunning || placeholderCount === 0}
            onClick={() => void sendAgentPrompt('为所有 placeholder 占位段落生成编排方案')}
            title={
              placeholderCount > 0
                ? `Generate all ${placeholderCount} placeholder section(s)`
                : 'No placeholder sections to fill'
            }
            className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--accent-soft)] hover:bg-[var(--accent)]/25 text-[var(--accent)] border border-[var(--accent)]/40 text-[9.5px] disabled:opacity-35"
          >
            <Wand2 className="w-2.5 h-2.5" />
            <span>Fill</span>
          </button>

          <button
            type="button"
            onClick={() => setArrangerTrackVisible(false)}
            title="Collapse Arranger Track"
            className="p-0.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <ChevronUp className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Synchronized Horizontal Arranger Blocks */}
      <div ref={scrollRef} className="flex-1 overflow-hidden relative">
        <div
          style={{ width: timelineRenderWidth }}
          onDoubleClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const clickedBar = Math.max(1, Math.min(totalBars, Math.floor((e.clientX - rect.left) / barWidth) + 1));
            const overlaps = sections.some(
              (s) => clickedBar >= s.startBar && clickedBar < s.startBar + s.lengthBars,
            );
            if (overlaps) return;
            const sec: ArrangerSection = {
              id: nextId('sec'),
              type: 'Custom',
              label: `Sec ${clickedBar}`,
              startBar: clickedBar,
              lengthBars: 4,
              status: 'placeholder',
              energyCurve: [0.45, 0.55, 0.65],
              activeTrackIds: tracks.map((t) => t.id),
              prompt: `New section at bar ${clickedBar}`,
              transitionOut: { type: 'none', lengthBars: 1 },
              takes: [],
              activeTakeId: null,
            };
            dispatchCommand({ type: 'CREATE_SECTION', section: sec, syncMarkers: true });
          }}
          title="Double-click empty bar to add placeholder section"
          className="h-full relative"
        >
          {/* Bar Grid Lines */}
          {Array.from({ length: totalBars }).map((_, i) => (
            <div
              key={i}
              style={{ left: i * barWidth, width: barWidth }}
              className="absolute top-0 bottom-0 border-l border-[var(--grid-line)] pointer-events-none"
            />
          ))}

          {/* Section Blocks */}
          {sections.map((sec) => {
            const left = (sec.startBar - 1) * barWidth + 1;
            const width = Math.max(24, sec.lengthBars * barWidth - 2);
            const accent = getSectionAccent(sec.type);
            const isPlaceholder = sec.status === 'placeholder';
            const isLocked = sec.status === 'locked';
            const curvePts = sec.energyCurve.length >= 2 ? sec.energyCurve : [0.5, 0.6, 0.5];
            const svgPts = curvePts
              .map((v, idx) => {
                const x = (idx / Math.max(1, curvePts.length - 1)) * 100;
                const y = (1 - Math.max(0, Math.min(1, v))) * 26 + 2;
                return `${x.toFixed(1)},${y.toFixed(1)}`;
              })
              .join(' ');

            return (
              <div
                key={sec.id}
                style={{
                  left,
                  width,
                  borderColor: accent,
                  backgroundColor: isPlaceholder ? 'transparent' : `${accent}20`,
                }}
                onMouseDown={(e) => handleBlockMoveOrResize(e, sec, 'move')}
                className={`group/sec absolute top-1 bottom-1 rounded-md border px-1.5 py-0.5 flex flex-col justify-between select-none transition-colors ${
                  isPlaceholder ? 'border-dashed' : 'border-solid'
                } ${isLocked ? 'cursor-default ring-1 ring-amber-400/50' : 'cursor-grab active:cursor-grabbing'}`}
              >
                {/* SVG Energy Curve Overlay */}
                <svg
                  viewBox="0 0 100 30"
                  preserveAspectRatio="none"
                  className="absolute inset-0 w-full h-full pointer-events-none opacity-65"
                >
                  <polyline
                    points={svgPts}
                    fill="none"
                    stroke={accent}
                    strokeWidth="1.6"
                    vectorEffect="non-scaling-stroke"
                  />
                  {!isLocked &&
                    curvePts.map((v, idx) => {
                      const cx = (idx / Math.max(1, curvePts.length - 1)) * 100;
                      const cy = (1 - Math.max(0, Math.min(1, v))) * 26 + 2;
                      return (
                        <circle
                          key={idx}
                          cx={cx}
                          cy={cy}
                          r={2.4}
                          fill={accent}
                          className="pointer-events-auto cursor-ns-resize opacity-0 group-hover/sec:opacity-100"
                          onMouseDown={(ev) => handleEnergyPointDrag(ev, sec, idx)}
                        />
                      );
                    })}
                </svg>

                {/* Top Row: Label + Lock */}
                <div className="relative z-10 flex items-center justify-between gap-1 min-w-0">
                  <span className="text-[10px] font-semibold text-[var(--text-primary)] truncate">
                    {sec.label}
                  </span>
                  <div className="flex items-center gap-0.5 shrink-0">
                    {isPlaceholder && (
                      <span className="text-[8.5px] font-mono-tabular uppercase px-1 rounded bg-[var(--bg-panel)]/80 text-[var(--text-muted)]">
                        Plan
                      </span>
                    )}
                    <button
                      type="button"
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        dispatchCommand({
                          type: 'SET_SECTION_LOCK',
                          sectionId: sec.id,
                          locked: !isLocked,
                        });
                      }}
                      title={isLocked ? 'Unlock Anchor Section' : 'Lock Anchor Section'}
                      className={`p-0.5 rounded ${
                        isLocked
                          ? 'text-amber-400 bg-amber-500/20'
                          : 'opacity-0 group-hover/sec:opacity-100 text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {isLocked ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5" />}
                    </button>
                  </div>
                </div>

                {/* Bottom Row: A/B/C Take Pills */}
                <div className="relative z-10 flex items-center justify-between gap-1">
                  {sec.takes.length > 0 ? (
                    <div
                      onMouseDown={(e) => e.stopPropagation()}
                      className="flex items-center gap-0.5"
                    >
                      {sec.takes.slice(0, 3).map((tk, tIdx) => {
                        const isPreviewing =
                          activePreviewTake?.sectionId === sec.id &&
                          activePreviewTake?.takeId === tk.id;
                        const isApplied = !activePreviewTake && sec.activeTakeId === tk.id;
                        return (
                          <button
                            key={tk.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              previewSectionTake(sec.id, tk.id);
                            }}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              applySectionTake(sec.id, tk.id);
                            }}
                            title={`Click: 10ms Blind Preview ${tk.label} · Double-Click: Apply`}
                            className={`px-1 py-0 rounded text-[8.5px] font-mono-tabular border leading-tight ${
                              isPreviewing
                                ? 'bg-amber-500/25 border-amber-500/70 text-[var(--diff-mod)]'
                                : isApplied
                                  ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                                  : 'bg-[var(--bg-panel)]/90 border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            v{tIdx + 1}
                          </button>
                        );
                      })}
                      {activePreviewTake?.sectionId === sec.id && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            applySectionTake(sec.id, activePreviewTake.takeId);
                          }}
                          title="Commit previewed Take"
                          className="p-0.5 rounded bg-emerald-500 text-white"
                        >
                          <Check className="w-2 h-2" />
                        </button>
                      )}
                    </div>
                  ) : (
                    <span className="text-[8.5px] font-mono-tabular text-[var(--text-muted)]">
                      {sec.lengthBars}b
                    </span>
                  )}
                </div>

                {/* Bottom-Up Left/Right + Growth Buttons */}
                <button
                  type="button"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    growAdjacentSection(sec, 'prev');
                  }}
                  title="Prepend Intro / Build-up before this section"
                  className="opacity-0 group-hover/sec:opacity-100 absolute -left-2 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-[var(--bg-panel)] border border-[var(--border-strong)] flex items-center justify-center text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] z-20 shadow"
                >
                  <Plus className="w-2.5 h-2.5" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    growAdjacentSection(sec, 'next');
                  }}
                  title="Extend / Generate next section after this block"
                  className="opacity-0 group-hover/sec:opacity-100 absolute -right-2 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-[var(--bg-panel)] border border-[var(--border-strong)] flex items-center justify-center text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] z-20 shadow"
                >
                  <Plus className="w-2.5 h-2.5" />
                </button>

                {/* Transition Diamond at End Boundary */}
                <button
                  type="button"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setTransitionMenu({
                      sectionId: sec.id,
                      x: Math.max(8, Math.min(window.innerWidth - 210, e.clientX - 90)),
                      y: Math.max(8, Math.min(window.innerHeight - 230, e.clientY + 12)),
                    });
                  }}
                  title={`Transition Out: ${sec.transitionOut.type}`}
                  className={`absolute -right-1.5 bottom-0.5 w-2.5 h-2.5 rotate-45 border z-20 transition-colors ${
                    sec.transitionOut.type !== 'none'
                      ? 'bg-[var(--accent)] border-[var(--text-primary)]/70'
                      : 'bg-[var(--bg-panel)] border-[var(--border-strong)] opacity-60 group-hover/sec:opacity-100'
                  }`}
                />

                {/* Right-Edge Resize Handle */}
                {!isLocked && (
                  <div
                    onMouseDown={(e) => handleBlockMoveOrResize(e, sec, 'resize')}
                    title="Drag right edge to resize section length"
                    className="absolute right-0 top-0 bottom-2 w-1.5 cursor-ew-resize"
                  />
                )}
              </div>
            );
          })}

          {/* Playhead vertical line */}
          <div
            style={{ transform: `translate3d(${playheadX}px, 0, 0)` }}
            className="absolute top-0 bottom-0 left-0 w-px bg-[var(--accent)] pointer-events-none z-20"
          />
        </div>
      </div>

      {/* Portal: Template Dropdown */}
      {templateMenuPos &&
        createPortal(
          <div
            ref={templateMenuRef}
            style={{ left: templateMenuPos.x, top: templateMenuPos.y, boxShadow: 'var(--shadow-popover)' }}
            className="fixed z-50 w-44 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] py-1"
          >
            <div className="px-2.5 py-1 text-[9.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Structure Presets
            </div>
            <button
              type="button"
              onClick={() => applyTemplate('pop_ababcb')}
              className="w-full px-2.5 py-1.5 text-left text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              Pop ABABCB (40 Bars)
            </button>
            <button
              type="button"
              onClick={() => applyTemplate('lofi_32')}
              className="w-full px-2.5 py-1.5 text-left text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              Lo-Fi Chill (32 Bars)
            </button>
            <button
              type="button"
              onClick={() => applyTemplate('edm_drop')}
              className="w-full px-2.5 py-1.5 text-left text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              EDM Build-Drop (20 Bars)
            </button>
          </div>,
          document.body,
        )}

      {/* Portal: Transition Diamond Popover */}
      {transitionMenu &&
        activeTransSec &&
        createPortal(
          <div
            ref={transitionMenuRef}
            style={{ left: transitionMenu.x, top: transitionMenu.y, boxShadow: 'var(--shadow-popover)' }}
            className="fixed z-50 w-52 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] p-2 space-y-1"
          >
            <div className="flex items-center justify-between px-1 pb-1 border-b border-[var(--border-subtle)]">
              <span className="text-[10.5px] font-semibold text-[var(--text-primary)]">
                Transition · {activeTransSec.label}
              </span>
              <button
                type="button"
                onClick={() => setTransitionMenu(null)}
                className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
            {TRANSITION_LABELS.map((item) => {
              const selected = activeTransSec.transitionOut.type === item.value;
              return (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => {
                    dispatchCommand({
                      type: 'UPDATE_SECTION',
                      sectionId: activeTransSec.id,
                      patch: { transitionOut: { type: item.value, lengthBars: 1 } },
                    });
                    setTransitionMenu(null);
                  }}
                  className={`w-full px-2 py-1 rounded text-left text-[11px] flex items-center justify-between ${
                    selected
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span>{item.label}</span>
                  {selected && <Check className="w-3 h-3" />}
                </button>
              );
            })}
          </div>,
          document.body,
        )}

      {/* Portal: Section Block Control Card */}
      {blockCard &&
        activeCardSec &&
        createPortal(
          <div
            ref={blockCardRef}
            style={{ left: blockCard.x, top: blockCard.y, boxShadow: 'var(--shadow-popover)' }}
            className="fixed z-50 w-72 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] p-3 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] font-semibold text-[var(--text-primary)]">
                Section · Bars {activeCardSec.startBar}–{activeCardSec.startBar + activeCardSec.lengthBars - 1}
              </span>
              <button
                type="button"
                onClick={() => setBlockCard(null)}
                className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <StudioSelect
                size="xs"
                value={activeCardSec.type}
                options={SECTION_TYPES.map((t) => ({ value: t, label: t }))}
                onChange={(v) =>
                  dispatchCommand({
                    type: 'UPDATE_SECTION',
                    sectionId: activeCardSec.id,
                    patch: { type: v as SectionType },
                    syncMarkers: true,
                  })
                }
              />
              <input
                value={activeCardSec.label}
                onChange={(e) =>
                  dispatchCommand({
                    type: 'UPDATE_SECTION',
                    sectionId: activeCardSec.id,
                    patch: { label: e.target.value },
                    syncMarkers: true,
                  })
                }
                className="px-2 py-1 rounded bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-primary)] outline-none"
                placeholder="Section label"
              />
            </div>

            <div className="space-y-1">
              <span className="block text-[10px] text-[var(--text-muted)]">Section Prompt</span>
              <textarea
                rows={2}
                value={activeCardSec.prompt}
                onChange={(e) =>
                  dispatchCommand({
                    type: 'UPDATE_SECTION',
                    sectionId: activeCardSec.id,
                    patch: { prompt: e.target.value },
                  })
                }
                className="w-full resize-none px-2 py-1 rounded bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-primary)] outline-none"
              />
            </div>

            <div className="space-y-1">
              <span className="block text-[10px] text-[var(--text-muted)]">Active Tracks</span>
              <div className="flex flex-wrap gap-1">
                {tracks.map((tr) => {
                  const active = activeCardSec.activeTrackIds.includes(tr.id);
                  return (
                    <button
                      key={tr.id}
                      type="button"
                      onClick={() => {
                        const nextIds = active
                          ? activeCardSec.activeTrackIds.filter((id) => id !== tr.id)
                          : [...activeCardSec.activeTrackIds, tr.id];
                        dispatchCommand({
                          type: 'UPDATE_SECTION',
                          sectionId: activeCardSec.id,
                          patch: { activeTrackIds: nextIds },
                        });
                      }}
                      className={`px-1.5 py-0.5 rounded text-[10px] border transition-colors ${
                        active
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)]/50 text-[var(--accent)]'
                          : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-muted)]'
                      }`}
                    >
                      {tr.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-1.5 pt-1 border-t border-[var(--border-subtle)]">
              <button
                type="button"
                disabled={activeCardSec.status === 'locked'}
                onClick={() => {
                  generateSectionTakesAction(activeCardSec.id, activeCardSec.prompt);
                  setBlockCard(null);
                }}
                className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg bg-[var(--accent)] text-white text-[11px] font-medium hover:opacity-90 disabled:opacity-40"
              >
                <Sparkles className="w-3 h-3" />
                <span>Generate 3 Takes</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  dispatchCommand({
                    type: 'DELETE_SECTION',
                    sectionId: activeCardSec.id,
                    syncMarkers: true,
                  })
                }
                disabled={activeCardSec.status === 'locked'}
                title="Delete Section"
                className="p-1.5 rounded-lg border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-red-400 disabled:opacity-35"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
