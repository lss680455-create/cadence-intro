import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Lock, Send, Sparkles, Square, X } from 'lucide-react';
import { useDawStore } from '../store/useDawStore';

const INLINE_QUICK_CHIPS = [
  '副歌再炸一点',
  '电钢太闷，清理低频并提亮',
  '底鼓和贝斯打架，挂侧链',
  '锁底鼓和军鼓，只重绘踩镲切分',
  '写一段滤波器扫频自动化',
];

const DRUM_PITCH_LOCKS = [
  { pitch: 36, label: 'Kick 36' },
  { pitch: 38, label: 'Snare 38' },
  { pitch: 42, label: 'Hat 42' },
];

export const InlinePromptBar: React.FC = () => {
  const inlinePromptOpen = useDawStore((s) => s.inlinePromptOpen);
  const agentRunning = useDawStore((s) => s.agentRunning);
  const hasPendingDiff = useDawStore((s) => Boolean(s.pendingDiff));
  const selection = useDawStore((s) => s.selection);
  const tracks = useDawStore((s) => s.project.tracks);
  const clips = useDawStore((s) => s.project.clips);
  const inpaintingMask = useDawStore((s) => s.inpaintingMask);

  const setInlinePromptOpen = useDawStore((s) => s.setInlinePromptOpen);
  const sendAgentPrompt = useDawStore((s) => s.sendAgentPrompt);
  const abortAgent = useDawStore((s) => s.abortAgent);
  const toggleLockedPitchInMask = useDawStore((s) => s.toggleLockedPitchInMask);
  const setInpaintingMask = useDawStore((s) => s.setInpaintingMask);
  const setRightOpen = useDawStore((s) => s.setRightOpen);

  const [value, setValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!inlinePromptOpen) return;
    const t = window.setTimeout(() => inputRef.current?.focus(), 20);
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        setInlinePromptOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [inlinePromptOpen, setInlinePromptOpen]);

  if (!inlinePromptOpen) return null;

  const activeTrack = tracks.find((t) => t.id === selection.trackId) ?? tracks[0];
  const activeClip = clips.find((c) => c.id === selection.clipId);
  const barRangeText = selection.barRange
    ? `Bars ${selection.barRange[0]}–${selection.barRange[1]}`
    : activeClip
      ? `Bars ${activeClip.startBar}–${activeClip.startBar + activeClip.lengthBars - 1}`
      : 'Global';
  const lockedPitches = inpaintingMask?.lockedPitches ?? [];

  const handleSubmit = (promptText?: string) => {
    const text = (promptText ?? value).trim();
    if (!text || agentRunning || hasPendingDiff) return;
    setValue('');
    setInlinePromptOpen(false);
    setRightOpen(true);
    void sendAgentPrompt(text);
  };

  return createPortal(
    <div
      onClick={() => setInlinePromptOpen(false)}
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 bg-black/45 backdrop-blur-[1.5px]"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Inline AI Producer Command"
        onClick={(e) => e.stopPropagation()}
        style={{ boxShadow: 'var(--shadow-popover)' }}
        className="w-[580px] max-w-[92vw] rounded-2xl border border-[var(--accent)]/60 bg-[var(--bg-panel)] p-3 space-y-2.5"
      >
        {/* Top Locked Context Chips */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-medium bg-[var(--accent-soft)] text-[var(--accent)]">
              <Sparkles className="w-3 h-3" />
              <span>
                🎯 锁定: {activeTrack?.name ?? 'Project'} · {barRangeText}
                {selection.noteIds.length > 0 ? ` · ${selection.noteIds.length} notes` : ''}
              </span>
            </span>

            {activeTrack?.type === 'drums' &&
              DRUM_PITCH_LOCKS.map((d) => {
                const locked = lockedPitches.includes(d.pitch);
                return (
                  <button
                    key={d.pitch}
                    type="button"
                    onClick={() => toggleLockedPitchInMask(d.pitch)}
                    title="Lock drum voice during AI inpainting"
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono-tabular border transition-colors ${
                      locked
                        ? 'bg-amber-500/20 border-amber-500/60 text-[var(--diff-mod)]'
                        : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Lock className="w-2.5 h-2.5" />
                    <span>{d.label}</span>
                  </button>
                );
              })}

            {inpaintingMask && (
              <button
                type="button"
                onClick={() => setInpaintingMask(null)}
                className="text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)] underline"
              >
                Clear Mask
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setInlinePromptOpen(false)}
            className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            title="Close (Esc)"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Input Row */}
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-input)] focus-within:border-[var(--accent)]">
          <input
            ref={inputRef}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder="输入自然语言编曲/混音指令（如：副歌再炸一点、电钢太闷、锁底鼓只改踩镲）…"
            className="flex-1 bg-transparent text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
          />

          {agentRunning ? (
            <button
              type="button"
              onClick={abortAgent}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-500/20 border border-red-500/50 text-red-400 text-[11px] font-medium"
            >
              <Square className="w-3 h-3" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={!value.trim() || hasPendingDiff}
              title={hasPendingDiff ? '请先在 Agent 面板接受或还原当前修改' : undefined}
              onClick={() => handleSubmit()}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--accent)] text-white disabled:opacity-35 text-[11px] font-medium"
            >
              {agentRunning ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
              <span>Run</span>
            </button>
          )}
        </div>

        {/* Quick Chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          {INLINE_QUICK_CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => handleSubmit(chip)}
              disabled={agentRunning || hasPendingDiff}
              className="px-2 py-0.5 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[10.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {chip}
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
};
