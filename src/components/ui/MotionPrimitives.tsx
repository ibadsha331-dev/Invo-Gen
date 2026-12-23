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
  <div className="space-y-6 animate-pulse" aria-label="Refreshing overview">
    {/* Header skeleton */}
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="space-y-2">
        <div className="h-8 w-40 rounded-[8px] bg-[var(--c2)]" />
        <div className="h-3.5 w-52 rounded-[6px] bg-[var(--c2)]" />
      </div>
      <div className="h-[38px] w-36 rounded-[10px] bg-[var(--c2)]" />
    </div>

    {/* Top overview strip */}
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
      <div className="xl:col-span-8 ig-card p-6 h-44" />
      <div className="xl:col-span-4 ig-card p-6 h-44" />
    </div>

    {/* Middle row: Chart + Summary */}
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <div className="lg:col-span-8 ig-card p-6 h-72" />
      <div className="lg:col-span-4 ig-card p-6 h-72" />
    </div>

    {/* Bottom row: Recent invoices + Recent payments */}
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <div className="lg:col-span-8 ig-card p-6 h-64" />
      <div className="lg:col-span-4 ig-card p-6 h-64" />
    </div>
  </div>
);

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const AnimatedNumber: React.FC<{
  value: number;
  format?: (val: number) => string;
  durationMs?: number;
  className?: string;
}> = ({ value, format, durationMs = 720, className = '' }) => {
  const safeTarget = Number.isFinite(value) ? value : 0;
  const clampedDuration = Math.min(900, Math.max(600, durationMs));
  const [displayValue, setDisplayValue] = useState<number>(() =>
    prefersReducedMotion() ? safeTarget : 0
  );
  const currentRef = useRef<number>(prefersReducedMotion() ? safeTarget : 0);
  const prevTargetRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (prevTargetRef.current === safeTarget) return;
    prevTargetRef.current = safeTarget;

    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (prefersReducedMotion()) {
      currentRef.current = safeTarget;
      setDisplayValue(safeTarget);
      return;
    }

    const startValue = currentRef.current;
    const delta = safeTarget - startValue;
    if (Math.abs(delta) < 0.0001) {
      currentRef.current = safeTarget;
      setDisplayValue(safeTarget);
      return;
    }

    const startTime = performance.now();
    const tick = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, Math.max(0, elapsed / clampedDuration));
      // Ease-out cubic: brisk start, calm settle on final financial figure
      const eased = 1 - Math.pow(1 - t, 3);
      const next = t >= 1 ? safeTarget : startValue + delta * eased;
      currentRef.current = next;
      setDisplayValue(next);
      if (t < 1) {
        rafRef.current = window.requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };

    rafRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [safeTarget, clampedDuration]);

  const text = format
    ? format(displayValue)
    : Math.round(displayValue).toLocaleString('en-US');

  return <span className={`font-inter-num tabular-nums ${className}`}>{text}</span>;
};
