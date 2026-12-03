import type { CubaseTool } from '../types/daw';

export interface CubaseToolMeta {
  id: CubaseTool;
  defaultKey: string;
  labelZh: string;
  labelEn: string;
  color: string;
  description: string;
}

export const CUBASE_TOOL_ORDER: readonly CubaseTool[] = [
  'select',
  'range',
  'split',
  'glue',
  'erase',
  'zoom',
  'mute',
  'draw',
  'line',
] as const;

export const CUBASE_TOOL_META: Record<CubaseTool, CubaseToolMeta> = {
  select: {
    id: 'select',
    defaultKey: '1',
    labelZh: '选择',
    labelEn: 'Select',
    color: '#60a5fa',
    description: 'Object selection, marquee, move, resize & Alt-drag duplicate',
  },
  range: {
    id: 'range',
    defaultKey: '2',
    labelZh: '范围',
    labelEn: 'Range',
    color: '#38bdf8',
    description: 'Select time range across bars or beats',
  },
  split: {
    id: 'split',
    defaultKey: '3',
    labelZh: '剪刀',
    labelEn: 'Split',
    color: '#f59e0b',
    description: 'Split clip at bar or note at beat',
  },
  glue: {
    id: 'glue',
    defaultKey: '4',
    labelZh: '胶水',
    labelEn: 'Glue',
    color: '#34d399',
    description: 'Glue adjacent clips or same-pitch notes',
  },
  erase: {
    id: 'erase',
    defaultKey: '5',
    labelZh: '橡皮',
    labelEn: 'Erase',
    color: '#f87171',
    description: 'Click or sweep to delete clips or notes',
  },
  zoom: {
    id: 'zoom',
    defaultKey: '6',
    labelZh: '缩放',
    labelEn: 'Zoom',
    color: '#a78bfa',
    description: 'Click to zoom in horizontally (Alt+Click to zoom out)',
  },
  mute: {
    id: 'mute',
    defaultKey: '7',
    labelZh: '静音',
    labelEn: 'Mute',
    color: '#fb923c',
    description: 'Click or sweep to toggle clip or note mute state',
  },
  draw: {
    id: 'draw',
    defaultKey: '8',
    labelZh: '画笔',
    labelEn: 'Draw',
    color: '#2dd4bf',
    description: 'Paint new clips or MIDI notes with length',
  },
  line: {
    id: 'line',
    defaultKey: '9',
    labelZh: '直线',
    labelEn: 'Line',
    color: '#f472b6',
    description: 'Draw linear velocity or CC ramps in Key Editor lane',
  },
};

export const DEFAULT_TOOL_SHORTCUTS: Record<CubaseTool, string> = {
  select: '1',
  range: '2',
  split: '3',
  glue: '4',
  erase: '5',
  zoom: '6',
  mute: '7',
  draw: '8',
  line: '9',
};

const STORAGE_KEY = 'cadence.toolShortcuts.v1';

export function loadToolShortcuts(): Record<CubaseTool, string> {
  if (typeof window === 'undefined') return { ...DEFAULT_TOOL_SHORTCUTS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_TOOL_SHORTCUTS };
    const parsed = JSON.parse(raw) as Partial<Record<CubaseTool, string>>;
    const merged: Record<CubaseTool, string> = { ...DEFAULT_TOOL_SHORTCUTS };
    const used = new Set<string>();
    for (const id of CUBASE_TOOL_ORDER) {
      const candidate = typeof parsed[id] === 'string' ? parsed[id]!.trim().toLowerCase() : '';
      if (candidate && candidate.length === 1 && !used.has(candidate)) {
        merged[id] = candidate;
        used.add(candidate);
      } else {
        used.add(merged[id]);
      }
    }
    return merged;
  } catch {
    return { ...DEFAULT_TOOL_SHORTCUTS };
  }
}

export function saveToolShortcuts(map: Record<CubaseTool, string>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Resolves a normalized single-character key (e.g. '1'..'9', 'a'..'z', '/', ',')
 * using `e.code` as an IME-safe fallback when Windows Chinese IME emits 'Process'.
 */
export function getNormalizedKeyFromEvent(e: KeyboardEvent): string {
  const code = e.code || '';
  if (/^Digit[0-9]$/.test(code)) {
    return code.slice(5);
  }
  if (/^Numpad[0-9]$/.test(code)) {
    return code.slice(6);
  }
  if (/^Key[A-Z]$/.test(code)) {
    return code.slice(3).toLowerCase();
  }
  if (code === 'Slash') return '/';
  if (code === 'Comma') return ',';
  if (code === 'BracketLeft') return '[';
  if (code === 'BracketRight') return ']';
  if (code === 'Period') return '.';
  if (code === 'Semicolon') return ';';
  if (code === 'Minus') return '-';
  if (code === 'Equal') return '=';
  return (e.key || '').toLowerCase();
}
