# Inovi Gen — Technical Recovery Plan & Status

## Target Environment
- Firebase Project ID: `invogen-app`
- Named Firestore Database ID: `ai-studio-4cab961d-7040-474a-9f3e-8345f3b859a2`
- Ownership model: `ownerId == request.auth.uid` for user-owned collections; UID-keyed singletons for `users`, `business_profiles`, and `application_settings`; `userId == request.auth.uid` retained on `upi_payment_requests` for backward compatibility.

## Phase Status
- **Phase 0 — Project Preservation & Baseline**: `DONE`
  - Audited Firebase config, `firestore.rules`, `firestore.indexes.json`, mappers, DB service layer, `AppDataContext`, CSV import modal, and tests.
  - Baseline: 82/82 existing unit tests passing; ESLint rules check passing; Java runtime absent (Emulator Suite blocked).
- **Phase 1 — Deployment Foundation**: `DONE` (local config only; live deploy NOT performed)
  - Created `firebase.json` (array syntax targeting named database `ai-studio-4cab961d-7040-474a-9f3e-8345f3b859a2`), `.firebaserc` (`default: invogen-app`), and updated `DEPLOYMENT.md`.
  - Dry-run CLI deploy parsed config cleanly; failed with HTTP 403 because container caller lacks `roles/serviceusage.serviceUsageConsumer` on `invogen-app`.
- **Phase 2 — Firestore Security Rules Repair**: `DONE` (local `firestore.rules`; live deploy NOT performed)
  - Added `hasMatchingOwner`, `hasMatchingCreatedAt`, and null-guarded parent lookups (`ownsClient`, `ownsInvoice`, `ownsPayment`, `canCreateInvoiceItem`, `canModifyInvoiceItem`).
  - Replaced raw `get().data` on `invoices/{invoiceId}/items` `get`/`list` with `ownsInvoice(invoiceId)`.
  - Preserved direct `existing().ownerId == request.auth.uid` (and `existing().userId == request.auth.uid`) on `allow list` rules for Firestore static query planner safety.
  - Fixed index-0-only array validators: `isValidCustomFields` now validates indices `0..9`; `isValidSavedThemes` validates indices `0..11`.
  - Split `invoices` update into scoped actions: `isValidInvoiceCancelAction`, `isValidInvoiceStatusPromotionAction`, `isValidInvoiceBalanceAction`, `isValidInvoiceAppearanceAction`, `isValidInvoiceGeneralEditAction`.
  - Added `Paid` guard (`outstandingBalance <= 0.01` unless quote) inside `isValidInvoiceBalanceAction` and balance consistency (`amountPaid + outstandingBalance ≈ grandTotal ± 0.02`) inside `isValidInvoiceGeneralEditAction` to close fall-through bypasses caught during matrix testing.
  - Replaced full-doc `isValidPayment`/`isValidTransaction` update checks with scoped `isValidPaymentUpdate` and `isValidTransactionUpdate` (`isValidLinkedTransactionSync` / `isValidStandaloneTransactionEdit`).
- **Phase 3 — Database Service & App Logic Repair**: `DONE`
  - Repaired `importInvoicesBatchFirestore()` partial-promotion rollback to delete orphaned payments, transactions, items, unpromoted drafts, and unused newly created clients.
  - Added session guards (`assertActiveCloudSession` / `assertActiveCloudUid`) to payment edit/delete, transaction save/delete, and notification update helpers.
  - Preserved `Draft` status on `editPaymentAtomicFirestore()` when editing a legacy payment tied to a draft invoice.
  - Changed `appendActivityLogFirestore()` to return `{ ok: boolean; error?: string }` so secondary log errors never turn successful primary actions into failures.
  - Updated `CsvImportModal.tsx` and `AppDataContext.importInvoices()` to report `failed` and `failureReasons` honestly.
- **Phase 4 — Dashboard, Auth & Data Loading**: `DONE`
  - Replaced noisy `getDocFromServer(doc(db, 'test', 'connection'))` startup probe in `src/lib/firebase.ts` with a non-invasive config + connectivity check.
  - Updated `ensureFirestoreUserBootstrap()` to attribute read failures to exact document paths (`users/{uid}`, `business_profiles/{uid}`, `application_settings/{uid}`) and write failures to exact `writtenPaths`.
  - Added `fetchWorkspaceDatasetDetailed()` using per-collection and per-invoice-subcollection error isolation so a single failure never blocks dashboard hydration or overwrites healthy state on refresh; explicit warning toasts surface permission-denied and read errors.
- **Phase 5 — Security & Functional Regression Testing**: `DONE` (Emulator tests `NOT TESTED` — Java unavailable)
  - Added `src/lib/firestoreRules.test.ts` covering deployment config, structural rule invariants, array validators, scoped invoice/payment/transaction updates, matrix bypass checks, and Phase 3/4 source regressions.
- **Phase 6 — Final Verification & Deployment Prep**: `DONE`
  - See `QA_REPORT.md` and `PRODUCTION_CHECKLIST.md`. Live deployment of `firestore.rules` requires explicit user approval and authenticated CLI/Console access.
