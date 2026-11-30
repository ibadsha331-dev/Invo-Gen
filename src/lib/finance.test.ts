import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateLineItem,
  calculateInvoiceTotals,
  computeInvoiceStatus,
  computeNextInvoiceNumber,
} from './finance';
import { computeDashboardMetrics } from './analytics';
import { buildCsv } from './csv';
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
import type { Client, Invoice, Payment, Project, Transaction } from '../types/models';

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

test('analytics isolates currencies, excludes Draft/Cancelled, and avoids double counting payments', () => {
  const clients: Client[] = [
    { id: 'c1', ownerId: 'u1', name: 'A', archived: false },
  ];
  const projects: Project[] = [
    {
      id: 'p1',
      ownerId: 'u1',
      clientId: 'c1',
      name: 'Brand Identity',
      amount: 2000,
      currency: 'USD',
      status: 'Completed',
    },
  ];
  const invoices: Invoice[] = [
    {
      id: 'i1',
      ownerId: 'u1',
      clientId: 'c1',
      projectId: 'p1',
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
    projects,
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
  assert.equal(metrics.completedProjects, 1);
  assert.equal(metrics.partiallyPaidInvoices, 1);
});

test('CSV builder escapes commas, quotes, and formula characters', () => {
  const csv = buildCsv(['Name', 'Note'], [['Acme, Inc.', '=SUM(A1:A2)']]);
  assert.equal(csv, 'Name,Note\r\n"Acme, Inc.",\'=SUM(A1:A2)');
});
