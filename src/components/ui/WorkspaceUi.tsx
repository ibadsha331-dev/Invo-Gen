import React from 'react';

export const PageHeader: React.FC<{
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}> = ({ title, subtitle, actions }) => (
  <div className="flex flex-wrap items-end justify-between gap-4">
    <div className="min-w-0">
      <h1 className="ig-page-title">{title}</h1>
      {subtitle && <p className="ig-page-subtitle">{subtitle}</p>}
    </div>
    {actions && (
      <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
        {actions}
      </div>
    )}
  </div>
);

export const SectionHeader: React.FC<{
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}> = ({ title, subtitle, action }) => (
  <div className="flex flex-wrap items-center justify-between gap-3">
    <div className="min-w-0">
      <h2 className="ig-section-title">{title}</h2>
      {subtitle && <p className="text-[12px] text-[var(--mute)] mt-0.5">{subtitle}</p>}
    </div>
    {action}
  </div>
);

export function FilterSegment<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
}) {
  return (
    <div
      className="inline-flex items-center gap-0.5 p-0.5 rounded-[8px] bg-[var(--c2)] border border-[var(--line)] overflow-x-auto max-w-full"
      role="group"
      aria-label={ariaLabel}
    >
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.id)}
            className={`px-2.5 h-[30px] text-[12px] rounded-[6px] whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              active
                ? 'bg-[var(--card)] text-[var(--ink)] font-medium border border-[var(--line)]'
                : 'text-[var(--mute)] hover:text-[var(--ink)] border border-transparent'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
