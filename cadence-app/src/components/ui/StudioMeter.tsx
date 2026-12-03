import React, { useEffect, useRef, useState } from 'react';

interface StudioMeterProps {
  left: number; // 0..1
  right?: number; // 0..1
  orientation?: 'vertical' | 'horizontal';
  height?: number;
  width?: number;
  showClip?: boolean;
}

const PEAK_HOLD_MS = 1100;

export const StudioMeter: React.FC<StudioMeterProps> = ({
  left,
  right,
  orientation = 'vertical',
  height = 112,
  width = 56,
  showClip = true,
}) => {
  const channels = right !== undefined ? [left, right] : [left];
  const peakRef = useRef<{ values: [number, number]; times: [number, number] }>({
    values: [0, 0],
    times: [0, 0],
  });
  const [latchedClip, setLatchedClip] = useState<[boolean, boolean]>([false, false]);
  const [, setDecayTick] = useState(0);

  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const hasActivePeak = channels.some((lvl, idx) => {
    const clamped = Math.max(0, Math.min(1, lvl));
    return clamped > 0.01 || peakRef.current.values[idx] > 0.01;
  });

  if (orientation === 'vertical') {
    channels.forEach((lvl, idx) => {
      const clamped = Math.max(0, Math.min(1, lvl));
      if (clamped >= peakRef.current.values[idx]) {
        peakRef.current.values[idx] = clamped;
        peakRef.current.times[idx] = now;
      } else if (now - peakRef.current.times[idx] > PEAK_HOLD_MS) {
        peakRef.current.values[idx] = Math.max(clamped, peakRef.current.values[idx] * 0.88);
      }
    });
  }

  useEffect(() => {
    if (orientation !== 'vertical') return;
    const clip0 = Math.max(0, Math.min(1, left)) >= 0.96;
    const clip1 = right !== undefined && Math.max(0, Math.min(1, right)) >= 0.96;
    if ((clip0 && !latchedClip[0]) || (clip1 && !latchedClip[1])) {
      setLatchedClip(([a, b]) => [a || clip0, b || clip1]);
    }
  }, [left, right, orientation, latchedClip]);

  useEffect(() => {
    if (orientation !== 'vertical' || !hasActivePeak) return;
    const timer = window.setInterval(() => {
      const t = typeof performance !== 'undefined' ? performance.now() : Date.now();
      let changed = false;
      for (let i = 0; i < 2; i += 1) {
        if (peakRef.current.values[i] > 0.01 && t - peakRef.current.times[i] > PEAK_HOLD_MS) {
          peakRef.current.values[i] =
            peakRef.current.values[i] < 0.025 ? 0 : peakRef.current.values[i] * 0.85;
          changed = true;
        }
      }
      if (changed) setDecayTick((v) => (v + 1) % 10000);
    }, 90);
    return () => window.clearInterval(timer);
  }, [orientation, hasActivePeak]);

  if (orientation === 'horizontal') {
    return (
      <div className="flex flex-col gap-[2px]" style={{ width }}>
        {channels.map((lvl, idx) => {
          const pct = Math.max(0, Math.min(100, Math.round(lvl * 100)));
          return (
            <div
              key={idx}
              className="h-[3px] w-full rounded-full overflow-hidden relative"
              style={{ backgroundColor: 'var(--meter-bg)' }}
            >
              <div
                className="h-full transition-all duration-75 rounded-full"
                style={{
                  width: `${pct}%`,
                  background:
                    'linear-gradient(90deg, var(--meter-green) 0%, var(--meter-green) 70%, var(--meter-amber) 88%, var(--meter-red) 100%)',
                }}
              />
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div
      onClick={(e) => {
        if (latchedClip[0] || latchedClip[1]) {
          e.stopPropagation();
          setLatchedClip([false, false]);
        }
      }}
      title={
        latchedClip[0] || latchedClip[1]
          ? 'Clip detected — click to reset peak/clip indicator'
          : 'Stereo peak meter with peak-hold'
      }
      className="flex items-stretch gap-[3px] cursor-pointer"
      style={{ height }}
    >
      {channels.map((lvl, idx) => {
        const clamped = Math.max(0, Math.min(1, lvl));
        const peakVal = Math.max(clamped, peakRef.current.values[idx] ?? 0);
        const isClipping = latchedClip[idx] || clamped >= 0.96;
        return (
          <div key={idx} className="flex flex-col items-center gap-0.5">
            {showClip && (
              <div
                className="w-2 h-1 rounded-[1px] shrink-0 transition-colors"
                style={{
                  backgroundColor: isClipping ? 'var(--meter-red)' : 'var(--meter-bg)',
                  boxShadow: isClipping ? '0 0 4px var(--meter-red)' : undefined,
                }}
              />
            )}
            <div
              className="w-2 flex-1 rounded-[2px] overflow-hidden relative border border-[var(--border-subtle)]"
              style={{ backgroundColor: 'var(--meter-bg)' }}
            >
              <div
                className="absolute bottom-0 left-0 right-0 transition-all duration-75"
                style={{
                  height: `${Math.round(clamped * 100)}%`,
                  background:
                    'linear-gradient(0deg, var(--meter-green) 0%, var(--meter-green) 72%, var(--meter-amber) 88%, var(--meter-red) 100%)',
                }}
              />
              {peakVal > 0.02 && (
                <div
                  className="absolute left-0 right-0 h-[1.5px] pointer-events-none"
                  style={{
                    bottom: `calc(${Math.min(99, Math.round(peakVal * 100))}% - 1px)`,
                    backgroundColor:
                      peakVal >= 0.94
                        ? 'var(--meter-red)'
                        : peakVal >= 0.8
                          ? 'var(--meter-amber)'
                          : 'var(--text-primary)',
                  }}
                />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
