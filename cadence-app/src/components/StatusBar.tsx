import React from 'react';
import { useDawStore } from '../store/useDawStore';
import type { ActiveDawPane, CubaseTool } from '../types/daw';
import { CUBASE_TOOL_META } from '../utils/cubaseTools';

function formatSnapLabel(snapEnabled: boolean, snapBeats: number): string {
  if (!snapEnabled) return 'Off';
  if (snapBeats === 1) return '1/4';
  if (snapBeats === 0.5) return '1/8';
  if (Math.abs(snapBeats - 0.3333) < 0.01) return '1/8T';
  if (snapBeats === 0.25) return '1/16';
  if (Math.abs(snapBeats - 0.1667) < 0.01) return '1/16T';
  if (snapBeats === 0.125) return '1/32';
  return `${snapBeats}b`;
}

function getToolModifierHint(pane: ActiveDawPane, tool: CubaseTool): string {
  if (pane === 'piano_roll') {
    switch (tool) {
      case 'select':
        return 'Drag: Move · Edge: Trim · Alt+Drag: Duplicate · Alt/DblClick: Draw · Ctrl+Shift+Drag: Vel · Right-Click: Tool Box';
      case 'range':
        return 'Drag: Select Beat Span · Shift: Add to Selection · Right-Click: Tool Box';
      case 'split':
        return 'Click Note: Split at Beat · Ctrl: Bypass Snap · Right-Click: Tool Box';
      case 'glue':
        return 'Click Note: Glue Same-Pitch Notes · Right-Click: Tool Box';
      case 'erase':
        return 'Click / Sweep: Erase Notes (1 Undo) · Right-Click: Tool Box';
      case 'zoom':
        return 'Click: Zoom In · Alt+Click: Zoom Out · Ctrl+Wheel: Anchor Zoom';
      case 'mute':
        return 'Click / Sweep: Toggle Note Mute · Right-Click: Tool Box';
      case 'draw':
        return 'Click / Drag: Draw Note & Length · Ctrl: Bypass Snap · Right-Click: Tool Box';
      case 'line':
        return 'Drag in CC / Velocity Lane: Draw Linear Ramp · Right-Click: Tool Box';
    }
  }

  switch (tool) {
    case 'select':
      return 'Drag: Move · Alt+Drag: Duplicate · DblClick Clip: Edit · DblClick Ruler: Play · Right-Click: Tool Box';
    case 'range':
      return 'Drag: Select Bar Range · DblClick: Set Loop Locators · Right-Click: Tool Box';
    case 'split':
      return 'Click Clip: Split at Bar · Alt+X: Split at Playhead · Right-Click: Tool Box';
    case 'glue':
      return 'Click Clip: Join Adjacent / Selected Clips · Right-Click: Tool Box';
    case 'erase':
      return 'Click / Sweep: Delete Clips · Right-Click: Tool Box';
    case 'zoom':
      return 'Click: Zoom In · Alt+Click: Zoom Out · Ctrl+Wheel: Anchor Zoom';
    case 'mute':
      return 'Click / Sweep: Mute Clips · Shift+M/U: Mute/Unmute · Right-Click: Tool Box';
    case 'draw':
      return 'Click / Drag Lane: Paint New MIDI Clip · Right-Click: Tool Box';
    case 'line':
      return 'Switch to Key Editor CC/Velocity Lane for Line Ramp · Right-Click: Tool Box';
  }
}

export const StatusBar: React.FC = () => {
  const activePane = useDawStore((s) => s.activePane);
  const activeTool = useDawStore((s) => s.activeTool);
  const toolShortcuts = useDawStore((s) => s.toolShortcuts);
  const snapEnabled = useDawStore((s) => s.snapEnabled);
  const snapBeats = useDawStore((s) => s.snapBeats);
  const autoScroll = useDawStore((s) => s.autoScroll);
  const infoLineVisible = useDawStore((s) => s.infoLineVisible);
  const bottomOpen = useDawStore((s) => s.bottomOpen);
  const musicalTypingEnabled = useDawStore((s) => s.musicalTypingEnabled);
  const musicalTypingOctave = useDawStore((s) => s.musicalTypingOctave);
  const selectedClipIds = useDawStore((s) => s.selectedClipIds);
  const noteIdsCount = useDawStore((s) => s.selection.noteIds.length);
  const tracksCount = useDawStore((s) => s.project.tracks.length);
  const clipsCount = useDawStore((s) => s.project.clips.length);
  const totalBars = useDawStore((s) => s.project.meta.totalBars);
  const isDirty = useDawStore((s) => s.isDirty);
  const lastSavedAt = useDawStore((s) => s.lastSavedAt);
  const pastCount = useDawStore((s) => s.past.length);
  const futureCount = useDawStore((s) => s.future.length);
  const runtimeReady = useDawStore((s) =>
    Boolean(s.runtimeStatus && s.runtimeStatus.python.ok && s.runtimeStatus.fluidsynth.ok),
  );

  const toggleInfoLine = useDawStore((s) => s.toggleInfoLine);
  const toggleSnap = useDawStore((s) => s.toggleSnap);
  const toggleAutoScroll = useDawStore((s) => s.toggleAutoScroll);
  const toggleBottomOpen = useDawStore((s) => s.toggleBottomOpen);

  const meta = CUBASE_TOOL_META[activeTool];
  const boundKey = (toolShortcuts[activeTool] ?? meta.defaultKey).toUpperCase();
  const hintText = getToolModifierHint(activePane, activeTool);

  const selectionText =
    activePane === 'piano_roll' && noteIdsCount > 0
      ? `${noteIdsCount} note${noteIdsCount === 1 ? '' : 's'} sel`
      : selectedClipIds.length > 0
        ? `${selectedClipIds.length} clip${selectedClipIds.length === 1 ? '' : 's'} sel`
        : `${tracksCount}t · ${clipsCount}c`;

  return (
    <footer className="h-[22px] shrink-0 px-2.5 flex items-center justify-between gap-3 border-t border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[10px] text-[var(--text-muted)] select-none whitespace-nowrap overflow-hidden">
      {/* Left: Active Pane + Active Tool + Live Contextual Modifier Hint */}
      <div className="flex items-center gap-2 min-w-0">
        <span className="px-1.5 py-[1px] rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-mono-tabular text-[9.5px] font-semibold text-[var(--text-secondary)] shrink-0">
          {activePane === 'piano_roll' ? 'KEY EDITOR' : 'ARRANGEMENT'}
        </span>

        <span className="inline-flex items-center gap-1 shrink-0 font-medium text-[var(--text-primary)]">
          <span
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{ backgroundColor: meta.color }}
          />
          <kbd className="font-mono-tabular text-[9.5px] text-[var(--text-muted)]">[{boundKey}]</kbd>
          <span>{meta.labelEn}</span>
        </span>

        <span className="hidden md:inline text-[var(--border-strong)]">·</span>
        <span className="hidden md:inline truncate text-[var(--text-secondary)]">{hintText}</span>
      </div>

      {/* Right: Selection + Host Toggles + History + Engine */}
      <div className="flex items-center gap-1.5 shrink-0 font-mono-tabular">
        {musicalTypingEnabled && (
          <span className="px-1.5 py-[1px] rounded bg-[var(--accent-soft)] text-[var(--accent)] text-[9.5px]">
            TYPING C{musicalTypingOctave}
          </span>
        )}

        <span className="hidden sm:inline text-[var(--text-secondary)]">{selectionText}</span>

        <span className="w-px h-3 bg-[var(--border-subtle)]" />

        <button
          type="button"
          onClick={toggleInfoLine}
          title="Toggle Info Line (Ctrl+I)"
          className={`px-1 py-[1px] rounded transition-colors ${
            infoLineVisible
              ? 'text-[var(--accent)] bg-[var(--accent-soft)]'
              : 'hover:text-[var(--text-primary)]'
          }`}
        >
          Info
        </button>

        <button
          type="button"
          onClick={toggleSnap}
          title="Toggle Grid Snap (J)"
          className={`px-1 py-[1px] rounded transition-colors ${
            snapEnabled
              ? 'text-[var(--accent)] bg-[var(--accent-soft)]'
              : 'hover:text-[var(--text-primary)]'
          }`}
        >
          Snap:{formatSnapLabel(snapEnabled, snapBeats)}
        </button>

        <button
          type="button"
          onClick={toggleAutoScroll}
          title="Toggle Auto-Scroll Follow (F)"
          className={`hidden sm:inline-block px-1 py-[1px] rounded transition-colors ${
            autoScroll
              ? 'text-[var(--accent)] bg-[var(--accent-soft)]'
              : 'hover:text-[var(--text-primary)]'
          }`}
        >
          Follow
        </button>

        {!bottomOpen && (
          <button
            type="button"
            onClick={toggleBottomOpen}
            title="Show Lower Zone (Ctrl+Alt+B)"
            className="px-1.5 py-[1px] rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            +Lower
          </button>
        )}

        <span className="hidden lg:inline text-[var(--text-muted)]">
          {totalBars}b · U:{pastCount}/R:{futureCount}
        </span>

        <span
          title={
            isDirty
              ? 'Unsaved edits (Ctrl+S to save)'
              : lastSavedAt
                ? `Saved at ${new Date(lastSavedAt).toLocaleTimeString()}`
                : 'Saved to local session'
          }
          className={`hidden sm:inline px-1 py-[1px] rounded text-[9px] ${
            isDirty
              ? 'text-amber-400 bg-amber-500/10'
              : 'text-emerald-400/80 bg-emerald-500/10'
          }`}
        >
          {isDirty ? 'Unsaved' : 'Saved'}
        </span>

        <span
          className={`px-1.5 py-[1px] rounded border text-[9px] ${
            runtimeReady
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
              : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
          }`}
          title={runtimeReady ? 'Native FluidSynth + Surge XT + Pedalboard Ready' : 'WebAudio Studio DSP'}
        >
          {runtimeReady ? 'HQ Native' : 'WebAudio'}
        </span>
      </div>
    </footer>
  );
};
