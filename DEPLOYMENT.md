# INVO GEN — Supabase Production Setup & Migration Guide

The frontend and migration tooling for INVO GEN have been migrated to Supabase Auth, PostgreSQL, Storage, and Realtime while keeping Firebase available as an inactive backup until live verification is completed.

## 1. Apply Database Migrations in Supabase

Open your Supabase Dashboard (`https://supabase.com/dashboard/project/ajfeebiijdppcnqskanv`) → **SQL Editor**, and run these files in order:

1. `supabase/migrations/0001_initial_schema.sql` (tables, owner-scoped composite foreign keys, triggers, RLS policies)
2. `supabase/migrations/0002_rpc_and_storage.sql` (financial integrity checks, atomic RPCs, account deletion RPC, private `workspace-assets` storage bucket & RLS policies)

## 2. Configure Supabase Authentication

In Supabase Dashboard → **Authentication**:

1. **URL Configuration → Redirect URLs**: Add all preview and production URLs:
   - `http://localhost:3000`
   - `https://ais-dev-q5rhi74snlelgfulup6vmp-766465246441.asia-southeast1.run.app`
   - `https://ais-pre-q5rhi74snlelgfulup6vmp-766465246441.asia-southeast1.run.app`
2. **Providers → Email**: Enabled (if instant login without email confirmation is preferred during testing, toggle **Confirm email** off; otherwise users receive a verification link and see a confirmation prompt in the UI).
3. **Providers → Google** (optional if using "Continue with Google"): Enable Google and configure your Google OAuth Client ID and Client Secret with Supabase's callback URL (`https://ajfeebiijdppcnqskanv.supabase.co/auth/v1/callback`).

## 3. Migrate Existing Firebase Users & Data (Non-Destructive)

Firebase source data is never deleted or modified. Choose either path after applying the SQL migrations:

### Option A: Bulk CLI Migration (Recommended for existing multi-user Firebase projects)
Set temporary shell env vars (never commit or prefix with `VITE_`):
- `VITE_SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `FIREBASE_SERVICE_ACCOUNT_JSON`
- `FIREBASE_DATABASE_ID` (defaults to `ai-studio-4cab961d-7040-474a-9f3e-8345f3b859a2`)

Run:
```bash
npx tsx scripts/migrate-firebase-to-supabase.ts
```

### Option B: Per-User In-App Migration
Sign in to INVO GEN with Supabase, open **Settings → Account & Data**, and click **Migrate from Firebase Backup** (or **Import JSON Backup** if restoring a downloaded JSON export).

## 4. Environment Variables & Production Build

For production hosting (Vite SPA), configure:
- `VITE_SUPABASE_URL=https://ajfeebiijdppcnqskanv.supabase.co`
- `VITE_SUPABASE_PUBLISHABLE_KEY=<your publishable key>`

Do **not** expose `SUPABASE_SERVICE_ROLE_KEY` or `FIREBASE_SERVICE_ACCOUNT_JSON` in client environment variables.

Build command:
```bash
npm run build
```
Serve the static `dist/` directory on any static host or Cloud Run container (`npm run preview`).

## 5. Final Cleanup (After Live Supabase Verification Only)

Once you have verified live Supabase sign-in, CRUD, PDF downloads, storage uploads, and two-user isolation:
1. Delete `src/lib/firebase.ts`, `src/lib/firebaseMigration.ts`, and `firebase-applet-config.json` / `firestore.rules` / `firebase.json` (only after removing the UI button in `SettingsView.tsx`).
2. Run `npm uninstall firebase @firebase/eslint-plugin-security-rules`.
