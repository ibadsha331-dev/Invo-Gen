import React from 'react';
import { Check, Eye } from 'lucide-react';
import { TEMPLATE_DEFAULT_THEMES, resolveInvoiceTheme } from '../../lib/invoiceColors';
import { TEMPLATE_CATALOG } from './InvoiceTemplateRenderer';
import type { InvoiceColorTheme, InvoiceTemplateId } from '../../types/models';

const MiniTemplateThumbnail: React.FC<{
  templateId: InvoiceTemplateId;
  theme: InvoiceColorTheme;
}> = ({ templateId, theme }) => {
  if (templateId === 'bold-statement') {
    return (
      <div className="w-full aspect-[210/270] rounded-[10px] overflow-hidden bg-white border border-slate-200 flex flex-col shadow-2xs">
        <div className="px-3 py-2.5 flex items-center justify-between" style={{ backgroundColor: theme.darkPrimary }}>
          <div className="space-y-1">
            <div className="h-2 w-12 rounded-xs bg-white/85" />
            <div className="h-1 w-8 rounded-xs bg-white/45" />
          </div>
          <div className="text-[8px] font-extrabold tracking-wider text-white">INVOICE</div>
        </div>
        <div className="p-2.5 flex-1 flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <div className="h-1.5 w-10 rounded-xs bg-slate-800/80" />
              <div className="h-1 w-14 rounded-xs bg-slate-300" />
            </div>
            <div className="space-y-1 flex flex-col items-end">
              <div className="h-1 w-10 rounded-xs bg-slate-300" />
              <div className="h-1 w-8 rounded-xs bg-slate-200" />
            </div>
          </div>
          <div className="h-2.5 rounded-xs mt-1" style={{ backgroundColor: theme.tableHeader }} />
          <div className="space-y-1.5 flex-1">
            <div className="h-1.5 rounded-xs bg-slate-100" />
            <div className="h-1.5 rounded-xs bg-slate-200/70" />
            <div className="h-1.5 rounded-xs bg-slate-100" />
          </div>
          <div className="ml-auto w-2/3 h-4 rounded-xs flex items-center justify-end px-1.5" style={{ backgroundColor: theme.totalHighlight }}>
            <div className="h-1.5 w-8 rounded-xs bg-white/90" />
          </div>
        </div>
      </div>
    );
  }

  if (templateId === 'minimal-editorial') {
    return (
      <div className="w-full aspect-[210/270] rounded-[10px] overflow-hidden bg-white border border-slate-200 p-3 flex flex-col gap-2 shadow-2xs">
        <div className="flex items-start justify-between pb-2 border-b" style={{ borderColor: theme.border }}>
          <div>
            <div className="text-[11px] font-semibold tracking-tight" style={{ color: theme.primary, fontFamily: 'var(--font-editorial)' }}>
              Invoice
            </div>
            <div className="h-1 w-9 rounded-xs bg-slate-300 mt-0.5" />
          </div>
          <div className="space-y-1 flex flex-col items-end">
            <div className="h-1.5 w-10 rounded-xs bg-slate-700" />
            <div className="h-1 w-8 rounded-xs bg-slate-300" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 py-1">
          <div className="space-y-1">
            <div className="h-1 w-7 rounded-xs" style={{ backgroundColor: theme.secondary }} />
            <div className="h-1.5 w-12 rounded-xs bg-slate-700" />
          </div>
          <div className="space-y-1 flex flex-col items-end">
            <div className="h-1 w-10 rounded-xs bg-slate-300" />
            <div className="h-1 w-8 rounded-xs bg-slate-200" />
          </div>
        </div>
        <div className="space-y-1.5 flex-1 border-t pt-1.5" style={{ borderColor: theme.border }}>
          <div className="h-1.5 rounded-xs bg-slate-200/80" />
          <div className="h-1.5 rounded-xs bg-slate-100" />
          <div className="h-1.5 rounded-xs bg-slate-200/60" />
        </div>
        <div className="ml-auto w-1/2 pt-1.5 border-t flex justify-between" style={{ borderColor: theme.primary }}>
          <div className="h-1.5 w-6 rounded-xs bg-slate-400" />
          <div className="h-1.5 w-8 rounded-xs bg-slate-800" />
        </div>
      </div>
    );
  }

  if (templateId === 'modern-card') {
    return (
      <div className="w-full aspect-[210/270] rounded-[10px] overflow-hidden bg-white border border-slate-200 flex flex-col shadow-2xs">
        <div className="h-1.5" style={{ backgroundColor: theme.primary }} />
        <div className="p-2.5 flex-1 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div className="h-2 w-12 rounded-xs bg-slate-800" />
            <div className="px-2 py-1 rounded border" style={{ backgroundColor: theme.lightBg, borderColor: theme.border }}>
              <div className="h-1 w-7 rounded-xs" style={{ backgroundColor: theme.primary }} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <div className="p-1.5 rounded border space-y-1" style={{ backgroundColor: theme.surface, borderColor: theme.border }}>
              <div className="h-1.5 w-10 rounded-xs bg-slate-700" />
              <div className="h-1 w-8 rounded-xs bg-slate-300" />
            </div>
            <div className="p-1.5 rounded border space-y-1" style={{ backgroundColor: theme.surface, borderColor: theme.border }}>
              <div className="h-1 w-10 rounded-xs bg-slate-400" />
              <div className="h-1 w-9 rounded-xs bg-slate-300" />
            </div>
          </div>
          <div className="space-y-1 flex-1 pt-0.5">
            <div className="h-2 rounded-xs" style={{ backgroundColor: theme.tableHeader }} />
            <div className="h-1.5 rounded-xs bg-slate-100" />
            <div className="h-1.5 rounded-xs bg-slate-200/70" />
          </div>
          <div className="ml-auto w-2/3 h-4 rounded-md px-1.5 flex items-center justify-end" style={{ backgroundColor: theme.totalHighlight }}>
            <div className="h-1.5 w-8 rounded-xs bg-white/90" />
          </div>
        </div>
      </div>
    );
  }

  if (templateId === 'editorial-split') {
    return (
      <div className="w-full aspect-[210/270] rounded-[10px] overflow-hidden border border-slate-200 flex flex-col shadow-2xs bg-[#F3F4F4]">
        <div className="p-2.5 flex-1 flex flex-col justify-between">
          <div className="flex justify-between items-start border-t border-slate-400/50 pt-1.5">
            <div className="space-y-1">
              <div className="h-1 w-8 rounded-xs bg-slate-500" />
              <div className="h-2 w-12 rounded-xs bg-slate-800" />
            </div>
            <div className="h-3.5 px-2 rounded-full flex items-center" style={{ backgroundColor: theme.darkPrimary }}>
              <div className="h-1 w-6 rounded-xs bg-white/90" />
            </div>
          </div>
          <div className="flex items-end justify-between gap-2 my-1">
            <div className="text-[12px] font-extrabold leading-none" style={{ color: theme.darkPrimary }}>
              Invoice
            </div>
            <div className="w-10 h-6 border border-slate-400/60 bg-white/60 p-1 space-y-0.5">
              <div className="h-1 w-full rounded-xs bg-slate-500/60" />
              <div className="h-1 w-3/4 rounded-xs bg-slate-400/60" />
            </div>
          </div>
        </div>
        <div className="p-2.5 h-[44%] flex flex-col justify-between" style={{ backgroundColor: theme.darkPrimary }}>
          <div className="space-y-1">
            <div className="h-1 rounded-xs bg-white/30" />
            <div className="h-1 rounded-xs bg-white/20" />
            <div className="h-1 rounded-xs bg-white/20" />
          </div>
          <div className="ml-auto rounded-full border border-white/50 flex items-center overflow-hidden">
            <span className="px-1.5 py-0.5 text-[6px] text-white/80">SUB</span>
            <span className="px-1.5 py-0.5 bg-white text-[6px] font-bold text-slate-900 rounded-full">TOTAL</span>
          </div>
        </div>
      </div>
    );
  }

  if (templateId === 'gradient-studio') {
    const grad = `linear-gradient(125deg, ${theme.darkPrimary} 0%, ${theme.primary} 55%, ${theme.secondary} 100%)`;
    return (
      <div className="w-full aspect-[210/270] rounded-[10px] overflow-hidden bg-white border border-slate-200 flex flex-col shadow-2xs">
        <div className="p-2.5 pb-5 flex justify-between items-start" style={{ background: grad }}>
          <div className="space-y-1">
            <div className="w-4 h-4 rounded bg-white/25" />
            <div className="text-[9px] font-black text-white leading-none">INVOICE</div>
          </div>
          <div className="space-y-1 flex flex-col items-end">
            <div className="h-1 w-9 rounded-xs bg-white/80" />
            <div className="h-1 w-7 rounded-xs bg-white/50" />
          </div>
        </div>
        <div className="-mt-3 mx-2 bg-white rounded-t-lg p-2 flex-1 flex flex-col gap-1.5 border border-slate-100 shadow-2xs">
          <div className="h-2 rounded" style={{ backgroundColor: theme.lightBg }} />
          <div className="h-1.5 rounded bg-slate-100" />
          <div className="h-1.5 rounded bg-slate-200/70" />
          <div className="h-1.5 rounded bg-slate-100" />
          <div className="mt-auto ml-auto w-2/3 h-3.5 rounded flex items-center justify-end px-1.5" style={{ background: grad }}>
            <div className="h-1 w-7 rounded-xs bg-white/90" />
          </div>
        </div>
      </div>
    );
  }

  // framed-qr
  return (
    <div className="w-full aspect-[210/270] rounded-[10px] overflow-hidden p-1.5 flex flex-col shadow-2xs" style={{ backgroundColor: theme.darkPrimary }}>
      <div className="bg-[#F3F4F6] flex-1 p-2 flex flex-col gap-1.5">
        <div className="grid grid-cols-12 gap-1.5 items-start">
          <div className="col-span-5 flex flex-col items-center">
            <div className="w-7 h-7 bg-white border border-slate-200 grid grid-cols-3 gap-0.5 p-1 -mb-2 z-10">
              <span style={{ backgroundColor: theme.darkPrimary }} />
              <span style={{ backgroundColor: theme.primary }} />
              <span style={{ backgroundColor: theme.darkPrimary }} />
              <span style={{ backgroundColor: theme.secondary }} />
              <span style={{ backgroundColor: theme.darkPrimary }} />
              <span style={{ backgroundColor: theme.secondary }} />
              <span style={{ backgroundColor: theme.darkPrimary }} />
              <span style={{ backgroundColor: theme.primary }} />
              <span style={{ backgroundColor: theme.darkPrimary }} />
            </div>
            <div className="w-full h-7 rounded-xs pt-2.5 px-1" style={{ backgroundColor: theme.darkPrimary }}>
              <div className="h-1 w-3/4 rounded-xs bg-white/60 mx-auto" />
            </div>
          </div>
          <div className="col-span-7 space-y-1 text-right pt-0.5">
            <div className="text-[8px] font-black ml-auto" style={{ color: theme.darkPrimary }}>
              INVOICE
            </div>
            <div className="h-1 w-10 rounded-xs bg-slate-400 ml-auto" />
            <div className="h-1 w-8 rounded-xs bg-slate-300 ml-auto" />
          </div>
        </div>
        <div className="bg-white rounded-xs p-1.5 flex-1 space-y-1 border border-slate-200/80">
          <div className="h-1.5 rounded-xs" style={{ backgroundColor: theme.lightBg }} />
          <div className="h-1 rounded-xs bg-slate-200" />
          <div className="h-1 rounded-xs bg-slate-100" />
        </div>
      </div>
    </div>
  );
};

export const TemplateGalleryCards: React.FC<{
  selectedTemplateId: InvoiceTemplateId;
  activeColorTheme?: InvoiceColorTheme;
  onSelect: (templateId: InvoiceTemplateId) => void;
  onPreviewTemplate?: (templateId: InvoiceTemplateId) => void;
  compact?: boolean;
}> = ({
  selectedTemplateId,
  activeColorTheme,
  onSelect,
  onPreviewTemplate,
  compact = false,
}) => {
  return (
    <div
      className={`grid ${
        compact ? 'grid-cols-2 sm:grid-cols-3 gap-2.5' : 'grid-cols-2 sm:grid-cols-3 gap-3'
      }`}
      role="radiogroup"
      aria-label="Invoice templates"
    >
      {TEMPLATE_CATALOG.map((tpl) => {
        const isSelected = selectedTemplateId === tpl.id;
        const cardTheme = activeColorTheme
          ? resolveInvoiceTheme(tpl.id, activeColorTheme)
          : TEMPLATE_DEFAULT_THEMES[tpl.id];

        return (
          <div
            key={tpl.id}
            role="radio"
            aria-checked={isSelected}
            tabIndex={0}
            onClick={() => onSelect(tpl.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelect(tpl.id);
              }
            }}
            className={`group relative rounded-[14px] border p-2.5 text-left cursor-pointer transition-all hover:-translate-y-0.5 ${
              isSelected
                ? 'border-[var(--pri)] bg-[color-mix(in_srgb,var(--pri)_10%,var(--c2))] ring-2 ring-[color-mix(in_srgb,var(--pri)_30%,transparent)]'
                : 'border-[var(--line)] bg-[var(--c2)]/60 hover:border-[var(--pri)]'
            }`}
          >
            {/* Active Badge */}
            {isSelected && (
              <span
                aria-label="Active template"
                className="absolute top-2 right-2 z-10 w-5 h-5 rounded-full bg-[var(--pri)] text-[var(--on)] grid place-items-center shadow-xs"
              >
                <Check className="w-3 h-3" />
              </span>
            )}

            <MiniTemplateThumbnail templateId={tpl.id} theme={cardTheme} />

            <div className="mt-2 space-y-0.5">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-inter-num font-medium text-[var(--pri)]">
                  {tpl.code}
                </span>
                {onPreviewTemplate && (
                  <button
                    type="button"
                    aria-label={`Preview ${tpl.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onPreviewTemplate(tpl.id);
                    }}
                    className="text-[10px] text-[var(--mute)] hover:text-[var(--pri)] inline-flex items-center gap-0.5"
                  >
                    <Eye className="w-3 h-3" /> Preview
                  </button>
                )}
              </div>
              <p className="text-xs font-semibold text-[var(--ink)] truncate">{tpl.name}</p>
              {!compact && (
                <p className="text-[10px] text-[var(--mute)] line-clamp-2 leading-snug">
                  {tpl.description}
                </p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
