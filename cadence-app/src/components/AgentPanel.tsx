import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Check,
  Cpu,
  Disc3,
  Loader2,
  Lock,
  Plus,
  RotateCcw,
  Send,
  Sliders,
  Sparkles,
  Square,
  Undo2,
  X,
} from 'lucide-react';
import { useDawStore } from '../store/useDawStore';
import type { AgentWorkStatus } from '../types/agent';

const EMPTY_PROJECT_QUICK_ACTIONS = [
  {
    label: '从零写一段温暖 Lo-Fi 骨架',
    prompt: '从零帮我写一段 8 小节温暖的 Lo-Fi Hip-Hop，C Minor 88 BPM，电钢和弦、Sub Bass 与复古鼓组',
  },
  {
    label: '编一段 City Pop 律动副歌',
    prompt: '从零编一段 116 BPM 的 City Pop 副歌：电钢九和弦、放克贝斯与四拍律动鼓组',
  },
  {
    label: '构思一首 Synthwave 夜行曲',
    prompt: '从零写一段 122 BPM 的 80 年代 Synthwave 骨架，带八度贝斯与脉冲鼓组',
  },
  {
    label: '抽 12 个灵感词构思曲风',
    prompt: '帮我抽取 12 个随机灵感词，并围绕它们构思一段独特的调式、氛围和配器方案',
  },
];

const ACTIVE_PROJECT_QUICK_ACTIONS = [
  { label: '补 9/11 延伸和声', prompt: '丰富这段电钢的 9/11 延伸和声与尾音呼应' },
  { label: '鼓组切分加花', prompt: '给鼓组加切分 Hi-Hat 和小节末尾军鼓加花' },
  { label: '检查和声碰撞与混音平衡', prompt: '分析当前曲目的和声进行、声部碰撞、低音清晰度与混音平衡' },
  { label: '演奏级人性化塑形', prompt: '给当前选中的乐句加上真人演奏般的微时值呼吸、强弱拱形与表情起伏' },
  { label: '切换温暖 Lo-Fi 音色链', prompt: '帮当前音轨换个温暖音色并挂 Lo-Fi 效果链' },
  { label: '抽 12 个灵感词', prompt: '帮我抽取 12 个随机灵感词，为下一段编曲提供新的意象和配器思路' },
];

function renderInlineFormatting(line: string): React.ReactNode[] {
  const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return (
        <strong key={i} className="font-semibold text-[var(--text-primary)]">
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code
          key={i}
          className="px-1 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-mono-tabular text-[11px] text-[var(--text-primary)]"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
}

const RichMessageText: React.FC<{ content: string }> = ({ content }) => {
  const lines = content.split('\n');
  return (
    <div className="space-y-1 text-[12px] text-[var(--text-secondary)] leading-relaxed">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={idx} className="h-1" />;
        if (trimmed.startsWith('- ') || /^\d+\.\s/.test(trimmed)) {
          return (
            <div key={idx} className="pl-2 flex items-start gap-1.5">
              <span className="text-[var(--text-muted)] shrink-0">•</span>
              <span>{renderInlineFormatting(trimmed.replace(/^(-\s+|\d+\.\s+)/, ''))}</span>
            </div>
          );
        }
        return <p key={idx}>{renderInlineFormatting(line)}</p>;
      })}
    </div>
  );
};

const AgentThinkingIndicator: React.FC<{
  status: AgentWorkStatus | null;
  hasStreamingText: boolean;
}> = ({ status, hasStreamingText }) => {
  const [elapsedMs, setElapsedMs] = useState(0);
  const startedAt = status?.startedAt ?? Date.now();

  useEffect(() => {
    setElapsedMs(Math.max(0, Date.now() - startedAt));
    const timer = window.setInterval(() => {
      setElapsedMs(Math.max(0, Date.now() - startedAt));
    }, 200);
    return () => window.clearInterval(timer);
  }, [startedAt]);

  const secs = (elapsedMs / 1000).toFixed(1);
  const isThinking = !status || status.phase === 'thinking';
  const badgeText = isThinking ? 'THINKING' : 'WORKING';

  return (
    <div className="rounded-xl border border-[var(--accent)]/35 bg-[var(--bg-elevated)]/90 px-3 py-2 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="relative flex h-2 w-2 shrink-0">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[var(--accent)] opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-[var(--accent)]" />
          </span>
          <span className="text-[9.5px] font-mono-tabular font-semibold tracking-wider px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)] shrink-0">
            {badgeText}
          </span>
          <span className="text-[11.5px] text-[var(--text-primary)] truncate">
            {status?.label ?? '正在构思音乐方案…'}
          </span>
        </div>
        <div className="flex items-center gap-1 text-[10px] font-mono-tabular text-[var(--text-muted)] shrink-0">
          <Loader2 className="w-3 h-3 animate-spin text-[var(--accent)]" />
          <span>{secs}s</span>
        </div>
      </div>
      {!hasStreamingText && (
        <div className="flex items-center gap-1.5 pl-4">
          <span className="h-1.5 w-16 rounded-full bg-[var(--bg-hover)] animate-pulse" />
          <span className="h-1.5 w-24 rounded-full bg-[var(--bg-hover)] animate-pulse" />
          <span className="h-1.5 w-10 rounded-full bg-[var(--bg-hover)] animate-pulse" />
        </div>
      )}
    </div>
  );
};

export const AgentPanel: React.FC = () => {
  const rightWidth = useDawStore((s) => s.rightWidth);
  const projectName = useDawStore((s) => s.project.meta.name);
  const productionContext = useDawStore((s) => s.project.meta.productionContext);
  const threads = useDawStore((s) => s.threads);
  const activeThreadId = useDawStore((s) => s.activeThreadId);
  const createNewThread = useDawStore((s) => s.createNewThread);
  const setProjectsModalOpen = useDawStore((s) => s.setProjectsModalOpen);
  const agentRunning = useDawStore((s) => s.agentRunning);
  const agentStatus = useDawStore((s) => s.agentStatus);
  const tracks = useDawStore((s) => s.project.tracks);
  const clips = useDawStore((s) => s.project.clips);
  const selection = useDawStore((s) => s.selection);
  const pinnedTrackIds = useDawStore((s) => s.pinnedTrackIds);
  const pendingDiff = useDawStore((s) => s.pendingDiff);
  const previewingOriginal = useDawStore((s) => s.previewingOriginal);
  const aiProvider = useDawStore((s) => s.aiConfig.provider);
  const aiModelId = useDawStore((s) => s.aiConfig.modelId);
  const sections = useDawStore((s) => s.project.sections ?? []);
  const activePreviewTake = useDawStore((s) => s.activePreviewTake);
  const macroValues = useDawStore((s) => s.macroValues);
  const liveMacroPreviewProject = useDawStore((s) => s.liveMacroPreviewProject);
  const aiHistoryLedger = useDawStore((s) => s.aiHistoryLedger);
  const rollbackConflictPrompt = useDawStore((s) => s.rollbackConflictPrompt);

  const togglePinnedTrack = useDawStore((s) => s.togglePinnedTrack);
  const sendAgentPrompt = useDawStore((s) => s.sendAgentPrompt);
  const abortAgent = useDawStore((s) => s.abortAgent);
  const setPreviewingOriginal = useDawStore((s) => s.setPreviewingOriginal);
  const acceptPendingDiff = useDawStore((s) => s.acceptPendingDiff);
  const revertPendingDiff = useDawStore((s) => s.revertPendingDiff);
  const acceptClipDiff = useDawStore((s) => s.acceptClipDiff);
  const revertClipDiff = useDawStore((s) => s.revertClipDiff);
  const setSettingsOpen = useDawStore((s) => s.setSettingsOpen);
  const setDiagnosticsDrawerOpen = useDawStore((s) => s.setDiagnosticsDrawerOpen);
  const setInlinePromptOpen = useDawStore((s) => s.setInlinePromptOpen);
  const previewSectionTake = useDawStore((s) => s.previewSectionTake);
  const applySectionTake = useDawStore((s) => s.applySectionTake);
  const setMacroPreviewValues = useDawStore((s) => s.setMacroPreviewValues);
  const commitMacroValues = useDawStore((s) => s.commitMacroValues);
  const resetMacroValues = useDawStore((s) => s.resetMacroValues);
  const requestRollbackAiOperation = useDawStore((s) => s.requestRollbackAiOperation);
  const confirmRollbackAiOperation = useDawStore((s) => s.confirmRollbackAiOperation);

  const [input, setInput] = useState('');
  const [pinMenuOpen, setPinMenuOpen] = useState(false);
  const [macrosOpen, setMacrosOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const thread = threads.find((t) => t.id === activeThreadId) ?? threads[0];
  const canRun = !agentRunning && !pendingDiff;
  const lastStreamingContent =
    thread && thread.messages.length > 0 ? thread.messages[thread.messages.length - 1]?.content : '';
  const activeTrack = tracks.find((t) => t.id === selection.trackId);
  const activeClip = clips.find((c) => c.id === selection.clipId);
  const quickActions = tracks.length === 0 ? EMPTY_PROJECT_QUICK_ACTIONS : ACTIVE_PROJECT_QUICK_ACTIONS;
  const sectionWithTakes = useMemo(
    () =>
      sections.find((s) => s.id === activePreviewTake?.sectionId) ??
      sections.find((s) => s.takes.length > 0) ??
      null,
    [sections, activePreviewTake?.sectionId],
  );

  const diffBreakdown = useMemo(() => {
    if (!pendingDiff) return null;
    let added = 0;
    let modified = 0;
    let removed = 0;
    const perClip = Object.entries(pendingDiff.noteDiffs).map(([clipId, entry]) => {
      added += entry.added.length;
      modified += entry.modified.length;
      removed += entry.removed.length;
      const c = clips.find((cl) => cl.id === clipId) ?? pendingDiff.beforeProject.clips.find((cl) => cl.id === clipId);
      const t = tracks.find((tr) => tr.id === c?.trackId);
      return {
        clipId,
        label: c ? `${t?.name ?? 'Track'} · ${c.name}` : clipId,
        added: entry.added.length,
        modified: entry.modified.length,
        removed: entry.removed.length,
      };
    });
    return { added, modified, removed, perClip };
  }, [pendingDiff, clips, tracks]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [thread?.messages.length, agentRunning, agentStatus?.label, lastStreamingContent]);

  useEffect(() => {
    if (!rollbackConflictPrompt) return;
    const opId = rollbackConflictPrompt.operationId;
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        confirmRollbackAiOperation(opId, 'cancel');
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [rollbackConflictPrompt, confirmRollbackAiOperation]);

  const handleSend = () => {
    if (!input.trim() || !canRun) return;
    const text = input;
    setInput('');
    void sendAgentPrompt(text);
  };

  return (
    <aside
      style={{ width: rightWidth }}
      className="shrink-0 border-l border-[var(--border-subtle)] bg-[var(--bg-panel)] flex flex-col h-full overflow-hidden"
    >
      <div className="h-10 px-3 flex items-center justify-between border-b border-[var(--border-subtle)] shrink-0">
        <h2 className="text-[11px] font-semibold text-[var(--text-primary)]">Agent</h2>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setInlinePromptOpen(true)}
            title="Inline AI Command Bar (Ctrl+K)"
            className="px-1.5 py-1 rounded-md text-[10px] font-mono-tabular bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)]"
          >
            ⌘K
          </button>
          <button
            type="button"
            onClick={() => setDiagnosticsDrawerOpen(true)}
            title="Mix Diagnostics & Signal Flow"
            className="p-1 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent)]"
          >
            <Activity className="w-3 h-3" />
          </button>
          <button
            onClick={() => setSettingsOpen(true)}
            className="flex items-center gap-1 px-2 py-1 rounded-md text-[10.5px] font-mono-tabular bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)]"
            title="Configure Model & MCP"
          >
            <Cpu className="w-3 h-3 shrink-0" />
            <span className="max-w-[96px] truncate">
              {aiProvider === 'agy' ? `AGY · ${aiModelId || 'auto'}` : aiModelId}
            </span>
          </button>
        </div>
      </div>

      {/* Song-Scoped AI Conversation Banner */}
      <div className="px-3 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/45 flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setProjectsModalOpen(true)}
          title="AI conversations are isolated per song project. Click to switch or manage projects."
          className="flex items-center gap-1.5 min-w-0 text-[10.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <Disc3 className="w-3 h-3 text-[var(--accent)] shrink-0" />
          <span className="font-medium text-[var(--text-primary)] truncate max-w-[110px]">
            {projectName}
          </span>
          {productionContext?.styleId && (
            <span className="px-1 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)] text-[9px] font-mono-tabular shrink-0">
              {productionContext.styleId}
            </span>
          )}
          <span className="text-[var(--text-muted)]">·</span>
          <span className="truncate text-[var(--text-muted)]">{thread?.title ?? 'Session'}</span>
        </button>
        <button
          type="button"
          onClick={createNewThread}
          disabled={agentRunning}
          title="Start a new AI thread in this song"
          className="flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 shrink-0"
        >
          <Plus className="w-2.5 h-2.5" />
          <span>New Chat</span>
        </button>
      </div>

      {/* Scrollable Conversation Stream */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-3 space-y-4">
        {(!thread || thread.messages.length === 0) && (
          <div className="py-4 space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--text-primary)]">
                <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>Cadence AI 音乐制作人</span>
              </div>
              <p className="text-[11.5px] text-[var(--text-secondary)] leading-relaxed">
                {tracks.length === 0
                  ? '这是一个全新的空白曲目。告诉我想要的风格、情绪、速度或乐器配器，我来从零为你写出分轨、和弦、鼓组与混音。'
                  : '可以直接要求改写和声、补充旋律声部、调整鼓组律动、优化音色与混音平衡；所有改动都可试听对比。'}
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {tracks.length === 0 ? '从零开始创作' : '常用音乐指令'}
              </div>
              {quickActions.map((item) => (
                <button
                  key={item.label}
                  disabled={!canRun}
                  onClick={() => void sendAgentPrompt(item.prompt)}
                  className="w-full text-left px-2.5 py-2 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[11.5px] text-[var(--text-primary)] transition-colors disabled:opacity-50"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {thread?.messages.map((msg) => {
          if (msg.role === 'user') {
            return (
              <div key={msg.id} className="space-y-1.5">
                {msg.contextChips && msg.contextChips.length > 0 && (
                  <div className="flex flex-wrap gap-1 justify-end">
                    {msg.contextChips.map((chip) => (
                      <span
                        key={chip}
                        className="px-1.5 py-0.5 rounded text-[10px] font-mono-tabular bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-muted)]"
                      >
                        {chip}
                      </span>
                    ))}
                  </div>
                )}
                <div className="ml-5 px-3 py-2 rounded-xl bg-[var(--bg-active)] border border-[var(--border-strong)] text-[12px] text-[var(--text-primary)] leading-relaxed">
                  {msg.content}
                </div>
              </div>
            );
          }

          const isActiveStreaming = agentStatus?.threadId === thread.id && agentStatus.messageId === msg.id;
          const isBoilerplateNote =
            !msg.technicalNote ||
            /CommandBus|SSOT|确定性护栏/i.test(msg.technicalNote);

          return (
            <div key={msg.id} className="space-y-2">
              {isActiveStreaming && (
                <AgentThinkingIndicator
                  status={agentStatus}
                  hasStreamingText={Boolean(msg.content.trim())}
                />
              )}

              {msg.fallbackNotices && msg.fallbackNotices.length > 0 && (
                <div className="px-2.5 py-1.5 rounded-lg border border-amber-500/45 bg-amber-500/10 text-[10.5px] text-[var(--diff-mod)] space-y-1">
                  {msg.fallbackNotices.map((fn, idx) => (
                    <div key={idx} className="flex items-start gap-1.5">
                      <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5 text-[var(--diff-mod)]" />
                      <span>{fn.reason}</span>
                    </div>
                  ))}
                </div>
              )}

              {msg.content && (
                <div>
                  <RichMessageText content={msg.content} />
                  {isActiveStreaming && (
                    <span className="inline-block w-1.5 h-3.5 ml-0.5 align-middle bg-[var(--accent)] animate-pulse rounded-sm" />
                  )}
                </div>
              )}

              {!isActiveStreaming && !isBoilerplateNote && msg.technicalNote && (
                <div className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 text-[10.5px] text-[var(--text-secondary)]">
                  <span className="font-semibold text-[var(--accent)]">音乐思路：</span>
                  <span>{msg.technicalNote}</span>
                </div>
              )}

              {msg.signalFlowSummary && msg.signalFlowSummary.length > 0 && (
                <div className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] space-y-1">
                  <div className="text-[9.5px] font-mono-tabular uppercase tracking-wider text-[var(--text-muted)]">
                    音色与效果链
                  </div>
                  {msg.signalFlowSummary.map((sf) => (
                    <div key={sf.trackId} className="space-y-1">
                      <div className="text-[10px] font-medium text-[var(--text-primary)]">{sf.trackName}</div>
                      <div className="flex flex-wrap items-center gap-1">
                        {sf.nodes.map((n, nIdx) => (
                          <React.Fragment key={n.fxInstanceId}>
                            {nIdx > 0 && <ArrowRight className="w-2.5 h-2.5 text-[var(--text-muted)]" />}
                            <span className="px-1.5 py-0.5 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[9.5px] font-mono-tabular text-[var(--text-secondary)]">
                              {n.name}
                              {n.sidechainFrom ? ` (SC←${n.sidechainFrom})` : ''}
                            </span>
                          </React.Fragment>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {msg.diffStatus && msg.diffStatus !== 'pending' && (
                <div className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex items-center justify-between gap-2 text-[10.5px]">
                  <span className="text-[var(--text-secondary)] truncate">{msg.diffSummary}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {msg.diffStatus === 'accepted' &&
                      msg.operationId &&
                      !aiHistoryLedger.find((r) => r.id === msg.operationId)?.rolledBack && (
                        <button
                          type="button"
                          onClick={() => requestRollbackAiOperation(msg.operationId!)}
                          title="撤销本次 AI 编曲改动"
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[9.5px] text-[var(--text-primary)]"
                        >
                          <Undo2 className="w-2.5 h-2.5" />
                          <span>撤销</span>
                        </button>
                      )}
                    <span
                      className={`font-mono-tabular ${
                        msg.diffStatus === 'accepted' ? 'text-emerald-500' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {msg.diffStatus === 'accepted' ? '已应用' : '已还原'}
                    </span>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Pinned Sticky Pending Diff Review Card (with Granular Per-Clip Accept / Revert) */}
      {pendingDiff && (
        <div className="mx-2.5 mb-2 p-2.5 rounded-xl border border-[var(--accent)]/60 bg-[var(--bg-elevated)] space-y-2 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[var(--text-primary)]">
              Pending Review
            </span>
            {diffBreakdown && (diffBreakdown.added > 0 || diffBreakdown.modified > 0 || diffBreakdown.removed > 0) && (
              <div className="flex items-center gap-1.5 font-mono-tabular text-[10px]">
                <span className="text-emerald-500">+{diffBreakdown.added}</span>
                <span className="text-amber-500">~{diffBreakdown.modified}</span>
                <span className="text-red-500">-{diffBreakdown.removed}</span>
              </div>
            )}
          </div>

          <div className="text-[11px] text-[var(--text-secondary)] truncate" title={pendingDiff.summary}>
            {pendingDiff.summary}
          </div>

          {/* Per-clip partial Accept / Revert rows */}
          {diffBreakdown && diffBreakdown.perClip.length > 0 && (
            <div className="space-y-1 max-h-20 overflow-y-auto">
              {diffBreakdown.perClip.map((entry) => (
                <div
                  key={entry.clipId}
                  className="flex items-center justify-between gap-1 px-2 py-1 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[10px]"
                >
                  <span className="truncate text-[var(--text-primary)]">{entry.label}</span>
                  <div className="flex items-center gap-1 shrink-0 font-mono-tabular">
                    <span className="text-emerald-500">+{entry.added}</span>
                    <button
                      onClick={() => revertClipDiff(entry.clipId)}
                      title="Revert this clip only"
                      className="p-0.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <RotateCcw className="w-2.5 h-2.5" />
                    </button>
                    <button
                      onClick={() => acceptClipDiff(entry.clipId)}
                      title="Accept this clip only"
                      className="p-0.5 rounded hover:bg-[var(--bg-hover)] text-emerald-500"
                    >
                      <Check className="w-2.5 h-2.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)]">
            <button
              onClick={() => setPreviewingOriginal(true)}
              className={`flex-1 py-1 rounded-md text-[10.5px] font-medium transition-colors ${
                previewingOriginal
                  ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              Original (A)
            </button>
            <button
              onClick={() => setPreviewingOriginal(false)}
              className={`flex-1 py-1 rounded-md text-[10.5px] font-medium transition-colors ${
                !previewingOriginal
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              Proposed (B)
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={revertPendingDiff}
              className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] text-[11.5px] text-[var(--text-primary)]"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Revert All</span>
            </button>
            <button
              onClick={acceptPendingDiff}
              className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg bg-[var(--accent)] hover:opacity-90 text-[11.5px] font-medium text-white"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Accept All</span>
            </button>
          </div>
        </div>
      )}

      {/* Compact A/B/C Take Blind Audition + 60fps Live Macro Sliders */}
      {(sectionWithTakes || macrosOpen || liveMacroPreviewProject) && (
        <div className="mx-2.5 mb-1.5 p-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/85 space-y-1.5 shrink-0">
          {sectionWithTakes && (
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[10px] font-medium text-[var(--text-secondary)] truncate">
                {sectionWithTakes.label} Takes
              </span>
              <div className="flex items-center gap-1 shrink-0">
                {sectionWithTakes.takes.slice(0, 3).map((tk, idx) => {
                  const isPrev =
                    activePreviewTake?.sectionId === sectionWithTakes.id &&
                    activePreviewTake?.takeId === tk.id;
                  const isApplied = !activePreviewTake && sectionWithTakes.activeTakeId === tk.id;
                  return (
                    <button
                      key={tk.id}
                      type="button"
                      onClick={() => previewSectionTake(sectionWithTakes.id, tk.id)}
                      className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono-tabular border ${
                        isPrev
                          ? 'bg-amber-500/20 border-amber-500/70 text-[var(--diff-mod)]'
                          : isApplied
                            ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                            : 'bg-[var(--bg-panel)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                      }`}
                    >
                      v{idx + 1}
                    </button>
                  );
                })}
                {activePreviewTake && activePreviewTake.sectionId === sectionWithTakes.id && (
                  <button
                    type="button"
                    onClick={() => applySectionTake(sectionWithTakes.id, activePreviewTake.takeId)}
                    className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9.5px] font-medium"
                  >
                    Apply
                  </button>
                )}
              </div>
            </div>
          )}

          {macrosOpen && (
            <div className="space-y-1.5 pt-1 border-t border-[var(--border-subtle)]">
              <div className="grid grid-cols-2 gap-x-2.5 gap-y-1">
                <label className="space-y-0.5">
                  <div className="flex justify-between text-[9.5px] text-[var(--text-muted)] font-mono-tabular">
                    <span>Density</span>
                    <span>{macroValues.rhythmDensity}</span>
                  </div>
                  <input
                    type="range"
                    min={-50}
                    max={50}
                    step={5}
                    value={macroValues.rhythmDensity}
                    onChange={(e) => setMacroPreviewValues({ rhythmDensity: Number(e.target.value) })}
                    className="w-full accent-[var(--accent)] h-1"
                  />
                </label>
                <label className="space-y-0.5">
                  <div className="flex justify-between text-[9.5px] text-[var(--text-muted)] font-mono-tabular">
                    <span>Swing</span>
                    <span>{macroValues.swingPercent}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={75}
                    step={5}
                    value={macroValues.swingPercent}
                    onChange={(e) => setMacroPreviewValues({ swingPercent: Number(e.target.value) })}
                    className="w-full accent-[var(--accent)] h-1"
                  />
                </label>
                <label className="space-y-0.5">
                  <div className="flex justify-between text-[9.5px] text-[var(--text-muted)] font-mono-tabular">
                    <span>Bright</span>
                    <span>{macroValues.brightness}</span>
                  </div>
                  <input
                    type="range"
                    min={-50}
                    max={50}
                    step={5}
                    value={macroValues.brightness}
                    onChange={(e) => setMacroPreviewValues({ brightness: Number(e.target.value) })}
                    className="w-full accent-[var(--accent)] h-1"
                  />
                </label>
                <label className="space-y-0.5">
                  <div className="flex justify-between text-[9.5px] text-[var(--text-muted)] font-mono-tabular">
                    <span>Wet/Dry</span>
                    <span>{macroValues.fxWetMix}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={macroValues.fxWetMix}
                    onChange={(e) => setMacroPreviewValues({ fxWetMix: Number(e.target.value) })}
                    className="w-full accent-[var(--accent)] h-1"
                  />
                </label>
              </div>
              {liveMacroPreviewProject && (
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={resetMacroValues}
                    className="px-2 py-0.5 rounded border border-[var(--border-subtle)] text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={commitMacroValues}
                    className="px-2 py-0.5 rounded bg-[var(--accent)] text-white text-[10px] font-medium"
                  >
                    Apply Macros
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Bottom Composer with Multi-Track Context Pinning */}
      <div className="p-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-panel)] space-y-2 shrink-0">
        <div className="relative flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setMacrosOpen((v) => !v)}
            title="Toggle 60fps Real-Time Macro Sliders"
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] border ${
              macrosOpen || liveMacroPreviewProject
                ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]'
                : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Sliders className="w-2.5 h-2.5" />
            <span>Macros</span>
          </button>
          {activeTrack && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono-tabular bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
              {activeTrack.locked && <Lock className="w-2.5 h-2.5 text-amber-400" />}
              <span>@{activeTrack.name}</span>
            </span>
          )}
          {pinnedTrackIds.map((tid) => {
            if (tid === activeTrack?.id) return null;
            const refTrack = tracks.find((t) => t.id === tid);
            if (!refTrack) return null;
            return (
              <span
                key={tid}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono-tabular bg-[var(--accent-soft)] text-[var(--accent)]"
              >
                <span>@{refTrack.name}</span>
                <button onClick={() => togglePinnedTrack(tid)} className="hover:text-[var(--text-primary)]">
                  <X className="w-2.5 h-2.5" />
                </button>
              </span>
            );
          })}
          {activeClip && (
            <span className="px-2 py-0.5 rounded-md text-[10px] font-mono-tabular bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
              @{activeClip.name} · B{activeClip.startBar}-{activeClip.startBar + activeClip.lengthBars - 1}
            </span>
          )}
          {selection.noteIds.length > 0 && (
            <span className="px-2 py-0.5 rounded-md text-[10px] font-mono-tabular bg-[var(--accent-soft)] text-[var(--accent)]">
              {selection.noteIds.length} notes
            </span>
          )}

          <button
            onClick={() => setPinMenuOpen((v) => !v)}
            title="Pin additional reference tracks for AI context"
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <Plus className="w-2.5 h-2.5" />
            <span>@Track</span>
          </button>

          {pinMenuOpen && (
            <div
              style={{ boxShadow: 'var(--shadow-popover)' }}
              className="absolute bottom-7 left-0 z-40 w-44 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] py-1"
            >
              {tracks.map((tr) => {
                const pinned = pinnedTrackIds.includes(tr.id);
                return (
                  <button
                    key={tr.id}
                    onClick={() => {
                      togglePinnedTrack(tr.id);
                      setPinMenuOpen(false);
                    }}
                    className="w-full px-2.5 py-1 flex items-center justify-between text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    <span className="truncate">{tr.name}</span>
                    {pinned && <Check className="w-3 h-3 text-[var(--accent)]" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {thread && thread.messages.length > 0 && canRun && (
          <div className="flex flex-wrap gap-1">
            {quickActions.slice(0, 3).map((item) => (
              <button
                key={item.label}
                onClick={() => void sendAgentPrompt(item.prompt)}
                className="px-2 py-0.5 rounded text-[10px] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap"
              >
                {item.label}
              </button>
            ))}
          </div>
        )}

        <div className="relative rounded-xl border border-[var(--border-strong)] bg-[var(--bg-input)] focus-within:border-[var(--accent)] transition-colors">
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder="指令编曲、修改 MIDI、调节 FX 或锁轨保护…"
            className="w-full resize-none bg-transparent px-3 pt-2 pb-8 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
          />
          <div className="absolute right-2 bottom-1.5 flex items-center gap-1.5">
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
                onClick={handleSend}
                disabled={!input.trim() || !canRun}
                title={pendingDiff ? '请先接受或还原当前 AI 修改' : undefined}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--text-primary)] text-[var(--bg-app)] disabled:opacity-35 text-[11px] font-medium transition-opacity"
              >
                <Send className="w-3 h-3" />
                <span>Run</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Portal: Conflict-Aware AI Operation Rollback Modal */}
      {rollbackConflictPrompt &&
        createPortal(
          <div
            onClick={() => confirmRollbackAiOperation(rollbackConflictPrompt.operationId, 'cancel')}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[1.5px]"
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="AI Operation Rollback Conflict"
              onClick={(e) => e.stopPropagation()}
              className="w-[440px] max-w-[92vw] rounded-2xl border border-amber-500/50 bg-[var(--bg-panel)] p-4 space-y-3 shadow-2xl"
            >
              <div className="flex items-center gap-2 text-[var(--diff-mod)]">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span className="text-[13px] font-semibold">检测到后续手工编辑冲突</span>
              </div>
              <p className="text-[11.5px] text-[var(--text-secondary)] leading-relaxed">
                以下轨道或片段在你采纳 AI 修改后又进行了手工精修：
              </p>
              <div className="p-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px] font-mono-tabular text-[var(--text-primary)] space-y-1">
                {rollbackConflictPrompt.conflictingTrackNames.length > 0 && (
                  <div>轨道：{rollbackConflictPrompt.conflictingTrackNames.join(', ')}</div>
                )}
                {rollbackConflictPrompt.conflictingClipNames.length > 0 && (
                  <div>片段：{rollbackConflictPrompt.conflictingClipNames.join(', ')}</div>
                )}
              </div>
              <div className="flex flex-col gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    confirmRollbackAiOperation(rollbackConflictPrompt.operationId, 'unconflicted_only')
                  }
                  className="w-full py-1.5 px-3 rounded-lg bg-[var(--accent)] text-white text-[11.5px] font-medium hover:opacity-90"
                >
                  仅撤销未冲突部分（保留手工精修）
                </button>
                <button
                  type="button"
                  onClick={() =>
                    confirmRollbackAiOperation(rollbackConflictPrompt.operationId, 'full_snapshot')
                  }
                  className="w-full py-1.5 px-3 rounded-lg border border-amber-500/40 bg-amber-500/10 text-[var(--diff-mod)] text-[11.5px] hover:bg-amber-500/20"
                >
                  整体恢复到该 AI 操作前快照
                </button>
                <button
                  type="button"
                  onClick={() => confirmRollbackAiOperation(rollbackConflictPrompt.operationId, 'cancel')}
                  className="w-full py-1.5 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] text-[11.5px]"
                >
                  取消（保留当前工程）
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </aside>
  );
};
