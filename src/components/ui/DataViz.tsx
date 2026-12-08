import React, { useEffect, useState } from 'react';

export function getAvatarHue(name: string): number {
  const s = name || 'Client';
  let acc = 0;
  for (let i = 0; i < s.length; i++) {
    acc += s.charCodeAt(i);
  }
  return (acc * 7) % 360;
}

export function getInitials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('') || 'IG'
  );
}

export const ClientAvatar: React.FC<{ name: string; className?: string }> = ({
  name,
  className = '',
}) => {
  const hue = getAvatarHue(name);
  return (
    <i
      aria-hidden="true"
      className={`ig-av not-italic shrink-0 ${className}`}
      style={{ '--hu': hue } as React.CSSProperties}
    >
      {getInitials(name)}
    </i>
  );
};

export interface DonutSegment {
  label: string;
  value: number;
  displayValue: string;
  color: string;
}

export const DonutChart: React.FC<{
  segments: DonutSegment[];
  emptyText?: string;
}> = ({ segments, emptyText = 'No data available yet.' }) => {
  const prefersReduced =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  const [mounted, setMounted] = useState(prefersReduced);

  useEffect(() => {
    if (prefersReduced) {
      setMounted(true);
      return;
    }
    const raf = window.requestAnimationFrame(() => setMounted(true));
    return () => window.cancelAnimationFrame(raf);
  }, [prefersReduced]);

  const total = segments.reduce((sum, s) => sum + s.value, 0);
  if (total <= 0 || segments.length === 0) {
    return <p className="text-xs text-[var(--mute)] py-10 text-center">{emptyText}</p>;
  }

  let offset = 0;
  const gap = segments.length > 1 ? 1.2 : 0;

  return (
    <div className="flex flex-col min-[420px]:flex-row items-center gap-5 sm:gap-6 flex-wrap">
      <svg
        className="w-[140px] h-[140px] sm:w-[150px] sm:h-[150px] -rotate-90 shrink-0"
        viewBox="0 0 40 40"
        aria-hidden="true"
      >
        <circle
          cx="20"
          cy="20"
          r="15.9"
          fill="none"
          strokeWidth="4.4"
          stroke="var(--c2)"
        />
        {segments.map((seg) => {
          const pct = (seg.value / total) * 100;
          const dashWidth = mounted ? Math.max(pct - gap, 0.5) : 0;
          const el = (
            <circle
              key={seg.label}
              cx="20"
              cy="20"
              r="15.9"
              fill="none"
              strokeWidth="4.4"
              pathLength={100}
              stroke={seg.color}
              strokeDasharray={`${dashWidth} ${100 - dashWidth}`}
              strokeDashoffset={-offset}
              className="transition-all duration-700 ease-out"
            />
          );
          offset += pct;
          return el;
        })}
      </svg>

      <div className="grid gap-2.5 w-full min-[420px]:w-auto flex-1 min-w-0">
        {segments.map((seg) => (
          <div key={seg.label} className="flex items-center gap-2.5 text-[13px] text-[var(--mute)]">
            <i
              className="w-[9px] h-[9px] rounded-full shrink-0"
              style={{ backgroundColor: seg.color }}
            />
            <span className="truncate">{seg.label}</span>
            <b className="ml-auto pl-3 font-medium text-[var(--ink)] font-inter-num whitespace-nowrap">
              {seg.displayValue}
            </b>
          </div>
        ))}
      </div>
    </div>
  );
};

