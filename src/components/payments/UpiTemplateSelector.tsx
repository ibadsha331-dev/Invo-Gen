import React from 'react';
import { Check, Eye } from 'lucide-react';
import { UPI_QR_TEMPLATES, type UpiQrTemplateId } from '../../lib/upi';

export interface UpiTemplateSelectorProps {
  selectedTemplateId: UpiQrTemplateId;
  onSelect: (templateId: UpiQrTemplateId) => void;
  onPreview?: (templateId: UpiQrTemplateId) => void;
}

const MiniQrGrid: React.FC<{ dark?: boolean }> = ({ dark = false }) => (
  <div
    className={`w-9 h-9 p-1 rounded-[4px] grid grid-cols-3 gap-[2px] ${
      dark ? 'bg-white border border-white' : 'bg-white border border-[#E1E5EC]'
    }`}
    aria-hidden="true"
  >
    {[1, 0, 1, 0, 1, 0, 1, 1, 0].map((filled, idx) => (
      <span
        key={idx}
        className={`rounded-[1px] ${filled ? 'bg-[#182235]' : 'bg-[#E8EDF3]'}`}
      />
    ))}
  </div>
);

const TemplateThumbnail: React.FC<{ id: UpiQrTemplateId }> = ({ id }) => {
  if (id === 'charcoal-signature') {
    return (
      <div
        className="h-[88px] w-full rounded-[8px] p-2 flex flex-col items-center justify-between overflow-hidden border border-[#3A414D]"
        style={{
          background: 'linear-gradient(135deg, #292D35 0%, #20242C 55%, #303641 100%)',
        }}
      >
        <div className="w-full flex flex-col items-center gap-0.5">
          <span className="h-[2.5px] w-7 rounded-full bg-[#85A2DF]" />
          <span className="text-[9.5px] font-bold text-[#F4F6FA] tabular-nums leading-tight mt-0.5">
            ₹5,000
          </span>
        </div>
        <MiniQrGrid dark />
      </div>
    );
  }

  if (id === 'vibrant-modern') {
    return (
      <div className="h-[88px] w-full rounded-[8px] overflow-hidden border border-[#E1E5EC] bg-[#F7F8FA] flex flex-col items-center">
        <div
          className="relative w-full px-2 py-1.5 flex items-center justify-between"
          style={{
            background: 'linear-gradient(135deg, #2F4D8C 0%, #3B66B8 58%, #0E7490 100%)',
          }}
        >
          <span className="text-[6.5px] font-semibold text-[#CFFAFE] truncate">UPI Pay</span>
          <span className="text-[9px] font-bold text-white tabular-nums">₹5,000</span>
          <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#22D3EE]" aria-hidden="true" />
        </div>
        <div className="flex-1 w-full flex flex-col items-center justify-center px-2">
          <div className="p-0.5 rounded-[5px] border border-[#06B6D4] bg-white">
            <MiniQrGrid />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[88px] w-full rounded-[8px] overflow-hidden border border-[#E1E5EC] bg-[#FAFBFD] flex flex-col">
      <div className="h-[3px] w-full bg-[#4869B2]" />
      <div className="px-2 pt-1.5 pb-1 flex items-center justify-between border-b border-[#E1E5EC]">
        <div className="space-y-0.5">
          <span className="block h-[3.5px] w-8 rounded-full bg-[#182235]/80" />
          <span className="block h-[2.5px] w-5 rounded-full bg-[#CBD3DF]" />
        </div>
        <span className="text-[9px] font-bold text-[#182235] tabular-nums">₹5,000</span>
      </div>
      <div className="flex-1 flex items-center justify-center">
        <MiniQrGrid />
      </div>
    </div>
  );
};

export const UpiTemplateSelector: React.FC<UpiTemplateSelectorProps> = ({
  selectedTemplateId,
  onSelect,
  onPreview,
}) => {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
      {UPI_QR_TEMPLATES.map((tpl) => {
        const isSelected = selectedTemplateId === tpl.id;
        return (
          <div
            key={tpl.id}
            className={`rounded-[10px] border p-2 flex flex-col gap-1.5 transition-colors ${
              isSelected
                ? 'border-[var(--pri)] bg-[var(--pri-soft)]/45'
                : 'border-[var(--line)] bg-[var(--card)] hover:border-[var(--border-strong)]'
            }`}
          >
            <button
              type="button"
              onClick={() => onSelect(tpl.id)}
              className="w-full text-left focus:outline-none cursor-pointer"
              aria-label={`Select ${tpl.label} design`}
            >
              <TemplateThumbnail id={tpl.id} />
            </button>

            <div className="min-w-0">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11.5px] font-semibold text-[var(--ink)] truncate">
                  {tpl.label}
                </span>
                {isSelected && (
                  <span className="w-3.5 h-3.5 rounded-full bg-[var(--pri)] text-white grid place-items-center shrink-0">
                    <Check className="w-2.5 h-2.5" />
                  </span>
                )}
              </div>
              <p className="text-[10px] text-[var(--mute)] leading-tight line-clamp-2 mt-0.5">
                {tpl.description}
              </p>
            </div>

            <div className="flex items-center gap-1 pt-0.5 mt-auto">
              <button
                type="button"
                onClick={() => onSelect(tpl.id)}
                className={`flex-1 h-[26px] rounded-[6px] text-[10.5px] font-medium transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[var(--pri)] text-white'
                    : 'border border-[var(--line)] bg-[var(--surface-soft)] text-[var(--ink)] hover:border-[var(--pri)]'
                }`}
              >
                {isSelected ? 'Selected' : 'Select'}
              </button>
              {onPreview && (
                <button
                  type="button"
                  onClick={() => {
                    onSelect(tpl.id);
                    onPreview(tpl.id);
                  }}
                  title={`Preview ${tpl.label}`}
                  aria-label={`Preview ${tpl.label}`}
                  className="h-[26px] px-1.5 rounded-[6px] border border-[var(--line)] bg-[var(--card)] text-[var(--mute)] hover:text-[var(--ink)] hover:border-[var(--pri)] inline-flex items-center justify-center transition-colors cursor-pointer"
                >
                  <Eye className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
