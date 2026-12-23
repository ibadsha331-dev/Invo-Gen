import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateInvoiceTotals, normalizeItemsWithTotals } from './finance';
import { parseClientsCsv, parseInvoicesCsv } from './csv';
import { stripLeadingSalutation } from './salutation';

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

test('parseInvoicesCsv rejects invalid calendar dates, reversed due dates, negative numbers, and unsupported currencies', () => {
  const csv = [
    'Invoice Number,Client Name,Issue Date,Due Date,Currency,Item Description,Quantity,Unit Price,Tax Rate',
    'INV-BAD-DATE,Acme Co,2026-02-30,2026-03-10,USD,Design,1,500,10',
    'INV-BAD-DUE,Acme Co,2026-05-20,2026-05-10,USD,Design,1,500,10',
    'INV-BAD-QTY,Acme Co,2026-05-01,2026-05-15,USD,Design,0,500,10',
    'INV-BAD-PRICE,Acme Co,2026-05-01,2026-05-15,USD,Design,1,N/A,10',
    'INV-BAD-TAX,Acme Co,2026-05-01,2026-05-15,USD,Design,1,500,120',
    'INV-BAD-CUR,Acme Co,2026-05-01,2026-05-15,ZZZ,Design,1,500,10',
    'INV-OK,Acme Co,2026-05-01,2026-05-15,USD,Formatted Price,2,"$1,250.50",10',
  ].join('\n');

  const parsed = parseInvoicesCsv(csv, {
    currency: 'INR',
    taxRate: 18,
    paymentTerms: 'Net 15',
  });

  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].invoiceNumber, 'INV-OK');
  assert.equal(parsed.rows[0].items[0].unitPrice, 1250.5);
  assert.equal(parsed.errors.length, 6);
});

test('parseInvoicesCsv detects conflicting metadata across grouped multi-item invoice rows', () => {
  const csv = [
    'Invoice Number,Client Name,Issue Date,Due Date,Currency,Item Description,Quantity,Unit Price',
    'INV-DUP,Alpha Studio,2026-06-01,2026-06-15,USD,Item One,1,1000',
    'INV-DUP,Beta Studio,2026-06-01,2026-06-15,USD,Item Two,1,500',
    'INV-DUP,Alpha Studio,2026-06-01,2026-06-15,EUR,Item Three,1,500',
  ].join('\n');

  const parsed = parseInvoicesCsv(csv, {
    currency: 'INR',
    taxRate: 18,
    paymentTerms: 'Net 15',
  });

  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].items.length, 1);
  assert.equal(parsed.errors.length, 2);
});

test('parseClientsCsv flags malformed non-empty email addresses', () => {
  const csv = [
    'Name,Company,Email',
    'Valid User,Valid Co,valid@example.com',
    'Bad Email User,Bad Co,not-an-email',
  ].join('\n');

  const res = parseClientsCsv(csv);
  assert.equal(res.rows.length, 1);
  assert.equal(res.errors.length, 1);
  assert.match(res.errors[0].message, /Invalid email address/);
});

test('parseInvoicesCsv extracts salutation-prefixed client names for matching and reports exact row numbers on errors', () => {
  const csv = [
    'Invoice Number,Client Name,Company,Issue Date,Due Date,Item Description,Quantity,Unit Price',
    'INV-9001,Dr. Maya Patel,Apex Clinics,2026-07-01,2026-07-15,Audit,1,1200',
    'INV-9002,,,2026-07-02,2026-07-16,Missing Client,1,500',
  ].join('\n');

  const parsed = parseInvoicesCsv(csv, {
    currency: 'INR',
    taxRate: 18,
    paymentTerms: 'Net 15',
  });

  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].clientSalutation, 'Dr.');
  assert.equal(stripLeadingSalutation(parsed.rows[0].clientName), 'Maya Patel');
  assert.equal(parsed.errors.length, 1);
  assert.equal(parsed.errors[0].rowNumber, 3);
  assert.match(parsed.errors[0].message, /Missing Client Name or Company/);
});
