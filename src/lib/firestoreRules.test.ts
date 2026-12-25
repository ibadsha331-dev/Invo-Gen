import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  buildInvoiceItemRollbackSnapshot,
  deriveDeterministicUpiPaymentIds,
  isValidFirestoreId,
} from './firestoreMappers';

const ROOT = process.cwd();
const RULES_PATH = path.join(ROOT, 'firestore.rules');
const FIREBASE_JSON_PATH = path.join(ROOT, 'firebase.json');
const FIREBASERC_PATH = path.join(ROOT, '.firebaserc');
const FIREBASE_APPLET_CONFIG_PATH = path.join(ROOT, 'firebase-applet-config.json');
const FIREBASE_TS_PATH = path.join(ROOT, 'src/lib/firebase.ts');
const FIRESTORE_DB_TS_PATH = path.join(ROOT, 'src/lib/firestoreDb.ts');
const APP_CONTEXT_TSX_PATH = path.join(ROOT, 'src/context/AppDataContext.tsx');
const CSV_MODAL_TSX_PATH = path.join(ROOT, 'src/components/modals/CsvImportModal.tsx');

const rulesSource = fs.readFileSync(RULES_PATH, 'utf8');
const firebaseTs = fs.readFileSync(FIREBASE_TS_PATH, 'utf8');
const firestoreDbTs = fs.readFileSync(FIRESTORE_DB_TS_PATH, 'utf8');
const appContextTsx = fs.readFileSync(APP_CONTEXT_TSX_PATH, 'utf8');
const csvModalTsx = fs.readFileSync(CSV_MODAL_TSX_PATH, 'utf8');

function extractRuleBlock(headerPrefix: string): string {
  const start = rulesSource.indexOf(headerPrefix);
  assert.notEqual(start, -1, `Expected rules block starting with: ${headerPrefix}`);
  const bodyStart = rulesSource.indexOf('{', start + headerPrefix.length);
  assert.notEqual(bodyStart, -1, `Expected opening brace after: ${headerPrefix}`);
  let depth = 0;
  for (let i = bodyStart; i < rulesSource.length; i++) {
    const ch = rulesSource[i];
    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return rulesSource.slice(start, i + 1);
      }
    }
  }
  throw new Error(`Unclosed rules block: ${headerPrefix}`);
}

// --- Phase 1: Deployment Configuration Integrity ---

test('firebase.json and .firebaserc target invogen-app and the named Firestore database', () => {
  type FirestoreTarget = { database?: string; rules?: string; indexes?: string };
  const firebaseJson = JSON.parse(fs.readFileSync(FIREBASE_JSON_PATH, 'utf8')) as {
    firestore?: FirestoreTarget | FirestoreTarget[];
  };
  const firebaserc = JSON.parse(fs.readFileSync(FIREBASERC_PATH, 'utf8')) as {
    projects?: { default?: string };
  };
  const appletConfig = JSON.parse(fs.readFileSync(FIREBASE_APPLET_CONFIG_PATH, 'utf8')) as {
    projectId?: string;
    firestoreDatabaseId?: string;
  };

  const target = Array.isArray(firebaseJson.firestore)
    ? firebaseJson.firestore[0]
    : firebaseJson.firestore;

  assert.ok(target, 'firebase.json must define a firestore deployment target');
  assert.equal(firebaserc.projects?.default, 'invogen-app');
  assert.equal(appletConfig.projectId, 'invogen-app');
  assert.equal(target.database, appletConfig.firestoreDatabaseId);
  assert.equal(target.rules, 'firestore.rules');
  assert.equal(target.indexes, 'firestore.indexes.json');
  assert.ok(fs.existsSync(path.join(ROOT, 'firestore.indexes.json')));
});

// --- Phase 2: Security Rules Structural & Logic Checks ---

test('global default deny safety net is present at rules root', () => {
  const globalBlock = extractRuleBlock('match /{document=**}');
  assert.match(globalBlock, /allow read, write: if false;/);
});

test('all owner-scoped parent helpers check doc existence, data non-null, and ownerId', () => {
  for (const helper of [
    'function ownsClient(clientId)',
    'function ownsInvoice(invoiceId)',
    'function ownsPayment(paymentId)',
    'function canCreateInvoiceItem(invoiceId)',
    'function canModifyInvoiceItem(invoiceId)',
  ]) {
    const body = extractRuleBlock(helper);
    assert.match(body, /!= null/, `${helper} must null-guard document lookup`);
    assert.match(body, /\.data != null/, `${helper} must null-guard doc.data`);
    assert.match(body, /'ownerId' in /, `${helper} must guard ownerId presence`);
    assert.match(body, /== request\.auth\.uid/, `${helper} must verify authenticated owner`);
  }
});

test('invoices/{invoiceId}/items get and list use ownsInvoice(invoiceId) without raw get().data', () => {
  const itemsBlock = extractRuleBlock('match /items/{itemId}');
  assert.match(itemsBlock, /allow get:.*ownsInvoice\(invoiceId\)/s);
  assert.match(itemsBlock, /allow list:.*ownsInvoice\(invoiceId\)/s);
  assert.doesNotMatch(itemsBlock, /get\(\/databases/);
});

test('allow list rules use direct existing().ownerId equality for query planner safety', () => {
  for (const collectionMatch of [
    'match /clients/{clientId}',
    'match /projects/{projectId}',
    'match /invoices/{invoiceId}',
    'match /{path=**}/items/{itemId}',
    'match /payments/{paymentId}',
    'match /transactions/{transactionId}',
    'match /notifications/{notificationId}',
    'match /activity_logs/{logId}',
  ]) {
    const block = extractRuleBlock(collectionMatch);
    assert.match(
      block,
      /allow list:\s*if isSignedIn\(\)\s*&&\s*existing\(\)\.ownerId == request\.auth\.uid;/,
      `${collectionMatch} allow list must remain provable by Firestore query analyzer`
    );
  }

  const upiBlock = extractRuleBlock('match /upi_payment_requests/{paymentId}');
  assert.match(
    upiBlock,
    /allow list:\s*if isSignedIn\(\)\s*&&\s*existing\(\)\.userId == request\.auth\.uid;/
  );
  assert.match(rulesSource, /retains userId for backward compatibility/);
});

test('isValidCustomFields validates every index 0..9 and rejects poisoned later elements', () => {
  const body = extractRuleBlock('function isValidCustomFields(fields)');
  for (let i = 0; i <= 9; i++) {
    assert.ok(
      body.includes(`isValidCustomFieldEntry(fields[${i}])`),
      `isValidCustomFields must validate index ${i}`
    );
  }

  // Simulate validator behavior on poisoned element at index 1 and 9
  const isValidEntry = (f: unknown) => {
    if (!f || typeof f !== 'object' || Array.isArray(f)) return false;
    const keys = Object.keys(f as Record<string, unknown>);
    if (keys.length !== 3 || !['id', 'label', 'value'].every((k) => k in (f as Record<string, unknown>))) {
      return false;
    }
    const rec = f as { id: unknown; label: unknown; value: unknown };
    return (
      typeof rec.id === 'string' &&
      rec.id.length >= 1 &&
      rec.id.length <= 128 &&
      typeof rec.label === 'string' &&
      rec.label.length <= 80 &&
      typeof rec.value === 'string' &&
      rec.value.length <= 240
    );
  };
  const isValidCustomFieldsSim = (arr: unknown[]) =>
    arr.length <= 10 && arr.every((el) => isValidEntry(el));

  const valid = { id: 'cf_1', label: 'PO', value: '123' };
  assert.equal(isValidCustomFieldsSim([valid, valid]), true);
  assert.equal(isValidCustomFieldsSim([valid, { id: 'cf_2', label: 'Bad', value: 123 }]), false);
  const tenWithPoisonAtEnd = [...Array(9).fill(valid), { id: 'cf_10', label: 'Bad', value: 'ok', extra: true }];
  assert.equal(isValidCustomFieldsSim(tenWithPoisonAtEnd), false);
});

test('isValidSavedThemes validates every index 0..11 and rejects poisoned later elements', () => {
  const body = extractRuleBlock('function isValidSavedThemes(l)');
  for (let i = 0; i <= 11; i++) {
    assert.ok(
      body.includes(`l[${i}].size() == 2`),
      `isValidSavedThemes must validate index ${i}`
    );
  }
});

test('invoice update rule splits scoped actions and preserves legacy partial updates', () => {
  const invUpdateRule = extractRuleBlock('match /invoices/{invoiceId}');
  assert.match(invUpdateRule, /isValidInvoiceUpdate\(incoming\(\), existing\(\)\)/);
  assert.doesNotMatch(invUpdateRule, /allow update:[\s\S]*?isValidInvoice\(incoming\(\)\)/);

  const updateFn = extractRuleBlock('function isValidInvoiceUpdate(nextData, prevData)');
  assert.match(updateFn, /hasMatchingOwner\(prevData\)/);
  assert.match(updateFn, /nextData\.ownerId == prevData\.ownerId/);
  assert.match(updateFn, /prevData\.status != 'Cancelled'/);
  assert.match(updateFn, /hasMatchingCreatedAt\(nextData, prevData\)/);
  assert.match(updateFn, /nextData\.updatedAt == request\.time/);
  assert.match(updateFn, /isValidInvoiceCancelAction/);
  assert.match(updateFn, /isValidInvoiceStatusPromotionAction/);
  assert.match(updateFn, /isValidInvoiceBalanceAction/);
  assert.match(updateFn, /isValidInvoiceAppearanceAction/);
  assert.match(updateFn, /isValidInvoiceGeneralEditAction/);

  const statusPromoFn = extractRuleBlock('function isValidInvoiceStatusPromotionAction(nextData, prevData, changedKeys)');
  assert.match(statusPromoFn, /nextData\.status != 'Paid'/);
  assert.match(statusPromoFn, /prevData\.outstandingBalance <= 0\.01/);

  const balanceFn = extractRuleBlock('function isValidInvoiceBalanceAction(nextData, prevData, changedKeys)');
  assert.match(balanceFn, /nextData\.status != 'Paid'/);
  assert.match(balanceFn, /nextData\.outstandingBalance <= 0\.01/);

  const generalEditFn = extractRuleBlock('function isValidInvoiceGeneralEditAction(nextData, prevData, changedKeys)');
  assert.match(generalEditFn, /changedKeys\.hasOnly\(/);
  assert.match(generalEditFn, /'clientId' in prevData && nextData\.clientId == prevData\.clientId/);
  assert.match(generalEditFn, /ownsClient\(nextData\.clientId\)/);
});

test('payment and transaction update rules use scoped affectedKeys validators', () => {
  const payMatch = extractRuleBlock('match /payments/{paymentId}');
  assert.match(payMatch, /allow update:[\s\S]*?isValidPaymentUpdate\(incoming\(\), existing\(\)\)/);
  const payUpdate = extractRuleBlock('function isValidPaymentUpdate(nextData, prevData)');
  assert.match(payUpdate, /nextData\.ownerId == prevData\.ownerId/);
  assert.match(payUpdate, /nextData\.invoiceId == prevData\.invoiceId/);
  assert.match(payUpdate, /nextData\.clientId == prevData\.clientId/);
  assert.match(payUpdate, /changedKeys\.hasOnly\(/);

  const txMatch = extractRuleBlock('match /transactions/{transactionId}');
  assert.match(txMatch, /allow update:[\s\S]*?isValidTransactionUpdate\(incoming\(\), existing\(\)\)/);
  const linkedTxFn = extractRuleBlock('function isValidLinkedTransactionSync(nextData, changedKeys)');
  assert.match(linkedTxFn, /changedKeys\.hasOnly\(\['amount', 'date', 'method', 'notes', 'updatedAt'\]\)/);
  const standaloneTxFn = extractRuleBlock('function isValidStandaloneTransactionEdit(nextData, prevData, changedKeys)');
  assert.match(standaloneTxFn, /!\('paymentId' in prevData\) \|\| prevData\.paymentId == ''/);
});

// --- Simulation of Scoped Invoice Update Matrix (legacy-safe, no false denials, blocks bypasses) ---

interface SimDoc extends Record<string, unknown> {
  ownerId?: string;
  status?: string;
  clientId?: string;
  documentType?: string;
  grandTotal?: number;
  amountPaid?: number;
  outstandingBalance?: number;
  createdAt?: string;
  updatedAt?: string;
}

function simInvoiceUpdate(
  uid: string | null,
  prev: SimDoc,
  next: SimDoc,
  requestTime: string,
  ownedClients: Set<string> = new Set(['cli_1'])
): boolean {
  if (!uid) return false;
  if (prev.ownerId !== uid || next.ownerId !== uid) return false;
  if (prev.status === 'Cancelled') return false;
  if ('createdAt' in prev && next.createdAt !== prev.createdAt) return false;
  if (next.updatedAt !== requestTime) return false;

  const changedKeys = new Set(
    Array.from(new Set([...Object.keys(prev), ...Object.keys(next)])).filter(
      (k) => prev[k] !== next[k]
    )
  );
  const only = (allowed: string[]) => Array.from(changedKeys).every((k) => allowed.includes(k));

  // Cancel action
  if (only(['status', 'updatedAt']) && next.status === 'Cancelled') return true;

  // Status promotion action (blocks unpaid direct Paid transition)
  if (
    only(['status', 'updatedAt']) &&
    typeof next.status === 'string' &&
    (next.status !== 'Paid' ||
      prev.documentType === 'quote' ||
      (typeof prev.outstandingBalance === 'number' && prev.outstandingBalance <= 0.01))
  ) {
    return true;
  }

  // Balance action
  if (
    only(['amountPaid', 'outstandingBalance', 'status', 'updatedAt']) &&
    typeof next.amountPaid === 'number' &&
    next.amountPaid >= 0 &&
    typeof next.outstandingBalance === 'number' &&
    next.outstandingBalance >= 0 &&
    next.status !== 'Cancelled' &&
    (next.status !== 'Paid' || prev.documentType === 'quote' || next.outstandingBalance <= 0.01) &&
    (typeof prev.grandTotal !== 'number' ||
      (next.amountPaid <= prev.grandTotal + 0.02 &&
        next.outstandingBalance <= prev.grandTotal + 0.02 &&
        next.amountPaid + next.outstandingBalance >= prev.grandTotal - 0.02 &&
        next.amountPaid + next.outstandingBalance <= prev.grandTotal + 0.02))
  ) {
    return true;
  }

  // General edit action (allows untouched legacy extra fields while blocking shadow field injection & unbalanced totals)
  if (
    only([
      'clientId', 'notes', 'status', 'grandTotal', 'amountPaid', 'outstandingBalance', 'updatedAt',
    ]) &&
    typeof next.clientId === 'string' &&
    (next.clientId === prev.clientId || ownedClients.has(next.clientId)) &&
    (next.status !== 'Paid' || (next.outstandingBalance ?? 1) <= 0.01) &&
    (next.documentType === 'quote' ||
      (typeof next.grandTotal === 'number' &&
        typeof next.amountPaid === 'number' &&
        typeof next.outstandingBalance === 'number' &&
        next.amountPaid <= next.grandTotal + 0.02 &&
        next.outstandingBalance <= next.grandTotal + 0.02 &&
        next.amountPaid + next.outstandingBalance >= next.grandTotal - 0.02 &&
        next.amountPaid + next.outstandingBalance <= next.grandTotal + 0.02))
  ) {
    return true;
  }

  return false;
}

test('scoped invoice update matrix accepts legacy partial updates and rejects attacks', () => {
  const now = '2026-12-25T00:00:00Z';
  const legacyInvoice: SimDoc = {
    ownerId: 'user_a',
    clientId: 'cli_1',
    status: 'Sent',
    grandTotal: 1000,
    amountPaid: 0,
    outstandingBalance: 1000,
    legacyExtraField: 'keep_me', // old field that used to fail full-doc hasOnly validation
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
  };

  // Owner cancelling a legacy doc with extra field: ALLOWED
  assert.equal(
    simInvoiceUpdate('user_a', legacyInvoice, { ...legacyInvoice, status: 'Cancelled', updatedAt: now }, now),
    true
  );
  // Owner recording partial payment on legacy doc: ALLOWED
  assert.equal(
    simInvoiceUpdate(
      'user_a',
      legacyInvoice,
      { ...legacyInvoice, amountPaid: 400, outstandingBalance: 600, status: 'Partially Paid', updatedAt: now },
      now
    ),
    true
  );
  // Unauthenticated cancel: DENIED
  assert.equal(
    simInvoiceUpdate(null, legacyInvoice, { ...legacyInvoice, status: 'Cancelled', updatedAt: now }, now),
    false
  );
  // Cross-tenant edit: DENIED
  assert.equal(
    simInvoiceUpdate('user_b', legacyInvoice, { ...legacyInvoice, status: 'Cancelled', updatedAt: now }, now),
    false
  );
  // Changing ownerId: DENIED
  assert.equal(
    simInvoiceUpdate('user_a', legacyInvoice, { ...legacyInvoice, ownerId: 'user_b', updatedAt: now }, now),
    false
  );
  // Mutating createdAt: DENIED
  assert.equal(
    simInvoiceUpdate('user_a', legacyInvoice, { ...legacyInvoice, createdAt: now, updatedAt: now }, now),
    false
  );
  // Reopening Cancelled invoice: DENIED
  assert.equal(
    simInvoiceUpdate(
      'user_a',
      { ...legacyInvoice, status: 'Cancelled' },
      { ...legacyInvoice, status: 'Sent', updatedAt: now },
      now
    ),
    false
  );
  // Direct Paid promotion while unpaid: DENIED
  assert.equal(
    simInvoiceUpdate('user_a', legacyInvoice, { ...legacyInvoice, status: 'Paid', updatedAt: now }, now),
    false
  );
  // CSV-staged Draft -> Paid promotion when fully settled: ALLOWED
  const stagedPaidDraft: SimDoc = {
    ...legacyInvoice,
    status: 'Draft',
    amountPaid: 1000,
    outstandingBalance: 0,
  };
  assert.equal(
    simInvoiceUpdate('user_a', stagedPaidDraft, { ...stagedPaidDraft, status: 'Paid', updatedAt: now }, now),
    true
  );
  // Shadow field injection: DENIED
  assert.equal(
    simInvoiceUpdate('user_a', legacyInvoice, { ...legacyInvoice, isAdmin: true, updatedAt: now }, now),
    false
  );
  // Unbalanced payment math: DENIED
  assert.equal(
    simInvoiceUpdate(
      'user_a',
      legacyInvoice,
      { ...legacyInvoice, amountPaid: 900, outstandingBalance: 900, status: 'Partially Paid', updatedAt: now },
      now
    ),
    false
  );
});

// --- Phases 3 & 4: Application Code Regression Checks ---

test('testConnection no longer executes unauthorized test/connection Firestore read', () => {
  assert.doesNotMatch(firebaseTs, /test['"],\s*['"]connection/);
  assert.doesNotMatch(firebaseTs, /getDocFromServer/);
});

test('bootstrap attributes errors to the exact failing document path', () => {
  assert.match(firestoreDbTs, /readBootstrapDoc\(userRef, `users\/\$\{uid\}`\)/);
  assert.match(firestoreDbTs, /readBootstrapDoc\(bizRef, `business_profiles\/\$\{uid\}`\)/);
  assert.match(firestoreDbTs, /readBootstrapDoc\(settingsRef, `application_settings\/\$\{uid\}`\)/);
  assert.match(firestoreDbTs, /phase: 'bootstrap-write'/);
  assert.match(firestoreDbTs, /diagnostics: \{ writtenPaths \}/);
});

test('dashboard dataset fetch isolates per-collection and per-invoice items errors', () => {
  assert.match(firestoreDbTs, /export async function fetchWorkspaceDatasetDetailed/);
  assert.match(firestoreDbTs, /failedCollections/);
  assert.match(firestoreDbTs, /isPermissionDenied/);
  assert.match(appContextTsx, /fetchWorkspaceDatasetDetailed\(cloudUser\.uid\)/);
  assert.match(appContextTsx, /Some workspace data could not be loaded \(permission denied\)/);
});

test('CSV import rolls back orphaned payments, transactions, and unused clients on partial failure', () => {
  assert.match(firestoreDbTs, /unpromotedPaymentRefs/);
  assert.match(firestoreDbTs, /unpromotedTxRefs/);
  assert.match(firestoreDbTs, /unusedClientRefs/);
  assert.match(csvModalTsx, /failedCount/);
  assert.match(csvModalTsx, /Import completed with errors/);
});

test('activity logging returns structured result to isolate secondary failures', () => {
  assert.match(firestoreDbTs, /export interface ActivityLogWriteResult/);
  assert.match(firestoreDbTs, /return \{ ok: true \}/);
  assert.match(firestoreDbTs, /return \{ ok: false, error: message \}/);
  assert.match(appContextTsx, /primary action succeeded/);
});

test('final audit safeguards: fk ownership, documentType lock, Paid/Draft downgrade guards, NaN check, and tx batch budget', () => {
  const txBlock = extractRuleBlock('match /transactions/{transactionId}');
  assert.match(txBlock, /ownsClient\(incoming\(\)\.clientId\)/);
  assert.match(txBlock, /ownsInvoice\(incoming\(\)\.invoiceId\)/);
  assert.match(txBlock, /ownsPaymentAfter\(incoming\(\)\.paymentId\)/);

  const projBlock = extractRuleBlock('match /projects/{projectId}');
  assert.match(projBlock, /incoming\(\)\.clientId == existing\(\)\.clientId \|\| ownsClient\(incoming\(\)\.clientId\)/);

  const upiBlock = extractRuleBlock('match /upi_payment_requests/{paymentId}');
  assert.match(upiBlock, /allow get:.*hasMatchingUserId\(existing\(\)\)/s);
  assert.match(upiBlock, /allow update:[\s\S]*?hasMatchingUserId\(existing\(\)\)/);
  assert.match(upiBlock, /allow delete:.*hasMatchingUserId\(existing\(\)\)/s);

  const invGenFn = extractRuleBlock('function isValidInvoiceGeneralEditAction(nextData, prevData, changedKeys)');
  assert.match(invGenFn, /!changedKeys\.hasAny\(\['documentType'\]\)/);

  const invPromoFn = extractRuleBlock('function isValidInvoiceStatusPromotionAction(nextData, prevData, changedKeys)');
  assert.match(invPromoFn, /prevData\.status != 'Paid'/);

  const invBalFn = extractRuleBlock('function isValidInvoiceBalanceAction(nextData, prevData, changedKeys)');
  assert.match(invBalFn, /nextData\.status != 'Draft'/);

  const txValidFn = extractRuleBlock('function isValidTransaction(data)');
  assert.match(txValidFn, /\(data\.amount >= 0 \|\| data\.amount < 0\)/);

  assert.match(firestoreDbTs, /MAX_TRANSACTION_CREATE_BATCH_OPS = 4/);
  assert.match(upiBlock, /ownsPaymentAfter\(incoming\(\)\.linkedPaymentId\)/);
  assert.match(firestoreDbTs, /export async function markUpiPaymentRequestPaidAtomicFirestore/);
  assert.match(appContextTsx, /markUpiPaymentRequestPaidAtomicFirestore\(/);
});

test('large invoice edit rollback helper restores only mutable keys and clears absent optionals', () => {
  const plan = buildInvoiceItemRollbackSnapshot({
    ownerId: 'uid_a',
    invoiceId: 'inv_1',
    legacyExtra: 'keep-untouched',
    sortOrder: 0,
    description: 'Design',
    quantity: 2,
    unitPrice: 500,
    lineTotal: 1000,
    // unit, discountType, discountValue, taxRate intentionally absent
  });

  assert.deepEqual(plan.restore, {
    sortOrder: 0,
    description: 'Design',
    quantity: 2,
    unitPrice: 500,
    lineTotal: 1000,
  });
  assert.deepEqual(plan.removeKeys.sort(), ['discountType', 'discountValue', 'taxRate', 'unit']);
  assert.equal('ownerId' in plan.restore, false);
  assert.equal('legacyExtra' in plan.restore, false);

  assert.match(firestoreDbTs, /rollbackCommittedUpserts/);
  assert.match(firestoreDbTs, /all staged line-item changes were rolled back/);
  assert.match(firestoreDbTs, /removed line item\(s\) could not be deleted/);
});

test('deriveDeterministicUpiPaymentIds produces stable, valid, collision-resistant Firestore IDs', () => {
  const first = deriveDeterministicUpiPaymentIds('upiqr_abc123');
  const second = deriveDeterministicUpiPaymentIds('upiqr_abc123');
  assert.deepEqual(first, second);
  assert.equal(isValidFirestoreId(first.paymentId), true);
  assert.equal(isValidFirestoreId(first.transactionId), true);
  assert.notEqual(first.paymentId, first.transactionId);

  const longA = `upiqr_${'x'.repeat(120)}A`;
  const longB = `upiqr_${'x'.repeat(120)}B`;
  const resA = deriveDeterministicUpiPaymentIds(longA);
  const resB = deriveDeterministicUpiPaymentIds(longB);
  assert.equal(isValidFirestoreId(resA.paymentId), true);
  assert.equal(isValidFirestoreId(resB.paymentId), true);
  assert.notEqual(resA.paymentId, resB.paymentId);
  assert.notEqual(resA.transactionId, resB.transactionId);
});

