import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateInvoiceTotals, normalizeItemsWithTotals } from './finance';
import { parseClientsCsv, parseInvoicesCsv } from './csv';

test('parseClientsCsv supports Work Email / Client Email aliases and detects rows missing names', () => {
  const csv = [
    'Name,Company,Work Email,Phone,Country,Tax Number',
    'Aanya Roy,Northwind Studio,aanya@northwind.in,+91 98100 11223,India,27AABCN1122A1Z9',
    ',,missing@northwind.in,,,',
  ].join('\n');

  const res = parseClientsCsv(csv);
  assert.equal(res.rows.length, 1);
  assert.equal(res.errors.length, 1);
  assert.equal(res.rows[0].email, 'aanya@northwind.in');
  assert.equal(res.rows[0].company, 'Northwind Studio');
});

test('parseInvoicesCsv handles Notion-style headers, YYYY/MM/DD dates, status aliases, and derives unitPrice from total/qty', () => {
  const notionCsv = [
    'Invoice ID,Customer Name,Work Email,Date Issued,Payment Due,Status,Currency,Services,Quantity,Total,Tax %',
    'INV-7001,Lumen Labs,billing@lumen.io,2026/05/01,2026/05/16,Unpaid,USD,Brand Identity,1,2400,10',
    'INV-7001,Lumen Labs,billing@lumen.io,2026/05/01,2026/05/16,Unpaid,USD,Design QA,4,800,10',
    'INV-7002,Lumen Labs,billing@lumen.io,2026/05/03,2026/05/18,Paid in Full,USD,Retainer,1,1500,0',
    'INV-7003,Lumen Labs,billing@lumen.io,2026/05/04,2026/05/19,Canceled,USD,Cancelled Scope,1,500,0',
  ].join('\n');

  const parsed = parseInvoicesCsv(notionCsv, {
    currency: 'INR',
    taxRate: 18,
    paymentTerms: 'Net 15',
  });

  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.rows.length, 3);

  const first = parsed.rows[0];
  assert.equal(first.invoiceNumber, 'INV-7001');
  assert.equal(first.issueDate, '2026-05-01');
  assert.equal(first.dueDate, '2026-05-16');
  assert.equal(first.status, 'Sent');
  assert.equal(first.currency, 'USD');
  assert.equal(first.clientEmail, 'billing@lumen.io');
  assert.equal(first.items.length, 2);
  assert.equal(first.items[0].description, 'Brand Identity');
  assert.equal(first.items[0].unitPrice, 2400);
  assert.equal(first.items[1].quantity, 4);
  assert.equal(first.items[1].unitPrice, 200);

  const normalizedItems = normalizeItemsWithTotals(
    first.items.map((it, idx) => ({
      id: `item_${idx}`,
      ownerId: 'u1',
      invoiceId: 'inv_1',
      sortOrder: idx,
      description: it.description,
      quantity: it.quantity,
      unit: it.unit,
      unitPrice: it.unitPrice,
      discountType: 'fixed',
      discountValue: 0,
      taxRate: it.taxRate,
      lineTotal: 0,
    })),
    first.currency,
    first.invoiceTaxRate,
    first.taxMode,
    first.taxEnabled
  );
  const totals = calculateInvoiceTotals({
    items: normalizedItems,
    currency: first.currency,
    taxEnabled: first.taxEnabled,
    taxMode: first.taxMode,
    discountType: 'fixed',
    discountValue: 0,
    invoiceTaxRate: first.invoiceTaxRate,
    additionalCharges: 0,
    amountPaid: 0,
  });

  // (2400 + 800) = 3200 + 10% tax (320) = 3520
  assert.equal(totals.subtotal, 3200);
  assert.equal(totals.totalTaxes, 320);
  assert.equal(totals.grandTotal, 3520);

  assert.equal(parsed.rows[1].status, 'Paid');
  assert.equal(parsed.rows[2].status, 'Cancelled');
});

test('parseInvoicesCsv prefers explicit unit price columns over line totals when both are present', () => {
  const csv = [
    'Invoice Number,Client Name,Description,Qty,Rate,Line Total,Currency',
    'INV-8001,Orbit Co,Consulting Hours,5,100,500,EUR',
  ].join('\n');

  const parsed = parseInvoicesCsv(csv, {
    currency: 'INR',
    taxRate: 18,
    paymentTerms: 'Net 15',
  });

  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].items[0].quantity, 5);
  assert.equal(parsed.rows[0].items[0].unitPrice, 100);
});
