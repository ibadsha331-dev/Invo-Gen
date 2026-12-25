import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';

const PROJECT_ID = 'invogen-app';
const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');
const OWNER_A = 'owner_alice_001';
const OWNER_B = 'owner_bob_002';

function makeColorTheme(name = 'Indigo Studio') {
  return {
    name,
    primary: '#4f46e5',
    darkPrimary: '#312e81',
    secondary: '#6366f1',
    lightBg: '#eef2ff',
    surface: '#ffffff',
    tableHeader: '#1e1b4b',
    totalHighlight: '#e0e7ff',
    border: '#c7d2fe',
    textPrimary: '#111827',
    textInverse: '#ffffff',
  };
}

function makeClient(ownerId: string, name = 'Acme Corp') {
  return {
    ownerId,
    name,
    archived: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function makeInvoice(
  ownerId: string,
  clientId: string,
  overrides: Record<string, unknown> = {}
) {
  return {
    ownerId,
    clientId,
    documentType: 'invoice',
    invoiceNumber: 'INV-001',
    templateId: 'bold-statement',
    status: 'Draft',
    issueDate: '2026-12-01',
    dueDate: '2026-12-31',
    currency: 'INR',
    subtotal: 1000,
    totalDiscounts: 0,
    totalTaxes: 0,
    grandTotal: 1000,
    amountPaid: 0,
    outstandingBalance: 1000,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

function makeItem(
  ownerId: string,
  invoiceId: string,
  sortOrder = 0,
  overrides: Record<string, unknown> = {}
) {
  return {
    ownerId,
    invoiceId,
    sortOrder,
    description: `Line item ${sortOrder + 1}`,
    quantity: 1,
    unit: 'hrs',
    unitPrice: 100,
    discountType: 'fixed',
    discountValue: 0,
    taxRate: 0,
    lineTotal: 100,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

function makePayment(
  ownerId: string,
  clientId: string,
  invoiceId: string,
  amount = 500,
  overrides: Record<string, unknown> = {}
) {
  return {
    ownerId,
    clientId,
    invoiceId,
    amount,
    currency: 'INR',
    paymentDate: '2026-12-10',
    method: 'UPI',
    referenceNumber: 'UTR123456789',
    notes: 'Test payment',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

function makeTransaction(
  ownerId: string,
  overrides: Record<string, unknown> = {}
) {
  return {
    ownerId,
    date: '2026-12-10',
    description: 'Invoice payment',
    type: 'Income',
    amount: 500,
    currency: 'INR',
    method: 'UPI',
    notes: 'UTR123456789',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

function makeUpiRequest(
  userId: string,
  paymentId: string,
  invoiceId = '',
  overrides: Record<string, unknown> = {}
) {
  return {
    paymentId,
    userId,
    invoiceId,
    invoiceNumber: invoiceId ? 'INV-001' : '',
    customerName: 'Acme Corp',
    upiId: 'merchant@upi',
    payeeName: 'Inovi Gen Studio',
    amount: 500,
    currency: 'INR',
    paymentDescription: 'Payment for INV-001',
    paymentStatus: 'Awaiting payment',
    transactionReference: '',
    linkedPaymentId: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

let testEnv: RulesTestEnvironment;

function dbFor(uid: string): Firestore {
  return testEnv.authenticatedContext(uid).firestore() as unknown as Firestore;
}

function unauthDb(): Firestore {
  return testEnv.unauthenticatedContext().firestore() as unknown as Firestore;
}

async function seedWithRulesDisabled(fn: (db: Firestore) => Promise<void>) {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await fn(ctx.firestore() as unknown as Firestore);
  });
}

describe('Firestore Emulator Security Rules Regression Suite', () => {
  before(async () => {
    const rules = fs.readFileSync(RULES_PATH, 'utf8');
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules,
      },
    });
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
  });

  after(async () => {
    await testEnv.cleanup();
  });

  describe('1. Unauthenticated access denial', () => {
    it('denies read, list, create, update, delete across core collections when unauthenticated', async () => {
      await seedWithRulesDisabled(async (adminDb) => {
        await setDoc(doc(adminDb, 'clients', 'cli_a'), makeClient(OWNER_A));
        await setDoc(doc(adminDb, 'invoices', 'inv_a'), makeInvoice(OWNER_A, 'cli_a'));
        await setDoc(doc(adminDb, 'invoices', 'inv_a', 'items', 'item_1'), makeItem(OWNER_A, 'inv_a'));
        await setDoc(doc(adminDb, 'payments', 'pay_a'), makePayment(OWNER_A, 'cli_a', 'inv_a'));
        await setDoc(doc(adminDb, 'transactions', 'tx_a'), makeTransaction(OWNER_A));
        await setDoc(
          doc(adminDb, 'upi_payment_requests', 'upi_a'),
          makeUpiRequest(OWNER_A, 'upi_a', 'inv_a')
        );
      });

      const anon = unauthDb();
      await assertFails(getDoc(doc(anon, 'clients', 'cli_a')));
      await assertFails(getDoc(doc(anon, 'invoices', 'inv_a')));
      await assertFails(getDoc(doc(anon, 'invoices', 'inv_a', 'items', 'item_1')));
      await assertFails(getDoc(doc(anon, 'payments', 'pay_a')));
      await assertFails(getDoc(doc(anon, 'transactions', 'tx_a')));
      await assertFails(getDoc(doc(anon, 'upi_payment_requests', 'upi_a')));
      await assertFails(getDocs(collection(anon, 'invoices')));
      await assertFails(setDoc(doc(anon, 'clients', 'cli_new'), makeClient(OWNER_A)));
      await assertFails(updateDoc(doc(anon, 'invoices', 'inv_a'), { status: 'Cancelled', updatedAt: serverTimestamp() }));
      await assertFails(deleteDoc(doc(anon, 'clients', 'cli_a')));
    });
  });

  describe('2. Multi-tenant isolation between two owners', () => {
    beforeEach(async () => {
      await seedWithRulesDisabled(async (adminDb) => {
        await setDoc(doc(adminDb, 'clients', 'cli_a'), makeClient(OWNER_A, 'Alice Client'));
        await setDoc(doc(adminDb, 'clients', 'cli_b'), makeClient(OWNER_B, 'Bob Client'));
        await setDoc(doc(adminDb, 'invoices', 'inv_a'), makeInvoice(OWNER_A, 'cli_a', { status: 'Sent' }));
        await setDoc(doc(adminDb, 'invoices', 'inv_a', 'items', 'item_a'), makeItem(OWNER_A, 'inv_a'));
        await setDoc(doc(adminDb, 'payments', 'pay_a'), makePayment(OWNER_A, 'cli_a', 'inv_a'));
        await setDoc(doc(adminDb, 'transactions', 'tx_a'), makeTransaction(OWNER_A, { clientId: 'cli_a', invoiceId: 'inv_a', paymentId: 'pay_a' }));
        await setDoc(
          doc(adminDb, 'upi_payment_requests', 'upi_a'),
          makeUpiRequest(OWNER_A, 'upi_a', 'inv_a')
        );
      });
    });

    it('allows Owner A to read/list own records and denies Owner B cross-tenant access', async () => {
      const alice = dbFor(OWNER_A);
      const bob = dbFor(OWNER_B);

      await assertSucceeds(getDoc(doc(alice, 'clients', 'cli_a')));
      await assertSucceeds(getDocs(query(collection(alice, 'clients'), where('ownerId', '==', OWNER_A))));
      await assertSucceeds(getDoc(doc(alice, 'invoices', 'inv_a')));
      await assertSucceeds(getDoc(doc(alice, 'invoices', 'inv_a', 'items', 'item_a')));
      await assertSucceeds(getDoc(doc(alice, 'payments', 'pay_a')));
      await assertSucceeds(getDoc(doc(alice, 'transactions', 'tx_a')));
      await assertSucceeds(getDoc(doc(alice, 'upi_payment_requests', 'upi_a')));
      await assertSucceeds(getDocs(query(collection(alice, 'upi_payment_requests'), where('userId', '==', OWNER_A))));

      await assertFails(getDoc(doc(bob, 'clients', 'cli_a')));
      await assertFails(getDoc(doc(bob, 'invoices', 'inv_a')));
      await assertFails(getDoc(doc(bob, 'invoices', 'inv_a', 'items', 'item_a')));
      await assertFails(getDocs(collection(bob, 'invoices', 'inv_a', 'items')));
      await assertFails(getDoc(doc(bob, 'payments', 'pay_a')));
      await assertFails(getDoc(doc(bob, 'transactions', 'tx_a')));
      await assertFails(getDoc(doc(bob, 'upi_payment_requests', 'upi_a')));
      await assertFails(updateDoc(doc(bob, 'invoices', 'inv_a'), { status: 'Cancelled', updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(bob, 'payments', 'pay_a'), { notes: 'hacked', updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(bob, 'transactions', 'tx_a'), { notes: 'hacked', updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(bob, 'upi_payment_requests', 'upi_a'), { paymentStatus: 'Cancelled', updatedAt: serverTimestamp() }));
      await assertFails(deleteDoc(doc(bob, 'clients', 'cli_a')));
      await assertFails(deleteDoc(doc(bob, 'payments', 'pay_a')));
      await assertFails(deleteDoc(doc(bob, 'upi_payment_requests', 'upi_a')));
    });

    it('prevents Owner B from changing ownerId or referencing Owner A client/invoice', async () => {
      const alice = dbFor(OWNER_A);
      const bob = dbFor(OWNER_B);

      await assertFails(updateDoc(doc(alice, 'clients', 'cli_a'), { ownerId: OWNER_B, updatedAt: serverTimestamp() }));
      await assertFails(setDoc(doc(bob, 'invoices', 'inv_spoof'), makeInvoice(OWNER_B, 'cli_a')));
      await assertFails(setDoc(doc(bob, 'payments', 'pay_spoof'), makePayment(OWNER_B, 'cli_b', 'inv_a')));
      await assertFails(setDoc(doc(bob, 'payments', 'pay_spoof2'), makePayment(OWNER_B, 'cli_a', '')));
    });
  });

  describe('3. Invoice CRUD, edits, cancellation, status promotion, and deletion', () => {
    beforeEach(async () => {
      await seedWithRulesDisabled(async (adminDb) => {
        await setDoc(doc(adminDb, 'clients', 'cli_a'), makeClient(OWNER_A));
      });
    });

    it('allows atomic invoice + items creation and blocks orphaned or unowned item creation', async () => {
      const alice = dbFor(OWNER_A);
      const bob = dbFor(OWNER_B);

      const batch = writeBatch(alice);
      batch.set(doc(alice, 'invoices', 'inv_atomic'), makeInvoice(OWNER_A, 'cli_a'));
      batch.set(doc(alice, 'invoices', 'inv_atomic', 'items', 'item_0'), makeItem(OWNER_A, 'inv_atomic', 0));
      batch.set(doc(alice, 'invoices', 'inv_atomic', 'items', 'item_1'), makeItem(OWNER_A, 'inv_atomic', 1));
      await assertSucceeds(batch.commit());

      // Orphaned item under non-existent parent
      await assertFails(setDoc(doc(alice, 'invoices', 'inv_missing', 'items', 'item_0'), makeItem(OWNER_A, 'inv_missing', 0)));
      // Reading items under non-existent parent
      await assertFails(getDoc(doc(alice, 'invoices', 'inv_missing', 'items', 'item_0')));
      // Cross-tenant item creation under Alice's invoice
      await assertFails(setDoc(doc(bob, 'invoices', 'inv_atomic', 'items', 'item_x'), makeItem(OWNER_B, 'inv_atomic', 2)));
    });

    it('enforces valid status promotions, balance sums, cancellation terminal lock, and delete rules', async () => {
      const alice = dbFor(OWNER_A);
      await seedWithRulesDisabled(async (adminDb) => {
        await setDoc(
          doc(adminDb, 'invoices', 'inv_legacy'),
          makeInvoice(OWNER_A, 'cli_a', {
            status: 'Draft',
            legacyExtraField: 'preserve-me',
          })
        );
        await setDoc(
          doc(adminDb, 'invoices', 'inv_sent'),
          makeInvoice(OWNER_A, 'cli_a', { status: 'Sent' })
        );
        await setDoc(
          doc(adminDb, 'invoices', 'inv_paid'),
          makeInvoice(OWNER_A, 'cli_a', {
            status: 'Paid',
            amountPaid: 1000,
            outstandingBalance: 0,
          })
        );
      });

      // Legacy extra field does NOT block legitimate scoped status promotion or cancellation
      await assertSucceeds(
        updateDoc(doc(alice, 'invoices', 'inv_legacy'), {
          status: 'Sent',
          updatedAt: serverTimestamp(),
        })
      );
      // Cannot promote unpaid invoice directly to Paid
      await assertFails(
        updateDoc(doc(alice, 'invoices', 'inv_sent'), {
          status: 'Paid',
          updatedAt: serverTimestamp(),
        })
      );
      // Cannot tamper balance sum (amountPaid + outstandingBalance != grandTotal)
      await assertFails(
        updateDoc(doc(alice, 'invoices', 'inv_sent'), {
          amountPaid: 500,
          outstandingBalance: 200,
          status: 'Partially Paid',
          updatedAt: serverTimestamp(),
        })
      );
      // Cannot flip non-Draft back to Draft via balance action
      await assertFails(
        updateDoc(doc(alice, 'invoices', 'inv_sent'), {
          amountPaid: 0,
          outstandingBalance: 1000,
          status: 'Draft',
          updatedAt: serverTimestamp(),
        })
      );
      // Cannot downgrade Paid non-quote invoice via status-only update
      await assertFails(
        updateDoc(doc(alice, 'invoices', 'inv_paid'), {
          status: 'Sent',
          updatedAt: serverTimestamp(),
        })
      );
      // Valid balance update to settle invoice
      await assertSucceeds(
        updateDoc(doc(alice, 'invoices', 'inv_sent'), {
          amountPaid: 1000,
          outstandingBalance: 0,
          status: 'Paid',
          updatedAt: serverTimestamp(),
        })
      );
      // Cannot switch documentType on existing invoice
      await assertFails(
        updateDoc(doc(alice, 'invoices', 'inv_legacy'), {
          documentType: 'quote',
          updatedAt: serverTimestamp(),
        })
      );
      // Cancel locks the invoice permanently
      await assertSucceeds(
        updateDoc(doc(alice, 'invoices', 'inv_legacy'), {
          status: 'Cancelled',
          updatedAt: serverTimestamp(),
        })
      );
      await assertFails(
        updateDoc(doc(alice, 'invoices', 'inv_legacy'), {
          status: 'Sent',
          updatedAt: serverTimestamp(),
        })
      );
      // Cancelled invoice locks item creation
      await assertFails(
        setDoc(doc(alice, 'invoices', 'inv_legacy', 'items', 'item_locked'), makeItem(OWNER_A, 'inv_legacy', 0))
      );
      // Delete rules: Draft allowed, Sent/Paid/Cancelled denied
      await assertSucceeds(setDoc(doc(alice, 'invoices', 'inv_draft_del'), makeInvoice(OWNER_A, 'cli_a')));
      await assertSucceeds(deleteDoc(doc(alice, 'invoices', 'inv_draft_del')));
      await assertFails(deleteDoc(doc(alice, 'invoices', 'inv_sent')));
      await assertFails(deleteDoc(doc(alice, 'invoices', 'inv_paid')));
      await assertFails(deleteDoc(doc(alice, 'invoices', 'inv_legacy')));
    });

    it('allows max valid customFields (10) and customThemes (12) and rejects poisoned elements beyond index 0', async () => {
      const alice = dbFor(OWNER_A);

      // Valid invoice with 10 customFields must succeed (no 1000-expression overflow)
      const validCustomFields = Array.from({ length: 10 }, (_, idx) => ({
        id: `cf_${idx}`,
        label: `Field ${idx}`,
        value: `Value ${idx}`,
      }));
      await assertSucceeds(
        setDoc(
          doc(alice, 'invoices', 'inv_max_cf'),
          makeInvoice(OWNER_A, 'cli_a', { customFields: validCustomFields })
        )
      );

      // Poisoned customField at index 9 must fail
      const poisonedCustomFields = validCustomFields.map((f, idx) =>
        idx === 9 ? { ...f, extraKey: true } : f
      );
      await assertFails(
        setDoc(
          doc(alice, 'invoices', 'inv_bad_cf'),
          makeInvoice(OWNER_A, 'cli_a', { customFields: poisonedCustomFields })
        )
      );

      // Valid application_settings with 12 customThemes must succeed (no 1000-expression overflow)
      const validThemes = Array.from({ length: 12 }, (_, idx) => ({
        id: `theme_${idx}`,
        theme: makeColorTheme(`Theme ${idx}`),
      }));
      await assertSucceeds(
        setDoc(doc(alice, 'application_settings', OWNER_A), {
          ownerId: OWNER_A,
          invoicePrefix: 'INV',
          nextInvoiceNumber: 1,
          defaultCurrency: 'INR',
          defaultTemplate: 'bold-statement',
          theme: 'dark',
          customThemes: validThemes,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );

      // Poisoned customTheme at index 11 (unexpected extra key) must fail on Alice's own settings doc
      const poisonedThemes = validThemes.map((t, idx) =>
        idx === 11 ? { ...t, extraKey: true } : t
      );
      await assertFails(
        updateDoc(doc(alice, 'application_settings', OWNER_A), {
          customThemes: poisonedThemes,
          updatedAt: serverTimestamp(),
        })
      );
    });
  });

  describe('4. Payments, transactions foreign-key ownership, and UPI atomic verification', () => {
    beforeEach(async () => {
      await seedWithRulesDisabled(async (adminDb) => {
        await setDoc(doc(adminDb, 'clients', 'cli_a'), makeClient(OWNER_A));
        await setDoc(doc(adminDb, 'clients', 'cli_b'), makeClient(OWNER_B));
        await setDoc(doc(adminDb, 'invoices', 'inv_a'), makeInvoice(OWNER_A, 'cli_a', { status: 'Sent' }));
        await setDoc(doc(adminDb, 'invoices', 'inv_b'), makeInvoice(OWNER_B, 'cli_b', { status: 'Sent' }));
        await setDoc(
          doc(adminDb, 'upi_payment_requests', 'upi_req_1'),
          makeUpiRequest(OWNER_A, 'upi_req_1', 'inv_a')
        );
      });
    });

    it('enforces payment create/update/delete rules and blocks invalid financial values', async () => {
      const alice = dbFor(OWNER_A);

      // Zero or negative payment rejected
      await assertFails(setDoc(doc(alice, 'payments', 'pay_zero'), makePayment(OWNER_A, 'cli_a', 'inv_a', 0)));
      await assertFails(setDoc(doc(alice, 'payments', 'pay_neg'), makePayment(OWNER_A, 'cli_a', 'inv_a', -10)));

      // Valid payment create + legacy-safe scoped update + delete
      await seedWithRulesDisabled(async (adminDb) => {
        await setDoc(
          doc(adminDb, 'payments', 'pay_leg'),
          makePayment(OWNER_A, 'cli_a', 'inv_a', 500, { legacyExtra: 'ok' })
        );
      });
      await assertSucceeds(
        updateDoc(doc(alice, 'payments', 'pay_leg'), {
          notes: 'Updated note',
          updatedAt: serverTimestamp(),
        })
      );
      await assertFails(
        updateDoc(doc(alice, 'payments', 'pay_leg'), {
          amount: 0,
          updatedAt: serverTimestamp(),
        })
      );
      await assertFails(
        updateDoc(doc(alice, 'payments', 'pay_leg'), {
          invoiceId: 'inv_b',
          updatedAt: serverTimestamp(),
        })
      );
      await assertSucceeds(deleteDoc(doc(alice, 'payments', 'pay_leg')));
    });

    it('enforces transaction FK ownership and allows same-batch ownsPaymentAfter', async () => {
      const alice = dbFor(OWNER_A);

      // Cross-tenant FK rejected
      await assertFails(
        setDoc(doc(alice, 'transactions', 'tx_bad_cli'), makeTransaction(OWNER_A, { clientId: 'cli_b' }))
      );
      await assertFails(
        setDoc(doc(alice, 'transactions', 'tx_bad_inv'), makeTransaction(OWNER_A, { invoiceId: 'inv_b' }))
      );
      await assertFails(
        setDoc(doc(alice, 'transactions', 'tx_missing_pay'), makeTransaction(OWNER_A, { paymentId: 'pay_nonexistent' }))
      );

      // Same-batch payment + transaction succeeds via getAfter()
      const batch = writeBatch(alice);
      batch.set(doc(alice, 'payments', 'pay_tx_1'), makePayment(OWNER_A, 'cli_a', 'inv_a', 500));
      batch.set(
        doc(alice, 'transactions', 'tx_pay_1'),
        makeTransaction(OWNER_A, {
          clientId: 'cli_a',
          invoiceId: 'inv_a',
          paymentId: 'pay_tx_1',
        })
      );
      await assertSucceeds(batch.commit());

      // Linked transaction cannot edit description (only sync fields)
      await assertFails(
        updateDoc(doc(alice, 'transactions', 'tx_pay_1'), {
          description: 'Tampered linked description',
          updatedAt: serverTimestamp(),
        })
      );
      await assertSucceeds(
        updateDoc(doc(alice, 'transactions', 'tx_pay_1'), {
          amount: 450,
          notes: 'Synced amount',
          updatedAt: serverTimestamp(),
        })
      );
    });

    it('allows atomic single-transaction UPI payment recording + request Paid status update via ownsPaymentAfter', async () => {
      const alice = dbFor(OWNER_A);
      const bob = dbFor(OWNER_B);

      const detPayId = 'pay_upi_upi_req_1';
      const detTxId = 'tx_upi_upi_req_1';

      // Cannot mark Paid with missing/unowned linkedPaymentId
      await assertFails(
        updateDoc(doc(alice, 'upi_payment_requests', 'upi_req_1'), {
          paymentStatus: 'Paid',
          transactionReference: 'UTR999888777',
          linkedPaymentId: 'pay_missing',
          updatedAt: serverTimestamp(),
        })
      );

      // Bob cannot mark Alice's UPI request Paid
      await assertFails(
        runTransaction(bob, async (tx) => {
          tx.update(doc(bob, 'upi_payment_requests', 'upi_req_1'), {
            paymentStatus: 'Paid',
            transactionReference: 'UTR999888777',
            linkedPaymentId: detPayId,
            updatedAt: serverTimestamp(),
          });
        })
      );

      // Alice commits invoice balance + payment + transaction + UPI request Paid atomically
      await assertSucceeds(
        runTransaction(alice, async (tx) => {
          tx.update(doc(alice, 'invoices', 'inv_a'), {
            amountPaid: 500,
            outstandingBalance: 500,
            status: 'Partially Paid',
            updatedAt: serverTimestamp(),
          });
          tx.set(doc(alice, 'payments', detPayId), makePayment(OWNER_A, 'cli_a', 'inv_a', 500));
          tx.set(
            doc(alice, 'transactions', detTxId),
            makeTransaction(OWNER_A, {
              clientId: 'cli_a',
              invoiceId: 'inv_a',
              paymentId: detPayId,
            })
          );
          tx.update(doc(alice, 'upi_payment_requests', 'upi_req_1'), {
            paymentStatus: 'Paid',
            transactionReference: 'UTR999888777',
            linkedPaymentId: detPayId,
            updatedAt: serverTimestamp(),
          });
        })
      );

      // Terminal lock: Paid UPI request cannot be reverted to Awaiting payment or Cancelled
      await assertFails(
        updateDoc(doc(alice, 'upi_payment_requests', 'upi_req_1'), {
          paymentStatus: 'Cancelled',
          updatedAt: serverTimestamp(),
        })
      );
    });
  });

  describe('5. Large invoice edit (> 6 items) and CSV import staging flow', () => {
    it('supports large invoice edit phases (upsert chunks -> parent update -> obsolete delete)', async () => {
      const alice = dbFor(OWNER_A);
      await seedWithRulesDisabled(async (adminDb) => {
        await setDoc(doc(adminDb, 'clients', 'cli_a'), makeClient(OWNER_A));
        await setDoc(
          doc(adminDb, 'invoices', 'inv_large'),
          makeInvoice(OWNER_A, 'cli_a', {
            status: 'Sent',
            grandTotal: 1000,
            amountPaid: 0,
            outstandingBalance: 1000,
          })
        );
        await setDoc(doc(adminDb, 'invoices', 'inv_large', 'items', 'old_item_1'), makeItem(OWNER_A, 'inv_large', 0));
      });

      // Phase A: Upsert 8 new items in chunks of 4
      for (let chunkStart = 0; chunkStart < 8; chunkStart += 4) {
        const batch = writeBatch(alice);
        for (let i = chunkStart; i < chunkStart + 4; i += 1) {
          batch.set(
            doc(alice, 'invoices', 'inv_large', 'items', `new_item_${i}`),
            makeItem(OWNER_A, 'inv_large', i, { lineTotal: 200, unitPrice: 200 })
          );
        }
        await assertSucceeds(batch.commit());
      }

      // Phase B: Update parent invoice totals
      await assertSucceeds(
        updateDoc(doc(alice, 'invoices', 'inv_large'), {
          subtotal: 1600,
          grandTotal: 1600,
          amountPaid: 0,
          outstandingBalance: 1600,
          updatedAt: serverTimestamp(),
        })
      );

      // Phase C: Delete obsolete item
      await assertSucceeds(deleteDoc(doc(alice, 'invoices', 'inv_large', 'items', 'old_item_1')));
    });

    it('supports legitimate CSV import staging: client -> Draft invoice -> items -> payment -> transaction -> promote to Paid', async () => {
      const alice = dbFor(OWNER_A);

      // Stage client
      await assertSucceeds(setDoc(doc(alice, 'clients', 'cli_csv'), makeClient(OWNER_A, 'CSV Customer')));

      // Stage Draft invoice
      await assertSucceeds(
        setDoc(
          doc(alice, 'invoices', 'inv_csv'),
          makeInvoice(OWNER_A, 'cli_csv', {
            status: 'Draft',
            grandTotal: 1000,
            amountPaid: 1000,
            outstandingBalance: 0,
          })
        )
      );

      // Stage line items
      const itemBatch = writeBatch(alice);
      for (let i = 0; i < 4; i += 1) {
        itemBatch.set(
          doc(alice, 'invoices', 'inv_csv', 'items', `csv_item_${i}`),
          makeItem(OWNER_A, 'inv_csv', i, { unitPrice: 250, lineTotal: 250 })
        );
      }
      await assertSucceeds(itemBatch.commit());

      // Stage payment + linked transaction in atomic batch
      const payBatch = writeBatch(alice);
      payBatch.set(doc(alice, 'payments', 'pay_csv'), makePayment(OWNER_A, 'cli_csv', 'inv_csv', 1000));
      payBatch.set(
        doc(alice, 'transactions', 'tx_csv'),
        makeTransaction(OWNER_A, {
          clientId: 'cli_csv',
          invoiceId: 'inv_csv',
          paymentId: 'pay_csv',
          amount: 1000,
        })
      );
      await assertSucceeds(payBatch.commit());

      // Promote Draft -> Paid (allowed because outstandingBalance == 0)
      await assertSucceeds(
        updateDoc(doc(alice, 'invoices', 'inv_csv'), {
          status: 'Paid',
          updatedAt: serverTimestamp(),
        })
      );
    });
  });

  // --- Phase 5 Real-Mapper Comprehensive Suites ---

  describe('A. Payments (real mappers, ownership, edit/delete, atomic UPI & retry)', () => {
    const UID_A = 'kCKJKbnqHbRvaVQTN685XWsq9dp2';
    const UID_B = 'owner_other_acct_999';

    beforeEach(async () => {
      await seedWithRulesDisabled(async (adminDb) => {
        await setDoc(doc(adminDb, 'clients', 'cli_a1'), makeClient(UID_A, 'Studio Alpha'));
        await setDoc(doc(adminDb, 'clients', 'cli_b1'), makeClient(UID_B, 'Studio Beta'));
        await setDoc(
          doc(adminDb, 'invoices', 'inv_a1'),
          makeInvoice(UID_A, 'cli_a1', {
            invoiceNumber: 'INV-A1',
            status: 'Sent',
            grandTotal: 11800,
            amountPaid: 0,
            outstandingBalance: 11800,
            colorTheme: makeColorTheme('Ocean'),
          })
        );
        await setDoc(
          doc(adminDb, 'invoices', 'inv_b1'),
          makeInvoice(UID_B, 'cli_b1', {
            invoiceNumber: 'INV-B1',
            status: 'Sent',
            grandTotal: 5000,
            amountPaid: 0,
            outstandingBalance: 5000,
          })
        );
        await setDoc(
          doc(adminDb, 'upi_payment_requests', 'upiqr_test_001'),
          makeUpiRequest(UID_A, 'upiqr_test_001', 'inv_a1', { amount: 5900 })
        );
      });
    });

    it('succeeds on valid atomic invoice payment create (inv update + pay create + tx create) and standalone payment', async () => {
      const alice = dbFor(UID_A);

      // Atomic invoice payment matching recordPaymentAtomicFirestore()
      await assertSucceeds(
        runTransaction(alice, async (tx) => {
          const invRef = doc(alice, 'invoices', 'inv_a1');
          const invSnap = await tx.get(invRef);
          assert.equal(invSnap.exists(), true);
          tx.update(invRef, {
            amountPaid: 5900,
            outstandingBalance: 5900,
            status: 'Partially Paid',
            updatedAt: serverTimestamp(),
          });
          tx.set(doc(alice, 'payments', 'pay_my2toc2e_7vdhdyz'), {
            ownerId: UID_A,
            receiptNumber: 'RCPT-001',
            invoiceId: 'inv_a1',
            invoiceNumber: 'INV-A1',
            clientId: 'cli_a1',
            clientName: 'Studio Alpha',
            amount: 5900,
            currency: 'INR',
            paymentDate: '2026-12-25',
            method: 'Bank Transfer',
            referenceNumber: 'NEFT12345',
            notes: 'Partial payment',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          tx.set(doc(alice, 'transactions', 'tx_my2toc2e_7vdhdyz'), {
            ownerId: UID_A,
            date: '2026-12-25',
            description: 'Payment for INV-A1 (Studio Alpha)',
            clientId: 'cli_a1',
            clientName: 'Studio Alpha',
            invoiceId: 'inv_a1',
            invoiceNumber: 'INV-A1',
            paymentId: 'pay_my2toc2e_7vdhdyz',
            type: 'Income',
            amount: 5900,
            currency: 'INR',
            method: 'Bank Transfer',
            notes: 'NEFT12345',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        })
      );

      // Standalone payment (invoiceId: '') matching recordPaymentAtomicFirestore()
      await assertSucceeds(
        runTransaction(alice, async (tx) => {
          tx.set(doc(alice, 'payments', 'pay_standalone_1'), {
            ownerId: UID_A,
            receiptNumber: 'RCPT-002',
            invoiceId: '',
            invoiceNumber: '',
            clientId: 'cli_a1',
            clientName: 'Studio Alpha',
            amount: 1000,
            currency: 'INR',
            paymentDate: '2026-12-25',
            method: 'UPI',
            referenceNumber: 'UTR000111222',
            notes: 'Advance',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          tx.set(doc(alice, 'transactions', 'tx_standalone_1'), {
            ownerId: UID_A,
            date: '2026-12-25',
            description: 'Payment receipt RCPT-002 (Studio Alpha)',
            clientId: 'cli_a1',
            clientName: 'Studio Alpha',
            paymentId: 'pay_standalone_1',
            type: 'Income',
            amount: 1000,
            currency: 'INR',
            method: 'UPI',
            notes: 'UTR000111222',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        })
      );
    });

    it('rejects invalid amount, wrong invoice ownership, wrong client ownership, and missing client', async () => {
      const alice = dbFor(UID_A);

      await assertFails(
        setDoc(doc(alice, 'payments', 'pay_zero_amt'), makePayment(UID_A, 'cli_a1', 'inv_a1', 0))
      );
      await assertFails(
        setDoc(doc(alice, 'payments', 'pay_neg_amt'), makePayment(UID_A, 'cli_a1', 'inv_a1', -250))
      );
      await assertFails(
        setDoc(doc(alice, 'payments', 'pay_bob_inv'), makePayment(UID_A, 'cli_a1', 'inv_b1', 500))
      );
      await assertFails(
        setDoc(doc(alice, 'payments', 'pay_bob_cli'), makePayment(UID_A, 'cli_b1', 'inv_a1', 500))
      );
      await assertFails(
        setDoc(doc(alice, 'payments', 'pay_miss_cli'), makePayment(UID_A, 'cli_missing', '', 500))
      );
    });

    it('supports valid payment edit and deletion with invoice balance and linked tx sync', async () => {
      const alice = dbFor(UID_A);
      await seedWithRulesDisabled(async (adminDb) => {
        await setDoc(doc(adminDb, 'payments', 'pay_edit_1'), {
          ...makePayment(UID_A, 'cli_a1', 'inv_a1', 4000),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await setDoc(
          doc(adminDb, 'transactions', 'tx_edit_1'),
          makeTransaction(UID_A, {
            clientId: 'cli_a1',
            invoiceId: 'inv_a1',
            paymentId: 'pay_edit_1',
            amount: 4000,
          })
        );
        await updateDoc(doc(adminDb, 'invoices', 'inv_a1'), {
          amountPaid: 4000,
          outstandingBalance: 7800,
          status: 'Partially Paid',
          updatedAt: serverTimestamp(),
        });
      });

      // Edit payment 4000 -> 11800 (settles invoice to Paid)
      await assertSucceeds(
        runTransaction(alice, async (tx) => {
          tx.update(doc(alice, 'invoices', 'inv_a1'), {
            amountPaid: 11800,
            outstandingBalance: 0,
            status: 'Paid',
            updatedAt: serverTimestamp(),
          });
          tx.update(doc(alice, 'payments', 'pay_edit_1'), {
            amount: 11800,
            notes: 'Full settlement',
            updatedAt: serverTimestamp(),
          });
          tx.update(doc(alice, 'transactions', 'tx_edit_1'), {
            amount: 11800,
            date: '2026-12-25',
            method: 'UPI',
            notes: 'Full settlement',
            updatedAt: serverTimestamp(),
          });
        })
      );

      // Delete payment and revert invoice to Sent
      await assertSucceeds(
        runTransaction(alice, async (tx) => {
          tx.update(doc(alice, 'invoices', 'inv_a1'), {
            amountPaid: 0,
            outstandingBalance: 11800,
            status: 'Sent',
            updatedAt: serverTimestamp(),
          });
          tx.delete(doc(alice, 'payments', 'pay_edit_1'));
          tx.delete(doc(alice, 'transactions', 'tx_edit_1'));
        })
      );
    });

    it('records atomic UPI payment and blocks duplicate retry on already-Paid UPI request', async () => {
      const alice = dbFor(UID_A);
      const detPayId = 'pay_upi_upiqr_test_001';
      const detTxId = 'tx_upi_upiqr_test_001';

      await assertSucceeds(
        runTransaction(alice, async (tx) => {
          tx.update(doc(alice, 'invoices', 'inv_a1'), {
            amountPaid: 5900,
            outstandingBalance: 5900,
            status: 'Partially Paid',
            updatedAt: serverTimestamp(),
          });
          tx.set(doc(alice, 'payments', detPayId), {
            ...makePayment(UID_A, 'cli_a1', 'inv_a1', 5900, {
              method: 'UPI',
              referenceNumber: 'UTR555666777',
            }),
          });
          tx.set(
            doc(alice, 'transactions', detTxId),
            makeTransaction(UID_A, {
              clientId: 'cli_a1',
              invoiceId: 'inv_a1',
              paymentId: detPayId,
              amount: 5900,
              method: 'UPI',
            })
          );
          tx.update(doc(alice, 'upi_payment_requests', 'upiqr_test_001'), {
            paymentStatus: 'Paid',
            transactionReference: 'UTR555666777',
            linkedPaymentId: detPayId,
            updatedAt: serverTimestamp(),
          });
        })
      );

      // Re-verifying already Paid UPI request is denied by rules
      await assertFails(
        updateDoc(doc(alice, 'upi_payment_requests', 'upiqr_test_001'), {
          paymentStatus: 'Paid',
          transactionReference: 'UTR000999888',
          linkedPaymentId: detPayId,
          updatedAt: serverTimestamp(),
        })
      );
    });
  });

  describe('B. Invoice cancellation across statuses, legacy docs, and authorization', () => {
    const UID_A = 'kCKJKbnqHbRvaVQTN685XWsq9dp2';
    const UID_B = 'owner_other_acct_999';

    beforeEach(async () => {
      await seedWithRulesDisabled(async (adminDb) => {
        await setDoc(doc(adminDb, 'clients', 'cli_c1'), makeClient(UID_A));
        await setDoc(doc(adminDb, 'invoices', 'inv_draft'), makeInvoice(UID_A, 'cli_c1', { status: 'Draft' }));
        await setDoc(doc(adminDb, 'invoices', 'inv_sent'), makeInvoice(UID_A, 'cli_c1', { status: 'Sent' }));
        await setDoc(
          doc(adminDb, 'invoices', 'inv_partial'),
          makeInvoice(UID_A, 'cli_c1', {
            status: 'Partially Paid',
            grandTotal: 1000,
            amountPaid: 400,
            outstandingBalance: 600,
          })
        );
        await setDoc(
          doc(adminDb, 'invoices', 'inv_paid'),
          makeInvoice(UID_A, 'cli_c1', {
            status: 'Paid',
            grandTotal: 1000,
            amountPaid: 1000,
            outstandingBalance: 0,
          })
        );
        await setDoc(
          doc(adminDb, 'invoices', 'inv_cancelled'),
          makeInvoice(UID_A, 'cli_c1', { status: 'Cancelled' })
        );
        await setDoc(doc(adminDb, 'invoices', 'inv_legacy_missing'), {
          ownerId: UID_A,
          clientId: 'cli_c1',
          invoiceNumber: 'LEG-001',
          templateId: 'bold-statement',
          status: 'Sent',
          issueDate: '2025-01-01',
          dueDate: '2025-01-15',
          currency: 'INR',
          grandTotal: 2500,
          amountPaid: 0,
          outstandingBalance: 2500,
          legacyUnexpectedField: { oldMeta: true },
        });
      });
    });

    it('allows owner to cancel Draft, Sent, Partially Paid, Paid (per current policy), and legacy invoices; logs activity independently', async () => {
      const alice = dbFor(UID_A);

      for (const id of ['inv_draft', 'inv_sent', 'inv_partial', 'inv_paid', 'inv_legacy_missing']) {
        await assertSucceeds(
          updateDoc(doc(alice, 'invoices', id), {
            status: 'Cancelled',
            updatedAt: serverTimestamp(),
          })
        );
      }

      // Secondary activity log write succeeds for owner
      await assertSucceeds(
        setDoc(doc(alice, 'activity_logs', 'act_cancel_1'), {
          ownerId: UID_A,
          action: 'INVOICE_STATUS',
          entityType: 'invoice',
          entityId: 'inv_sent',
          entityLabel: 'INV-001',
          summary: 'Changed INV-001 status to Cancelled.',
          createdAt: serverTimestamp(),
        })
      );
    });

    it('denies cancelling already-Cancelled, cross-owner, and unauthenticated invoices', async () => {
      const alice = dbFor(UID_A);
      const bob = dbFor(UID_B);
      const anon = unauthDb();

      await assertFails(
        updateDoc(doc(alice, 'invoices', 'inv_cancelled'), {
          status: 'Cancelled',
          updatedAt: serverTimestamp(),
        })
      );
      await assertFails(
        updateDoc(doc(bob, 'invoices', 'inv_sent'), {
          status: 'Cancelled',
          updatedAt: serverTimestamp(),
        })
      );
      await assertFails(
        updateDoc(doc(anon, 'invoices', 'inv_sent'), {
          status: 'Cancelled',
          updatedAt: serverTimestamp(),
        })
      );
    });
  });

  describe('C. CSV import full workflow at scale (1, 4, 10, 30, 50 invoices)', () => {
    const UID = 'kCKJKbnqHbRvaVQTN685XWsq9dp2';
    const STATUSES = ['Draft', 'Sent', 'Paid', 'Partially Paid', 'Overdue'] as const;

    function buildFullProductionInvoicePayload(
      ownerId: string,
      clientId: string,
      index: number,
      finalStatus: (typeof STATUSES)[number]
    ) {
      const grandTotal = 1180;
      const isPaid = finalStatus === 'Paid';
      const isPartial = finalStatus === 'Partially Paid';
      const amountPaid = isPaid ? grandTotal : isPartial ? 500 : 0;
      const outstandingBalance = grandTotal - amountPaid;
      return {
        ownerId,
        clientId,
        documentType: 'invoice',
        invoiceNumber: `CSV-${String(index + 1).padStart(4, '0')}`,
        templateId: 'minimal-editorial',
        accentColor: '#4f46e5',
        colorTheme: makeColorTheme('Indigo Studio'),
        status: 'Draft',
        issueDate: '2026-12-01',
        dueDate: finalStatus === 'Overdue' ? '2026-11-15' : '2026-12-31',
        currency: 'INR',
        paymentTerms: 'Net 15',
        referenceNumber: '',
        taxEnabled: true,
        taxLabel: 'GST',
        taxMode: 'exclusive',
        discountType: 'fixed',
        discountValue: 0,
        invoiceTaxRate: 0,
        additionalCharges: 0,
        subtotal: 1000,
        totalDiscounts: 0,
        totalTaxes: 180,
        grandTotal,
        amountPaid,
        outstandingBalance,
        paymentInstructions: 'Please remit payment by the due date.',
        notes: 'Imported invoice',
        terms: '',
        signatureName: '',
        customFields: [],
        upiSnapshot: {
          enabled: true,
          upiId: 'studio@upi',
          payeeName: 'Inovi Gen Studio',
          qrMode: 'dynamic',
          instructions: 'Scan to pay',
        },
        businessSnapshot: {
          businessName: 'Inovi Gen Studio',
          email: 'hello@inovigen.app',
          country: 'India',
        },
        clientSnapshot: {
          salutation: 'Mr.',
          name: 'CSV Client',
          company: 'CSV Corp',
        },
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
    }

    for (const count of [1, 4, 10, 30, 50]) {
      it(`completes full 7-stage CSV import for ${count} invoice(s) including Draft, Sent, Paid, Partially Paid, and Overdue`, async () => {
        const alice = dbFor(UID);
        const clientId = `cli_csv_${count}`;

        // Stage 2: Create client
        await assertSucceeds(setDoc(doc(alice, 'clients', clientId), makeClient(UID, `CSV Co ${count}`)));

        const stagedPromotions: Array<{ id: string; status: (typeof STATUSES)[number] }> = [];
        const paidPayments: Array<{ invId: string; payId: string; txId: string; amount: number }> = [];

        // Stage 3: Draft invoice create (chunk size 4)
        for (let i = 0; i < count; i += 4) {
          const batch = writeBatch(alice);
          for (let j = i; j < Math.min(count, i + 4); j += 1) {
            const invId = `inv_csv_${count}_${j}`;
            const targetStatus = STATUSES[j % STATUSES.length];
            batch.set(
              doc(alice, 'invoices', invId),
              buildFullProductionInvoicePayload(UID, clientId, j, targetStatus)
            );
            if (targetStatus !== 'Draft') {
              stagedPromotions.push({ id: invId, status: targetStatus });
            }
            if (targetStatus === 'Paid' || targetStatus === 'Partially Paid') {
              paidPayments.push({
                invId,
                payId: `pay_csv_${count}_${j}`,
                txId: `tx_csv_${count}_${j}`,
                amount: targetStatus === 'Paid' ? 1180 : 500,
              });
            }
          }
          await assertSucceeds(batch.commit());
        }

        // Stage 4: Invoice items (chunk size 4)
        for (let i = 0; i < count; i += 4) {
          const batch = writeBatch(alice);
          for (let j = i; j < Math.min(count, i + 4); j += 1) {
            const invId = `inv_csv_${count}_${j}`;
            batch.set(
              doc(alice, 'invoices', invId, 'items', `item_${j}_0`),
              makeItem(UID, invId, 0, { unitPrice: 1000, taxRate: 18, lineTotal: 1180 })
            );
          }
          await assertSucceeds(batch.commit());
        }

        // Stage 5: Payments (chunk size 2)
        for (let i = 0; i < paidPayments.length; i += 2) {
          const batch = writeBatch(alice);
          for (let j = i; j < Math.min(paidPayments.length, i + 2); j += 1) {
            const p = paidPayments[j];
            batch.set(doc(alice, 'payments', p.payId), makePayment(UID, clientId, p.invId, p.amount));
          }
          await assertSucceeds(batch.commit());
        }

        // Stage 6: Transactions (chunk size 4)
        for (let i = 0; i < paidPayments.length; i += 4) {
          const batch = writeBatch(alice);
          for (let j = i; j < Math.min(paidPayments.length, i + 4); j += 1) {
            const p = paidPayments[j];
            batch.set(
              doc(alice, 'transactions', p.txId),
              makeTransaction(UID, {
                clientId,
                invoiceId: p.invId,
                paymentId: p.payId,
                amount: p.amount,
              })
            );
          }
          await assertSucceeds(batch.commit());
        }

        // Stage 7: Final status promotion (safe chunk size 5 — matches MAX_INVOICE_PROMOTE_BATCH_OPS in firestoreDb.ts)
        for (let i = 0; i < stagedPromotions.length; i += 5) {
          const batch = writeBatch(alice);
          for (let j = i; j < Math.min(stagedPromotions.length, i + 5); j += 1) {
            const entry = stagedPromotions[j];
            batch.update(doc(alice, 'invoices', entry.id), {
              status: entry.status,
              updatedAt: serverTimestamp(),
            });
          }
          await assertSucceeds(batch.commit());
        }
      });
    }

    it('accepts a maximum-size production invoice payload (all optional fields + presetId + staticQrDataUrl + 10 customFields)', async () => {
      const alice = dbFor(UID);
      await assertSucceeds(setDoc(doc(alice, 'clients', 'cli_max_prod'), makeClient(UID, 'Max Co')));

      const fullPayload = {
        ...buildFullProductionInvoicePayload(UID, 'cli_max_prod', 999, 'Sent'),
        projectId: 'proj_max_001',
        colorTheme: {
          ...makeColorTheme('Max Studio'),
          presetId: 'indigo-studio',
        },
        upiSnapshot: {
          enabled: true,
          upiId: 'max@upi',
          payeeName: 'Max Studio',
          qrMode: 'static',
          staticQrDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
          instructions: 'Scan to pay safely',
        },
        businessSnapshot: {
          businessName: 'Max Studio',
          logoDataUrl: '',
          email: 'billing@max.example',
          phone: '+91 9000000000',
          address: '123 Main St',
          website: 'https://max.example',
          country: 'India',
          taxNumber: '29ABCDE1234F1Z5',
        },
        clientSnapshot: {
          salutation: 'Ms.',
          name: 'Client Max',
          company: 'Max Co',
          email: 'ap@maxco.example',
          phone: '+91 9111111111',
          billingAddress: '456 Market Rd',
          country: 'India',
          taxNumber: '27XYZAB5678C1Z2',
        },
        customFields: Array.from({ length: 10 }, (_, idx) => ({
          id: `cf_${idx + 1}`,
          label: `Field ${idx + 1}`,
          value: `Value ${idx + 1}`,
        })),
      };

      await assertSucceeds(setDoc(doc(alice, 'invoices', 'inv_max_prod'), fullPayload));
      await assertSucceeds(
        updateDoc(doc(alice, 'invoices', 'inv_max_prod'), {
          status: 'Sent',
          updatedAt: serverTimestamp(),
        })
      );
    });
  });

  describe('D. Cross-account security & financial invariants', () => {
    it('blocks ownerId spoofing, cross-tenant reads/writes/FKs, and invalid status/balance transitions', async () => {
      const alice = dbFor(OWNER_A);
      const bob = dbFor(OWNER_B);

      await seedWithRulesDisabled(async (adminDb) => {
        await setDoc(doc(adminDb, 'clients', 'cli_sec_a'), makeClient(OWNER_A));
        await setDoc(doc(adminDb, 'clients', 'cli_sec_b'), makeClient(OWNER_B));
        await setDoc(
          doc(adminDb, 'invoices', 'inv_sec_a'),
          makeInvoice(OWNER_A, 'cli_sec_a', {
            status: 'Sent',
            grandTotal: 1000,
            amountPaid: 0,
            outstandingBalance: 1000,
          })
        );
      });

      // Bob cannot read or mutate Alice's invoice or spoof Alice's ownerId
      await assertFails(getDoc(doc(bob, 'invoices', 'inv_sec_a')));
      await assertFails(setDoc(doc(bob, 'invoices', 'inv_spoof_a'), makeInvoice(OWNER_A, 'cli_sec_a')));
      await assertFails(
        updateDoc(doc(alice, 'invoices', 'inv_sec_a'), {
          ownerId: OWNER_B,
          updatedAt: serverTimestamp(),
        })
      );
      // Cross-tenant FK rejected
      await assertFails(
        setDoc(doc(bob, 'transactions', 'tx_xtenant'), makeTransaction(OWNER_B, { invoiceId: 'inv_sec_a' }))
      );
      // Financial balance invariant enforced
      await assertFails(
        updateDoc(doc(alice, 'invoices', 'inv_sec_a'), {
          amountPaid: 300,
          outstandingBalance: 300,
          status: 'Partially Paid',
          updatedAt: serverTimestamp(),
        })
      );
      // Unpaid -> Paid rejected
      await assertFails(
        updateDoc(doc(alice, 'invoices', 'inv_sec_a'), {
          status: 'Paid',
          updatedAt: serverTimestamp(),
        })
      );
    });

    it('rejects type-confusion bypasses in invoice numbers, customFields, upiSnapshot, and colorTheme', async () => {
      const alice = dbFor(OWNER_A);
      await seedWithRulesDisabled(async (adminDb) => {
        await setDoc(doc(adminDb, 'clients', 'cli_type_a'), makeClient(OWNER_A));
      });

      await assertFails(
        setDoc(doc(alice, 'invoices', 'inv_bad_disc_type'), makeInvoice(OWNER_A, 'cli_type_a', { discountValue: '10' }))
      );
      await assertFails(
        setDoc(doc(alice, 'invoices', 'inv_bad_tax_range'), makeInvoice(OWNER_A, 'cli_type_a', { invoiceTaxRate: 150 }))
      );
      await assertFails(
        setDoc(
          doc(alice, 'invoices', 'inv_bad_cf_list'),
          makeInvoice(OWNER_A, 'cli_type_a', {
            customFields: [{ id: ['a'], label: ['b'], value: ['c'] }],
          })
        )
      );
      await assertFails(
        setDoc(
          doc(alice, 'invoices', 'inv_bad_upi_qr_list'),
          makeInvoice(OWNER_A, 'cli_type_a', {
            upiSnapshot: { enabled: true, staticQrDataUrl: ['x'] },
          })
        )
      );
      await assertFails(
        setDoc(
          doc(alice, 'invoices', 'inv_bad_theme_num'),
          makeInvoice(OWNER_A, 'cli_type_a', {
            colorTheme: { ...makeColorTheme(), darkPrimary: 123 },
          })
        )
      );
      await assertFails(
        setDoc(
          doc(alice, 'invoices', 'inv_bad_theme_extra'),
          makeInvoice(OWNER_A, 'cli_type_a', {
            colorTheme: { ...makeColorTheme(), injectedKey: 'bad' },
          })
        )
      );
    });
  });
});
