import React from 'react';
import { QrCode, ShieldAlert } from 'lucide-react';
import {
  DEFAULT_UPI_INSTRUCTIONS_HEADING,
  UPI_PAYMENT_APPS,
  UPI_PRIMARY_LOGO,
  UPI_SECURITY_NOTICE,
  formatInrAmount,
  parseInstructionLines,
  resolveSafeQrColors,
  resolveTemplateIdFromPreset,
} from '../../lib/upi';
import { isSafeRenderableAssetUrl } from '../../lib/storage';
import { InlineSpinner } from '../ui/MotionPrimitives';
import type { UpiQrCardConfig } from '../../types/models';

export interface UpiQrPaymentCardProps {
  config: UpiQrCardConfig;
  amount: number | null;
  payeeName: string;
  upiId: string;
  invoiceNumber?: string;
  description?: string;
  businessLogoUrl?: string;
  qrDataUrl: string | null;
  qrLoading?: boolean;
  qrError?: string;
  className?: string;
  forPrint?: boolean;
}

/**
 * Live UPI payment card supporting three genuinely distinct layouts:
 * 1. Minimal Premium   — Editorial white split header, hairline rules, calm quiet zone.
 * 2. Vibrant Modern    — Muted-blue header banner, floating framed QR stage with corner brackets.
 * 3. Charcoal Signature — Charcoal gradient surface with isolated high-contrast white QR plate.
 *
 * Every layout keeps the QR code sharp (pixelated), quiet-zoned, and strictly free of overlays.
 */
export const UpiQrPaymentCard: React.FC<UpiQrPaymentCardProps> = ({
  config,
  amount,
  payeeName,
  upiId,
  invoiceNumber,
  description,
  businessLogoUrl,
  qrDataUrl,
  qrLoading = false,
  qrError = '',
  className = '',
  forPrint = false,
}) => {
  const templateId = resolveTemplateIdFromPreset(config.presetId);
  const isCharcoal = templateId === 'charcoal-signature';
  const isVibrant = templateId === 'vibrant-modern';
  const safeQr = resolveSafeQrColors(config.qrFgColor, config.qrBgColor);

  const safeLogoUrl =
    config.showBusinessLogo && isSafeRenderableAssetUrl(businessLogoUrl)
      ? (businessLogoUrl || '').trim()
      : '';
  const hasLogo = Boolean(safeLogoUrl);
  const instructionSteps = parseInstructionLines(config.instructionsText);
  const displayName = payeeName.trim() || 'Your Business Name';
  const displayUpi = upiId.trim() || 'yourname@bank';
  const displayDesc = (description || '').trim();
  const displayFooter = config.footerText.trim();
  const amountLabel = amount !== null ? formatInrAmount(amount) : '₹—';

  const previewQrSize = forPrint
    ? Math.max(206, Math.min(256, config.qrSize))
    : Math.max(176, Math.min(264, config.qrSize));

  const renderQrInner = () => (
    <div
      className="relative grid place-items-center max-w-full aspect-square"
      style={{ width: `${previewQrSize}px` }}
    >
      {qrLoading ? (
        <div className="flex flex-col items-center gap-2 text-[#667085]">
          <InlineSpinner className="w-5 h-5" />
          <span className="text-[11px] font-medium">Updating QR...</span>
        </div>
      ) : qrDataUrl ? (
        <img
          src={qrDataUrl}
          alt={`UPI QR code for ${amountLabel}`}
          className="w-full h-full object-contain select-none"
          style={{ imageRendering: 'pixelated' }}
        />
      ) : (
        <div className="flex flex-col items-center gap-2 px-4 text-center text-[#667085]">
          <QrCode className="w-10 h-10 opacity-45" />
          <p className="text-[11.5px] leading-snug">
            {qrError || 'Enter a valid amount, UPI ID, and payee name to generate QR'}
          </p>
        </div>
      )}
    </div>
  );

  const renderLogoStrip = (dark: boolean) =>
    (config.showUpiLogo || config.showAppLogos) && (
      <div className="w-full flex flex-col items-center gap-2 shrink-0">
        {config.showUpiLogo && (
          <div
            className="inline-flex items-center justify-center rounded-[8px] bg-white px-3 py-1.5 shrink-0"
            style={{
              border: dark ? '1px solid rgba(255,255,255,0.22)' : '1px solid #E1E5EC',
            }}
          >
            <img
              src={UPI_PRIMARY_LOGO.src}
              alt={UPI_PRIMARY_LOGO.name}
              className="h-[17px] w-auto object-contain shrink-0 block"
              style={{ aspectRatio: String(UPI_PRIMARY_LOGO.aspectRatio) }}
            />
          </div>
        )}
        {config.showAppLogos && (
          <div
            className="w-full rounded-[10px] bg-white px-3 py-2 flex items-center justify-center flex-wrap gap-x-3.5 gap-y-2 shrink-0"
            style={{
              border: dark ? '1px solid rgba(255,255,255,0.22)' : '1px solid #E1E5EC',
            }}
          >
            {UPI_PAYMENT_APPS.map((app) => (
              <img
                key={app.id}
                src={app.src}
                alt={`${app.name} compatible`}
                title={`Example compatible app: ${app.name}`}
                className="h-[14px] w-auto object-contain shrink-0 block"
                style={{ aspectRatio: String(app.aspectRatio) }}
              />
            ))}
          </div>
        )}
      </div>
    );

  const renderInstructions = (dark: boolean, accent: string, textColor: string, muted: string, border: string) =>
    config.showInstructions && (
      <div
        className="w-full rounded-[12px] p-3.5 text-left space-y-2 shrink-0"
        style={{
          backgroundColor: dark ? 'rgba(255,255,255,0.045)' : '#F7F8FA',
          border: `1px solid ${border}`,
        }}
      >
        <p
          className="font-display text-[11.5px] font-semibold tracking-[-0.01em]"
          style={{ color: textColor }}
        >
          {config.instructionsHeading.trim() || DEFAULT_UPI_INSTRUCTIONS_HEADING}
        </p>
        {instructionSteps.length > 0 && (
          <ol className="space-y-1">
            {instructionSteps.map((step, idx) => (
              <li
                key={`${idx}-${step.slice(0, 12)}`}
                className="flex items-start gap-2 text-[10.5px] leading-[1.35]"
              >
                <span
                  className="font-inter-num font-bold shrink-0 mt-px"
                  style={{ color: accent }}
                >
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <span style={{ color: muted }}>{step}</span>
              </li>
            ))}
          </ol>
        )}
        <div
          className="pt-2 flex items-start gap-1.5 text-[10px] leading-[1.35] font-medium"
          style={{
            borderTop: `1px solid ${border}`,
            color: dark ? '#FCD34D' : '#92400E',
          }}
        >
          <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-px" />
          <span>{UPI_SECURITY_NOTICE}</span>
        </div>
      </div>
    );

  // ---------------------------------------------------------------------------
  // TEMPLATE 3: Charcoal Signature (Executive dark gradient + isolated white QR)
  // ---------------------------------------------------------------------------
  if (isCharcoal) {
    const border = '#3A414D';
    const muted = '#B4BDCA';
    const accent = config.accentColor || '#85A2DF';

    return (
      <div
        data-upi-template="charcoal-signature"
        className={`shrink-0 relative font-sans mx-auto w-full ${
          forPrint ? 'max-w-[440px]' : 'max-w-[392px]'
        } overflow-hidden ${className}`}
        style={{
          background: 'linear-gradient(135deg, #292D35 0%, #20242C 55%, #303641 100%)',
          color: '#F4F6FA',
          borderRadius: `${config.borderRadius}px`,
          border: `1.5px solid ${border}`,
          boxShadow: forPrint ? 'none' : '0 22px 48px -20px rgba(17, 21, 28, 0.55)',
        }}
      >
        <div className="h-[4px] w-full" style={{ backgroundColor: accent }} />

        <div className="px-5 py-5 sm:px-6 flex flex-col items-center text-center gap-3.5">
          {(hasLogo && config.logoPosition !== 'above-qr') || config.showBusinessName ? (
            <div className="w-full flex flex-col items-center gap-2">
              {hasLogo && config.logoPosition !== 'above-qr' && (
                <div className="rounded-[10px] bg-white px-3 py-1.5 inline-flex items-center justify-center">
                  <img
                    src={safeLogoUrl}
                    alt={displayName}
                    className="max-h-8 max-w-[136px] w-auto h-auto object-contain"
                  />
                </div>
              )}
              {config.showBusinessName && (
                <p className="font-display font-semibold text-[18px] tracking-[-0.02em] text-[#F4F6FA]">
                  {displayName}
                </p>
              )}
            </div>
          ) : null}

          <div className="space-y-0.5 pb-1">
            <p
              className="text-[10px] font-semibold tracking-[0.18em] uppercase"
              style={{ color: accent }}
            >
              Executive Payment Card
            </p>
            <p className="font-display font-bold text-[34px] leading-[1.06] tracking-[-0.03em] tabular-nums text-[#F4F6FA]">
              {amountLabel}
            </p>
            <p className="text-[11.5px] font-inter-num" style={{ color: muted }}>
              {config.showInvoiceNumber && invoiceNumber
                ? `INR · Invoice ${invoiceNumber}`
                : 'INR · Verified UPI Payment'}
            </p>
          </div>

          {hasLogo && config.logoPosition === 'above-qr' && (
            <div className="rounded-[10px] bg-white px-2.5 py-1 inline-flex items-center justify-center">
              <img src={safeLogoUrl} alt={displayName} className="max-h-7 max-w-[120px] object-contain" />
            </div>
          )}

          {/* Isolated crisp white plate — NEVER place QR directly on dark gradient */}
          <div
            className="p-3 rounded-[14px] max-w-full flex items-center justify-center shadow-[0_8px_24px_-8px_rgba(0,0,0,0.45)]"
            style={{ backgroundColor: safeQr.light, border: '2px solid #FFFFFF' }}
          >
            {renderQrInner()}
          </div>

          {config.showUpiId && (
            <div className="px-3.5 py-1.5 rounded-[8px] font-inter-num text-[12px] font-medium max-w-full truncate bg-white/[0.06] border border-[#3A414D] text-[#F4F6FA]">
              {displayUpi}
            </div>
          )}
          {config.showDescription && displayDesc && (
            <p className="text-[11.5px] leading-snug max-w-[300px] break-words" style={{ color: muted }}>
              {displayDesc}
            </p>
          )}

          {renderLogoStrip(true)}
          {renderInstructions(true, accent, '#F4F6FA', muted, border)}

          {displayFooter && (
            <p className="text-[10.5px] leading-snug max-w-[310px] break-words" style={{ color: muted }}>
              {displayFooter}
            </p>
          )}
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // TEMPLATE 2: Vibrant Modern (Blue gradient accents + subtle cyan details)
  // ---------------------------------------------------------------------------
  if (isVibrant) {
    const accent = config.accentColor || '#3B66B8';
    const cyan = '#06B6D4';
    const border = '#E1E5EC';
    const muted = '#667085';

    return (
      <div
        data-upi-template="vibrant-modern"
        className={`shrink-0 relative font-sans mx-auto w-full ${
          forPrint ? 'max-w-[440px]' : 'max-w-[392px]'
        } overflow-hidden ${className}`}
        style={{
          backgroundColor: config.cardBgColor || '#F7F8FA',
          color: config.textColor || '#182235',
          borderRadius: `${config.borderRadius}px`,
          border: `1.5px solid ${border}`,
          boxShadow: forPrint ? 'none' : '0 18px 40px -22px rgba(24, 34, 53, 0.24)',
        }}
      >
        {/* Refined Blue Gradient Header Banner */}
        <div
          className="relative px-5 py-5 sm:px-6 text-white space-y-3"
          style={{
            background: `linear-gradient(135deg, #2F4D8C 0%, ${accent} 58%, #0E7490 100%)`,
          }}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {hasLogo && config.logoPosition !== 'above-qr' && (
                <div className="rounded-[8px] bg-white px-2 py-1 shrink-0">
                  <img
                    src={safeLogoUrl}
                    alt={displayName}
                    className="max-h-7 max-w-[84px] w-auto h-auto object-contain"
                  />
                </div>
              )}
              {config.showBusinessName && (
                <p className="font-display font-semibold text-[15px] leading-tight truncate text-white">
                  {displayName}
                </p>
              )}
            </div>
            <span className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.08em] px-2 py-0.5 rounded-[6px] bg-white/15 border border-[#67E8F9]/45 text-[#ECFEFF]">
              UPI
            </span>
          </div>

          <div className="text-center pt-1">
            <p className="text-[10.5px] font-medium uppercase tracking-[0.14em] text-[#CFFAFE]">
              Scan &amp; Pay via UPI
            </p>
            <p className="font-display font-bold text-[34px] leading-[1.08] tracking-[-0.03em] tabular-nums text-white mt-0.5">
              {amountLabel}
            </p>
            <p className="text-[11.5px] font-inter-num text-white/85 mt-0.5">
              {config.showInvoiceNumber && invoiceNumber
                ? `INR · Invoice ${invoiceNumber}`
                : 'INR · Instant Payment'}
            </p>
          </div>
          <div className="absolute bottom-0 left-0 right-0 h-[3px] bg-[#22D3EE]" aria-hidden="true" />
        </div>

        {/* Body with Floating Framed QR Stage */}
        <div className="px-5 py-5 sm:px-6 flex flex-col items-center text-center gap-3.5">
          {hasLogo && config.logoPosition === 'above-qr' && (
            <img src={safeLogoUrl} alt={displayName} className="max-h-7 max-w-[120px] object-contain" />
          )}

          {/* Framed QR with crisp subtle cyan corner brackets */}
          <div className="relative p-2.5">
            <span
              className="absolute top-0 left-0 w-4 h-4 border-t-[3px] border-l-[3px] rounded-tl-[6px]"
              style={{ borderColor: cyan }}
              aria-hidden="true"
            />
            <span
              className="absolute top-0 right-0 w-4 h-4 border-t-[3px] border-r-[3px] rounded-tr-[6px]"
              style={{ borderColor: cyan }}
              aria-hidden="true"
            />
            <span
              className="absolute bottom-0 left-0 w-4 h-4 border-b-[3px] border-l-[3px] rounded-bl-[6px]"
              style={{ borderColor: cyan }}
              aria-hidden="true"
            />
            <span
              className="absolute bottom-0 right-0 w-4 h-4 border-b-[3px] border-r-[3px] rounded-br-[6px]"
              style={{ borderColor: cyan }}
              aria-hidden="true"
            />
            <div
              className="p-2.5 rounded-[12px] flex items-center justify-center"
              style={{ backgroundColor: safeQr.light, border: `1.5px solid ${accent}` }}
            >
              {renderQrInner()}
            </div>
          </div>

          {config.showUpiId && (
            <div
              className="w-full px-3 py-2 rounded-[10px] font-inter-num text-[12px] font-semibold flex items-center justify-between gap-2 bg-white"
              style={{ border: `1px solid ${border}`, color: config.textColor || '#182235' }}
            >
              <span className="text-[10.5px] font-medium uppercase tracking-[0.06em]" style={{ color: muted }}>
                UPI ID
              </span>
              <span className="truncate">{displayUpi}</span>
            </div>
          )}

          {config.showDescription && displayDesc && (
            <p className="text-[12px] leading-snug max-w-[300px] break-words" style={{ color: muted }}>
              {displayDesc}
            </p>
          )}

          {renderLogoStrip(false)}
          {renderInstructions(false, accent, config.textColor || '#182235', muted, border)}

          {displayFooter && (
            <p className="text-[10.5px] leading-snug max-w-[310px] break-words" style={{ color: muted }}>
              {displayFooter}
            </p>
          )}
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // TEMPLATE 1: Minimal Premium (Editorial white split header + hairline rules)
  // ---------------------------------------------------------------------------
  const accent = config.accentColor || '#4869B2';
  const textColor = config.textColor || '#182235';
  const border = '#E1E5EC';
  const muted = '#667085';

  return (
    <div
      data-upi-template="minimal-premium"
      className={`shrink-0 relative font-sans mx-auto w-full ${
        forPrint ? 'max-w-[440px]' : 'max-w-[392px]'
      } overflow-hidden ${className}`}
      style={{
        backgroundColor: config.cardBgColor || '#FAFBFD',
        color: textColor,
        borderRadius: `${config.borderRadius}px`,
        border: `1.5px solid ${border}`,
        boxShadow: forPrint ? 'none' : '0 16px 38px -22px rgba(24, 34, 53, 0.18)',
      }}
    >
      <div className="h-[4px] w-full" style={{ backgroundColor: accent }} />

      <div className="px-5 py-5 sm:px-6 flex flex-col gap-4">
        {/* Editorial Split Header */}
        <div className="flex items-start justify-between gap-4 pb-4" style={{ borderBottom: `1px solid ${border}` }}>
          <div className="min-w-0 space-y-1">
            {hasLogo && config.logoPosition !== 'above-qr' && (
              <img
                src={safeLogoUrl}
                alt={displayName}
                className="max-h-8 max-w-[110px] w-auto h-auto object-contain mb-1.5"
              />
            )}
            {config.showBusinessName && (
              <p className="font-display font-semibold text-[16px] leading-tight truncate" style={{ color: textColor }}>
                {displayName}
              </p>
            )}
            <p className="text-[11.5px] font-inter-num" style={{ color: muted }}>
              {config.showInvoiceNumber && invoiceNumber
                ? `Invoice ${invoiceNumber}`
                : 'UPI Payment Request'}
            </p>
          </div>
          <div className="text-right shrink-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.08em]" style={{ color: accent }}>
              Amount Due
            </p>
            <p className="font-display font-bold text-[26px] leading-[1.1] tracking-[-0.025em] tabular-nums mt-0.5" style={{ color: textColor }}>
              {amountLabel}
            </p>
            <p className="text-[10.5px] font-medium" style={{ color: muted }}>
              INR
            </p>
          </div>
        </div>

        {/* Centered Open Quiet Zone QR */}
        <div className="flex flex-col items-center text-center gap-3">
          {hasLogo && config.logoPosition === 'above-qr' && (
            <img src={safeLogoUrl} alt={displayName} className="max-h-7 max-w-[120px] object-contain" />
          )}

          <div
            className="p-2.5 rounded-[12px] flex items-center justify-center"
            style={{ backgroundColor: safeQr.light, border: `1px solid ${border}` }}
          >
            {renderQrInner()}
          </div>

          {config.showUpiId && (
            <p className="font-inter-num text-[12px] font-semibold tracking-[-0.01em]" style={{ color: textColor }}>
              {displayUpi}
            </p>
          )}
          {config.showDescription && displayDesc && (
            <p className="text-[11.5px] leading-snug max-w-[300px] break-words -mt-1.5" style={{ color: muted }}>
              {displayDesc}
            </p>
          )}
        </div>

        {renderLogoStrip(false)}
        {renderInstructions(false, accent, textColor, muted, border)}

        {displayFooter && (
          <p className="text-[10.5px] text-center leading-snug break-words" style={{ color: muted }}>
            {displayFooter}
          </p>
        )}
      </div>
    </div>
  );
};
