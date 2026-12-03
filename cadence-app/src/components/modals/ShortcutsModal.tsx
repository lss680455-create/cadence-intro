import React, { useEffect, useState } from 'react';
import { Keyboard, RotateCcw, X } from 'lucide-react';
import { useDawStore } from '../../store/useDawStore';
import type { CubaseTool } from '../../types/daw';
import {
  CUBASE_TOOL_META,
  CUBASE_TOOL_ORDER,
  getNormalizedKeyFromEvent,
} from '../../utils/cubaseTools';

interface ShortcutEntry {
  keys: string;
  action: string;
}

interface ShortcutSection {
  title: string;
  items: ShortcutEntry[];
}

const STATIC_TOOL_BOX_ITEMS: ShortcutEntry[] = [
  { keys: 'Right-Click', action: 'Open Cubase Tool Box' },
  { keys: 'Esc', action: 'Reset to Select / Clear Notes' },
];

const SHORTCUT_SECTIONS: ShortcutSection[] = [
  {
    title: 'Transport & Locators',
    items: [
      { keys: 'Space', action: 'Play / Pause' },
      { keys: 'Num 0', action: 'Stop Playback' },
      { keys: 'R / Num *', action: 'Record MIDI' },
      { keys: 'C', action: 'Metronome Click' },
      { keys: '/ / Num /', action: 'Toggle Cycle (Loop)' },
      { keys: 'P', action: 'Set Locators to Selection' },
      { keys: 'L / Num 1', action: 'Jump to Left Locator' },
      { keys: 'Num 2', action: 'Jump to Right Locator' },
      { keys: ', / Home / Num .', action: 'Return to Bar 1' },
      { keys: '[ / ] / Num -/+', action: 'Rewind / Forward 1 Bar' },
      { keys: 'F', action: 'Toggle Auto-Scroll' },
      { keys: 'Double-Click Ruler', action: 'Seek & Play / Pause' },
      { keys: 'Ins', action: 'Add Section Marker at Playhead' },
      { keys: 'Alt+K', action: 'Toggle Musical Typing (QWERTY)' },
    ],
  },
  {
    title: 'Zoom & Navigation',
    items: [
      { keys: 'Ctrl+Alt+L / B / R', action: 'Toggle Left Browser / Lower Zone / Right Agent' },
      { keys: 'Ctrl/Cmd+K', action: 'Open Inline AI Producer Command Bar' },
      { keys: 'Shift+E', action: 'Maximize / Restore Lower Zone' },
      { keys: 'Ctrl+I', action: 'Toggle Info Line' },
      { keys: 'G / H', action: 'Horizontal Zoom Out / In' },
      { keys: 'Shift+G / H', action: 'Vertical Zoom Out / In' },
      { keys: 'Shift+F', action: 'Reset Zoom / Fit Timeline' },
      { keys: 'Ctrl+Wheel', action: 'Cursor-Anchored Horizontal Zoom' },
      { keys: 'Ctrl+Shift+Wheel', action: 'Cursor-Anchored Vertical Zoom' },
      { keys: 'Shift+Wheel', action: 'Horizontal Scroll' },
      { keys: 'Middle-Drag', action: 'Pan Timeline / Canvas' },
      { keys: 'F3', action: 'Toggle MixConsole' },
      { keys: 'E', action: 'Toggle FX / Channel Strip' },
      { keys: 'Enter', action: 'Open Key Editor for Clip' },
    ],
  },
  {
    title: 'Tracks & Editing',
    items: [
      { keys: 'J', action: 'Toggle Snap to Grid' },
      { keys: 'Q', action: 'Quantize Notes' },
      { keys: 'Alt+H', action: 'Humanize Clip / Notes' },
      { keys: 'Alt+L', action: 'Legato Clip / Notes' },
      { keys: 'Alt+U', action: 'Strum Chords' },
      { keys: 'Alt+X', action: 'Split at Playhead' },
      { keys: 'M / S', action: 'Track Mute / Solo' },
      { keys: 'Shift+S / Alt+Click S', action: 'Exclusive Solo Track' },
      { keys: 'Swipe M / S / R', action: 'Multi-Track Mute / Solo / Arm' },
      { keys: 'Alt+M / Alt+S', action: 'Clear All Mute / Solo' },
      { keys: 'Shift+M / U', action: 'Mute / Unmute Events' },
      { keys: 'Wheel / Shift+Wheel', action: 'Adjust / Fine-Tune Knob & Fader' },
      { keys: 'Ctrl/Alt+Click Knob/Fader', action: 'Reset to Default / 0.0 dB' },
      { keys: 'Drag Sound / FX', action: 'Assign to Track / Create Track / Reorder' },
      { keys: 'Alt+Drag', action: 'Duplicate Clip / Note' },
      { keys: 'Ctrl+Drag', action: 'Bypass Snap' },
      { keys: 'Ctrl+Shift+Drag / ↑↓', action: 'Adjust Note Velocity' },
      { keys: '← / →', action: 'Nudge Selection' },
      { keys: 'Shift+← / →', action: 'Resize Selection End' },
      { keys: '↑ / ↓', action: 'Pitch ±1 / Shift ±12 or Select Track' },
      { keys: 'Ctrl+S / Ctrl+Shift+S', action: 'Save Session / Export .cadence.json' },
      { keys: 'Ctrl+Z / Y', action: 'Undo / Redo' },
      { keys: 'Ctrl+A / C / X / V / D', action: 'Select All / Copy / Cut / Paste / Duplicate' },
      { keys: 'Del / Backspace', action: 'Delete Selected Notes or Clips' },
    ],
  },
];

export const ShortcutsModal: React.FC = () => {
  const shortcutsModalOpen = useDawStore((s) => s.shortcutsModalOpen);
  const setShortcutsModalOpen = useDawStore((s) => s.setShortcutsModalOpen);
  const toolShortcuts = useDawStore((s) => s.toolShortcuts);
  const setToolShortcut = useDawStore((s) => s.setToolShortcut);
  const resetToolShortcuts = useDawStore((s) => s.resetToolShortcuts);
  const setActiveTool = useDawStore((s) => s.setActiveTool);

  const [capturingTool, setCapturingTool] = useState<CubaseTool | null>(null);

  useEffect(() => {
    if (!shortcutsModalOpen) {
      setCapturingTool(null);
      return;
    }

    const onKey = (e: KeyboardEvent) => {
      if (capturingTool) {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Escape') {
          setCapturingTool(null);
          return;
        }
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const nextKey = getNormalizedKeyFromEvent(e);
        if (/^[a-z0-9/.,;[\]-]$/.test(nextKey)) {
          setToolShortcut(capturingTool, nextKey);
          setCapturingTool(null);
        }
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        setShortcutsModalOpen(false);
      }
    };

    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [shortcutsModalOpen, capturingTool, setToolShortcut, setShortcutsModalOpen]);

  if (!shortcutsModalOpen) return null;

  return (
    <div
      onClick={() => setShortcutsModalOpen(false)}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[2px]"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Cubase Key Commands & Mouse Modifiers"
        onClick={(e) => e.stopPropagation()}
        className="w-[760px] max-w-[94vw] max-h-[86vh] rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="h-12 px-4 flex items-center justify-between border-b border-[var(--border-subtle)] shrink-0">
          <div className="flex items-center gap-2.5">
            <Keyboard className="w-4 h-4 text-[var(--accent)] shrink-0" />
            <span className="text-[13.5px] font-semibold text-[var(--text-primary)]">
              Cubase Key Commands &amp; Mouse Modifiers
            </span>
            <span className="hidden sm:inline-flex px-2 py-0.5 rounded-md bg-[var(--accent-soft)] text-[var(--accent)] text-[10.5px] font-mono-tabular">
              F1 / ?
            </span>
          </div>

          <button
            onClick={() => setShortcutsModalOpen(false)}
            aria-label="Close Key Commands"
            className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          <div className="text-[11px] text-[var(--text-muted)]">
            Single-key shortcuts are active whenever QWERTY Musical Typing is off. Click any tool keycap in Tools &amp;
            Tool Box to rebind (conflicts swap automatically). Modifier commands (Ctrl/Alt/Shift, Space, Numpad, Arrows,
            F1–F3) remain active at all times.
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <section className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[11.5px] font-semibold uppercase tracking-wider text-[var(--accent)]">
                  Tools &amp; Tool Box
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    resetToolShortcuts();
                    setCapturingTool(null);
                  }}
                  title="Reset all tool shortcuts to defaults (1-9)"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] text-[10.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset Defaults</span>
                </button>
              </div>

              <div className="divide-y divide-[var(--border-subtle)]">
                {CUBASE_TOOL_ORDER.map((toolId) => {
                  const meta = CUBASE_TOOL_META[toolId];
                  const boundKey = (toolShortcuts[toolId] ?? meta.defaultKey).toUpperCase();
                  const isCapturing = capturingTool === toolId;

                  return (
                    <div
                      key={toolId}
                      className="py-1.5 flex items-center justify-between gap-3 text-[11.5px]"
                    >
                      <button
                        type="button"
                        onClick={() => setActiveTool(toolId)}
                        title={meta.description}
                        className="flex items-center gap-2 text-left text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: meta.color }}
                        />
                        <span>
                          {meta.labelZh} {meta.labelEn}
                        </span>
                      </button>

                      <button
                        type="button"
                        title="Click to rebind shortcut"
                        onClick={() => setCapturingTool(isCapturing ? null : toolId)}
                        className={
                          isCapturing
                            ? 'shrink-0 px-2 py-0.5 rounded border border-[var(--accent)] bg-[var(--accent-soft)] font-mono-tabular text-[10.5px] font-semibold text-[var(--accent)] animate-pulse'
                            : 'shrink-0 min-w-[28px] px-1.5 py-0.5 rounded bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] hover:border-[var(--accent)] font-mono-tabular text-[10.5px] font-medium text-[var(--text-primary)] transition-colors'
                        }
                      >
                        {isCapturing ? 'Press key...' : boundKey}
                      </button>
                    </div>
                  );
                })}

                {STATIC_TOOL_BOX_ITEMS.map((item) => (
                  <div
                    key={item.keys}
                    className="py-1.5 flex items-center justify-between gap-3 text-[11.5px]"
                  >
                    <span className="text-[var(--text-secondary)]">{item.action}</span>
                    <kbd className="shrink-0 px-1.5 py-0.5 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] font-mono-tabular text-[10.5px] font-medium text-[var(--text-primary)]">
                      {item.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </section>

            {SHORTCUT_SECTIONS.map((section) => (
              <section
                key={section.title}
                className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] space-y-2"
              >
                <h3 className="text-[11.5px] font-semibold uppercase tracking-wider text-[var(--accent)]">
                  {section.title}
                </h3>
                <div className="divide-y divide-[var(--border-subtle)]">
                  {section.items.map((item) => (
                    <div
                      key={item.keys}
                      className="py-1.5 flex items-center justify-between gap-3 text-[11.5px]"
                    >
                      <span className="text-[var(--text-secondary)]">{item.action}</span>
                      <kbd className="shrink-0 px-1.5 py-0.5 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] font-mono-tabular text-[10.5px] font-medium text-[var(--text-primary)]">
                        {item.keys}
                      </kbd>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
