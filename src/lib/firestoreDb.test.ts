import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  isValidFirestoreId,
  MAX_ATOMIC_INVOICE_ITEMS,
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
  validateInvoiceItemPayloadForRules,
  validateInvoicePayloadForRules,
} from './firestoreMappers';
import { CURRENCY_LIST } from './currencies';
import { INVOICES_SAMPLE_CSV, parseInvoicesCsv } from './csv';
import { extractReadableError } from './firebase';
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
  assert.equal(2 + 2 * MAX_ATOMIC_INVOICE_ITEMS <= 20, true);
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
    ['archived', 'billingAddress', 'company', 'country', 'email', 'name', 'notes', 'ownerId', 'phone', 'salutation', 'taxNumber']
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

test('serialized Invoice, Item, Client, and ColorTheme payloads match live firestore.rules allowlists and enforce authoritative uid', () => {
  const rulesText = fs.readFileSync('firestore.rules', 'utf8');

  const extractList = (fnSig: string, method: 'hasAll' | 'hasOnly'): string[] => {
    const start = rulesText.indexOf(`function ${fnSig}`);
    assert.ok(start >= 0, `Rule helper ${fnSig} not found`);
    const end = rulesText.indexOf('\n    }', start);
    const block = rulesText.slice(start, end);
    const re = new RegExp(`${method}\\(\\[([\\s\\S]*?)\\]\\)`);
    const match = block.match(re);
    assert.ok(match, `${method} list not found in ${fnSig}`);
    return [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  };

  const assertRuleKeys = (
    label: string,
    payload: Record<string, unknown>,
    fnSig: string,
    requiredOverride?: string[]
  ) => {
    const hasAll = requiredOverride ?? extractList(fnSig, 'hasAll');
    const hasOnly = extractList(fnSig, 'hasOnly');
    const keys = Object.keys(payload);
    const missing = hasAll.filter((k) => !keys.includes(k));
    const extra = keys.filter((k) => !hasOnly.includes(k));
    assert.deepEqual(missing, [], `${label} missing required rule keys: ${missing.join(', ')}`);
    assert.deepEqual(extra, [], `${label} has disallowed extra rule keys: ${extra.join(', ')}`);
  };

  const authUid = 'user_auth_uid_123';
  const ts = { _serverTimestamp: true };

  // Confirm spoofed/demo ownerId is always overwritten with authoritative authUid
  const invoiceDoc: Record<string, unknown> = {
    ...toInvoiceCreateDoc(authUid, {
      id: 'inv_rule_1',
      ownerId: 'sandbox_user',
      clientId: 'cli_rule_1',
      projectId: 'proj_rule_1',
      documentType: 'invoice',
      invoiceNumber: 'INV-3001',
      templateId: 'minimal-editorial',
      accentColor: INVOICE_THEME_PRESETS[2].primary,
      colorTheme: INVOICE_THEME_PRESETS[2],
      status: 'Sent',
      issueDate: '2026-12-20',
      dueDate: '2027-01-04',
      currency: 'INR',
      paymentTerms: 'Net 15',
      referenceNumber: 'PO-42',
      taxEnabled: true,
      taxLabel: 'GST',
      taxMode: 'exclusive',
      discountType: 'percentage',
      discountValue: 5,
      invoiceTaxRate: 18,
      additionalCharges: 100,
      subtotal: 10000,
      totalDiscounts: 500,
      totalTaxes: 1710,
      grandTotal: 11310,
      amountPaid: 0,
      outstandingBalance: 11310,
      paymentInstructions: 'Bank transfer or UPI',
      notes: 'Thank you',
      terms: 'Net 15 days',
      signatureName: 'Studio Owner',
      customFields: [{ id: 'cf_1', label: 'GSTIN', value: '27AAAPL1234C1ZV' }],
      upiSnapshot: {
        enabled: true,
        upiId: 'studio@okaxis',
        payeeName: 'Studio',
        qrMode: 'dynamic',
        staticQrDataUrl: '',
        instructions: 'Scan to pay',
      },
      businessSnapshot: {
        businessName: 'Studio',
        logoDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
        email: 'billing@studio.example',
        phone: '+919999999999',
        address: 'Mumbai',
        website: 'https://studio.example',
        country: 'India',
        taxNumber: '27AAAPL1234C1ZV',
      },
      clientSnapshot: {
        name: 'Client Name',
        company: 'Client Co',
        email: 'ap@client.example',
        phone: '+918888888888',
        billingAddress: 'Delhi',
        country: 'India',
        taxNumber: '07AAAPL1234C1Z2',
      },
    } as Invoice & { projectId?: string }),
    createdAt: ts,
    updatedAt: ts,
  };

  assert.equal(invoiceDoc.ownerId, authUid);
  const requiredInvoiceKeys = [
    'ownerId',
    'clientId',
    'invoiceNumber',
    'templateId',
    'status',
    'issueDate',
    'dueDate',
    'currency',
    'grandTotal',
    'amountPaid',
    'outstandingBalance',
    'createdAt',
    'updatedAt',
  ];
  assertRuleKeys('Invoice', invoiceDoc, 'isValidInvoice(', requiredInvoiceKeys);
  const invStart = rulesText.indexOf('function isValidInvoiceFieldValues(');
  const invEnd = rulesText.indexOf('function isValidInvoiceCancelAction(');
  const invRuleSlice = rulesText.slice(invStart, invEnd);
  for (const key of requiredInvoiceKeys) {
    assert.ok(invRuleSlice.includes(`data.${key}`), `Expected direct access for required field data.${key}`);
  }
  const colorThemeKeys = Object.keys(invoiceDoc.colorTheme as Record<string, unknown>);
  const requiredColorThemeKeys = [
    'name',
    'primary',
    'darkPrimary',
    'secondary',
    'lightBg',
    'surface',
    'tableHeader',
    'totalHighlight',
    'border',
    'textPrimary',
    'textInverse',
  ];
  const allowedColorThemeKeys = new Set([...requiredColorThemeKeys, 'presetId']);
  for (const key of requiredColorThemeKeys) {
    assert.ok(colorThemeKeys.includes(key), `ColorTheme missing required key ${key}`);
  }
  for (const key of colorThemeKeys) {
    assert.ok(allowedColorThemeKeys.has(key), `ColorTheme has unexpected key ${key}`);
  }
  assert.ok(Object.keys(invoiceDoc.upiSnapshot as object).length <= 6);
  assert.ok(Object.keys(invoiceDoc.businessSnapshot as object).length <= 12);
  assert.ok(Object.keys(invoiceDoc.clientSnapshot as object).length <= 12);

  const itemDoc: Record<string, unknown> = {
    ...toInvoiceItemCreateDoc(
      authUid,
      'inv_rule_1',
      {
        id: 'item_rule_1',
        ownerId: 'other_user_uid',
        invoiceId: 'wrong_inv',
        sortOrder: 0,
        description: 'Design Sprint',
        quantity: 2,
        unit: 'hrs',
        unitPrice: 5000,
        discountType: 'fixed',
        discountValue: 0,
        taxRate: 18,
        lineTotal: 10000,
      },
      0
    ),
    createdAt: ts,
    updatedAt: ts,
  };
  assert.equal(itemDoc.ownerId, authUid);
  assert.equal(itemDoc.invoiceId, 'inv_rule_1');
  assertRuleKeys('InvoiceItem', itemDoc, 'isValidInvoiceItem(');

  const clientDoc: Record<string, unknown> = {
    ...toClientCreateDoc(authUid, {
      id: 'cli_rule_1',
      ownerId: 'sandbox_user',
      name: 'Client A',
      archived: false,
    } as Client),
    createdAt: ts,
    updatedAt: ts,
  };
  assert.equal(clientDoc.ownerId, authUid);
  assertRuleKeys('Client', clientDoc, 'isValidClient(');

  // Confirm canCreateInvoiceItem uses a single post-commit getAfter() with null guard for atomic batch creation
  assert.ok(rulesText.includes('getAfter(/databases/$(database)/documents/invoices/$(invoiceId))'));
  assert.ok(rulesText.includes('invoiceDoc != null'));
});

test('validateInvoicePayloadForRules and validateInvoiceItemPayloadForRules mirror firestore.rules constraints', () => {
  const uid = 'uid_valid_123';
  const validInv = toInvoiceCreateDoc(uid, {
    id: 'inv_check_1',
    ownerId: 'sandbox_user',
    clientId: 'cli_check_1',
    documentType: 'invoice',
    invoiceNumber: 'INV-4001',
    templateId: 'minimal-editorial',
    accentColor: INVOICE_THEME_PRESETS[0].primary,
    colorTheme: INVOICE_THEME_PRESETS[0],
    status: 'Sent',
    issueDate: '2026-12-20',
    dueDate: '2027-01-04',
    currency: 'INR',
    taxEnabled: true,
    taxLabel: 'GST',
    taxMode: 'exclusive',
    discountType: 'percentage',
    discountValue: 0,
    invoiceTaxRate: 18,
    additionalCharges: 0,
    subtotal: 1000,
    totalDiscounts: 0,
    totalTaxes: 180,
    grandTotal: 1180,
    amountPaid: 0,
    outstandingBalance: 1180,
    businessSnapshot: { businessName: 'Studio' },
    clientSnapshot: { name: 'Client' },
  });
  assert.deepEqual(validateInvoicePayloadForRules(validInv, uid), []);
  assert.ok(validateInvoicePayloadForRules({ ...validInv, ownerId: 'other_uid' }, uid).length > 0);
  assert.ok(validateInvoicePayloadForRules({ ...validInv, extraField: true }, uid).length > 0);
  assert.ok(validateInvoicePayloadForRules({ ...validInv, currency: 'rupees' }, uid).length > 0);

  const validItem = toInvoiceItemCreateDoc(
    uid,
    'inv_check_1',
    {
      id: 'item_check_1',
      ownerId: 'sandbox_user',
      invoiceId: 'wrong',
      sortOrder: 0,
      description: 'Consulting',
      quantity: 1,
      unit: 'hrs',
      unitPrice: 1000,
      discountType: 'fixed',
      discountValue: 0,
      taxRate: 18,
      lineTotal: 1180,
    },
    0
  );
  assert.deepEqual(validateInvoiceItemPayloadForRules(validItem, uid, 'inv_check_1'), []);
  assert.ok(validateInvoiceItemPayloadForRules(validItem, uid, 'other_inv').length > 0);
  assert.ok(validateInvoiceItemPayloadForRules({ ...validItem, quantity: 0 }, uid, 'inv_check_1').length > 0);
});

test('toInvoiceCreateDoc omits disabled empty upiSnapshot and validates upiSnapshot/customFields entries', () => {
  const uid = 'uid_upi_check';
  const base: Invoice = {
    id: 'inv_upi_omit',
    ownerId: uid,
    clientId: 'cli_upi_1',
    documentType: 'invoice',
    invoiceNumber: 'INV-5001',
    templateId: 'minimal-editorial',
    accentColor: INVOICE_THEME_PRESETS[0].primary,
    colorTheme: INVOICE_THEME_PRESETS[0],
    status: 'Draft',
    issueDate: '2026-12-20',
    dueDate: '2027-01-04',
    currency: 'INR',
    taxEnabled: false,
    taxLabel: '',
    taxMode: 'exclusive',
    discountType: 'percentage',
    discountValue: 0,
    invoiceTaxRate: 0,
    additionalCharges: 0,
    subtotal: 500,
    totalDiscounts: 0,
    totalTaxes: 0,
    grandTotal: 500,
    amountPaid: 0,
    outstandingBalance: 500,
    businessSnapshot: { businessName: 'Studio' },
    clientSnapshot: { name: 'Client' },
    upiSnapshot: {
      enabled: false,
      upiId: '',
      payeeName: 'Studio',
      qrMode: 'dynamic',
    },
  };

  const omitted = toInvoiceCreateDoc(uid, base);
  assert.equal('upiSnapshot' in omitted, false);
  assert.deepEqual(validateInvoicePayloadForRules(omitted, uid), []);

  const withValidUpi = toInvoiceCreateDoc(uid, {
    ...base,
    upiSnapshot: {
      enabled: true,
      upiId: 'studio@okaxis',
      payeeName: 'Studio',
      qrMode: 'dynamic',
      instructions: 'Pay via any UPI app',
    },
  });
  assert.equal('upiSnapshot' in withValidUpi, true);
  assert.deepEqual(validateInvoicePayloadForRules(withValidUpi, uid), []);

  assert.ok(
    validateInvoicePayloadForRules(
      { ...withValidUpi, upiSnapshot: { enabled: 'yes', qrMode: 'dynamic' } },
      uid
    ).length > 0
  );
  assert.ok(
    validateInvoicePayloadForRules(
      { ...withValidUpi, upiSnapshot: { enabled: true, extraKey: 'bad' } },
      uid
    ).length > 0
  );
  assert.ok(
    validateInvoicePayloadForRules(
      {
        ...omitted,
        customFields: [
          { id: 'cf_0', label: 'PO', value: '123' },
          { id: 'cf_1', label: 'Ref', value: '456', bad: true },
        ],
      },
      uid
    ).length > 0
  );
});

test('extractReadableError includes Firebase code/path/phase, detects expired sessions, and firebase.ts redacts emails from error info', () => {
  const permMsg = extractReadableError(
    new Error(
      JSON.stringify({
        code: 'permission-denied',
        error: 'Missing or insufficient permissions.',
        operationType: 'write',
        path: 'invoices/inv_123',
        phase: 'atomic-edit',
        authInfo: { userId: 'uid_1', isAuthenticated: true },
      })
    )
  );
  assert.match(permMsg, /permission-denied/);
  assert.match(permMsg, /invoices\/inv_123/);
  assert.match(permMsg, /\[atomic-edit\]/);

  const expiredMsg = extractReadableError(
    new Error(
      JSON.stringify({
        code: 'permission-denied',
        error: 'Missing or insufficient permissions.',
        operationType: 'write',
        path: 'invoices/inv_123',
        authInfo: { userId: null, isAuthenticated: false },
      })
    )
  );
  assert.match(expiredMsg, /session has expired/i);

  const invalidMsg = extractReadableError(
    new Error(
      JSON.stringify({
        code: 'invalid-argument',
        error: 'Invalid data.',
        operationType: 'create',
        path: 'invoices/inv_123',
        phase: 'invoice-parent',
      })
    )
  );
  assert.match(invalidMsg, /invalid-argument/);
  assert.match(invalidMsg, /invoices\/inv_123/);

  const unauthMsg = extractReadableError(
    new Error(
      JSON.stringify({
        code: 'unauthenticated',
        error: 'Unauthenticated.',
        operationType: 'get',
        path: 'clients/cli_1',
      })
    )
  );
  assert.match(unauthMsg, /session has expired/i);

  const notFoundMsg = extractReadableError(
    new Error(
      JSON.stringify({
        code: 'not-found',
        error: 'No document to update.',
        operationType: 'update',
        path: 'invoices/inv_missing',
      })
    )
  );
  assert.match(notFoundMsg, /invoices\/inv_missing/);

  const firebaseSrc = fs.readFileSync('src/lib/firebase.ts', 'utf8');
  assert.equal(/authInfo:\s*\{[\s\S]*?\bemail\s*:/.test(firebaseSrc), false);
  assert.equal(/providerInfo:[\s\S]*?\bemail\s*:/.test(firebaseSrc), false);
  assert.match(firebaseSrc, /isAuthenticated:\s*Boolean\(currentUser\?\.uid\)/);
  assert.match(firebaseSrc, /hasEmail:\s*Boolean\(currentUser\?\.email\)/);
});

test('extractReadableError surfaces uid, writeTargets, firstFailingStage, partialSummary, and checks without masking plain errors', () => {
  const atomicMsg = extractReadableError(
    new Error(
      JSON.stringify({
        code: 'permission-denied',
        error: 'Missing or insufficient permissions.',
        operationType: 'write',
        path: 'payments/pay_123',
        phase: 'record-payment-atomic-commit',
        authInfo: { userId: 'uid_owner_99', isAuthenticated: true },
        diagnostics: {
          workflowStage: 'record-payment-atomic-commit',
          writeTargets: ['UPDATE invoices/inv_1', 'CREATE payments/pay_123', 'CREATE transactions/tx_123'],
          checks: { invoiceOwnerMatchesUid: true, paymentOwnerMatchesUid: true },
        },
      })
    )
  );
  assert.match(atomicMsg, /permission-denied/);
  assert.match(atomicMsg, /payments\/pay_123/);
  assert.match(atomicMsg, /\[record-payment-atomic-commit\]/);
  assert.match(atomicMsg, /uid=uid_owner_99/);
  assert.match(atomicMsg, /UPDATE invoices\/inv_1/);
  assert.match(atomicMsg, /invoiceOwnerMatchesUid=true/);

  const csvPartialMsg = extractReadableError(
    new Error(
      JSON.stringify({
        code: 'permission-denied',
        error: 'Missing or insufficient permissions.',
        operationType: 'update',
        path: 'invoices/inv_9',
        phase: 'csv-invoice-status-promote',
        authInfo: { userId: 'uid_owner_99', isAuthenticated: true },
        diagnostics: {
          firstFailingStage: 'csv-invoice-status-promote',
          batchSize: 5,
          totalBatchOps: 30,
          partialSummary: '1 invoice(s) finalized before failure at csv-invoice-status-promote',
        },
      })
    )
  );
  assert.match(csvPartialMsg, /firstFailingStage=csv-invoice-status-promote/);
  assert.match(csvPartialMsg, /batchSize=5/);
  assert.match(csvPartialMsg, /totalBatchOps=30/);
  assert.match(csvPartialMsg, /1 invoice\(s\) finalized before failure/);

  const dbSrc = fs.readFileSync('src/lib/firestoreDb.ts', 'utf8');
  assert.match(dbSrc, /export const MAX_INVOICE_PROMOTE_BATCH_OPS = 5;/);
  assert.match(dbSrc, /stagedPromotions\.length; i \+= MAX_INVOICE_PROMOTE_BATCH_OPS/);

  const plainBizMsg = extractReadableError(new Error('Payment exceeds outstanding invoice balance.'));
  assert.equal(plainBizMsg, 'Payment exceeds outstanding invoice balance.');
});

