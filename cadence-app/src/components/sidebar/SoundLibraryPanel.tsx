import React, { useMemo, useState } from 'react';
import { Check, FolderPlus, Play, RefreshCw, Search, Star } from 'lucide-react';
import { useDawStore } from '../../store/useDawStore';
import { audioEngine } from '../../engine/audioEngine';
import type { SoundCategory, SoundLibraryItem } from '../../types/daw';
import { clearActiveDragPayload, setDragPayload } from '../../utils/dnd';
import { StudioSelect } from '../ui/StudioSelect';

const CATEGORIES: ('All' | SoundCategory)[] = ['All', 'Keys', 'Bass', 'Synth', 'Drums', 'Guitar', 'Strings', 'FX'];

export const SoundLibraryPanel: React.FC = () => {
  const soundLibrary = useDawStore((s) => s.soundLibrary);
  const libraryScanning = useDawStore((s) => s.libraryScanning);
  const selectedTrackId = useDawStore((s) => s.selection.trackId);
  const tracks = useDawStore((s) => s.project.tracks);
  const keyRoot = useDawStore((s) => s.project.meta.keyRoot);
  const scale = useDawStore((s) => s.project.meta.scale);
  const dispatchCommand = useDawStore((s) => s.dispatchCommand);
  const toggleSoundFavorite = useDawStore((s) => s.toggleSoundFavorite);
  const setImportLibraryOpen = useDawStore((s) => s.setImportLibraryOpen);
  const scanLocalSoundLibrary = useDawStore((s) => s.scanLocalSoundLibrary);

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'All' | SoundCategory>('All');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'fav' | 'builtin' | 'external'>('all');
  const [selectedPresets, setSelectedPresets] = useState<Record<string, { bank: number; program: number }>>({});

  const activeTrack = tracks.find((t) => t.id === selectedTrackId) ?? tracks[0];

  const handleLoadInstrument = (item: SoundLibraryItem, preset?: { bank: number; program: number }) => {
    if (!activeTrack) return;
    dispatchCommand({
      type: 'SET_TRACK_INSTRUMENT',
      trackId: activeTrack.id,
      instrumentId: item.id,
    });
    if (item.presets && item.presets.length > 1 && preset) {
      dispatchCommand({
        type: 'SET_TRACK_PRESET',
        trackId: activeTrack.id,
        bank: preset.bank,
        program: preset.program,
      });
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return soundLibrary.filter((item) => {
      if (category !== 'All' && item.category !== category) return false;
      if (sourceFilter === 'fav' && !item.favorite) return false;
      if (sourceFilter === 'builtin' && item.source !== 'builtin') return false;
      if (sourceFilter === 'external' && item.source === 'builtin') return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.source.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q)) ||
        (item.presets?.some((p) => p.name.toLowerCase().includes(q)) ?? false)
      );
    });
  }, [soundLibrary, query, category, sourceFilter]);

  return (
    <div className="flex flex-col h-full">
      <div className="h-10 px-3 flex items-center justify-between border-b border-[var(--border-subtle)] shrink-0">
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            Sound Library
          </span>
          <span className="text-[10px] font-mono-tabular text-[var(--text-muted)]">
            ({filtered.length})
          </span>
        </div>
        <div className="flex items-center gap-1">
          {window.cadenceDesktop && (
            <button
              onClick={() => void scanLocalSoundLibrary()}
              disabled={libraryScanning}
              title="Rescan D:\AIformusic & Custom Library Folders"
              className="p-1 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${libraryScanning ? 'animate-spin' : ''}`} />
            </button>
          )}
          <button
            onClick={() => setImportLibraryOpen(true)}
            title="Import SF2 / SF3 / FXP / SFZ / Samples"
            className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
          >
            <FolderPlus className="w-3 h-3" />
            <span>Import</span>
          </button>
        </div>
      </div>

      <div className="p-2.5 space-y-2 border-b border-[var(--border-subtle)] shrink-0">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search warm, lofi, sf2, sub..."
            className="w-full pl-8 pr-2.5 py-1.5 rounded-md bg-[var(--bg-input)] border border-[var(--border-subtle)] focus:border-[var(--accent)] outline-none text-[11.5px] text-[var(--text-primary)]"
          />
        </div>

        <div className="flex flex-wrap gap-1">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              onClick={() => setCategory(cat)}
              className={`px-2 py-0.5 rounded text-[10.5px] transition-colors border ${
                category === cat
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)]/50 text-[var(--accent)] font-medium'
                  : 'bg-[var(--bg-elevated)] border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 text-[10.5px]">
          {(['all', 'fav', 'builtin', 'external'] as const).map((src) => (
            <button
              key={src}
              onClick={() => setSourceFilter(src)}
              className={`px-1.5 py-0.5 rounded border transition-colors ${
                sourceFilter === src
                  ? 'border-[var(--accent)] text-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
              }`}
            >
              {src === 'all' ? 'All' : src === 'fav' ? '★ Fav' : src === 'builtin' ? 'Built-in' : 'SF2 / Packs'}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
        {filtered.map((item) => {
          const isLoaded = activeTrack?.instrumentId === item.id;
          const hasMultiPresets = Boolean(item.presets && item.presets.length > 1);
          const matchingPresets = (() => {
            if (!item.presets || item.presets.length <= 1) return [];
            const q = query.trim().toLowerCase();
            if (!q) return item.presets;
            const hits = item.presets.filter((p) => p.name.toLowerCase().includes(q));
            return hits.length > 0 ? hits : item.presets;
          })();
          const defaultPreset =
            hasMultiPresets && matchingPresets.length > 0
              ? (matchingPresets.find(
                  (p) =>
                    p.bank === (item.bank ?? item.presets![0].bank) &&
                    p.program === (item.program ?? item.presets![0].program),
                ) ?? matchingPresets[0])
              : { bank: item.bank ?? 0, program: item.program ?? 0 };
          const sel = selectedPresets[item.id] ?? {
            bank: defaultPreset.bank,
            program: defaultPreset.program,
          };
          const presetOptions =
            hasMultiPresets && item.presets
              ? (() => {
                  const list = matchingPresets.some(
                    (p) => p.bank === sel.bank && p.program === sel.program,
                  )
                    ? matchingPresets
                    : [
                        ...(item.presets.filter(
                          (p) => p.bank === sel.bank && p.program === sel.program,
                        )),
                        ...matchingPresets,
                      ];
                  return list.map((p) => ({
                    value: `${p.bank}:${p.program}`,
                    label: `B${p.bank}:P${p.program} · ${p.name}`,
                  }));
                })()
              : [];
          const auditionBank = hasMultiPresets ? sel.bank : item.bank;
          const auditionProgram = hasMultiPresets ? sel.program : item.program;

          return (
            <div
              key={item.id}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = 'copy';
                setDragPayload(e.dataTransfer, {
                  kind: 'sound',
                  soundId: item.id,
                  name: item.name,
                  category: item.category,
                  bank: auditionBank,
                  program: auditionProgram,
                });
              }}
              onDragEnd={() => clearActiveDragPayload()}
              onDoubleClick={() => handleLoadInstrument(item, hasMultiPresets ? sel : undefined)}
              title="Drag to Track Header (replace) or empty area (new Track) · Double-click to load"
              className={`p-2 rounded-lg border transition-colors cursor-grab active:cursor-grabbing ${
                isLoaded
                  ? 'bg-[var(--bg-active)] border-[var(--accent)]/60'
                  : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
              }`}
            >
              <div className="flex items-start justify-between gap-1.5">
                <div className="min-w-0">
                  <div className="text-[12px] font-medium text-[var(--text-primary)] truncate">
                    {item.name}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[10px] font-mono-tabular text-[var(--text-muted)]">
                    <span>{item.category}</span>
                    <span>·</span>
                    <span
                      className={`uppercase ${
                        item.source === 'surge'
                          ? 'text-violet-400 font-semibold'
                          : item.source === 'sf2'
                            ? 'text-sky-400 font-semibold'
                            : ''
                      }`}
                    >
                      {item.source}
                    </span>
                    {item.presets && item.presets.length > 1 && (
                      <>
                        <span>·</span>
                        <span className="text-[var(--accent)]">{item.presets.length} presets</span>
                      </>
                    )}
                    {(!item.presets || item.presets.length <= 1) && (
                      <>
                        <span>·</span>
                        <span>
                          {item.pitchRange[0]}–{item.pitchRange[1]}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    onClick={() =>
                      audioEngine.auditionInstrument(item, {
                        chord: true,
                        keyRoot,
                        scale,
                        bank: auditionBank,
                        program: auditionProgram,
                        isDrums: item.category === 'Drums' || auditionBank === 128,
                      })
                    }
                    title="Audition in Project Key"
                    className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    <Play className="w-3 h-3" />
                  </button>
                  <button
                    onClick={() => toggleSoundFavorite(item.id)}
                    title="Favorite"
                    className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-muted)]"
                  >
                    <Star
                      className={`w-3 h-3 ${item.favorite ? 'fill-amber-400 text-amber-400' : ''}`}
                    />
                  </button>
                </div>
              </div>

              {hasMultiPresets && (
                <div className="mt-1.5" onDoubleClick={(e) => e.stopPropagation()}>
                  <StudioSelect
                    className="w-full"
                    value={`${sel.bank}:${sel.program}`}
                    options={presetOptions}
                    onChange={(val) => {
                      const [bank, program] = val.split(':').map(Number);
                      setSelectedPresets((prev) => ({
                        ...prev,
                        [item.id]: { bank, program },
                      }));
                    }}
                  />
                </div>
              )}

              <div className="mt-1.5 flex items-center justify-between gap-1">
                <div className="flex flex-wrap gap-1 overflow-hidden">
                  {item.tags.slice(0, 3).map((tag) => (
                    <span
                      key={tag}
                      className="px-1.5 py-0.5 rounded bg-[var(--bg-panel)] text-[9.5px] text-[var(--text-muted)] border border-[var(--border-subtle)]"
                    >
                      {tag}
                    </span>
                  ))}
                </div>

                {activeTrack && (
                  <button
                    onClick={() => handleLoadInstrument(item, hasMultiPresets ? sel : undefined)}
                    className={`shrink-0 flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] transition-colors ${
                      isLoaded
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-subtle)]'
                    }`}
                  >
                    {isLoaded ? <Check className="w-2.5 h-2.5" /> : null}
                    <span>{isLoaded ? 'Loaded' : 'Load'}</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
