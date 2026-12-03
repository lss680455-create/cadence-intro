import type { SoundCategory } from '../types/daw';

export const CADENCE_DND_MIME = 'application/x-cadence-dnd';

export type CadenceDragPayload =
  | {
      kind: 'sound';
      soundId: string;
      name: string;
      category: SoundCategory;
      bank?: number;
      program?: number;
    }
  | {
      kind: 'fx';
      fxTypeId: string;
      name: string;
    }
  | {
      kind: 'fx_chain';
      chainPresetId: string;
      name: string;
      isCustom?: boolean;
    }
  | {
      kind: 'track';
      trackId: string;
    }
  | {
      kind: 'fx_instance';
      busKey: string;
      fxInstanceId: string;
      index: number;
    };

let activeDragPayload: CadenceDragPayload | null = null;

export function setDragPayload(dt: DataTransfer, payload: CadenceDragPayload): void {
  activeDragPayload = payload;
  try {
    dt.setData(CADENCE_DND_MIME, JSON.stringify(payload));
    dt.setData('text/plain', payload.kind);
  } catch {
    // Ignore DataTransfer restrictions in synthetic events
  }
}

export function getActiveDragPayload(): CadenceDragPayload | null {
  return activeDragPayload;
}

export function clearActiveDragPayload(): void {
  activeDragPayload = null;
}

export function getDragPayload(dt: DataTransfer | null | undefined): CadenceDragPayload | null {
  if (dt) {
    try {
      const raw = dt.getData(CADENCE_DND_MIME);
      if (raw) return JSON.parse(raw) as CadenceDragPayload;
    } catch {
      // Fallback to in-memory activeDragPayload
    }
  }
  return activeDragPayload;
}
