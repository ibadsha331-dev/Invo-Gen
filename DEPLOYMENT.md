# INVO GEN — Firebase Production Setup & Deployment Guide

INVO GEN runs on **Firebase Authentication** (Google Sign-In) and **Cloud Firestore** (named database `ai-studio-4cab961d-7040-474a-9f3e-8345f3b859a2` configured in `firebase-applet-config.json`), with strict zero-trust Firestore Security Rules (`firestore.rules`) and composite/collection-group indexes (`firestore.indexes.json`).

## 1. Firebase Project Configuration

Client Firebase configuration lives in `firebase-applet-config.json`:
- **Project ID**: `invogen-app`
- **Firestore Database ID**: `ai-studio-4cab961d-7040-474a-9f3e-8345f3b859a2`

Do **not** embed Firebase Admin SDK service account credentials or secrets in frontend code or `VITE_*` environment variables.

## 2. Authentication Setup

In **Firebase Console → Authentication → Sign-in method**:
1. Ensure **Google** provider is enabled.
2. Under **Authentication → Settings → Authorized domains**, verify your localhost and deployed hosting/Cloud Run domains are listed.

## 3. Security Rules & Indexes Deployment

Validate Firestore security rules locally:
```bash
npx eslint firestore.rules
```

Deploy rules and indexes to your named Firestore database via Firebase CLI:
```bash
firebase deploy --only firestore:rules,firestore:indexes
```

## 4. Client Image Assets

Business logos and static UPI QR images are validated and compressed client-side in `src/lib/storage.ts` (PNG/JPEG/WebP under 5 MB raw input, compressed below 185 KB `data:image/*` strings) and persisted safely inside owner-scoped Firestore documents under Firestore's 200 KB field rules.

## 5. Build & Verification

Run unit tests, type-check, and production build:
```bash
npx tsx --test src/lib/finance.test.ts src/lib/firestoreDb.test.ts
npm run lint
npm run build
```

Serve the built `dist/` bundle on Firebase Hosting, Cloud Run, or any static host (`npm run preview`).
