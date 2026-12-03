import React, { useEffect } from 'react';
import { TopTransportBar } from './components/TopTransportBar';
import { LeftSidebar } from './components/LeftSidebar';
import { ArrangementView } from './components/ArrangementView';
import { BottomDock } from './components/BottomDock';
import { StatusBar } from './components/StatusBar';
import { AgentPanel } from './components/AgentPanel';
import { SettingsModal } from './components/modals/SettingsModal';
import { ImportLibraryModal } from './components/modals/ImportLibraryModal';
import { ExportModal } from './components/modals/ExportModal';
import { ProjectsModal } from './components/modals/ProjectsModal';
import { ShortcutsModal } from './components/modals/ShortcutsModal';
import { CursorToolBadge } from './components/ui/CursorToolBadge';
import { InlinePromptBar } from './components/InlinePromptBar';
import { MixingDiagnosticsDrawer } from './components/MixingDiagnosticsDrawer';
import { executeAiTool } from './engine/aiTools';
import { applyCommandsTransaction } from './engine/commandBus';
import { audioEngine } from './engine/audioEngine';
import { midiInput } from './engine/midiInput';
import { nextId } from './data/demoProject';
import { useDawStore } from './store/useDawStore';
import { CUBASE_TOOL_META, getNormalizedKeyFromEvent } from './utils/cubaseTools';
import { getQuarterBeatsPerBar } from './utils/musicTheory';
import type { CubaseTool } from './types/daw';

export const App: React.FC = () => {
  const leftOpen = useDawStore((s) => s.leftOpen);
  const rightOpen = useDawStore((s) => s.rightOpen);
  const bottomOpen = useDawStore((s) => s.bottomOpen);
  const bottomMaximized = useDawStore((s) => s.bottomMaximized);
  const setLeftWidth = useDawStore((s) => s.setLeftWidth);
  const setRightWidth = useDawStore((s) => s.setRightWidth);
  const musicalTypingEnabled = useDawStore((s) => s.musicalTypingEnabled);
  const anyModalOpen = useDawStore(
    (s) =>
      s.settingsOpen ||
      s.importLibraryOpen ||
      s.exportModalOpen ||
      s.shortcutsModalOpen ||
      s.projectsModalOpen ||
      Boolean(s.rollbackConflictPrompt),
  );
  const selectedMidiInputId = useDawStore((s) => s.selectedMidiInputId);
  const musicalTypingOctave = useDawStore((s) => s.musicalTypingOctave);

  useEffect(() => {
    audioEngine.bindCallbacks({
      getProject: () => {
        const state = useDawStore.getState();
        if (state.previewingOriginal && state.pendingDiff) {
          return state.pendingDiff.beforeProject;
        }
        if (state.liveMacroPreviewProject) {
          return state.liveMacroPreviewProject;
        }
        if (state.activePreviewTake) {
          return state.activePreviewTake.previewProject;
        }
        return state.project;
      },
      getSounds: () => useDawStore.getState().soundLibrary,
      getMetronome: () => useDawStore.getState().metronomeEnabled,
      getRecording: () => useDawStore.getState().isRecording,
      onAutoExtendBars: (minBars) => useDawStore.getState().autoExtendProjectBars(minBars),
      onPlaybackEnd: () => {
        const state = useDawStore.getState();
        if (state.isPlaying) {
          useDawStore.setState({ isPlaying: false });
        }
      },
      onBeatUpdate: (beat) => useDawStore.getState().setPlayheadBeat(beat),
      onMeterUpdate: (meters) => useDawStore.getState().setMeters(meters),
    });

    void useDawStore.getState().hydrateProjectsFromStorage();
    void useDawStore.getState().refreshAgyInfo();

    let unsubMcp: (() => void) | undefined;
    if (window.cadenceDesktop) {
      void useDawStore.getState().scanLocalSoundLibrary();
      void useDawStore.getState().refreshApiKeyStatus();
      const { aiConfig } = useDawStore.getState();
      if (aiConfig.mcpEnabled) {
        void useDawStore.getState().toggleMcpServer(true, aiConfig.mcpPort);
      } else {
        void useDawStore.getState().refreshMcpStatus();
      }
      if (window.cadenceDesktop.onMcpToolRequest) {
        unsubMcp = window.cadenceDesktop.onMcpToolRequest((req) => {
          try {
            let cur = useDawStore.getState();
            const probeRes = executeAiTool(cur.project, req.toolName, req.args, cur.soundLibrary);
            if (probeRes.blockedByLock) {
              window.cadenceDesktop?.respondMcpToolRequest({
                callId: req.callId,
                ok: false,
                error: probeRes.summary,
              });
              return;
            }
            if (probeRes.commands.length > 0 && cur.pendingDiff) {
              cur.acceptPendingDiff();
              cur = useDawStore.getState();
            }
            const res = executeAiTool(cur.project, req.toolName, req.args, cur.soundLibrary);
            if (res.blockedByLock) {
              window.cadenceDesktop?.respondMcpToolRequest({
                callId: req.callId,
                ok: false,
                error: res.summary,
              });
              return;
            }
            if (res.commands.length > 0) {
              const { nextProject, diff } = applyCommandsTransaction(
                cur.project,
                res.commands,
                cur.activeThreadId,
                `MCP: ${res.summary}`,
                cur.soundLibrary,
              );
              // Keep past[] clean until user clicks Accept in PendingDiff
              useDawStore.setState({
                project: nextProject,
                pendingDiff: diff,
                previewingOriginal: false,
                activePreviewTake: null,
                liveMacroPreviewProject: null,
                macroBaseProject: null,
                isDirty: true,
              });
            }
            window.cadenceDesktop?.respondMcpToolRequest({
              callId: req.callId,
              ok: true,
              summary: res.summary,
              data: res.data,
            });
          } catch (err) {
            window.cadenceDesktop?.respondMcpToolRequest({
              callId: req.callId,
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        });
      }
    }

    midiInput.init({
      onNoteOn: (pitch, velocity) => useDawStore.getState().handleLiveNoteOn(pitch, velocity),
      onNoteOff: (pitch) => useDawStore.getState().handleLiveNoteOff(pitch),
      onCc: (cc, value) => useDawStore.getState().handleLiveCc(cc, value),
      onDevicesChange: (devices) => useDawStore.getState().setMidiInputs(devices),
      onOctaveChange: (oct) => useDawStore.getState().setMusicalTypingOctave(oct),
    });

    return () => {
      unsubMcp?.();
      midiInput.dispose();
    };
  }, []);

  useEffect(() => {
    midiInput.setMusicalTypingEnabled(musicalTypingEnabled && !anyModalOpen);
  }, [musicalTypingEnabled, anyModalOpen]);

  useEffect(() => {
    midiInput.setSelectedDeviceId(selectedMidiInputId);
  }, [selectedMidiInputId]);

  useEffect(() => {
    midiInput.setOctave(musicalTypingOctave);
  }, [musicalTypingOctave]);

  // Full Cubase / Producer DAW Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = getNormalizedKeyFromEvent(e);
      const state = useDawStore.getState();
      const otherModalOpen =
        state.settingsOpen ||
        state.importLibraryOpen ||
        state.exportModalOpen ||
        state.projectsModalOpen ||
        Boolean(state.rollbackConflictPrompt);

      // Ctrl/Cmd + K global inline AI command bar (IME-safe via e.code)
      if (mod && !e.altKey && !e.shiftKey && e.code === 'KeyK') {
        if (otherModalOpen || state.shortcutsModalOpen) return;
        e.preventDefault();
        state.toggleInlinePrompt();
        return;
      }

      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        Boolean(target?.isContentEditable);

      if (isTyping) return;

      if (!otherModalOpen && !mod && !e.altKey && (e.key === 'F1' || e.key === '?' || (e.shiftKey && e.code === 'Slash'))) {
        e.preventDefault();
        state.setShortcutsModalOpen(!state.shortcutsModalOpen);
        return;
      }

      if (otherModalOpen || state.shortcutsModalOpen || state.inlinePromptOpen) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        if (state.diagnosticsDrawerOpen) {
          state.setDiagnosticsDrawerOpen(false);
        } else if (state.agentRunning) {
          state.abortAgent();
        } else if (state.activeTool !== 'select') {
          state.setActiveTool('select');
        } else if (state.selection.noteIds.length > 0) {
          state.setSelection({ noteIds: [] });
        }
        return;
      }

      const beatsPerBar = getQuarterBeatsPerBar(state.project.meta.timeSignature);
      const totalBars = state.project.meta.totalBars;

      // Transport & Locators
      if (!mod && !e.altKey && e.code === 'Space') {
        e.preventDefault();
        state.togglePlay();
        return;
      }
      if (e.code === 'Numpad0') {
        e.preventDefault();
        state.stopPlayback();
        return;
      }
      if (e.code === 'NumpadMultiply') {
        e.preventDefault();
        state.toggleRecording();
        return;
      }
      if (e.code === 'NumpadDivide' || (!mod && !e.altKey && !e.shiftKey && key === '/')) {
        e.preventDefault();
        const nextEnabled = !state.project.loopEnabled;
        state.dispatchCommand({ type: 'SET_LOOP', enabled: nextEnabled });
        state.showCursorHud({
          kind: 'action',
          label: `循环 Cycle: ${nextEnabled ? 'ON' : 'OFF'}`,
          shortcut: '/',
          color: '#38bdf8',
        });
        return;
      }
      if (e.key === 'Home' || e.code === 'NumpadDecimal') {
        e.preventDefault();
        state.seekBeat(0);
        return;
      }
      if (e.code === 'Numpad1') {
        e.preventDefault();
        state.seekBeat((state.project.loopRange[0] - 1) * beatsPerBar);
        return;
      }
      if (e.code === 'Numpad2') {
        e.preventDefault();
        state.seekBeat(state.project.loopRange[1] * beatsPerBar);
        return;
      }
      if (e.code === 'NumpadSubtract' || (!mod && !e.altKey && !e.shiftKey && e.key === '[')) {
        e.preventDefault();
        state.seekBeat(Math.max(0, state.playheadBeat - beatsPerBar));
        return;
      }
      if (e.code === 'NumpadAdd' || (!mod && !e.altKey && !e.shiftKey && e.key === ']')) {
        e.preventDefault();
        state.seekBeat(Math.min(totalBars * beatsPerBar, state.playheadBeat + beatsPerBar));
        return;
      }

      // Modifier & Navigation Shortcuts (active even when musicalTypingEnabled is true)
      if (mod && e.altKey && !e.shiftKey && key === 'l') {
        e.preventDefault();
        state.setLeftOpen(!state.leftOpen);
        return;
      }
      if (mod && e.altKey && !e.shiftKey && key === 'b') {
        e.preventDefault();
        state.toggleBottomOpen();
        return;
      }
      if (mod && e.altKey && !e.shiftKey && key === 'r') {
        e.preventDefault();
        state.setRightOpen(!state.rightOpen);
        return;
      }
      if (mod && !e.altKey && !e.shiftKey && key === 'i') {
        e.preventDefault();
        state.toggleInfoLine();
        return;
      }
      if (mod && !e.altKey && key === 's') {
        e.preventDefault();
        void state.saveProjectQuick(e.shiftKey);
        return;
      }
      if (mod && !e.altKey && key === 'z' && !e.shiftKey) {
        e.preventDefault();
        state.undo();
        return;
      }
      if (mod && !e.altKey && (key === 'y' || (key === 'z' && e.shiftKey))) {
        e.preventDefault();
        state.redo();
        return;
      }
      if (mod && !e.altKey && !e.shiftKey && key === 'a') {
        e.preventDefault();
        if (state.activePane === 'piano_roll' && state.selection.clipId) {
          const clip = state.project.clips.find((c) => c.id === state.selection.clipId);
          if (clip) state.setSelection({ noteIds: clip.notes.map((n) => n.id) });
        } else if (state.activePane === 'arrangement' && state.selection.trackId) {
          const trackClipIds = state.project.clips
            .filter((c) => c.trackId === state.selection.trackId)
            .map((c) => c.id);
          state.setSelectedClipIds(trackClipIds);
          if (trackClipIds.length > 0 && (!state.selection.clipId || !trackClipIds.includes(state.selection.clipId))) {
            state.setSelection({ clipId: trackClipIds[0], noteIds: [] });
          }
        }
        return;
      }
      if (mod && !e.altKey && !e.shiftKey && key === 'c') {
        e.preventDefault();
        if (state.activePane === 'piano_roll' && state.selection.noteIds.length > 0) {
          state.copySelectedNotes();
        } else {
          state.copySelectedClips();
        }
        return;
      }
      if (mod && !e.altKey && !e.shiftKey && key === 'x') {
        e.preventDefault();
        state.cutSelected();
        return;
      }
      if (mod && !e.altKey && !e.shiftKey && key === 'v') {
        e.preventDefault();
        state.pasteAtPlayhead();
        return;
      }
      if (mod && !e.altKey && !e.shiftKey && key === 'd') {
        e.preventDefault();
        if (state.activePane === 'piano_roll' && state.selection.noteIds.length > 0) {
          state.duplicateSelectedNotes();
        } else {
          const ids =
            state.selectedClipIds.length > 0
              ? state.selectedClipIds
              : state.selection.clipId
                ? [state.selection.clipId]
                : [];
          const clips = state.project.clips.filter((c) => ids.includes(c.id));
          if (clips.length === 1) {
            const clip = clips[0];
            const newClipId = nextId('clip');
            state.dispatchCommand({
              type: 'DUPLICATE_CLIP',
              clipId: clip.id,
              newClipId,
            });
            state.setSelectedClipIds([newClipId]);
            state.setSelection({ clipId: newClipId, noteIds: [] });
          } else if (clips.length > 1) {
            const minStart = Math.min(...clips.map((c) => c.startBar));
            const maxEnd = Math.max(...clips.map((c) => c.startBar + c.lengthBars));
            const spanBars = Math.max(1, maxEnd - minStart);
            const before = structuredClone(state.project);
            const newIds: string[] = [];
            for (const clip of clips) {
              const newClipId = nextId('clip');
              newIds.push(newClipId);
              state.dispatchTransientCommand({
                type: 'DUPLICATE_CLIP',
                clipId: clip.id,
                newClipId,
                targetStartBar: clip.startBar + spanBars,
              });
            }
            state.commitUndoSnapshot(before);
            state.setSelectedClipIds(newIds);
            state.setSelection({ clipId: newIds[0] ?? state.selection.clipId, noteIds: [] });
          }
        }
        return;
      }
      if (mod && e.shiftKey && !e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        state.adjustSelectedVelocity(e.key === 'ArrowUp' ? 8 : -8);
        return;
      }
      if (!mod && e.altKey && !e.shiftKey && key === 'x') {
        e.preventDefault();
        state.splitAtPlayhead();
        state.showCursorHud({
          kind: 'action',
          label: '播放头切分 Split',
          shortcut: 'Alt+X',
          color: '#f59e0b',
        });
        return;
      }
      if (!mod && e.altKey && !e.shiftKey && key === 'h') {
        e.preventDefault();
        const targetClipId = state.selection.clipId ?? state.selectedClipIds[0];
        if (targetClipId) {
          state.dispatchCommand({
            type: 'TRANSFORM_NOTES',
            clipId: targetClipId,
            noteIds: state.selection.noteIds.length > 0 ? state.selection.noteIds : undefined,
            transform: 'humanize',
          });
        }
        state.showCursorHud({
          kind: 'action',
          label: '人性化 Humanize',
          shortcut: 'Alt+H',
          color: '#34d399',
        });
        return;
      }
      if (!mod && e.altKey && !e.shiftKey && key === 'l') {
        e.preventDefault();
        const targetClipId = state.selection.clipId ?? state.selectedClipIds[0];
        if (targetClipId) {
          state.dispatchCommand({
            type: 'TRANSFORM_NOTES',
            clipId: targetClipId,
            noteIds: state.selection.noteIds.length > 0 ? state.selection.noteIds : undefined,
            transform: 'legato',
          });
        }
        state.showCursorHud({
          kind: 'action',
          label: '连音 Legato',
          shortcut: 'Alt+L',
          color: '#38bdf8',
        });
        return;
      }
      if (!mod && e.altKey && !e.shiftKey && key === 'u') {
        e.preventDefault();
        const targetClipId = state.selection.clipId ?? state.selectedClipIds[0];
        if (targetClipId) {
          state.dispatchCommand({
            type: 'TRANSFORM_NOTES',
            clipId: targetClipId,
            noteIds: state.selection.noteIds.length > 0 ? state.selection.noteIds : undefined,
            transform: 'strum',
          });
        }
        state.showCursorHud({
          kind: 'action',
          label: '扫弦 Strum',
          shortcut: 'Alt+U',
          color: '#a78bfa',
        });
        return;
      }
      if (!mod && e.altKey && !e.shiftKey && key === 'k') {
        e.preventDefault();
        const nextEnabled = !state.musicalTypingEnabled;
        state.setMusicalTypingEnabled(nextEnabled);
        state.showCursorHud({
          kind: 'action',
          label: nextEnabled ? '虚拟键盘 Typing: ON' : '虚拟键盘 Typing: OFF',
          shortcut: 'Alt+K',
          color: '#2dd4bf',
        });
        return;
      }
      if (!mod && !e.altKey && !e.shiftKey && e.key === 'Insert') {
        e.preventDefault();
        const playheadBar = Math.max(
          1,
          Math.min(totalBars, Math.floor(state.playheadBeat / beatsPerBar) + 1),
        );
        state.dispatchCommand({
          type: 'ADD_MARKER',
          marker: {
            id: nextId('mk'),
            bar: playheadBar,
            label: `Sec ${playheadBar}`,
            color: '#3b82f6',
          },
        });
        state.showCursorHud({
          kind: 'action',
          label: '添加标记 +Marker',
          shortcut: 'Ins',
          color: '#60a5fa',
        });
        return;
      }
      if (!mod && e.altKey && !e.shiftKey && key === 's') {
        e.preventDefault();
        state.dispatchCommand({ type: 'CLEAR_ALL_SOLO' });
        return;
      }
      if (!mod && e.altKey && !e.shiftKey && key === 'm') {
        e.preventDefault();
        state.dispatchCommand({ type: 'CLEAR_ALL_MUTE' });
        return;
      }
      if (!mod && !e.altKey && e.shiftKey && key === 'm') {
        e.preventDefault();
        state.muteSelection(true);
        return;
      }
      if (!mod && !e.altKey && e.shiftKey && key === 'u') {
        e.preventDefault();
        state.muteSelection(false);
        return;
      }
      if (!mod && !e.altKey && e.shiftKey && key === 'g') {
        e.preventDefault();
        if (state.activePane === 'piano_roll') {
          state.setPianoRollRowHeight(state.pianoRollRowHeight - 2);
        } else {
          state.setArrangementTrackHeight(state.arrangementTrackHeight - 8);
        }
        return;
      }
      if (!mod && !e.altKey && e.shiftKey && key === 'h') {
        e.preventDefault();
        if (state.activePane === 'piano_roll') {
          state.setPianoRollRowHeight(state.pianoRollRowHeight + 2);
        } else {
          state.setArrangementTrackHeight(state.arrangementTrackHeight + 8);
        }
        return;
      }
      if (!mod && !e.altKey && e.shiftKey && key === 'f') {
        e.preventDefault();
        if (state.activePane === 'piano_roll') {
          state.setPianoRollBeatWidth(46);
        } else if (state.arrangementBarWidth !== 86) {
          state.setArrangementBarWidth(86);
        } else {
          const leftOccupied = state.leftOpen ? state.leftWidth + 48 : 48;
          const rightOccupied = state.rightOpen ? state.rightWidth + 4 : 0;
          const centerLaneW = window.innerWidth - leftOccupied - rightOccupied - 260;
          state.fitArrangementToViewport(centerLaneW);
        }
        return;
      }
      if (!mod && !e.altKey && e.shiftKey && key === 'e') {
        e.preventDefault();
        state.toggleBottomMaximized();
        return;
      }
      if (!mod && !e.altKey && e.shiftKey && key === 's') {
        e.preventDefault();
        if (state.selection.trackId) {
          state.exclusiveSoloTrack(state.selection.trackId);
        }
        return;
      }
      if (!mod && !e.altKey && !e.shiftKey && e.key === 'F3') {
        e.preventDefault();
        if (!state.bottomOpen || state.bottomTab !== 'mixer') {
          state.setBottomTab('mixer');
        } else {
          state.setBottomTab('piano_roll');
        }
        return;
      }
      if (!mod && !e.altKey && !e.shiftKey && e.key === 'Enter' && state.activePane === 'arrangement' && state.selection.clipId) {
        e.preventDefault();
        state.setBottomTab('piano_roll');
        state.setActivePane('piano_roll');
        return;
      }
      if (!mod && !e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        if (state.activePane === 'piano_roll' && state.selection.clipId && state.selection.noteIds.length > 0) {
          const step = e.shiftKey ? 12 : 1;
          state.dispatchCommand({
            type: 'TRANSFORM_NOTES',
            clipId: state.selection.clipId,
            noteIds: state.selection.noteIds,
            transform: 'transpose',
            semitones: e.key === 'ArrowUp' ? step : -step,
          });
        } else {
          const tracks = state.project.tracks;
          if (tracks.length > 0) {
            const curIdx = tracks.findIndex((t) => t.id === state.selection.trackId);
            const nextIdx =
              curIdx === -1
                ? 0
                : e.key === 'ArrowUp'
                  ? Math.max(0, curIdx - 1)
                  : Math.min(tracks.length - 1, curIdx + 1);
            const nextTrack = tracks[nextIdx];
            if (nextTrack && nextTrack.id !== state.selection.trackId) {
              const firstClip = state.project.clips.find((c) => c.trackId === nextTrack.id);
              state.setSelection({
                trackId: nextTrack.id,
                clipId: firstClip?.id ?? null,
                noteIds: [],
              });
              state.setSelectedClipIds(firstClip ? [firstClip.id] : []);
            }
          }
        }
        return;
      }
      if (!mod && !e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault();
        state.nudgeSelection(e.key === 'ArrowLeft' ? -1 : 1, e.shiftKey);
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (state.activePane === 'piano_roll' && state.selection.clipId && state.selection.noteIds.length > 0) {
          e.preventDefault();
          state.dispatchCommand({
            type: 'DELETE_NOTES',
            clipId: state.selection.clipId,
            noteIds: state.selection.noteIds,
          });
          state.setSelection({ noteIds: [] });
        } else {
          const ids =
            state.selectedClipIds.length > 0
              ? state.selectedClipIds
              : state.selection.clipId
                ? [state.selection.clipId]
                : [];
          const existingIds = ids.filter((id) => state.project.clips.some((c) => c.id === id));
          if (existingIds.length === 1) {
            e.preventDefault();
            state.dispatchCommand({ type: 'DELETE_CLIP', clipId: existingIds[0] });
          } else if (existingIds.length > 1) {
            e.preventDefault();
            const before = structuredClone(state.project);
            for (const id of existingIds) {
              state.dispatchTransientCommand({ type: 'DELETE_CLIP', clipId: id });
            }
            state.commitUndoSnapshot(before);
            const remaining = useDawStore.getState().project.clips[0];
            state.setSelectedClipIds(remaining ? [remaining.id] : []);
            state.setSelection({ clipId: remaining?.id ?? null, noteIds: [] });
          }
        }
        return;
      }

      // Single-key Cubase Shortcuts (only when musicalTypingEnabled is off)
      if (mod || e.altKey || e.shiftKey || state.musicalTypingEnabled) return;

      const matchedEntry = Object.entries(state.toolShortcuts).find(
        ([, boundKey]) => boundKey === key,
      );
      if (matchedEntry && matchedEntry[0] in CUBASE_TOOL_META) {
        e.preventDefault();
        state.setActiveTool(matchedEntry[0] as CubaseTool);
        return;
      }

      if (key === 'c') {
        e.preventDefault();
        const nextMetronome = !state.metronomeEnabled;
        state.toggleMetronome();
        state.showCursorHud({
          kind: 'action',
          label: `节拍器 Click: ${nextMetronome ? 'ON' : 'OFF'}`,
          shortcut: 'C',
          color: '#f59e0b',
        });
      } else if (key === 'j') {
        e.preventDefault();
        const nextSnap = !state.snapEnabled;
        state.toggleSnap();
        state.showCursorHud({
          kind: 'action',
          label: `吸附 Snap: ${nextSnap ? 'ON' : 'OFF'}`,
          shortcut: 'J',
          color: '#60a5fa',
        });
      } else if (key === 'f') {
        e.preventDefault();
        const nextFollow = !state.autoScroll;
        state.toggleAutoScroll();
        state.showCursorHud({
          kind: 'action',
          label: `自动跟随 Follow: ${nextFollow ? 'ON' : 'OFF'}`,
          shortcut: 'F',
          color: '#38bdf8',
        });
      } else if (key === 'p') {
        e.preventDefault();
        state.setLocatorsToSelection();
        state.showCursorHud({
          kind: 'action',
          label: '定位器 Locators',
          shortcut: 'P',
          color: '#a78bfa',
        });
      } else if (key === 'l') {
        e.preventDefault();
        state.seekBeat((state.project.loopRange[0] - 1) * beatsPerBar);
      } else if (key === 'r') {
        e.preventDefault();
        state.toggleRecording();
      } else if (key === 'm') {
        e.preventDefault();
        const track = state.project.tracks.find((t) => t.id === state.selection.trackId);
        if (track) {
          state.dispatchCommand({ type: 'SET_TRACK_MIX', trackId: track.id, patch: { mute: !track.mute } });
        }
      } else if (key === 's') {
        e.preventDefault();
        const track = state.project.tracks.find((t) => t.id === state.selection.trackId);
        if (track) {
          state.dispatchCommand({ type: 'SET_TRACK_MIX', trackId: track.id, patch: { solo: !track.solo } });
        }
      } else if (key === 'e') {
        e.preventDefault();
        if (!state.bottomOpen || state.bottomTab !== 'fx_chain') {
          state.setBottomTab('fx_chain');
        } else {
          state.setBottomTab('piano_roll');
        }
      } else if (key === 'g') {
        e.preventDefault();
        if (state.activePane === 'piano_roll') {
          state.setPianoRollBeatWidth(state.pianoRollBeatWidth - 8);
        } else {
          state.setArrangementBarWidth(state.arrangementBarWidth - 12);
        }
      } else if (key === 'h') {
        e.preventDefault();
        if (state.activePane === 'piano_roll') {
          state.setPianoRollBeatWidth(state.pianoRollBeatWidth + 8);
        } else {
          state.setArrangementBarWidth(state.arrangementBarWidth + 12);
        }
      } else if (key === 'q') {
        e.preventDefault();
        if (state.selection.clipId) {
          state.dispatchCommand({
            type: 'TRANSFORM_NOTES',
            clipId: state.selection.clipId,
            noteIds: state.selection.noteIds.length > 0 ? state.selection.noteIds : undefined,
            transform: 'quantize',
            gridBeats: state.snapBeats > 0 ? state.snapBeats : 0.25,
            swingPercent: state.swingPercent,
            amount: state.quantizeStrength / 100,
          });
          state.showCursorHud({
            kind: 'action',
            label: `量化 Quantize (${state.quantizeStrength}%)`,
            shortcut: 'Q',
            color: '#2dd4bf',
          });
        }
      } else if (key === ',') {
        e.preventDefault();
        state.seekBeat(0);
      }
    };

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (useDawStore.getState().isDirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, []);

  const startResizeLeft = (e: React.MouseEvent) => {
    const startX = e.clientX;
    const startW = useDawStore.getState().leftWidth;
    const onMove = (ev: MouseEvent) => setLeftWidth(startW + (ev.clientX - startX));
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startResizeRight = (e: React.MouseEvent) => {
    const startX = e.clientX;
    const startW = useDawStore.getState().rightWidth;
    const onMove = (ev: MouseEvent) => setRightWidth(startW - (ev.clientX - startX));
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[var(--bg-app)] text-[var(--text-primary)]">
      <TopTransportBar />

      <main className="flex-1 flex min-h-0 overflow-hidden">
        <LeftSidebar />

        {leftOpen && (
          <div
            onMouseDown={startResizeLeft}
            title="Drag to resize sidebar"
            className="w-1 shrink-0 cursor-ew-resize hover:bg-[var(--accent)]/40 transition-colors bg-transparent"
          />
        )}

        <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          {!(bottomOpen && bottomMaximized) && <ArrangementView />}
          <BottomDock />
        </div>

        {rightOpen && (
          <>
            <div
              onMouseDown={startResizeRight}
              title="Drag to resize Agent panel"
              className="w-1 shrink-0 cursor-ew-resize hover:bg-[var(--accent)]/40 transition-colors bg-transparent"
            />
            <AgentPanel />
          </>
        )}
      </main>

      <StatusBar />

      <SettingsModal />
      <ImportLibraryModal />
      <ExportModal />
      <ProjectsModal />
      <ShortcutsModal />
      <InlinePromptBar />
      <MixingDiagnosticsDrawer />
      <CursorToolBadge />
    </div>
  );
};

export default App;
