# INVO GEN Security Specification (Phase 0)

## Data Invariants
1. Every document in `users`, `business_profiles`, `clients`, `projects`, `invoices`, `invoices/{invoiceId}/items`, `payments`, `transactions`, `notifications`, `activity_logs`, and `application_settings` is strictly owned by a single verified authenticated user (`ownerId == request.auth.uid` or document ID `== request.auth.uid`).
2. A `Project` cannot be created unless its referenced `clientId` exists in `/clients` (or is created in the same atomic batch) and belongs to `request.auth.uid`.
3. An `Invoice` cannot be created unless its referenced `clientId` exists in `/clients` (or is created in the same atomic batch) and belongs to `request.auth.uid`.
4. An `InvoiceItem` inside `/invoices/{invoiceId}/items/{itemId}` cannot be read or written unless the parent `/invoices/{invoiceId}` document exists (or is created in the same atomic batch) and belongs to `request.auth.uid` (Master Gate).
5. A `Payment` cannot be created unless its referenced `clientId` exists in `/clients` (or is created in the same atomic batch) and belongs to `request.auth.uid`, and if an `invoiceId` is provided it must exist in `/invoices` (or be created in the same atomic batch) and belong to `request.auth.uid`, with `amount > 0`.
6. Once an `Invoice` reaches terminal `Cancelled` status, non-administrative edits to line totals or financial amounts are blocked (Cancelled invoices cannot become collectible). Non-draft invoices cannot be deleted individually; they are only removable during full account deletion (`!existsAfter(/users/{uid})`).
7. `ownerId` and `createdAt` are immutable after document creation across all collections.
8. All `createdAt` and `updatedAt` timestamps must equal `request.time`.

## The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Cross-Tenant Read**: User B attempts `get` on `/clients/client_user_a`.
2. **Blanket List Query**: User B calls `list` on `/invoices` without filtering `ownerId == UserB.uid`.
3. **Identity Spoofing on Create**: User A creates `/clients/c1` with `ownerId: "user_b"`.
4. **Shadow Ghost Field Injection**: User A creates `/invoices/inv1` including an undeclared field `isVerified: true`.
5. **ID Poisoning**: User A writes to `/clients/../../../etc/passwd` or a 300-character invalid ID.
6. **Orphaned Project**: User A creates `/projects/p1` referencing non-existent `clientId: "missing"`.
7. **Cross-Tenant Parent Reference**: User A creates `/invoices/inv1` referencing `clientId` owned by User B.
8. **Subcollection Master Gate Bypass**: User B attempts to add an item under `/invoices/inv_user_a/items/item1`.
9. **Immutable Ownership Mutation**: User A updates `/clients/c1` changing `ownerId` to `"user_b"`.
10. **Client Timestamp Forgery**: User A creates `/payments/pay1` with backdated `createdAt` instead of `serverTimestamp()`.
11. **Negative/Zero Payment Injection**: User A creates `/payments/pay1` with `amount: -500`.
12. **Terminal State Mutation**: User A updates an already `Cancelled` invoice back to `Paid` or changes `grandTotal`.
