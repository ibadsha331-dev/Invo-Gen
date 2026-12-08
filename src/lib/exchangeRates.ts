import { CURRENCIES, formatMoney } from './currencies';
import { roundCurrency } from './finance';
import type { CurrencyCode } from '../types/models';

export interface ExchangeRatesResponse {
  base: CurrencyCode;
  provider: string;
  updatedAt: string;
  nextUpdateAt?: string;
  rates: Record<string, number>;
}

const CLIENT_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour client cache (server holds 6h cache)
const memoryCache = new Map<string, { fetchedAt: number; data: ExchangeRatesResponse }>();

function readSessionCache(base: CurrencyCode): ExchangeRatesResponse | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(`ig_rates_${base}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { fetchedAt: number; data: ExchangeRatesResponse };
    if (Date.now() - parsed.fetchedAt < CLIENT_CACHE_TTL_MS && parsed.data?.rates) {
      return parsed.data;
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function writeSessionCache(base: CurrencyCode, data: ExchangeRatesResponse): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      `ig_rates_${base}`,
      JSON.stringify({ fetchedAt: Date.now(), data })
    );
  } catch {
    // Ignore quota errors
  }
}

export async function fetchExchangeRates(
  baseCurrency: CurrencyCode,
  options?: { forceRefresh?: boolean }
): Promise<ExchangeRatesResponse> {
  if (!options?.forceRefresh) {
    const mem = memoryCache.get(baseCurrency);
    if (mem && Date.now() - mem.fetchedAt < CLIENT_CACHE_TTL_MS) {
      return mem.data;
    }
    const sess = readSessionCache(baseCurrency);
    if (sess) {
      memoryCache.set(baseCurrency, { fetchedAt: Date.now(), data: sess });
      return sess;
    }
  }

  const resp = await fetch(`/api/exchange-rates?base=${encodeURIComponent(baseCurrency)}`);
  let body: ExchangeRatesResponse | { error?: string } | null = null;
  try {
    body = (await resp.json()) as ExchangeRatesResponse | { error?: string };
  } catch {
    body = null;
  }

  if (!resp.ok || !body || !('rates' in body)) {
    const errMsg =
      body && 'error' in body && body.error
        ? body.error
        : `Exchange rate lookup failed (HTTP ${resp.status})`;
    throw new Error(errMsg);
  }

  memoryCache.set(baseCurrency, { fetchedAt: Date.now(), data: body });
  writeSessionCache(baseCurrency, body);
  return body;
}

export function getExchangeRateRatio(
  fromCurrency: CurrencyCode,
  toCurrency: CurrencyCode,
  ratesData: ExchangeRatesResponse | null
): number | null {
  if (fromCurrency === toCurrency) return 1;
  if (!ratesData || !ratesData.rates) return null;

  const { base, rates } = ratesData;
  if (base === fromCurrency) {
    const r = rates[toCurrency];
    return typeof r === 'number' && r > 0 ? r : null;
  }
  if (base === toCurrency) {
    const r = rates[fromCurrency];
    return typeof r === 'number' && r > 0 ? 1 / r : null;
  }
  const rFrom = rates[fromCurrency];
  const rTo = rates[toCurrency];
  if (typeof rFrom === 'number' && rFrom > 0 && typeof rTo === 'number' && rTo > 0) {
    return rTo / rFrom;
  }
  return null;
}

export function convertMoney(
  amount: number,
  fromCurrency: CurrencyCode,
  toCurrency: CurrencyCode,
  ratesData: ExchangeRatesResponse | null
): number | null {
  if (fromCurrency === toCurrency) {
    return roundCurrency(amount, toCurrency);
  }
  const ratio = getExchangeRateRatio(fromCurrency, toCurrency, ratesData);
  if (ratio === null) return null;
  return roundCurrency(amount * ratio, toCurrency);
}

export function formatRateDateLabel(updatedAt?: string): string {
  if (!updatedAt) return 'Live';
  const dt = new Date(updatedAt);
  if (Number.isNaN(dt.getTime())) return updatedAt;
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatRateAttribution(
  fromCurrency: CurrencyCode,
  toCurrency: CurrencyCode,
  ratesData: ExchangeRatesResponse | null
): string | null {
  if (!ratesData || fromCurrency === toCurrency) return null;
  const ratio = getExchangeRateRatio(fromCurrency, toCurrency, ratesData);
  if (ratio === null) return null;
  const sym = CURRENCIES[toCurrency]?.symbol || `${toCurrency} `;
  const formattedTarget =
    ratio >= 10 ? formatMoney(ratio, toCurrency) : `${sym}${ratio.toFixed(4)}`;
  return `1 ${fromCurrency} = ${formattedTarget} · Updated ${formatRateDateLabel(ratesData.updatedAt)}`;
}
