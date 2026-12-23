# Invoi Gen — Master Audit & Repair Plan

Updated after full audit, targeted functional repairs, Phase 6 premium financial SaaS redesign, cleanup, and verification checks on the Invoi Gen application (React + Vite + TypeScript + Tailwind v4 + Express `server.ts` + Firebase Auth & Cloud Firestore).

## Verification Checks Executed

| Check | Command | Result |
| --- | --- | --- |
| TypeScript check | `npx tsc --noEmit` | PASS (0 errors) |
| Firestore rules lint | `npx eslint firestore.rules` | PASS (0 errors) |
| Unit tests | `npx tsx --test src/lib/*.test.ts` | PASS (78/78 passed, 2 suites, 0 failed) |
| Old muted-blue sweep | `grep -rnIE '#4869[Bb]2\|#3[Bb]5999\|72,\s*105,\s*178' src/` | PASS (0 matches remaining) |
| Supabase reference check | `grep -rnIE 'supabase\|SUPABASE' .` (excluding `node_modules`, `dist`, `.git`, `*.md`) | PASS (0 matches; `./Supabasekey.env` deleted) |
| Firebase Emulator Suite | `which java && which firebase` | BLOCKED (Firebase CLI present at `/usr/local/bin/firebase`; Java runtime not installed in container) |

## Issue Status Register

### Phase 2 — Firebase Authentication, Ownership & Firestore Rules

| ID | Feature | Relevant Files | Root Cause / Finding | Repair / Action | Priority | Status |
| --- | --- | --- | --- | --- | --- | --- |
| IG-001 | Firestore batch invoice creation & CSV import | `firestore.rules`, `src/lib/firestoreMappers.ts`, `src/lib/firestoreDb.ts` | Cross-document call count could reach Firestore's 20-call limit during multi-item atomic batch writes. | Confirmed simplified: `ownsClient()` uses 1 `get()`, `ownsInvoice()` uses 1 `get()`, `canCreateInvoiceItem()` uses 1 `getAfter()`. With `MAX_ATOMIC_INVOICE_ITEMS = 6`, peak reads remain 7 ≤ 20. | Critical | Fixed & verified by unit test #44 |
| IG-002 | Cancel Invoice owner-only permission error on legacy records | `firestore.rules`, `src/lib/firestoreDb.ts`, `src/lib/firebase.ts` | Confirmed: `updateInvoiceStatusFirestore` sends `{ status: 'Cancelled', updatedAt: serverTimestamp() }`, and `allow update` validates `isValidInvoice(incoming())` over the *entire merged document*. Any legacy Firestore invoice doc missing required keys, carrying legacy keys (`userId`, `id`, `items`, `clientName`, `updated_at`), non-Timestamp `createdAt`/`updatedAt`, legacy `templateId`, oversized snapshots, already `Cancelled`, or mismatched/missing `ownerId` is rejected with `permission-denied`. | Strict zero-trust rules preserved (no public read/write, no client-supplied ownership trust). Safe non-destructive dry-run migration procedure documented below. Requires live Firebase Console audit and approval before deploying rules or touching legacy records. | Critical | Root cause confirmed; live Console audit pending approval |
| IG-003 | Leftover Supabase env file | `./Supabasekey.env` | Unused Supabase config remained in repo root after switching to Firebase. | Deleted `./Supabasekey.env`; grep confirmed zero code or package references remain. | High | Fixed & verified |
| IG-004 | Multi-doc rollback in CSV batch import | `src/lib/firestoreDb.ts` | Promotion rollback previously needed separation of staged drafts vs already-promoted invoices. | Verified implemented with `promotedInvoiceIds` tracking and accurate committed/failed reporting. | High | Fixed & verified |
| IG-005 | Workspace backup import error counting | `src/lib/workspaceImport.ts` | Restore errors and duplicate item IDs needed strict tracking. | Verified implemented with RFC-4180 parser, formula-injection guard, and safe error tracking. | High | Fixed & verified |
| IG-006 | Auth readiness & owner identity | `src/context/AppDataContext.tsx`, `src/lib/firebase.ts` | Protected writes must wait for auth initialization and rely solely on `user.uid`. | Verified gated via `authReady` and `requireCloudUid()`; demo/sandbox kept strictly in-memory. | High | Fixed & verified |
| IG-021 | `isVerified()` rules tradeoff | `firestore.rules` | `isVerified()` currently evaluates to `isSignedIn()` so newly registered email/password users can access their own workspace immediately before email verification. | Documented explicitly for production security review: optionally tighten to require `request.auth.token.email_verified == true` once verification-gate UX is enabled. | Medium | Documented |

### Phase 3 — Complete Invoice Lifecycle

| ID | Feature | Relevant Files | Finding | Repair | Priority | Status |
| --- | --- | --- | --- | --- | --- | --- |
| IG-007 | Direct Mark Paid bypass | `src/context/AppDataContext.tsx` | Marking invoice `'Paid'` without a payment record corrupts balances. | Verified guarded against `outstandingBalance > 0`. | Critical | Fixed & verified |
| IG-008 | Invoice counter drift | `src/context/AppDataContext.tsx` | Custom manual invoice numbers should not skip sequence counter blindly. | Verified `shouldAdvanceDocumentCounter` helper guards sequence advancement. | Medium | Fixed & verified |
| IG-009 | Cancel dialog payment warning | `src/components/views/InvoicesView.tsx`, `src/components/views/DashboardView.tsx` | Cancel dialog must warn when payments exist and clarify they are preserved. | Verified implemented in both `InvoicesView` and `DashboardView` `ConfirmDialog`. | High | Fixed & verified |
| IG-010 | Full payment history on invoices | `src/components/views/InvoicesView.tsx` | Users need per-payment receipts on partially paid invoices. | Verified implemented in invoice detail panel with per-payment `Receipt` buttons. | High | Fixed & verified |
| IG-011 | Invoice Editor validation & dirty state | `src/components/views/InvoiceEditorModal.tsx` | Quick-create client country, dirty signature, `grandTotal < amountPaid` guard, item discount toggle. | Verified implemented (`country: businessProfile.country || ''`, full dirty signature, balance guard, discount `%`/fixed selector). | High | Fixed & verified |
| IG-022 | Mobile pagination & receipt button contrast | `src/components/views/InvoicesView.tsx` | Mobile/tablet pagination used hardcoded dark-only `border-white/10 text-[#9aa8bb] bg-white/10 text-white` on a light `.ig-card`; receipt & delete/cancel buttons used light-only tints. | Replaced with theme tokens (`border-[var(--line)]`, `text-[var(--mute)]`, `ig-btn-secondary`, dark-safe receipt & destructive hover styles). | High | Fixed & verified |

### Phase 4 — Clients, CSV Import, Payments & Receipts

| ID | Feature | Relevant Files | Finding | Repair | Priority | Status |
| --- | --- | --- | --- | --- | --- | --- |
| IG-012 | Mixed-currency silent summation in Payments KPIs | `src/components/views/PaymentsView.tsx` | Summary cards must never sum different currencies silently. | Verified strict `selectedSummaryCurrency` switcher; updated `METHOD_COLORS` to royal blue palette. | Critical | Fixed & verified |
| IG-013 | Multi-currency badge in Clients table | `src/components/views/ClientsView.tsx` | Multi-currency clients needed visibility in desktop table. | Verified badge present; updated collection progress bar to royal blue gradient. | Medium | Fixed & verified |
| IG-014 | Document scanner validation | `src/components/invoices/DocumentScannerModal.tsx` | OCR drafts require date/tax/item guards before applying. | Verified implemented (`dueDate >= issueDate`, `taxRate` 0–100, non-empty descriptions). | Medium | Fixed & verified |

### Phase 5 — Financial Calculations, Dashboard & Reports

| ID | Feature | Relevant Files | Finding | Repair | Priority | Status |
| --- | --- | --- | --- | --- | --- | --- |
| IG-015 | Reports donut center mismatch | `src/components/views/ReportsView.tsx` | Status donut center displayed `{metrics.totalInvoices}` (all currencies, including Draft/Cancelled) while slices represented `scopedStatusCounts.total` (selected currency, active only). | Updated center count to `{scopedStatusCounts.total}` and chart bars/hover fill to royal blue palette (`#60A5FA` / `#2563EB`). | High | Fixed & verified |
| IG-016 | Chart dark-mode reactivity | `src/components/ui/FinancialCharts.tsx`, `src/components/views/ReportsView.tsx`, `src/components/views/DashboardView.tsx` | Charts must react immediately when toggling Light/Dark mode. | Verified reactive via `useIsDarkTheme()` hook; updated `ActivityHeatmap` to blue intensity scale. | Medium | Fixed & verified |

### Phase 6 & 7 — Premium Financial SaaS Redesign, Landing Page & Settings

| ID | Feature | Relevant Files | Finding | Repair | Priority | Status |
| --- | --- | --- | --- | --- | --- | --- |
| IG-017 | Template selection exclusivity | `src/components/views/InvoiceEditorModal.tsx`, `src/components/views/InvoicesView.tsx`, `src/components/views/SettingsView.tsx` | Keep template selection exclusively on `Settings → Templates & Details`. | Verified read-only badge in Editor; full template picker lives only on `Templates & Details`. | High | Fixed & verified |
| IG-018 | Dynamic tax preview in Settings | `src/components/views/SettingsView.tsx` | Settings template preview should reflect user's configured tax rate and currency. | Verified computed via shared financial helpers. | Medium | Fixed & verified |
| IG-019 | Full Charcoal + Cool-Grey + Royal-Blue SaaS Redesign | `src/index.css`, `src/components/WorkspaceShell.tsx`, `src/components/views/DashboardView.tsx`, `src/components/ui/SharedUi.tsx`, `src/components/AuthModal.tsx`, `src/components/EntryChoiceModal.tsx`, `src/components/LandingPage.tsx` | Previous UI used a muted-blue (`#4869B2`) left sidebar instead of the requested charcoal capsule top pill nav, cool-grey summary surface, charcoal split workspace, blue-gradient detail panel, and `#1746B5 → #2563EB → #60A5FA` accent system. | Complete redesign implemented: centered `#17191D` capsule top pill nav with blue-gradient active pill, unified `#F8FAFC → #E5EBF3` summary surface with sparklines, dark charcoal split invoice workspace with restrained blue-gradient detail card, smooth blue area chart, monthly activity bar chart, paid/outstanding donut, receivables ageing, top clients breakdown, blue-intensity activity heatmap, theme toggle & profile dropdown in top bar, and matching landing/auth modals. | High | Fixed & verified |
| IG-020 | Production bundle chunk size | `vite.config.ts` | Single JS bundle exceeds Vite's 500 kB warning due to PDF/canvas/chart/Firebase libraries. | Documented in `PRODUCTION_CHECKLIST.md` as optional future code-splitting optimization. | Low | Documented |

## Safe Non-Destructive Legacy Firestore Audit & Migration Procedure (IG-002)

Do **not** run destructive migrations or auto-reassign ownership. Execute only with explicit owner approval after exporting a backup:

1. **Backup**: Export all collections from Firestore named database `ai-studio-4cab961d-7040-474a-9f3e-8345f3b859a2` (project `invogen-app`) to a Cloud Storage bucket via `gcloud firestore export` or Firebase Console.
2. **Dry-Run Validation Script**: Run a read-only Admin SDK script that inspects every `invoices`, `invoiceItems`, `clients`, `payments`, `transactions`, and `settings` document and reports (without writing):
   - Missing or non-string `ownerId` / mismatch against parent client or invoice `ownerId`.
   - Unexpected legacy fields (`userId`, `id`, `items`, `clientName`, `updated_at`, etc.).
   - Non-`Timestamp` `createdAt` or `updatedAt` values.
   - Unsupported `templateId` or oversized snapshots violating `firestore.rules`.
   - Any document already set to `status == 'Cancelled'`.
3. **Review Dry-Run Report**: Confirm every flagged document belongs to the expected owner UID (`ibadsha331@gmail.com` or corresponding account UID). Never reassign ambiguous documents automatically.
4. **Explicit Approval**: Obtain explicit written approval for the exact list of documents and field normalizations.
5. **Apply & Verify**: Normalize only approved documents via batched Admin SDK updates, then verify Create/Edit/Cancel/Payment/Receipt flows in the live app using an ordinary authenticated owner account and a second non-owner account (confirming cross-account access is denied).
6. **Rollback**: Restore affected documents from the step-1 export snapshot if any discrepancy appears.
