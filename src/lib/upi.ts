import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { isSafeRenderableAssetUrl, resolveAssetToDataUrl } from './storage';
import type {
  CurrencyCode,
  Invoice,
  UpiQrCardConfig,
  UpiQrLogoPosition,
  UpiQrPresetId,
  UpiSnapshot,
} from '../types/models';

const UPI_VPA_REGEX = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/;
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

export function validateUpiId(upiId: string): boolean {
  const clean = (upiId || '').trim();
  if (!clean) return false;
  return UPI_VPA_REGEX.test(clean);
}

export const MAX_UPI_AMOUNT = 99_999_999.99;
export const STANDARD_UPI_TXN_LIMIT = 100_000;

export interface VerifiedUpiBrandAsset {
  id: 'upi' | 'gpay' | 'phonepe' | 'paytm' | 'bhim';
  name: string;
  src: string;
  aspectRatio: number;
}

/**
 * Genuine official brand SVG assets stored locally in /public/assets/upi/.
 * Proportions match each SVG's intrinsic viewBox so logos are never distorted or recolored.
 */
export const UPI_PRIMARY_LOGO: VerifiedUpiBrandAsset = {
  id: 'upi',
  name: 'UPI',
  src: '/assets/upi/upi.svg',
  aspectRatio: 130.54 / 46.118,
};

export const UPI_PAYMENT_APPS: readonly VerifiedUpiBrandAsset[] = [
  {
    id: 'gpay',
    name: 'Google Pay',
    src: '/assets/upi/gpay.svg',
    aspectRatio: 64 / 23.999998,
  },
  {
    id: 'phonepe',
    name: 'PhonePe',
    src: '/assets/upi/phonepe.svg',
    aspectRatio: 230 / 69.746292,
  },
  {
    id: 'paytm',
    name: 'Paytm',
    src: '/assets/upi/paytm.svg',
    aspectRatio: 16.837998 / 5.2849998,
  },
  {
    id: 'bhim',
    name: 'BHIM',
    src: '/assets/upi/bhim.svg',
    aspectRatio: 32.169999 / 7.9569997,
  },
] as const;

export const DEFAULT_UPI_INSTRUCTIONS_HEADING = 'How to pay';

export const DEFAULT_UPI_INSTRUCTIONS_STEPS = [
  'Open Google Pay, PhonePe, Paytm, BHIM, or any UPI app.',
  'Tap Scan QR and point your camera at the code.',
  'Verify the recipient name and exact payment amount.',
  'Authorize the payment using your UPI PIN.',
  'Save or share the UTR transaction reference for confirmation.',
] as const;

export const UPI_SECURITY_NOTICE =
  'Always verify the recipient and amount before completing your payment. Never share your UPI PIN or OTP.';

export const UPI_PAYMENT_INSTRUCTIONS = DEFAULT_UPI_INSTRUCTIONS_STEPS.map((text, idx) => ({
  step: String(idx + 1).padStart(2, '0'),
  text,
}));

export interface UpiQrPresetDefinition {
  id: UpiQrPresetId;
  label: string;
  description: string;
  cardBgColor: string;
  accentColor: string;
  textColor: string;
  qrFgColor: string;
  qrBgColor: string;
  borderRadius: number;
}

export const UPI_QR_PRESETS: readonly UpiQrPresetDefinition[] = [
  {
    id: 'minimal-white',
    label: 'Minimal White',
    description: 'Clean INVO GEN light card',
    cardBgColor: '#FFFFFF',
    accentColor: '#1E78B4',
    textColor: '#101828',
    qrFgColor: '#101828',
    qrBgColor: '#FFFFFF',
    borderRadius: 20,
  },
  {
    id: 'premium-dark',
    label: 'Premium Dark',
    description: 'Signature dark mode obsidian card',
    cardBgColor: '#0A0E15',
    accentColor: '#5EA6FF',
    textColor: '#F2F5FA',
    qrFgColor: '#101828',
    qrBgColor: '#FFFFFF',
    borderRadius: 20,
  },
  {
    id: 'modern-business',
    label: 'Modern Business',
    description: 'Soft workspace surface & deep ink',
    cardBgColor: '#F3F6FA',
    accentColor: '#1E78B4',
    textColor: '#101828',
    qrFgColor: '#101828',
    qrBgColor: '#FFFFFF',
    borderRadius: 20,
  },
  {
    id: 'brand-custom',
    label: 'Brand Custom',
    description: 'Match your invoice accent palette',
    cardBgColor: '#FFFFFF',
    accentColor: '#186497',
    textColor: '#101828',
    qrFgColor: '#101828',
    qrBgColor: '#FFFFFF',
    borderRadius: 20,
  },
] as const;

export const DEFAULT_UPI_QR_CONFIG: UpiQrCardConfig = {
  presetId: 'minimal-white',
  cardBgColor: '#FFFFFF',
  accentColor: '#1E78B4',
  textColor: '#101828',
  qrFgColor: '#101828',
  qrBgColor: '#FFFFFF',
  borderRadius: 20,
  logoPosition: 'top-center',
  qrSize: 212,
  showBusinessLogo: true,
  showBusinessName: true,
  showUpiId: true,
  showInvoiceNumber: true,
  showDescription: true,
  showInstructions: true,
  showUpiLogo: true,
  showAppLogos: true,
  instructionsHeading: DEFAULT_UPI_INSTRUCTIONS_HEADING,
  instructionsText: DEFAULT_UPI_INSTRUCTIONS_STEPS.join('\n'),
  footerText: '',
};

const VALID_PRESETS = new Set<UpiQrPresetId>([
  'minimal-white',
  'premium-dark',
  'modern-business',
  'brand-custom',
]);

const VALID_LOGO_POSITIONS = new Set<UpiQrLogoPosition>([
  'top-center',
  'top-left',
  'above-qr',
]);

export function isValidHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR_REGEX.test(value.trim());
}

export function normalizeHexColor(value: unknown, fallback: string): string {
  const s = typeof value === 'string' ? value.trim().toUpperCase() : '';
  return HEX_COLOR_REGEX.test(s) ? s : fallback;
}

export function sanitizeUpiQrConfig(
  raw: Partial<UpiQrCardConfig> | null | undefined,
  fallback: UpiQrCardConfig = DEFAULT_UPI_QR_CONFIG
): UpiQrCardConfig {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const presetId = VALID_PRESETS.has(raw.presetId as UpiQrPresetId)
    ? (raw.presetId as UpiQrPresetId)
    : fallback.presetId;
  const logoPosition = VALID_LOGO_POSITIONS.has(raw.logoPosition as UpiQrLogoPosition)
    ? (raw.logoPosition as UpiQrLogoPosition)
    : fallback.logoPosition;
  const radiusRaw = Number(raw.borderRadius);
  const borderRadius = Number.isFinite(radiusRaw)
    ? Math.min(36, Math.max(8, Math.round(radiusRaw)))
    : fallback.borderRadius;
  const sizeRaw = Number(raw.qrSize);
  const qrSize = Number.isFinite(sizeRaw)
    ? Math.min(280, Math.max(180, Math.round(sizeRaw)))
    : fallback.qrSize;
  const heading =
    typeof raw.instructionsHeading === 'string'
      ? raw.instructionsHeading.slice(0, 80)
      : fallback.instructionsHeading;
  const instructionsText =
    typeof raw.instructionsText === 'string'
      ? raw.instructionsText.slice(0, 600)
      : fallback.instructionsText;
  const footerText =
    typeof raw.footerText === 'string' ? raw.footerText.slice(0, 160) : fallback.footerText;

  return {
    presetId,
    cardBgColor: normalizeHexColor(raw.cardBgColor, fallback.cardBgColor),
    accentColor: normalizeHexColor(raw.accentColor, fallback.accentColor),
    textColor: normalizeHexColor(raw.textColor, fallback.textColor),
    qrFgColor: normalizeHexColor(raw.qrFgColor, fallback.qrFgColor),
    qrBgColor: normalizeHexColor(raw.qrBgColor, fallback.qrBgColor),
    borderRadius,
    logoPosition,
    qrSize,
    showBusinessLogo:
      typeof raw.showBusinessLogo === 'boolean' ? raw.showBusinessLogo : fallback.showBusinessLogo,
    showBusinessName:
      typeof raw.showBusinessName === 'boolean' ? raw.showBusinessName : fallback.showBusinessName,
    showUpiId: typeof raw.showUpiId === 'boolean' ? raw.showUpiId : fallback.showUpiId,
    showInvoiceNumber:
      typeof raw.showInvoiceNumber === 'boolean'
        ? raw.showInvoiceNumber
        : fallback.showInvoiceNumber,
    showDescription:
      typeof raw.showDescription === 'boolean' ? raw.showDescription : fallback.showDescription,
    showInstructions:
      typeof raw.showInstructions === 'boolean' ? raw.showInstructions : fallback.showInstructions,
    showUpiLogo: typeof raw.showUpiLogo === 'boolean' ? raw.showUpiLogo : fallback.showUpiLogo,
    showAppLogos: typeof raw.showAppLogos === 'boolean' ? raw.showAppLogos : fallback.showAppLogos,
    instructionsHeading: heading,
    instructionsText,
    footerText,
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function getRelativeLuminance(hex: string): number {
  const safe = isValidHexColor(hex) ? hex : '#000000';
  const [r, g, b] = hexToRgb(safe).map((channel) => {
    const srgb = channel / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function computeContrastRatio(hexA: string, hexB: string): number {
  const lumA = getRelativeLuminance(hexA);
  const lumB = getRelativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

export function isDarkColor(hex: string): boolean {
  return getRelativeLuminance(hex) < 0.35;
}

export interface SafeQrColorResult {
  dark: string;
  light: string;
  contrastRatio: number;
  isLowContrast: boolean;
  isInverted: boolean;
  adjusted: boolean;
}

/**
 * Guarantees QR modules always remain scannable across UPI camera apps.
 * Falls back to crisp #0F172A on #FFFFFF when contrast drops below 3.5:1 or colors are invalid.
 */
export function resolveSafeQrColors(fgHex: string, bgHex: string): SafeQrColorResult {
  const rawDark = normalizeHexColor(fgHex, '#0F172A');
  const rawLight = normalizeHexColor(bgHex, '#FFFFFF');
  const contrast = computeContrastRatio(rawDark, rawLight);
  const lumDark = getRelativeLuminance(rawDark);
  const lumLight = getRelativeLuminance(rawLight);
  const isInverted = lumDark > lumLight;

  if (contrast < 3.5 || isInverted) {
    return {
      dark: '#0F172A',
      light: '#FFFFFF',
      contrastRatio: contrast,
      isLowContrast: contrast < 4.5,
      isInverted,
      adjusted: true,
    };
  }

  return {
    dark: rawDark,
    light: rawLight,
    contrastRatio: contrast,
    isLowContrast: contrast < 4.5,
    isInverted: false,
    adjusted: false,
  };
}

export function sanitizeUpiAmount(value: string | number): number | null {
  const num = typeof value === 'number' ? value : Number(String(value).replace(/,/g, '').trim());
  if (!Number.isFinite(num) || num <= 0) return null;
  const rounded = Math.round(num * 100) / 100;
  if (rounded <= 0 || rounded > MAX_UPI_AMOUNT) return null;
  return rounded;
}

export function formatInrAmount(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function parseInstructionLines(text: string): string[] {
  return (text || '')
    .split('\n')
    .map((line) => line.replace(/^\s*(?:\d+[\.\)]\s*|[•\-]\s*)/, '').trim())
    .filter(Boolean)
    .slice(0, 8);
}

export function buildUpiUri(params: {
  upiId: string;
  payeeName: string;
  amount: number;
  invoiceNumber?: string;
  description?: string;
  currency?: CurrencyCode;
}): string {
  const upiId = (params.upiId || '').trim();
  if (!validateUpiId(upiId)) return '';
  const safeAmount = sanitizeUpiAmount(params.amount);
  if (safeAmount === null) return '';

  const pn = (params.payeeName || '').trim().slice(0, 120);
  if (!pn) return '';
  const tnRaw = (params.description || params.invoiceNumber || 'Invoice payment').trim();
  const tn = tnRaw.slice(0, 120) || 'Invoice payment';
  const am = safeAmount.toFixed(2);
  const cu = 'INR';

  return `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(pn)}&am=${encodeURIComponent(
    am
  )}&cu=${cu}&tn=${encodeURIComponent(tn)}`;
}

export async function generateUpiQrDataUrl(
  upiUri: string,
  options?: {
    width?: number;
    margin?: number;
    dark?: string;
    light?: string;
    errorCorrectionLevel?: 'M' | 'Q' | 'H';
  }
): Promise<string | null> {
  if (!upiUri || !upiUri.startsWith('upi://pay?')) return null;
  const safeColors = resolveSafeQrColors(options?.dark ?? '#0F172A', options?.light ?? '#FFFFFF');
  try {
    return await QRCode.toDataURL(upiUri, {
      width: options?.width ?? 480,
      margin: Math.max(3, options?.margin ?? 3),
      errorCorrectionLevel: options?.errorCorrectionLevel ?? 'H',
      color: {
        dark: safeColors.dark,
        light: safeColors.light,
      },
    });
  } catch {
    return null;
  }
}

function loadCanvasImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = (text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    const test = `${current} ${words[i]}`;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
}

/**
 * Renders a high-resolution (1080px wide) customizable UPI payment standee/digital card PNG.
 * Matches the live preview layout 1:1 while preserving authentic brand logo proportions,
 * original colors, generous QR quiet zone, and crisp pixelated QR modules.
 */
export async function renderUpiQrCardPngBlob(params: {
  qrDataUrl: string;
  amount: number;
  payeeName: string;
  upiId: string;
  description?: string;
  invoiceNumber?: string;
  businessLogoDataUrl?: string;
  config?: UpiQrCardConfig;
}): Promise<Blob | null> {
  if (typeof document === 'undefined' || !params.qrDataUrl) return null;
  const cfg = sanitizeUpiQrConfig(params.config);
  const darkTheme = isDarkColor(cfg.cardBgColor);
  const safeQr = resolveSafeQrColors(cfg.qrFgColor, cfg.qrBgColor);
  const mutedText = darkTheme ? 'rgba(248, 250, 252, 0.70)' : 'rgba(15, 23, 42, 0.62)';
  const subtleBorder = darkTheme ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 23, 42, 0.10)';
  const softPlate = darkTheme ? 'rgba(255, 255, 255, 0.06)' : 'rgba(15, 23, 42, 0.035)';

  try {
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      await Promise.race([
        document.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 1200)),
      ]);
    }

    const [qrImg, bizLogoImg, upiLogoImg, ...appLogoImgs] = await Promise.all([
      loadCanvasImage(params.qrDataUrl),
      cfg.showBusinessLogo && params.businessLogoDataUrl
        ? loadCanvasImage(params.businessLogoDataUrl)
        : Promise.resolve(null),
      cfg.showUpiLogo ? loadCanvasImage(UPI_PRIMARY_LOGO.src) : Promise.resolve(null),
      ...(cfg.showAppLogos
        ? UPI_PAYMENT_APPS.map((app) => loadCanvasImage(app.src))
        : []),
    ]);

    if (!qrImg) return null;

    const W = 1080;
    const padX = 80;
    const innerW = W - padX * 2;
    const cardRadius = Math.round(cfg.borderRadius * 1.65);

    const displayFont = '"Inter Tight", "Inter", system-ui, -apple-system, sans-serif';
    const fontStack = '"Inter", system-ui, -apple-system, sans-serif';
    const monoStack = '"Inter", system-ui, -apple-system, sans-serif';

    // Measure canvas for dynamic exact height so nothing clips
    const measureCanvas = document.createElement('canvas');
    measureCanvas.width = W;
    measureCanvas.height = 100;
    const mctx = measureCanvas.getContext('2d');
    if (!mctx) return null;

    const descText = cfg.showDescription && params.description ? params.description.trim() : '';
    mctx.font = `500 28px ${fontStack}`;
    const descLines = descText ? wrapCanvasText(mctx, descText, innerW - 80).slice(0, 3) : [];

    const instructionSteps = cfg.showInstructions
      ? parseInstructionLines(cfg.instructionsText)
      : [];
    mctx.font = `400 23px ${fontStack}`;
    const wrappedSteps = instructionSteps.map((step) => wrapCanvasText(mctx, step, innerW - 110));

    mctx.font = `500 20px ${fontStack}`;
    const securityLines = cfg.showInstructions
      ? wrapCanvasText(mctx, UPI_SECURITY_NOTICE, innerW - 96)
      : [];

    const footerTrim = cfg.footerText.trim();
    mctx.font = `500 22px ${fontStack}`;
    const footerLines = footerTrim ? wrapCanvasText(mctx, footerTrim, innerW - 60).slice(0, 2) : [];

    // Compute dynamic vertical flow
    let cursorY = 44; // Outer margin + accent strip
    const accentBarH = 16;
    cursorY += accentBarH + 56;

    const hasBizLogo = Boolean(bizLogoImg);
    const bizLogoBoxH = 88;
    const showTopHeader =
      (hasBizLogo && cfg.logoPosition !== 'above-qr') || cfg.showBusinessName;

    if (showTopHeader) {
      if (cfg.logoPosition === 'top-left' && hasBizLogo) {
        cursorY += Math.max(bizLogoBoxH, cfg.showBusinessName ? 54 : 0) + 34;
      } else {
        if (hasBizLogo && cfg.logoPosition === 'top-center') {
          cursorY += bizLogoBoxH + 20;
        }
        if (cfg.showBusinessName) {
          cursorY += 46 + 18;
        }
        cursorY += 10;
      }
    }

    // "SCAN & PAY" + amount + meta
    cursorY += 36; // eyebrow
    cursorY += 96; // amount
    cursorY += 38; // currency / invoice label
    cursorY += 32;

    if (hasBizLogo && cfg.logoPosition === 'above-qr') {
      cursorY += 72 + 24;
    }

    // QR box scaled cleanly from user qrSize (180..280 -> 460..660px at 1080w)
    const qrDrawSize = Math.round(460 + ((cfg.qrSize - 180) / 100) * 200);
    const qrPad = 36;
    const qrBoxSize = qrDrawSize + qrPad * 2;
    cursorY += qrBoxSize + 44;

    // UPI ID + Description
    if (cfg.showUpiId) {
      cursorY += 54 + 14;
    }
    if (descLines.length > 0) {
      cursorY += descLines.length * 36 + 16;
    }

    // Authentic UPI & App Logos Strip
    const showAnyLogos =
      (cfg.showUpiLogo && Boolean(upiLogoImg)) ||
      (cfg.showAppLogos && appLogoImgs.some(Boolean));
    if (showAnyLogos) {
      cursorY += 16 + (cfg.showUpiLogo && upiLogoImg ? 52 : 0);
      if (cfg.showUpiLogo && upiLogoImg && cfg.showAppLogos && appLogoImgs.some(Boolean)) {
        cursorY += 16;
      }
      if (cfg.showAppLogos && appLogoImgs.some(Boolean)) {
        cursorY += 92;
      }
      cursorY += 28;
    }

    // Instructions & Security Notice
    let instructionsBoxH = 0;
    if (cfg.showInstructions) {
      instructionsBoxH += 34 + 38; // padding + heading
      for (const lines of wrappedSteps) {
        instructionsBoxH += lines.length * 30 + 14;
      }
      instructionsBoxH += 16 + securityLines.length * 26 + 44; // security band + bottom pad
      cursorY += instructionsBoxH + 30;
    }

    // Footer
    if (footerLines.length > 0) {
      cursorY += 20 + footerLines.length * 30 + 28;
    }

    cursorY += 44; // Bottom card margin
    const H = cursorY;

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Fill outer backdrop matching website light/dark surfaces
    ctx.fillStyle = darkTheme ? '#05070B' : '#F3F6FA';
    ctx.fillRect(0, 0, W, H);

    // Main Card Container
    const cardX = 32;
    const cardY = 32;
    const cardW = W - 64;
    const cardH = H - 64;

    ctx.save();
    drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, cardRadius);
    ctx.fillStyle = cfg.cardBgColor;
    ctx.fill();
    ctx.clip();

    // Top Accent Strip
    ctx.fillStyle = cfg.accentColor;
    ctx.fillRect(cardX, cardY, cardW, accentBarH);

    // Subtle Card Inner Content
    let y = cardY + accentBarH + 52;
    ctx.textAlign = 'center';

    // Top Header: Business Logo + Name
    if (showTopHeader) {
      if (cfg.logoPosition === 'top-left' && hasBizLogo && bizLogoImg) {
        const lw = bizLogoImg.naturalWidth || 1;
        const lh = bizLogoImg.naturalHeight || 1;
        const maxW = 160;
        const maxH = bizLogoBoxH;
        const ratio = Math.min(maxW / lw, maxH / lh);
        const dw = lw * ratio;
        const dh = lh * ratio;
        const rowH = Math.max(dh, 56);
        const lx = cardX + 56;
        const ly = y + (rowH - dh) / 2;
        if (darkTheme) {
          ctx.fillStyle = 'rgba(255,255,255,0.94)';
          drawRoundedRectPath(ctx, lx - 10, ly - 8, dw + 20, dh + 16, 14);
          ctx.fill();
        }
        ctx.drawImage(bizLogoImg, lx, ly, dw, dh);
        if (cfg.showBusinessName) {
          ctx.textAlign = 'right';
          ctx.fillStyle = cfg.textColor;
          ctx.font = `700 36px ${displayFont}`;
          ctx.fillText(params.payeeName.slice(0, 32), cardX + cardW - 56, y + rowH / 2 + 12);
          ctx.textAlign = 'center';
        }
        y += rowH + 38;
      } else {
        if (hasBizLogo && bizLogoImg && cfg.logoPosition === 'top-center') {
          const lw = bizLogoImg.naturalWidth || 1;
          const lh = bizLogoImg.naturalHeight || 1;
          const ratio = Math.min(240 / lw, bizLogoBoxH / lh);
          const dw = lw * ratio;
          const dh = lh * ratio;
          const lx = (W - dw) / 2;
          if (darkTheme) {
            ctx.fillStyle = 'rgba(255,255,255,0.94)';
            drawRoundedRectPath(ctx, lx - 14, y - 8, dw + 28, dh + 16, 16);
            ctx.fill();
          }
          ctx.drawImage(bizLogoImg, lx, y, dw, dh);
          y += dh + 26;
        }
        if (cfg.showBusinessName) {
          ctx.fillStyle = cfg.textColor;
          ctx.font = `700 42px ${displayFont}`;
          ctx.fillText(params.payeeName.slice(0, 40), W / 2, y + 32);
          y += 58;
        }
        y += 12;
      }
    }

    // SCAN & PAY Eyebrow
    ctx.fillStyle = cfg.accentColor;
    ctx.font = `700 24px ${displayFont}`;
    ctx.fillText('SCAN & PAY', W / 2, y + 22);
    y += 42;

    // Exact Amount
    ctx.fillStyle = cfg.textColor;
    ctx.font = `700 76px ${displayFont}`;
    ctx.fillText(formatInrAmount(params.amount), W / 2, y + 72);
    y += 96;

    // INR + Optional Invoice Ref
    ctx.fillStyle = mutedText;
    ctx.font = `600 24px ${fontStack}`;
    const subMeta =
      cfg.showInvoiceNumber && params.invoiceNumber
        ? `INR · Invoice ${params.invoiceNumber}`
        : 'INR · UPI Payment';
    ctx.fillText(subMeta, W / 2, y + 24);
    y += 58;

    // Optional Logo Above QR
    if (hasBizLogo && bizLogoImg && cfg.logoPosition === 'above-qr') {
      const lw = bizLogoImg.naturalWidth || 1;
      const lh = bizLogoImg.naturalHeight || 1;
      const ratio = Math.min(200 / lw, 68 / lh);
      const dw = lw * ratio;
      const dh = lh * ratio;
      const lx = (W - dw) / 2;
      if (darkTheme) {
        ctx.fillStyle = 'rgba(255,255,255,0.94)';
        drawRoundedRectPath(ctx, lx - 12, y - 6, dw + 24, dh + 12, 12);
        ctx.fill();
      }
      ctx.drawImage(bizLogoImg, lx, y, dw, dh);
      y += dh + 26;
    }

    // QR Plate with clean quiet zone and sharp pixelated rendering
    const qrBoxX = (W - qrBoxSize) / 2;
    const qrBoxY = y;
    ctx.fillStyle = safeQr.light;
    ctx.strokeStyle = subtleBorder;
    ctx.lineWidth = 3;
    drawRoundedRectPath(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, Math.min(32, cardRadius));
    ctx.fill();
    ctx.stroke();

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qrImg, qrBoxX + qrPad, qrBoxY + qrPad, qrDrawSize, qrDrawSize);
    ctx.imageSmoothingEnabled = true;
    y += qrBoxSize + 40;

    // UPI ID Pill/Plate
    if (cfg.showUpiId) {
      ctx.font = `600 26px ${monoStack}`;
      const upiLabel = params.upiId.slice(0, 52);
      const upiW = Math.min(innerW, ctx.measureText(upiLabel).width + 52);
      ctx.fillStyle = softPlate;
      ctx.strokeStyle = subtleBorder;
      ctx.lineWidth = 2;
      drawRoundedRectPath(ctx, (W - upiW) / 2, y, upiW, 54, 999);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = cfg.textColor;
      ctx.fillText(upiLabel, W / 2, y + 36);
      y += 72;
    }

    // Description
    if (descLines.length > 0) {
      ctx.fillStyle = mutedText;
      ctx.font = `500 27px ${fontStack}`;
      for (const line of descLines) {
        ctx.fillText(line, W / 2, y + 24);
        y += 36;
      }
      y += 14;
    }

    // Authentic UPI + Compatible App Logos Strip
    if (showAnyLogos) {
      y += 14;
      if (cfg.showUpiLogo && upiLogoImg) {
        const upiH = 38;
        const upiW = upiH * UPI_PRIMARY_LOGO.aspectRatio;
        const plateW = upiW + 36;
        const plateH = upiH + 18;
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = darkTheme ? 'rgba(255,255,255,0.2)' : 'rgba(15,23,42,0.08)';
        ctx.lineWidth = 1.5;
        drawRoundedRectPath(ctx, (W - plateW) / 2, y, plateW, plateH, 12);
        ctx.fill();
        ctx.stroke();
        ctx.drawImage(upiLogoImg, (W - upiW) / 2, y + 9, upiW, upiH);
        y += plateH + 16;
      }

      const validApps = UPI_PAYMENT_APPS.map((app, i) => ({
        app,
        img: appLogoImgs[i] || null,
      })).filter((entry): entry is { app: VerifiedUpiBrandAsset; img: HTMLImageElement } =>
        Boolean(entry.img)
      );

      if (cfg.showAppLogos && validApps.length > 0) {
        const targetH = 32;
        const gap = 36;
        const items = validApps.map(({ app, img }) => ({
          img,
          w: Math.round(targetH * app.aspectRatio),
          h: targetH,
        }));
        const totalLogosW =
          items.reduce((acc, item) => acc + item.w, 0) + gap * (items.length - 1);
        const stripW = Math.min(cardW - 88, totalLogosW + 64);
        const stripH = 68;
        const stripX = (W - stripW) / 2;

        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = darkTheme ? 'rgba(255,255,255,0.2)' : 'rgba(15,23,42,0.08)';
        ctx.lineWidth = 1.5;
        drawRoundedRectPath(ctx, stripX, y, stripW, stripH, 16);
        ctx.fill();
        ctx.stroke();

        const scale = totalLogosW > stripW - 48 ? (stripW - 48) / totalLogosW : 1;
        const drawnTotalW =
          items.reduce((acc, item) => acc + item.w * scale, 0) + gap * scale * (items.length - 1);
        let lx = (W - drawnTotalW) / 2;
        for (const item of items) {
          const dw = item.w * scale;
          const dh = item.h * scale;
          ctx.drawImage(item.img, lx, y + (stripH - dh) / 2, dw, dh);
          lx += dw + gap * scale;
        }
        y += stripH + 14;
      }
      y += 18;
    }

    // Instructions & Security Notice
    if (cfg.showInstructions) {
      const boxX = cardX + 52;
      const boxW = cardW - 104;
      ctx.fillStyle = softPlate;
      ctx.strokeStyle = subtleBorder;
      ctx.lineWidth = 2;
      drawRoundedRectPath(ctx, boxX, y, boxW, instructionsBoxH, 20);
      ctx.fill();
      ctx.stroke();

      let iy = y + 36;
      ctx.textAlign = 'left';
      ctx.fillStyle = cfg.textColor;
      ctx.font = `700 24px ${displayFont}`;
      ctx.fillText(
        (cfg.instructionsHeading.trim() || DEFAULT_UPI_INSTRUCTIONS_HEADING).slice(0, 60),
        boxX + 32,
        iy + 18
      );
      iy += 42;

      ctx.font = `400 23px ${fontStack}`;
      wrappedSteps.forEach((lines, idx) => {
        ctx.fillStyle = cfg.accentColor;
        ctx.font = `700 21px ${monoStack}`;
        ctx.fillText(String(idx + 1).padStart(2, '0'), boxX + 32, iy + 18);

        ctx.fillStyle = mutedText;
        ctx.font = `400 23px ${fontStack}`;
        lines.forEach((line, li) => {
          ctx.fillText(line, boxX + 74, iy + 18 + li * 30);
        });
        iy += lines.length * 30 + 14;
      });

      // Security Notice Line
      iy += 6;
      ctx.strokeStyle = subtleBorder;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(boxX + 32, iy);
      ctx.lineTo(boxX + boxW - 32, iy);
      ctx.stroke();
      iy += 20;

      ctx.fillStyle = darkTheme ? 'rgba(253, 230, 138, 0.92)' : '#92400E';
      ctx.font = `600 20px ${fontStack}`;
      securityLines.forEach((line) => {
        ctx.fillText(line, boxX + 32, iy + 16);
        iy += 26;
      });

      y += instructionsBoxH + 28;
    }

    // Optional Footer
    if (footerLines.length > 0) {
      ctx.textAlign = 'center';
      ctx.fillStyle = mutedText;
      ctx.font = `500 22px ${fontStack}`;
      footerLines.forEach((line) => {
        ctx.fillText(line, W / 2, y + 22);
        y += 30;
      });
    }

    ctx.restore();

    // Outer card border stroke
    ctx.strokeStyle = subtleBorder;
    ctx.lineWidth = 3;
    drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, cardRadius);
    ctx.stroke();

    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  } catch {
    return null;
  }
}

export interface ResolvedInvoiceUpi {
  state: 'hidden' | 'paid' | 'qr';
  upiId: string;
  payeeName: string;
  qrMode: 'dynamic' | 'static';
  upiUri: string;
  staticQrDataUrl?: string;
  instructions?: string;
  payableAmount: number;
}

export function resolveInvoiceUpi(
  invoice: Pick<
    Invoice,
    'status' | 'outstandingBalance' | 'invoiceNumber' | 'currency' | 'businessSnapshot' | 'upiSnapshot'
  >,
  fallbackSnapshot?: UpiSnapshot
): ResolvedInvoiceUpi {
  const snap = invoice.upiSnapshot ?? fallbackSnapshot;
  if (!snap || !snap.enabled) {
    return {
      state: 'hidden',
      upiId: '',
      payeeName: '',
      qrMode: 'dynamic',
      upiUri: '',
      payableAmount: 0,
    };
  }

  const hasValidVpa = validateUpiId(snap.upiId);
  const hasStaticQr = snap.qrMode === 'static' && Boolean(snap.staticQrDataUrl);
  if (!hasValidVpa && !hasStaticQr) {
    return {
      state: 'hidden',
      upiId: '',
      payeeName: '',
      qrMode: snap.qrMode,
      upiUri: '',
      payableAmount: 0,
    };
  }

  if (invoice.status === 'Paid' || invoice.outstandingBalance <= 0) {
    return {
      state: 'paid',
      upiId: snap.upiId.trim(),
      payeeName: snap.payeeName.trim() || invoice.businessSnapshot.businessName,
      qrMode: snap.qrMode,
      upiUri: '',
      staticQrDataUrl: snap.staticQrDataUrl,
      instructions: snap.instructions,
      payableAmount: 0,
    };
  }

  const payeeName = snap.payeeName.trim() || invoice.businessSnapshot.businessName;
  const upiUri =
    snap.qrMode === 'dynamic' && hasValidVpa
      ? buildUpiUri({
          upiId: snap.upiId,
          payeeName,
          amount: invoice.outstandingBalance,
          invoiceNumber: invoice.invoiceNumber,
          currency: invoice.currency,
        })
      : '';

  if (snap.qrMode === 'dynamic' && !upiUri) {
    return {
      state: 'hidden',
      upiId: snap.upiId,
      payeeName,
      qrMode: snap.qrMode,
      upiUri: '',
      payableAmount: invoice.outstandingBalance,
    };
  }

  return {
    state: 'qr',
    upiId: snap.upiId.trim(),
    payeeName,
    qrMode: snap.qrMode,
    upiUri,
    staticQrDataUrl: snap.staticQrDataUrl,
    instructions: snap.instructions,
    payableAmount: invoice.outstandingBalance,
  };
}

export async function getInvoiceQrImageDataUrl(resolved: ResolvedInvoiceUpi): Promise<string | null> {
  if (resolved.state !== 'qr') return null;
  if (resolved.qrMode === 'static' && resolved.staticQrDataUrl) {
    return (await resolveAssetToDataUrl(resolved.staticQrDataUrl)) || resolved.staticQrDataUrl;
  }
  if (resolved.upiUri) {
    return generateUpiQrDataUrl(resolved.upiUri);
  }
  return null;
}

export function useUpiQrDataUrl(resolved: ResolvedInvoiceUpi): string | null {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (resolved.state !== 'qr') {
      setDataUrl(null);
      return;
    }
    if (resolved.qrMode === 'static' && resolved.staticQrDataUrl) {
      const staticVal = resolved.staticQrDataUrl;
      setDataUrl(isSafeRenderableAssetUrl(staticVal) ? staticVal : null);
      return () => {
        cancelled = true;
      };
    }
    if (!resolved.upiUri) {
      setDataUrl(null);
      return;
    }
    void generateUpiQrDataUrl(resolved.upiUri).then((url) => {
      if (!cancelled) setDataUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [resolved.state, resolved.qrMode, resolved.staticQrDataUrl, resolved.upiUri]);

  return dataUrl;
}
