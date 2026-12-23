import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  CLIENT_SALUTATIONS,
  DEFAULT_CLIENT_SALUTATION,
  extractLeadingSalutation,
  formatClientName,
  formatClientPrimaryLabel,
  formatClientSelectLabel,
  normalizeSalutation,
  stripLeadingSalutation,
} from './salutation';
import {
  CLIENTS_SAMPLE_CSV,
  INVOICES_SAMPLE_CSV,
  buildCsv,
  parseClientsCsv,
  parseInvoicesCsv,
} from './csv';
import {
  mapClientDoc,
  sanitizeClientSnapshot,
  toClientCreateDoc,
  toClientUpdateDoc,
  toInvoiceCreateDoc,
  validateInvoicePayloadForRules,
} from './firestoreMappers';
import type { Client, Invoice } from '../types/models';

test('CLIENT_SALUTATIONS contains all required titles with Mr. as default', () => {
  assert.deepEqual(CLIENT_SALUTATIONS, [
    'Mr.',
    'Mrs.',
    'Ms.',
    'Miss',
    'Dr.',
    'Prof.',
    'Mx.',
    'None',
  ]);
  assert.equal(DEFAULT_CLIENT_SALUTATION, 'Mr.');
});

test('normalizeSalutation normalizes casing, missing periods, and defaults blank/missing to Mr.', () => {
  assert.equal(normalizeSalutation(undefined), 'Mr.');
  assert.equal(normalizeSalutation(null), 'Mr.');
  assert.equal(normalizeSalutation(''), 'Mr.');
  assert.equal(normalizeSalutation('   '), 'Mr.');
  assert.equal(normalizeSalutation('mr'), 'Mr.');
  assert.equal(normalizeSalutation('mrs'), 'Mrs.');
  assert.equal(normalizeSalutation('MS.'), 'Ms.');
  assert.equal(normalizeSalutation('miss.'), 'Miss');
  assert.equal(normalizeSalutation('dr'), 'Dr.');
  assert.equal(normalizeSalutation('PROF'), 'Prof.');
  assert.equal(normalizeSalutation('mx'), 'Mx.');
  assert.equal(normalizeSalutation('none'), 'None');
  assert.equal(normalizeSalutation('UnknownTitle'), 'Mr.');
});

test('formatClientName formats dynamically, respects None, and prevents duplicate titles', () => {
  assert.equal(formatClientName('Ibrahim Badusha', 'Mr.'), 'Mr. Ibrahim Badusha');
  assert.equal(formatClientName('Ibrahim Badusha', undefined), 'Mr. Ibrahim Badusha');
  assert.equal(formatClientName('Ibrahim Badusha', 'None'), 'Ibrahim Badusha');
  assert.equal(formatClientName('Aisha Khan', 'Mrs.'), 'Mrs. Aisha Khan');
  assert.equal(formatClientName('Maya Patel', 'Dr.'), 'Dr. Maya Patel');

  // Avoid duplicate salutation when name already contains the same title
  assert.equal(formatClientName('Mr. Ibrahim Badusha', 'Mr.'), 'Mr. Ibrahim Badusha');
  assert.equal(formatClientName('Dr. Maya Patel', 'Dr.'), 'Dr. Maya Patel');

  // Replace mismatched leading title instead of stacking two titles
  assert.equal(formatClientName('Mr. Maya Patel', 'Dr.'), 'Dr. Maya Patel');
  assert.equal(formatClientName('Dr. Maya Patel', 'None'), 'Dr. Maya Patel');

  assert.equal(extractLeadingSalutation('Prof. Vikram Rao'), 'Prof.');
  assert.equal(extractLeadingSalutation('Vikram Rao'), null);
  assert.equal(stripLeadingSalutation('Ms. Elena Vance'), 'Elena Vance');

  assert.equal(formatClientName('', 'Mr.'), '');
});

test('formatClientPrimaryLabel and formatClientSelectLabel respect company and salutation', () => {
  assert.equal(
    formatClientPrimaryLabel({ name: 'Ibrahim Badusha', salutation: 'Mr.', company: '' }),
    'Mr. Ibrahim Badusha'
  );
  assert.equal(
    formatClientPrimaryLabel({ name: 'Ibrahim Badusha', salutation: 'None', company: '' }),
    'Ibrahim Badusha'
  );
  assert.equal(
    formatClientPrimaryLabel({
      name: 'Maya Patel',
      salutation: 'Dr.',
      company: 'Apex Clinics',
    }),
    'Apex Clinics'
  );
  assert.equal(
    formatClientSelectLabel({
      name: 'Maya Patel',
      salutation: 'Dr.',
      company: 'Apex Clinics',
    }),
    'Apex Clinics (Dr. Maya Patel)'
  );
  assert.equal(
    formatClientSelectLabel({ name: 'Ibrahim Badusha', salutation: 'Mx.' }),
    'Mx. Ibrahim Badusha'
  );
});

test('Firestore client mappers keep salutation separate and default legacy records to Mr.', () => {
  const legacyClient = mapClientDoc('cli_legacy', {
    ownerId: 'uid_1',
    name: 'Ibrahim Badusha',
    company: '',
    email: 'ibrahim@example.com',
    archived: false,
  });
  assert.equal(legacyClient.salutation, 'Mr.');
  assert.equal(legacyClient.name, 'Ibrahim Badusha');

  const clientWithDr: Client = {
    id: 'cli_dr',
    ownerId: 'uid_1',
    salutation: 'Dr.',
    name: 'Maya Patel',
    company: 'Apex Clinics',
    email: 'maya@apex.example',
    archived: false,
  };
  const createDoc = toClientCreateDoc('uid_1', clientWithDr);
  const updateDoc = toClientUpdateDoc(clientWithDr);
  assert.equal(createDoc.salutation, 'Dr.');
  assert.equal(createDoc.name, 'Maya Patel');
  assert.equal(updateDoc.salutation, 'Dr.');
  assert.equal(updateDoc.name, 'Maya Patel');

  const rulesText = fs.readFileSync('firestore.rules', 'utf8');
  assert.match(rulesText, /function isValidSalutation\(/);
  assert.match(rulesText, /'salutation'/);
  assert.match(rulesText, /isValidSalutation\(data\.salutation\)/);
});

test('sanitizeClientSnapshot and quote-to-invoice payload preserve salutation including None', () => {
  assert.equal(sanitizeClientSnapshot({ name: 'Ibrahim Badusha' }).salutation, 'Mr.');
  assert.equal(
    sanitizeClientSnapshot({ name: 'Maya Patel', salutation: 'Dr.' }).salutation,
    'Dr.'
  );
  assert.equal(
    sanitizeClientSnapshot({ name: 'Ibrahim Badusha', salutation: 'None' }).salutation,
    'None'
  );

  const quote: Invoice = {
    id: 'qt_1',
    ownerId: 'uid_1',
    clientId: 'cli_1',
    documentType: 'quote',
    invoiceNumber: 'QT-1001',
    templateId: 'modern-card',
    accentColor: '#1e78b4',
    status: 'Sent',
    issueDate: '2026-12-01',
    dueDate: '2026-12-15',
    currency: 'INR',
    paymentTerms: 'Net 15',
    referenceNumber: '',
    taxEnabled: false,
    taxLabel: '',
    taxMode: 'exclusive',
    discountType: 'fixed',
    discountValue: 0,
    invoiceTaxRate: 0,
    additionalCharges: 0,
    subtotal: 1000,
    totalDiscounts: 0,
    totalTaxes: 0,
    grandTotal: 1000,
    amountPaid: 0,
    outstandingBalance: 1000,
    paymentInstructions: '',
    notes: '',
    terms: '',
    signatureName: '',
    customFields: [],
    businessSnapshot: { businessName: 'Inovi Gen' },
    clientSnapshot: {
      salutation: 'Mrs.',
      name: 'Priya Menon',
      company: 'Menon Studio',
    },
    items: [],
  };

  // Simulated quote -> invoice conversion keeps clientSnapshot.salutation
  const convertedInvoice: Invoice = {
    ...quote,
    id: 'inv_2',
    documentType: 'invoice',
    invoiceNumber: 'INV-1002',
    status: 'Draft',
  };
  const payload = toInvoiceCreateDoc('uid_1', convertedInvoice);
  assert.equal((payload.clientSnapshot as Record<string, unknown>).salutation, 'Mrs.');
  assert.equal((payload.clientSnapshot as Record<string, unknown>).name, 'Priya Menon');
  assert.deepEqual(validateInvoicePayloadForRules(payload, 'uid_1'), []);

  const invalidPayload = {
    ...payload,
    clientSnapshot: { ...(payload.clientSnapshot as Record<string, unknown>), salutation: 'King' },
  };
  assert.ok(
    validateInvoicePayloadForRules(invalidPayload, 'uid_1').some((msg) =>
      msg.includes('clientSnapshot.salutation')
    )
  );
});

test('CSV import/export supports Salutation column, defaults missing/empty to Mr., and keeps legacy templates working', () => {
  // Sample CSV templates parse cleanly with salutations
  const sampleClients = parseClientsCsv(CLIENTS_SAMPLE_CSV);
  assert.equal(sampleClients.errors.length, 0);
  assert.equal(sampleClients.rows[0].salutation, 'Mr.');
  assert.equal(sampleClients.rows[1].salutation, 'Ms.');

  const sampleInvoices = parseInvoicesCsv(INVOICES_SAMPLE_CSV, {
    currency: 'INR',
    taxRate: 18,
    paymentTerms: 'Net 15',
  });
  assert.equal(sampleInvoices.errors.length, 0);
  assert.equal(sampleInvoices.rows[0].clientSalutation, 'Mr.');
  assert.equal(sampleInvoices.rows[1].clientSalutation, 'Ms.');

  // Legacy client CSV without Salutation column defaults to Mr. (or leading title if present)
  const legacyCsv = buildCsv(
    ['Name', 'Company', 'Email'],
    [
      ['Ibrahim Badusha', '', 'ibrahim@example.com'],
      ['Dr. Maya Patel', 'Apex Clinics', 'maya@apex.example'],
    ]
  );
  const legacyParsed = parseClientsCsv(legacyCsv);
  assert.equal(legacyParsed.errors.length, 0);
  assert.equal(legacyParsed.rows[0].salutation, 'Mr.');
  assert.equal(legacyParsed.rows[1].salutation, 'Dr.');

  // Explicit empty and None values in Salutation column
  const customCsv = buildCsv(
    ['Salutation', 'Name', 'Email'],
    [
      ['', 'Arjun Nair', 'arjun@example.com'],
      ['None', 'Sam Rivera', 'sam@example.com'],
      ['Prof', 'Anita Bose', 'anita@example.com'],
    ]
  );
  const customParsed = parseClientsCsv(customCsv);
  assert.equal(customParsed.errors.length, 0);
  assert.equal(customParsed.rows[0].salutation, 'Mr.');
  assert.equal(customParsed.rows[1].salutation, 'None');
  assert.equal(customParsed.rows[2].salutation, 'Prof.');
});
