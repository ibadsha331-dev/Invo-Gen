import React from 'react';
import { QrCode, ShieldAlert } from 'lucide-react';
import {
  DEFAULT_UPI_INSTRUCTIONS_HEADING,
  UPI_PAYMENT_APPS,
  UPI_PRIMARY_LOGO,
  UPI_SECURITY_NOTICE,
  formatInrAmount,
  isDarkColor,
  parseInstructionLines,
  resolveSafeQrColors,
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
 * Live customizable UPI payment card preview matching the 1080px PNG standee renderer 1:1.
 * Uses INVO GEN's main fonts (Inter Tight display + Inter body/tabular-nums) and genuine
 * local SVG logos (/assets/upi/*.svg) with explicit aspect ratios so nothing clips or distorts.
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
  const darkTheme = isDarkColor(config.cardBgColor);
  const safeQr = resolveSafeQrColors(config.qrFgColor, config.qrBgColor);
  const mutedColor = darkTheme ? 'rgba(242, 245, 250, 0.72)' : '#475467';
  const subtleBorder = darkTheme ? 'rgba(255, 255, 255, 0.12)' : '#E2E8F0';
  const softPlate = darkTheme ? 'rgba(255, 255, 255, 0.05)' : '#F3F6FA';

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

  const previewQrSize = forPrint
    ? Math.max(210, Math.min(260, config.qrSize))
    : Math.max(176, Math.min(280, config.qrSize));

  const showTopHeader =
    (hasLogo && config.logoPosition !== 'above-qr') || config.showBusinessName;

  return (
    <div
      className={`shrink-0 relative font-sans mx-auto w-full ${
        forPrint ? 'max-w-[440px]' : 'max-w-[392px]'
      } transition-colors duration-200 ${className}`}
      style={{
        backgroundColor: config.cardBgColor,
        color: config.textColor,
        borderRadius: `${config.borderRadius}px`,
        border: `1.5px solid ${subtleBorder}`,
        boxShadow: forPrint
          ? 'none'
          : darkTheme
            ? '0 22px 48px -18px rgba(0, 0, 0, 0.68)'
            : '0 20px 44px -22px rgba(15, 60, 100, 0.24)',
      }}
    >
      {/* Top accent bar clipped strictly to the top border radius */}
      <div
        className="w-full h-[6px]"
        style={{
          backgroundColor: config.accentColor,
          borderTopLeftRadius: `${Math.max(0, config.borderRadius - 1.5)}px`,
          borderTopRightRadius: `${Math.max(0, config.borderRadius - 1.5)}px`,
        }}
      />

      <div className="px-5 py-5 sm:px-6 flex flex-col items-center text-center gap-3.5">
        {/* Header: Business Logo + Name */}
        {showTopHeader && (
          config.logoPosition === 'top-left' && hasLogo ? (
            <div className="w-full flex items-center justify-between gap-3">
              <div
                className={`shrink-0 flex items-center justify-center rounded-xl ${
                  darkTheme ? 'bg-white/95 px-2.5 py-1.5' : ''
                }`}
              >
                <img
                  src={safeLogoUrl}
                  alt={displayName}
                  className="max-h-9 max-w-[110px] w-auto h-auto object-contain"
                />
              </div>
              {config.showBusinessName && (
                <p
                  className="text-right font-display font-semibold text-[15px] leading-tight truncate tracking-[-0.015em]"
                  style={{ color: config.textColor }}
                >
                  {displayName}
                </p>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-1.5">
              {hasLogo && config.logoPosition === 'top-center' && (
                <div
                  className={`flex items-center justify-center rounded-xl ${
                    darkTheme ? 'bg-white/95 px-3 py-1.5' : ''
                  }`}
                >
                  <img
                    src={safeLogoUrl}
                    alt={displayName}
                    className="max-h-10 max-w-[152px] w-auto h-auto object-contain"
                  />
                </div>
              )}
              {config.showBusinessName && (
                <p
                  className="font-display font-bold text-[18px] leading-tight tracking-[-0.02em]"
                  style={{ color: config.textColor }}
                >
                  {displayName}
                </p>
              )}
            </div>
          )
        )}

        {/* SCAN & PAY + Exact Amount */}
        <div className="space-y-0.5">
          <p
            className="font-display text-[11px] font-bold tracking-[0.14em] uppercase"
            style={{ color: config.accentColor }}
          >
            Scan &amp; Pay
          </p>
          <p
            className="font-display font-bold text-[32px] leading-[1.08] tracking-[-0.03em] tabular-nums"
            style={{ color: config.textColor }}
          >
            {amount !== null ? formatInrAmount(amount) : '₹—'}
          </p>
          <p className="text-[11.5px] font-medium font-inter-num" style={{ color: mutedColor }}>
            {config.showInvoiceNumber && invoiceNumber
              ? `INR · Invoice ${invoiceNumber}`
              : 'INR · UPI Payment'}
          </p>
        </div>

        {/* Optional Business Logo Positioned Above QR */}
        {hasLogo && config.logoPosition === 'above-qr' && (
          <div
            className={`flex items-center justify-center rounded-xl ${
              darkTheme ? 'bg-white/95 px-2.5 py-1.5' : ''
            }`}
          >
            <img
              src={safeLogoUrl}
              alt={displayName}
              className="max-h-8 max-w-[126px] w-auto h-auto object-contain"
            />
          </div>
        )}

        {/* Scannable QR Plate (generous quiet zone, zero logo overlay on scanning area) */}
        <div
          className="flex items-center justify-center p-2.5 max-w-full transition-all duration-150"
          style={{
            backgroundColor: safeQr.light,
            borderRadius: `${Math.min(18, config.borderRadius)}px`,
            border: `1px solid ${subtleBorder}`,
          }}
        >
          <div
            className="relative grid place-items-center max-w-full aspect-square"
            style={{
              width: `${previewQrSize}px`,
            }}
          >
            {qrLoading ? (
              <div className="flex flex-col items-center gap-2 text-[#475467]">
                <InlineSpinner className="w-5 h-5" />
                <span className="text-[11px] font-medium">Updating QR...</span>
              </div>
            ) : qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`Dynamic UPI QR code for ${amount !== null ? formatInrAmount(amount) : 'payment'}`}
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
        </div>

        {/* UPI ID & Description */}
        {(config.showUpiId || (config.showDescription && displayDesc)) && (
          <div className="flex flex-col items-center gap-1 w-full">
            {config.showUpiId && (
              <div
                className="px-3.5 py-1.5 rounded-full font-sans font-inter-num text-[12px] font-semibold max-w-full truncate"
                style={{
                  backgroundColor: softPlate,
                  border: `1px solid ${subtleBorder}`,
                  color: config.textColor,
                }}
              >
                {displayUpi}
              </div>
            )}
            {config.showDescription && displayDesc && (
              <p
                className="text-[12px] leading-snug max-w-[300px] break-words"
                style={{ color: mutedColor }}
              >
                {displayDesc}
              </p>
            )}
          </div>
        )}

        {/* Authentic UPI & Compatible Payment App Logos (always full height & never clipped) */}
        {(config.showUpiLogo || config.showAppLogos) && (
          <div className="w-full flex flex-col items-center gap-2 shrink-0">
            {config.showUpiLogo && (
              <div
                className="inline-flex items-center justify-center rounded-lg bg-white px-3 py-1.5 shrink-0"
                style={{
                  border: darkTheme
                    ? '1px solid rgba(255,255,255,0.18)'
                    : '1px solid #E2E8F0',
                }}
              >
                <img
                  src={UPI_PRIMARY_LOGO.src}
                  alt={UPI_PRIMARY_LOGO.name}
                  className="h-[18px] w-auto object-contain shrink-0 block"
                  style={{ aspectRatio: String(UPI_PRIMARY_LOGO.aspectRatio) }}
                />
              </div>
            )}
            {config.showAppLogos && (
              <div
                className="w-full rounded-xl bg-white px-3 py-2.5 flex items-center justify-center flex-wrap gap-x-3.5 gap-y-2 shrink-0"
                style={{
                  border: darkTheme
                    ? '1px solid rgba(255,255,255,0.18)'
                    : '1px solid #E2E8F0',
                }}
              >
                {UPI_PAYMENT_APPS.map((app) => (
                  <img
                    key={app.id}
                    src={app.src}
                    alt={`${app.name} compatible`}
                    title={`Example compatible app: ${app.name}`}
                    className="h-[15px] w-auto object-contain shrink-0 block"
                    style={{ aspectRatio: String(app.aspectRatio) }}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {/* Customizable Payment Instructions & Security Notice */}
        {config.showInstructions && (
          <div
            className="w-full rounded-xl p-3.5 text-left space-y-2 shrink-0"
            style={{
              backgroundColor: softPlate,
              border: `1px solid ${subtleBorder}`,
            }}
          >
            <p
              className="font-display text-[12px] font-semibold tracking-[-0.01em]"
              style={{ color: config.textColor }}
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
                      style={{ color: config.accentColor }}
                    >
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span style={{ color: mutedColor }}>{step}</span>
                  </li>
                ))}
              </ol>
            )}
            <div
              className="pt-2 flex items-start gap-1.5 text-[10px] leading-[1.35] font-medium"
              style={{
                borderTop: `1px solid ${subtleBorder}`,
                color: darkTheme ? '#F5B44A' : '#92400E',
              }}
            >
              <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-px" />
              <span>{UPI_SECURITY_NOTICE}</span>
            </div>
          </div>
        )}

        {/* Optional Custom Footer */}
        {displayFooter && (
          <p
            className="text-[11px] leading-snug max-w-[310px] break-words pt-0.5"
            style={{ color: mutedColor }}
          >
            {displayFooter}
          </p>
        )}
      </div>
    </div>
  );
};
