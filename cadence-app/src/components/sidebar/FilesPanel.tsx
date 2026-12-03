import React, { useState } from 'react';
import { AlertCircle, Bookmark, Download, FileUp, Flag, FolderKanban, RotateCcw, Save, X } from 'lucide-react';
import { base64ToUint8 } from '../../engine/midiFile';
import { useDawStore } from '../../store/useDawStore';
import { getQuarterBeatsPerBar } from '../../utils/musicTheory';

export const FilesPanel: React.FC = () => {
  const markers = useDawStore((s) => s.project.markers);
  const timeSignature = useDawStore((s) => s.project.meta.timeSignature);
  const checkpoints = useDawStore((s) => s.checkpoints);
  const hasAutosave = useDawStore((s) => s.hasAutosave);
  const isDirty = useDawStore((s) => s.isDirty);
  const lastSavedAt = useDawStore((s) => s.lastSavedAt);
  const createCheckpoint = useDawStore((s) => s.createCheckpoint);
  const restoreCheckpoint = useDawStore((s) => s.restoreCheckpoint);
  const saveProjectQuick = useDawStore((s) => s.saveProjectQuick);
  const restoreAutosave = useDawStore((s) => s.restoreAutosave);
  const seekBeat = useDawStore((s) => s.seekBeat);
  const setExportModalOpen = useDawStore((s) => s.setExportModalOpen);
  const setProjectsModalOpen = useDawStore((s) => s.setProjectsModalOpen);
  const importMidiFile = useDawStore((s) => s.importMidiFile);

  const [importError, setImportError] = useState<string | null>(null);
  const [autosaveStatus, setAutosaveStatus] = useState<string | null>(null);
  const beatsPerBar = getQuarterBeatsPerBar(timeSignature);

  const handleImportMidi = async () => {
    setImportError(null);
    try {
      if (window.cadenceDesktop?.openMidiFileWithData) {
        const file = await window.cadenceDesktop.openMidiFileWithData();
        if (file) {
          importMidiFile(base64ToUint8(file.dataBase64), file.name);
        }
        return;
      }
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.mid,.midi';
      input.onchange = async () => {
        const f = input.files?.[0];
        if (!f) return;
        try {
          const buf = await f.arrayBuffer();
          importMidiFile(new Uint8Array(buf), f.name);
        } catch (err) {
          setImportError(err instanceof Error ? err.message : 'Failed to import MIDI file');
        }
      };
      input.click();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to import MIDI file');
    }
  };

  return (
    <div className="flex flex-col h-full">
      <div className="h-10 px-3 flex items-center justify-between border-b border-[var(--border-subtle)] shrink-0">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          Project & History
        </span>
        <button
          onClick={() => createCheckpoint()}
          className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
        >
          <Save className="w-3 h-3" />
          <span>Snapshot</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
        <section>
          <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
            <Flag className="w-3 h-3" />
            <span>Section Markers</span>
          </div>
          <div className="space-y-1">
            {markers.map((m) => (
              <button
                key={m.id}
                onClick={() => seekBeat((m.bar - 1) * beatsPerBar)}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-left"
              >
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: m.color }} />
                  <span className="text-[12px] text-[var(--text-primary)]">{m.label}</span>
                </div>
                <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">Bar {m.bar}</span>
              </button>
            ))}
          </div>
        </section>

        <section>
          <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
            <Bookmark className="w-3 h-3" />
            <span>Checkpoints ({checkpoints.length})</span>
          </div>
          <div className="space-y-1.5">
            {checkpoints.map((chk) => (
              <div
                key={chk.id}
                className="p-2 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11.5px] font-medium text-[var(--text-primary)] truncate">
                      {chk.label}
                    </div>
                    <div className="text-[10px] font-mono-tabular text-[var(--text-muted)] mt-0.5">
                      {chk.source.toUpperCase()} · {new Date(chk.timestamp).toLocaleTimeString()}
                    </div>
                  </div>
                  <button
                    onClick={() => restoreCheckpoint(chk.id)}
                    title="Restore Checkpoint"
                    className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="pt-2 border-t border-[var(--border-subtle)] space-y-1.5">
          <button
            type="button"
            onClick={() => setProjectsModalOpen(true)}
            className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[var(--accent-soft)]/60 hover:bg-[var(--accent-soft)] border border-[var(--accent)]/40 text-[12px] font-medium text-[var(--accent)]"
          >
            <FolderKanban className="w-3.5 h-3.5" />
            <span>Switch / Manage Songs</span>
          </button>
          <button
            type="button"
            onClick={() => void saveProjectQuick(false)}
            className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[12px] text-[var(--text-primary)]"
          >
            <span className="flex items-center gap-1.5">
              <Save className="w-3.5 h-3.5" />
              <span>Save Session (Ctrl+S)</span>
            </span>
            <span
              className={`text-[10px] font-mono-tabular ${
                isDirty ? 'text-amber-400' : 'text-emerald-400'
              }`}
            >
              {isDirty ? 'Unsaved' : lastSavedAt ? 'Saved' : 'Ready'}
            </span>
          </button>
          {hasAutosave && (
            <button
              type="button"
              onClick={() => {
                const ok = restoreAutosave();
                setAutosaveStatus(ok ? 'Autosave restored' : 'No autosave found');
              }}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-[12px] text-amber-300"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restore Autosave</span>
            </button>
          )}
          {autosaveStatus && (
            <div className="px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[10.5px] text-[var(--text-secondary)] text-center">
              {autosaveStatus}
            </div>
          )}
          <button
            onClick={() => void handleImportMidi()}
            className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[12px] text-[var(--text-primary)]"
          >
            <FileUp className="w-3.5 h-3.5" />
            <span>Import MIDI (.mid)</span>
          </button>
          <button
            onClick={() => setExportModalOpen(true)}
            className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[12px] text-[var(--text-primary)]"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export MIDI / Audio / Project</span>
          </button>
          {importError && (
            <div className="p-2 rounded-lg bg-red-500/15 border border-red-500/30 text-[11px] text-red-400 flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate" title={importError}>
                  {importError}
                </span>
              </div>
              <button
                onClick={() => setImportError(null)}
                className="p-0.5 rounded hover:bg-red-500/20 shrink-0"
                title="Dismiss"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
