import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, Disc3, FileCode2, FileMusic, Loader2, X } from 'lucide-react';
import { encodeProjectToSmf, uint8ToBase64 } from '../../engine/midiFile';
import { useDawStore } from '../../store/useDawStore';
import type { RenderProjectResult } from '../../types/electron';
import { StudioSelect } from '../ui/StudioSelect';
import { StudioSwitch } from '../ui/StudioSwitch';

export const ExportModal: React.FC = () => {
  const exportModalOpen = useDawStore((s) => s.exportModalOpen);
  const setExportModalOpen = useDawStore((s) => s.setExportModalOpen);
  const project = useDawStore((s) => s.project);
  const soundLibrary = useDawStore((s) => s.soundLibrary);
  const exportCurrentWorkspaceBundle = useDawStore((s) => s.exportCurrentWorkspaceBundle);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [renderResult, setRenderResult] = useState<RenderProjectResult | null>(null);
  const [rendering, setRendering] = useState(false);

  const [format, setFormat] = useState<'wav' | 'flac' | 'mp3'>('wav');
  const [sampleRate, setSampleRate] = useState<44100 | 48000>(48000);
  const [bitDepth, setBitDepth] = useState<16 | 24>(24);
  const [range, setRange] = useState<'full' | 'loop'>('full');
  const [normalizeLufs, setNormalizeLufs] = useState(true);
  const [exportStems, setExportStems] = useState(false);

  const totalNotes = useMemo(
    () => project.clips.reduce((acc, c) => acc + c.notes.length, 0),
    [project.clips],
  );
  const isElectron = Boolean(window.cadenceDesktop?.isElectron);

  useEffect(() => {
    if (!exportModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !rendering) {
        setStatusMsg(null);
        setErrorMsg(null);
        setExportModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [exportModalOpen, rendering, setExportModalOpen]);

  if (!exportModalOpen) return null;

  const baseSlug =
    project.meta.name
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'cadence_project';

  const handleExportJson = async () => {
    setErrorMsg(null);
    setRenderResult(null);
    try {
      const content = exportCurrentWorkspaceBundle();
      const defaultName = `${baseSlug}.cadence.json`;

      if (window.cadenceDesktop) {
        const savedPath = await window.cadenceDesktop.saveTextFileDialog({
          defaultName,
          content,
          filters: [{ name: 'Cadence Project JSON', extensions: ['json'] }],
        });
        if (savedPath) setStatusMsg(`Saved project snapshot to ${savedPath}`);
        return;
      }

      const blob = new Blob([content], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = defaultName;
      a.click();
      URL.revokeObjectURL(url);
      setStatusMsg(`Downloaded ${defaultName}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Project JSON export failed');
    }
  };

  const handleExportMidi = async () => {
    setErrorMsg(null);
    setRenderResult(null);
    try {
      const smfBytes = encodeProjectToSmf(project, soundLibrary);
      const defaultName = `${baseSlug}.mid`;

      if (window.cadenceDesktop?.saveBinaryFileDialog) {
        const savedPath = await window.cadenceDesktop.saveBinaryFileDialog({
          defaultName,
          dataBase64: uint8ToBase64(smfBytes),
          filters: [{ name: 'Standard MIDI File', extensions: ['mid', 'midi'] }],
        });
        if (savedPath) setStatusMsg(`Exported SMF Type 1 MIDI to ${savedPath}`);
        return;
      }

      const copy = new Uint8Array(smfBytes.length);
      copy.set(smfBytes);
      const blob = new Blob([copy.buffer], { type: 'audio/midi' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = defaultName;
      a.click();
      URL.revokeObjectURL(url);
      setStatusMsg(`Downloaded ${defaultName} (${project.tracks.length} tracks, ${totalNotes} notes)`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'MIDI export failed');
    }
  };

  const handleRenderAudio = async () => {
    if (!window.cadenceDesktop?.renderProjectAudio) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setRenderResult(null);

    const outputPath = await window.cadenceDesktop.selectSaveAudioDialog({
      defaultName: `${baseSlug}.${format}`,
      format,
    });
    if (!outputPath) return;

    let stemsDir: string | undefined;
    if (exportStems) {
      const picked = await window.cadenceDesktop.selectExportDirectory();
      if (!picked) return;
      stemsDir = picked;
    }

    setRendering(true);
    try {
      const res = await window.cadenceDesktop.renderProjectAudio({
        project,
        soundLibrary,
        format,
        sampleRate,
        bitDepth,
        range,
        normalizeLufs,
        exportStems,
        outputPath,
        stemsDir,
      });
      setRenderResult(res);
      if (res.ok) {
        setStatusMsg(`Rendered ${format.toUpperCase()} mixdown to ${res.outputPath ?? outputPath}`);
      } else {
        setErrorMsg(res.error ?? 'Native audio render failed');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Native audio render failed');
    } finally {
      setRendering(false);
    }
  };

  return (
    <div
      onClick={() => {
        if (rendering) return;
        setStatusMsg(null);
        setErrorMsg(null);
        setExportModalOpen(false);
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[2px]"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Export & Studio Mixdown"
        onClick={(e) => e.stopPropagation()}
        className="w-[520px] max-w-[94vw] max-h-[88vh] rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="h-12 px-4 flex items-center justify-between border-b border-[var(--border-subtle)] shrink-0">
          <span className="text-[13.5px] font-semibold text-[var(--text-primary)]">
            Export & Studio Mixdown
          </span>
          <button
            disabled={rendering}
            onClick={() => {
              setStatusMsg(null);
              setErrorMsg(null);
              setExportModalOpen(false);
            }}
            className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-2.5 overflow-y-auto">
          <button
            onClick={() => void handleExportJson()}
            disabled={rendering}
            className="w-full p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] flex items-center justify-between text-left transition-colors"
          >
            <div className="flex items-center gap-3">
              <FileCode2 className="w-4 h-4 text-[var(--accent)] shrink-0" />
              <div>
                <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                  Cadence Project Snapshot (.cadence.json)
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Full tracks, MIDI notes, CC curves, FX chains & metadata
                </div>
              </div>
            </div>
            <span className="text-[10.5px] font-mono-tabular text-emerald-500">Ready</span>
          </button>

          <button
            onClick={() => void handleExportMidi()}
            disabled={rendering}
            className="w-full p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] flex items-center justify-between text-left transition-colors"
          >
            <div className="flex items-center gap-3">
              <FileMusic className="w-4 h-4 text-sky-400 shrink-0" />
              <div>
                <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                  Standard MIDI File (.mid · SMF Type 1)
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  {project.tracks.length} tracks · {totalNotes} notes · {project.meta.bpm} BPM ·{' '}
                  {project.meta.timeSignature[0]}/{project.meta.timeSignature[1]}
                </div>
              </div>
            </div>
            <span className="text-[10.5px] font-mono-tabular text-emerald-500">Export .mid</span>
          </button>

          {/* Studio Audio Mixdown Section */}
          <div className="p-3.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Disc3 className={`w-4 h-4 text-[var(--accent)] shrink-0 ${rendering ? 'animate-spin' : ''}`} />
                <div>
                  <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                    Studio Audio Mixdown
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    FluidSynth 2.6 + Surge XT VST3 + Pedalboard DSP + FFmpeg 9
                  </div>
                </div>
              </div>
              <span className="text-[10px] font-mono-tabular px-1.5 py-0.5 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                {isElectron ? 'Desktop Engine' : 'Desktop Only'}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <span className="block text-[10.5px] text-[var(--text-secondary)]">Format</span>
                <StudioSelect
                  size="sm"
                  className="w-full"
                  value={format}
                  options={[
                    { value: 'wav', label: 'WAV (PCM)' },
                    { value: 'flac', label: 'FLAC (Lossless)' },
                    { value: 'mp3', label: 'MP3 (320 kbps)' },
                  ]}
                  onChange={(v) => setFormat(v as 'wav' | 'flac' | 'mp3')}
                />
              </div>

              <div className="space-y-1">
                <span className="block text-[10.5px] text-[var(--text-secondary)]">Sample Rate</span>
                <StudioSelect
                  size="sm"
                  className="w-full"
                  value={String(sampleRate)}
                  options={[
                    { value: '48000', label: '48 kHz' },
                    { value: '44100', label: '44.1 kHz' },
                  ]}
                  onChange={(v) => setSampleRate(Number(v) as 44100 | 48000)}
                />
              </div>

              <div className="space-y-1">
                <span className="block text-[10.5px] text-[var(--text-secondary)]">
                  {format === 'wav' ? 'Bit Depth' : 'Range'}
                </span>
                {format === 'wav' ? (
                  <StudioSelect
                    size="sm"
                    className="w-full"
                    value={String(bitDepth)}
                    options={[
                      { value: '24', label: '24-bit' },
                      { value: '16', label: '16-bit' },
                    ]}
                    onChange={(v) => setBitDepth(Number(v) as 16 | 24)}
                  />
                ) : (
                  <StudioSelect
                    size="sm"
                    className="w-full"
                    value={range}
                    options={[
                      { value: 'full', label: 'Full Song' },
                      { value: 'loop', label: `Loop (${project.loopRange[0]}–${project.loopRange[1]})` },
                    ]}
                    onChange={(v) => setRange(v as 'full' | 'loop')}
                  />
                )}
              </div>
            </div>

            {format === 'wav' && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--text-secondary)]">Render Range</span>
                <StudioSelect
                  size="sm"
                  className="w-44"
                  value={range}
                  options={[
                    { value: 'full', label: `Full Song (${project.meta.totalBars} bars)` },
                    { value: 'loop', label: `Loop Bars ${project.loopRange[0]}–${project.loopRange[1]}` },
                  ]}
                  onChange={(v) => setRange(v as 'full' | 'loop')}
                />
              </div>
            )}

            <div className="flex items-center justify-between pt-1">
              <div>
                <div className="text-[11.5px] text-[var(--text-primary)]">Normalize Loudness (-14 LUFS)</div>
                <div className="text-[10px] text-[var(--text-muted)]">
                  Broadcast/streaming loudness via FFmpeg loudnorm
                </div>
              </div>
              <StudioSwitch checked={normalizeLufs} onChange={setNormalizeLufs} label="Normalize Loudness" />
            </div>

            <div className="flex items-center justify-between">
              <div>
                <div className="text-[11.5px] text-[var(--text-primary)]">Export Separate Track Stems</div>
                <div className="text-[10px] text-[var(--text-muted)]">
                  Writes post-FX stereo WAV per audible track
                </div>
              </div>
              <StudioSwitch checked={exportStems} onChange={setExportStems} label="Export Track Stems" />
            </div>

            <button
              onClick={() => void handleRenderAudio()}
              disabled={!isElectron || rendering}
              className="w-full py-2 px-3 rounded-lg bg-[var(--accent)] text-white text-[12px] font-medium hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-center gap-2 transition-opacity"
            >
              {rendering ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Rendering Audio & FX Chain...</span>
                </>
              ) : (
                <span>
                  {isElectron
                    ? `Render ${format.toUpperCase()} Mixdown${exportStems ? ' + Stems' : ''}`
                    : 'Launch Desktop App (Cadence.lnk) for Native Audio Render'}
                </span>
              )}
            </button>
          </div>

          {renderResult?.ok && (
            <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-emerald-500/30 text-[11px] font-mono-tabular text-[var(--text-secondary)] space-y-1">
              <div className="flex items-center justify-between text-emerald-500 font-semibold">
                <span>Render Complete</span>
                <span>{renderResult.durationSec?.toFixed(2)}s</span>
              </div>
              <div className="flex items-center justify-between">
                {typeof renderResult.peakDb === 'number' && typeof renderResult.rmsDb === 'number' && (
                  <span>
                    Peak {renderResult.peakDb.toFixed(1)} dBFS · RMS {renderResult.rmsDb.toFixed(1)} dBFS
                  </span>
                )}
                {renderResult.stems && renderResult.stems.length > 0 && (
                  <span>{renderResult.stems.length} stems</span>
                )}
              </div>
              {renderResult.enginesUsed && renderResult.enginesUsed.length > 0 && (
                <div className="text-[10px] text-[var(--text-muted)] truncate">
                  Engines: {renderResult.enginesUsed.join(', ')}
                </div>
              )}
            </div>
          )}

          {statusMsg && (
            <div className="p-2.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-[11.5px] text-emerald-500 flex items-center gap-2">
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{statusMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/30 text-[11.5px] text-red-400 flex items-center gap-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span className="break-all">{errorMsg}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
