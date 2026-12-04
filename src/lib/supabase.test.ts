import test from 'node:test';
import assert from 'node:assert/strict';
import { formatSupabaseError, normalizeSupabaseUrl } from './supabase';
import {
  mapClientRow,
  mapInvoiceRow,
  mapPaymentRow,
  mapTransactionRow,
  toClientRow,
  toInvoiceRow,
  toPaymentRow,
  toTransactionRow,
} from './supabaseDb';
import {
  isSafeRenderableAssetUrl,
  isStorageAssetRef,
  parseStorageAssetRef,
} from './storage';
import { summarizeMigrationReport, type MigrationReport } from './firebaseMigration';
import { createSeedWorkspace } from './seedData';

test('normalizeSupabaseUrl strips trailing slashes and /rest/v1 suffix', () => {
  assert.equal(
    normalizeSupabaseUrl('https://ajfeebiijdppcnqskanv.supabase.co/rest/v1/'),
    'https://ajfeebiijdppcnqskanv.supabase.co'
  );
  assert.equal(
    normalizeSupabaseUrl('https://ajfeebiijdppcnqskanv.supabase.co/'),
    'https://ajfeebiijdppcnqskanv.supabase.co'
  );
  assert.equal(normalizeSupabaseUrl(''), '');
});

test('formatSupabaseError maps PostgreSQL and PostgREST error codes to readable messages', () => {
  assert.match(formatSupabaseError({ code: 'PGRST205', message: 'not found' }), /not initialized/i);
  assert.match(formatSupabaseError({ code: '42501', message: 'denied' }), /Row Level Security/i);
  assert.match(
    formatSupabaseError({ code: '23505', message: 'duplicate key invoices_owner_number_uidx' }),
    /invoice or quote with this number already exists/i
  );
  assert.match(formatSupabaseError({ code: '23503', message: 'fk' }), /another account/i);
  assert.match(
    formatSupabaseError({ message: 'Unsupported provider: provider is not enabled' }),
    /Google sign-in is not enabled/i
  );
  assert.match(
    formatSupabaseError({ message: 'Email not confirmed' }),
    /verify your email address/i
  );
});

test('Supabase row mappers preserve IDs, financials, and convert empty optional FKs to null', () => {
  const uid = '11111111-2222-3333-4444-555555555555';
  const seed = createSeedWorkspace(uid);
  const sampleClient = seed.clients[0];
  const clientRow = toClientRow(uid, sampleClient);
  assert.equal(clientRow.owner_id, uid);
  assert.equal(clientRow.id, sampleClient.id);
  const clientBack = mapClientRow(clientRow);
  assert.equal(clientBack.name, sampleClient.name);
  assert.equal(clientBack.archived, sampleClient.archived);

  const sampleInvoice = seed.invoices[0];
  const invRow = toInvoiceRow(uid, sampleInvoice);
  assert.equal(invRow.project_id, null);
  assert.equal(invRow.owner_id, uid);
  const invBack = mapInvoiceRow(invRow, sampleInvoice.items);
  assert.equal(invBack.invoiceNumber, sampleInvoice.invoiceNumber);
  assert.equal(invBack.grandTotal, sampleInvoice.grandTotal);
  assert.equal(invBack.items?.length, sampleInvoice.items?.length);

  const orphanPaymentRow = toPaymentRow(uid, {
    ...seed.payments[0],
    invoiceId: '',
  });
  assert.equal(orphanPaymentRow.invoice_id, null);
  const paymentBack = mapPaymentRow(orphanPaymentRow);
  assert.equal(paymentBack.invoiceId, '');
  assert.equal(paymentBack.amount, seed.payments[0].amount);

  const manualTxRow = toTransactionRow(uid, {
    ...seed.transactions[0],
    clientId: '',
    invoiceId: '',
    paymentId: '',
  });
  assert.equal(manualTxRow.client_id, null);
  assert.equal(manualTxRow.invoice_id, null);
  assert.equal(manualTxRow.payment_id, null);
  const txBack = mapTransactionRow(manualTxRow);
  assert.equal(txBack.amount, seed.transactions[0].amount);
  assert.equal(txBack.type, seed.transactions[0].type);
});

test('Storage helpers validate sb-storage refs and reject unsafe asset URLs', () => {
  const ref = 'sb-storage://workspace-assets/user-123/logos/logo_1.png';
  assert.equal(isStorageAssetRef(ref), true);
  assert.equal(parseStorageAssetRef(ref), 'user-123/logos/logo_1.png');
  assert.equal(isSafeRenderableAssetUrl(ref), true);
  assert.equal(isSafeRenderableAssetUrl('data:image/png;base64,AAAA'), true);
  assert.equal(isSafeRenderableAssetUrl('https://example.com/logo.png'), true);
  assert.equal(isSafeRenderableAssetUrl('javascript:alert(1)'), false);
  assert.equal(isSafeRenderableAssetUrl('vbscript:msgbox(1)'), false);
  assert.equal(isStorageAssetRef('https://example.com/logo.png'), false);
  assert.equal(parseStorageAssetRef('https://example.com/logo.png'), null);
});

test('summarizeMigrationReport aggregates imported, skipped, and failed counts accurately', () => {
  const report: MigrationReport = {
    startedAt: '2026-12-04T00:00:00.000Z',
    completedAt: '2026-12-04T00:01:00.000Z',
    targetSupabaseUid: 'uid-1',
    entities: {
      businessProfile: { total: 1, imported: 1, skipped: 0, failed: 0, errors: [] },
      settings: { total: 1, imported: 1, skipped: 0, failed: 0, errors: [] },
      clients: { total: 5, imported: 3, skipped: 2, failed: 0, errors: [] },
      projects: { total: 2, imported: 2, skipped: 0, failed: 0, errors: [] },
      invoices: { total: 4, imported: 3, skipped: 0, failed: 1, errors: ['bad row'] },
      invoiceItems: { total: 8, imported: 8, skipped: 0, failed: 0, errors: [] },
      payments: { total: 3, imported: 2, skipped: 1, failed: 0, errors: [] },
      transactions: { total: 3, imported: 3, skipped: 0, failed: 0, errors: [] },
      notifications: { total: 2, imported: 2, skipped: 0, failed: 0, errors: [] },
      activityLogs: { total: 4, imported: 4, skipped: 0, failed: 0, errors: [] },
    },
  };

  assert.deepEqual(summarizeMigrationReport(report), {
    imported: 29,
    skipped: 3,
    failed: 1,
  });
});
