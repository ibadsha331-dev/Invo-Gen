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

    // Safety fallback so content never remains hidden if observer does not fire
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
        <p className="text-[11px] font-medium text-[#416F8D] dark:text-[#83B8D8]">{label}</p>
      )}
      <div className="h-1 w-full rounded-full bg-[#E8ECE8] dark:bg-[#17212C] overflow-hidden">
        <div className="h-full w-2/5 rounded-full bg-[#5489AA] dark:bg-[#83B8D8] animate-pulse" />
      </div>
    </div>
  );
};

export const DashboardSkeleton: React.FC = () => (
  <div className="space-y-6 animate-pulse" aria-label="Refreshing overview">
    {/* Header skeleton */}
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="space-y-2">
        <div className="h-7 w-32 rounded-md bg-[#E8ECE8] dark:bg-[#17212C]" />
        <div className="h-3 w-48 rounded bg-[#E8ECE8] dark:bg-[#17212C]" />
      </div>
      <div className="flex items-center gap-2">
        <div className="h-8 w-24 rounded-md bg-[#E8ECE8] dark:bg-[#17212C]" />
        <div className="h-8 w-24 rounded-md bg-[#E8ECE8] dark:bg-[#17212C]" />
        <div className="h-8 w-28 rounded-md bg-[#E8ECE8] dark:bg-[#17212C]" />
      </div>
    </div>

    {/* Box 1: Financial Overview */}
    <div className="bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-xl p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div className="h-4 w-36 rounded bg-[#E8ECE8] dark:bg-[#17212C]" />
        <div className="h-5 w-20 rounded bg-[#E8ECE8] dark:bg-[#17212C]" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="p-4 rounded-lg border border-[#C9D1CA] dark:border-[#293440] bg-[#F5F6F3]/60 dark:bg-[#0D1218] space-y-2.5"
          >
            <div className="h-3 w-20 rounded bg-[#E8ECE8] dark:bg-[#17212C]" />
            <div className="h-6 w-28 rounded bg-[#E8ECE8] dark:bg-[#17212C]" />
          </div>
        ))}
      </div>
    </div>

    {/* Box 2 & 3: Recent Invoices + Recent Payments */}
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {Array.from({ length: 2 }).map((_, boxIdx) => (
        <div
          key={boxIdx}
          className="bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div className="h-4 w-32 rounded bg-[#E8ECE8] dark:bg-[#17212C]" />
            <div className="h-3 w-14 rounded bg-[#E8ECE8] dark:bg-[#17212C]" />
          </div>
          <div className="space-y-3">
            {Array.from({ length: 5 }).map((_, rowIdx) => (
              <div key={rowIdx} className="h-8 rounded bg-[#E8ECE8]/80 dark:bg-[#17212C]" />
            ))}
          </div>
        </div>
      ))}
    </div>

    {/* Box 4 & 5: Active Projects + Recent Activity */}
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {Array.from({ length: 2 }).map((_, boxIdx) => (
        <div
          key={boxIdx}
          className="bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div className="h-4 w-32 rounded bg-[#E8ECE8] dark:bg-[#17212C]" />
            <div className="h-3 w-14 rounded bg-[#E8ECE8] dark:bg-[#17212C]" />
          </div>
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, rowIdx) => (
              <div key={rowIdx} className="h-9 rounded bg-[#E8ECE8]/80 dark:bg-[#17212C]" />
            ))}
          </div>
        </div>
      ))}
    </div>
  </div>
);
