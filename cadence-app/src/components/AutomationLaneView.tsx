import React, { useRef } from 'react';
import { Trash2 } from 'lucide-react';
import { nextId } from '../data/demoProject';
import { useDawStore } from '../store/useDawStore';
import type { AutomationCurveType, AutomationLane, AutomationPoint, Project, Track } from '../types/daw';
import { getQuarterBeatsPerBar } from '../utils/musicTheory';
import { StudioSelect } from './ui/StudioSelect';

interface AutomationLaneHeaderProps {
  track: Track;
  height?: number;
}

interface AutomationLaneCanvasProps {
  track: Track;
  barWidth: number;
  totalBars: number;
  timelineRenderWidth: number;
  height?: number;
}

function getLaneOptions(track: Track): Array<{ value: string; label: string; fxInstanceId: string; paramId: string }> {
  const base = [
    { value: 'volume:volume', label: 'Volume', fxInstanceId: 'volume', paramId: 'volume' },
    { value: 'pan:pan', label: 'Pan', fxInstanceId: 'pan', paramId: 'pan' },
    { value: 'sendReverb:sendReverb', label: 'Send Reverb', fxInstanceId: 'sendReverb', paramId: 'sendReverb' },
    { value: 'sendDelay:sendDelay', label: 'Send Delay', fxInstanceId: 'sendDelay', paramId: 'sendDelay' },
    { value: 'fx_filter:cutoff', label: 'Filter Cutoff', fxInstanceId: 'fx_filter', paramId: 'cutoff' },
  ];
  for (const fx of track.fxChain) {
    if (fx.fxTypeId === 'fx_filter') {
      base.push({
        value: `${fx.id}:cutoff`,
        label: `${fx.name} Cutoff`,
        fxInstanceId: fx.id,
        paramId: 'cutoff',
      });
    }
  }
  return base;
}

const EMPTY_LANES: AutomationLane[] = [];

function findTrackLane(
  lanes: AutomationLane[],
  trackId: string,
  preferredKey?: string,
): AutomationLane | undefined {
  const trackLanes = lanes.filter((l) => l.targetType === 'track' && l.targetBusId === trackId);
  if (preferredKey) {
    const exact = trackLanes.find((l) => `${l.fxInstanceId}:${l.paramId}` === preferredKey);
    if (exact) return exact;
  }
  return trackLanes[0];
}

export const AutomationLaneHeader: React.FC<AutomationLaneHeaderProps> = ({ track, height = 56 }) => {
  const lanes = useDawStore((s) => s.project.automationLanes ?? EMPTY_LANES);
  const selectedKey = useDawStore((s) => s.selectedAutomationKeyByTrack[track.id]);
  const setSelectedAutomationKey = useDawStore((s) => s.setSelectedAutomationKey);
  const dispatchCommand = useDawStore((s) => s.dispatchCommand);

  const options = getLaneOptions(track);
  const lane = findTrackLane(lanes, track.id, selectedKey);
  const activeKey = selectedKey ?? (lane ? `${lane.fxInstanceId}:${lane.paramId}` : options[0].value);
  const activeCurve: AutomationCurveType = lane?.points[0]?.curve ?? 'linear';

  const ensureLane = (fxInstanceId: string, paramId: string) => {
    if (track.locked) return;
    const newLane: AutomationLane = {
      id: nextId('auto'),
      targetType: 'track',
      targetBusId: track.id,
      fxInstanceId,
      paramId,
      armed: false,
      bypassed: false,
      points: [
        { id: nextId('apt'), beat: 0, value: 0.72, curve: 'linear' },
        { id: nextId('apt'), beat: 16, value: 0.85, curve: 'linear' },
      ],
    };
    dispatchCommand({ type: 'CREATE_AUTOMATION_LANE', lane: newLane });
  };

  return (
    <div
      style={{ height }}
      className="px-2.5 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/65 flex flex-col justify-between"
    >
      <div className="flex items-center justify-between gap-1">
        <span className="text-[9.5px] font-mono-tabular uppercase tracking-wider text-[var(--accent)]">
          Automation
        </span>
        <div className="flex items-center gap-1">
          {lane && (
            <>
              <button
                type="button"
                disabled={track.locked}
                onClick={() => {
                  if (track.locked) return;
                  const nextCurve: AutomationCurveType =
                    activeCurve === 'linear' ? 'exp' : activeCurve === 'exp' ? 'step' : 'linear';
                  dispatchCommand({
                    type: 'SET_AUTOMATION_POINTS',
                    laneId: lane.id,
                    points: lane.points.map((p) => ({ ...p, curve: nextCurve })),
                  });
                }}
                title="Cycle Curve Interpolation (Linear / Exp / Step)"
                className="px-1 py-0 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-[9px] font-mono-tabular text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"
              >
                {activeCurve}
              </button>
              <button
                type="button"
                disabled={track.locked}
                onClick={() => {
                  if (track.locked) return;
                  dispatchCommand({ type: 'CLEAR_AUTOMATION_LANE', laneId: lane.id });
                }}
                title="Clear Automation Points"
                aria-label="Clear Automation Points"
                className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--diff-del)] disabled:opacity-40"
              >
                <Trash2 className="w-2.5 h-2.5" />
              </button>
            </>
          )}
        </div>
      </div>

      <StudioSelect
        size="xs"
        className="w-full"
        value={activeKey}
        options={options.map((o) => ({ value: o.value, label: o.label }))}
        onChange={(val) => {
          setSelectedAutomationKey(track.id, val);
          const picked = options.find((o) => o.value === val) ?? options[0];
          const existing = lanes.find(
            (l) =>
              l.targetType === 'track' &&
              l.targetBusId === track.id &&
              l.fxInstanceId === picked.fxInstanceId &&
              l.paramId === picked.paramId,
          );
          if (!existing && !track.locked) {
            ensureLane(picked.fxInstanceId, picked.paramId);
          }
        }}
      />
    </div>
  );
};

export const AutomationLaneCanvas: React.FC<AutomationLaneCanvasProps> = ({
  track,
  barWidth,
  totalBars,
  timelineRenderWidth,
  height = 56,
}) => {
  const lanes = useDawStore((s) => s.project.automationLanes ?? EMPTY_LANES);
  const selectedKey = useDawStore((s) => s.selectedAutomationKeyByTrack[track.id]);
  const timeSignature = useDawStore((s) => s.project.meta.timeSignature);
  const dispatchCommand = useDawStore((s) => s.dispatchCommand);
  const dispatchTransientCommand = useDawStore((s) => s.dispatchTransientCommand);
  const commitUndoSnapshot = useDawStore((s) => s.commitUndoSnapshot);

  const svgRef = useRef<SVGSVGElement>(null);
  const beatsPerBar = getQuarterBeatsPerBar(timeSignature);
  const lane = findTrackLane(lanes, track.id, selectedKey);
  const points = (lane?.points ?? []).slice().sort((a, b) => a.beat - b.beat);
  const timelineWidth = totalBars * barWidth;

  const clientToPoint = (clientX: number, clientY: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { beat: 0, value: 0.5 };
    const x = Math.max(0, Math.min(timelineWidth, clientX - rect.left));
    const y = Math.max(4, Math.min(height - 4, clientY - rect.top));
    const beat = Number(((x / barWidth) * beatsPerBar).toFixed(2));
    const value = Number((1 - (y - 4) / Math.max(1, height - 8)).toFixed(3));
    return { beat, value: Math.max(0, Math.min(1, value)) };
  };

  const ensureActiveLane = (initialPoint: AutomationPoint): AutomationLane | null => {
    if (lane) return lane;
    if (track.locked) return null;
    const [fxInstanceId, paramId] = (selectedKey ?? 'volume:volume').split(':');
    const created: AutomationLane = {
      id: nextId('auto'),
      targetType: 'track',
      targetBusId: track.id,
      fxInstanceId: fxInstanceId || 'volume',
      paramId: paramId || 'volume',
      armed: false,
      bypassed: false,
      points: [initialPoint],
    };
    dispatchCommand({ type: 'CREATE_AUTOMATION_LANE', lane: created });
    return created;
  };

  const handleCanvasMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (e.button !== 0 || track.locked) return;
    e.stopPropagation();
    const { beat, value } = clientToPoint(e.clientX, e.clientY);
    const newPt: AutomationPoint = {
      id: nextId('apt'),
      beat,
      value,
      curve: lane?.points[0]?.curve ?? 'linear',
    };
    if (!lane) {
      ensureActiveLane(newPt);
      return;
    }
    dispatchCommand({
      type: 'SET_AUTOMATION_POINTS',
      laneId: lane.id,
      points: [...points, newPt],
    });
  };

  const handlePointMouseDown = (e: React.MouseEvent<SVGCircleElement>, ptId: string) => {
    e.stopPropagation();
    if (!lane || track.locked) return;
    const before: Project = structuredClone(useDawStore.getState().project);
    let moved = false;

    const onMove = (ev: MouseEvent) => {
      moved = true;
      const { beat, value } = clientToPoint(ev.clientX, ev.clientY);
      const updated = points.map((p) => (p.id === ptId ? { ...p, beat, value } : p));
      dispatchTransientCommand({
        type: 'SET_AUTOMATION_POINTS',
        laneId: lane.id,
        points: updated,
      });
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (moved) commitUndoSnapshot(before);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const polylineStr = points
    .map((p) => {
      const x = (p.beat / beatsPerBar) * barWidth;
      const y = 4 + (1 - p.value) * (height - 8);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div
      style={{ height, width: timelineRenderWidth }}
      className="relative border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/25"
    >
      <svg
        ref={svgRef}
        width={timelineRenderWidth}
        height={height}
        onMouseDown={handleCanvasMouseDown}
        className="block cursor-crosshair"
      >
        <line x1={0} y1={height / 2} x2={timelineWidth} y2={height / 2} stroke="var(--grid-line)" strokeDasharray="3 3" />
        {points.length >= 2 && (
          <polyline
            points={polylineStr}
            fill="none"
            stroke={track.color}
            strokeWidth="1.8"
          />
        )}
        {points.map((pt) => {
          const cx = (pt.beat / beatsPerBar) * barWidth;
          const cy = 4 + (1 - pt.value) * (height - 8);
          return (
            <circle
              key={pt.id}
              cx={cx}
              cy={cy}
              r={4}
              fill={track.color}
              stroke="var(--bg-panel)"
              strokeWidth="1.5"
              className="cursor-grab active:cursor-grabbing"
              onMouseDown={(e) => handlePointMouseDown(e, pt.id)}
              onDoubleClick={(e) => {
                e.stopPropagation();
                if (!lane || track.locked) return;
                dispatchCommand({
                  type: 'SET_AUTOMATION_POINTS',
                  laneId: lane.id,
                  points: points.filter((p) => p.id !== pt.id),
                });
              }}
            />
          );
        })}
      </svg>
    </div>
  );
};
