import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isValidFirestoreId,
  MAX_INVOICE_CREATE_BATCH_OPS,
  MAX_ITEM_MUTATION_BATCH_OPS,
  MAX_PAYMENT_CREATE_BATCH_OPS,
  mapBusinessProfileDoc,
  mapInvoiceDoc,
  mapSettingsDoc,
  needsBusinessProfileSchemaRepair,
  needsSettingsSchemaRepair,
  sanitizeBusinessSnapshot,
  sanitizeDocId,
  toBusinessProfileUpdateDoc,
  toClientCreateDoc,
  toInvoiceCreateDoc,
  toInvoiceItemCreateDoc,
  toInvoiceItemUpdateDoc,
  toInvoiceUpdateDoc,
  toPaymentCreateDoc,
  toPaymentUpdateDoc,
  toSettingsCreateDoc,
  toSettingsUpdateDoc,
  toTransactionCreateDoc,
  tsToIso,
} from './firestoreMappers';
import { CURRENCY_LIST } from './currencies';
import { INVOICES_SAMPLE_CSV, parseInvoicesCsv } from './csv';
import { calculateInvoiceTotals, normalizeItemsWithTotals } from './finance';
import { INVOICE_THEME_PRESETS, resolveInvoiceTheme } from './invoiceColors';
import { isSafeRenderableAssetUrl } from './storage';
import { summarizeWorkspaceImportReport, type WorkspaceImportReport } from './workspaceImport';
import type { Client, Invoice, InvoiceItem, Payment, Transaction } from '../types/models';

test('sanitizeDocId & isValidFirestoreId enforce safe Firestore document IDs', () => {
  assert.equal(isValidFirestoreId('inv_123-abc'), true);
  assert.equal(isValidFirestoreId('../etc/passwd'), false);
  assert.equal(isValidFirestoreId('a'.repeat(129)), false);
  assert.equal(sanitizeDocId('inv_123-abc', 'inv'), 'inv_123-abc');
  const sanitized = sanitizeDocId('../bad/id', 'inv');
  assert.equal(isValidFirestoreId(sanitized), true);
});

test('tsToIso handles Firestore Timestamp objects, plain seconds, Dates, and strings', () => {
  assert.equal(tsToIso('2026-04-01T10:00:00.000Z'), '2026-04-01T10:00:00.000Z');
  assert.equal(
    tsToIso({ toDate: () => new Date('2026-04-02T12:00:00.000Z') }),
    '2026-04-02T12:00:00.000Z'
  );
  assert.equal(tsToIso({ seconds: 1700000000, nanoseconds: 0 }), '2023-11-14T22:13:20.000Z');
  assert.equal(tsToIso(undefined), undefined);
});

test('toInvoiceCreateDoc & toInvoiceUpdateDoc omit id, items, null/undefined, and strip snapshot bloat', () => {
  const sampleInvoice: Invoice & { projectId?: string } = {
    id: 'inv_101',
    ownerId: 'uid_abc',
    clientId: 'cli_202',
    documentType: 'invoice',
    invoiceNumber: 'INV-1001',
    templateId: 'creative-agency' as Invoice['templateId'],
    accentColor: '#1e78b4',
    status: 'Sent',
    issueDate: '2026-04-01',
    dueDate: '2026-04-16',
    currency: 'INR',
    paymentTerms: 'Net 15',
    referenceNumber: '',
    taxEnabled: true,
    taxLabel: 'GST',
    taxMode: 'exclusive',
    discountType: 'fixed',
    discountValue: 0,
    invoiceTaxRate: 18,
    additionalCharges: 0,
    subtotal: 10000,
    totalDiscounts: 0,
    totalTaxes: 1800,
    grandTotal: 11800,
    amountPaid: 0,
    outstandingBalance: 11800,
    paymentInstructions: '',
    notes: 'x'.repeat(2500),
    terms: '',
    signatureName: '',
    customFields: [{ id: 'cf 1', label: 'PO', value: 'PO-99' }],
    businessSnapshot: {
      businessName: 'Studio Test',
      ownerId: 'uid_abc',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-02',
    } as unknown as Invoice['businessSnapshot'],
    clientSnapshot: { name: 'Acme Client' },
    items: [],
  };

  const createDoc = toInvoiceCreateDoc('uid_abc', sampleInvoice);
  assert.equal('id' in createDoc, false);
  assert.equal('items' in createDoc, false);
  assert.equal('projectId' in createDoc, false);
  assert.equal('upiSnapshot' in createDoc, false);
  assert.equal('colorTheme' in createDoc, false);
  assert.equal(createDoc.templateId, 'gradient-studio');
  assert.equal((createDoc.notes as string).length, 2000);

  const bizSnap = createDoc.businessSnapshot as Record<string, unknown>;
  assert.equal('ownerId' in bizSnap, false);
  assert.equal('createdAt' in bizSnap, false);
  assert.equal(bizSnap.businessName, 'Studio Test');

  const updateDoc = toInvoiceUpdateDoc('uid_abc', sampleInvoice);
  assert.equal('ownerId' in updateDoc, false);
  assert.equal('createdAt' in updateDoc, false);
});

test('toInvoiceItemCreateDoc & toInvoiceItemUpdateDoc enforce positive quantity & non-empty description', () => {
  const item: InvoiceItem = {
    id: 'item_1',
    ownerId: 'uid_abc',
    invoiceId: 'inv_101',
    sortOrder: 0,
    description: '   ',
    quantity: 0,
    unit: 'hrs',
    unitPrice: -50,
    discountType: 'fixed',
    discountValue: 0,
    taxRate: 150,
    lineTotal: 0,
  };

  const createItem = toInvoiceItemCreateDoc('uid_abc', 'inv_101', item, 0);
  assert.equal('id' in createItem, false);
  assert.equal(createItem.description, 'Service / Line Item');
  assert.equal(Number(createItem.quantity) > 0, true);
  assert.equal(createItem.unitPrice, 0);
  assert.equal(createItem.taxRate, 100);

  const updateItem = toInvoiceItemUpdateDoc(item, 0);
  assert.equal('ownerId' in updateItem, false);
  assert.equal('invoiceId' in updateItem, false);
});

test('toPaymentCreateDoc & toPaymentUpdateDoc strictly match Firestore rules affectedKeys', () => {
  const payment: Payment = {
    id: 'pay_1',
    ownerId: 'uid_abc',
    receiptNumber: 'RCPT-001',
    invoiceId: 'inv_101',
    invoiceNumber: 'INV-1001',
    clientId: 'cli_202',
    clientName: 'Client A',
    amount: 0,
    currency: 'INR',
    paymentDate: '2026-04-05',
    method: 'UPI',
    referenceNumber: 'UTR999',
    notes: 'Paid in full',
  };

  const created = toPaymentCreateDoc('uid_abc', payment);
  assert.equal(Number(created.amount) > 0, true);
  assert.equal('id' in created, false);

  const updated = toPaymentUpdateDoc({
    amount: 5000,
    paymentDate: '2026-04-06',
    method: 'Bank Transfer',
  });
  assert.deepEqual(Object.keys(updated).sort(), ['amount', 'method', 'paymentDate']);
});

test('BusinessProfile, Settings, and Mappers strip forbidden update keys & convert timestamps', () => {
  const bizPatch = toBusinessProfileUpdateDoc({
    ownerId: 'uid_abc',
    businessName: 'Nova Studio',
  });
  assert.equal('ownerId' in bizPatch, false);
  assert.equal(bizPatch.businessName, 'Nova Studio');

  const settingsCreate = toSettingsCreateDoc('uid_abc', {
    defaultTaxRate: 250,
    defaultTemplate: 'creative-agency' as Invoice['templateId'],
  });
  assert.equal(settingsCreate.defaultTaxRate, 100);
  assert.equal(settingsCreate.defaultTemplate, 'gradient-studio');

  const settingsPatch = toSettingsUpdateDoc({
    ownerId: 'uid_abc',
    theme: 'dark',
    upiStaticQrDataUrl: 'sb-storage://dead-ref',
  });
  assert.equal('ownerId' in settingsPatch, false);
  assert.equal(settingsPatch.theme, 'dark');
  assert.equal(settingsPatch.upiStaticQrDataUrl, '');

  const mappedBiz = mapBusinessProfileDoc('uid_1', {
    businessName: 'Mapped Co',
    createdAt: { seconds: 1700000000, nanoseconds: 0 },
  });
  assert.equal(mappedBiz.createdAt, '2023-11-14T22:13:20.000Z');

  const mappedSettings = mapSettingsDoc('uid_1', { defaultTemplate: 'minimal-editorial' });
  assert.equal(mappedSettings.defaultTemplate, 'minimal-editorial');

  const mappedInv = mapInvoiceDoc('inv_1', {
    invoiceNumber: 'INV-1',
    clientId: 'cli_1',
    createdAt: { toDate: () => new Date('2026-01-01T00:00:00.000Z') },
  });
  assert.equal(mappedInv.createdAt, '2026-01-01T00:00:00.000Z');

  const cleanSnap = sanitizeBusinessSnapshot({
    businessName: 'Studio',
    logoDataUrl: 'sb-storage://old-bucket/logo.png',
  });
  assert.equal(cleanSnap.logoDataUrl, undefined);
});

test('isSafeRenderableAssetUrl rejects unsafe protocols and dead storage refs', () => {
  assert.equal(isSafeRenderableAssetUrl('data:image/png;base64,iVBOR'), true);
  assert.equal(isSafeRenderableAssetUrl('https://example.com/logo.png'), true);
  assert.equal(isSafeRenderableAssetUrl('/src/assets/logo.png'), true);
  assert.equal(isSafeRenderableAssetUrl('sb-storage://workspace-assets/logo.png'), false);
  assert.equal(isSafeRenderableAssetUrl('javascript:alert(1)'), false);
});

test('summarizeWorkspaceImportReport aggregates counts across all entities', () => {
  const report: WorkspaceImportReport = {
    startedAt: '2026-04-01T00:00:00Z',
    completedAt: '2026-04-01T00:00:05Z',
    targetUid: 'uid_1',
    entities: {
      businessProfile: { total: 1, imported: 1, skipped: 0, failed: 0, errors: [] },
      settings: { total: 1, imported: 1, skipped: 0, failed: 0, errors: [] },
      clients: { total: 3, imported: 2, skipped: 1, failed: 0, errors: [] },
      invoices: { total: 4, imported: 3, skipped: 1, failed: 0, errors: [] },
      invoiceItems: { total: 8, imported: 8, skipped: 0, failed: 0, errors: [] },
      payments: { total: 2, imported: 2, skipped: 0, failed: 0, errors: [] },
      transactions: { total: 2, imported: 1, skipped: 0, failed: 1, errors: ['err'] },
      notifications: { total: 0, imported: 0, skipped: 0, failed: 0, errors: [] },
      activityLogs: { total: 0, imported: 0, skipped: 0, failed: 0, errors: [] },
    },
  };
  assert.deepEqual(summarizeWorkspaceImportReport(report), {
    imported: 18,
    skipped: 2,
    failed: 1,
  });
});

test('all 12 supported currencies persist through invoice mapper without defaulting to INR', () => {
  assert.equal(CURRENCY_LIST.length, 12);
  for (const cur of CURRENCY_LIST) {
    const doc = toInvoiceCreateDoc('uid_abc', {
      id: `inv_${cur.code}`,
      ownerId: 'uid_abc',
      clientId: 'cli_1',
      invoiceNumber: `INV-${cur.code}`,
      templateId: 'editorial-split',
      status: 'Sent',
      issueDate: '2026-12-01',
      dueDate: '2026-12-15',
      currency: cur.code,
      taxMode: 'exclusive',
      discountType: 'fixed',
      discountValue: 0,
      invoiceTaxRate: 0,
      additionalCharges: 0,
      subtotal: 100,
      totalDiscounts: 0,
      totalTaxes: 0,
      grandTotal: 100,
      amountPaid: 0,
      outstandingBalance: 100,
      businessSnapshot: { businessName: 'Studio' },
      clientSnapshot: { name: 'Client' },
    });
    assert.equal(doc.currency, cur.code, `Currency ${cur.code} should be preserved`);
  }
});

test('asset URL allowlist rejects arbitrary insecure http and javascript URLs while permitting https and localhost', () => {
  assert.equal(isSafeRenderableAssetUrl('http://example.com/logo.png'), false);
  assert.equal(isSafeRenderableAssetUrl('http://localhost:3000/logo.png'), true);
  assert.equal(isSafeRenderableAssetUrl('data:text/html,<script>alert(1)</script>'), false);

  const bizUpdate = toBusinessProfileUpdateDoc({
    logoDataUrl: 'http://untrusted.example.com/logo.png',
  });
  assert.equal(bizUpdate.logoDataUrl, '');

  const settingsHttps = toSettingsUpdateDoc({
    upiStaticQrDataUrl: 'https://cdn.example.com/qr.png',
  });
  assert.equal(settingsHttps.upiStaticQrDataUrl, 'https://cdn.example.com/qr.png');
});

test('settings mappers preserve quote sequence fields and clamp invalid numbers safely', () => {
  const created = toSettingsCreateDoc('uid_abc', {
    quotePrefix: 'EST',
    nextQuoteNumber: 2050,
  });
  assert.equal(created.quotePrefix, 'EST');
  assert.equal(created.nextQuoteNumber, 2050);

  const patched = toSettingsUpdateDoc({
    quotePrefix: 'QTN',
    nextQuoteNumber: 0,
  });
  assert.equal(patched.quotePrefix, 'QTN');
  assert.equal(patched.nextQuoteNumber, 1);
});

test('Firestore batch budget constants remain safely below the 20 cross-document rule-call cap', () => {
  assert.equal(MAX_INVOICE_CREATE_BATCH_OPS <= 4, true);
  assert.equal(MAX_ITEM_MUTATION_BATCH_OPS <= 4, true);
  assert.equal(MAX_PAYMENT_CREATE_BATCH_OPS <= 2, true);
});

test('schema repair helpers detect legacy/malformed BusinessProfile and Settings docs non-destructively', () => {
  const validBiz = {
    ownerId: 'uid_1',
    businessName: 'Studio',
    createdAt: 'ts',
    updatedAt: 'ts',
  };
  assert.equal(needsBusinessProfileSchemaRepair(validBiz, 'uid_1'), false);
  assert.equal(needsBusinessProfileSchemaRepair({ ...validBiz, createdAt: undefined }, 'uid_1'), true);
  assert.equal(needsBusinessProfileSchemaRepair({ ...validBiz, legacyField: 'x' }, 'uid_1'), true);

  const validSettings = {
    ownerId: 'uid_1',
    invoicePrefix: 'INV',
    nextInvoiceNumber: 1001,
    defaultCurrency: 'INR',
    defaultTemplate: 'bold-statement',
    theme: 'light',
    createdAt: 'ts',
    updatedAt: 'ts',
  };
  assert.equal(needsSettingsSchemaRepair(validSettings, 'uid_1'), false);
  assert.equal(needsSettingsSchemaRepair({ ...validSettings, theme: 'system' }, 'uid_1'), true);
  assert.equal(needsSettingsSchemaRepair({ ...validSettings, unknownKey: 123 }, 'uid_1'), true);
});

test('mapInvoiceDoc and toInvoiceCreateDoc cap customFields to 10 entries', () => {
  const manyFields = Array.from({ length: 15 }, (_, idx) => ({
    id: `cf_${idx}`,
    label: `Label ${idx}`,
    value: `Val ${idx}`,
  }));
  const mapped = mapInvoiceDoc('inv_cf', {
    invoiceNumber: 'INV-CF',
    clientId: 'cli_1',
    customFields: manyFields,
  });
  assert.equal(mapped.customFields?.length, 10);

  const created = toInvoiceCreateDoc('uid_1', {
    ...mapped,
    ownerId: 'uid_1',
  });
  assert.equal((created.customFields as unknown[]).length, 10);
  const firstCustom = (created.customFields as Array<Record<string, unknown>>)[0];
  assert.deepEqual(Object.keys(firstCustom).sort(), ['id', 'label', 'value']);
});

test('Firestore rules field allowlists match serialized Client, Invoice, Item, Payment, Transaction, and ColorTheme', () => {
  const clientPayload = toClientCreateDoc('uid_1', {
    id: 'cli_1',
    ownerId: 'uid_1',
    name: 'Alice Dev',
    company: 'Acme Co',
    email: 'alice@acme.co',
    phone: '+1 555 0100',
    billingAddress: '101 Main St',
    country: 'United States',
    taxNumber: 'TAX-1',
    notes: 'VIP',
    archived: false,
  } as Client);
  assert.deepEqual(
    Object.keys(clientPayload).sort(),
    ['archived', 'billingAddress', 'company', 'country', 'email', 'name', 'notes', 'ownerId', 'phone', 'taxNumber']
  );

  const settingsPayload = toSettingsCreateDoc('uid_1', {
    defaultColorTheme: INVOICE_THEME_PRESETS[0],
    customThemes: [{ id: 'thm_1', theme: INVOICE_THEME_PRESETS[1] }],
  });
  const savedThemes = settingsPayload.customThemes as Array<{ id: string; theme: Record<string, unknown> }>;
  assert.equal(savedThemes.length, 1);
  assert.deepEqual(Object.keys(savedThemes[0]).sort(), ['id', 'theme']);
  assert.equal(typeof savedThemes[0].theme.name, 'string');
  assert.equal('primary' in savedThemes[0].theme, true);
  assert.equal('textInverse' in savedThemes[0].theme, true);

  const txPayload = toTransactionCreateDoc('uid_1', {
    id: 'tx_1',
    ownerId: 'uid_1',
    date: '2026-12-10',
    description: 'Invoice INV-1',
    clientId: 'cli_1',
    invoiceId: 'inv_1',
    paymentId: 'pay_1',
    type: 'Income',
    amount: 500,
    currency: 'USD',
    method: 'Bank Transfer',
    notes: '',
  } as Transaction);
  assert.equal(txPayload.ownerId, 'uid_1');
  assert.equal(txPayload.type, 'Income');
});

test('INVOICES_SAMPLE_CSV parses multi-item invoice and quote into rule-compliant Firestore payloads', () => {
  const parsed = parseInvoicesCsv(INVOICES_SAMPLE_CSV, {
    currency: 'INR',
    taxRate: 18,
    paymentTerms: 'Net 15',
  });
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].items.length, 2);

  for (const row of parsed.rows) {
    const invId = sanitizeDocId(row.invoiceNumber, 'inv');
    const items = normalizeItemsWithTotals(
      row.items.map((it, idx) => ({
        id: `item_${idx}`,
        ownerId: 'uid_csv',
        invoiceId: invId,
        sortOrder: idx,
        description: it.description,
        quantity: it.quantity,
        unit: it.unit,
        unitPrice: it.unitPrice,
        discountType: 'fixed',
        discountValue: 0,
        taxRate: row.taxEnabled ? it.taxRate : 0,
        lineTotal: 0,
      })),
      row.currency,
      row.invoiceTaxRate,
      row.taxMode,
      row.taxEnabled
    );
    const totals = calculateInvoiceTotals({
      items,
      currency: row.currency,
      taxEnabled: row.taxEnabled,
      taxMode: row.taxMode,
      discountType: 'fixed',
      discountValue: 0,
      invoiceTaxRate: row.invoiceTaxRate,
      additionalCharges: 0,
      amountPaid: 0,
    });
    const invDoc = toInvoiceCreateDoc('uid_csv', {
      id: invId,
      ownerId: 'uid_csv',
      clientId: 'cli_csv_1',
      documentType: row.documentType,
      invoiceNumber: row.invoiceNumber,
      templateId: 'minimal-editorial',
      status: row.status,
      issueDate: row.issueDate,
      dueDate: row.dueDate,
      currency: row.currency,
      taxEnabled: row.taxEnabled,
      taxMode: row.taxMode,
      discountType: 'fixed',
      discountValue: 0,
      invoiceTaxRate: row.invoiceTaxRate,
      additionalCharges: 0,
      subtotal: totals.subtotal,
      totalDiscounts: totals.totalDiscounts,
      totalTaxes: totals.totalTaxes,
      grandTotal: totals.grandTotal,
      amountPaid: totals.amountPaid,
      outstandingBalance: totals.outstandingBalance,
      businessSnapshot: { businessName: 'Studio' },
      clientSnapshot: { name: row.clientName },
    });
    assert.equal(isValidFirestoreId(String(invDoc.clientId)), true);
    assert.equal(typeof invDoc.invoiceNumber, 'string');
    assert.equal((invDoc.grandTotal as number) > 0, true);

    items.forEach((item, idx) => {
      const itemDoc = toInvoiceItemCreateDoc('uid_csv', invId, item, idx);
      assert.equal(itemDoc.invoiceId, invId);
      assert.equal((itemDoc.quantity as number) > 0, true);
      assert.equal(typeof itemDoc.description, 'string');
    });
  }
});

test('payment receipt theme resolution prioritizes linked invoice colorTheme or accentColor over settings default', () => {
  const settingsDefault = INVOICE_THEME_PRESETS[0]; // Classic Black (#181B1A)
  const invoiceTheme = INVOICE_THEME_PRESETS[4]; // Forest Green (#1E4D3B)
  const resolveEffective = (invTheme?: Invoice['colorTheme'], invAccent?: string) =>
    invTheme || (!invAccent ? settingsDefault : undefined);

  const fromInvoiceTheme = resolveInvoiceTheme(
    'modern-card',
    resolveEffective(invoiceTheme, undefined),
    undefined
  );
  assert.equal(fromInvoiceTheme.primary, invoiceTheme.primary);

  const invoiceAccent = '#D97706';
  const fromInvoiceAccent = resolveInvoiceTheme(
    'modern-card',
    resolveEffective(undefined, invoiceAccent),
    invoiceAccent
  );
  assert.equal(fromInvoiceAccent.primary, invoiceAccent);

  const fromSettingsDefault = resolveInvoiceTheme(
    'modern-card',
    resolveEffective(undefined, undefined),
    undefined
  );
  assert.equal(fromSettingsDefault.primary, settingsDefault.primary);
});


