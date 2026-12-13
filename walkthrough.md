# Audit & Production Verification Walkthrough

## Codebase, Workflow, and UI/UX Fixes Implemented

1. **Root-Cause Fix for Invoice Creation & CSV Import (`Permission denied (create invoices)`)**:
   - Decoupled stale/legacy `application_settings/{uid}` counter increments from `saveInvoiceAtomicFirestore` (`src/lib/firestoreDb.ts`) and moved sequence bumps to non-destructive `incrementSettingsCounterSafe` after the atomic invoice write so legacy/malformed settings fields never abort invoice creation.
   - Added non-destructive legacy schema repair (`needsBusinessProfileSchemaRepair`, `needsSettingsSchemaRepair` in `src/lib/firestoreMappers.ts` & `src/lib/firestoreDb.ts`) during auth bootstrap and settings/profile updates while preserving existing user data.
   - Fixed `importInvoicesBatchFirestore` updating the non-existent `'settings'` collection instead of `'application_settings'`.
   - Enforced Firestore's 20 cross-document rule-call cap per batch/transaction via `MAX_INVOICE_CREATE_BATCH_OPS = 4`, `MAX_ITEM_MUTATION_BATCH_OPS = 4`, `MAX_PAYMENT_CREATE_BATCH_OPS = 2` across `firestoreDb.ts` and `workspaceImport.ts`, and consolidated `/invoices/{invoiceId}/items` `allow create` in `firestore.rules` into `canCreateInvoiceItem(invoiceId)` so parent invoice reads count once per item instead of twice.
   - Added `signupInProgressRef` guard in `src/context/AppDataContext.tsx` to prevent race conditions during email/password registration bootstrap, and advanced invoice/quote numbers cleanly during `duplicateInvoice` and `convertQuoteToInvoice`.
2. **CSV Import & Calculation Accuracy (`src/lib/csv.ts`, `src/components/modals/CsvImportModal.tsx`)**:
   - Added Notion-style column aliases (`invoiceid`, `customername`, `workemail`, `dateissued`, `paymentdue`, `services`, `taxpct`, etc.), `YYYY/MM/DD` date parsing, and broader status aliases (`unpaid`, `open`, `part paid`, `paid in full`, `canceled`, `voided`).
   - Distinguished unit price headers (`unitprice`, `rate`, `price`) from line/invoice total headers (`linetotal`, `amount`, `total`), deriving `unitPrice = roundCurrency(total / quantity, currency)` when only total is present.
   - Wired `CsvImportModal.tsx` preview totals through `normalizeItemsWithTotals` + `calculateInvoiceTotals` and unified file validation in `readCsvFile` for both file pickers and drag-and-drop.
3. **Interactive Controls, Validation, and Responsive Polish**:
   - Added full **Edit** support (`editingTx`) for manual entries in `TransactionsView.tsx` plus `"Clear filters"` empty-state recovery across `InvoicesView.tsx`, `ClientsView.tsx`, `PaymentsView.tsx`, and `TransactionsView.tsx`.
   - Added double-submit guards (`if (saving) return`, `if (busy) return`, `if (payBusy) return`, `if (pdfBusy) return`), email validation, duplicate client guards (`ClientsView.tsx`, `InvoiceEditorModal.tsx`), `0–100%` percentage caps, `customFields` 10-item cap, Record Payment modal close button and balance validation (`InvoicesView.tsx`, `PaymentsView.tsx`), and `overflow-x-auto` preview wrappers for narrow screens (`SettingsView.tsx`, `PaymentReceiptModal.tsx`).

# Security Summary

- **Firestore Security Rules (`firestore.rules`)**:
  - Updated and deployed via `fax.DeployRules` after passing `npx eslint firestore.rules` with zero errors.
  - Strictly isolates every user-owned collection (`users`, `business_profiles`, `application_settings`, `clients`, `projects`, `invoices`, `invoices/{id}/items`, `payments`, `transactions`, `notifications`, `activity_logs`) to `request.auth.uid` with field-level type/range/enum checks.
  - Replaced redundant `isInvoiceOwner` + `getParentInvoice` double lookups in `/invoices/{invoiceId}/items/{itemId}` `allow create` with single-lookup `canCreateInvoiceItem(invoiceId)` without weakening ownership or `status != 'Cancelled'` enforcement.
  - Added `'project'` to `VALID_ACTIVITY_ENTITIES` in `src/lib/firestoreMappers.ts` to match `firestore.rules`.
- **Storage, Secrets & Demo Isolation**:
  - Demo Account (`sandbox`) remains strictly in-memory / local without writing to real Firebase user accounts, and `createEmptyCloudWorkspace` starts real new accounts cleanly with zero demo leakage.
  - Gemini OCR calls remain server-side in `server.ts` (`/api/ocr/scan-document`) using `process.env.GEMINI_API_KEY`.
  - Users should periodically review and audit `firestore.rules` before broad production rollout.

## PoC Verification

1. **Automated Unit & Schema Tests (`npx tsx --test src/lib/*.test.ts`)**:
   - Re-verified after all edits (`finance.test.ts`, `firestoreDb.test.ts`, `csv.test.ts`, `greetings.test.ts`), covering financial math, 12 currencies, batch budget constants, schema repair detection, `customFields` bounds, Notion/multi-item CSV parsing, and demo/cloud isolation.
2. **Type-Checking, Rule Linting & Production Build**:
   - `npx eslint firestore.rules`: passed (`exit 0`).
   - `npm run lint` (`tsc --noEmit`) & `compile_applet` (`vite build`): verified clean.
3. **Live Server API Verification (Port 3000)**:
   - Verified `GET /`, `GET /api/health`, and `GET /api/exchange-rates?base=INR` against the restarted Express/Vite server.
4. **Environment Limitations**:
   - No headless Chromium/Playwright/Puppeteer binary or registered Firebase Auth test credentials are installed in this container, so live signed-in Firebase browser E2E flows and pixel-level browser DOM inspections must be verified interactively in the preview browser.
