import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  convertMoney,
  formatRateAttribution,
  getExchangeRateRatio,
  type ExchangeRatesResponse,
} from './exchangeRates';

const SAMPLE_RATES: ExchangeRatesResponse = {
  base: 'USD',
  provider: 'open.er-api.com',
  updatedAt: '2026-12-08T00:00:00Z',
  rates: {
    USD: 1,
    INR: 85,
    EUR: 0.9,
    JPY: 150,
  },
};

describe('exchangeRates helpers', () => {
  it('returns 1:1 ratio and unscaled amount for identical currencies', () => {
    assert.equal(getExchangeRateRatio('INR', 'INR', null), 1);
    assert.equal(convertMoney(1234.56, 'USD', 'USD', SAMPLE_RATES), 1234.56);
  });

  it('converts base-to-target, target-to-base, and cross-currency amounts accurately', () => {
    assert.equal(convertMoney(100, 'USD', 'INR', SAMPLE_RATES), 8500);
    assert.equal(convertMoney(8500, 'INR', 'USD', SAMPLE_RATES), 100);
    // Cross rate: EUR -> INR = (85 / 0.9) * 90 = 8500
    assert.equal(convertMoney(90, 'EUR', 'INR', SAMPLE_RATES), 8500);
    // Zero-decimal currency rounding (JPY)
    assert.equal(convertMoney(10.5, 'USD', 'JPY', SAMPLE_RATES), 1575);
  });

  it('returns null cleanly when rates data or target pair is missing', () => {
    assert.equal(convertMoney(500, 'USD', 'INR', null), null);
    assert.equal(getExchangeRateRatio('USD', 'AED', SAMPLE_RATES), null);
  });

  it('formats attribution labels for cross-currency conversions', () => {
    const label = formatRateAttribution('USD', 'INR', SAMPLE_RATES);
    assert.ok(label?.includes('1 USD ='));
    assert.ok(label?.includes('85.00'));
    assert.equal(formatRateAttribution('INR', 'INR', SAMPLE_RATES), null);
  });
});
