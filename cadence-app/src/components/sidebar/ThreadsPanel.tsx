import React, { useState } from 'react';
import { Disc3, MessageSquare, Pencil, Plus, Trash2 } from 'lucide-react';
import { useDawStore } from '../../store/useDawStore';

export const ThreadsPanel: React.FC = () => {
  const projectName = useDawStore((s) => s.project.meta.name);
  const threads = useDawStore((s) => s.threads);
  const activeThreadId = useDawStore((s) => s.activeThreadId);
  const runningThreadId = useDawStore((s) => s.agentStatus?.threadId);
  const setActiveThread = useDawStore((s) => s.setActiveThread);
  const createNewThread = useDawStore((s) => s.createNewThread);
  const deleteThread = useDawStore((s) => s.deleteThread);
  const renameThread = useDawStore((s) => s.renameThread);
  const setRightOpen = useDawStore((s) => s.setRightOpen);
  const setLeftTab = useDawStore((s) => s.setLeftTab);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  return (
    <div className="flex flex-col h-full">
      <div className="h-10 px-3 flex items-center justify-between border-b border-[var(--border-subtle)] shrink-0">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          Threads
        </span>
        <button
          onClick={() => {
            createNewThread();
            setRightOpen(true);
          }}
          className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
        >
          <Plus className="w-3 h-3" />
          <span>New</span>
        </button>
      </div>

      {/* Active Song Scope Indicator */}
      <div className="px-2.5 pt-2 pb-1 shrink-0">
        <button
          type="button"
          onClick={() => setLeftTab('projects')}
          title="AI conversations in this list belong exclusively to this song project. Click to switch songs."
          className="w-full flex items-center justify-between gap-1.5 px-2 py-1 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[10.5px] text-[var(--text-secondary)]"
        >
          <span className="flex items-center gap-1.5 min-w-0">
            <Disc3 className="w-3 h-3 text-[var(--accent)] shrink-0" />
            <span className="truncate font-medium text-[var(--text-primary)]">{projectName}</span>
          </span>
          <span className="text-[9.5px] font-mono-tabular text-[var(--text-muted)] shrink-0">
            Scoped
          </span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {threads.map((thread) => {
          const isActive = thread.id === activeThreadId;
          const isRenaming = renamingId === thread.id;
          const lastMsg = thread.messages[thread.messages.length - 1];
          return (
            <div
              key={thread.id}
              onClick={() => {
                if (!isRenaming) {
                  setActiveThread(thread.id);
                  setRightOpen(true);
                }
              }}
              className={`group w-full text-left px-2.5 py-2 rounded-lg transition-colors border cursor-pointer ${
                isActive
                  ? 'bg-[var(--bg-active)] border-[var(--border-strong)]'
                  : 'border-transparent hover:bg-[var(--bg-hover)]'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  <MessageSquare className="w-3 h-3 shrink-0 text-[var(--text-muted)]" />
                  {isRenaming ? (
                    <input
                      autoFocus
                      value={renameDraft}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onBlur={() => {
                        if (renameDraft.trim()) renameThread(thread.id, renameDraft.trim());
                        setRenamingId(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if (e.key === 'Enter') {
                          if (renameDraft.trim()) renameThread(thread.id, renameDraft.trim());
                          setRenamingId(null);
                        } else if (e.key === 'Escape') {
                          e.stopPropagation();
                          setRenamingId(null);
                        }
                      }}
                      className="w-full px-1 py-0.5 rounded bg-[var(--bg-input)] border border-[var(--accent)] text-[11.5px] text-[var(--text-primary)] outline-none"
                    />
                  ) : (
                    <span className="text-[12px] font-medium text-[var(--text-primary)] truncate">
                      {thread.title}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <div
                    className="hidden group-hover:flex items-center gap-0.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      title="Rename Thread"
                      onClick={() => {
                        setRenamingId(thread.id);
                        setRenameDraft(thread.title);
                      }}
                      className="p-0.5 rounded hover:bg-[var(--bg-panel)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <Pencil className="w-2.5 h-2.5" />
                    </button>
                    {runningThreadId !== thread.id && (
                      <button
                        type="button"
                        title={threads.length <= 1 ? 'Clear Thread' : 'Delete Thread'}
                        onClick={() => deleteThread(thread.id)}
                        className="p-0.5 rounded hover:bg-red-500/15 text-[var(--text-muted)] hover:text-red-400"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <p className="mt-1 text-[11px] text-[var(--text-secondary)] line-clamp-1">
                {lastMsg ? lastMsg.content.replace(/[*`]/g, '') : 'Empty session — ready for prompt'}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
};
