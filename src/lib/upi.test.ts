import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_UPI_QR_CONFIG,
  MAX_UPI_AMOUNT,
  UPI_PAYMENT_APPS,
  UPI_PRIMARY_LOGO,
  UPI_QR_PRESETS,
  UPI_QR_TEMPLATES,
  buildUpiUri,
  clearUpiQrLocalPrefs,
  computeContrastRatio,
  formatInrAmount,
  generateUpiQrDataUrl,
  getUpiQrLocalPrefsKey,
  getWirePresetIdForTemplate,
  loadUpiQrLocalPrefs,
  parseInstructionLines,
  resolveInitialUpiAmount,
  resolveInvoiceUpi,
  resolveSafeQrColors,
  resolveTemplateIdFromPreset,
  sanitizeUpiAmount,
  sanitizeUpiQrConfig,
  saveUpiQrLocalPrefs,
  validateUpiId,
} from './upi';

test('validateUpiId validates standard NPCI VPAs and rejects malformed values', () => {
  assert.equal(validateUpiId('merchant@okaxis'), true);
  assert.equal(validateUpiId('studio.name-1@icici'), true);
  assert.equal(validateUpiId('  payee_2026@ybl  '), true);
  assert.equal(validateUpiId(''), false);
  assert.equal(validateUpiId('missing-at-symbol'), false);
  assert.equal(validateUpiId('a@b'), false);
  assert.equal(validateUpiId('invalid space@oksbi'), false);
  assert.equal(validateUpiId('@oksbi'), false);
});

test('sanitizeUpiAmount rejects zero, negative, non-finite, and oversized amounts', () => {
  assert.equal(sanitizeUpiAmount(0), null);
  assert.equal(sanitizeUpiAmount(-500), null);
  assert.equal(sanitizeUpiAmount('0'), null);
  assert.equal(sanitizeUpiAmount('-10.5'), null);
  assert.equal(sanitizeUpiAmount('abc'), null);
  assert.equal(sanitizeUpiAmount(Number.NaN), null);
  assert.equal(sanitizeUpiAmount(Number.POSITIVE_INFINITY), null);
  assert.equal(sanitizeUpiAmount(MAX_UPI_AMOUNT + 1), null);
  assert.equal(sanitizeUpiAmount('5,000'), 5000);
  assert.equal(sanitizeUpiAmount('2500.456'), 2500.46);
  assert.equal(sanitizeUpiAmount(7000), 7000);
});

test('buildUpiUri encodes payee name, description, exact INR amount, and updates cleanly', () => {
  const uri5k = buildUpiUri({
    upiId: 'studio@okhdfcbank',
    payeeName: 'Apex Creative & Co',
    amount: 5000,
    description: 'Invoice INV-1001 balance',
  });
  assert.equal(
    uri5k,
    'upi://pay?pa=studio%40okhdfcbank&pn=Apex%20Creative%20%26%20Co&am=5000.00&cu=INR&tn=Invoice%20INV-1001%20balance'
  );

  const uri2500 = buildUpiUri({
    upiId: 'studio@okhdfcbank',
    payeeName: 'Apex Creative & Co',
    amount: 2500,
    description: 'Partial payment INV-1001',
  });
  assert.ok(uri2500.includes('am=2500.00'));
  assert.ok(!uri2500.includes('am=5000.00'));
  assert.ok(uri2500.includes('cu=INR'));

  // Rejects blank payee name, invalid UPI ID, or invalid amount
  assert.equal(
    buildUpiUri({ upiId: 'studio@okhdfcbank', payeeName: '   ', amount: 1000 }),
    ''
  );
  assert.equal(
    buildUpiUri({ upiId: 'bad-vpa', payeeName: 'Apex', amount: 1000 }),
    ''
  );
  assert.equal(
    buildUpiUri({ upiId: 'studio@okhdfcbank', payeeName: 'Apex', amount: 0 }),
    ''
  );
});

test('formatInrAmount uses Indian numbering formatting', () => {
  assert.equal(formatInrAmount(5000), '₹5,000');
  assert.equal(formatInrAmount(125000), '₹1,25,000');
  assert.equal(formatInrAmount(2500.5), '₹2,500.50');
});

test('resolveInvoiceUpi uses remaining balance and hides QR once paid', () => {
  const openInv = {
    status: 'Partially Paid' as const,
    outstandingBalance: 7000,
    invoiceNumber: 'INV-204',
    currency: 'INR' as const,
    businessSnapshot: {
      businessName: 'Northstar Studio',
      email: 'billing@example.com',
      phone: '',
      address: '',
    },
    upiSnapshot: {
      enabled: true,
      upiId: 'northstar@okicici',
      payeeName: 'Northstar Studio',
      qrMode: 'dynamic' as const,
    },
  };
  const resolvedOpen = resolveInvoiceUpi(openInv);
  assert.equal(resolvedOpen.state, 'qr');
  assert.equal(resolvedOpen.payableAmount, 7000);
  assert.ok(resolvedOpen.upiUri.includes('am=7000.00'));

  const paidInv = { ...openInv, status: 'Paid' as const, outstandingBalance: 0 };
  const resolvedPaid = resolveInvoiceUpi(paidInv);
  assert.equal(resolvedPaid.state, 'paid');
  assert.equal(resolvedPaid.upiUri, '');
});

test('authentic UPI logo manifest references local verified SVG files with valid aspect ratios', () => {
  assert.equal(UPI_PRIMARY_LOGO.src, '/assets/upi/upi.svg');
  assert.ok(UPI_PRIMARY_LOGO.aspectRatio > 2);
  const appIds = UPI_PAYMENT_APPS.map((a) => a.id);
  assert.deepEqual(appIds, ['gpay', 'phonepe', 'paytm', 'bhim']);
  for (const app of UPI_PAYMENT_APPS) {
    assert.ok(app.src.startsWith('/assets/upi/') && app.src.endsWith('.svg'));
    assert.ok(Number.isFinite(app.aspectRatio) && app.aspectRatio > 1);
  }
});

test('UPI_QR_PRESETS includes all four required themes with safe scannable QR contrast', () => {
  assert.deepEqual(
    UPI_QR_PRESETS.map((p) => p.id),
    ['minimal-white', 'premium-dark', 'modern-business', 'brand-custom']
  );
  for (const preset of UPI_QR_PRESETS) {
    const safe = resolveSafeQrColors(preset.qrFgColor, preset.qrBgColor);
    assert.equal(safe.adjusted, false, `${preset.id} should have high contrast by default`);
    assert.ok(safe.contrastRatio >= 7, `${preset.id} contrast should be crisp`);
  }
});

test('resolveSafeQrColors guards against low-contrast and inverted QR colors', () => {
  assert.ok(computeContrastRatio('#000000', '#FFFFFF') >= 20);
  const low = resolveSafeQrColors('#CCCCCC', '#FFFFFF');
  assert.equal(low.adjusted, true);
  assert.equal(low.dark, '#0F172A');
  assert.equal(low.light, '#FFFFFF');

  const inverted = resolveSafeQrColors('#FFFFFF', '#0F172A');
  assert.equal(inverted.isInverted, true);
  assert.equal(inverted.adjusted, true);
  assert.equal(inverted.dark, '#0F172A');
  assert.equal(inverted.light, '#FFFFFF');
});

test('sanitizeUpiQrConfig enforces Firestore rule key set and numeric/string bounds', () => {
  const cleaned = sanitizeUpiQrConfig({
    presetId: 'unknown' as never,
    cardBgColor: 'not-a-color',
    borderRadius: 999,
    qrSize: 40,
    logoPosition: 'center-qr' as never,
    instructionsHeading: 'A'.repeat(200),
    instructionsText: 'B'.repeat(900),
    footerText: 'C'.repeat(300),
  });
  assert.equal(Object.keys(cleaned).sort().length, 20);
  assert.equal(cleaned.presetId, DEFAULT_UPI_QR_CONFIG.presetId);
  assert.equal(cleaned.cardBgColor, DEFAULT_UPI_QR_CONFIG.cardBgColor);
  assert.equal(cleaned.borderRadius, 36);
  assert.equal(cleaned.qrSize, 180);
  assert.equal(cleaned.logoPosition, 'top-center');
  assert.equal(cleaned.instructionsHeading.length, 80);
  assert.equal(cleaned.instructionsText.length, 600);
  assert.equal(cleaned.footerText.length, 160);
});

test('parseInstructionLines strips numbering bullets and drops blank lines', () => {
  const parsed = parseInstructionLines('1. Open app\n• Scan code\n\n  3) Confirm amount  ');
  assert.deepEqual(parsed, ['Open app', 'Scan code', 'Confirm amount']);
});

test('generateUpiQrDataUrl returns a valid PNG data URL for valid UPI URIs', async () => {
  const uri = buildUpiUri({
    upiId: 'merchant@okaxis',
    payeeName: 'Invo Gen Studio',
    amount: 2500,
    description: 'INV-101',
  });
  const dataUrl = await generateUpiQrDataUrl(uri, {
    width: 320,
    margin: 3,
    dark: '#0F172A',
    light: '#FFFFFF',
  });
  assert.ok(dataUrl && dataUrl.startsWith('data:image/png;base64,'));
  assert.equal(await generateUpiQrDataUrl('https://example.com'), null);
});

test('UPI_QR_TEMPLATES defines three distinct templates with safe QR contrast and bidirectional mappers', () => {
  assert.deepEqual(
    UPI_QR_TEMPLATES.map((t) => t.id),
    ['minimal-premium', 'vibrant-modern', 'charcoal-signature']
  );
  for (const tpl of UPI_QR_TEMPLATES) {
    const safe = resolveSafeQrColors(tpl.qrFgColor, tpl.qrBgColor);
    assert.equal(safe.adjusted, false, `${tpl.id} must use high-contrast scannable QR plate`);
    assert.ok(safe.contrastRatio >= 12, `${tpl.id} QR contrast should remain ultra-crisp`);
    assert.equal(tpl.qrBgColor, '#FFFFFF', `${tpl.id} must isolate QR on a pure white plate`);
    const wire = getWirePresetIdForTemplate(tpl.id);
    assert.equal(resolveTemplateIdFromPreset(wire), tpl.id);
  }
  assert.equal(resolveTemplateIdFromPreset('brand-custom'), 'vibrant-modern');
  assert.equal(resolveTemplateIdFromPreset('unknown'), 'minimal-premium');
});

test('getUpiQrLocalPrefsKey strictly isolates accounts and sandbox mode', () => {
  assert.equal(getUpiQrLocalPrefsKey(''), 'invogen:upi-qr-prefs:sandbox');
  assert.equal(getUpiQrLocalPrefsKey(null), 'invogen:upi-qr-prefs:sandbox');
  assert.equal(getUpiQrLocalPrefsKey('uid_alpha_123'), 'invogen:upi-qr-prefs:uid_alpha_123');
  assert.notEqual(getUpiQrLocalPrefsKey('uid_alpha_123'), getUpiQrLocalPrefsKey('uid_beta_456'));
  assert.notEqual(getUpiQrLocalPrefsKey('uid_alpha_123'), getUpiQrLocalPrefsKey('sandbox'));
});

test('resolveInitialUpiAmount protects standalone QRs from reusing prior transaction amounts', () => {
  // New standalone QR without opt-in stays empty even if lastCustomAmount exists
  assert.equal(
    resolveInitialUpiAmount({
      prefs: { rememberCustomAmount: false, lastCustomAmount: 4500 },
    }),
    ''
  );
  // Explicit opt-in restores saved custom amount
  assert.equal(
    resolveInitialUpiAmount({
      prefs: { rememberCustomAmount: true, lastCustomAmount: 4500 },
    }),
    '4500'
  );
  // Linked INR invoice always uses remaining balance
  assert.equal(
    resolveInitialUpiAmount({
      invoice: { currency: 'INR', outstandingBalance: 12750 },
      prefs: { rememberCustomAmount: true, lastCustomAmount: 4500 },
    }),
    '12750'
  );
  // Non-INR invoice forces manual INR entry
  assert.equal(
    resolveInitialUpiAmount({
      invoice: { currency: 'USD', outstandingBalance: 500 },
      prefs: { rememberCustomAmount: true, lastCustomAmount: 4500 },
    }),
    ''
  );
  // Existing pending request always honors its exact amount
  assert.equal(
    resolveInitialUpiAmount({
      requestAmount: 980.5,
      invoice: { currency: 'INR', outstandingBalance: 12750 },
    }),
    '980.5'
  );
});

test('UPI QR local preferences isolate accounts and persist payment notes cleanly', () => {
  const minimal = UPI_QR_TEMPLATES.find((t) => t.id === 'minimal-premium');
  const vibrant = UPI_QR_TEMPLATES.find((t) => t.id === 'vibrant-modern');
  const charcoal = UPI_QR_TEMPLATES.find((t) => t.id === 'charcoal-signature');
  assert.equal(minimal?.cardBgColor, '#FAFBFD');
  assert.equal(vibrant?.tagline, 'Blue & cyan');
  assert.equal(charcoal?.qrBgColor, '#FFFFFF');

  const store = new Map<string, string>();
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    },
  };
  try {
    saveUpiQrLocalPrefs('uid_user_a', {
      lastTemplateId: 'vibrant-modern',
      lastPaymentNote: '  Consulting retainer payment  ',
      rememberCustomAmount: false,
      lastCustomAmount: 9999,
    });
    saveUpiQrLocalPrefs('sandbox', {
      lastTemplateId: 'charcoal-signature',
      lastPaymentNote: 'Demo payment note',
    });

    const userA = loadUpiQrLocalPrefs('uid_user_a');
    assert.equal(userA.lastTemplateId, 'vibrant-modern');
    assert.equal(userA.lastPaymentNote, 'Consulting retainer payment');
    assert.equal(userA.rememberCustomAmount, false);
    assert.equal(userA.lastCustomAmount, null);

    const demo = loadUpiQrLocalPrefs('sandbox');
    assert.equal(demo.lastTemplateId, 'charcoal-signature');
    assert.equal(demo.lastPaymentNote, 'Demo payment note');

    clearUpiQrLocalPrefs('uid_user_a');
    assert.equal(loadUpiQrLocalPrefs('uid_user_a').lastPaymentNote, undefined);
    assert.equal(loadUpiQrLocalPrefs('sandbox').lastPaymentNote, 'Demo payment note');
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});
