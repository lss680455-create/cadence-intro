import React, { useEffect, useRef, useState } from 'react';

interface ScrubNumberProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  decimals?: number;
  suffix?: string;
  className?: string;
  onDragStart?: () => void;
  onChange: (val: number) => void;
  onCommit?: (val: number) => void;
}

export const ScrubNumber: React.FC<ScrubNumberProps> = ({
  value,
  min,
  max,
  step = 1,
  decimals = 0,
  suffix = '',
  className = '',
  onDragStart,
  onChange,
  onCommit,
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value.toFixed(decimals));
  const latestRef = useRef(value);
  latestRef.current = value;

  useEffect(() => {
    if (!editing) setDraft(value.toFixed(decimals));
  }, [value, decimals, editing]);

  const clampSnap = (n: number) => {
    const clamped = Math.max(min, Math.min(max, n));
    return Number(clamped.toFixed(decimals));
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (editing) return;
    e.preventDefault();
    const startY = e.clientY;
    const startVal = value;
    let moved = false;
    onDragStart?.();

    const onMove = (ev: MouseEvent) => {
      const dy = startY - ev.clientY;
      if (Math.abs(dy) > 2) moved = true;
      const mult = ev.shiftKey ? 0.2 : 1;
      const next = clampSnap(startVal + Math.round((dy / 3) * mult) * step);
      if (next !== latestRef.current) {
        latestRef.current = next;
        onChange(next);
      }
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (moved) onCommit?.(latestRef.current);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const commitDraft = () => {
    setEditing(false);
    const parsed = parseFloat(draft);
    if (!Number.isNaN(parsed)) {
      const next = clampSnap(parsed);
      onDragStart?.();
      onChange(next);
      onCommit?.(next);
    } else {
      setDraft(value.toFixed(decimals));
    }
  };

  if (editing) {
    return (
      <input
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commitDraft}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commitDraft();
          if (e.key === 'Escape') setEditing(false);
        }}
        className="w-14 px-1 py-0.5 rounded bg-[var(--bg-input)] border border-[var(--accent)] font-mono-tabular text-[12px] text-[var(--text-primary)] outline-none"
      />
    );
  }

  return (
    <span
      onMouseDown={handleMouseDown}
      onDoubleClick={() => setEditing(true)}
      title="Drag vertically to adjust · Double-click to type"
      className={`inline-flex items-center gap-1 cursor-ns-resize whitespace-nowrap font-mono-tabular hover:text-[var(--accent)] transition-colors ${className}`}
    >
      <span>{value.toFixed(decimals)}</span>
      {suffix && <span className="text-[10px] text-[var(--text-muted)]">{suffix}</span>}
    </span>
  );
};
