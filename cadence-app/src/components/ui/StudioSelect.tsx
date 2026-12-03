import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface StudioSelectOption {
  value: string;
  label: string;
}

interface StudioSelectProps {
  value: string;
  options: StudioSelectOption[];
  onChange: (value: string) => void;
  size?: 'xs' | 'sm';
  className?: string;
  placeholder?: string;
  align?: 'left' | 'right';
}

export const StudioSelect: React.FC<StudioSelectProps> = ({
  value,
  options,
  onChange,
  size = 'xs',
  className = '',
  placeholder = 'Select...',
  align = 'left',
}) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    right: number;
    minWidth: number;
  } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selected = options.find((o) => o.value === value);

  const toggleOpen = () => {
    if (!open && rootRef.current) {
      const rect = rootRef.current.getBoundingClientRect();
      const menuMaxH = 248;
      const openUpward = rect.bottom + menuMaxH > window.innerHeight && rect.top > menuMaxH;
      setCoords({
        top: openUpward ? undefined : Math.max(8, Math.min(window.innerHeight - menuMaxH, rect.bottom + 4)),
        bottom: openUpward ? Math.max(8, window.innerHeight - rect.top + 4) : undefined,
        left: rect.left,
        right: window.innerWidth - rect.right,
        minWidth: rect.width,
      });
    }
    setOpen((v) => !v);
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        rootRef.current &&
        !rootRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setOpen(false);
      }
    };
    const onScrollOrResize = () => setOpen(false);

    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open]);

  const padCls = size === 'sm' ? 'px-2.5 py-1.5 text-[12px]' : 'px-2 py-0.5 text-[11px]';

  return (
    <div ref={rootRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        onClick={toggleOpen}
        className={`w-full flex items-center justify-between gap-1.5 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] whitespace-nowrap transition-colors ${padCls}`}
      >
        <span className="truncate">{selected?.label ?? placeholder}</span>
        <ChevronDown className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
      </button>

      {open &&
        coords &&
        createPortal(
          <div
            ref={menuRef}
            data-studio-select-menu="true"
            style={{
              position: 'fixed',
              top: coords.top,
              bottom: coords.bottom,
              left: align === 'left' ? coords.left : undefined,
              right: align === 'right' ? coords.right : undefined,
              minWidth: coords.minWidth,
              boxShadow: 'var(--shadow-popover)',
            }}
            className="z-[9999] w-max max-w-[240px] max-h-60 overflow-y-auto rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] py-1"
          >
            {options.map((opt) => {
              const active = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left text-[11.5px] whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                      : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {active && <Check className="w-3 h-3 shrink-0" />}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
};
