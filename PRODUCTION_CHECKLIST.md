# Invoi Gen — Production Readiness Checklist

## Status Summary

- **Codebase & Design Readiness**: Ready for staging/production review (`tsc`, `eslint firestore.rules`, 78/78 unit tests pass, Supabase leftover removed, full Phase 6 redesign applied).
- **Live Firebase Deployment Status**: **Manual verification required** before declaring full production readiness (rules deployment & legacy document audit were intentionally NOT executed without your explicit approval).

## Completed Fixes & Redesign

- **Phase 2 (Auth & Rules)**: Verified `authReady` + `requireCloudUid()` gating, demo/cloud separation, simplified `firestore.rules` read budget (7 ≤ 20 calls at `MAX_ATOMIC_INVOICE_ITEMS = 6`), exact IG-002 Cancel Invoice root cause documented (merged-doc rule validation rejects legacy docs with missing/extra/mismatched fields), and safe non-destructive migration procedure documented in `REPAIR_PLAN.md`.
- **Phase 3 (Invoices)**: Verified Create, Edit, Duplicate, Cancel (with payment-history preservation warning), Delete Draft, PDF/Print, Record Payment, full per-payment receipt history, and fixed mobile pagination & dark-mode button contrast in `InvoicesView.tsx`.
- **Phase 4 (Clients, CSV, Payments, Receipts)**: Verified RFC-4180 CSV parser & batch rollback tracking, strict per-currency summary switcher in `PaymentsView.tsx`, multi-currency client visibility, and OCR validation guards.
- **Phase 5 (Analytics & Reports)**: Fixed donut center total mismatch in `ReportsView.tsx` (`scopedStatusCounts.total`), added receivables ageing and top clients breakdowns to `DashboardView.tsx`, and aligned all charts to react to Light/Dark theme toggles.
- **Phase 6 (Premium Financial SaaS Redesign)**: Implemented exact `#17191D` charcoal capsule top pill navigation, `#F8FAFC → #E5EBF3` unified cool-grey summary surface with sparklines, charcoal split invoice workspace with restrained `#1746B5 → #2563EB → #60A5FA` blue-gradient selected invoice detail card, smooth blue area chart, monthly activity bars, paid vs outstanding donut, and blue-intensity activity heatmap.
- **Phase 7 & 9 (Landing, Settings & Cleanup)**: Updated landing page hero preview, `AuthModal`, `EntryChoiceModal`, and `SharedUi` badges to match the redesigned palette; confirmed template selection stays exclusively on `Settings → Templates & Details`; deleted unused `./Supabasekey.env`.

## Files Modified in This Pass

- `/src/index.css`
- `/src/components/WorkspaceShell.tsx`
- `/src/components/views/DashboardView.tsx`
- `/src/components/views/InvoicesView.tsx`
- `/src/components/views/ReportsView.tsx`
- `/src/components/views/ClientsView.tsx`
- `/src/components/views/PaymentsView.tsx`
- `/src/components/ui/FinancialCharts.tsx`
- `/src/components/ui/SharedUi.tsx`
- `/src/components/AuthModal.tsx`
- `/src/components/EntryChoiceModal.tsx`
- `/src/components/LandingPage.tsx`
- `/REPAIR_PLAN.md`, `/QA_REPORT.md`, `/PRODUCTION_CHECKLIST.md`
- Deleted: `/Supabasekey.env`

## Required Manual Firebase Console Actions (Before Go-Live)

1. **Deploy Updated `firestore.rules`** (with your approval) to project **`invogen-app`**, named Firestore database **`ai-studio-4cab961d-7040-474a-9f3e-8345f3b859a2`**:
   - Note: Confirm `firestore.rules` and `firestore.indexes.json` match the target database before deploying.
2. **Audit Legacy Documents (IG-002)**: Follow the non-destructive backup + dry-run procedure in `REPAIR_PLAN.md` to detect any legacy invoices missing `ownerId`, carrying legacy keys (`userId`, `id`, `items`, `clientName`, `updated_at`), or containing non-Timestamp dates.
3. **Verify Auth Providers & Authorized Domains**:
   - Ensure Email/Password and Google Sign-In are enabled in Firebase Authentication.
   - Ensure both deployment domains (dev & production) are listed under Authorized Domains.
4. **Decide on `isVerified()` Policy**: Currently `isVerified()` returns `isSignedIn()` so new email/password users can work immediately before email verification. Tighten to `request.auth.token.email_verified == true` if you prefer verification-gated writes.
5. **Confirm Storage Rules** (if using logo uploads in production).

## Remaining Known Limitations

- Firebase Emulator Suite tests could not run in this container (no Java runtime installed).
- Vite single-chunk bundle warning (~3 MB) due to `jspdf`, `html2canvas`, `recharts`, and `firebase` — consider lazy route/library code-splitting in a future optimization pass.
- Live multi-account browser E2E testing requires signed-in owner + non-owner accounts on the deployed Firebase project.

## Deployment & Rollback Steps

1. Run final verification locally: `npx tsc --noEmit`, `npx eslint firestore.rules`, `npx tsx --test src/lib/*.test.ts`, and `npm run build`.
2. Backup Firestore database `ai-studio-4cab961d-7040-474a-9f3e-8345f3b859a2`.
3. Deploy `firestore.rules` & `firestore.indexes.json` after explicit approval, then deploy the built app.
4. Smoke-test Create Invoice, Cancel Invoice, Record Payment, Receipt PDF, CSV Import, Dashboard & Reports, Light/Dark mode, and Mobile menu under an ordinary authenticated owner account.
5. **Rollback**: Revert to the previous app deployment artifact and previous `firestore.rules` revision; if approved data repairs were applied, restore from the pre-migration Firestore export.
