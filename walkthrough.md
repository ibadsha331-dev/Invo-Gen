# Security Summary

**Reviewed Files**: 9 (`firestore.rules`, `firebase.json`, `.firebaserc`, `firebase-applet-config.json`, `firestore.indexes.json`, `src/lib/firebase.ts`, `src/lib/firestoreDb.ts`, `src/context/AppDataContext.tsx`, `src/components/invoices/PaymentReceiptModal.tsx`)
**Issues Resolved**: 7

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Cross-Account Reference | `firestore.rules` | 992 | Transaction creation did not check ownership of non-empty `clientId`, `invoiceId`, or `paymentId` fields. | High | Fixed | Added `isValidId` + `ownsClient`, `ownsInvoice`, and `ownsPaymentAfter` checks on transaction creation, and capped import transaction batches at 4 (`MAX_TRANSACTION_CREATE_BATCH_OPS`) to stay within Firestore's 20-lookup batch budget. |
| Cross-Account Reference | `firestore.rules` | 863 | Project updates allowed changing `clientId` without verifying the new client belonged to the caller. | High | Fixed | Added `incoming().clientId == existing().clientId \|\| ownsClient(incoming().clientId)` on project update. |
| Status & Balance Bypass | `firestore.rules` | 435 | Invoice general edits allowed changing `documentType` from `invoice` to `quote` to bypass `Paid` and balance-sum checks. | Medium | Fixed | Locked `documentType` so existing invoices cannot be switched to quotes in place (legacy docs without `documentType` can still be set to `invoice`). |
| Status Downgrade | `firestore.rules` | 378 | Status-only updates allowed moving a `Paid` invoice back to an unpaid status; balance updates allowed moving a non-`Draft` invoice back to `Draft`. | Medium | Fixed | Blocked downgrading non-quote `Paid` invoices via status-only updates and blocked switching non-`Draft` invoices back to `Draft` in balance updates. |
| Numeric Validation | `firestore.rules` | 625 | Transaction amount validation checked `is number` without rejecting `NaN`. | Low | Fixed | Added `(amount >= 0 \|\| amount < 0)` check in transaction create and standalone edit rules. |
| Null-Safe Ownership | `firestore.rules` | 952 | `upi_payment_requests` read/update/delete accessed `existing().userId` directly without a null/key guard. | Low | Fixed | Added `hasMatchingUserId(existing())` on `get`, `update`, and `delete` while keeping direct equality on `list` for query-planner compatibility. |
| Multi-Step Payment Safety | `src/context/AppDataContext.tsx` | 2790 | If updating a UPI QR request to `Paid` failed after recording the payment, retrying could duplicate the payment. | Medium | Fixed | Wrapped the status update to report the already-recorded payment receipt/ID clearly and instruct users not to re-record it. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Global Default Deny | `firestore.rules` | Root wildcard denies all reads and writes unless explicitly matched by a scoped rule. |
| Nested Invoice Items | `firestore.rules` | `get`, `list`, `update`, and `delete` verify parent existence and ownership via `ownsInvoice(invoiceId)` / `canModifyInvoiceItem(invoiceId)`. |
| Immutable Identity Fields | `firestore.rules` | `ownerId`, `uid`, `createdAt`, `invoiceId` (items/payments), and `clientId` (payments) cannot be changed after creation. |
| Array Element Validation | `firestore.rules` | `customFields` validates indices `0..9` and `customThemes` validates indices `0..11`. |
| HTML & Secret Safety | `src/` | Zero unsafe raw-HTML sinks, `eval`, or hardcoded private server secrets; `bun audit` reported 0 vulnerabilities across 513 packages. |
| Deployment Targets | `firebase.json`, `.firebaserc` | Configured for project `invogen-app` and named database `ai-studio-4cab961d-7040-474a-9f3e-8345f3b859a2`. |
| Startup Probe & Hydration | `src/lib/firebase.ts`, `src/lib/firestoreDb.ts` | Noisy `test/connection` probe removed; bootstrap reports exact failing paths; dashboard isolates per-collection failures without hiding permission errors. |

## PoC Verification

### Cross-Account Foreign-Key Reference on Transaction Create
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Ownership Check on Referenced Records |
| Impact | High |
| Affected File | `firestore.rules:992` |
| Test Scenario | Signed-in User A submits a `transactions` create payload with `ownerId: "user_a"` and `invoiceId: "inv_belonging_to_user_b"`. |

#### How It Was Fixed
Added `ownsClient`, `ownsInvoice`, and `ownsPaymentAfter` ownership checks for non-empty foreign keys on `transactions` creation.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Create request arrives at `match /transactions/{transactionId}` | Enters `allow create` |
| 2 | Evaluates `ownsInvoice(incoming().invoiceId)` | Fetches parent invoice and compares `ownerId` to `request.auth.uid` |
| 3 | `user_b != user_a` | **Handled Safely (Denied)** |

#### Conclusion
**Fix Verified** - Transactions can no longer reference clients, invoices, or payments owned by another user.

### Switching Invoice `documentType` to Bypass Balance Guards
#### Summary
| Field | Value |
|---|---|
| Issue Type | Status & Balance Validation Bypass |
| Impact | Medium |
| Affected File | `firestore.rules:435` |
| Test Scenario | Signed-in User A updates an unpaid invoice (`documentType: "invoice"`, `outstandingBalance: 1000`) with `documentType: "quote", status: "Paid"`. |

#### How It Was Fixed
Restricted `documentType` inside `isValidInvoiceGeneralEditAction` so existing invoices cannot change type in place.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Update request arrives at `match /invoices/{invoiceId}` | Enters `isValidInvoiceUpdate` |
| 2 | Status promotion & balance actions reject `status: "Paid"` with `outstandingBalance: 1000` | Falls through to general edit action |
| 3 | `isValidInvoiceGeneralEditAction` checks `changedKeys.hasAny(['documentType'])` and requires match with `prevData.documentType` | **Handled Safely (Denied)** |

#### Conclusion
**Fix Verified** - Unpaid invoices cannot be switched to quotes to bypass payment balance enforcement.
