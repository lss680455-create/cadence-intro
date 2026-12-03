import React, { useRef } from 'react';
import { ChevronDown, Maximize2, Minimize2, Piano, Sliders, Volume2 } from 'lucide-react';
import { useDawStore, type BottomDockTab } from '../store/useDawStore';
import { PianoRollView } from './PianoRollView';
import { FxChainView } from './FxChainView';
import { MixerView } from './MixerView';

const TABS: {
  id: BottomDockTab;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'piano_roll', label: 'Piano Roll', hint: 'Piano Roll (Enter)', icon: Piano },
  { id: 'fx_chain', label: 'Instrument & FX', hint: 'Instrument & FX (E)', icon: Sliders },
  { id: 'mixer', label: 'Mixer', hint: 'MixConsole (F3)', icon: Volume2 },
];

export const BottomDock: React.FC = () => {
  const bottomOpen = useDawStore((s) => s.bottomOpen);
  const bottomMaximized = useDawStore((s) => s.bottomMaximized);
  const bottomTab = useDawStore((s) => s.bottomTab);
  const bottomHeight = useDawStore((s) => s.bottomHeight);
  const activePane = useDawStore((s) => s.activePane);
  const tracks = useDawStore((s) => s.project.tracks);
  const selectedTrackId = useDawStore((s) => s.selection.trackId);

  const setBottomTab = useDawStore((s) => s.setBottomTab);
  const setBottomHeight = useDawStore((s) => s.setBottomHeight);
  const toggleBottomOpen = useDawStore((s) => s.toggleBottomOpen);
  const toggleBottomMaximized = useDawStore((s) => s.toggleBottomMaximized);
  const setActivePane = useDawStore((s) => s.setActivePane);

  const dragStartRef = useRef<{ y: number; h: number } | null>(null);
  const activeTrack = tracks.find((t) => t.id === selectedTrackId);

  if (!bottomOpen) return null;

  const handleResizeMouseDown = (e: React.MouseEvent) => {
    dragStartRef.current = { y: e.clientY, h: bottomHeight };
    const onMove = (ev: MouseEvent) => {
      if (!dragStartRef.current) return;
      const delta = dragStartRef.current.y - ev.clientY;
      setBottomHeight(dragStartRef.current.h + delta);
    };
    const onUp = () => {
      dragStartRef.current = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const isLowerPaneFocused = activePane === 'piano_roll' && bottomTab === 'piano_roll';

  return (
    <section
      style={bottomMaximized ? undefined : { height: bottomHeight }}
      className={`${
        bottomMaximized ? 'flex-1 min-h-0' : 'shrink-0'
      } flex flex-col border-t-2 ${
        isLowerPaneFocused ? 'border-t-[var(--accent)]' : 'border-t-[var(--border-subtle)]'
      } bg-[var(--bg-panel)] overflow-hidden transition-colors`}
    >
      {/* Top Resize Drag Handle (hidden while maximized) */}
      {!bottomMaximized && (
        <div
          onMouseDown={handleResizeMouseDown}
          className="h-1.5 cursor-ns-resize hover:bg-[var(--accent)]/40 transition-colors shrink-0"
          title="Drag to resize Lower Zone"
        />
      )}

      <div
        onDoubleClick={toggleBottomMaximized}
        className="h-9 px-3 flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] shrink-0 whitespace-nowrap overflow-hidden"
      >
        <div className="flex items-center gap-1" onDoubleClick={(e) => e.stopPropagation()}>
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = bottomTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => {
                  setBottomTab(tab.id);
                  if (tab.id === 'piano_roll') setActivePane('piano_roll');
                }}
                title={tab.hint}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11.5px] whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium border border-[var(--border-strong)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 shrink-0" onDoubleClick={(e) => e.stopPropagation()}>
          {activeTrack && (
            <div className="hidden sm:flex items-center gap-2 text-[11px] text-[var(--text-muted)] mr-1">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: activeTrack.color }} />
              <span className="text-[var(--text-secondary)] max-w-[140px] truncate">{activeTrack.name}</span>
            </div>
          )}

          <button
            type="button"
            onClick={toggleBottomMaximized}
            title={bottomMaximized ? 'Restore Split View (Shift+E)' : 'Maximize Lower Zone (Shift+E)'}
            className={`p-1 rounded-md transition-colors ${
              bottomMaximized
                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            {bottomMaximized ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={toggleBottomOpen}
            title="Collapse Lower Zone (Ctrl+Alt+B)"
            className="p-1 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Tab Content */}
      <div className="flex-1 min-h-0 overflow-hidden">
        {bottomTab === 'piano_roll' && <PianoRollView />}
        {bottomTab === 'fx_chain' && <FxChainView />}
        {bottomTab === 'mixer' && <MixerView />}
      </div>
    </section>
  );
};
