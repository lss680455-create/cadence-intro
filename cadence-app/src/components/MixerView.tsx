import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus } from 'lucide-react';
import { FX_LIBRARY } from '../data/fxLibrary';
import { useDawStore } from '../store/useDawStore';
import type { Project, Track } from '../types/daw';
import { clearActiveDragPayload, getActiveDragPayload, getDragPayload } from '../utils/dnd';
import { ScrubNumber } from './ui/ScrubNumber';
import { StudioFader } from './ui/StudioFader';
import { StudioKnob } from './ui/StudioKnob';
import { StudioMeter } from './ui/StudioMeter';

function levelToDbText(lvl: number): string {
  if (lvl <= 0.002) return '-∞ dB';
  const db = 20 * Math.log10(lvl);
  return `${db > 0 ? `+${db.toFixed(1)}` : db.toFixed(1)} dB`;
}

export const MixerView: React.FC = () => {
  const project = useDawStore((s) => s.project);
  const pendingDiff = useDawStore((s) => s.pendingDiff);
  const previewingOriginal = useDawStore((s) => s.previewingOriginal);
  const selectedTrackId = useDawStore((s) => s.selection.trackId);
  const customChainPresets = useDawStore((s) => s.customChainPresets);
  const meters = useDawStore((s) => s.meters);

  const dispatchCommand = useDawStore((s) => s.dispatchCommand);
  const dispatchTransientCommand = useDawStore((s) => s.dispatchTransientCommand);
  const commitUndoSnapshot = useDawStore((s) => s.commitUndoSnapshot);
  const setSelection = useDawStore((s) => s.setSelection);
  const setSelectedBusId = useDawStore((s) => s.setSelectedBusId);
  const setBottomTab = useDawStore((s) => s.setBottomTab);
  const exclusiveSoloTrack = useDawStore((s) => s.exclusiveSoloTrack);

  const consoleBodyRef = useRef<HTMLDivElement>(null);
  const dragSnapshotRef = useRef<Project | null>(null);
  const insertPopoverRef = useRef<HTMLDivElement>(null);
  const swipeRef = useRef<{
    field: 'mute' | 'solo' | 'armed';
    targetValue: boolean;
    beforeSnapshot: Project;
    changed: boolean;
  } | null>(null);

  const [containerHeight, setContainerHeight] = useState(280);
  const [renamingTrackId, setRenamingTrackId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [insertPopover, setInsertPopover] = useState<{
    busType: 'track' | 'return' | 'master';
    busId: string;
    x: number;
    y: number;
  } | null>(null);
  const [dropBusKey, setDropBusKey] = useState<string | null>(null);

  const activeProject = previewingOriginal && pendingDiff ? pendingDiff.beforeProject : project;

  useEffect(() => {
    const el = consoleBodyRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.height > 0) {
          setContainerHeight(entry.contentRect.height);
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!insertPopover) return;
    const onDown = (ev: MouseEvent) => {
      if (insertPopoverRef.current && !insertPopoverRef.current.contains(ev.target as Node)) {
        setInsertPopover(null);
      }
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setInsertPopover(null);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [insertPopover]);

  const faderHeight = Math.max(76, Math.min(220, Math.floor(containerHeight - 196)));
  const masterFaderHeight = Math.max(96, Math.min(240, Math.floor(containerHeight - 168)));

  const anySolo = activeProject.tracks.some((t) => t.solo);
  const anyMute = activeProject.tracks.some((t) => t.mute) || activeProject.returnBuses.some((r) => r.mute);
  const masterPeak = Math.max(meters.masterL, meters.masterR);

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
      if (cur?.changed) commitUndoSnapshot(cur.beforeSnapshot);
    };
    window.addEventListener('mouseup', onUp);
  };

  const handleMixSwipeEnter = (track: Track, field: 'mute' | 'solo' | 'armed') => {
    const cur = swipeRef.current;
    if (!cur || cur.field !== field || track[field] === cur.targetValue) return;
    cur.changed = true;
    dispatchTransientCommand({ type: 'SET_TRACK_MIX', trackId: track.id, patch: { [field]: cur.targetValue } });
  };

  const openInsertPopover = (
    e: React.MouseEvent,
    busType: 'track' | 'return' | 'master',
    busId: string,
  ) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const popW = 168;
    const popH = 248;
    const x = Math.max(8, Math.min(window.innerWidth - popW - 8, rect.left));
    const y =
      rect.bottom + popH + 8 <= window.innerHeight
        ? rect.bottom + 4
        : Math.max(8, rect.top - popH - 4);
    setInsertPopover({ busType, busId, x, y });
  };

  const handleStripDrop = (
    e: React.DragEvent,
    busType: 'track' | 'return' | 'master',
    busId: string,
  ) => {
    const payload = getDragPayload(e.dataTransfer);
    setDropBusKey(null);
    clearActiveDragPayload();
    if (!payload) return;

    if (payload.kind === 'fx') {
      if (busType === 'master') dispatchCommand({ type: 'ADD_MASTER_FX', fxTypeId: payload.fxTypeId });
      else if (busType === 'return') dispatchCommand({ type: 'ADD_RETURN_FX', returnId: busId, fxTypeId: payload.fxTypeId });
      else dispatchCommand({ type: 'ADD_TRACK_FX', trackId: busId, fxTypeId: payload.fxTypeId });
      return;
    }

    if (payload.kind === 'fx_chain' && busType === 'track') {
      if (!payload.isCustom) {
        dispatchCommand({ type: 'APPLY_FX_CHAIN_PRESET', trackId: busId, chainPresetId: payload.chainPresetId });
      } else {
        const custom = customChainPresets.find((c) => c.id === payload.chainPresetId);
        if (custom && custom.effects.length > 0) {
          const before = structuredClone(useDawStore.getState().project);
          custom.effects.forEach((ef) =>
            dispatchTransientCommand({
              type: 'ADD_TRACK_FX',
              trackId: busId,
              fxTypeId: ef.fxTypeId,
              presetName: ef.presetName,
            }),
          );
          commitUndoSnapshot(before);
        }
      }
      return;
    }

    if (payload.kind === 'sound' && busType === 'track') {
      const before = structuredClone(useDawStore.getState().project);
      dispatchTransientCommand({ type: 'SET_TRACK_INSTRUMENT', trackId: busId, instrumentId: payload.soundId });
      if (payload.bank !== undefined && payload.program !== undefined) {
        dispatchTransientCommand({
          type: 'SET_TRACK_PRESET',
          trackId: busId,
          bank: payload.bank,
          program: payload.program,
        });
      }
      commitUndoSnapshot(before);
    }
  };

  return (
    <div className="h-full flex flex-col bg-[var(--bg-app)] overflow-hidden">
      {/* Top Mixer Utility Strip: Clear Solo / Mute */}
      <div className="h-7 px-3 flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] shrink-0 text-[10.5px]">
        <div className="flex items-center gap-2 text-[var(--text-muted)]">
          <span className="font-semibold text-[var(--text-secondary)]">MixConsole</span>
          <span className="font-mono-tabular">
            {activeProject.tracks.length} Ch · {activeProject.returnBuses.length} Aux · Master
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => dispatchCommand({ type: 'CLEAR_ALL_SOLO' })}
            disabled={!anySolo}
            className={`px-2 py-0.5 rounded font-mono-tabular transition-colors ${
              anySolo
                ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/50'
                : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] opacity-50'
            }`}
          >
            Clear Solo
          </button>
          <button
            onClick={() => dispatchCommand({ type: 'CLEAR_ALL_MUTE' })}
            disabled={!anyMute}
            className={`px-2 py-0.5 rounded font-mono-tabular transition-colors ${
              anyMute
                ? 'bg-amber-500/20 text-amber-400 border border-amber-500/50'
                : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] opacity-50'
            }`}
          >
            Clear Mute
          </button>
        </div>
      </div>

      {/* Console Strips + Return Buses + Fixed Right Master */}
      <div ref={consoleBodyRef} className="flex-1 flex items-stretch overflow-hidden min-h-0">
        {/* Horizontally Scrollable Track Channel Strips + Return Buses */}
        <div className="flex-1 min-w-0 flex items-stretch overflow-x-auto">
          <div className="flex items-stretch min-w-max min-h-full">
          {activeProject.tracks.map((track) => {
            const isSelected = selectedTrackId === track.id;
            const lvlL = meters.tracksL[track.id] ?? meters.tracks[track.id] ?? 0;
            const lvlR = meters.tracksR[track.id] ?? meters.tracks[track.id] ?? 0;
            const extraFx = Math.max(0, track.fxChain.length - 3);
            const isDropTarget = dropBusKey === track.id;

            return (
              <div
                key={track.id}
                onClick={() => {
                  setSelection({ trackId: track.id });
                  setSelectedBusId(null);
                }}
                onDragOver={(e) => {
                  const payload = getActiveDragPayload();
                  if (payload && (payload.kind === 'fx' || payload.kind === 'fx_chain' || payload.kind === 'sound')) {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'copy';
                    if (dropBusKey !== track.id) setDropBusKey(track.id);
                  }
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node) && dropBusKey === track.id) {
                    setDropBusKey(null);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  handleStripDrop(e, 'track', track.id);
                }}
                className={`w-[108px] shrink-0 border-r border-[var(--border-subtle)] px-2 py-1.5 flex flex-col justify-between transition-colors ${
                  isSelected ? 'bg-[var(--bg-panel)]' : 'bg-[var(--bg-app)] hover:bg-[var(--bg-panel)]/50'
                } ${isDropTarget ? 'ring-1 ring-inset ring-[var(--accent)] bg-[var(--accent-soft)]/35' : ''}`}
              >
                {/* 1. Fixed-Height Insert Rack Slots + Quick + Insert */}
                <div className="h-[58px] shrink-0 space-y-[2px] studio-well rounded-md p-1 overflow-hidden relative group/rack">
                  {track.fxChain.slice(0, 3).map((fx) => (
                    <div
                      key={fx.id}
                      className="flex items-center gap-1 px-1 py-[1px] rounded bg-[var(--bg-elevated)] text-[9.5px] leading-tight"
                    >
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          dispatchCommand({
                            type: 'TOGGLE_TRACK_FX_BYPASS',
                            trackId: track.id,
                            fxInstanceId: fx.id,
                          });
                        }}
                        title="Toggle Insert Bypass"
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{
                          backgroundColor: fx.bypassed ? 'var(--text-muted)' : 'var(--meter-green)',
                        }}
                      />
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelection({ trackId: track.id });
                          setSelectedBusId(null);
                          setBottomTab('fx_chain');
                        }}
                        className={`truncate text-left flex-1 ${
                          fx.bypassed
                            ? 'text-[var(--text-muted)] line-through'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {fx.name}
                      </button>
                    </div>
                  ))}
                  {extraFx > 0 && (
                    <div className="text-[8.5px] font-mono-tabular text-right text-[var(--text-muted)] pr-4">
                      +{extraFx} more
                    </div>
                  )}
                  {track.fxChain.length === 0 ? (
                    <button
                      onClick={(e) => openInsertPopover(e, 'track', track.id)}
                      className="w-full h-full flex items-center justify-center text-[9.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      + Insert
                    </button>
                  ) : (
                    <button
                      onClick={(e) => openInsertPopover(e, 'track', track.id)}
                      title="Add Insert FX"
                      className="opacity-0 group-hover/rack:opacity-100 absolute right-0.5 bottom-0.5 w-4 h-4 rounded bg-[var(--bg-panel)] border border-[var(--border-strong)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--accent)] transition-opacity"
                    >
                      <Plus className="w-2.5 h-2.5" />
                    </button>
                  )}
                </div>

                {/* 2. Sends (Rev / Dly) + Bipolar Pan */}
                <div className="grid grid-cols-3 gap-0.5 py-1 border-b border-[var(--border-subtle)]">
                  <StudioKnob
                    size={22}
                    value={track.sendReverb}
                    min={0}
                    max={100}
                    defaultValue={0}
                    label="Rev"
                    formatValue={(v) => `${Math.round(v)}`}
                    accentColor={track.color}
                    onDragStart={() => {
                      dragSnapshotRef.current = structuredClone(useDawStore.getState().project);
                    }}
                    onChange={(sendReverb) =>
                      dispatchTransientCommand({ type: 'SET_TRACK_MIX', trackId: track.id, patch: { sendReverb } })
                    }
                    onCommit={() => {
                      if (dragSnapshotRef.current) {
                        commitUndoSnapshot(dragSnapshotRef.current);
                        dragSnapshotRef.current = null;
                      }
                    }}
                  />
                  <StudioKnob
                    size={22}
                    value={track.sendDelay}
                    min={0}
                    max={100}
                    defaultValue={0}
                    label="Dly"
                    formatValue={(v) => `${Math.round(v)}`}
                    accentColor={track.color}
                    onDragStart={() => {
                      dragSnapshotRef.current = structuredClone(useDawStore.getState().project);
                    }}
                    onChange={(sendDelay) =>
                      dispatchTransientCommand({ type: 'SET_TRACK_MIX', trackId: track.id, patch: { sendDelay } })
                    }
                    onCommit={() => {
                      if (dragSnapshotRef.current) {
                        commitUndoSnapshot(dragSnapshotRef.current);
                        dragSnapshotRef.current = null;
                      }
                    }}
                  />
                  <StudioKnob
                    size={22}
                    value={track.pan}
                    min={-100}
                    max={100}
                    defaultValue={0}
                    bipolar
                    label="Pan"
                    formatValue={(v) => (v === 0 ? 'C' : v < 0 ? `L${Math.abs(v)}` : `R${v}`)}
                    accentColor="var(--accent)"
                    onDragStart={() => {
                      dragSnapshotRef.current = structuredClone(useDawStore.getState().project);
                    }}
                    onChange={(pan) =>
                      dispatchTransientCommand({ type: 'SET_TRACK_MIX', trackId: track.id, patch: { pan } })
                    }
                    onCommit={() => {
                      if (dragSnapshotRef.current) {
                        commitUndoSnapshot(dragSnapshotRef.current);
                        dragSnapshotRef.current = null;
                      }
                    }}
                  />
                </div>

                {/* 3. Dynamic Logarithmic Fader + Peak-Hold Stereo Meter */}
                <div className="flex-1 min-h-[76px] flex items-center justify-center gap-2 py-1">
                  <StudioFader
                    valueDb={track.volumeDb}
                    height={faderHeight}
                    accentColor={track.color}
                    onDragStart={() => {
                      dragSnapshotRef.current = structuredClone(useDawStore.getState().project);
                    }}
                    onChange={(volumeDb) =>
                      dispatchTransientCommand({ type: 'SET_TRACK_MIX', trackId: track.id, patch: { volumeDb } })
                    }
                    onCommit={() => {
                      if (dragSnapshotRef.current) {
                        commitUndoSnapshot(dragSnapshotRef.current);
                        dragSnapshotRef.current = null;
                      }
                    }}
                  />
                  <StudioMeter left={lvlL} right={lvlR} height={faderHeight} />
                </div>

                {/* 4. Editable dB Readout + Swipe M | S | R + Inline-Rename Nameplate */}
                <div className="space-y-1 pt-0.5">
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="flex justify-center py-0.5 rounded studio-well"
                  >
                    <ScrubNumber
                      value={track.volumeDb}
                      min={-60}
                      max={6}
                      step={0.5}
                      decimals={1}
                      suffix="dB"
                      className="text-[10px] text-[var(--text-primary)]"
                      onDragStart={() => {
                        dragSnapshotRef.current = structuredClone(useDawStore.getState().project);
                      }}
                      onChange={(volumeDb) =>
                        dispatchTransientCommand({ type: 'SET_TRACK_MIX', trackId: track.id, patch: { volumeDb } })
                      }
                      onCommit={() => {
                        if (dragSnapshotRef.current) {
                          commitUndoSnapshot(dragSnapshotRef.current);
                          dragSnapshotRef.current = null;
                        }
                      }}
                    />
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      onMouseDown={(e) => handleMixSwipeStart(e, track, 'mute')}
                      onMouseEnter={() => handleMixSwipeEnter(track, 'mute')}
                      onClick={(e) => e.stopPropagation()}
                      title="Mute (Click or swipe)"
                      className={`flex-1 py-0.5 rounded text-[10px] font-mono-tabular font-semibold transition-colors ${
                        track.mute
                          ? 'bg-amber-500/20 text-amber-400 border border-amber-500/50'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      M
                    </button>
                    <button
                      onMouseDown={(e) => handleMixSwipeStart(e, track, 'solo')}
                      onMouseEnter={() => handleMixSwipeEnter(track, 'solo')}
                      onClick={(e) => e.stopPropagation()}
                      title="Solo (Click/swipe · Alt+Click: Exclusive Solo)"
                      className={`flex-1 py-0.5 rounded text-[10px] font-mono-tabular font-semibold transition-colors ${
                        track.solo
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/50'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      S
                    </button>
                    <button
                      onMouseDown={(e) => handleMixSwipeStart(e, track, 'armed')}
                      onMouseEnter={() => handleMixSwipeEnter(track, 'armed')}
                      onClick={(e) => e.stopPropagation()}
                      title="Record Arm (Click or swipe)"
                      className={`flex-1 py-0.5 rounded text-[10px] font-mono-tabular font-semibold transition-colors ${
                        track.armed
                          ? 'bg-red-500/20 text-red-400 border border-red-500/50'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      R
                    </button>
                  </div>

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
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                        if (e.key === 'Escape') setRenamingTrackId(null);
                      }}
                      className="w-full px-1 py-0.5 rounded text-center text-[10.5px] bg-[var(--bg-input)] border border-[var(--accent)] text-[var(--text-primary)] outline-none"
                    />
                  ) : (
                    <div
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setRenamingTrackId(track.id);
                        setRenameDraft(track.name);
                      }}
                      title="Double-click to rename track"
                      className="px-1.5 py-0.5 rounded text-center text-[10.5px] font-medium text-[var(--text-primary)] truncate border-t-2 cursor-text"
                      style={{ borderTopColor: track.color, backgroundColor: 'var(--bg-elevated)' }}
                    >
                      {track.name}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {/* Return A & Return B Aux Buses */}
          {activeProject.returnBuses.map((rb) => {
            const isDropTarget = dropBusKey === rb.id;
            return (
              <div
                key={rb.id}
                onDragOver={(e) => {
                  const payload = getActiveDragPayload();
                  if (payload?.kind === 'fx') {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'copy';
                    if (dropBusKey !== rb.id) setDropBusKey(rb.id);
                  }
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node) && dropBusKey === rb.id) {
                    setDropBusKey(null);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  handleStripDrop(e, 'return', rb.id);
                }}
                className={`w-[100px] shrink-0 border-r border-[var(--border-subtle)] px-2 py-1.5 flex flex-col justify-between bg-[var(--bg-panel)]/40 ${
                  isDropTarget ? 'ring-1 ring-inset ring-[var(--accent)] bg-[var(--accent-soft)]/35' : ''
                }`}
              >
                <div className="h-[58px] shrink-0 space-y-[2px] studio-well rounded-md p-1 overflow-hidden relative group/rack">
                  {rb.fxChain.slice(0, 3).map((fx) => (
                    <div
                      key={fx.id}
                      className="flex items-center gap-1 px-1 py-[1px] rounded bg-[var(--bg-elevated)] text-[9.5px] leading-tight"
                    >
                      <button
                        onClick={() =>
                          dispatchCommand({ type: 'TOGGLE_RETURN_FX_BYPASS', returnId: rb.id, fxInstanceId: fx.id })
                        }
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: fx.bypassed ? 'var(--text-muted)' : 'var(--meter-green)' }}
                      />
                      <button
                        onClick={() => {
                          setSelectedBusId(rb.id);
                          setBottomTab('fx_chain');
                        }}
                        className="truncate text-left flex-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      >
                        {fx.name}
                      </button>
                    </div>
                  ))}
                  <button
                    onClick={(e) => openInsertPopover(e, 'return', rb.id)}
                    title="Add Insert FX to Return"
                    className="opacity-0 group-hover/rack:opacity-100 absolute right-0.5 bottom-0.5 w-4 h-4 rounded bg-[var(--bg-panel)] border border-[var(--border-strong)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--accent)] transition-opacity"
                  >
                    <Plus className="w-2.5 h-2.5" />
                  </button>
                </div>

                <div className="flex justify-center py-1 border-b border-[var(--border-subtle)]">
                  <StudioKnob
                    size={22}
                    value={rb.pan}
                    min={-100}
                    max={100}
                    defaultValue={0}
                    bipolar
                    label="Pan"
                    formatValue={(v) => (v === 0 ? 'C' : v < 0 ? `L${Math.abs(v)}` : `R${v}`)}
                    accentColor={rb.color}
                    onDragStart={() => {
                      dragSnapshotRef.current = structuredClone(useDawStore.getState().project);
                    }}
                    onChange={(pan) =>
                      dispatchTransientCommand({ type: 'SET_RETURN_MIX', returnId: rb.id, patch: { pan } })
                    }
                    onCommit={() => {
                      if (dragSnapshotRef.current) {
                        commitUndoSnapshot(dragSnapshotRef.current);
                        dragSnapshotRef.current = null;
                      }
                    }}
                  />
                </div>

                <div className="flex-1 min-h-[76px] flex items-center justify-center gap-2 py-1">
                  <StudioFader
                    valueDb={rb.volumeDb}
                    height={faderHeight}
                    accentColor={rb.color}
                    onDragStart={() => {
                      dragSnapshotRef.current = structuredClone(useDawStore.getState().project);
                    }}
                    onChange={(volumeDb) =>
                      dispatchTransientCommand({ type: 'SET_RETURN_MIX', returnId: rb.id, patch: { volumeDb } })
                    }
                    onCommit={() => {
                      if (dragSnapshotRef.current) {
                        commitUndoSnapshot(dragSnapshotRef.current);
                        dragSnapshotRef.current = null;
                      }
                    }}
                  />
                  <StudioMeter left={meters.masterL * 0.45} right={meters.masterR * 0.45} height={faderHeight} />
                </div>

                <div className="space-y-1 pt-0.5">
                  <div className="flex justify-center py-0.5 rounded studio-well">
                    <ScrubNumber
                      value={rb.volumeDb}
                      min={-60}
                      max={6}
                      step={0.5}
                      decimals={1}
                      suffix="dB"
                      className="text-[10px] text-[var(--text-primary)]"
                      onDragStart={() => {
                        dragSnapshotRef.current = structuredClone(useDawStore.getState().project);
                      }}
                      onChange={(volumeDb) =>
                        dispatchTransientCommand({ type: 'SET_RETURN_MIX', returnId: rb.id, patch: { volumeDb } })
                      }
                      onCommit={() => {
                        if (dragSnapshotRef.current) {
                          commitUndoSnapshot(dragSnapshotRef.current);
                          dragSnapshotRef.current = null;
                        }
                      }}
                    />
                  </div>
                  <button
                    onClick={() => dispatchCommand({ type: 'SET_RETURN_MIX', returnId: rb.id, patch: { mute: !rb.mute } })}
                    className={`w-full py-0.5 rounded text-[10px] font-mono-tabular font-semibold ${
                      rb.mute
                        ? 'bg-amber-500/20 text-amber-400 border border-amber-500/50'
                        : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                    }`}
                  >
                    M
                  </button>
                  <div
                    className="px-1.5 py-0.5 rounded text-center text-[10px] font-medium text-[var(--text-primary)] truncate border-t-2"
                    style={{ borderTopColor: rb.color, backgroundColor: 'var(--bg-elevated)' }}
                  >
                    {rb.name.split('·')[0].trim()}
                  </div>
                </div>
              </div>
            );
          })}
          </div>
        </div>

        {/* Fixed Right Master Bus Strip */}
        <div
          onDragOver={(e) => {
            const payload = getActiveDragPayload();
            if (payload?.kind === 'fx') {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
              if (dropBusKey !== 'master') setDropBusKey('master');
            }
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node) && dropBusKey === 'master') {
              setDropBusKey(null);
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            handleStripDrop(e, 'master', 'master');
          }}
          className={`w-[128px] shrink-0 border-l border-[var(--border-strong)] bg-[var(--bg-panel)] px-2.5 py-1.5 flex flex-col justify-between z-10 ${
            dropBusKey === 'master' ? 'ring-1 ring-inset ring-[var(--accent)]' : ''
          }`}
        >
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-primary)]">
                Master
              </span>
              <button
                onClick={() =>
                  dispatchCommand({ type: 'SET_MASTER_MIX', patch: { mono: !activeProject.master.mono } })
                }
                title="Toggle Mono Compatibility Check"
                className={`px-1.5 py-0.5 rounded text-[9px] font-mono-tabular border transition-colors ${
                  activeProject.master.mono
                    ? 'bg-amber-500/20 text-amber-400 border-amber-500/50'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                }`}
              >
                MONO
              </button>
            </div>

            {/* Interactive Master Bus FX Inserts + Quick + */}
            <div className="h-[38px] space-y-[2px] studio-well rounded-md p-1 overflow-hidden relative group/rack">
              {activeProject.master.fxChain.slice(0, 2).map((fx) => (
                <div
                  key={fx.id}
                  className="flex items-center gap-1 px-1 py-[1px] rounded bg-[var(--bg-elevated)] text-[9px] leading-tight"
                >
                  <button
                    onClick={() => dispatchCommand({ type: 'TOGGLE_MASTER_FX_BYPASS', fxInstanceId: fx.id })}
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: fx.bypassed ? 'var(--text-muted)' : 'var(--meter-green)' }}
                  />
                  <button
                    onClick={() => {
                      setSelectedBusId('master');
                      setBottomTab('fx_chain');
                    }}
                    className="truncate text-left flex-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    {fx.name}
                  </button>
                </div>
              ))}
              <button
                onClick={(e) => openInsertPopover(e, 'master', 'master')}
                title="Add Insert FX to Master"
                className="opacity-0 group-hover/rack:opacity-100 absolute right-0.5 bottom-0.5 w-4 h-4 rounded bg-[var(--bg-panel)] border border-[var(--border-strong)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--accent)] transition-opacity"
              >
                <Plus className="w-2.5 h-2.5" />
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-[96px] flex items-center justify-center gap-2.5 py-1">
            <StudioFader
              valueDb={activeProject.master.volumeDb}
              height={masterFaderHeight}
              accentColor="var(--accent)"
              onDragStart={() => {
                dragSnapshotRef.current = structuredClone(useDawStore.getState().project);
              }}
              onChange={(volumeDb) => dispatchTransientCommand({ type: 'SET_MASTER_MIX', patch: { volumeDb } })}
              onCommit={() => {
                if (dragSnapshotRef.current) {
                  commitUndoSnapshot(dragSnapshotRef.current);
                  dragSnapshotRef.current = null;
                }
              }}
            />
            <StudioMeter left={meters.masterL} right={meters.masterR} height={masterFaderHeight} />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between px-1.5 py-0.5 rounded studio-well font-mono-tabular text-[10px]">
              <span className="text-[var(--text-muted)]">Fader</span>
              <ScrubNumber
                value={activeProject.master.volumeDb}
                min={-60}
                max={6}
                step={0.5}
                decimals={1}
                suffix="dB"
                className="text-[10px] text-[var(--text-primary)]"
                onDragStart={() => {
                  dragSnapshotRef.current = structuredClone(useDawStore.getState().project);
                }}
                onChange={(volumeDb) => dispatchTransientCommand({ type: 'SET_MASTER_MIX', patch: { volumeDb } })}
                onCommit={() => {
                  if (dragSnapshotRef.current) {
                    commitUndoSnapshot(dragSnapshotRef.current);
                    dragSnapshotRef.current = null;
                  }
                }}
              />
            </div>
            <div className="flex items-center justify-between px-1.5 py-0.5 rounded studio-well font-mono-tabular text-[10px]">
              <span className="text-[var(--text-muted)]">Peak</span>
              <span className={masterPeak > 0.92 ? 'text-red-500 font-semibold' : 'text-[var(--text-primary)]'}>
                {levelToDbText(masterPeak)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Quick + Insert FX Portal Popover */}
      {insertPopover &&
        createPortal(
          <div
            ref={insertPopoverRef}
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              left: insertPopover.x,
              top: insertPopover.y,
              boxShadow: 'var(--shadow-popover)',
            }}
            className="fixed z-50 w-[168px] rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)]/95 backdrop-blur-md py-1"
          >
            <div className="px-2.5 py-1 border-b border-[var(--border-subtle)] text-[9.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Add Insert FX
            </div>
            <div className="max-h-[212px] overflow-y-auto py-0.5">
              {FX_LIBRARY.map((fx) => (
                <button
                  key={fx.id}
                  onClick={() => {
                    if (insertPopover.busType === 'master') {
                      dispatchCommand({ type: 'ADD_MASTER_FX', fxTypeId: fx.id });
                    } else if (insertPopover.busType === 'return') {
                      dispatchCommand({ type: 'ADD_RETURN_FX', returnId: insertPopover.busId, fxTypeId: fx.id });
                    } else {
                      dispatchCommand({ type: 'ADD_TRACK_FX', trackId: insertPopover.busId, fxTypeId: fx.id });
                    }
                    setInsertPopover(null);
                  }}
                  className="w-full px-2.5 py-1 flex items-center justify-between text-left text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <span className="truncate">{fx.name}</span>
                  <Plus className="w-3 h-3 shrink-0 text-[var(--text-muted)]" />
                </button>
              ))}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
