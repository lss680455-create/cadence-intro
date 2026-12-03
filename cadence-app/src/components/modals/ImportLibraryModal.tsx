import React, { useEffect, useState } from 'react';
import { FolderOpen, X } from 'lucide-react';
import { useDawStore } from '../../store/useDawStore';
import { nextId } from '../../data/demoProject';
import type { SoundCategory, SoundSource, SynthProfile } from '../../types/daw';
import { StudioSelect } from '../ui/StudioSelect';

export const ImportLibraryModal: React.FC = () => {
  const importLibraryOpen = useDawStore((s) => s.importLibraryOpen);
  const setImportLibraryOpen = useDawStore((s) => s.setImportLibraryOpen);
  const addCustomSound = useDawStore((s) => s.addCustomSound);

  const [name, setName] = useState('');
  const [filePath, setFilePath] = useState('');
  const [fileSizeLabel, setFileSizeLabel] = useState('');
  const [source, setSource] = useState<SoundSource>('sf2');
  const [category, setCategory] = useState<SoundCategory>('Keys');
  const [tagsText, setTagsText] = useState('warm, custom, sf2');

  useEffect(() => {
    if (!importLibraryOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setImportLibraryOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [importLibraryOpen, setImportLibraryOpen]);

  if (!importLibraryOpen) return null;

  const handleBrowse = async () => {
    if (window.cadenceDesktop) {
      const file = await window.cadenceDesktop.openSoundFileDialog();
      if (file) {
        setFilePath(file.path);
        setName(file.name.replace(/\.[^.]+$/, ''));
        setFileSizeLabel(`${(file.size / (1024 * 1024)).toFixed(1)} MB`);
        if (file.ext === 'sfz') setSource('sfz');
        else if (file.ext === 'sf2' || file.ext === 'sf3') setSource('sf2');
        else if (file.ext === 'fxp') {
          setSource('surge');
          setCategory('Synth');
        } else setSource('samples');
      }
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.sf2,.sf3,.sfz,.fxp,.wav,.mp3,.flac';
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) return;
      setFilePath(f.name);
      setName(f.name.replace(/\.[^.]+$/, ''));
      setFileSizeLabel(`${(f.size / (1024 * 1024)).toFixed(1)} MB`);
      const ext = f.name.split('.').pop()?.toLowerCase();
      if (ext === 'fxp') setSource('surge');
      else if (ext === 'sfz') setSource('sfz');
      else if (ext === 'sf2' || ext === 'sf3') setSource('sf2');
      else setSource('samples');
    };
    input.click();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const profileMap: Record<SoundCategory, SynthProfile> = {
      Keys: 'piano',
      Synth: 'pad',
      Bass: 'bass',
      Guitar: 'pluck',
      Strings: 'strings',
      Drums: 'drums',
      FX: 'pad',
    };
    addCustomSound({
      id: nextId('inst_custom'),
      name: name.trim(),
      category,
      source,
      filePath: filePath || `Libraries/Custom/${name.trim()}.${source}`,
      fileSizeLabel: fileSizeLabel || 'Custom',
      pitchRange: category === 'Bass' ? ['E1', 'G3'] : ['C1', 'C7'],
      tags: tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      description: `User-imported ${source.toUpperCase()} sound bank indexed for AI Agent search.`,
      favorite: false,
      synthProfile: profileMap[category],
      defaultMacros: [
        { id: 'tone', name: 'Tone', value: 55, min: 0, max: 100, unit: '%' },
        { id: 'attack', name: 'Attack', value: 8, min: 0, max: 100, unit: 'ms' },
        { id: 'release', name: 'Release', value: 45, min: 0, max: 100, unit: '%' },
      ],
    });
    setName('');
    setFilePath('');
    setFileSizeLabel('');
    setImportLibraryOpen(false);
  };

  return (
    <div
      onClick={() => setImportLibraryOpen(false)}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[2px]"
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-label="Import SoundFont or Sample Bank"
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        className="w-[460px] max-w-[92vw] rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-2xl overflow-hidden"
      >
        <div className="h-12 px-4 flex items-center justify-between border-b border-[var(--border-subtle)]">
          <span className="text-[13.5px] font-semibold text-[var(--text-primary)]">
            Import SoundFont / Sample Bank
          </span>
          <button
            type="button"
            onClick={() => setImportLibraryOpen(false)}
            className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div className="flex gap-2">
            <input
              value={filePath}
              onChange={(e) => setFilePath(e.target.value)}
              placeholder="Select .sf2, .sf3, .fxp, .sfz, or sample file..."
              className="flex-1 px-2.5 py-1.5 rounded-lg bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[12px] font-mono-tabular text-[var(--text-primary)] outline-none"
            />
            <button
              type="button"
              onClick={() => void handleBrowse()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[12px] text-[var(--text-primary)]"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>Browse</span>
            </button>
          </div>

          <label className="block space-y-1">
            <span className="text-[11px] text-[var(--text-secondary)]">Display Name</span>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Warm Upright SF2"
              className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[12px] text-[var(--text-primary)] outline-none"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <span className="block text-[11px] text-[var(--text-secondary)]">Category</span>
              <StudioSelect
                size="sm"
                className="w-full"
                value={category}
                options={(['Keys', 'Bass', 'Synth', 'Drums', 'Guitar', 'Strings', 'FX'] as SoundCategory[]).map((c) => ({
                  value: c,
                  label: c,
                }))}
                onChange={(v) => setCategory(v as SoundCategory)}
              />
            </div>

            <div className="space-y-1">
              <span className="block text-[11px] text-[var(--text-secondary)]">Format</span>
              <StudioSelect
                size="sm"
                className="w-full"
                value={source}
                options={[
                  { value: 'sf2', label: 'SF2 / SF3 SoundFont' },
                  { value: 'surge', label: 'Surge XT Patch (.fxp)' },
                  { value: 'sfz', label: 'SFZ Instrument' },
                  { value: 'samples', label: 'Audio Samples' },
                ]}
                onChange={(v) => setSource(v as SoundSource)}
              />
            </div>
          </div>

          <label className="block space-y-1">
            <span className="text-[11px] text-[var(--text-secondary)]">
              Semantic Tags (indexed by AI search_instruments)
            </span>
            <input
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[12px] text-[var(--text-primary)] outline-none"
            />
          </label>
        </div>

        <div className="px-4 py-3 border-t border-[var(--border-subtle)] flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setImportLibraryOpen(false)}
            className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] text-[12px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="px-3.5 py-1.5 rounded-lg bg-[var(--accent)] text-[12px] font-medium text-white hover:opacity-90"
          >
            Add to Sound Library
          </button>
        </div>
      </form>
    </div>
  );
};
