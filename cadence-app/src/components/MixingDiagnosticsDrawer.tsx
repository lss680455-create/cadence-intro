import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  AudioLines,
  CheckCircle2,
  Loader2,
  Mic,
  Music2,
  RefreshCw,
  Sliders,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { resolveStyleEntry } from '../data/musicSkillKnowledge';
import { reviewCompositionScore } from '../engine/musicSkillReview';
import { useDawStore } from '../store/useDawStore';

type DrawerTab = 'health' | 'score' | 'signal' | 'reference';

export const MixingDiagnosticsDrawer: React.FC = () => {
  const open = useDawStore((s) => s.diagnosticsDrawerOpen);
  const diagnostics = useDawStore((s) => s.diagnostics);
  const metrics = useDawStore((s) => s.diagnosticsMetrics);
  const loading = useDawStore((s) => s.diagnosticsLoading);
  const tracks = useDawStore((s) => s.project.tracks);
  const project = useDawStore((s) => s.project);
  const referenceProfile = useDawStore((s) => s.project.referenceProfile);
  const sendAgentPrompt = useDawStore((s) => s.sendAgentPrompt);
  const setRightOpen = useDawStore((s) => s.setRightOpen);

  const setOpen = useDawStore((s) => s.setDiagnosticsDrawerOpen);
  const runMixDiagnostics = useDawStore((s) => s.runMixDiagnostics);
  const applyDiagnosticFix = useDawStore((s) => s.applyDiagnosticFix);
  const analyzeReferenceAudioFile = useDawStore((s) => s.analyzeReferenceAudioFile);
  const transcribeAudioToTrack = useDawStore((s) => s.transcribeAudioToTrack);
  const dispatchCommand = useDawStore((s) => s.dispatchCommand);
  const setSelection = useDawStore((s) => s.setSelection);
  const setBottomTab = useDawStore((s) => s.setBottomTab);

  const [tab, setTab] = useState<DrawerTab>('health');
  const isElectron = Boolean(window.cadenceDesktop?.isElectron);

  useEffect(() => {
    if (!open) return;
    if (useDawStore.getState().diagnostics.length === 0) {
      void runMixDiagnostics();
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, runMixDiagnostics, setOpen]);

  if (!open) return null;

  const trackNameMap = new Map(tracks.map((t) => [t.id, t.name]));
  const scoreReview = useMemo(() => reviewCompositionScore(project), [project]);
  const styleInfo = useMemo(
    () => resolveStyleEntry(project.meta.productionContext?.styleId),
    [project.meta.productionContext?.styleId],
  );

  return createPortal(
    <div
      onClick={() => setOpen(false)}
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[1.5px]"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Mix Diagnostics & Signal Flow"
        onClick={(e) => e.stopPropagation()}
        className="w-[500px] max-w-[94vw] h-full border-l border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="h-12 px-4 flex items-center justify-between border-b border-[var(--border-subtle)] shrink-0">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-[var(--accent)]" />
            <span className="text-[13px] font-semibold text-[var(--text-primary)]">
              Mix Diagnostics &amp; MIR Studio
            </span>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-2 flex items-center gap-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 shrink-0">
          {(
            [
              { id: 'health', label: 'Mix Health', Icon: AlertTriangle },
              { id: 'score', label: `Score (${scoreReview.findings.length})`, Icon: Music2 },
              { id: 'signal', label: 'Signal Flow', Icon: Sliders },
              { id: 'reference', label: 'Ref & Audio→MIDI', Icon: AudioLines },
            ] as Array<{ id: DrawerTab; label: string; Icon: React.ComponentType<{ className?: string }> }>
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] transition-colors ${
                tab === id
                  ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium border border-[var(--border-strong)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {tab === 'health' && (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="text-[11px] text-[var(--text-secondary)]">
                  {metrics
                    ? `Master: ${metrics.masterLufs ?? '--'} LUFS · TP ${metrics.masterTruePeakDb ?? '--'} dBFS · ρ=${metrics.phaseCorrelation ?? '--'}`
                    : isElectron
                      ? 'STFT 5-Band Masking, Crest Factor, Phase & LUFS Scan'
                      : 'Heuristic Mix Scan (Launch Electron for full Python DSP STFT)'}
                </div>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void runMixDiagnostics()}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--accent)] text-white text-[11px] font-medium disabled:opacity-50 shrink-0"
                >
                  {loading ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                  <span>{loading ? 'Scanning' : 'Run Scan'}</span>
                </button>
              </div>

              <div className="space-y-2">
                {diagnostics.map((issue) => (
                  <div
                    key={issue.id}
                    className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {issue.severity === 'critical' ? (
                          <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                        ) : issue.severity === 'warning' ? (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        )}
                        <span className="text-[12px] font-semibold text-[var(--text-primary)]">
                          {issue.title}
                        </span>
                      </div>
                      <span className="px-1.5 py-0.5 rounded text-[9.5px] font-mono-tabular uppercase bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[var(--text-muted)] shrink-0">
                        {issue.category}
                      </span>
                    </div>

                    <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                      {issue.detail}
                    </p>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap gap-1">
                        {issue.affectedTrackIds.map((tid) => (
                          <span
                            key={tid}
                            className="px-1.5 py-0.5 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[10px] font-mono-tabular text-[var(--text-secondary)]"
                          >
                            {trackNameMap.get(tid) ?? tid}
                          </span>
                        ))}
                      </div>
                      {issue.suggestedTools.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            applyDiagnosticFix(issue.id);
                            setOpen(false);
                          }}
                          className="flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--accent-soft)] hover:bg-[var(--accent)]/25 text-[var(--accent)] text-[10.5px] font-medium shrink-0"
                        >
                          <Wrench className="w-3 h-3" />
                          <span>Preview Fix</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === 'score' && (
            <div className="space-y-3">
              <div className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[var(--text-primary)]">
                    music-skill 乐谱卫生与编曲体检
                  </span>
                  <span className="text-[10px] font-mono-tabular text-[var(--text-muted)]">
                    {scoreReview.stats.pitchedTracks} 音高轨 · {scoreReview.stats.totalNotes} 音符
                  </span>
                </div>
                <div className="flex flex-wrap gap-2 text-[10.5px] font-mono-tabular text-[var(--text-secondary)]">
                  <span>m2/m9 碰撞: {scoreReview.stats.verticalClashes}</span>
                  <span>·</span>
                  <span>低音下限违规: {scoreReview.stats.lowIntervalViolations}</span>
                  <span>·</span>
                  <span>平行五/八度: {scoreReview.stats.parallelMotions}</span>
                </div>
                {(styleInfo.style || styleInfo.tonalRef) && (
                  <div className="pt-1 text-[10.5px] text-[var(--accent)] font-mono-tabular">
                    风格参考: {styleInfo.style?.id ?? 'Custom'}
                    {styleInfo.tonalRef
                      ? ` · 目标斜率 ${styleInfo.tonalRef.slope100to4k} dB/oct · ${styleInfo.tonalRef.integratedLufs} LUFS`
                      : ''}
                  </div>
                )}
              </div>

              {scoreReview.findings.length === 0 ? (
                <div className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 flex items-center gap-2 text-[12px] text-emerald-400">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>未检测到跨声部小二度碰撞、低音浑浊或旋律力度平直问题。</span>
                </div>
              ) : (
                <div className="space-y-2">
                  {scoreReview.findings.map((f) => (
                    <div
                      key={f.id}
                      className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <AlertTriangle
                            className={`w-3.5 h-3.5 shrink-0 ${
                              f.severity === 'critical'
                                ? 'text-red-400'
                                : f.severity === 'warning'
                                  ? 'text-amber-400'
                                  : 'text-sky-400'
                            }`}
                          />
                          <span className="text-[12px] font-semibold text-[var(--text-primary)]">
                            {f.title}
                          </span>
                        </div>
                        {f.bar !== undefined && (
                          <span className="px-1.5 py-0.5 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[9.5px] font-mono-tabular text-[var(--text-muted)] shrink-0">
                            Bar {f.bar}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">{f.detail}</p>
                      <div className="text-[10px] font-mono-tabular text-[var(--text-muted)]">
                        依据：{f.source}
                      </div>
                      {f.suggestion && (
                        <div className="pt-1 flex items-center justify-between gap-2">
                          <span className="text-[10.5px] text-[var(--accent)] truncate">{f.suggestion}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setOpen(false);
                              setRightOpen(true);
                              void sendAgentPrompt(`请根据乐谱体检修复：${f.title}。${f.suggestion}`);
                            }}
                            className="px-2 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)] text-[10px] font-medium shrink-0 hover:bg-[var(--accent)]/25"
                          >
                            AI 修复
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'signal' && (
            <div className="space-y-2.5">
              {tracks.map((tr) => (
                <div
                  key={tr.id}
                  className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: tr.color }} />
                      <span className="text-[12px] font-semibold text-[var(--text-primary)]">{tr.name}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px] font-mono-tabular text-[var(--text-muted)]">
                      <span>Rev {tr.sendReverb}%</span>
                      <span>·</span>
                      <span>Del {tr.sendDelay}%</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {tr.fxChain.length === 0 ? (
                      <span className="text-[11px] text-[var(--text-muted)]">Dry / No Insert FX</span>
                    ) : (
                      tr.fxChain.map((fx, idx) => (
                        <React.Fragment key={fx.id}>
                          {idx > 0 && <ArrowRight className="w-3 h-3 text-[var(--text-muted)] shrink-0" />}
                          <button
                            type="button"
                            onClick={() => {
                              setSelection({ trackId: tr.id });
                              setBottomTab('fx_chain');
                              setOpen(false);
                            }}
                            title="Click to inspect/edit in Instrument & FX"
                            className={`px-2 py-1 rounded-md border text-[10.5px] flex items-center gap-1 transition-colors ${
                              fx.bypassed
                                ? 'bg-[var(--bg-panel)] border-[var(--border-subtle)] text-[var(--text-muted)] line-through'
                                : 'bg-[var(--bg-panel)] border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[var(--accent)]'
                            }`}
                          >
                            <span>{fx.name}</span>
                            {fx.sidechainSourceTrackId && (
                              <span className="px-1 rounded bg-amber-500/20 text-[var(--diff-mod)] text-[9px] font-mono-tabular">
                                SC←{trackNameMap.get(fx.sidechainSourceTrackId) ?? fx.sidechainSourceTrackId}
                              </span>
                            )}
                          </button>
                        </React.Fragment>
                      ))
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === 'reference' && (
            <div className="space-y-3">
              <div className="p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AudioLines className="w-4 h-4 text-[var(--accent)]" />
                    <span className="text-[12px] font-semibold text-[var(--text-primary)]">
                      Reference Audio Alignment (MIR)
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={!isElectron || loading}
                    onClick={() => void analyzeReferenceAudioFile()}
                    className="px-2.5 py-1 rounded-lg bg-[var(--accent)] text-white text-[11px] font-medium disabled:opacity-40"
                  >
                    {loading ? 'Analyzing...' : 'Load Reference'}
                  </button>
                </div>

                {!isElectron && (
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Launch Cadence Electron Desktop App to analyze local WAV/MP3/FLAC reference files via Python MIR.
                  </p>
                )}

                {referenceProfile && (
                  <div className="p-2.5 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)] space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-[var(--text-primary)] truncate">
                        {referenceProfile.fileName}
                      </span>
                      <span className="font-mono-tabular text-[var(--accent)]">
                        {referenceProfile.bpm} BPM · {referenceProfile.keyRoot} {referenceProfile.scale} · {referenceProfile.lufs} LUFS
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {referenceProfile.chords.slice(0, 8).map((c) => (
                        <span
                          key={c.bar}
                          className="px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] text-[10px] font-mono-tabular text-[var(--text-secondary)]"
                        >
                          B{c.bar}: {c.symbol}
                        </span>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        dispatchCommand({
                          type: 'SET_PROJECT_META',
                          patch: { bpm: Math.round(referenceProfile.bpm) },
                        });
                        dispatchCommand({
                          type: 'SET_KEY_SCALE',
                          keyRoot: referenceProfile.keyRoot,
                          scale: referenceProfile.scale,
                        });
                      }}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-[var(--accent-soft)] text-[var(--accent)] text-[10.5px] font-medium"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>Sync Project BPM &amp; Key to Reference</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Mic className="w-4 h-4 text-emerald-400" />
                    <span className="text-[12px] font-semibold text-[var(--text-primary)]">
                      Audio / Vocal Hum → MIDI (AMT)
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={!isElectron || loading}
                    onClick={() => void transcribeAudioToTrack()}
                    className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-medium disabled:opacity-40"
                  >
                    {loading ? 'Transcribing...' : 'Import & Transcribe'}
                  </button>
                </div>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Extracts monophonic pitch contours from a WAV/MP3/FLAC recording, quantizes to project BPM, and creates a new MIDI track.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};
