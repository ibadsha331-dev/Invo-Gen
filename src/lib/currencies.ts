import type { CurrencyCode } from '../types/models';

export interface CurrencyMeta {
  code: CurrencyCode;
  name: string;
  symbol: string;
  decimals: number;
  locale: string;
}

export const CURRENCIES: Record<CurrencyCode, CurrencyMeta> = {
  INR: { code: 'INR', name: 'Indian Rupee', symbol: '₹', decimals: 2, locale: 'en-IN' },
  USD: { code: 'USD', name: 'US Dollar', symbol: '$', decimals: 2, locale: 'en-US' },
  EUR: { code: 'EUR', name: 'Euro', symbol: '€', decimals: 2, locale: 'en-IE' },
  GBP: { code: 'GBP', name: 'British Pound', symbol: '£', decimals: 2, locale: 'en-GB' },
  AED: { code: 'AED', name: 'UAE Dirham', symbol: 'AED ', decimals: 2, locale: 'en-AE' },
  SAR: { code: 'SAR', name: 'Saudi Riyal', symbol: 'SAR ', decimals: 2, locale: 'en-SA' },
  CAD: { code: 'CAD', name: 'Canadian Dollar', symbol: 'CA$', decimals: 2, locale: 'en-CA' },
  AUD: { code: 'AUD', name: 'Australian Dollar', symbol: 'A$', decimals: 2, locale: 'en-AU' },
  SGD: { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$', decimals: 2, locale: 'en-SG' },
  JPY: { code: 'JPY', name: 'Japanese Yen', symbol: '¥', decimals: 0, locale: 'ja-JP' },
  CHF: { code: 'CHF', name: 'Swiss Franc', symbol: 'CHF ', decimals: 2, locale: 'de-CH' },
  NZD: { code: 'NZD', name: 'New Zealand Dollar', symbol: 'NZ$', decimals: 2, locale: 'en-NZ' },
};

export const CURRENCY_LIST: CurrencyMeta[] = Object.values(CURRENCIES);

export function getCurrencyMeta(code: CurrencyCode | string): CurrencyMeta {
  return CURRENCIES[(code as CurrencyCode)] ?? CURRENCIES.INR;
}

export function formatMoney(amount: number, currency: CurrencyCode = 'INR'): string {
  const meta = getCurrencyMeta(currency);
  const safe = Number.isFinite(amount) ? amount : 0;
  const formattedNumber = new Intl.NumberFormat(meta.locale, {
    minimumFractionDigits: meta.decimals,
    maximumFractionDigits: meta.decimals,
  }).format(safe);
  return `${meta.symbol}${formattedNumber}`;
}

export function formatMoneyPdf(amount: number, currency: CurrencyCode = 'INR'): string {
  // jsPDF standard Helvetica font lacks ₹ and some extended Unicode symbols reliably;
  // use ASCII-safe currency codes when non-Latin symbol is present.
  const meta = getCurrencyMeta(currency);
  const safe = Number.isFinite(amount) ? amount : 0;
  const formattedNumber = new Intl.NumberFormat(meta.locale, {
    minimumFractionDigits: meta.decimals,
    maximumFractionDigits: meta.decimals,
  }).format(safe);
  const pdfSafeSymbols: Partial<Record<CurrencyCode, string>> = {
    INR: 'INR ',
    AED: 'AED ',
    SAR: 'SAR ',
    JPY: 'JPY ',
    CHF: 'CHF ',
  };
  const prefix = pdfSafeSymbols[meta.code] ?? meta.symbol;
  return `${prefix}${formattedNumber}`;
}
