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
        <p className="text-[11px] font-medium text-[#2B82C9] dark:text-[#6FB7EE]">{label}</p>
      )}
      <div className="h-1 w-full rounded-full bg-[#EEF2F6] dark:bg-[#16202C] overflow-hidden">
        <div className="h-full w-2/5 rounded-full bg-[#2B82C9] dark:bg-[#3B96DF] animate-pulse" />
      </div>
    </div>
  );
};

export const DashboardSkeleton: React.FC = () => (
  <div className="space-y-6 animate-pulse" aria-label="Refreshing overview">
    {/* Header skeleton */}
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="space-y-2">
        <div className="h-7 w-36 rounded-md bg-[#EEF2F6] dark:bg-[#16202C]" />
        <div className="h-3.5 w-48 rounded bg-[#EEF2F6] dark:bg-[#16202C]" />
      </div>
      <div className="h-9 w-32 rounded-lg bg-[#EEF2F6] dark:bg-[#16202C]" />
    </div>

    {/* KPI Strip */}
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {Array.from({ length: 4 }).map((_, i) => (
        <div
          key={i}
          className="p-5 rounded-xl border border-[#E5EAF0] dark:border-[#1F2A37] bg-white dark:bg-[#111923] space-y-3"
        >
          <div className="h-3 w-20 rounded bg-[#EEF2F6] dark:bg-[#16202C]" />
          <div className="h-7 w-24 rounded bg-[#EEF2F6] dark:bg-[#16202C]" />
          <div className="h-3 w-16 rounded bg-[#EEF2F6] dark:bg-[#16202C]" />
        </div>
      ))}
    </div>

    {/* Middle row: Chart + Quick actions */}
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-8 bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl p-6 h-60" />
      <div className="lg:col-span-4 bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl p-6 h-60" />
    </div>

    {/* Bottom row: Recent invoices + Recent payments */}
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-8 bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl p-6 h-64" />
      <div className="lg:col-span-4 bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl p-6 h-64" />
    </div>
  </div>
);
