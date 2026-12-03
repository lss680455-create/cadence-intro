import React from 'react';
import { Disc3, FolderKanban, MessageSquare, Music2, Sliders } from 'lucide-react';
import { useDawStore, type LeftSidebarTab } from '../store/useDawStore';
import { ThreadsPanel } from './sidebar/ThreadsPanel';
import { ProjectsPanel } from './sidebar/ProjectsPanel';
import { SoundLibraryPanel } from './sidebar/SoundLibraryPanel';
import { EffectsLibraryPanel } from './sidebar/EffectsLibraryPanel';
import { FilesPanel } from './sidebar/FilesPanel';

const RAIL_ITEMS: { id: LeftSidebarTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'projects', label: 'Songs & Projects', icon: Disc3 },
  { id: 'threads', label: 'AI Threads', icon: MessageSquare },
  { id: 'sounds', label: 'Sounds', icon: Music2 },
  { id: 'effects', label: 'Effects', icon: Sliders },
  { id: 'files', label: 'History & I/O', icon: FolderKanban },
];

export const LeftSidebar: React.FC = () => {
  const leftOpen = useDawStore((s) => s.leftOpen);
  const leftTab = useDawStore((s) => s.leftTab);
  const leftWidth = useDawStore((s) => s.leftWidth);
  const setLeftTab = useDawStore((s) => s.setLeftTab);
  const setLeftOpen = useDawStore((s) => s.setLeftOpen);

  return (
    <aside className="flex shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-panel)] h-full">
      {/* Slim 44px Icon Rail */}
      <div className="w-[44px] shrink-0 flex flex-col items-center py-2 gap-1.5 border-r border-[var(--border-subtle)]">
        {RAIL_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = leftOpen && leftTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                if (active) {
                  setLeftOpen(false);
                } else {
                  setLeftTab(item.id);
                }
              }}
              title={item.label}
              className={`relative w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
                active
                  ? 'bg-[var(--bg-active)] text-[var(--text-primary)] border border-[var(--border-strong)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              {active && (
                <span className="absolute -left-[6px] top-1.5 bottom-1.5 w-[2px] rounded-r bg-[var(--accent)]" />
              )}
              <Icon className="w-4 h-4" />
            </button>
          );
        })}
      </div>

      {/* Collapsible Resizable Drawer */}
      {leftOpen && (
        <div
          style={{ width: leftWidth }}
          className="flex flex-col min-h-0 overflow-hidden bg-[var(--bg-panel)]"
        >
          {leftTab === 'projects' && <ProjectsPanel />}
          {leftTab === 'threads' && <ThreadsPanel />}
          {leftTab === 'sounds' && <SoundLibraryPanel />}
          {leftTab === 'effects' && <EffectsLibraryPanel />}
          {leftTab === 'files' && <FilesPanel />}
        </div>
      )}
    </aside>
  );
};
