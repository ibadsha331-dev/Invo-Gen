# Inovi Gen — Production Readiness & Rollback Checklist

## Completed Locally
- [x] `firebase.json` and `.firebaserc` configured for project `invogen-app` and named database `ai-studio-4cab961d-7040-474a-9f3e-8345f3b859a2`.
- [x] `firestore.rules` repaired and linted cleanly (`npx eslint firestore.rules`).
- [x] Scoped update validators added for invoices, invoice items, payments, and transactions.
- [x] `customFields` (`0..9`) and `customThemes` (`0..11`) validate every element.
- [x] `invoices/{invoiceId}/items` parent lookups null-guarded via `ownsInvoice(invoiceId)`.
- [x] `upi_payment_requests.userId` preserved for backward compatibility.
- [x] `ensureFirestoreUserBootstrap()` attributes errors to exact document paths.
- [x] `fetchWorkspaceDatasetDetailed()` isolates per-collection and per-invoice-items errors while preserving healthy data and surfacing permission-denied warnings.
- [x] `importInvoicesBatchFirestore()` cleans up orphaned payments, transactions, items, unpromoted drafts, and unused clients on partial promotion failure.
- [x] `appendActivityLogFirestore()` isolates secondary logging errors from primary operations.
- [x] `testConnection()` no longer fires unauthorized `test/connection` probes on startup.
- [x] 97/97 unit & rules-logic regression tests pass (`npx tsx --test src/lib/*.test.ts`).

## Required External Steps (Before Claiming Production Ready)
1. **Backup Current Live Rules**: In Firebase Console → Firestore Database (`ai-studio-4cab961d-7040-474a-9f3e-8345f3b859a2`) → Rules, copy and save the currently published rules snapshot before deploying.
2. **Verify Authorized Domains**: Confirm both the preview domain and published domain are listed under Firebase Console → Authentication → Settings → Authorized domains.
3. **Verify Auth Providers**: Confirm Google and Email/Password providers remain enabled.
4. **Review & Deploy Rules (Requires Approval)**:
   ```bash
   firebase deploy --only firestore:rules,firestore:indexes --project invogen-app
   ```
5. **Post-Deploy Live Smoke Test**:
   - Sign in with Google and Email/Password; confirm zero `test/connection` errors in console.
   - Verify dashboard hydrates cleanly with zero `PERMISSION_DENIED` errors.
   - Cancel a legacy invoice, edit an invoice, record/edit/delete a payment, and run a multi-row CSV import including a `Paid` invoice.
   - Run cross-account isolation check (second test user must not read/edit first user's records).
6. **Run Emulator Suite Locally** (on a machine with Java 17+): confirm live rules evaluation against all cases in the security matrix.

## Rollback Plan
- If any live regression occurs after deploying `firestore.rules`:
  1. Restore the saved previous rules snapshot in Firebase Console → Firestore → Rules → Publish (or revert `firestore.rules` in git and re-run `firebase deploy --only firestore:rules --project invogen-app`).
  2. No destructive data migration was performed, so existing documents remain intact.
