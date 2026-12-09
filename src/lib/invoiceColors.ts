import type { InvoiceColorTheme, InvoiceTemplateId } from '../types/models';

export interface InvoiceColorPreset {
  id: string;
  name: string;
  hex: string;
}

export function normalizeHexColor(value: string | undefined, fallback = '#171918'): string {
  if (!value) return fallback;
  const trimmed = value.trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9A-Fa-f]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = normalizeHexColor(hex).slice(1);
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [r, g, b];
}

export function mixHex(hexA: string, hexB: string, ratioB = 0.5): string {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const t = Math.max(0, Math.min(1, ratioB));
  const r = Math.round(r1 * (1 - t) + r2 * t);
  const g = Math.round(g1 * (1 - t) + g2 * t);
  const b = Math.round(b1 * (1 - t) + b2 * t);
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

export function mixWithWhite(hex: string, whiteRatio = 0.92): string {
  return mixHex(hex, '#FFFFFF', whiteRatio);
}

export function mixWithWhiteRgb(hex: string, whiteRatio = 0.92): [number, number, number] {
  const [r, g, b] = hexToRgb(hex);
  return [
    Math.round(r * (1 - whiteRatio) + 255 * whiteRatio),
    Math.round(g * (1 - whiteRatio) + 255 * whiteRatio),
    Math.round(b * (1 - whiteRatio) + 255 * whiteRatio),
  ];
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function getContrastTextHex(bgHex: string): string {
  return relativeLuminance(bgHex) > 0.42 ? '#141917' : '#FFFFFF';
}

export function getContrastTextRgb(bgHex: string): [number, number, number] {
  return hexToRgb(getContrastTextHex(bgHex));
}

export function buildThemeFromPrimary(
  primaryHex: string,
  name = 'Custom Theme',
  overrides?: Partial<InvoiceColorTheme>
): InvoiceColorTheme {
  const primary = normalizeHexColor(primaryHex, '#1E3A5F');
  const darkPrimary = normalizeHexColor(overrides?.darkPrimary, mixHex(primary, '#0B1016', 0.42));
  const secondary = normalizeHexColor(overrides?.secondary, mixHex(primary, '#FFFFFF', 0.34));
  const lightBg = normalizeHexColor(overrides?.lightBg, mixWithWhite(primary, 0.93));
  const surface = normalizeHexColor(overrides?.surface, mixWithWhite(primary, 0.965));
  const tableHeader = normalizeHexColor(overrides?.tableHeader, primary);
  const totalHighlight = normalizeHexColor(overrides?.totalHighlight, darkPrimary);
  const border = normalizeHexColor(overrides?.border, mixWithWhite(primary, 0.76));
  const textPrimary = normalizeHexColor(overrides?.textPrimary, '#141917');
  const textInverse = normalizeHexColor(overrides?.textInverse, getContrastTextHex(totalHighlight));

  return {
    ...(overrides?.presetId ? { presetId: overrides.presetId } : {}),
    name: (overrides?.name ?? name).trim() || 'Custom Theme',
    primary,
    darkPrimary,
    secondary,
    lightBg,
    surface,
    tableHeader,
    totalHighlight,
    border,
    textPrimary,
    textInverse,
  };
}

export const INVOICE_THEME_PRESETS: InvoiceColorTheme[] = [
  buildThemeFromPrimary('#181B1A', 'Classic Black', {
    presetId: 'classic-black',
    darkPrimary: '#111413',
    secondary: '#525855',
    lightBg: '#F4F5F4',
    surface: '#F9FAF9',
    tableHeader: '#181B1A',
    totalHighlight: '#111413',
    border: '#D4D9D5',
  }),
  buildThemeFromPrimary('#1E3A5F', 'Navy Blue', {
    presetId: 'navy-blue',
    darkPrimary: '#13263E',
    secondary: '#5B82AC',
    lightBg: '#EEF3F8',
    surface: '#F7F9FC',
    tableHeader: '#1E3A5F',
    totalHighlight: '#13263E',
    border: '#C6D4E3',
  }),
  buildThemeFromPrimary('#5489AA', 'Sky Blue', {
    presetId: 'sky-blue',
    darkPrimary: '#355D77',
    secondary: '#7DB0CE',
    lightBg: '#EBF3F8',
    surface: '#F5F9FC',
    tableHeader: '#355D77',
    totalHighlight: '#5489AA',
    border: '#C5DAE7',
  }),
  buildThemeFromPrimary('#1D4ED8', 'Royal Blue', {
    presetId: 'royal-blue',
    darkPrimary: '#163596',
    secondary: '#6086F2',
    lightBg: '#EEF2FD',
    surface: '#F7F9FE',
    tableHeader: '#1D4ED8',
    totalHighlight: '#163596',
    border: '#C9D6FA',
  }),
  buildThemeFromPrimary('#1E4D3B', 'Forest Green', {
    presetId: 'forest-green',
    darkPrimary: '#123125',
    secondary: '#4C846E',
    lightBg: '#ECF3F0',
    surface: '#F6FAF8',
    tableHeader: '#1E4D3B',
    totalHighlight: '#123125',
    border: '#C4D9CF',
  }),
  buildThemeFromPrimary('#047857', 'Emerald Green', {
    presetId: 'emerald-green',
    darkPrimary: '#04543D',
    secondary: '#3CA483',
    lightBg: '#EAF6F2',
    surface: '#F5FBF9',
    tableHeader: '#047857',
    totalHighlight: '#04543D',
    border: '#BFE4D7',
  }),
  buildThemeFromPrimary('#6D1D2F', 'Burgundy Red', {
    presetId: 'burgundy-red',
    darkPrimary: '#4B121F',
    secondary: '#A64D61',
    lightBg: '#F8EEF0',
    surface: '#FCF6F7',
    tableHeader: '#6D1D2F',
    totalHighlight: '#4B121F',
    border: '#E4C6CD',
  }),
  buildThemeFromPrimary('#991B1B', 'Crimson Red', {
    presetId: 'crimson-red',
    darkPrimary: '#6D1111',
    secondary: '#C75858',
    lightBg: '#FBEFEF',
    surface: '#FDF7F7',
    tableHeader: '#991B1B',
    totalHighlight: '#6D1111',
    border: '#EBC8C8',
  }),
  buildThemeFromPrimary('#3F4542', 'Charcoal Grey', {
    presetId: 'charcoal-grey',
    darkPrimary: '#262A28',
    secondary: '#767D79',
    lightBg: '#F1F3F2',
    surface: '#F8F9F8',
    tableHeader: '#3F4542',
    totalHighlight: '#262A28',
    border: '#D1D5D3',
  }),
  buildThemeFromPrimary('#6B4423', 'Warm Brown', {
    presetId: 'warm-brown',
    darkPrimary: '#492D16',
    secondary: '#A2754F',
    lightBg: '#F6F1EC',
    surface: '#FBF8F5',
    tableHeader: '#6B4423',
    totalHighlight: '#492D16',
    border: '#E1D2C5',
  }),
];

export const INVOICE_PRESET_COLORS: InvoiceColorPreset[] = INVOICE_THEME_PRESETS.map((t) => ({
  id: t.presetId ?? t.name.toLowerCase().replace(/\s+/g, '-'),
  name: t.name,
  hex: t.primary,
}));

export const GRADIENT_STUDIO_DEFAULT_THEME: InvoiceColorTheme = buildThemeFromPrimary(
  '#7C3AED',
  'Studio Sunset',
  {
    presetId: 'studio-sunset',
    darkPrimary: '#5B21B6',
    secondary: '#F43F5E',
    lightBg: '#F3EEFC',
    surface: '#F9F6FE',
    tableHeader: '#7C3AED',
    totalHighlight: '#7C3AED',
    border: '#DDD6FE',
  }
);

export const VALID_TEMPLATE_IDS: readonly InvoiceTemplateId[] = [
  'bold-statement',
  'minimal-editorial',
  'modern-card',
  'editorial-split',
  'gradient-studio',
  'framed-qr',
] as const;

export function normalizeTemplateId(templateId?: string | null): InvoiceTemplateId {
  if (templateId && (VALID_TEMPLATE_IDS as readonly string[]).includes(templateId)) {
    return templateId as InvoiceTemplateId;
  }
  if (templateId === 'creative-agency') {
    return 'gradient-studio';
  }
  return 'minimal-editorial';
}

export const TEMPLATE_DEFAULT_THEMES: Record<InvoiceTemplateId, InvoiceColorTheme> = {
  'bold-statement': INVOICE_THEME_PRESETS[1], // Navy Blue
  'minimal-editorial': INVOICE_THEME_PRESETS[0], // Classic Black
  'modern-card': INVOICE_THEME_PRESETS[2], // Sky Blue
  'editorial-split': INVOICE_THEME_PRESETS[0], // Classic Black
  'gradient-studio': GRADIENT_STUDIO_DEFAULT_THEME, // Studio Sunset
  'framed-qr': INVOICE_THEME_PRESETS[8], // Charcoal Grey
};

export const TEMPLATE_DEFAULT_COLORS: Record<InvoiceTemplateId, string> = {
  'bold-statement': TEMPLATE_DEFAULT_THEMES['bold-statement'].primary,
  'minimal-editorial': TEMPLATE_DEFAULT_THEMES['minimal-editorial'].primary,
  'modern-card': TEMPLATE_DEFAULT_THEMES['modern-card'].primary,
  'editorial-split': TEMPLATE_DEFAULT_THEMES['editorial-split'].primary,
  'gradient-studio': TEMPLATE_DEFAULT_THEMES['gradient-studio'].primary,
  'framed-qr': TEMPLATE_DEFAULT_THEMES['framed-qr'].primary,
};

export function findPresetThemeById(presetId?: string): InvoiceColorTheme | undefined {
  if (!presetId) return undefined;
  return INVOICE_THEME_PRESETS.find((t) => t.presetId === presetId);
}

export function findPresetThemeByPrimary(hex?: string): InvoiceColorTheme | undefined {
  if (!hex) return undefined;
  const clean = normalizeHexColor(hex, '');
  if (!clean) return undefined;
  return INVOICE_THEME_PRESETS.find((t) => t.primary === clean);
}

export function resolveInvoiceTheme(
  templateId: InvoiceTemplateId | string | undefined,
  colorTheme?: Partial<InvoiceColorTheme> | null,
  legacyAccentColor?: string
): InvoiceColorTheme {
  const safeTemplateId = normalizeTemplateId(templateId);
  const templateDefault = TEMPLATE_DEFAULT_THEMES[safeTemplateId] ?? INVOICE_THEME_PRESETS[0];

  if (colorTheme && colorTheme.primary) {
    const primary = normalizeHexColor(colorTheme.primary, templateDefault.primary);
    return buildThemeFromPrimary(primary, colorTheme.name || 'Custom Theme', {
      presetId: colorTheme.presetId,
      name: colorTheme.name || 'Custom Theme',
      darkPrimary: colorTheme.darkPrimary,
      secondary: colorTheme.secondary,
      lightBg: colorTheme.lightBg,
      surface: colorTheme.surface,
      tableHeader: colorTheme.tableHeader,
      totalHighlight: colorTheme.totalHighlight,
      border: colorTheme.border,
      textPrimary: colorTheme.textPrimary,
      textInverse: colorTheme.textInverse,
    });
  }

  if (legacyAccentColor) {
    const clean = normalizeHexColor(legacyAccentColor, '');
    if (clean) {
      const preset = findPresetThemeByPrimary(clean);
      if (preset) return preset;
      return buildThemeFromPrimary(clean, 'Custom Accent');
    }
  }

  return templateDefault;
}

export function resolveInvoiceAccentColor(
  templateId: InvoiceTemplateId | string | undefined,
  customAccent?: string
): string {
  const safeTemplateId = normalizeTemplateId(templateId);
  const def = TEMPLATE_DEFAULT_COLORS[safeTemplateId] ?? '#181B1A';
  return normalizeHexColor(customAccent, def);
}

export function cleanColorThemeForStorage(theme?: InvoiceColorTheme | null): InvoiceColorTheme | undefined {
  if (!theme || !theme.primary) return undefined;
  const resolved = buildThemeFromPrimary(theme.primary, theme.name, theme);
  const out: InvoiceColorTheme = {
    name: resolved.name.slice(0, 60),
    primary: resolved.primary,
    darkPrimary: resolved.darkPrimary,
    secondary: resolved.secondary,
    lightBg: resolved.lightBg,
    surface: resolved.surface,
    tableHeader: resolved.tableHeader,
    totalHighlight: resolved.totalHighlight,
    border: resolved.border,
    textPrimary: resolved.textPrimary,
    textInverse: resolved.textInverse,
  };
  if (resolved.presetId) {
    out.presetId = resolved.presetId.slice(0, 48);
  }
  return out;
}

export function areColorThemesEqual(
  a?: Partial<InvoiceColorTheme> | null,
  b?: Partial<InvoiceColorTheme> | null
): boolean {
  if (!a || !b) return false;
  return (
    normalizeHexColor(a.primary, '') === normalizeHexColor(b.primary, '') &&
    normalizeHexColor(a.tableHeader, '') === normalizeHexColor(b.tableHeader, '') &&
    normalizeHexColor(a.totalHighlight, '') === normalizeHexColor(b.totalHighlight, '') &&
    normalizeHexColor(a.lightBg, '') === normalizeHexColor(b.lightBg, '')
  );
}

export function isDefaultThemeForTemplate(
  templateId: InvoiceTemplateId | string | undefined,
  colorTheme?: Partial<InvoiceColorTheme> | null,
  legacyAccentColor?: string
): boolean {
  const safeId = normalizeTemplateId(templateId);
  const templateDefault = TEMPLATE_DEFAULT_THEMES[safeId];
  if (colorTheme?.primary) {
    return areColorThemesEqual(colorTheme, templateDefault);
  }
  if (legacyAccentColor) {
    const clean = normalizeHexColor(legacyAccentColor, '');
    return !clean || clean === templateDefault.primary;
  }
  return true;
}
