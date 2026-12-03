import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, FolderPlus, Keyboard, Loader2, RefreshCw, Server, ShieldCheck, Trash2, Volume2, X } from 'lucide-react';
import { AI_TOOL_REGISTRY } from '../../engine/aiTools';
import { useDawStore } from '../../store/useDawStore';
import type { ModelProvider } from '../../types/agent';
import { StudioSelect } from '../ui/StudioSelect';
import { StudioSwitch } from '../ui/StudioSwitch';

export const SettingsModal: React.FC = () => {
  const settingsOpen = useDawStore((s) => s.settingsOpen);
  const setSettingsOpen = useDawStore((s) => s.setSettingsOpen);
  const aiConfig = useDawStore((s) => s.aiConfig);
  const updateAiConfig = useDawStore((s) => s.updateAiConfig);
  const apiKeyStatus = useDawStore((s) => s.apiKeyStatus);
  const mcpStatus = useDawStore((s) => s.mcpStatus);
  const agyStatus = useDawStore((s) => s.agyStatus);
  const agyModels = useDawStore((s) => s.agyModels);
  const refreshAgyInfo = useDawStore((s) => s.refreshAgyInfo);
  const registerCadenceMcpInAgy = useDawStore((s) => s.registerCadenceMcpInAgy);
  const refreshApiKeyStatus = useDawStore((s) => s.refreshApiKeyStatus);
  const saveProviderApiKey = useDawStore((s) => s.saveProviderApiKey);
  const clearProviderApiKey = useDawStore((s) => s.clearProviderApiKey);
  const toggleMcpServer = useDawStore((s) => s.toggleMcpServer);
  const refreshMcpStatus = useDawStore((s) => s.refreshMcpStatus);
  const metronomeEnabled = useDawStore((s) => s.metronomeEnabled);
  const toggleMetronome = useDawStore((s) => s.toggleMetronome);
  const runtimeStatus = useDawStore((s) => s.runtimeStatus);
  const libraryRoots = useDawStore((s) => s.libraryRoots);
  const libraryScanning = useDawStore((s) => s.libraryScanning);
  const scanLocalSoundLibrary = useDawStore((s) => s.scanLocalSoundLibrary);
  const addLibraryRoot = useDawStore((s) => s.addLibraryRoot);
  const removeLibraryRoot = useDawStore((s) => s.removeLibraryRoot);
  const midiInputs = useDawStore((s) => s.midiInputs);
  const selectedMidiInputId = useDawStore((s) => s.selectedMidiInputId);
  const setSelectedMidiInputId = useDawStore((s) => s.setSelectedMidiInputId);
  const musicalTypingEnabled = useDawStore((s) => s.musicalTypingEnabled);
  const setMusicalTypingEnabled = useDawStore((s) => s.setMusicalTypingEnabled);
  const musicalTypingOctave = useDawStore((s) => s.musicalTypingOctave);
  const recordMode = useDawStore((s) => s.recordMode);
  const setRecordMode = useDawStore((s) => s.setRecordMode);
  const recordQuantizeBeats = useDawStore((s) => s.recordQuantizeBeats);
  const setRecordQuantizeBeats = useDawStore((s) => s.setRecordQuantizeBeats);

  const [tab, setTab] = useState<'model' | 'tools'>('model');
  const [testingConn, setTestingConn] = useState(false);
  const [connResult, setConnResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [registeringMcp, setRegisteringMcp] = useState(false);
  const testSeqRef = useRef(0);
  const isElectron = Boolean(window.cadenceDesktop?.isElectron);

  useEffect(() => {
    testSeqRef.current += 1;
    setTestingConn(false);
    if (!settingsOpen) return;
    setConnResult(null);
    void refreshAgyInfo();
    if (isElectron) {
      void refreshApiKeyStatus();
      void refreshMcpStatus();
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') setSettingsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [settingsOpen, setSettingsOpen, isElectron, refreshApiKeyStatus, refreshMcpStatus, refreshAgyInfo, aiConfig.provider]);

  if (!settingsOpen) return null;

  return (
    <div
      onClick={() => setSettingsOpen(false)}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[2px]"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Cadence Settings"
        onClick={(e) => e.stopPropagation()}
        className="w-[620px] max-w-[94vw] max-h-[84vh] rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="h-12 px-4 flex items-center justify-between border-b border-[var(--border-subtle)] shrink-0">
          <div className="flex items-center gap-3">
            <span className="text-[13.5px] font-semibold text-[var(--text-primary)]">
              Cadence Settings
            </span>
            <div className="flex items-center gap-1 bg-[var(--bg-elevated)] p-0.5 rounded-lg border border-[var(--border-subtle)]">
              <button
                onClick={() => setTab('model')}
                className={`px-2.5 py-1 rounded-md text-[11px] ${
                  tab === 'model'
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                AI, MCP & Audio
              </button>
              <button
                onClick={() => setTab('tools')}
                className={`px-2.5 py-1 rounded-md text-[11px] ${
                  tab === 'tools'
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)] font-medium'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                AI Tool Registry ({AI_TOOL_REGISTRY.length})
              </button>
            </div>
          </div>

          <button
            onClick={() => setSettingsOpen(false)}
            className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {tab === 'model' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <span className="block text-[11px] text-[var(--text-secondary)]">Provider</span>
                  <StudioSelect
                    size="sm"
                    className="w-full"
                    value={aiConfig.provider}
                    options={[
                      { value: 'agy', label: 'Antigravity (AGY · Local CLI)' },
                      { value: 'openai', label: 'OpenAI' },
                      { value: 'anthropic', label: 'Anthropic Claude' },
                      { value: 'gemini', label: 'Google Gemini' },
                      { value: 'deepseek', label: 'DeepSeek' },
                      { value: 'custom', label: 'Custom OpenAI-Compatible' },
                    ]}
                    onChange={(val) => updateAiConfig({ provider: val as ModelProvider })}
                  />
                </div>

                {aiConfig.provider === 'agy' ? (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="block text-[11px] text-[var(--text-secondary)]">AGY Model</span>
                      <button
                        type="button"
                        onClick={() => void refreshAgyInfo()}
                        className="inline-flex items-center gap-0.5 text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        title="Refresh AGY status and models"
                      >
                        <RefreshCw className="w-2.5 h-2.5" />
                        <span>Refresh</span>
                      </button>
                    </div>
                    <StudioSelect
                      size="sm"
                      className="w-full"
                      value={aiConfig.modelId || 'auto'}
                      options={(agyModels.length > 0 ? agyModels : [{ id: 'auto', label: 'Auto (AGY 托管选择)' }]).map(
                        (m) => ({ value: m.id, label: m.label }),
                      )}
                      onChange={(val) => updateAiConfig({ modelId: val })}
                    />
                  </div>
                ) : (
                  <label className="space-y-1">
                    <span className="block text-[11px] text-[var(--text-secondary)]">Model ID</span>
                    <input
                      value={aiConfig.modelId}
                      onChange={(e) => updateAiConfig({ modelId: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[12px] font-mono-tabular text-[var(--text-primary)] outline-none"
                    />
                  </label>
                )}
              </div>

              {aiConfig.provider === 'agy' ? (
                <div className="p-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[var(--text-primary)] flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-[var(--diff-add)]" />
                      <span>免 API Key · 本机 Antigravity OAuth 登录直连</span>
                    </span>
                    <div className="flex items-center gap-1.5 text-[10px] font-mono-tabular">
                      <span
                        className={`px-1.5 py-0.5 rounded ${
                          agyStatus?.installed
                            ? 'bg-emerald-500/15 text-[var(--diff-add)]'
                            : 'bg-red-500/15 text-[var(--diff-del)]'
                        }`}
                      >
                        {agyStatus?.installed ? `agy ${agyStatus.version}` : '未检测到 agy.exe'}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded ${
                          agyStatus?.proxyOk
                            ? 'bg-emerald-500/15 text-[var(--diff-add)]'
                            : 'bg-amber-500/15 text-[var(--diff-mod)]'
                        }`}
                      >
                        {agyStatus?.proxyOk ? 'Proxy ON' : 'Proxy OFF'}
                      </span>
                    </div>
                  </div>
                  <div className="text-[10.5px] text-[var(--text-muted)] font-mono-tabular truncate">
                    {agyStatus?.exePath || 'agy.exe (未检测到)'}
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {!isElectron && (
                    <div className="px-2.5 py-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 text-[10.5px] text-[var(--diff-mod)]">
                      浏览器预览模式下直连云端 OpenAI / Anthropic / Gemini / DeepSeek 需通过 Electron 桌面端（避免 CORS）；Web 模式可直接使用 AGY 或自动回退本地引擎。
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-[var(--text-secondary)]">
                      API Key ({isElectron ? 'Electron safeStorage' : 'Session Memory'})
                    </span>
                    {apiKeyStatus?.hasKey && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-mono-tabular text-[var(--diff-add)]">
                        <ShieldCheck className="w-3 h-3" />
                        <span>
                          Saved {apiKeyStatus.encrypted ? '(Encrypted)' : ''} · {apiKeyStatus.maskedKey}
                        </span>
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="password"
                      value={aiConfig.apiKey}
                      onChange={(e) => updateAiConfig({ apiKey: e.target.value })}
                      placeholder={apiKeyStatus?.hasKey ? '输入新 Key 覆盖已加密凭据…' : 'sk-...'}
                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[12px] font-mono-tabular text-[var(--text-primary)] outline-none"
                    />
                    {isElectron && (
                      <>
                        <button
                          type="button"
                          disabled={!aiConfig.apiKey.trim()}
                          onClick={() => void saveProviderApiKey(aiConfig.apiKey)}
                          className="px-2.5 py-1.5 rounded-lg bg-[var(--accent)] text-white text-[11px] font-medium disabled:opacity-40"
                        >
                          Save
                        </button>
                        {apiKeyStatus?.hasKey && (
                          <button
                            type="button"
                            onClick={() => void clearProviderApiKey()}
                            className="px-2 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[11px] text-[var(--text-secondary)] hover:text-[var(--diff-del)]"
                          >
                            Clear
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}

              <div className="flex items-end gap-2">
                <label className="flex-1 space-y-1">
                  <span className="text-[11px] text-[var(--text-secondary)]">
                    {aiConfig.provider === 'agy' ? 'Local Proxy URL (v2rayN)' : 'Base URL'}
                  </span>
                  <input
                    value={aiConfig.baseUrl}
                    onChange={(e) => updateAiConfig({ baseUrl: e.target.value })}
                    placeholder={aiConfig.provider === 'agy' ? 'http://127.0.0.1:10808' : ''}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[12px] font-mono-tabular text-[var(--text-primary)] outline-none"
                  />
                </label>
                {(isElectron || aiConfig.provider === 'agy') && (
                  <button
                    type="button"
                    disabled={testingConn}
                    onClick={async () => {
                      const reqSeq = ++testSeqRef.current;
                      setTestingConn(true);
                      try {
                        if (window.cadenceDesktop?.testLlmConnection) {
                          const res = await window.cadenceDesktop.testLlmConnection({
                            provider: aiConfig.provider,
                            modelId: aiConfig.modelId,
                            baseUrl: aiConfig.baseUrl,
                            apiKey: aiConfig.apiKey,
                          });
                          if (testSeqRef.current !== reqSeq) return;
                          setConnResult(res);
                          if (aiConfig.provider === 'agy') await refreshAgyInfo();
                        } else if (aiConfig.provider === 'agy') {
                          const qs = aiConfig.baseUrl
                            ? `?proxy=${encodeURIComponent(aiConfig.baseUrl)}`
                            : '';
                          const statusRes = await fetch(`/__cadence_agy/status${qs}`);
                          const statusData = (await statusRes.json()) as {
                            installed: boolean;
                            version: string;
                            proxyUrl: string;
                            proxyOk: boolean;
                          };
                          if (testSeqRef.current !== reqSeq) return;
                          if (!statusData.installed) {
                            setConnResult({ ok: false, message: '未检测到本机 agy.exe' });
                          } else if (!statusData.proxyOk) {
                            setConnResult({
                              ok: false,
                              message: `已找到 agy ${statusData.version}，但代理 ${statusData.proxyUrl} 不可达`,
                            });
                          } else {
                            const modelsRes = await fetch(`/__cadence_agy/models${qs}`);
                            const modelsData = (await modelsRes.json()) as unknown[];
                            if (testSeqRef.current !== reqSeq) return;
                            await refreshAgyInfo();
                            setConnResult({
                              ok: true,
                              message: `AGY ${statusData.version} 就绪 · 代理 ${statusData.proxyUrl} 连通 · 可用模型 ${modelsData.length} 个`,
                            });
                          }
                        }
                      } catch (err) {
                        if (testSeqRef.current === reqSeq) {
                          setConnResult({
                            ok: false,
                            message: err instanceof Error ? err.message : String(err),
                          });
                        }
                      } finally {
                        if (testSeqRef.current === reqSeq) {
                          setTestingConn(false);
                        }
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[11px] text-[var(--text-primary)] flex items-center gap-1 shrink-0"
                  >
                    {testingConn ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-3 h-3 text-[var(--diff-add)]" />
                    )}
                    <span>Test</span>
                  </button>
                )}
              </div>

              {connResult && (
                <div
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] border ${
                    connResult.ok
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-[var(--diff-add)]'
                      : 'bg-red-500/10 border-red-500/30 text-[var(--diff-del)]'
                  }`}
                >
                  {connResult.message}
                </div>
              )}

              <div className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Server className="w-4 h-4 text-[var(--accent)] shrink-0" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[12px] font-medium text-[var(--text-primary)]">
                        Expose DAW as Local MCP Server
                      </span>
                      {isElectron && (
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-mono-tabular ${
                            mcpStatus?.running
                              ? 'bg-emerald-500/15 text-[var(--diff-add)]'
                              : 'bg-[var(--bg-panel)] text-[var(--text-muted)]'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              mcpStatus?.running ? 'bg-[var(--diff-add)]' : 'bg-[var(--text-muted)]'
                            }`}
                          />
                          <span>{mcpStatus?.running ? `127.0.0.1:${mcpStatus.port}` : 'Stopped'}</span>
                        </span>
                      )}
                      {agyStatus?.mcpRegistered && (
                        <span className="px-1.5 py-0.5 rounded text-[9.5px] font-mono-tabular bg-emerald-500/15 text-[var(--diff-add)]">
                          AGY MCP Registered
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate">
                      Allows external AI agents to inspect &amp; edit MIDI ({AI_TOOL_REGISTRY.length} tools)
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {agyStatus?.installed && (
                    <button
                      type="button"
                      disabled={registeringMcp}
                      onClick={async () => {
                        setRegisteringMcp(true);
                        try {
                          const res = await registerCadenceMcpInAgy();
                          setConnResult({ ok: res.ok, message: res.message });
                        } finally {
                          setRegisteringMcp(false);
                        }
                      }}
                      className="px-2 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] text-[10.5px] text-[var(--text-primary)] flex items-center gap-1"
                      title="Register http://127.0.0.1:<port>/mcp in AGY CLI"
                    >
                      {registeringMcp && <Loader2 className="w-3 h-3 animate-spin" />}
                      <span>{agyStatus.mcpRegistered ? 'Re-register AGY' : 'Register in AGY'}</span>
                    </button>
                  )}
                  <input
                    type="number"
                    min={1024}
                    max={65535}
                    value={aiConfig.mcpPort}
                    onChange={(e) => updateAiConfig({ mcpPort: Number(e.target.value) || 3842 })}
                    className="w-16 px-1.5 py-1 rounded bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[11px] font-mono-tabular text-[var(--text-primary)] outline-none text-center"
                  />
                  <StudioSwitch
                    checked={aiConfig.mcpEnabled}
                    onChange={(checked) => void toggleMcpServer(checked, aiConfig.mcpPort)}
                    label="Expose DAW as Local MCP Server"
                  />
                </div>
              </div>

              <div className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Volume2 className="w-4 h-4 text-[var(--accent)] shrink-0" />
                    <div>
                      <div className="text-[12px] font-medium text-[var(--text-primary)]">
                        Audio Engine & Local Sound Runtime (D:\AIformusic)
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        Hybrid WebAudio DSP + FluidSynth / Surge XT / Pedalboard / FFmpeg
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10.5px] text-[var(--text-secondary)]">Click</span>
                    <StudioSwitch
                      checked={metronomeEnabled}
                      onChange={() => toggleMetronome()}
                      label="Metronome Click"
                    />
                  </div>
                </div>

                {runtimeStatus ? (
                  <div className="space-y-2 pt-1 border-t border-[var(--border-subtle)]">
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        {
                          label: runtimeStatus.fluidsynth.version
                            ? `FluidSynth ${runtimeStatus.fluidsynth.version}`
                            : 'FluidSynth',
                          ok: runtimeStatus.fluidsynth.ok,
                          title: runtimeStatus.fluidsynth.path,
                        },
                        {
                          label: runtimeStatus.ffmpeg.version
                            ? `FFmpeg ${runtimeStatus.ffmpeg.version}`
                            : 'FFmpeg',
                          ok: runtimeStatus.ffmpeg.ok,
                          title: runtimeStatus.ffmpeg.path,
                        },
                        {
                          label: runtimeStatus.surge.version
                            ? `Surge XT ${runtimeStatus.surge.version}`
                            : 'Surge XT',
                          ok: runtimeStatus.surge.ok,
                          title: runtimeStatus.surge.path,
                        },
                        {
                          label: runtimeStatus.pedalboard.version
                            ? `Pedalboard ${runtimeStatus.pedalboard.version}`
                            : 'Pedalboard',
                          ok: runtimeStatus.pedalboard.ok,
                          title: runtimeStatus.pedalboard.path,
                        },
                        {
                          label: runtimeStatus.python.version
                            ? `Python ${runtimeStatus.python.version}`
                            : 'Python',
                          ok: runtimeStatus.python.ok,
                          title: runtimeStatus.python.path,
                        },
                        {
                          label: runtimeStatus.defaultSoundfont.version
                            ? `Default SF ${runtimeStatus.defaultSoundfont.version}`
                            : 'Default SF',
                          ok: runtimeStatus.defaultSoundfont.ok,
                          title: runtimeStatus.defaultSoundfont.path,
                        },
                      ].map((t) => (
                        <span
                          key={t.label}
                          title={t.title}
                          className={`px-2 py-0.5 rounded text-[10px] font-mono-tabular border ${
                            t.ok
                              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                              : 'bg-red-500/15 border-red-500/30 text-red-400'
                          }`}
                        >
                          {t.ok ? '✓' : '✕'} {t.label}
                        </span>
                      ))}
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                      <span className="font-mono-tabular">
                        {runtimeStatus.sf2BankCount} SF2/SF3 banks ({runtimeStatus.sf2PresetCount} presets) · {runtimeStatus.surgePatchCount} Surge patches
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => void scanLocalSoundLibrary()}
                          disabled={libraryScanning}
                          className="flex items-center gap-1 px-2 py-1 rounded bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[10.5px]"
                        >
                          <RefreshCw className={`w-3 h-3 ${libraryScanning ? 'animate-spin' : ''}`} />
                          <span>Rescan</span>
                        </button>
                        <button
                          onClick={() => void addLibraryRoot()}
                          className="flex items-center gap-1 px-2 py-1 rounded bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[10.5px]"
                        >
                          <FolderPlus className="w-3 h-3" />
                          <span>+ Folder</span>
                        </button>
                      </div>
                    </div>

                    {libraryRoots.length > 0 && (
                      <div className="space-y-1">
                        {libraryRoots.map((root) => (
                          <div
                            key={root}
                            className="flex items-center justify-between px-2 py-1 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[10.5px] font-mono-tabular text-[var(--text-muted)]"
                          >
                            <span className="truncate">{root}</span>
                            <button
                              onClick={() => void removeLibraryRoot(root)}
                              className="p-0.5 hover:text-red-400 shrink-0"
                              title="Remove custom library root"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-[10.5px] text-[var(--text-muted)] pt-1 border-t border-[var(--border-subtle)]">
                    {isElectron
                      ? 'Scanning local runtime D:\\AIformusic...'
                      : 'Running in Web Browser mode (WebAudio Studio DSP active; launch Electron Desktop App for D:\\AIformusic SoundFonts & Surge XT).'}
                  </div>
                )}
              </div>

              {/* MIDI I/O & Recording */}
              <div className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <Keyboard className="w-4 h-4 text-[var(--accent)] shrink-0" />
                    <div>
                      <div className="text-[12px] font-medium text-[var(--text-primary)]">
                        MIDI Input & QWERTY Musical Typing
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        A–L keys play C{musicalTypingOctave}–E{musicalTypingOctave + 1} · Z/X octave · C/V velocity
                      </div>
                    </div>
                  </div>
                  <StudioSwitch
                    checked={musicalTypingEnabled}
                    onChange={setMusicalTypingEnabled}
                    label="QWERTY Musical Typing"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1 border-t border-[var(--border-subtle)]">
                  <div className="space-y-1">
                    <span className="block text-[10.5px] text-[var(--text-secondary)]">WebMIDI Device</span>
                    <StudioSelect
                      size="sm"
                      className="w-full"
                      value={selectedMidiInputId}
                      options={[
                        { value: 'all', label: `All MIDI (${midiInputs.length})` },
                        { value: 'none', label: 'Disabled' },
                        ...midiInputs.map((d) => ({ value: d.id, label: d.name })),
                      ]}
                      onChange={setSelectedMidiInputId}
                    />
                  </div>

                  <div className="space-y-1">
                    <span className="block text-[10.5px] text-[var(--text-secondary)]">Record Mode</span>
                    <StudioSelect
                      size="sm"
                      className="w-full"
                      value={recordMode}
                      options={[
                        { value: 'overdub', label: 'Overdub' },
                        { value: 'replace', label: 'Replace' },
                      ]}
                      onChange={(v) => setRecordMode(v as 'overdub' | 'replace')}
                    />
                  </div>

                  <div className="space-y-1">
                    <span className="block text-[10.5px] text-[var(--text-secondary)]">Input Quantize</span>
                    <StudioSelect
                      size="sm"
                      className="w-full"
                      value={String(recordQuantizeBeats)}
                      options={[
                        { value: '0', label: 'Off (Raw)' },
                        { value: '0.25', label: '1/16' },
                        { value: '0.5', label: '1/8' },
                        { value: '0.1667', label: '1/16T' },
                      ]}
                      onChange={(v) => setRecordQuantizeBeats(Number(v))}
                    />
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-[11.5px] text-[var(--text-secondary)] mb-2">
                Every DAW operation is mapped 1:1 to a deterministic Command Bus tool:
              </p>
              {AI_TOOL_REGISTRY.map((tool) => (
                <div
                  key={tool.name}
                  className="p-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex items-start justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono-tabular text-[11.5px] font-semibold text-[var(--text-primary)]">
                        {tool.name}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-panel)] text-[var(--text-muted)] border border-[var(--border-subtle)]">
                        {tool.category}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[var(--text-secondary)]">{tool.description}</p>
                  </div>
                  <span
                    className={`shrink-0 text-[10px] font-mono-tabular px-1.5 py-0.5 rounded ${
                      tool.mutating
                        ? 'bg-amber-500/15 text-amber-500'
                        : 'bg-emerald-500/15 text-emerald-500'
                    }`}
                  >
                    {tool.mutating ? 'WRITE' : 'READ'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
