import React, { useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, BookmarkPlus, GripVertical, Music2, Plus, Power, Trash2 } from 'lucide-react';
import { FX_CHAIN_PRESETS, FX_LIBRARY } from '../data/fxLibrary';
import { useDawStore } from '../store/useDawStore';
import { audioEngine } from '../engine/audioEngine';
import type { Project, TrackFxInstance } from '../types/daw';
import { clearActiveDragPayload, getActiveDragPayload, getDragPayload, setDragPayload } from '../utils/dnd';
import { StudioKnob } from './ui/StudioKnob';
import { StudioSelect } from './ui/StudioSelect';

const DspVisualizer: React.FC<{ fx: TrackFxInstance; meterLevel: number; color: string }> = ({
  fx,
  meterLevel,
  color,
}) => {
  const paramMap = Object.fromEntries(fx.params.map((p) => [p.id, p.value]));
  const stroke = fx.bypassed ? 'var(--text-muted)' : color;

  if (fx.fxTypeId === 'fx_eq') {
    const hpf = paramMap.hpf ?? 80;
    const low = paramMap.lowGain ?? 0;
    const mid = paramMap.midGain ?? 0;
    const high = paramMap.highGain ?? 0;
    const hpfX = Math.max(8, Math.min(55, (hpf / 400) * 55));
    const yMid = 18;
    const yLow = yMid - low * 1.0;
    const yMidPt = yMid - mid * 1.0;
    const yHigh = yMid - high * 1.0;
    const d = `M 2 34 Q ${hpfX * 0.6} ${yLow}, ${hpfX} ${yLow} C 80 ${yLow}, 95 ${yMidPt}, 110 ${yMidPt} C 135 ${yMidPt}, 160 ${yHigh}, 196 ${yHigh}`;
    return (
      <svg viewBox="0 0 200 36" className="w-full h-9 rounded-md studio-well block">
        <line x1="0" y1="18" x2="200" y2="18" stroke="var(--grid-line)" strokeWidth="1" />
        <path d={d} fill="none" stroke={stroke} strokeWidth="1.8" />
      </svg>
    );
  }

  if (fx.fxTypeId === 'fx_filter') {
    const cutoff = paramMap.cutoff ?? 4200;
    const res = paramMap.res ?? 18;
    const cx = 24 + (Math.log10(Math.max(80, cutoff) / 80) / Math.log10(18000 / 80)) * 150;
    const peakY = Math.max(4, 16 - (res / 90) * 12);
    const d = `M 4 16 L ${Math.max(10, cx - 20)} 16 Q ${cx} ${peakY}, ${Math.min(196, cx + 18)} 32 L 196 32`;
    return (
      <svg viewBox="0 0 200 36" className="w-full h-9 rounded-md studio-well block">
        <line x1="0" y1="18" x2="200" y2="18" stroke="var(--grid-line)" strokeWidth="1" />
        <path d={d} fill="none" stroke={stroke} strokeWidth="1.8" />
      </svg>
    );
  }

  if (fx.fxTypeId === 'fx_comp' || fx.fxTypeId === 'fx_limiter') {
    const thresh = paramMap.threshold ?? -16;
    const ratio = paramMap.ratio ?? 3;
    const kneeX = Math.max(40, Math.min(140, 140 + thresh * 2));
    const endY = Math.max(5, 32 - ((180 - kneeX) / Math.max(1.2, ratio)) * 0.42);
    const grWidth = fx.bypassed ? 0 : Math.min(48, meterLevel * 44);
    return (
      <svg viewBox="0 0 200 36" className="w-full h-9 rounded-md studio-well block">
        <line x1="20" y1="32" x2="180" y2="4" stroke="var(--grid-line)" strokeDasharray="3 3" />
        <polyline
          points={`20,32 ${kneeX},${32 - (kneeX - 20) * 0.22} 180,${endY}`}
          fill="none"
          stroke={stroke}
          strokeWidth="1.8"
        />
        <text x="8" y="12" fill="var(--text-muted)" fontSize="8" fontFamily="monospace">
          GR
        </text>
        <rect x="24" y="6" width="48" height="5" rx="1" fill="var(--meter-bg)" />
        <rect x="24" y="6" width={grWidth} height="5" rx="1" fill="var(--meter-amber)" />
      </svg>
    );
  }

  if (fx.fxTypeId === 'fx_reverb' || fx.fxTypeId === 'fx_delay') {
    const decay = paramMap.decay ?? 2.0;
    const fb = paramMap.feedback ?? 35;
    const bars = fx.fxTypeId === 'fx_delay' ? 6 : 12;
    const strength = fx.fxTypeId === 'fx_delay' ? fb / 100 : Math.min(1, decay / 5);
    return (
      <svg viewBox="0 0 200 36" className="w-full h-9 rounded-md studio-well block">
        {Array.from({ length: bars }).map((_, idx) => {
          const x = 14 + idx * (172 / bars);
          const h = Math.max(3, 27 * Math.pow(0.65 + strength * 0.24, idx));
          return (
            <rect
              key={idx}
              x={x}
              y={32 - h}
              width={fx.fxTypeId === 'fx_delay' ? 8 : 5}
              height={h}
              rx={1}
              fill={stroke}
              opacity={0.85 - idx * 0.05}
            />
          );
        })}
      </svg>
    );
  }

  const wobble = paramMap.wobble ?? paramMap.depth ?? paramMap.drive ?? 30;
  const amp = 4 + (wobble / 100) * 10;
  const pts = Array.from({ length: 28 })
    .map((_, i) => {
      const x = 6 + (i / 27) * 188;
      const y = 18 + Math.sin(i * 0.55) * amp;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg viewBox="0 0 200 36" className="w-full h-9 rounded-md studio-well block">
      <line x1="0" y1="18" x2="200" y2="18" stroke="var(--grid-line)" strokeWidth="1" />
      <polyline points={pts} fill="none" stroke={stroke} strokeWidth="1.8" />
    </svg>
  );
};

const InstrumentEnvelopeSvg: React.FC<{ macros: Record<string, number>; color: string }> = ({
  macros,
  color,
}) => {
  const atk = Math.max(4, ((macros.attack ?? 10) / 100) * 52);
  const rel = Math.max(12, ((macros.release ?? 45) / 100) * 60);
  const tone = (macros.tone ?? macros.cutoff ?? 60) / 100;
  const peakY = 6 + (1 - tone) * 10;
  const d = `M 6 32 L ${6 + atk} ${peakY} L ${130} ${peakY + 5} L ${Math.min(194, 130 + rel)} 32`;
  return (
    <svg viewBox="0 0 200 36" className="w-full h-9 rounded-md studio-well block">
      <path d={`${d} L 6 32 Z`} fill={color} opacity="0.14" />
      <path d={d} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
};

export const FxChainView: React.FC = () => {
  const project = useDawStore((s) => s.project);
  const pendingDiff = useDawStore((s) => s.pendingDiff);
  const previewingOriginal = useDawStore((s) => s.previewingOriginal);
  const selectedTrackId = useDawStore((s) => s.selection.trackId);
  const selectedBusId = useDawStore((s) => s.selectedBusId);
  const soundLibrary = useDawStore((s) => s.soundLibrary);
  const customChainPresets = useDawStore((s) => s.customChainPresets);
  const trackMeters = useDawStore((s) => s.meters.tracks);

  const setSelectedBusId = useDawStore((s) => s.setSelectedBusId);
  const saveCustomChainPreset = useDawStore((s) => s.saveCustomChainPreset);
  const dispatchCommand = useDawStore((s) => s.dispatchCommand);
  const dispatchTransientCommand = useDawStore((s) => s.dispatchTransientCommand);
  const commitUndoSnapshot = useDawStore((s) => s.commitUndoSnapshot);
  const setLeftTab = useDawStore((s) => s.setLeftTab);

  const [savedNotice, setSavedNotice] = useState(false);
  const [rackDropActive, setRackDropActive] = useState(false);
  const [fxDropTarget, setFxDropTarget] = useState<{ fxId: string; side: 'left' | 'right' } | null>(null);
  const dragSnapshotRef = useRef<Project | null>(null);

  const activeProject = previewingOriginal && pendingDiff ? pendingDiff.beforeProject : project;
  const track = activeProject.tracks.find((t) => t.id === selectedTrackId) ?? activeProject.tracks[0];
  const returnBus = selectedBusId && selectedBusId !== 'master'
    ? activeProject.returnBuses.find((r) => r.id === selectedBusId)
    : undefined;
  const isMaster = selectedBusId === 'master';

  const activeChain: TrackFxInstance[] = isMaster
    ? activeProject.master.fxChain
    : returnBus
      ? returnBus.fxChain
      : (track?.fxChain ?? []);
  const activeColor = isMaster ? 'var(--accent)' : returnBus ? returnBus.color : (track?.color ?? '#60a5fa');
  const activeLabel = isMaster ? 'Master Bus' : returnBus ? returnBus.name : (track?.name ?? 'Track');
  const busKey = isMaster ? 'master' : returnBus ? returnBus.id : (track?.id ?? 'track');

  const handleRackDrop = (e: React.DragEvent) => {
    const payload = getDragPayload(e.dataTransfer);
    setRackDropActive(false);
    setFxDropTarget(null);
    clearActiveDragPayload();
    if (!payload) return;

    if (payload.kind === 'fx') {
      if (isMaster) dispatchCommand({ type: 'ADD_MASTER_FX', fxTypeId: payload.fxTypeId });
      else if (returnBus) dispatchCommand({ type: 'ADD_RETURN_FX', returnId: returnBus.id, fxTypeId: payload.fxTypeId });
      else if (track) dispatchCommand({ type: 'ADD_TRACK_FX', trackId: track.id, fxTypeId: payload.fxTypeId });
      return;
    }

    if (payload.kind === 'fx_chain' && !isMaster && !returnBus && track) {
      if (!payload.isCustom) {
        dispatchCommand({
          type: 'APPLY_FX_CHAIN_PRESET',
          trackId: track.id,
          chainPresetId: payload.chainPresetId,
        });
      } else {
        const custom = customChainPresets.find((c) => c.id === payload.chainPresetId);
        if (custom && custom.effects.length > 0) {
          const before = structuredClone(useDawStore.getState().project);
          custom.effects.forEach((ef) =>
            dispatchTransientCommand({
              type: 'ADD_TRACK_FX',
              trackId: track.id,
              fxTypeId: ef.fxTypeId,
              presetName: ef.presetName,
            }),
          );
          commitUndoSnapshot(before);
        }
      }
      return;
    }

    if (payload.kind === 'sound' && !isMaster && !returnBus && track) {
      const before = structuredClone(useDawStore.getState().project);
      dispatchTransientCommand({
        type: 'SET_TRACK_INSTRUMENT',
        trackId: track.id,
        instrumentId: payload.soundId,
      });
      if (payload.bank !== undefined && payload.program !== undefined) {
        dispatchTransientCommand({
          type: 'SET_TRACK_PRESET',
          trackId: track.id,
          bank: payload.bank,
          program: payload.program,
        });
      }
      commitUndoSnapshot(before);
    }
  };

  const beforeTrack = pendingDiff?.beforeProject.tracks.find((t) => t.id === track?.id);
  const instrument = track ? soundLibrary.find((s) => s.id === track.instrumentId) ?? soundLibrary[0] : undefined;
  const instrumentChanged = Boolean(
    !isMaster &&
      !returnBus &&
      pendingDiff &&
      beforeTrack &&
      (beforeTrack.instrumentId !== track?.instrumentId ||
        beforeTrack.bank !== track?.bank ||
        beforeTrack.program !== track?.program),
  );
  const meterLevel = !isMaster && !returnBus && track ? (trackMeters[track.id] ?? 0) : 0;

  return (
    <div className="h-full flex flex-col bg-[var(--bg-app)] overflow-hidden">
      {/* Top Strip: Bus/Track Target Switcher + Quick Presets */}
      <div className="h-8 px-3 flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] shrink-0 whitespace-nowrap overflow-hidden">
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center bg-[var(--bg-elevated)] rounded-md p-0.5 border border-[var(--border-subtle)]">
            <button
              onClick={() => setSelectedBusId(null)}
              className={`px-2 py-0.5 rounded text-[10.5px] transition-colors ${
                !selectedBusId ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium' : 'text-[var(--text-muted)]'
              }`}
            >
              {track?.name ?? 'Track'}
            </button>
            {activeProject.returnBuses.map((rb) => (
              <button
                key={rb.id}
                onClick={() => setSelectedBusId(rb.id)}
                className={`px-2 py-0.5 rounded text-[10.5px] transition-colors ${
                  selectedBusId === rb.id
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {rb.name.split('·')[0].trim()}
              </button>
            ))}
            <button
              onClick={() => setSelectedBusId('master')}
              className={`px-2 py-0.5 rounded text-[10.5px] transition-colors ${
                isMaster ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              Master
            </button>
          </div>

          <span className="text-[10.5px] font-mono-tabular text-[var(--text-muted)]">
            ({activeChain.length} FX)
          </span>
        </div>

        {!isMaster && !returnBus && track && (
          <div className="flex items-center gap-1.5 overflow-x-auto">
            <button
              onClick={() => {
                saveCustomChainPreset(`${track.name} Chain`, track.id);
                setSavedNotice(true);
                setTimeout(() => setSavedNotice(false), 1500);
              }}
              className="flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] bg-[var(--accent-soft)] text-[var(--accent)] hover:opacity-90 shrink-0"
            >
              <BookmarkPlus className="w-3 h-3" />
              <span>{savedNotice ? 'Saved!' : 'Save Chain'}</span>
            </button>
            {FX_CHAIN_PRESETS.map((preset) => (
              <button
                key={preset.id}
                onClick={() =>
                  dispatchCommand({
                    type: 'APPLY_FX_CHAIN_PRESET',
                    trackId: track.id,
                    chainPresetId: preset.id,
                  })
                }
                className="px-2 py-0.5 rounded text-[10.5px] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0 transition-colors"
              >
                {preset.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Horizontal Modular Device Rack */}
      <div
        onDragOver={(e) => {
          const payload = getActiveDragPayload();
          if (!payload) return;
          if (payload.kind === 'fx' || payload.kind === 'fx_chain' || payload.kind === 'sound') {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            if (!rackDropActive) setRackDropActive(true);
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
            setRackDropActive(false);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          handleRackDrop(e);
        }}
        className={`flex-1 flex items-stretch gap-1.5 px-3 py-2 overflow-x-auto overflow-y-hidden transition-colors ${
          rackDropActive ? 'bg-[var(--accent-soft)]/30 ring-1 ring-inset ring-[var(--accent)]' : ''
        }`}
      >
        {/* Instrument Module (Only on Track mode) */}
        {!isMaster && !returnBus && track && instrument && (
          <div
            style={{ backgroundColor: 'var(--bg-rack)' }}
            className={`w-[238px] shrink-0 rounded-lg border p-2.5 flex flex-col justify-between ${
              instrumentChanged ? 'border-emerald-500/70' : 'border-[var(--border-strong)]'
            }`}
          >
            <div className="flex items-center justify-between gap-1.5">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[9.5px] font-mono-tabular uppercase px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)]">
                    {instrument.source}
                  </span>
                  <span className="text-[10px] font-mono-tabular text-[var(--text-muted)]">
                    {instrument.pitchRange[0]}–{instrument.pitchRange[1]}
                  </span>
                </div>
                <div className="mt-1 text-[12px] font-semibold text-[var(--text-primary)] truncate">
                  {instrument.name}
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() =>
                    audioEngine.auditionInstrument(instrument, {
                      chord: true,
                      keyRoot: activeProject.meta.keyRoot,
                      scale: activeProject.meta.scale,
                      bank: track.bank ?? instrument.bank,
                      program: track.program ?? instrument.program,
                      isDrums: track.type === 'drums' || (track.bank ?? instrument.bank) === 128,
                    })
                  }
                  title="Audition Instrument in Key"
                  className="p-1.5 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                >
                  <Music2 className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setLeftTab('sounds')}
                  className="px-2 py-1 rounded-md text-[10.5px] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  Swap
                </button>
              </div>
            </div>

            {instrument.presets && instrument.presets.length > 1 && (
              <div className="my-1">
                <StudioSelect
                  size="sm"
                  className="w-full"
                  value={`${track.bank ?? instrument.bank ?? instrument.presets[0].bank}:${track.program ?? instrument.program ?? instrument.presets[0].program}`}
                  options={instrument.presets.map((p) => ({
                    value: `${p.bank}:${p.program}`,
                    label: `B${p.bank}:P${p.program} · ${p.name}`,
                  }))}
                  onChange={(val) => {
                    const [b, p] = val.split(':').map(Number);
                    dispatchCommand({
                      type: 'SET_TRACK_PRESET',
                      trackId: track.id,
                      bank: b,
                      program: p,
                    });
                  }}
                />
              </div>
            )}

            <InstrumentEnvelopeSvg macros={track.instrumentMacros} color={track.color} />

            <div className="grid grid-cols-4 gap-1 pt-1">
              {instrument.defaultMacros.slice(0, 4).map((macro) => {
                const val = track.instrumentMacros[macro.id] ?? macro.value;
                return (
                  <StudioKnob
                    key={macro.id}
                    size={28}
                    value={val}
                    min={macro.min}
                    max={macro.max}
                    defaultValue={macro.value}
                    label={macro.name}
                    unit={macro.unit}
                    accentColor={track.color}
                    onDragStart={() => {
                      dragSnapshotRef.current = structuredClone(useDawStore.getState().project);
                    }}
                    onChange={(v) =>
                      dispatchTransientCommand({
                        type: 'SET_INSTRUMENT_MACRO',
                        trackId: track.id,
                        macroId: macro.id,
                        value: v,
                      })
                    }
                    onCommit={() => {
                      if (dragSnapshotRef.current) {
                        commitUndoSnapshot(dragSnapshotRef.current);
                        dragSnapshotRef.current = null;
                      }
                    }}
                  />
                );
              })}
            </div>
          </div>
        )}

        {/* FX Chain Devices (Works uniformly for Track, Return A/B, and Master!) */}
        {activeChain.map((fx, idx) => {
          const def = FX_LIBRARY.find((f) => f.id === fx.fxTypeId);
          const isNewFx = Boolean(
            !isMaster &&
              !returnBus &&
              pendingDiff &&
              beforeTrack &&
              !beforeTrack.fxChain.some((bf) => bf.id === fx.id),
          );
          const presetOptions = (def?.presets ?? []).map((p) => ({ value: p.name, label: p.name }));
          if (!presetOptions.some((o) => o.value === fx.presetName)) {
            presetOptions.unshift({ value: fx.presetName, label: `* ${fx.presetName}` });
          }

          const allKnobsCount = fx.params.length + 1;
          const colsClass = allKnobsCount >= 5 ? 'grid-cols-5' : 'grid-cols-4';
          const cardWidth = allKnobsCount >= 5 ? 'w-[258px]' : 'w-[222px]';

          return (
            <React.Fragment key={fx.id}>
              {(idx > 0 || (!isMaster && !returnBus)) && (
                <div className="flex items-center shrink-0 text-[var(--border-strong)]">
                  <div className="w-2 h-[1.5px] bg-current" />
                  <div
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: fx.bypassed ? 'var(--text-muted)' : activeColor }}
                  />
                  <div className="w-2 h-[1.5px] bg-current" />
                </div>
              )}

              <div
                style={{ backgroundColor: 'var(--bg-rack)' }}
                draggable
                onDragStart={(e) => {
                  const target = e.target as HTMLElement | null;
                  if (target?.closest('button, input, [data-no-drag]')) {
                    e.preventDefault();
                    return;
                  }
                  e.dataTransfer.effectAllowed = 'move';
                  setDragPayload(e.dataTransfer, {
                    kind: 'fx_instance',
                    busKey,
                    fxInstanceId: fx.id,
                    index: idx,
                  });
                }}
                onDragEnd={() => {
                  setFxDropTarget(null);
                  clearActiveDragPayload();
                }}
                onDragOver={(e) => {
                  const payload = getActiveDragPayload();
                  if (payload?.kind === 'fx_instance' && payload.busKey === busKey && payload.fxInstanceId !== fx.id) {
                    e.preventDefault();
                    e.stopPropagation();
                    e.dataTransfer.dropEffect = 'move';
                    const rect = e.currentTarget.getBoundingClientRect();
                    const side = e.clientX - rect.left > rect.width / 2 ? 'right' : 'left';
                    if (fxDropTarget?.fxId !== fx.id || fxDropTarget?.side !== side) {
                      setFxDropTarget({ fxId: fx.id, side });
                    }
                  }
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node) && fxDropTarget?.fxId === fx.id) {
                    setFxDropTarget(null);
                  }
                }}
                onDrop={(e) => {
                  const payload = getDragPayload(e.dataTransfer);
                  if (payload?.kind === 'fx_instance' && payload.busKey === busKey) {
                    e.preventDefault();
                    e.stopPropagation();
                    setFxDropTarget(null);
                    clearActiveDragPayload();
                    if (payload.fxInstanceId === fx.id) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const dropRight = e.clientX - rect.left > rect.width / 2;
                    let targetIndex = dropRight ? idx + 1 : idx;
                    if (payload.index < targetIndex) targetIndex -= 1;
                    targetIndex = Math.max(0, Math.min(activeChain.length - 1, targetIndex));
                    if (payload.index !== targetIndex) {
                      if (isMaster) {
                        dispatchCommand({
                          type: 'REORDER_MASTER_FX',
                          fxInstanceId: payload.fxInstanceId,
                          targetIndex,
                        });
                      } else if (returnBus) {
                        dispatchCommand({
                          type: 'REORDER_RETURN_FX',
                          returnId: returnBus.id,
                          fxInstanceId: payload.fxInstanceId,
                          targetIndex,
                        });
                      } else if (track) {
                        dispatchCommand({
                          type: 'REORDER_TRACK_FX',
                          trackId: track.id,
                          fxInstanceId: payload.fxInstanceId,
                          targetIndex,
                        });
                      }
                    }
                  }
                }}
                className={`${cardWidth} relative shrink-0 rounded-lg border p-2.5 flex flex-col justify-between transition-opacity ${
                  fx.bypassed ? 'opacity-55' : ''
                } ${isNewFx ? 'border-emerald-500/70' : 'border-[var(--border-subtle)]'}`}
              >
                {fxDropTarget?.fxId === fx.id && (
                  <div
                    className={`absolute top-1 bottom-1 w-[2px] bg-[var(--accent)] z-20 pointer-events-none ${
                      fxDropTarget.side === 'left' ? 'left-0' : 'right-0'
                    }`}
                  />
                )}
                <div className="flex items-center justify-between gap-1 cursor-grab active:cursor-grabbing" title="Drag FX card to reorder">
                  <div className="flex items-center gap-1 min-w-0">
                    <GripVertical className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
                    <button
                      onClick={() => {
                        if (isMaster) {
                          dispatchCommand({ type: 'TOGGLE_MASTER_FX_BYPASS', fxInstanceId: fx.id });
                        } else if (returnBus) {
                          dispatchCommand({ type: 'TOGGLE_RETURN_FX_BYPASS', returnId: returnBus.id, fxInstanceId: fx.id });
                        } else if (track) {
                          dispatchCommand({ type: 'TOGGLE_TRACK_FX_BYPASS', trackId: track.id, fxInstanceId: fx.id });
                        }
                      }}
                      title="Bypass / Enable"
                      className={`p-1 rounded transition-colors ${
                        fx.bypassed
                          ? 'bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                          : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      }`}
                    >
                      <Power className="w-3 h-3" />
                    </button>
                    <span className="text-[11.5px] font-semibold text-[var(--text-primary)] truncate">
                      {fx.name}
                    </span>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      disabled={idx === 0}
                      onClick={() => {
                        if (isMaster) dispatchCommand({ type: 'REORDER_MASTER_FX', fxInstanceId: fx.id, direction: 'left' });
                        else if (returnBus) dispatchCommand({ type: 'REORDER_RETURN_FX', returnId: returnBus.id, fxInstanceId: fx.id, direction: 'left' });
                        else if (track) dispatchCommand({ type: 'REORDER_TRACK_FX', trackId: track.id, fxInstanceId: fx.id, direction: 'left' });
                      }}
                      className="p-0.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-muted)] disabled:opacity-25"
                    >
                      <ArrowLeft className="w-3 h-3" />
                    </button>
                    <button
                      disabled={idx === activeChain.length - 1}
                      onClick={() => {
                        if (isMaster) dispatchCommand({ type: 'REORDER_MASTER_FX', fxInstanceId: fx.id, direction: 'right' });
                        else if (returnBus) dispatchCommand({ type: 'REORDER_RETURN_FX', returnId: returnBus.id, fxInstanceId: fx.id, direction: 'right' });
                        else if (track) dispatchCommand({ type: 'REORDER_TRACK_FX', trackId: track.id, fxInstanceId: fx.id, direction: 'right' });
                      }}
                      className="p-0.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-muted)] disabled:opacity-25"
                    >
                      <ArrowRight className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => {
                        if (isMaster) dispatchCommand({ type: 'REMOVE_MASTER_FX', fxInstanceId: fx.id });
                        else if (returnBus) dispatchCommand({ type: 'REMOVE_RETURN_FX', returnId: returnBus.id, fxInstanceId: fx.id });
                        else if (track) dispatchCommand({ type: 'REMOVE_TRACK_FX', trackId: track.id, fxInstanceId: fx.id });
                      }}
                      className="p-0.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-red-400"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {/* Preset + Optional Compressor Sidechain Input */}
                <div className="flex items-center gap-1">
                  <StudioSelect
                    value={fx.presetName}
                    options={presetOptions}
                    className="flex-1 min-w-0"
                    onChange={(presetName) => {
                      if (isMaster) dispatchCommand({ type: 'APPLY_MASTER_FX_PRESET', fxInstanceId: fx.id, presetName });
                      else if (returnBus) dispatchCommand({ type: 'APPLY_RETURN_FX_PRESET', returnId: returnBus.id, fxInstanceId: fx.id, presetName });
                      else if (track) dispatchCommand({ type: 'APPLY_TRACK_FX_PRESET', trackId: track.id, fxInstanceId: fx.id, presetName });
                    }}
                  />
                  {!isMaster && !returnBus && track && fx.fxTypeId === 'fx_comp' && (
                    <StudioSelect
                      value={fx.sidechainSourceTrackId ?? ''}
                      options={[
                        { value: '', label: 'SC: Off' },
                        ...activeProject.tracks
                          .filter((t) => t.id !== track.id)
                          .map((t) => ({ value: t.id, label: `SC: ${t.name}` })),
                      ]}
                      onChange={(sourceTrackId) =>
                        dispatchCommand({
                          type: 'SET_FX_SIDECHAIN',
                          trackId: track.id,
                          fxInstanceId: fx.id,
                          sourceTrackId: sourceTrackId || null,
                        })
                      }
                    />
                  )}
                </div>

                <DspVisualizer fx={fx} meterLevel={meterLevel} color={activeColor} />

                {/* ALL FX Parameters Rendered (Zero Truncation!) + Mix */}
                <div data-no-drag="1" className={`grid ${colsClass} gap-0.5 pt-0.5`}>
                  {fx.params.map((p) => (
                    <StudioKnob
                      key={p.id}
                      size={26}
                      value={p.value}
                      min={p.min}
                      max={p.max}
                      step={p.step}
                      bipolar={p.min < 0 && p.max > 0}
                      label={p.name}
                      unit={p.unit}
                      accentColor={activeColor}
                      onDragStart={() => {
                        dragSnapshotRef.current = structuredClone(useDawStore.getState().project);
                      }}
                      onChange={(val) => {
                        if (isMaster) {
                          dispatchTransientCommand({ type: 'SET_MASTER_FX_PARAM', fxInstanceId: fx.id, paramId: p.id, value: val });
                        } else if (returnBus) {
                          dispatchTransientCommand({ type: 'SET_RETURN_FX_PARAM', returnId: returnBus.id, fxInstanceId: fx.id, paramId: p.id, value: val });
                        } else if (track) {
                          dispatchTransientCommand({ type: 'SET_TRACK_FX_PARAM', trackId: track.id, fxInstanceId: fx.id, paramId: p.id, value: val });
                        }
                      }}
                      onCommit={() => {
                        if (dragSnapshotRef.current) {
                          commitUndoSnapshot(dragSnapshotRef.current);
                          dragSnapshotRef.current = null;
                        }
                      }}
                    />
                  ))}
                  <StudioKnob
                    size={26}
                    value={fx.mix}
                    min={0}
                    max={100}
                    step={1}
                    defaultValue={100}
                    label="Mix"
                    unit="%"
                    accentColor="var(--accent)"
                    onDragStart={() => {
                      dragSnapshotRef.current = structuredClone(useDawStore.getState().project);
                    }}
                    onChange={(mix) => {
                      if (isMaster) dispatchTransientCommand({ type: 'SET_MASTER_FX_MIX', fxInstanceId: fx.id, mix });
                      else if (returnBus) dispatchTransientCommand({ type: 'SET_RETURN_FX_MIX', returnId: returnBus.id, fxInstanceId: fx.id, mix });
                      else if (track) dispatchTransientCommand({ type: 'SET_TRACK_FX_MIX', trackId: track.id, fxInstanceId: fx.id, mix });
                    }}
                    onCommit={() => {
                      if (dragSnapshotRef.current) {
                        commitUndoSnapshot(dragSnapshotRef.current);
                        dragSnapshotRef.current = null;
                      }
                    }}
                  />
                </div>
              </div>
            </React.Fragment>
          );
        })}

        <div className="flex items-center shrink-0 text-[var(--border-strong)]">
          <div className="w-2 h-[1.5px] bg-current" />
        </div>

        <div className="w-[154px] shrink-0 rounded-lg border border-dashed border-[var(--border-strong)] p-2.5 flex flex-col justify-between bg-[var(--bg-panel)]/50">
          <div className="text-[11px] font-medium text-[var(--text-secondary)] truncate">
            + Add to {activeLabel}
          </div>
          <div className="space-y-1 overflow-y-auto my-1.5 pr-0.5">
            {FX_LIBRARY.slice(0, 5).map((fx) => (
              <button
                key={fx.id}
                onClick={() => {
                  if (isMaster) dispatchCommand({ type: 'ADD_MASTER_FX', fxTypeId: fx.id });
                  else if (returnBus) dispatchCommand({ type: 'ADD_RETURN_FX', returnId: returnBus.id, fxTypeId: fx.id });
                  else if (track) dispatchCommand({ type: 'ADD_TRACK_FX', trackId: track.id, fxTypeId: fx.id });
                }}
                className="w-full flex items-center justify-between px-2 py-1 rounded text-[10.5px] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
              >
                <span className="truncate">{fx.name}</span>
                <Plus className="w-3 h-3 shrink-0 text-[var(--text-muted)]" />
              </button>
            ))}
          </div>
          <button
            onClick={() => setLeftTab('effects')}
            className="text-[10.5px] text-[var(--accent)] hover:underline text-left"
          >
            Browse {FX_LIBRARY.length} FX →
          </button>
        </div>
      </div>
    </div>
  );
};
