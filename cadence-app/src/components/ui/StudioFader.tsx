import React, { useCallback, useEffect, useRef, useState } from 'react';

interface StudioFaderProps {
  valueDb: number;
  minDb?: number;
  maxDb?: number;
  showScale?: boolean;
  height?: number;
  accentColor?: string;
  onDragStart?: () => void;
  onChange: (db: number) => void;
  onCommit?: (db: number) => void;
}

const TICKS = [6, 0, -6, -12, -24, -48];

// Piecewise logarithmic studio fader curve:
// -60..-24 dB -> 0.00..0.22
// -24..-12 dB -> 0.22..0.48
// -12..+6  dB -> 0.48..1.00
function dbToRatioLog(db: number, minDb = -60, maxDb = 6): number {
  const clamped = Math.max(minDb, Math.min(maxDb, db));
  if (clamped <= -24) {
    return ((clamped - minDb) / Math.max(1, -24 - minDb)) * 0.22;
  }
  if (clamped <= -12) {
    return 0.22 + ((clamped + 24) / 12) * 0.26;
  }
  return 0.48 + ((clamped + 12) / (maxDb + 12)) * 0.52;
}

function ratioToDbLog(ratio: number, minDb = -60, maxDb = 6): number {
  const r = Math.max(0, Math.min(1, ratio));
  if (r <= 0.22) {
    return minDb + (r / 0.22) * (-24 - minDb);
  }
  if (r <= 0.48) {
    return -24 + ((r - 0.22) / 0.26) * 12;
  }
  return -12 + ((r - 0.48) / 0.52) * (maxDb + 12);
}

export const StudioFader: React.FC<StudioFaderProps> = ({
  valueDb,
  minDb = -60,
  maxDb = 6,
  showScale = true,
  height = 112,
  accentColor = 'var(--accent)',
  onDragStart,
  onChange,
  onCommit,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [wheeling, setWheeling] = useState(false);
  const latestRef = useRef(valueDb);
  latestRef.current = valueDb;

  const callbacksRef = useRef({ onDragStart, onChange, onCommit });
  callbacksRef.current = { onDragStart, onChange, onCommit };

  const wheelStateRef = useRef<{ active: boolean; timer: number | null }>({
    active: false,
    timer: null,
  });

  const ratio = dbToRatioLog(valueDb, minDb, maxDb);

  const clampDb = useCallback(
    (raw: number) => {
      const snapped = Math.abs(raw) < 0.35 ? 0 : raw;
      return Math.max(minDb, Math.min(maxDb, Math.round(snapped * 10) / 10));
    },
    [minDb, maxDb],
  );

  const clientYToDb = useCallback(
    (clientY: number) => {
      const el = trackRef.current;
      if (!el) return latestRef.current;
      const rect = el.getBoundingClientRect();
      const pad = 9;
      const usable = Math.max(10, rect.height - pad * 2);
      const y = Math.max(0, Math.min(usable, clientY - rect.top - pad));
      const r = 1 - y / usable;
      let raw = ratioToDbLog(r, minDb, maxDb);
      if (Math.abs(raw) < 0.45) raw = 0; // 0 dB unity detent
      return Math.max(minDb, Math.min(maxDb, Math.round(raw * 10) / 10));
    },
    [minDb, maxDb],
  );

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;

    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      const stepDb = ev.shiftKey ? 0.1 : 0.5;
      const delta = (ev.deltaY < 0 ? 1 : -1) * stepDb;

      if (!wheelStateRef.current.active) {
        wheelStateRef.current.active = true;
        setWheeling(true);
        callbacksRef.current.onDragStart?.();
      }

      const next = Math.max(minDb, Math.min(maxDb, Math.round((latestRef.current + delta) * 10) / 10));
      if (next !== latestRef.current) {
        latestRef.current = next;
        callbacksRef.current.onChange(next);
      }

      if (wheelStateRef.current.timer !== null) {
        window.clearTimeout(wheelStateRef.current.timer);
      }
      wheelStateRef.current.timer = window.setTimeout(() => {
        wheelStateRef.current.active = false;
        wheelStateRef.current.timer = null;
        setWheeling(false);
        callbacksRef.current.onCommit?.(latestRef.current);
      }, 320);
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
      if (wheelStateRef.current.timer !== null) {
        window.clearTimeout(wheelStateRef.current.timer);
      }
    };
  }, [minDb, maxDb]);

  const resetUnity = () => {
    onDragStart?.();
    latestRef.current = 0;
    onChange(0);
    onCommit?.(0);
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    if (e.ctrlKey || e.metaKey || e.altKey) {
      resetUnity();
      return;
    }

    setDragging(true);
    onDragStart?.();
    let lastY = e.clientY;
    if (!e.shiftKey) {
      const firstVal = clientYToDb(e.clientY);
      latestRef.current = firstVal;
      onChange(firstVal);
    }

    const onMove = (ev: MouseEvent) => {
      const dy = lastY - ev.clientY;
      lastY = ev.clientY;
      const next = ev.shiftKey
        ? clampDb(latestRef.current + dy * 0.08)
        : clientYToDb(ev.clientY);
      if (next !== latestRef.current) {
        latestRef.current = next;
        onChange(next);
      }
    };
    const onUp = () => {
      setDragging(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      onCommit?.(latestRef.current);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    resetUnity();
  };

  const unityRatio = dbToRatioLog(0, minDb, maxDb);
  const showHud = dragging || wheeling;
  const formattedDb =
    valueDb <= minDb + 0.5 ? '-∞' : `${valueDb > 0 ? '+' : ''}${valueDb.toFixed(1)} dB`;

  return (
    <div className="flex items-stretch select-none" style={{ height }}>
      {showScale && (
        <div className="relative w-6 mr-1 text-[8.5px] font-mono-tabular text-[var(--text-muted)]">
          {TICKS.map((t) => {
            const pct = (1 - dbToRatioLog(t, minDb, maxDb)) * 100;
            return (
              <span
                key={t}
                style={{ top: `calc(${pct}% - 5px)` }}
                className="absolute right-0.5 leading-none"
              >
                {t > 0 ? `+${t}` : t}
              </span>
            );
          })}
        </div>
      )}

      <div
        ref={trackRef}
        onMouseDown={handleMouseDown}
        onDoubleClick={handleDoubleClick}
        title="Logarithmic fader · Shift+Drag/Wheel=fine · Double/Ctrl/Alt-click resets to 0.0 dB"
        className="relative w-7 flex items-center justify-center cursor-ns-resize"
      >
        <div className="w-1.5 h-full rounded-full studio-well relative overflow-hidden">
          <div
            className="absolute bottom-0 left-0 right-0 opacity-45"
            style={{ height: `${ratio * 100}%`, backgroundColor: accentColor }}
          />
        </div>

        <div
          style={{ bottom: `${unityRatio * 100}%` }}
          className="absolute left-0.5 right-0.5 h-px bg-[var(--border-strong)] pointer-events-none"
        />

        <div
          style={{ bottom: `calc(${ratio * 100}% - 8px)` }}
          className={`absolute left-0.5 right-0.5 h-4 rounded-[3px] border flex items-center justify-center shadow-sm transition-colors ${
            showHud
              ? 'bg-[var(--bg-active)] border-[var(--accent)]'
              : 'bg-[var(--bg-elevated)] border-[var(--border-strong)] hover:border-[var(--text-secondary)]'
          }`}
        >
          <div className="w-3.5 h-[1.5px] rounded-full bg-[var(--text-primary)] opacity-85" />
          {showHud && (
            <div
              style={{ boxShadow: 'var(--shadow-popover)' }}
              className="pointer-events-none absolute left-7 top-1/2 -translate-y-1/2 z-40 px-1.5 py-0.5 rounded bg-[var(--bg-panel)] border border-[var(--accent)] text-[9.5px] font-mono-tabular font-semibold text-[var(--text-primary)] whitespace-nowrap"
            >
              {formattedDb}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
