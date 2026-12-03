import React, { useMemo, useState } from 'react';
import { Layers, Plus, Search, Sparkles } from 'lucide-react';
import { FX_CHAIN_PRESETS, FX_LIBRARY } from '../../data/fxLibrary';
import { useDawStore } from '../../store/useDawStore';
import type { FxCategory } from '../../types/daw';
import { clearActiveDragPayload, setDragPayload } from '../../utils/dnd';

const FX_CATS: ('All' | FxCategory | 'Chains')[] = [
  'All',
  'Chains',
  'EQ & Filter',
  'Dynamics',
  'Space',
  'Modulation',
  'Color',
];

export const EffectsLibraryPanel: React.FC = () => {
  const tracks = useDawStore((s) => s.project.tracks);
  const selectedTrackId = useDawStore((s) => s.selection.trackId);
  const customChainPresets = useDawStore((s) => s.customChainPresets);
  const dispatchCommand = useDawStore((s) => s.dispatchCommand);

  const [query, setQuery] = useState('');
  const [cat, setCat] = useState<'All' | FxCategory | 'Chains'>('All');

  const activeTrack = tracks.find((t) => t.id === selectedTrackId) ?? tracks[0];

  const filteredFx = useMemo(() => {
    if (cat === 'Chains') return [];
    const q = query.trim().toLowerCase();
    return FX_LIBRARY.filter((fx) => {
      if (cat !== 'All' && fx.category !== cat) return false;
      if (!q) return true;
      return fx.name.toLowerCase().includes(q) || fx.description.toLowerCase().includes(q);
    });
  }, [query, cat]);

  const filteredChains = useMemo(() => {
    if (cat !== 'All' && cat !== 'Chains') return [];
    const q = query.trim().toLowerCase();
    return [...customChainPresets, ...FX_CHAIN_PRESETS].filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.tags.some((t) => t.includes(q)) ||
        c.description.toLowerCase().includes(q),
    );
  }, [query, cat, customChainPresets]);

  return (
    <div className="flex flex-col h-full">
      <div className="h-10 px-3 flex items-center justify-between border-b border-[var(--border-subtle)] shrink-0">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          Effects & Chains
        </span>
        {activeTrack && (
          <span className="text-[10.5px] text-[var(--text-muted)] truncate max-w-[100px]">
            → {activeTrack.name}
          </span>
        )}
      </div>

      <div className="p-2.5 space-y-2 border-b border-[var(--border-subtle)] shrink-0">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search EQ, tape, reverb, chain..."
            className="w-full pl-8 pr-2.5 py-1.5 rounded-md bg-[var(--bg-input)] border border-[var(--border-subtle)] focus:border-[var(--accent)] outline-none text-[11.5px] text-[var(--text-primary)]"
          />
        </div>
        <div className="flex flex-wrap gap-1">
          {FX_CATS.map((c) => (
            <button
              key={c}
              onClick={() => setCat(c)}
              className={`px-2 py-0.5 rounded text-[10.5px] border transition-colors ${
                cat === c
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)]/50 text-[var(--accent)] font-medium'
                  : 'bg-[var(--bg-elevated)] border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-2">
        {filteredChains.length > 0 && (
          <div className="space-y-1.5">
            <div className="px-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <Layers className="w-3 h-3" />
              <span>Track Chain Presets</span>
            </div>
            {filteredChains.map((chain) => {
              const isBuiltin = FX_CHAIN_PRESETS.some((p) => p.id === chain.id);
              return (
              <div
                key={chain.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'copy';
                  setDragPayload(e.dataTransfer, {
                    kind: 'fx_chain',
                    chainPresetId: chain.id,
                    name: chain.name,
                    isCustom: !isBuiltin,
                  });
                }}
                onDragEnd={() => clearActiveDragPayload()}
                title="Drag to Track, Mixer, or FX Rack to apply chain"
                className="p-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] cursor-grab active:cursor-grabbing"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-[var(--text-primary)] truncate">
                    {chain.name}
                  </span>
                  {activeTrack && (
                    <button
                      onClick={() => {
                        if (isBuiltin) {
                          dispatchCommand({
                            type: 'APPLY_FX_CHAIN_PRESET',
                            trackId: activeTrack.id,
                            chainPresetId: chain.id,
                          });
                        } else {
                          chain.effects.forEach((ef) =>
                            dispatchCommand({
                              type: 'ADD_TRACK_FX',
                              trackId: activeTrack.id,
                              fxTypeId: ef.fxTypeId,
                              presetName: ef.presetName,
                            }),
                          );
                        }
                      }}
                      className="px-2 py-0.5 rounded text-[10.5px] bg-[var(--accent-soft)] text-[var(--accent)] hover:opacity-90 shrink-0"
                    >
                      Apply
                    </button>
                  )}
                </div>
                <p className="mt-1 text-[10.5px] text-[var(--text-secondary)]">{chain.description}</p>
              </div>
              );
            })}
          </div>
        )}

        {filteredFx.length > 0 && (
          <div className="space-y-1.5">
            <div className="px-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <Sparkles className="w-3 h-3" />
              <span>DSP Effect Units</span>
            </div>
            {filteredFx.map((fx) => (
              <div
                key={fx.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'copy';
                  setDragPayload(e.dataTransfer, {
                    kind: 'fx',
                    fxTypeId: fx.id,
                    name: fx.name,
                  });
                }}
                onDragEnd={() => clearActiveDragPayload()}
                title="Drag to Track, Mixer, or FX Rack to insert"
                className="p-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] cursor-grab active:cursor-grabbing"
              >
                <div className="flex items-center justify-between gap-1">
                  <div>
                    <div className="text-[12px] font-medium text-[var(--text-primary)]">{fx.name}</div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {fx.category} · {fx.presets.length} presets
                    </div>
                  </div>
                  {activeTrack && (
                    <button
                      onClick={() =>
                        dispatchCommand({
                          type: 'ADD_TRACK_FX',
                          trackId: activeTrack.id,
                          fxTypeId: fx.id,
                        })
                      }
                      className="flex items-center gap-0.5 px-2 py-1 rounded text-[10.5px] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add</span>
                    </button>
                  )}
                </div>
                <p className="mt-1 text-[10.5px] text-[var(--text-secondary)]">{fx.description}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
