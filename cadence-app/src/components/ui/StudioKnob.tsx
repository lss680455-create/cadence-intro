import React, { useCallback, useEffect, useRef, useState } from 'react';

interface StudioKnobProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  size?: number;
  bipolar?: boolean;
  label?: string;
  unit?: string;
  accentColor?: string;
  formatValue?: (val: number) => string;
  onDragStart?: () => void;
  onChange: (val: number) => void;
  onCommit?: (val: number) => void;
}

const START_ANGLE = 135;
const SWEEP = 270;

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number): string {
  const start = polarToCartesian(cx, cy, r, startAngle);
  const end = polarToCartesian(cx, cy, r, endAngle);
  const diff = endAngle - startAngle;
  const largeArc = Math.abs(diff) > 180 ? 1 : 0;
  const sweepFlag = diff >= 0 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} ${sweepFlag} ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

export const StudioKnob: React.FC<StudioKnobProps> = ({
  value,
  min,
  max,
  step = 1,
  defaultValue,
  size = 34,
  bipolar = false,
  label,
  unit = '',
  accentColor = 'var(--accent)',
  formatValue,
  onDragStart,
  onChange,
  onCommit,
}) => {
  const [dragging, setDragging] = useState(false);
  const [wheeling, setWheeling] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const knobRef = useRef<HTMLDivElement>(null);
  const escapedRef = useRef(false);
  const latestValRef = useRef(value);
  latestValRef.current = value;

  const callbacksRef = useRef({ onDragStart, onChange, onCommit });
  callbacksRef.current = { onDragStart, onChange, onCommit };

  const wheelStateRef = useRef<{ active: boolean; timer: number | null }>({
    active: false,
    timer: null,
  });

  const span = Math.max(0.0001, max - min);
  const norm = Math.max(0, Math.min(1, (value - min) / span));
  const angle = START_ANGLE + norm * SWEEP;
  const centerAngle = START_ANGLE + SWEEP / 2;

  const cx = size / 2;
  const cy = size / 2;
  const r = size / 2 - 4;

  const snapValue = useCallback(
    (raw: number) => {
      const clamped = Math.max(min, Math.min(max, raw));
      const stepped = Math.round((clamped - min) / step) * step + min;
      const decimals = step < 1 ? Math.max(1, String(step).split('.')[1]?.length ?? 1) : 0;
      return Number(Math.max(min, Math.min(max, stepped)).toFixed(decimals));
    },
    [min, max, step],
  );

  const resetToDefault = useCallback(() => {
    const resetTarget = defaultValue ?? (bipolar ? (min + max) / 2 : min);
    const snapped = snapValue(resetTarget);
    callbacksRef.current.onDragStart?.();
    callbacksRef.current.onChange(snapped);
    callbacksRef.current.onCommit?.(snapped);
  }, [defaultValue, bipolar, min, max, snapValue]);

  useEffect(() => {
    const el = knobRef.current;
    if (!el) return;

    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      const dir = ev.deltaY < 0 ? 1 : -1;
      const coarseStep = Math.max(step, span * 0.025);
      const fineStep = Math.max(step, span * 0.005);
      const delta = dir * (ev.shiftKey ? fineStep : coarseStep);

      if (!wheelStateRef.current.active) {
        wheelStateRef.current.active = true;
        setWheeling(true);
        callbacksRef.current.onDragStart?.();
      }

      const next = snapValue(latestValRef.current + delta);
      if (next !== latestValRef.current) {
        latestValRef.current = next;
        callbacksRef.current.onChange(next);
      }

      if (wheelStateRef.current.timer !== null) {
        window.clearTimeout(wheelStateRef.current.timer);
      }
      wheelStateRef.current.timer = window.setTimeout(() => {
        wheelStateRef.current.active = false;
        wheelStateRef.current.timer = null;
        setWheeling(false);
        callbacksRef.current.onCommit?.(latestValRef.current);
      }, 320);
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
      if (wheelStateRef.current.timer !== null) {
        window.clearTimeout(wheelStateRef.current.timer);
      }
    };
  }, [snapValue, span, step]);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    if (e.ctrlKey || e.metaKey || e.altKey) {
      resetToDefault();
      return;
    }

    const startY = e.clientY;
    const startVal = value;
    setDragging(true);
    onDragStart?.();

    const onMove = (ev: MouseEvent) => {
      const dy = startY - ev.clientY;
      const sensitivity = ev.shiftKey ? 450 : 140;
      const next = snapValue(startVal + (dy / sensitivity) * span);
      if (next !== latestValRef.current) {
        latestValRef.current = next;
        onChange(next);
      }
    };

    const onUp = () => {
      setDragging(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('blur', onUp);
      onCommit?.(latestValRef.current);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('blur', onUp);
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    resetToDefault();
  };

  const startEditing = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    escapedRef.current = false;
    setDraft(step < 1 ? value.toFixed(1) : String(Math.round(value)));
    setEditing(true);
  };

  const commitDraft = () => {
    setEditing(false);
    if (escapedRef.current) {
      escapedRef.current = false;
      return;
    }
    const parsed = parseFloat(draft.trim());
    if (!Number.isFinite(parsed)) return;
    const snapped = snapValue(parsed);
    callbacksRef.current.onDragStart?.();
    callbacksRef.current.onChange(snapped);
    callbacksRef.current.onCommit?.(snapped);
  };

  const displayText = formatValue
    ? formatValue(value)
    : `${step < 1 ? value.toFixed(1) : Math.round(value)}${unit ? ` ${unit}` : ''}`;

  const indicatorPt = polarToCartesian(cx, cy, r - 4, angle);
  const showHud = dragging || wheeling;

  return (
    <div className="flex flex-col items-center gap-0.5 select-none">
      <div
        ref={knobRef}
        onMouseDown={handleMouseDown}
        onDoubleClick={handleDoubleClick}
        title={`${label ?? 'Control'}: ${displayText} (Drag/Wheel, Shift=fine, Double/Ctrl/Alt-click=reset)`}
        className="relative cursor-ns-resize group"
        style={{ width: size, height: size }}
      >
        {showHud && (
          <div
            style={{ boxShadow: 'var(--shadow-popover)' }}
            className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 z-40 px-1.5 py-0.5 rounded bg-[var(--bg-panel)] border border-[var(--accent)] text-[9.5px] font-mono-tabular font-semibold text-[var(--text-primary)] whitespace-nowrap"
          >
            {displayText}
          </div>
        )}
        <svg width={size} height={size} className="overflow-visible block">
          {/* Background 270deg track */}
          <path
            d={describeArc(cx, cy, r, START_ANGLE, START_ANGLE + SWEEP)}
            fill="none"
            stroke="var(--knob-track)"
            strokeWidth={2.5}
            strokeLinecap="round"
          />

          {/* Active arc */}
          {bipolar ? (
            Math.abs(angle - centerAngle) > 1.5 && (
              <path
                d={describeArc(
                  cx,
                  cy,
                  r,
                  Math.min(centerAngle, angle),
                  Math.max(centerAngle, angle),
                )}
                fill="none"
                stroke={accentColor}
                strokeWidth={2.5}
                strokeLinecap="round"
              />
            )
          ) : (
            norm > 0.005 && (
              <path
                d={describeArc(cx, cy, r, START_ANGLE, angle)}
                fill="none"
                stroke={accentColor}
                strokeWidth={2.5}
                strokeLinecap="round"
              />
            )
          )}

          {/* Inner dial cap */}
          <circle
            cx={cx}
            cy={cy}
            r={Math.max(5, r - 4.5)}
            fill="var(--bg-elevated)"
            stroke={showHud ? accentColor : 'var(--border-strong)'}
            strokeWidth={1}
          />

          {/* Pointer line */}
          <line
            x1={cx}
            y1={cy}
            x2={indicatorPt.x}
            y2={indicatorPt.y}
            stroke={showHud ? accentColor : 'var(--text-primary)'}
            strokeWidth={1.6}
            strokeLinecap="round"
          />
        </svg>
      </div>

      {label && (
        <span
          onMouseDown={handleMouseDown}
          onDoubleClick={handleDoubleClick}
          title={`${label}: Drag vertically or use Wheel (Click value below to type)`}
          className="text-[9.5px] leading-tight text-[var(--text-secondary)] truncate max-w-[60px] cursor-ns-resize"
        >
          {label}
        </span>
      )}
      {editing ? (
        <input
          type="text"
          autoFocus
          value={draft}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitDraft}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitDraft();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              escapedRef.current = true;
              setEditing(false);
            }
          }}
          className="w-12 px-1 py-0 text-center rounded bg-[var(--bg-input)] border border-[var(--accent)] text-[9.5px] leading-tight font-mono-tabular text-[var(--text-primary)] outline-none"
        />
      ) : (
        <button
          type="button"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={startEditing}
          title="Click to type exact value"
          className="px-1 rounded text-[9.5px] leading-tight font-mono-tabular text-[var(--text-muted)] hover:text-[var(--accent)] hover:bg-[var(--bg-hover)] transition-colors cursor-text"
        >
          {displayText}
        </button>
      )}
    </div>
  );
};
