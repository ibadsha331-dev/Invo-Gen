# INVO GEN — Firebase Production Setup & Deployment Guide

INVO GEN runs on **Firebase Authentication** (Google Sign-In and Email/Password) and **Cloud Firestore**:
- **Firebase Project ID**: `invogen-app`
- **Named Firestore Database ID**: `ai-studio-4cab961d-7040-474a-9f3e-8345f3b859a2`

Both Google AI Studio Preview and the published application connect to the same project and named database declared in `firebase-applet-config.json`.

## 1. Configuration Files

- `firebase-applet-config.json` — Client SDK configuration (including explicit `firestoreDatabaseId`).
- `firebase.json` — Firebase CLI deployment config targeting the named Firestore database (`ai-studio-4cab961d-7040-474a-9f3e-8345f3b859a2`).
- `.firebaserc` — Default CLI project alias (`invogen-app`).
- `firestore.rules` — Firestore security rules (must be explicitly deployed; local edits do **not** alter live rules automatically).
- `firestore.indexes.json` — Composite indexes and `items` collection-group `ownerId` field override.

Do **not** embed Firebase Admin SDK service account credentials or secrets in frontend code or `VITE_*` environment variables.

## 2. Authentication Setup (Firebase Console)

In **Firebase Console → Authentication → Sign-in method**:
1. Enable **Google** provider.
2. Enable **Email/Password** provider (if email sign-up/sign-in is used).
3. Under **Authentication → Settings → Authorized domains**, ensure all runtime domains are allowlisted:
   - `localhost`
   - AI Studio Preview host (`ais-dev-*.run.app` / preview iframe host)
   - Published / Shared app host (`ais-pre-*.run.app` or custom domain)

## 3. Rules & Indexes Validation (Local)

```bash
npx eslint firestore.rules
firebase deploy --only firestore:rules,firestore:indexes --project invogen-app --dry-run
```

> Note: Creating `firebase.json` does **not** deploy rules or indexes. Live rules and indexes in Firebase Console may differ from local files until deployed.

## 4. Production Deployment (Requires Explicit Approval)

Before deploying to `invogen-app` / `ai-studio-4cab961d-7040-474a-9f3e-8345f3b859a2`:
1. Confirm active project (`invogen-app`) and named database (`ai-studio-4cab961d-7040-474a-9f3e-8345f3b859a2`).
2. Back up the current live Firestore rules (copy from Firebase Console → Firestore → Rules → Release history) and export database data.
3. Review local `firestore.rules` and `firestore.indexes.json` diffs.
4. Deploy explicitly:
```bash
firebase deploy --only firestore:rules,firestore:indexes --project invogen-app
```
5. Verify in **Firebase Console → Firestore → Databases → `ai-studio-4cab961d-7040-474a-9f3e-8345f3b859a2` → Rules & Indexes** that the new release is active.

### Rollback
- **Rules**: Restore the previous release directly in Firebase Console → Firestore → Rules → History (or redeploy the backed-up `firestore.rules`).
- **Data**: Import the pre-deployment export snapshot if any migration was executed.

## 5. Build & Verification

```bash
npx tsx --test src/lib/*.test.ts
npm run lint
npm run build
```

## 6. Note on `upi_payment_requests` Ownership Field

`upi_payment_requests` currently uses `userId` (instead of `ownerId`) to match existing documents and client queries. Do **not** blindly rename `userId` to `ownerId` in production. A safe dual-read/migration plan is documented in `REPAIR_PLAN.md`.
