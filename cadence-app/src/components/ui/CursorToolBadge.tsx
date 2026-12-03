import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Eraser,
  Merge,
  MousePointer2,
  Pencil,
  Scissors,
  Sparkles,
  SquareDashed,
  TrendingUp,
  VolumeX,
  ZoomIn,
  type LucideIcon,
} from 'lucide-react';
import { useDawStore } from '../../store/useDawStore';
import type { CubaseTool } from '../../types/daw';
import { CUBASE_TOOL_META } from '../../utils/cubaseTools';

const TOOL_ICONS: Record<CubaseTool, LucideIcon> = {
  select: MousePointer2,
  range: SquareDashed,
  split: Scissors,
  glue: Merge,
  erase: Eraser,
  zoom: ZoomIn,
  mute: VolumeX,
  draw: Pencil,
  line: TrendingUp,
};

function clampBadgePos(clientX: number, clientY: number): { x: number; y: number } {
  if (typeof window === 'undefined') {
    return { x: clientX + 16, y: clientY + 18 };
  }
  const maxX = Math.max(8, window.innerWidth - 196);
  const maxY = Math.max(8, window.innerHeight - 44);
  return {
    x: Math.max(8, Math.min(maxX, clientX + 16)),
    y: Math.max(8, Math.min(maxY, clientY + 18)),
  };
}

export const CursorToolBadge: React.FC = () => {
  const activeTool = useDawStore((s) => s.activeTool);
  const toolShortcuts = useDawStore((s) => s.toolShortcuts);
  const cursorHud = useDawStore((s) => s.cursorHud);
  const anyModalOpen = useDawStore(
    (s) => s.settingsOpen || s.importLibraryOpen || s.exportModalOpen || s.shortcutsModalOpen,
  );

  const [expanded, setExpanded] = useState(false);
  const [overCanvas, setOverCanvas] = useState(false);
  const overCanvasRef = useRef(false);

  const posRef = useRef({
    x: typeof window !== 'undefined' ? Math.round(window.innerWidth / 2) : 720,
    y: typeof window !== 'undefined' ? Math.round(window.innerHeight / 2) : 450,
  });
  const badgeRef = useRef<HTMLDivElement>(null);

  const syncTransform = useCallback((clientX: number, clientY: number) => {
    const el = badgeRef.current;
    if (!el) return;
    const { x, y } = clampBadgePos(clientX, clientY);
    el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleMove = (e: MouseEvent) => {
      posRef.current = { x: e.clientX, y: e.clientY };
      const targetEl = e.target instanceof Element ? e.target : null;
      const nextOver = Boolean(targetEl?.closest('[data-cursor-tool-canvas="true"]'));
      if (nextOver !== overCanvasRef.current) {
        overCanvasRef.current = nextOver;
        setOverCanvas(nextOver);
      }
      syncTransform(e.clientX, e.clientY);
    };
    const handleLeave = () => {
      if (overCanvasRef.current) {
        overCanvasRef.current = false;
        setOverCanvas(false);
      }
    };
    window.addEventListener('pointermove', handleMove, { passive: true });
    window.addEventListener('mousemove', handleMove, { passive: true });
    window.addEventListener('blur', handleLeave);
    document.addEventListener('mouseleave', handleLeave);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('blur', handleLeave);
      document.removeEventListener('mouseleave', handleLeave);
    };
  }, [syncTransform]);

  useEffect(() => {
    if (!cursorHud) {
      setExpanded(false);
      return;
    }
    setExpanded(true);
    const delay = cursorHud.kind === 'tool' && cursorHud.toolId === 'select' ? 900 : 1350;
    const timer = window.setTimeout(() => {
      setExpanded(false);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [cursorHud?.seq]);

  const hidden = anyModalOpen || (!expanded && (activeTool === 'select' || !overCanvas));

  useEffect(() => {
    if (hidden) return;
    syncTransform(posRef.current.x, posRef.current.y);
  }, [hidden, cursorHud?.seq, activeTool, expanded, syncTransform]);

  if (typeof document === 'undefined' || hidden) {
    return null;
  }

  const isExpandedMode = expanded && cursorHud !== null;
  const activeMeta = CUBASE_TOOL_META[activeTool];
  const activeBoundKey = (toolShortcuts[activeTool] ?? activeMeta.defaultKey).toUpperCase();

  const Icon: LucideIcon = isExpandedMode
    ? cursorHud.kind === 'tool' && cursorHud.toolId
      ? TOOL_ICONS[cursorHud.toolId]
      : Sparkles
    : TOOL_ICONS[activeTool];

  const accentColor = isExpandedMode ? (cursorHud.color ?? activeMeta.color) : activeMeta.color;

  return createPortal(
    <div
      ref={badgeRef}
      data-testid="cursor-tool-badge"
      data-mode={isExpandedMode ? 'expanded' : 'compact'}
      className="fixed top-0 left-0 z-[9999] pointer-events-none select-none will-change-transform"
    >
      {isExpandedMode ? (
        <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)]/95 backdrop-blur-md shadow-[var(--shadow-popover)] text-[var(--text-primary)]">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{
              backgroundColor: accentColor,
              boxShadow: `0 0 0 2px ${accentColor}33`,
            }}
          />
          <Icon className="w-3.5 h-3.5 shrink-0" style={{ color: accentColor }} />
          <span className="text-[11.5px] font-medium whitespace-nowrap leading-none">
            {cursorHud.label}
          </span>
          <kbd className="px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-mono-tabular text-[10px] font-semibold text-[var(--text-secondary)] leading-none">
            {cursorHud.shortcut}
          </kbd>
        </div>
      ) : (
        <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)]/85 backdrop-blur-sm shadow-md text-[var(--text-primary)]">
          <Icon className="w-3 h-3 shrink-0" style={{ color: accentColor }} />
          <span className="text-[10.5px] font-medium whitespace-nowrap leading-none">
            {activeMeta.labelZh}
          </span>
          <kbd className="px-1 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-mono-tabular text-[9.5px] font-medium text-[var(--text-secondary)] leading-none">
            {activeBoundKey}
          </kbd>
        </div>
      )}
    </div>,
    document.body,
  );
};
