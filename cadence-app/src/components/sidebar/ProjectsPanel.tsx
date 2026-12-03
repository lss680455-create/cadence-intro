import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Disc3,
  FolderKanban,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useDawStore } from '../../store/useDawStore';
import type { ProjectSummary } from '../../types/project';

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

export const ProjectsPanel: React.FC = () => {
  const activeProjectId = useDawStore((s) => s.activeProjectId);
  const projectCatalog = useDawStore((s) => s.projectCatalog);
  const threads = useDawStore((s) => s.threads);
  const project = useDawStore((s) => s.project);
  const switchProject = useDawStore((s) => s.switchProject);
  const createNewProject = useDawStore((s) => s.createNewProject);
  const duplicateProject = useDawStore((s) => s.duplicateProject);
  const renameProject = useDawStore((s) => s.renameProject);
  const deleteProject = useDawStore((s) => s.deleteProject);
  const setProjectsModalOpen = useDawStore((s) => s.setProjectsModalOpen);

  const [query, setQuery] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const liveCatalog = useMemo<ProjectSummary[]>(() => {
    const activeMsgCount = threads.reduce((acc, t) => acc + t.messages.length, 0);
    return projectCatalog.map((item) =>
      item.id === activeProjectId
        ? {
            ...item,
            name: project.meta.name,
            bpm: project.meta.bpm,
            timeSignature: project.meta.timeSignature,
            keyRoot: project.meta.keyRoot,
            scale: project.meta.scale,
            totalBars: project.meta.totalBars,
            trackCount: project.tracks.length,
            clipCount: project.clips.length,
            threadCount: threads.length,
            messageCount: activeMsgCount,
          }
        : item,
    );
  }, [projectCatalog, activeProjectId, threads, project]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return liveCatalog;
    return liveCatalog.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        `${p.keyRoot} ${p.scale}`.toLowerCase().includes(q) ||
        String(p.bpm).includes(q),
    );
  }, [liveCatalog, query]);

  const handleQuickNew = async () => {
    setBusyId('__new__');
    try {
      await createNewProject({
        name: `Song ${liveCatalog.length + 1}`,
        bpm: 120,
        keyRoot: 'C',
        scale: 'Minor',
        totalBars: 32,
        template: 'empty',
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex flex-col h-full">
      <div className="h-10 px-3 flex items-center justify-between border-b border-[var(--border-subtle)] shrink-0">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          Songs ({liveCatalog.length})
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void handleQuickNew()}
            disabled={busyId !== null}
            title="New Song Project (with independent AI chat)"
            className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] disabled:opacity-50"
          >
            <Plus className="w-3 h-3" />
            <span>New</span>
          </button>
          <button
            type="button"
            onClick={() => setProjectsModalOpen(true)}
            title="Open Full Project Manager"
            className="p-1 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <FolderKanban className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {liveCatalog.length > 3 && (
        <div className="px-2.5 pt-2 shrink-0">
          <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[var(--bg-input)] border border-[var(--border-subtle)]">
            <Search className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter songs..."
              className="w-full bg-transparent text-[11.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
        {filtered.map((item) => {
          const isActive = item.id === activeProjectId;
          const isRenaming = renamingId === item.id;
          const isConfirmingDelete = confirmDeleteId === item.id;

          return (
            <div
              key={item.id}
              onClick={() => {
                if (!isRenaming && !isConfirmingDelete && !isActive && busyId === null) {
                  setBusyId(item.id);
                  void switchProject(item.id).finally(() => setBusyId(null));
                }
              }}
              className={`group rounded-lg p-2 border transition-colors ${
                isActive
                  ? 'bg-[var(--bg-active)] border-[var(--accent)]/60'
                  : 'bg-[var(--bg-elevated)]/60 border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer'
              }`}
            >
              <div className="flex items-start justify-between gap-1.5">
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  <Disc3
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isActive ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                    }`}
                  />
                  {isRenaming ? (
                    <input
                      autoFocus
                      value={renameDraft}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onBlur={() => {
                        if (renameDraft.trim()) {
                          void renameProject(item.id, renameDraft.trim());
                        }
                        setRenamingId(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if (e.key === 'Enter') {
                          if (renameDraft.trim()) {
                            void renameProject(item.id, renameDraft.trim());
                          }
                          setRenamingId(null);
                        } else if (e.key === 'Escape') {
                          e.stopPropagation();
                          setRenamingId(null);
                        }
                      }}
                      className="w-full px-1.5 py-0.5 rounded bg-[var(--bg-input)] border border-[var(--accent)] text-[11.5px] text-[var(--text-primary)] outline-none"
                    />
                  ) : (
                    <span className="text-[12px] font-medium text-[var(--text-primary)] truncate">
                      {item.name}
                    </span>
                  )}
                </div>

                {isActive && !isRenaming && (
                  <span className="text-[9px] font-mono-tabular uppercase px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)] shrink-0">
                    Active
                  </span>
                )}
              </div>

              <div className="mt-1 flex items-center justify-between gap-2 text-[10px] font-mono-tabular text-[var(--text-muted)]">
                <span className="truncate">
                  {item.bpm} BPM · {item.keyRoot} {item.scale}
                </span>
                <span className="shrink-0">{formatRelativeTime(item.updatedAt)}</span>
              </div>

              <div className="mt-1.5 flex items-center justify-between gap-1">
                <div className="flex items-center gap-1.5 text-[10px] text-[var(--text-secondary)]">
                  <span>{item.trackCount} trk</span>
                  <span>·</span>
                  <span
                    className="inline-flex items-center gap-0.5 text-[var(--text-secondary)]"
                    title="Isolated AI Threads & Messages for this song"
                  >
                    <MessageSquare className="w-2.5 h-2.5 text-[var(--accent)]" />
                    <span>
                      {item.threadCount} · {item.messageCount} msg
                    </span>
                  </span>
                </div>

                {!isConfirmingDelete && (
                  <div
                    className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      title="Rename Song"
                      onClick={() => {
                        setRenamingId(item.id);
                        setRenameDraft(item.name);
                      }}
                      className="p-1 rounded hover:bg-[var(--bg-panel)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <Pencil className="w-2.5 h-2.5" />
                    </button>
                    <button
                      type="button"
                      title="Duplicate Song (new independent AI chat)"
                      onClick={() => void duplicateProject(item.id)}
                      className="p-1 rounded hover:bg-[var(--bg-panel)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <Copy className="w-2.5 h-2.5" />
                    </button>
                    {liveCatalog.length > 1 && (
                      <button
                        type="button"
                        title="Delete Song Project"
                        onClick={() => setConfirmDeleteId(item.id)}
                        className="p-1 rounded hover:bg-red-500/15 text-[var(--text-muted)] hover:text-red-400"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {isConfirmingDelete && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="mt-2 pt-1.5 border-t border-red-500/30 flex items-center justify-between gap-1.5 text-[10.5px]"
                >
                  <span className="text-red-400">Delete song & its AI chat?</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="px-1.5 py-0.5 rounded bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteId(null);
                        void deleteProject(item.id);
                      }}
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-red-500/80 text-white hover:bg-red-500"
                    >
                      <Check className="w-2.5 h-2.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="py-8 text-center text-[11.5px] text-[var(--text-muted)]">
            No matching song projects
          </div>
        )}
      </div>

      <div className="p-2 border-t border-[var(--border-subtle)] shrink-0">
        <button
          type="button"
          onClick={() => setProjectsModalOpen(true)}
          className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[11.5px] text-[var(--text-primary)]"
        >
          <FolderKanban className="w-3.5 h-3.5 text-[var(--accent)]" />
          <span>Manage All Projects</span>
        </button>
      </div>
    </div>
  );
};
