import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Disc3,
  FileUp,
  FolderKanban,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Shuffle,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { drawInspirationWords, MOOD_CUES, STYLE_MAP_ENTRIES } from '../../data/musicSkillKnowledge';
import { base64ToUint8, decodeSmfToProject } from '../../engine/midiFile';
import { useDawStore } from '../../store/useDawStore';
import type { NoteRoot, ScaleType } from '../../types/daw';
import type { ProjectSummary, ProjectTemplateKind } from '../../types/project';
import { NOTE_NAMES } from '../../utils/musicTheory';
import { parseImportedProjectJson } from '../../utils/projectWorkspace';
import { StudioSelect } from '../ui/StudioSelect';

const SCALES: ScaleType[] = [
  'Major',
  'Minor',
  'Dorian',
  'Mixolydian',
  'Harmonic Minor',
  'Pentatonic Minor',
  'Pentatonic Major',
];

const TIME_SIGS: [number, number][] = [
  [4, 4],
  [3, 4],
  [6, 8],
  [5, 4],
  [7, 8],
];

const TEMPLATES: { id: ProjectTemplateKind; title: string; desc: string }[] = [
  {
    id: 'empty',
    title: '空白工程 (推荐)',
    desc: '0 轨空白画布与独立空对话，输入提示词后由 AI 从零编曲',
  },
  {
    id: 'starter',
    title: '4-Track Band Starter',
    desc: '预置 Electric Piano + Sub Bass + Drums + Lead Pluck 空轨',
  },
  {
    id: 'demo',
    title: 'Midnight Sketch Demo',
    desc: '载入 4 轨示范编曲用于试听或改编',
  },
];

export const ProjectsModal: React.FC = () => {
  const projectsModalOpen = useDawStore((s) => s.projectsModalOpen);
  const setProjectsModalOpen = useDawStore((s) => s.setProjectsModalOpen);
  const activeProjectId = useDawStore((s) => s.activeProjectId);
  const projectCatalog = useDawStore((s) => s.projectCatalog);
  const threads = useDawStore((s) => s.threads);
  const project = useDawStore((s) => s.project);
  const soundLibrary = useDawStore((s) => s.soundLibrary);

  const createNewProject = useDawStore((s) => s.createNewProject);
  const switchProject = useDawStore((s) => s.switchProject);
  const duplicateProject = useDawStore((s) => s.duplicateProject);
  const renameProject = useDawStore((s) => s.renameProject);
  const deleteProject = useDawStore((s) => s.deleteProject);
  const importProjectAsNew = useDawStore((s) => s.importProjectAsNew);

  const [tab, setTab] = useState<'library' | 'create'>('library');
  const [query, setQuery] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // New Song Form State
  const [newName, setNewName] = useState('');
  const [newBpm, setNewBpm] = useState(120);
  const [newTimeSig, setNewTimeSig] = useState('4/4');
  const [newKeyRoot, setNewKeyRoot] = useState<NoteRoot>('C');
  const [newScale, setNewScale] = useState<ScaleType>('Minor');
  const [newBars, setNewBars] = useState(32);
  const [newTemplate, setNewTemplate] = useState<ProjectTemplateKind>('empty');
  const [newStyleId, setNewStyleId] = useState('');
  const [newMood, setNewMood] = useState('');
  const [newBrief, setNewBrief] = useState('');
  const [newWords, setNewWords] = useState<string[]>([]);
  const [newSeed, setNewSeed] = useState<number | undefined>(undefined);

  useEffect(() => {
    if (!projectsModalOpen) return;
    setErrorMsg(null);
    setConfirmDeleteId(null);
    setRenamingId(null);
    setNewName(`Song ${projectCatalog.length + 1}`);
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        setProjectsModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [projectsModalOpen, projectCatalog.length, setProjectsModalOpen]);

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

  if (!projectsModalOpen) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const [num, den] = newTimeSig.split('/').map(Number);
      await createNewProject({
        name: newName.trim() || `Song ${liveCatalog.length + 1}`,
        bpm: newBpm,
        timeSignature: [num || 4, den || 4],
        keyRoot: newKeyRoot,
        scale: newScale,
        totalBars: newBars,
        template: newTemplate,
        productionContext:
          newStyleId || newMood || newBrief.trim() || newWords.length > 0
            ? {
                styleId: newStyleId || undefined,
                mood: newMood || undefined,
                brief: newBrief.trim() || undefined,
                associationWords: newWords.length > 0 ? newWords : undefined,
                seed: newSeed,
              }
            : undefined,
      });
      setTab('library');
      setProjectsModalOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create project');
    } finally {
      setBusy(false);
    }
  };

  const handleImportFile = async () => {
    setErrorMsg(null);
    try {
      if (window.cadenceDesktop?.openProjectFileWithData) {
        const file = await window.cadenceDesktop.openProjectFileWithData();
        if (!file) return;
        const bytes = base64ToUint8(file.dataBase64);
        if (file.ext === 'mid' || file.ext === 'midi') {
          const decoded = decodeSmfToProject(bytes, file.name, soundLibrary);
          await importProjectAsNew(decoded, { sourceLabel: file.name });
          setProjectsModalOpen(false);
          return;
        }
        const text = new TextDecoder('utf-8').decode(bytes);
        const parsed = parseImportedProjectJson(JSON.parse(text));
        if (!parsed) {
          setErrorMsg(`Invalid project file: ${file.name}`);
          return;
        }
        await importProjectAsNew(parsed.project, {
          importedWorkspace: parsed.importedWorkspace,
          sourceLabel: file.name,
        });
        setProjectsModalOpen(false);
        return;
      }

      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json,.cadence.json,.mid,.midi';
      input.onchange = async () => {
        const f = input.files?.[0];
        if (!f) return;
        try {
          if (/\.midi?$/i.test(f.name)) {
            const buf = await f.arrayBuffer();
            const decoded = decodeSmfToProject(new Uint8Array(buf), f.name, soundLibrary);
            await importProjectAsNew(decoded, { sourceLabel: f.name });
            setProjectsModalOpen(false);
            return;
          }
          const text = await f.text();
          const parsed = parseImportedProjectJson(JSON.parse(text));
          if (!parsed) {
            setErrorMsg(`Invalid project file: ${f.name}`);
            return;
          }
          await importProjectAsNew(parsed.project, {
            importedWorkspace: parsed.importedWorkspace,
            sourceLabel: f.name,
          });
          setProjectsModalOpen(false);
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : `Failed to import ${f.name}`);
        }
      };
      input.click();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to import project');
    }
  };

  return (
    <div
      onClick={() => setProjectsModalOpen(false)}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[2px]"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Song Project Manager"
        onClick={(e) => e.stopPropagation()}
        className="w-[680px] max-w-[94vw] max-h-[86vh] rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="h-12 px-4 flex items-center justify-between border-b border-[var(--border-subtle)] shrink-0">
          <div className="flex items-center gap-2">
            <FolderKanban className="w-4 h-4 text-[var(--accent)]" />
            <span className="text-[13.5px] font-semibold text-[var(--text-primary)]">
              项目管理 · Song Projects
            </span>
            <span className="text-[10.5px] font-mono-tabular px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-muted)]">
              {liveCatalog.length} songs
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center bg-[var(--bg-elevated)] p-0.5 rounded-lg border border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => setTab('library')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                  tab === 'library'
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                全部歌曲
              </button>
              <button
                type="button"
                onClick={() => setTab('create')}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                  tab === 'create'
                    ? 'bg-[var(--accent)] text-white'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Plus className="w-3 h-3" />
                <span>新建歌曲</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => setProjectsModalOpen(false)}
              className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        {tab === 'library' ? (
          <div className="flex-1 min-h-0 flex flex-col">
            <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0">
              <div className="flex-1 flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--bg-input)] border border-[var(--border-subtle)]">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜索歌曲名称、BPM 或调式..."
                  className="w-full bg-transparent text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => void handleImportFile()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[11.5px] text-[var(--text-primary)] shrink-0"
              >
                <FileUp className="w-3.5 h-3.5 text-sky-400" />
                <span>导入工程 / MIDI</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              <div className="px-2.5 py-1.5 rounded-lg bg-[var(--accent-soft)]/50 border border-[var(--accent)]/25 text-[11px] text-[var(--text-secondary)] flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                <span>每首歌对应独立项目，AI 对话线程、检查点快照与操作回滚账本完全隔离保存。</span>
              </div>

              {filtered.map((item) => {
                const isActive = item.id === activeProjectId;
                const isRenaming = renamingId === item.id;
                const isConfirming = confirmDeleteId === item.id;
                return (
                  <div
                    key={item.id}
                    className={`rounded-xl p-3 border transition-colors ${
                      isActive
                        ? 'bg-[var(--bg-active)] border-[var(--accent)]/60'
                        : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div
                          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                            isActive
                              ? 'bg-[var(--accent)] text-white'
                              : 'bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[var(--text-secondary)]'
                          }`}
                        >
                          <Disc3 className="w-4 h-4" />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            {isRenaming ? (
                              <input
                                autoFocus
                                value={renameDraft}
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
                                className="w-56 px-2 py-0.5 rounded bg-[var(--bg-input)] border border-[var(--accent)] text-[12.5px] text-[var(--text-primary)] outline-none"
                              />
                            ) : (
                              <span className="text-[13px] font-semibold text-[var(--text-primary)] truncate">
                                {item.name}
                              </span>
                            )}
                            {isActive && (
                              <span className="text-[9.5px] font-mono-tabular uppercase px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)]">
                                当前打开
                              </span>
                            )}
                          </div>

                          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] font-mono-tabular text-[var(--text-muted)]">
                            <span>{item.bpm} BPM</span>
                            <span>·</span>
                            <span>
                              {item.timeSignature[0]}/{item.timeSignature[1]}
                            </span>
                            <span>·</span>
                            <span>
                              {item.keyRoot} {item.scale}
                            </span>
                            <span>·</span>
                            <span>
                              {item.trackCount} 轨 / {item.clipCount} 片段
                            </span>
                            <span>·</span>
                            <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
                              <MessageSquare className="w-3 h-3 text-[var(--accent)]" />
                              <span>
                                {item.threadCount} 个对话 ({item.messageCount} 条消息)
                              </span>
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {!isActive && (
                          <button
                            type="button"
                            onClick={() => {
                              void switchProject(item.id).then((ok) => {
                                if (ok) setProjectsModalOpen(false);
                              });
                            }}
                            className="px-2.5 py-1 rounded-lg bg-[var(--accent)] text-white text-[11.5px] font-medium hover:opacity-90"
                          >
                            打开
                          </button>
                        )}
                        <button
                          type="button"
                          title="重命名"
                          onClick={() => {
                            setRenamingId(item.id);
                            setRenameDraft(item.name);
                          }}
                          className="p-1.5 rounded-lg bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="复制为新项目（全新独立 AI 对话）"
                          onClick={() => {
                            void duplicateProject(item.id).then((newId) => {
                              if (newId) setProjectsModalOpen(false);
                            });
                          }}
                          className="p-1.5 rounded-lg bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        {liveCatalog.length > 1 && (
                          <button
                            type="button"
                            title="删除项目"
                            onClick={() => setConfirmDeleteId(isConfirming ? null : item.id)}
                            className="p-1.5 rounded-lg bg-[var(--bg-panel)] hover:bg-red-500/15 border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-red-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {isConfirming && (
                      <div className="mt-2.5 pt-2 border-t border-red-500/30 flex items-center justify-between gap-2 text-[11.5px]">
                        <span className="text-red-400">
                          确定永久删除「{item.name}」及其所有独立 AI 对话历史？
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2.5 py-1 rounded-md bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteId(null);
                              void deleteProject(item.id);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-red-600 text-white hover:bg-red-500"
                          >
                            <Check className="w-3 h-3" />
                            <span>确认删除</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleCreate(e)} className="flex-1 overflow-y-auto p-4 space-y-4">
            <div className="space-y-1.5">
              <label className="block text-[11.5px] font-medium text-[var(--text-secondary)]">
                歌曲 / 项目名称
              </label>
              <input
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="例如：Neon Rain、City Pop Demo..."
                className="w-full px-3 py-2 rounded-lg bg-[var(--bg-input)] border border-[var(--border-strong)] focus:border-[var(--accent)] text-[12.5px] text-[var(--text-primary)] outline-none"
              />
            </div>

            <div className="grid grid-cols-4 gap-2.5">
              <div className="space-y-1">
                <label className="block text-[11px] text-[var(--text-secondary)]">BPM</label>
                <input
                  type="number"
                  min={30}
                  max={260}
                  value={newBpm}
                  onChange={(e) => setNewBpm(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[12px] font-mono-tabular text-[var(--text-primary)] outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] text-[var(--text-secondary)]">拍号</label>
                <StudioSelect
                  size="sm"
                  className="w-full"
                  value={newTimeSig}
                  options={TIME_SIGS.map(([n, d]) => ({ value: `${n}/${d}`, label: `${n}/${d}` }))}
                  onChange={setNewTimeSig}
                />
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] text-[var(--text-secondary)]">主音</label>
                <StudioSelect
                  size="sm"
                  className="w-full"
                  value={newKeyRoot}
                  options={NOTE_NAMES.map((r) => ({ value: r, label: r }))}
                  onChange={(v) => setNewKeyRoot(v as NoteRoot)}
                />
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] text-[var(--text-secondary)]">调式</label>
                <StudioSelect
                  size="sm"
                  className="w-full"
                  value={newScale}
                  options={SCALES.map((sc) => ({ value: sc, label: sc }))}
                  onChange={(v) => setNewScale(v as ScaleType)}
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] text-[var(--text-secondary)]">工程长度（小节数）</label>
              <div className="flex items-center gap-2">
                {[16, 32, 64, 128].map((bars) => (
                  <button
                    key={bars}
                    type="button"
                    onClick={() => setNewBars(bars)}
                    className={`px-3 py-1 rounded-lg text-[11.5px] font-mono-tabular border transition-colors ${
                      newBars === bars
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)] font-medium'
                        : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {bars} Bars
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="block text-[11px] text-[var(--text-secondary)]">
                  风格定位 (music-skill Style Map)
                </label>
                <StudioSelect
                  size="sm"
                  className="w-full"
                  value={newStyleId}
                  options={[
                    { value: '', label: '不限 / 自由发挥' },
                    ...Object.keys(STYLE_MAP_ENTRIES).map((sid) => ({ value: sid, label: sid })),
                  ]}
                  onChange={setNewStyleId}
                />
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] text-[var(--text-secondary)]">情绪基调 (Mood Cues)</label>
                <StudioSelect
                  size="sm"
                  className="w-full"
                  value={newMood}
                  options={[
                    { value: '', label: '未指定' },
                    ...Object.values(MOOD_CUES).map((m) => ({ value: m.id, label: m.label })),
                  ]}
                  onChange={setNewMood}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-[11px] text-[var(--text-secondary)]">
                  创作简报 &amp; 12 灵感词抽选 (防套路化创作)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const drawn = drawInspirationWords(undefined, 12);
                    setNewWords(drawn.words);
                    setNewSeed(drawn.seed);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[10.5px] text-[var(--accent)]"
                >
                  <Shuffle className="w-3 h-3" />
                  <span>{newWords.length > 0 ? '换一组 12 词' : '抽 12 个灵感词'}</span>
                </button>
              </div>
              <input
                value={newBrief}
                onChange={(e) => setNewBrief(e.target.value)}
                placeholder="例如：RPG 城镇主题，竖笛主奏、柔和弦乐铺底，支持 1 分钟无缝循环…"
                className="w-full px-3 py-1.5 rounded-lg bg-[var(--bg-input)] border border-[var(--border-subtle)] focus:border-[var(--accent)] text-[12px] text-[var(--text-primary)] outline-none"
              />
              {newWords.length > 0 && (
                <div className="flex flex-wrap gap-1 p-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                  {newWords.map((w) => (
                    <span
                      key={w}
                      className="px-1.5 py-0.5 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[10px] font-mono-tabular text-[var(--text-secondary)]"
                    >
                      {w}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] text-[var(--text-secondary)]">起始模板</label>
              <div className="grid grid-cols-1 gap-2">
                {TEMPLATES.map((tpl) => {
                  const selected = newTemplate === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => setNewTemplate(tpl.id)}
                      className={`p-2.5 rounded-xl border text-left transition-colors ${
                        selected
                          ? 'bg-[var(--accent-soft)]/60 border-[var(--accent)]'
                          : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <div className="text-[12px] font-medium text-[var(--text-primary)]">{tpl.title}</div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{tpl.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="px-3 py-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] flex items-center gap-2">
              <MessageSquare className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
              <span>新建的歌曲项目将自动初始化独立空白 AI 对话线程，不会混入其他歌曲上下文。</span>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setTab('library')}
                className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                返回列表
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-1.5 rounded-lg bg-[var(--accent)] text-white text-[12px] font-medium hover:opacity-90 disabled:opacity-50"
              >
                {busy ? 'Creating...' : '创建并打开项目'}
              </button>
            </div>
          </form>
        )}

        {errorMsg && (
          <div className="mx-4 mb-3 p-2.5 rounded-lg bg-red-500/15 border border-red-500/30 text-[11.5px] text-red-400 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{errorMsg}</span>
            </div>
            <button type="button" onClick={() => setErrorMsg(null)} className="shrink-0">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
