import React, { useId, useMemo, useState } from 'react';
import { Area, AreaChart, ResponsiveContainer } from 'recharts';
import { formatMoney } from '../../lib/currencies';
import { isQuoteDocument } from '../../lib/finance';
import { useIsDarkTheme } from '../../lib/useIsDarkTheme';
import type { CurrencyCode, Invoice, Payment } from '../../types/models';

export const Sparkline: React.FC<{
  data: number[];
  color?: string;
  height?: number;
  className?: string;
}> = ({ data, color = '#4869B2', height = 34, className = '' }) => {
  const gradId = useId();
  const points = useMemo(
    () => (data.length >= 2 ? data : [0, ...data, 0]).map((v, i) => ({ i, v: Math.max(0, v) })),
    [data]
  );

  return (
    <div className={`w-full min-w-[68px] ${className}`} style={{ height }} aria-hidden="true">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 3, right: 1, bottom: 2, left: 1 }}>
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.28} />
              <stop offset="100%" stopColor={color} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <Area
            type="monotone"
            dataKey="v"
            stroke={color}
            strokeWidth={1.75}
            fill={`url(#${gradId})`}
            dot={false}
            isAnimationActive={true}
            animationDuration={550}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
};

interface HeatmapCell {
  iso: string;
  date: Date;
  count: number;
  invoicesCount: number;
  paymentsCount: number;
  amount: number;
  level: 0 | 1 | 2 | 3 | 4;
}

const HEATMAP_COLORS_LIGHT = ['#E8EDF3', '#D4DFEF', '#9EB3DC', '#6C8AC6', '#4869B2'];
const HEATMAP_COLORS_DARK = ['#1E2532', '#26324A', '#344A75', '#4869B2', '#85A2DF'];

function toIsoKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const ActivityHeatmap: React.FC<{
  invoices: Invoice[];
  payments: Payment[];
  currency: CurrencyCode;
  weeks?: number;
}> = ({ invoices, payments, currency, weeks = 16 }) => {
  const [hovered, setHovered] = useState<HeatmapCell | null>(null);
  const isDark = useIsDarkTheme();
  const palette = isDark ? HEATMAP_COLORS_DARK : HEATMAP_COLORS_LIGHT;

  const { grid, monthLabels, totalEvents } = useMemo(() => {
    const dayMap = new Map<
      string,
      { invoicesCount: number; paymentsCount: number; amount: number }
    >();

    for (const inv of invoices) {
      if (isQuoteDocument(inv) || !inv.issueDate) continue;
      const key = inv.issueDate.slice(0, 10);
      const entry = dayMap.get(key) ?? { invoicesCount: 0, paymentsCount: 0, amount: 0 };
      entry.invoicesCount += 1;
      if (inv.currency === currency) {
        entry.amount += inv.grandTotal || 0;
      }
      dayMap.set(key, entry);
    }

    for (const pay of payments) {
      if (!pay.paymentDate) continue;
      const key = pay.paymentDate.slice(0, 10);
      const entry = dayMap.get(key) ?? { invoicesCount: 0, paymentsCount: 0, amount: 0 };
      entry.paymentsCount += 1;
      if (pay.currency === currency) {
        entry.amount += pay.amount || 0;
      }
      dayMap.set(key, entry);
    }

    // Anchor end date to today or latest activity date if future-dated demo data exists
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const allDates = Array.from(dayMap.keys()).sort();
    const latestDataIso = allDates[allDates.length - 1];
    let anchor = today;
    if (latestDataIso) {
      const latest = new Date(`${latestDataIso}T00:00:00`);
      if (!Number.isNaN(latest.getTime()) && latest > today) {
        anchor = latest;
      }
    }

    // Align end to Saturday (end of week row)
    const end = new Date(anchor);
    const dayOfWeek = end.getDay();
    end.setDate(end.getDate() + (6 - dayOfWeek));

    const totalDays = weeks * 7;
    const start = new Date(end);
    start.setDate(start.getDate() - totalDays + 1);

    let maxActivity = 0;
    const rawCells: Omit<HeatmapCell, 'level'>[] = [];
    let eventsSum = 0;

    for (let i = 0; i < totalDays; i++) {
      const dt = new Date(start);
      dt.setDate(start.getDate() + i);
      const iso = toIsoKey(dt);
      const hit = dayMap.get(iso);
      const invoicesCount = hit?.invoicesCount ?? 0;
      const paymentsCount = hit?.paymentsCount ?? 0;
      const count = invoicesCount + paymentsCount;
      const amount = hit?.amount ?? 0;
      eventsSum += count;
      if (count > maxActivity) maxActivity = count;
      rawCells.push({
        iso,
        date: dt,
        count,
        invoicesCount,
        paymentsCount,
        amount,
      });
    }

    const columns: HeatmapCell[][] = [];
    const labels: { col: number; label: string }[] = [];
    let lastMonth = -1;

    for (let w = 0; w < weeks; w++) {
      const colCells: HeatmapCell[] = [];
      for (let r = 0; r < 7; r++) {
        const raw = rawCells[w * 7 + r];
        let level: 0 | 1 | 2 | 3 | 4 = 0;
        if (raw.count > 0 && maxActivity > 0) {
          const ratio = raw.count / maxActivity;
          if (ratio >= 0.75 || raw.count >= 4) level = 4;
          else if (ratio >= 0.5 || raw.count === 3) level = 3;
          else if (ratio >= 0.25 || raw.count === 2) level = 2;
          else level = 1;
        }
        colCells.push({ ...raw, level });
      }
      const firstOfWeek = colCells[0].date;
      if (firstOfWeek.getMonth() !== lastMonth) {
        lastMonth = firstOfWeek.getMonth();
        labels.push({
          col: w,
          label: firstOfWeek.toLocaleDateString('en-US', { month: 'short' }),
        });
      }
      columns.push(colCells);
    }

    return { grid: columns, monthLabels: labels, totalEvents: eventsSum };
  }, [invoices, payments, currency, weeks]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--mute)]">
        <span className="font-inter-num">
          {totalEvents} {totalEvents === 1 ? 'billing event' : 'billing events'} in last {weeks} weeks
        </span>
        <div className="flex items-center gap-1.5">
          <span className="text-[11px]">Less</span>
          {palette.map((c, idx) => (
            <span
              key={idx}
              className="w-3 h-3 rounded-[3px] border border-black/5 dark:border-white/5"
              style={{ backgroundColor: c }}
            />
          ))}
          <span className="text-[11px]">More</span>
        </div>
      </div>

      <div className="overflow-x-auto pb-1">
        <div className="inline-flex flex-col gap-1.5 min-w-full">
          {/* Month labels */}
          <div className="flex gap-[5px] pl-8">
            {grid.map((_, colIdx) => {
              const lbl = monthLabels.find((m) => m.col === colIdx);
              return (
                <div
                  key={colIdx}
                  className="w-[14px] sm:w-[16px] lg:flex-1 text-[10.5px] font-medium text-[var(--mute)] whitespace-nowrap overflow-visible"
                >
                  {lbl?.label || ''}
                </div>
              );
            })}
          </div>

          {/* Grid rows (Mon / Wed / Fri labels on left) */}
          <div className="flex gap-2">
            <div className="flex flex-col justify-between py-[1px] w-6 shrink-0 text-[10px] text-[var(--mute)]">
              <span className="h-[14px] leading-[14px]">S</span>
              <span className="h-[14px] leading-[14px]">T</span>
              <span className="h-[14px] leading-[14px]">T</span>
              <span className="h-[14px] leading-[14px]">S</span>
            </div>
            <div className="flex gap-[5px] flex-1">
              {grid.map((col, colIdx) => (
                <div key={colIdx} className="flex flex-col gap-[5px] lg:flex-1">
                  {col.map((cell) => {
                    const isActive = hovered?.iso === cell.iso;
                    return (
                      <button
                        key={cell.iso}
                        type="button"
                        onMouseEnter={() => setHovered(cell)}
                        onFocus={() => setHovered(cell)}
                        onMouseLeave={() => setHovered(null)}
                        onBlur={() => setHovered(null)}
                        aria-label={`${cell.iso}: ${cell.count} billing events`}
                        className={`w-[14px] h-[14px] sm:w-[16px] sm:h-[16px] lg:w-full lg:h-[16px] rounded-[4px] border transition-transform duration-150 cursor-pointer ${
                          isActive
                            ? 'border-[var(--pri-deep)] scale-110 z-10'
                            : 'border-black/[0.04] dark:border-white/[0.05]'
                        }`}
                        style={{ backgroundColor: palette[cell.level] }}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Interactive readout footer */}
      <div className="min-h-[26px] flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--line)] text-[12px]">
        {hovered ? (
          <>
            <span className="font-medium text-[var(--ink)]">
              {hovered.date.toLocaleDateString('en-GB', {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              })}
            </span>
            <span className="font-inter-num text-[var(--mute)]">
              {hovered.count === 0
                ? 'No invoices or payments recorded'
                : `${hovered.invoicesCount} ${hovered.invoicesCount === 1 ? 'invoice' : 'invoices'} · ${hovered.paymentsCount} ${hovered.paymentsCount === 1 ? 'payment' : 'payments'}${
                    hovered.amount > 0 ? ` · ${formatMoney(hovered.amount, currency)}` : ''
                  }`}
            </span>
          </>
        ) : (
          <span className="text-[var(--mute)]">
            Hover any square to inspect daily invoicing and payment activity.
          </span>
        )}
      </div>
    </div>
  );
};
