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

export type UpiQrTemplateId =
  | 'minimal-premium'
  | 'vibrant-modern'
  | 'charcoal-signature';

export interface UpiQrTemplateDefinition {
  id: UpiQrTemplateId;
  wirePresetId: UpiQrPresetId;
  label: string;
  tagline: string;
  description: string;
  cardBgColor: string;
  accentColor: string;
  textColor: string;
  qrFgColor: string;
  qrBgColor: string;
  borderRadius: number;
}

/**
 * Three genuinely distinct layout templates for UPI QR payment cards.
 * Each template maps cleanly to an existing Firestore-validated presetId so live
 * cloud persistence works immediately without weakening firestore.rules.
 */
export const UPI_QR_TEMPLATES: readonly UpiQrTemplateDefinition[] = [
  {
    id: 'minimal-premium',
    wirePresetId: 'minimal-white',
    label: 'Minimal Premium',
    tagline: 'Clean off-white',
    description: 'Off-white surface, charcoal type, and muted-blue accents.',
    cardBgColor: '#FAFBFD',
    accentColor: '#4869B2',
    textColor: '#182235',
    qrFgColor: '#182235',
    qrBgColor: '#FFFFFF',
    borderRadius: 16,
  },
  {
    id: 'vibrant-modern',
    wirePresetId: 'modern-business',
    label: 'Vibrant Modern',
    tagline: 'Blue & cyan',
    description: 'Blue gradient banner with subtle cyan details and framed QR.',
    cardBgColor: '#F7F8FA',
    accentColor: '#3B66B8',
    textColor: '#182235',
    qrFgColor: '#182235',
    qrBgColor: '#FFFFFF',
    borderRadius: 20,
  },
  {
    id: 'charcoal-signature',
    wirePresetId: 'premium-dark',
    label: 'Charcoal Signature',
    tagline: 'Charcoal & white',
    description: 'Charcoal gradient, light type, and crisp white QR plate.',
    cardBgColor: '#20242C',
    accentColor: '#85A2DF',
    textColor: '#F4F6FA',
    qrFgColor: '#182235',
    qrBgColor: '#FFFFFF',
    borderRadius: 20,
  },
] as const;

export function resolveTemplateIdFromPreset(presetId?: UpiQrPresetId | string): UpiQrTemplateId {
  if (presetId === 'premium-dark' || presetId === 'charcoal-signature') {
    return 'charcoal-signature';
  }
  if (
    presetId === 'modern-business' ||
    presetId === 'brand-custom' ||
    presetId === 'vibrant-modern'
  ) {
    return 'vibrant-modern';
  }
  return 'minimal-premium';
}

export function getWirePresetIdForTemplate(templateId: UpiQrTemplateId): UpiQrPresetId {
  if (templateId === 'charcoal-signature') return 'premium-dark';
  if (templateId === 'vibrant-modern') return 'modern-business';
  return 'minimal-white';
}

export interface UpiQrLocalPrefs {
  lastUsedAt?: string;
  lastTemplateId?: UpiQrTemplateId;
  lastPaymentNote?: string;
  rememberCustomAmount?: boolean;
  lastCustomAmount?: number | null;
  design?: UpiQrCardConfig;
}

export function getUpiQrLocalPrefsKey(scopeId?: string | null): string {
  const safeScope = (scopeId || 'sandbox').trim().replace(/[^a-zA-Z0-9_-]/g, '_') || 'sandbox';
  return `invogen:upi-qr-prefs:${safeScope}`;
}

export function loadUpiQrLocalPrefs(scopeId?: string | null): UpiQrLocalPrefs {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(getUpiQrLocalPrefsKey(scopeId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<UpiQrLocalPrefs>;
    if (!parsed || typeof parsed !== 'object') return {};
    const rememberCustomAmount = parsed.rememberCustomAmount === true;
    const lastCustomAmount =
      rememberCustomAmount && typeof parsed.lastCustomAmount === 'number'
        ? sanitizeUpiAmount(parsed.lastCustomAmount)
        : null;
    const lastTemplateId =
      parsed.lastTemplateId &&
      UPI_QR_TEMPLATES.some((t) => t.id === parsed.lastTemplateId)
        ? parsed.lastTemplateId
        : undefined;
    const lastPaymentNote =
      typeof parsed.lastPaymentNote === 'string'
        ? parsed.lastPaymentNote.trim().slice(0, 120)
        : undefined;
    return {
      lastUsedAt: typeof parsed.lastUsedAt === 'string' ? parsed.lastUsedAt : undefined,
      lastTemplateId,
      lastPaymentNote,
      rememberCustomAmount,
      lastCustomAmount,
      design: parsed.design ? sanitizeUpiQrConfig(parsed.design) : undefined,
    };
  } catch {
    return {};
  }
}

export function saveUpiQrLocalPrefs(
  scopeId: string | null | undefined,
  patch: Partial<UpiQrLocalPrefs>
): UpiQrLocalPrefs {
  const current = loadUpiQrLocalPrefs(scopeId);
  const nextRemember =
    typeof patch.rememberCustomAmount === 'boolean'
      ? patch.rememberCustomAmount
      : Boolean(current.rememberCustomAmount);
  const nextAmount = nextRemember
    ? patch.lastCustomAmount !== undefined
      ? patch.lastCustomAmount !== null
        ? sanitizeUpiAmount(patch.lastCustomAmount)
        : null
      : current.lastCustomAmount ?? null
    : null;
  const nextNote =
    patch.lastPaymentNote !== undefined
      ? patch.lastPaymentNote.trim().slice(0, 120)
      : current.lastPaymentNote;
  const next: UpiQrLocalPrefs = {
    lastUsedAt: patch.lastUsedAt ?? current.lastUsedAt ?? new Date().toISOString(),
    lastTemplateId: patch.lastTemplateId ?? current.lastTemplateId,
    lastPaymentNote: nextNote,
    rememberCustomAmount: nextRemember,
    lastCustomAmount: nextAmount,
    design: patch.design ? sanitizeUpiQrConfig(patch.design) : current.design,
  };
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(getUpiQrLocalPrefsKey(scopeId), JSON.stringify(next));
    } catch {
      // Ignore quota or storage restriction errors silently.
    }
  }
  return next;
}

export function clearUpiQrLocalPrefs(scopeId?: string | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(getUpiQrLocalPrefsKey(scopeId));
  } catch {
    // Ignore storage restriction errors.
  }
}

/**
 * Payment amount protection:
 * - Existing pending request -> its exact requested amount.
 * - Linked invoice -> invoice remaining balance (INR only).
 * - New standalone QR -> empty by default; only restores previous amount when user explicitly opted in.
 */
export function resolveInitialUpiAmount(params: {
  requestAmount?: number | null;
  invoice?: { currency: CurrencyCode; outstandingBalance: number } | null;
  prefs?: UpiQrLocalPrefs | null;
}): string {
  if (params.requestAmount !== undefined && params.requestAmount !== null) {
    const safe = sanitizeUpiAmount(params.requestAmount);
    return safe !== null ? String(safe) : '';
  }
  if (params.invoice) {
    return params.invoice.currency === 'INR'
      ? String(params.invoice.outstandingBalance)
      : '';
  }
  if (params.prefs?.rememberCustomAmount && params.prefs.lastCustomAmount) {
    const safe = sanitizeUpiAmount(params.prefs.lastCustomAmount);
    return safe !== null ? String(safe) : '';
  }
  return '';
}

export const UPI_QR_PRESETS: readonly UpiQrPresetDefinition[] = [
  {
    id: 'minimal-white',
    label: 'Minimal Premium',
    description: 'Editorial white card with hairline rules',
    cardBgColor: '#FFFFFF',
    accentColor: '#4869B2',
    textColor: '#182235',
    qrFgColor: '#182235',
    qrBgColor: '#FFFFFF',
    borderRadius: 16,
  },
  {
    id: 'premium-dark',
    label: 'Charcoal Signature',
    description: 'Charcoal gradient with white QR plate',
    cardBgColor: '#20242C',
    accentColor: '#85A2DF',
    textColor: '#F4F6FA',
    qrFgColor: '#182235',
    qrBgColor: '#FFFFFF',
    borderRadius: 20,
  },
  {
    id: 'modern-business',
    label: 'Vibrant Modern',
    description: 'Muted-blue header banner & framed QR',
    cardBgColor: '#F7F8FA',
    accentColor: '#4869B2',
    textColor: '#182235',
    qrFgColor: '#182235',
    qrBgColor: '#FFFFFF',
    borderRadius: 20,
  },
  {
    id: 'brand-custom',
    label: 'Brand Custom',
    description: 'Vibrant layout with custom accent',
    cardBgColor: '#FFFFFF',
    accentColor: '#4869B2',
    textColor: '#182235',
    qrFgColor: '#182235',
    qrBgColor: '#FFFFFF',
    borderRadius: 20,
  },
] as const;

export const DEFAULT_UPI_QR_CONFIG: UpiQrCardConfig = {
  presetId: 'minimal-white',
  cardBgColor: '#FFFFFF',
  accentColor: '#4869B2',
  textColor: '#182235',
  qrFgColor: '#182235',
  qrBgColor: '#FFFFFF',
  borderRadius: 16,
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
  const templateId = resolveTemplateIdFromPreset(cfg.presetId);
  const darkTheme = templateId === 'charcoal-signature' || isDarkColor(cfg.cardBgColor);
  const safeQr = resolveSafeQrColors(cfg.qrFgColor, cfg.qrBgColor);
  const mutedText = darkTheme ? 'rgba(180, 189, 202, 0.92)' : '#667085';
  const subtleBorder = darkTheme ? '#3A414D' : '#E1E5EC';
  const softPlate = darkTheme ? 'rgba(255, 255, 255, 0.05)' : '#F2F4F8';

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

    // Compute exact dynamic vertical flow matching each template's draw routine
    let cursorY = 32; // Top card offset inside canvas backdrop
    const hasBizLogo = Boolean(bizLogoImg);

    const vibrantLogoTopCenter = hasBizLogo && cfg.logoPosition === 'top-center';
    const vibrantLogoTopLeft = hasBizLogo && cfg.logoPosition === 'top-left';
    let vibrantBannerH = 46; // top padding
    if (vibrantLogoTopCenter && bizLogoImg) {
      const lw = bizLogoImg.naturalWidth || 1;
      const lh = bizLogoImg.naturalHeight || 1;
      const ratio = Math.min(180 / lw, 68 / lh);
      vibrantBannerH += lh * ratio + 20;
    }
    if (cfg.showBusinessName) {
      vibrantBannerH += 48;
    } else if (vibrantLogoTopLeft && bizLogoImg) {
      const lw = bizLogoImg.naturalWidth || 1;
      const lh = bizLogoImg.naturalHeight || 1;
      const ratio = Math.min(180 / lw, 68 / lh);
      vibrantBannerH += lh * ratio + 16;
    }
    vibrantBannerH += 36 + 82 + 44; // eyebrow + amount + invoice meta + bottom pad

    if (templateId === 'vibrant-modern') {
      cursorY += vibrantBannerH + 38;
    } else if (templateId === 'minimal-premium') {
      let leftH = 0;
      if (hasBizLogo && bizLogoImg && cfg.logoPosition !== 'above-qr') {
        const lw = bizLogoImg.naturalWidth || 1;
        const lh = bizLogoImg.naturalHeight || 1;
        const ratio = Math.min(160 / lw, 56 / lh);
        leftH += lh * ratio + 14;
      }
      if (cfg.showBusinessName) leftH += 40;
      leftH += 46;
      const rightH = 142;
      cursorY += 52 + Math.max(leftH, rightH) + 42;
    } else {
      // Charcoal Signature
      let darkHeaderH = 56;
      if (hasBizLogo && bizLogoImg && cfg.logoPosition !== 'above-qr') {
        const lw = bizLogoImg.naturalWidth || 1;
        const lh = bizLogoImg.naturalHeight || 1;
        const ratio = Math.min(220 / lw, 72 / lh);
        darkHeaderH += lh * ratio + 28;
      }
      if (cfg.showBusinessName) darkHeaderH += 54;
      darkHeaderH += 38 + 92 + 48; // eyebrow + amount + invoice meta
      cursorY += darkHeaderH;
    }

    if (hasBizLogo && bizLogoImg && cfg.logoPosition === 'above-qr') {
      const lw = bizLogoImg.naturalWidth || 1;
      const lh = bizLogoImg.naturalHeight || 1;
      const ratio = Math.min(200 / lw, 68 / lh);
      cursorY += lh * ratio + 26;
    }

    // QR box scaled cleanly from user qrSize (180..280 -> 460..660px at 1080w)
    const qrDrawSize = Math.round(460 + ((cfg.qrSize - 180) / 100) * 200);
    const qrPad = 36;
    const qrBoxSize = qrDrawSize + qrPad * 2;
    cursorY += qrBoxSize + 40;

    // UPI ID + Description
    if (cfg.showUpiId) {
      cursorY += 72;
    }
    if (descLines.length > 0) {
      cursorY += descLines.length * 36 + 14;
    }

    // Authentic UPI & App Logos Strip
    const showAnyLogos =
      (cfg.showUpiLogo && Boolean(upiLogoImg)) ||
      (cfg.showAppLogos && appLogoImgs.some(Boolean));
    if (showAnyLogos) {
      cursorY += 14;
      if (cfg.showUpiLogo && upiLogoImg) {
        cursorY += 56 + 16; // plateH (38+18) + gap
      }
      if (cfg.showAppLogos && appLogoImgs.some(Boolean)) {
        cursorY += 68 + 14; // stripH + gap
      }
      cursorY += 18;
    }

    // Instructions & Security Notice
    let instructionsBoxH = 0;
    if (cfg.showInstructions) {
      instructionsBoxH += 36 + 42; // top padding + heading
      for (const lines of wrappedSteps) {
        instructionsBoxH += lines.length * 30 + 14;
      }
      instructionsBoxH += 6 + 20 + securityLines.length * 26 + 34; // rule + security band + bottom pad
      cursorY += instructionsBoxH + 28;
    }

    // Footer
    if (footerLines.length > 0) {
      cursorY += footerLines.length * 30 + 24;
    }

    cursorY += 76; // Bottom inner padding (44) + outer card bottom offset (32)
    const H = cursorY;

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Outer backdrop
    ctx.fillStyle = darkTheme ? '#11151C' : '#F7F8FA';
    ctx.fillRect(0, 0, W, H);

    const cardX = 32;
    const cardY = 32;
    const cardW = W - 64;
    const cardH = H - 64;

    ctx.save();
    drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, cardRadius);
    if (templateId === 'charcoal-signature') {
      const grad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + cardH);
      grad.addColorStop(0, '#292D35');
      grad.addColorStop(0.55, '#20242C');
      grad.addColorStop(1, '#303641');
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = cfg.cardBgColor;
    }
    ctx.fill();
    ctx.clip();

    let y = cardY;

    if (templateId === 'vibrant-modern') {
      // Refined blue gradient banner with subtle cyan highlight edge
      const bannerH = vibrantBannerH;
      const vGrad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + bannerH);
      vGrad.addColorStop(0, '#2F4D8C');
      vGrad.addColorStop(0.58, cfg.accentColor || '#3B66B8');
      vGrad.addColorStop(1, '#0E7490');
      ctx.fillStyle = vGrad;
      ctx.fillRect(cardX, cardY, cardW, bannerH);

      // Subtle cyan bottom accent rule
      ctx.fillStyle = '#22D3EE';
      ctx.fillRect(cardX, cardY + bannerH - 4, cardW, 4);

      let by = cardY + 46;
      if (hasBizLogo && bizLogoImg && cfg.logoPosition !== 'above-qr') {
        const lw = bizLogoImg.naturalWidth || 1;
        const lh = bizLogoImg.naturalHeight || 1;
        const ratio = Math.min(180 / lw, 68 / lh);
        const dw = lw * ratio;
        const dh = lh * ratio;
        const lx = cfg.logoPosition === 'top-left' ? cardX + 52 : (W - dw) / 2;
        ctx.fillStyle = 'rgba(255,255,255,0.96)';
        drawRoundedRectPath(ctx, lx - 12, by - 6, dw + 24, dh + 12, 12);
        ctx.fill();
        ctx.drawImage(bizLogoImg, lx, by, dw, dh);
        by += cfg.logoPosition === 'top-left' ? (cfg.showBusinessName ? 0 : dh + 16) : dh + 20;
      }

      if (cfg.showBusinessName) {
        ctx.textAlign = cfg.logoPosition === 'top-left' && hasBizLogo ? 'right' : 'center';
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `600 32px ${displayFont}`;
        ctx.fillText(
          params.payeeName.slice(0, 34),
          cfg.logoPosition === 'top-left' && hasBizLogo ? cardX + cardW - 52 : W / 2,
          by + 28
        );
        by += 48;
      }

      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,0.82)';
      ctx.font = `600 20px ${displayFont}`;
      ctx.fillText('SCAN & PAY VIA UPI', W / 2, by + 20);
      by += 36;

      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 72px ${displayFont}`;
      ctx.fillText(formatInrAmount(params.amount), W / 2, by + 66);
      by += 82;

      ctx.fillStyle = 'rgba(255,255,255,0.86)';
      ctx.font = `500 22px ${fontStack}`;
      ctx.fillText(
        cfg.showInvoiceNumber && params.invoiceNumber
          ? `INR · Invoice ${params.invoiceNumber}`
          : 'INR · Instant Payment',
        W / 2,
        by + 16
      );

      y = cardY + bannerH + 38;
    } else if (templateId === 'minimal-premium') {
      // Hairline top rule + crisp split editorial header
      ctx.fillStyle = cfg.accentColor;
      ctx.fillRect(cardX, cardY, cardW, 8);
      y = cardY + 52;

      ctx.textAlign = 'left';
      let leftY = y;
      if (hasBizLogo && bizLogoImg && cfg.logoPosition !== 'above-qr') {
        const lw = bizLogoImg.naturalWidth || 1;
        const lh = bizLogoImg.naturalHeight || 1;
        const ratio = Math.min(160 / lw, 56 / lh);
        const dw = lw * ratio;
        const dh = lh * ratio;
        ctx.drawImage(bizLogoImg, cardX + 56, leftY, dw, dh);
        leftY += dh + 14;
      }
      if (cfg.showBusinessName) {
        ctx.fillStyle = cfg.textColor;
        ctx.font = `600 32px ${displayFont}`;
        ctx.fillText(params.payeeName.slice(0, 26), cardX + 56, leftY + 26);
        leftY += 40;
      }
      ctx.fillStyle = mutedText;
      ctx.font = `500 22px ${fontStack}`;
      ctx.fillText(
        cfg.showInvoiceNumber && params.invoiceNumber
          ? `Invoice ${params.invoiceNumber}`
          : 'UPI Payment Request',
        cardX + 56,
        leftY + 18
      );

      ctx.textAlign = 'right';
      ctx.fillStyle = cfg.accentColor;
      ctx.font = `600 18px ${displayFont}`;
      ctx.fillText('AMOUNT DUE', cardX + cardW - 56, y + 20);
      ctx.fillStyle = cfg.textColor;
      ctx.font = `700 60px ${displayFont}`;
      ctx.fillText(formatInrAmount(params.amount), cardX + cardW - 56, y + 84);
      ctx.fillStyle = mutedText;
      ctx.font = `500 20px ${fontStack}`;
      ctx.fillText('INR', cardX + cardW - 56, y + 114);

      y = Math.max(leftY + 46, y + 142);
      ctx.strokeStyle = subtleBorder;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cardX + 56, y);
      ctx.lineTo(cardX + cardW - 56, y);
      ctx.stroke();
      y += 42;
      ctx.textAlign = 'center';
    } else {
      // Charcoal Signature — executive dark gradient with metallic hierarchy
      ctx.fillStyle = cfg.accentColor;
      ctx.fillRect(cardX, cardY, cardW, 6);
      y = cardY + 56;
      ctx.textAlign = 'center';

      if (hasBizLogo && bizLogoImg && cfg.logoPosition !== 'above-qr') {
        const lw = bizLogoImg.naturalWidth || 1;
        const lh = bizLogoImg.naturalHeight || 1;
        const ratio = Math.min(220 / lw, 72 / lh);
        const dw = lw * ratio;
        const dh = lh * ratio;
        const lx = (W - dw) / 2;
        ctx.fillStyle = 'rgba(255,255,255,0.96)';
        drawRoundedRectPath(ctx, lx - 14, y - 8, dw + 28, dh + 16, 14);
        ctx.fill();
        ctx.drawImage(bizLogoImg, lx, y, dw, dh);
        y += dh + 28;
      }
      if (cfg.showBusinessName) {
        ctx.fillStyle = '#F4F6FA';
        ctx.font = `600 38px ${displayFont}`;
        ctx.fillText(params.payeeName.slice(0, 36), W / 2, y + 30);
        y += 54;
      }

      ctx.fillStyle = cfg.accentColor;
      ctx.font = `600 20px ${displayFont}`;
      ctx.fillText('EXECUTIVE PAYMENT CARD', W / 2, y + 20);
      y += 38;

      ctx.fillStyle = '#F4F6FA';
      ctx.font = `700 76px ${displayFont}`;
      ctx.fillText(formatInrAmount(params.amount), W / 2, y + 70);
      y += 92;

      ctx.fillStyle = '#B4BDCA';
      ctx.font = `500 22px ${fontStack}`;
      ctx.fillText(
        cfg.showInvoiceNumber && params.invoiceNumber
          ? `INR · Invoice ${params.invoiceNumber}`
          : 'INR · Verified UPI Payment',
        W / 2,
        y + 20
      );
      y += 48;
    }

    // Optional Logo Above QR
    if (hasBizLogo && bizLogoImg && cfg.logoPosition === 'above-qr') {
      const lw = bizLogoImg.naturalWidth || 1;
      const lh = bizLogoImg.naturalHeight || 1;
      const ratio = Math.min(200 / lw, 68 / lh);
      const dw = lw * ratio;
      const dh = lh * ratio;
      const lx = (W - dw) / 2;
      if (darkTheme) {
        ctx.fillStyle = 'rgba(255,255,255,0.96)';
        drawRoundedRectPath(ctx, lx - 12, y - 6, dw + 24, dh + 12, 12);
        ctx.fill();
      }
      ctx.drawImage(bizLogoImg, lx, y, dw, dh);
      y += dh + 26;
    }

    // Isolated high-contrast QR plate (NEVER on dark gradient)
    const qrBoxX = (W - qrBoxSize) / 2;
    const qrBoxY = y;
    ctx.fillStyle = safeQr.light;
    ctx.strokeStyle =
      templateId === 'charcoal-signature'
        ? '#FFFFFF'
        : templateId === 'vibrant-modern'
          ? cfg.accentColor
          : subtleBorder;
    ctx.lineWidth = templateId === 'vibrant-modern' ? 3 : 2;
    drawRoundedRectPath(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 20);
    ctx.fill();
    ctx.stroke();

    // Subtle cyan corner brackets for Vibrant Modern framed stage
    if (templateId === 'vibrant-modern') {
      const bLen = 28;
      const pad = -10;
      ctx.strokeStyle = '#06B6D4';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      // Top-left
      ctx.beginPath();
      ctx.moveTo(qrBoxX + pad, qrBoxY + pad + bLen);
      ctx.lineTo(qrBoxX + pad, qrBoxY + pad);
      ctx.lineTo(qrBoxX + pad + bLen, qrBoxY + pad);
      ctx.stroke();
      // Top-right
      ctx.beginPath();
      ctx.moveTo(qrBoxX + qrBoxSize - pad - bLen, qrBoxY + pad);
      ctx.lineTo(qrBoxX + qrBoxSize - pad, qrBoxY + pad);
      ctx.lineTo(qrBoxX + qrBoxSize - pad, qrBoxY + pad + bLen);
      ctx.stroke();
      // Bottom-left
      ctx.beginPath();
      ctx.moveTo(qrBoxX + pad, qrBoxY + qrBoxSize - pad - bLen);
      ctx.lineTo(qrBoxX + pad, qrBoxY + qrBoxSize - pad);
      ctx.lineTo(qrBoxX + pad + bLen, qrBoxY + qrBoxSize - pad);
      ctx.stroke();
      // Bottom-right
      ctx.beginPath();
      ctx.moveTo(qrBoxX + qrBoxSize - pad - bLen, qrBoxY + qrBoxSize - pad);
      ctx.lineTo(qrBoxX + qrBoxSize - pad, qrBoxY + qrBoxSize - pad);
      ctx.lineTo(qrBoxX + qrBoxSize - pad, qrBoxY + qrBoxSize - pad - bLen);
      ctx.stroke();
    }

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
