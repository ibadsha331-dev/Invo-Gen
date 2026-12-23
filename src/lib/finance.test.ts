import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addLocalDaysIso,
  calculateLineItem,
  calculateInvoiceTotals,
  computeInvoiceStatus,
  computeNextAvailableDocNumber,
  computeNextInvoiceNumber,
  computeNextQuoteNumber,
  computeNextReceiptNumber,
  getPaymentReceiptNumber,
  isQuoteDocument,
  toLocalIsoDate,
  toLocalYearMonth,
} from './finance';
import {
  computeDashboardMetrics,
  computeRevenueTimeSeries,
  resolveDateRange,
} from './analytics';
import {
  CLIENTS_SAMPLE_CSV,
  INVOICES_SAMPLE_CSV,
  buildCsv,
  parseClientsCsv,
  parseCsvMatrix,
  parseInvoicesCsv,
} from './csv';
import { formatMoney } from './currencies';
import {
  INVOICE_PRESET_COLORS,
  INVOICE_THEME_PRESETS,
  buildThemeFromPrimary,
  getContrastTextHex,
  hexToRgb,
  resolveInvoiceTheme,
} from './invoiceColors';
import { buildUpiUri, validateUpiId } from './upi';
import { createEmptyCloudWorkspace, createSeedWorkspace } from './seedData';
import type { Client, Invoice, Payment, Transaction } from '../types/models';

test('decimal-safe line item and subtotal math avoids IEEE 754 float drift', () => {
  const itemA = calculateLineItem({ quantity: 3, unitPrice: 19.99 }, 'USD');
  assert.equal(itemA.grossAmount, 59.97);
  assert.equal(itemA.lineTotal, 59.97);

  const totals = calculateInvoiceTotals({
    items: [
      { quantity: 1, unitPrice: 0.1 },
      { quantity: 1, unitPrice: 0.2 },
    ],
    currency: 'USD',
    taxMode: 'exclusive',
    discountType: 'fixed',
    discountValue: 0,
    invoiceTaxRate: 0,
    additionalCharges: 0,
    amountPaid: 0,
  });
  assert.equal(totals.subtotal, 0.3);
  assert.equal(totals.grandTotal, 0.3);
});

test('percentage and fixed discounts with tax-exclusive calculation', () => {
  const totals = calculateInvoiceTotals({
    items: [
      { quantity: 2, unitPrice: 500, discountType: 'fixed', discountValue: 100, taxRate: 10 },
      { quantity: 1, unitPrice: 1000, discountType: 'percentage', discountValue: 10, taxRate: 18 },
    ],
    currency: 'USD',
    taxEnabled: true,
    taxMode: 'exclusive',
    discountType: 'percentage',
    discountValue: 10,
    invoiceTaxRate: 0,
    additionalCharges: 50,
    amountPaid: 500,
  });

  assert.equal(totals.subtotal, 2000);
  assert.equal(totals.itemDiscountsTotal, 200);
  assert.equal(totals.invoiceDiscountAmount, 180);
  assert.equal(totals.totalDiscounts, 380);
  assert.equal(totals.taxableAmount, 1620);
  assert.equal(totals.totalTaxes, 226.8);
  assert.equal(totals.grandTotal, 1896.8);
  assert.equal(totals.outstandingBalance, 1396.8);
});

test('optional tax toggle OFF suppresses all tax calculations cleanly', () => {
  const totals = calculateInvoiceTotals({
    items: [{ quantity: 1, unitPrice: 5000, taxRate: 18 }],
    currency: 'INR',
    taxEnabled: false,
    taxMode: 'exclusive',
    discountType: 'fixed',
    discountValue: 500,
    invoiceTaxRate: 18,
    additionalCharges: 0,
    amountPaid: 0,
  });
  assert.equal(totals.subtotal, 5000);
  assert.equal(totals.totalDiscounts, 500);
  assert.equal(totals.totalTaxes, 0);
  assert.equal(totals.grandTotal, 4500);
});

test('optional tax toggle ON calculates GST properly with discount', () => {
  const totals = calculateInvoiceTotals({
    items: [{ quantity: 1, unitPrice: 5000 }],
    currency: 'INR',
    taxEnabled: true,
    taxMode: 'exclusive',
    discountType: 'fixed',
    discountValue: 500,
    invoiceTaxRate: 18,
    additionalCharges: 0,
    amountPaid: 0,
  });
  // (5000 - 500) = 4500; 18% of 4500 = 810; grandTotal = 5310
  assert.equal(totals.totalTaxes, 810);
  assert.equal(totals.grandTotal, 5310);
});

test('tax-inclusive calculation extracts included tax without inflating grand total', () => {
  const totals = calculateInvoiceTotals({
    items: [{ quantity: 1, unitPrice: 1180, taxRate: 18 }],
    currency: 'INR',
    taxEnabled: true,
    taxMode: 'inclusive',
    discountType: 'fixed',
    discountValue: 0,
    invoiceTaxRate: 18,
    additionalCharges: 0,
    amountPaid: 0,
  });
  assert.equal(totals.subtotal, 1180);
  assert.equal(totals.totalTaxes, 180);
  assert.equal(totals.grandTotal, 1180);
});

test('JPY zero-decimal currency rounding works cleanly', () => {
  const totals = calculateInvoiceTotals({
    items: [{ quantity: 3, unitPrice: 1500 }],
    currency: 'JPY',
    taxEnabled: true,
    taxMode: 'exclusive',
    discountType: 'percentage',
    discountValue: 10,
    invoiceTaxRate: 10,
    additionalCharges: 0,
    amountPaid: 0,
  });
  assert.equal(totals.subtotal, 4500);
  assert.equal(totals.totalDiscounts, 450);
  assert.equal(totals.totalTaxes, 405);
  assert.equal(totals.grandTotal, 4455);
});

test('INR currency defaults and Indian number formatting use lakh/crore grouping', () => {
  assert.equal(formatMoney(100000), '₹1,00,000.00');
  assert.equal(formatMoney(500, 'INR'), '₹500.00');
});

test('UPI VPA validation and dynamic URI payload match standard specification', () => {
  assert.equal(validateUpiId('aarav.studio@okicici'), true);
  assert.equal(validateUpiId('invalid-vpa'), false);
  assert.equal(validateUpiId(''), false);

  const uri = buildUpiUri({
    upiId: 'aarav.studio@okicici',
    payeeName: 'Aarav Mehta Studio',
    amount: 45000,
    invoiceNumber: 'INV-1002',
    currency: 'INR',
  });
  assert.equal(
    uri,
    'upi://pay?pa=aarav.studio%40okicici&pn=Aarav%20Mehta%20Studio&am=45000.00&cu=INR&tn=INV-1002'
  );
  assert.equal(
    buildUpiUri({ upiId: 'aarav@okicici', payeeName: 'Aarav', amount: 0, invoiceNumber: 'INV-1' }),
    ''
  );
});

test('invoice color catalog provides 10 full coordinated presets, derivation, and contrast safety', () => {
  assert.equal(INVOICE_PRESET_COLORS.length, 10);
  assert.equal(INVOICE_THEME_PRESETS.length, 10);
  assert.deepEqual(hexToRgb('#1E3A5F'), [30, 58, 95]);

  const custom = buildThemeFromPrimary('#2D5A4C', 'Studio Sage');
  assert.equal(custom.primary, '#2D5A4C');
  assert.equal(custom.name, 'Studio Sage');
  assert.equal(custom.tableHeader, '#2D5A4C');
  assert.ok(custom.lightBg.startsWith('#'));
  assert.ok(custom.border.startsWith('#'));

  // Legacy accentColor migration resolves to matching preset or synthesized theme
  const legacyNavy = resolveInvoiceTheme('bold-statement', undefined, '#1E3A5F');
  assert.equal(legacyNavy.presetId, 'navy-blue');
  const legacyCustom = resolveInvoiceTheme('modern-card', undefined, '#4A6B82');
  assert.equal(legacyCustom.primary, '#4A6B82');

  // Contrast helper chooses dark text on light fills and white text on dark fills
  assert.equal(getContrastTextHex('#EEF3F8'), '#141917');
  assert.equal(getContrastTextHex('#13263E'), '#FFFFFF');
});

test('invoice lifecycle transitions: Draft -> Sent -> Partially Paid -> Paid & Overdue rules', () => {
  const today = '2026-11-29';
  assert.equal(
    computeInvoiceStatus(
      { currentStatus: 'Draft', grandTotal: 1000, amountPaid: 0, dueDate: '2026-11-01' },
      today
    ),
    'Draft'
  );
  assert.equal(
    computeInvoiceStatus(
      { currentStatus: 'Sent', grandTotal: 1000, amountPaid: 0, dueDate: '2026-12-10' },
      today
    ),
    'Sent'
  );
  assert.equal(
    computeInvoiceStatus(
      { currentStatus: 'Sent', grandTotal: 1000, amountPaid: 400, dueDate: '2026-12-10' },
      today
    ),
    'Partially Paid'
  );
  assert.equal(
    computeInvoiceStatus(
      { currentStatus: 'Sent', grandTotal: 1000, amountPaid: 400, dueDate: '2026-11-10' },
      today
    ),
    'Overdue'
  );
  assert.equal(
    computeInvoiceStatus(
      { currentStatus: 'Overdue', grandTotal: 1000, amountPaid: 1000, dueDate: '2026-11-10' },
      today
    ),
    'Paid'
  );
  assert.equal(
    computeInvoiceStatus(
      { currentStatus: 'Cancelled', grandTotal: 1000, amountPaid: 0, dueDate: '2026-11-10' },
      today
    ),
    'Cancelled'
  );
});

test('invoice number generator formats prefix and zero-padded counter', () => {
  assert.equal(computeNextInvoiceNumber('INV', 1), 'INV-0001');
  assert.equal(computeNextInvoiceNumber('STUDIO', 42), 'STUDIO-0042');
});

test('computeNextAvailableDocNumber skips duplicates case-insensitively and applies fallback prefix', () => {
  assert.deepEqual(
    computeNextAvailableDocNumber('INV', 1001, ['inv-1001', 'INV-1002', 'INV-1004']),
    { number: 'INV-1003', sequence: 1003 }
  );
  assert.deepEqual(
    computeNextAvailableDocNumber('  ', 5, ['QT-0005'], 'QT'),
    { number: 'QT-0006', sequence: 6 }
  );
  assert.deepEqual(
    computeNextAvailableDocNumber('EST', 0, []),
    { number: 'EST-0001', sequence: 1 }
  );
});

test('analytics isolates currencies, excludes Draft/Cancelled, and avoids double counting payments', () => {
  const clients: Client[] = [
    { id: 'c1', ownerId: 'u1', name: 'A', archived: false },
  ];
  const invoices: Invoice[] = [
    {
      id: 'i1',
      ownerId: 'u1',
      clientId: 'c1',
      invoiceNumber: 'INV-0001',
      templateId: 'bold-statement',
      status: 'Sent',
      issueDate: '2026-11-01',
      dueDate: '2026-12-15',
      currency: 'USD',
      taxMode: 'exclusive',
      discountType: 'fixed',
      discountValue: 0,
      invoiceTaxRate: 0,
      additionalCharges: 0,
      subtotal: 2000,
      totalDiscounts: 0,
      totalTaxes: 0,
      grandTotal: 2000,
      amountPaid: 500,
      outstandingBalance: 1500,
      businessSnapshot: { businessName: 'Studio' },
      clientSnapshot: { name: 'A' },
    },
    {
      id: 'i2',
      ownerId: 'u1',
      clientId: 'c1',
      invoiceNumber: 'INV-0002',
      templateId: 'minimal-editorial',
      status: 'Draft',
      issueDate: '2026-11-02',
      dueDate: '2026-12-20',
      currency: 'USD',
      taxMode: 'exclusive',
      discountType: 'fixed',
      discountValue: 0,
      invoiceTaxRate: 0,
      additionalCharges: 0,
      subtotal: 9999,
      totalDiscounts: 0,
      totalTaxes: 0,
      grandTotal: 9999,
      amountPaid: 0,
      outstandingBalance: 9999,
      businessSnapshot: { businessName: 'Studio' },
      clientSnapshot: { name: 'A' },
    },
    {
      id: 'i3',
      ownerId: 'u1',
      clientId: 'c1',
      invoiceNumber: 'INV-0003',
      templateId: 'modern-card',
      status: 'Paid',
      issueDate: '2026-11-03',
      dueDate: '2026-11-15',
      currency: 'EUR',
      taxMode: 'exclusive',
      discountType: 'fixed',
      discountValue: 0,
      invoiceTaxRate: 0,
      additionalCharges: 0,
      subtotal: 1200,
      totalDiscounts: 0,
      totalTaxes: 0,
      grandTotal: 1200,
      amountPaid: 1200,
      outstandingBalance: 0,
      businessSnapshot: { businessName: 'Studio' },
      clientSnapshot: { name: 'A' },
    },
  ];
  const payments: Payment[] = [
    {
      id: 'pay1',
      ownerId: 'u1',
      invoiceId: 'i1',
      clientId: 'c1',
      amount: 500,
      currency: 'USD',
      paymentDate: '2026-11-10',
      method: 'Stripe',
    },
    {
      id: 'pay2',
      ownerId: 'u1',
      clientId: 'c1',
      invoiceId: 'i3',
      amount: 1200,
      currency: 'EUR',
      paymentDate: '2026-11-12',
      method: 'Wise',
    },
  ];
  const transactions: Transaction[] = [
    {
      id: 'tx1',
      ownerId: 'u1',
      date: '2026-11-10',
      description: 'Payment for INV-0001',
      paymentId: 'pay1',
      type: 'Income',
      amount: 500,
      currency: 'USD',
      method: 'Stripe',
    },
  ];

  const metrics = computeDashboardMetrics({
    invoices,
    payments,
    transactions,
    clients,
    primaryCurrency: 'USD',
    todayIso: '2026-11-29',
  });

  assert.equal(metrics.primaryTotals.totalBilled, 2000);
  assert.equal(metrics.primaryTotals.totalReceived, 500);
  assert.equal(metrics.primaryTotals.pendingAmount, 1500);
  assert.equal(metrics.primaryTotals.openCount, 1);
  assert.equal(metrics.primaryTotals.overdueCount, 0);
  const eurBucket = metrics.currencyBreakdown.find((b) => b.currency === 'EUR');
  assert.ok(eurBucket);
  assert.equal(eurBucket.totalReceived, 1200);
  assert.equal(eurBucket.openCount, 0);
  assert.equal(metrics.partiallyPaidInvoices, 1);
});

test('CSV builder escapes commas, quotes, and formula characters', () => {
  const csv = buildCsv(['Name', 'Note'], [['Acme, Inc.', '=SUM(A1:A2)']]);
  assert.equal(csv, 'Name,Note\r\n"Acme, Inc.",\'=SUM(A1:A2)');
});

test('quote lifecycle transitions, quote numbering, and payment receipt numbering', () => {
  const today = '2026-11-29';
  assert.equal(
    computeInvoiceStatus(
      { currentStatus: 'Draft', documentType: 'quote', grandTotal: 5000, amountPaid: 0, dueDate: '2026-11-01' },
      today
    ),
    'Draft'
  );
  assert.equal(
    computeInvoiceStatus(
      { currentStatus: 'Sent', documentType: 'quote', grandTotal: 5000, amountPaid: 0, dueDate: '2026-12-10' },
      today
    ),
    'Sent'
  );
  assert.equal(
    computeInvoiceStatus(
      { currentStatus: 'Sent', documentType: 'quote', grandTotal: 5000, amountPaid: 0, dueDate: '2026-11-10' },
      today
    ),
    'Expired'
  );
  assert.equal(
    computeInvoiceStatus(
      { currentStatus: 'Accepted', documentType: 'quote', grandTotal: 5000, amountPaid: 0, dueDate: '2026-11-10' },
      today
    ),
    'Accepted'
  );
  assert.equal(
    computeInvoiceStatus(
      { currentStatus: 'Declined', documentType: 'quote', grandTotal: 5000, amountPaid: 0, dueDate: '2026-11-10' },
      today
    ),
    'Declined'
  );

  assert.equal(computeNextQuoteNumber('QT', 1001), 'QT-1001');
  assert.equal(isQuoteDocument({ documentType: 'quote' }), true);
  assert.equal(isQuoteDocument({ documentType: 'invoice' }), false);

  const nextReceipt = computeNextReceiptNumber([
    { receiptNumber: 'RCPT-1001' },
    { receiptNumber: 'RCPT-1005' },
  ]);
  assert.equal(nextReceipt, 'RCPT-1006');

  assert.equal(
    getPaymentReceiptNumber({ id: 'pay_abc123', receiptNumber: 'RCPT-1002' }),
    'RCPT-1002'
  );
  assert.equal(getPaymentReceiptNumber({ id: 'pay_abc123' }), 'RCPT-0123');
  assert.equal(getPaymentReceiptNumber({ id: 'pay_abcdef' }), 'RCPT-ABCDEF');
});

test('analytics excludes quotes from revenue/receivables and includes standalone receipts in totalReceived', () => {
  const clients: Client[] = [{ id: 'c1', ownerId: 'u1', name: 'A', archived: false }];
  const invoices: Invoice[] = [
    {
      id: 'i1',
      ownerId: 'u1',
      clientId: 'c1',
      documentType: 'invoice',
      invoiceNumber: 'INV-1001',
      templateId: 'bold-statement',
      status: 'Sent',
      issueDate: '2026-11-01',
      dueDate: '2026-12-15',
      currency: 'INR',
      taxMode: 'exclusive',
      discountType: 'fixed',
      discountValue: 0,
      invoiceTaxRate: 0,
      additionalCharges: 0,
      subtotal: 10000,
      totalDiscounts: 0,
      totalTaxes: 0,
      grandTotal: 10000,
      amountPaid: 4000,
      outstandingBalance: 6000,
      businessSnapshot: { businessName: 'Studio' },
      clientSnapshot: { name: 'A' },
    },
    {
      id: 'q1',
      ownerId: 'u1',
      clientId: 'c1',
      documentType: 'quote',
      invoiceNumber: 'QT-1001',
      templateId: 'bold-statement',
      status: 'Sent',
      issueDate: '2026-11-05',
      dueDate: '2026-12-20',
      currency: 'INR',
      taxMode: 'exclusive',
      discountType: 'fixed',
      discountValue: 0,
      invoiceTaxRate: 0,
      additionalCharges: 0,
      subtotal: 50000,
      totalDiscounts: 0,
      totalTaxes: 0,
      grandTotal: 50000,
      amountPaid: 0,
      outstandingBalance: 50000,
      businessSnapshot: { businessName: 'Studio' },
      clientSnapshot: { name: 'A' },
    },
  ];
  const payments: Payment[] = [
    {
      id: 'p1',
      ownerId: 'u1',
      invoiceId: 'i1',
      invoiceNumber: 'INV-1001',
      receiptNumber: 'RCPT-1001',
      clientId: 'c1',
      amount: 4000,
      currency: 'INR',
      paymentDate: '2026-11-10',
      method: 'UPI',
    },
    {
      id: 'p2',
      ownerId: 'u1',
      invoiceId: '',
      invoiceNumber: '',
      receiptNumber: 'RCPT-1002',
      clientId: 'c1',
      amount: 2500,
      currency: 'INR',
      paymentDate: '2026-11-12',
      method: 'Bank Transfer',
    },
  ];

  const metrics = computeDashboardMetrics({
    invoices,
    payments,
    transactions: [],
    clients,
    primaryCurrency: 'INR',
    todayIso: '2026-11-29',
  });

  assert.equal(metrics.totalInvoices, 1);
  assert.equal(metrics.primaryTotals.totalBilled, 10000);
  assert.equal(metrics.primaryTotals.pendingAmount, 6000);
  assert.equal(metrics.primaryTotals.totalReceived, 6500);
});

test('CSV parser handles BOM, quoted commas, escaped quotes, and spreadsheet guard unescaping', () => {
  const matrix = parseCsvMatrix('\uFEFFName,Company,Note\r\n"Doe, Jane","Acme ""Co""","\'=FORMULA"');
  assert.equal(matrix.length, 2);
  assert.deepEqual(matrix[1], ['Doe, Jane', 'Acme "Co"', "'=FORMULA"]);

  const parsedClients = parseClientsCsv(CLIENTS_SAMPLE_CSV);
  assert.equal(parsedClients.errors.length, 0);
  assert.equal(parsedClients.rows.length, 2);
  assert.equal(parsedClients.rows[0].name, 'Rohan Kapoor');
  assert.equal(parsedClients.rows[0].company, 'Kapoor Ventures Pvt Ltd');
  assert.equal(parsedClients.rows[0].taxNumber, '27AABCK1234F1Z5');

  const invalidClients = parseClientsCsv('Name,Email\n,missing@example.com\nValid Person,ok@example.com');
  assert.equal(invalidClients.errors.length, 1);
  assert.equal(invalidClients.rows.length, 1);
  assert.equal(invalidClients.rows[0].name, 'Valid Person');
});

test('Invoice CSV parser groups multi-row line items and distinguishes quotes from invoices', () => {
  const parsed = parseInvoicesCsv(INVOICES_SAMPLE_CSV, {
    currency: 'INR',
    taxRate: 18,
    paymentTerms: 'Net 15',
  });
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.rows.length, 2);

  const inv = parsed.rows[0];
  assert.equal(inv.invoiceNumber, 'INV-2001');
  assert.equal(inv.documentType, 'invoice');
  assert.equal(inv.items.length, 2);
  assert.equal(inv.items[0].unitPrice, 45000);
  assert.equal(inv.items[1].quantity, 10);
  assert.equal(inv.taxEnabled, true);

  const qt = parsed.rows[1];
  assert.equal(qt.invoiceNumber, 'QT-2001');
  assert.equal(qt.documentType, 'quote');
  assert.equal(qt.currency, 'USD');
  assert.equal(qt.items.length, 1);
});

test('demo workspace seed has realistic client/invoice counts and consistent totals and statuses', () => {
  const seed = createSeedWorkspace('test_user');
  assert.equal(seed.clients.length, 7);
  const regularInvoices = seed.invoices.filter((d) => !isQuoteDocument(d));
  assert.equal(regularInvoices.length, 13);
  assert.equal(seed.invoices.length, 15);

  for (const inv of seed.invoices) {
    const calc = calculateInvoiceTotals({
      items: inv.items ?? [],
      currency: inv.currency,
      taxEnabled: inv.taxEnabled,
      taxMode: inv.taxMode,
      discountType: inv.discountType,
      discountValue: inv.discountValue,
      invoiceTaxRate: inv.invoiceTaxRate,
      additionalCharges: inv.additionalCharges,
      amountPaid: inv.amountPaid,
    });
    assert.equal(inv.subtotal, calc.subtotal, `${inv.invoiceNumber} subtotal mismatch`);
    assert.equal(inv.totalTaxes, calc.totalTaxes, `${inv.invoiceNumber} tax mismatch`);
    assert.equal(inv.grandTotal, calc.grandTotal, `${inv.invoiceNumber} grandTotal mismatch`);
    assert.equal(inv.outstandingBalance, calc.outstandingBalance, `${inv.invoiceNumber} balance mismatch`);

    const linkedPayments = seed.payments.filter((p) => p.invoiceId === inv.id);
    const paidSum = linkedPayments.reduce((s, p) => s + p.amount, 0);
    assert.equal(paidSum, inv.amountPaid, `${inv.invoiceNumber} payment sum mismatch`);

    const effective = computeInvoiceStatus(
      {
        currentStatus: inv.status,
        grandTotal: inv.grandTotal,
        amountPaid: inv.amountPaid,
        dueDate: inv.dueDate,
        currency: inv.currency,
        documentType: inv.documentType,
      },
      '2026-12-03'
    );
    assert.equal(effective, inv.status, `${inv.invoiceNumber} status mismatch`);
  }
});

test('createEmptyCloudWorkspace isolates cloud/guest defaults from demo seed records', () => {
  const empty = createEmptyCloudWorkspace('uid_real', 'Priya Nair', 'priya@example.com');
  assert.equal(empty.clients.length, 0);
  assert.equal(empty.invoices.length, 0);
  assert.equal(empty.payments.length, 0);
  assert.equal(empty.transactions.length, 0);
  assert.equal(empty.notifications.length, 0);
  assert.equal(empty.activityLogs.length, 0);
  assert.equal(empty.businessProfile.businessName, 'Priya Nair Studio');
  assert.equal(empty.businessProfile.email, 'priya@example.com');
  assert.equal(empty.settings.bankDetails, '');
  assert.equal(empty.settings.upiId, '');
  assert.equal(empty.settings.upiEnabled, false);
  assert.equal(JSON.stringify(empty).includes('BEYOND MOTION'), false);
  assert.equal(JSON.stringify(empty).includes('HDFC'), false);
});

test('payment deletion reverts invoice status from Paid to Partially Paid, Sent, or Overdue cleanly', () => {
  const today = '2026-12-03';
  assert.equal(
    computeInvoiceStatus(
      { currentStatus: 'Sent', grandTotal: 1000, amountPaid: 400, dueDate: '2026-12-20' },
      today
    ),
    'Partially Paid'
  );
  assert.equal(
    computeInvoiceStatus(
      { currentStatus: 'Sent', grandTotal: 1000, amountPaid: 0, dueDate: '2026-12-20' },
      today
    ),
    'Sent'
  );
  assert.equal(
    computeInvoiceStatus(
      { currentStatus: 'Sent', grandTotal: 1000, amountPaid: 400, dueDate: '2026-11-20' },
      today
    ),
    'Overdue'
  );
  assert.equal(
    computeInvoiceStatus(
      { currentStatus: 'Sent', grandTotal: 1000, amountPaid: 0, dueDate: '2026-11-20' },
      today
    ),
    'Overdue'
  );
});

test('local date helpers format calendar dates without UTC drift', () => {
  const sampleDate = new Date(2026, 2, 15, 0, 30, 0); // March 15 2026 00:30 local
  assert.equal(toLocalIsoDate(sampleDate), '2026-03-15');
  assert.equal(toLocalYearMonth(sampleDate), '2026-03');
  assert.equal(addLocalDaysIso(17, sampleDate), '2026-04-01');
});

test('resolveDateRange and computeRevenueTimeSeries exclude drafts, cancelled invoices, and quotes', () => {
  const range = resolveDateRange('this_month', undefined, undefined, new Date(2026, 10, 20));
  assert.ok(range);
  assert.equal(range.start, '2026-11-01');
  assert.equal(range.end, '2026-11-30');

  const invoices: Invoice[] = [
    {
      id: 'inv_a',
      ownerId: 'u1',
      clientId: 'c1',
      documentType: 'invoice',
      invoiceNumber: 'INV-101',
      templateId: 'bold-statement',
      status: 'Paid',
      issueDate: '2026-11-05',
      dueDate: '2026-11-20',
      currency: 'INR',
      taxMode: 'exclusive',
      discountType: 'fixed',
      discountValue: 0,
      invoiceTaxRate: 0,
      additionalCharges: 0,
      subtotal: 12000,
      totalDiscounts: 0,
      totalTaxes: 0,
      grandTotal: 12000,
      amountPaid: 12000,
      outstandingBalance: 0,
      businessSnapshot: { businessName: 'Studio' },
      clientSnapshot: { name: 'A' },
    },
    {
      id: 'inv_cancel',
      ownerId: 'u1',
      clientId: 'c1',
      documentType: 'invoice',
      invoiceNumber: 'INV-102',
      templateId: 'bold-statement',
      status: 'Cancelled',
      issueDate: '2026-11-06',
      dueDate: '2026-11-21',
      currency: 'INR',
      taxMode: 'exclusive',
      discountType: 'fixed',
      discountValue: 0,
      invoiceTaxRate: 0,
      additionalCharges: 0,
      subtotal: 99000,
      totalDiscounts: 0,
      totalTaxes: 0,
      grandTotal: 99000,
      amountPaid: 0,
      outstandingBalance: 0,
      businessSnapshot: { businessName: 'Studio' },
      clientSnapshot: { name: 'A' },
    },
    {
      id: 'qt_1',
      ownerId: 'u1',
      clientId: 'c1',
      documentType: 'quote',
      invoiceNumber: 'QT-101',
      templateId: 'bold-statement',
      status: 'Sent',
      issueDate: '2026-11-07',
      dueDate: '2026-11-25',
      currency: 'INR',
      taxMode: 'exclusive',
      discountType: 'fixed',
      discountValue: 0,
      invoiceTaxRate: 0,
      additionalCharges: 0,
      subtotal: 55000,
      totalDiscounts: 0,
      totalTaxes: 0,
      grandTotal: 55000,
      amountPaid: 0,
      outstandingBalance: 55000,
      businessSnapshot: { businessName: 'Studio' },
      clientSnapshot: { name: 'A' },
    },
  ];
  const payments: Payment[] = [
    {
      id: 'p_a',
      ownerId: 'u1',
      invoiceId: 'inv_a',
      clientId: 'c1',
      amount: 12000,
      currency: 'INR',
      paymentDate: '2026-11-10',
      method: 'UPI',
    },
  ];

  const monthly = computeRevenueTimeSeries({
    invoices,
    payments,
    currency: 'INR',
    granularity: 'monthly',
  });
  assert.equal(monthly.length, 1);
  assert.equal(monthly[0].key, '2026-11');
  assert.equal(monthly[0].billed, 12000);
  assert.equal(monthly[0].collected, 12000);
});

test('createSeedWorkspace generates isolated fresh copies so demo session mutations never leak', () => {
  const sessionA = createSeedWorkspace('sandbox_user');
  const originalInvoiceCount = sessionA.invoices.length;
  const originalClientCount = sessionA.clients.length;
  const originalPaymentCount = sessionA.payments.length;
  const originalBizName = sessionA.businessProfile.businessName;

  sessionA.businessProfile.businessName = 'Modified Demo Studio';
  sessionA.settings.theme = 'dark';
  sessionA.settings.nextInvoiceNumber = 9999;
  sessionA.clients.pop();
  sessionA.invoices.pop();
  sessionA.payments.pop();

  const sessionB = createSeedWorkspace('sandbox_user');
  assert.equal(sessionB.businessProfile.businessName, originalBizName);
  assert.equal(sessionB.settings.theme, 'light');
  assert.equal(sessionB.settings.nextInvoiceNumber, 1014);
  assert.equal(sessionB.invoices.length, originalInvoiceCount);
  assert.equal(sessionB.clients.length, originalClientCount);
  assert.equal(sessionB.payments.length, originalPaymentCount);
});

