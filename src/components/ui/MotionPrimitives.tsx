import React, { useEffect, useRef, useState } from 'react';

export const Reveal: React.FC<{
  children: React.ReactNode;
  className?: string;
  delayMs?: number;
}> = ({ children, className = '', delayMs = 0 }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true;
    return typeof IntersectionObserver === 'undefined';
  });

  useEffect(() => {
    if (visible) return;
    const node = ref.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true);
            observer.disconnect();
            break;
          }
        }
      },
      { threshold: 0.06, rootMargin: '0px 0px -24px 0px' }
    );

    observer.observe(node);

    const fallbackTimer = window.setTimeout(() => {
      setVisible(true);
      observer.disconnect();
    }, 650);

    return () => {
      observer.disconnect();
      window.clearTimeout(fallbackTimer);
    };
  }, [visible]);

  return (
    <div
      ref={ref}
      style={delayMs > 0 ? { transitionDelay: `${delayMs}ms` } : undefined}
      className={`reveal-base ${visible ? 'reveal-visible' : ''} ${className}`}
    >
      {children}
    </div>
  );
};

export const InlineSpinner: React.FC<{ className?: string }> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg
    className={`animate-spin ${className}`}
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
  >
    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
    <path
      className="opacity-90"
      fill="currentColor"
      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
    />
  </svg>
);

export const SubtleProgressBar: React.FC<{ active: boolean; label?: string }> = ({
  active,
  label,
}) => {
  if (!active) return null;
  return (
    <div className="space-y-1" role="status" aria-live="polite">
      {label && (
        <p className="text-[11px] font-medium text-[var(--pri)]">{label}</p>
      )}
      <div className="h-1 w-full rounded-full bg-[var(--c2)] overflow-hidden">
        <div className="h-full w-2/5 rounded-full bg-[var(--pri)] animate-pulse" />
      </div>
    </div>
  );
};

export const DashboardSkeleton: React.FC = () => (
  <div className="space-y-4 animate-pulse" aria-label="Refreshing overview">
    {/* Header skeleton */}
    <div className="flex flex-wrap items-end justify-between gap-4 mb-2">
      <div className="space-y-2">
        <div className="h-9 w-40 rounded-[12px] bg-[var(--c2)]" />
        <div className="h-3.5 w-48 rounded-[10px] bg-[var(--c2)]" />
      </div>
      <div className="h-10 w-36 rounded-full bg-[var(--c2)]" />
    </div>

    {/* KPI Strip */}
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="ig-card p-[22px] space-y-3">
          <div className="h-3 w-20 rounded bg-[var(--c2)]" />
          <div className="h-8 w-28 rounded bg-[var(--c2)]" />
          <div className="h-3 w-16 rounded bg-[var(--c2)]" />
        </div>
      ))}
    </div>

    {/* Middle row: Chart + Quick actions */}
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
      <div className="lg:col-span-8 ig-card p-[22px] h-72" />
      <div className="lg:col-span-4 ig-card p-[22px] h-72" />
    </div>

    {/* Bottom row: Recent invoices + Recent payments */}
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
      <div className="lg:col-span-8 ig-card p-[22px] h-64" />
      <div className="lg:col-span-4 ig-card p-[22px] h-64" />
    </div>
  </div>
);

export const AnimatedNumber: React.FC<{
  value: number;
  format?: (val: number) => string;
  durationMs?: number;
  className?: string;
}> = ({ value, format, durationMs = 950, className = '' }) => {
  const safeTarget = Number.isFinite(value) ? value : 0;
  const prefersReduced =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  const [displayValue, setDisplayValue] = useState<number>(() =>
    prefersReduced ? safeTarget : 0
  );
  const currentRef = useRef<number>(prefersReduced ? safeTarget : 0);
  const targetRef = useRef<number | null>(null);
  const durationRef = useRef<number>(durationMs);
  durationRef.current = durationMs;

  useEffect(() => {
    if (prefersReduced) {
      currentRef.current = safeTarget;
      targetRef.current = safeTarget;
      setDisplayValue(safeTarget);
      return;
    }

    if (
      targetRef.current !== null &&
      Math.abs(targetRef.current - safeTarget) < 0.0001
    ) {
      return;
    }

    const from = targetRef.current === null ? 0 : currentRef.current;
    targetRef.current = safeTarget;

    if (Math.abs(from - safeTarget) < 0.0001) {
      currentRef.current = safeTarget;
      setDisplayValue(safeTarget);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();
    const activeDuration = Math.max(250, durationRef.current);

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / activeDuration);
      const eased = 1 - Math.pow(1 - progress, 4);
      const next = from + (safeTarget - from) * eased;
      currentRef.current = next;
      setDisplayValue(next);
      if (progress < 1) {
        rafId = window.requestAnimationFrame(step);
      } else {
        currentRef.current = safeTarget;
        setDisplayValue(safeTarget);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [safeTarget, prefersReduced]);

  const text = format
    ? format(displayValue)
    : Math.round(displayValue).toLocaleString('en-US');

  return <span className={`font-inter-num tabular-nums ${className}`}>{text}</span>;
};

