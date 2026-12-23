# Invoi Gen — Unified Design System

## 1. Phase 1 Audit Summary

A full audit of the existing application (Landing, Authentication, Entry Choice, Dashboard, Invoices, Create/Edit Invoice, Clients, Payments, Receipts, Reports, UPI QR Generator & Card, Templates & Details, Settings, Dialogs, Drawers, and Mobile layouts) identified the following visual and UX inconsistencies:

- **Competing color identities**: The previous styling mixed royal-blue gradients (`#1746B5 → #2563EB → #60A5FA`), a dark capsule top navigation bar (`#17191D`), and an oversized bright-blue invoice detail card, creating visual noise rather than a calm banking-grade hierarchy.
- **Excessive card & gradient usage**: Gradients were applied to nearly every primary CTA, nav tab, detail card, and logo badge instead of reserving charcoal surfaces for high-value financial summaries.
- **Inconsistent component geometry**: Corner radii mixed `10px`, `12px`, `14px`, `18px`, `20px`, `22px`, and full pills across adjacent panels and buttons.
- **Shell & hierarchy mismatch**: The floating top capsule bar constrained primary/secondary navigation space (`Transactions` tucked inside the profile menu) and pushed the Dashboard financial summary below a secondary dark workspace box.
- **Static financial numbers**: `AnimatedNumber` in `MotionPrimitives.tsx` returned static formatted text without smooth count transitions.
- **Single-layout UPI QR templates**: All four existing presets shared the same centered layout, differing only by hex colors. There was no dedicated visual template selector or automatic save/restore of the user's last-used QR settings.

## 2. Visual Identity & Core Principles

A calm, modern financial management product built around:
- Soft off-white ambient canvas (`#F7F8FA`) with barely visible diffused upper-corner blue (`#E8EDF7`) and lavender (`#F0EDF8`) lighting.
- Clean white working surfaces (`#FFFFFF`) and cool-grey secondary surfaces (`#E8EDF3`).
- Muted solid blue interactive accents (`#4869B2` / hover `#3B5999` / soft `#EAF0FC`).
- Selective charcoal gradient surfaces (`linear-gradient(135deg, #292D35 0%, #20242C 55%, #303641 100%)`).
- Precise typography (`Inter Tight` display headings, `Inter` body & tabular figures).
- Minimal shadows reserved for overlays, menus, dialogs, and drawers.

## 3. Color Tokens

### Light Theme (Primary)
| Purpose | Token | Value |
|---|---|---|
| App background | `--bg` | `#F7F8FA` |
| Main surface | `--card` | `#FFFFFF` |
| Secondary surface | `--c2` | `#E8EDF3` |
| Ambient blue | `--ambient-blue` | `#E8EDF7` |
| Ambient lavender | `--ambient-lavender` | `#F0EDF8` |
| Primary text | `--ink` | `#182235` |
| Secondary text | `--mute` | `#667085` |
| Primary accent | `--pri` | `#4869B2` |
| Accent hover | `--pri-h` | `#3B5999` |
| Soft accent | `--pri-soft` | `#EAF0FC` |
| Border | `--line` | `#E1E5EC` |
| Primary charcoal | `--charcoal` | `#292D35` |
| Deep charcoal | `--navy` | `#20242C` |
| Secondary dark grey | `--graphite` | `#303641` |
| Dark border | `--dark-line` | `#3A414D` |
| Light text (on dark) | `--dark-ink` | `#F4F6FA` |
| Muted light text (on dark) | `--dark-mute` | `#B4BDCA` |

### Semantic Status Colors
| Meaning | Light Text / Accent | Usage |
|---|---|---|
| Successful / Paid | `#157347` (bg `#E9F5EE`) | Paid invoices, received payments |
| Pending / Partial | `#B45309` (bg `#FEF3E2`) | Partially paid, pending, expiring |
| Overdue / Failed / Destructive | `#B91C1C` (bg `#FDECEC`) | Overdue, declined, refunds, delete/cancel |
| Informational / Sent | `#3B5999` (bg `#EAF0FC`) | Sent, viewed, invoice indicators |

Status is always paired with clear text labels — never color alone.

### Selective Charcoal Gradient
```css
background: linear-gradient(135deg, #292D35 0%, #20242C 55%, #303641 100%);
```
Reserved strictly for:
1. Dashboard primary financial overview strip.
2. Payments primary Total Received summary anchor.
3. Selected summary anchor in Reports.
4. Charcoal Signature UPI QR card (with QR code placed on an isolated high-contrast white plate).

## 4. Typography & Geometry

- **Display / Headings**: `Inter Tight` (weights 500–600, tight negative tracking `-0.02em`).
- **Body / UI**: `Inter` (14px base, 1.5 line height).
- **Financial Figures**: `Inter` with `font-variant-numeric: tabular-nums` (`.font-inter-num` / `.tabular-nums`).
- **Spacing scale**: 8px grid (compact 12px/16px internal spacing, 24px section gaps).
- **Radii**:
  - Main surfaces / cards / overview panels: `16px`
  - Secondary nested panels / tiles / drawers: `12px`
  - Buttons, inputs, selects, filters: `8px`
  - Status badges: compact rounded pills (`9999px`)

## 5. App Shell & Dashboard Architecture

- **Left-Sidebar Shell (`WorkspaceShell.tsx`)**:
  - Brand mark (`#4869B2` solid badge) + `Invoi Gen`.
  - Primary navigation: `Dashboard`, `Invoices`, `Clients`, `Payments`, `Reports`.
  - Secondary navigation: `Transactions`, `Templates & Details`, `Settings`.
  - Single muted-blue active indicator (`#EAF0FC` / `#4869B2`).
  - Account / demo badge + sign-out footer.
  - Responsive mobile slide-over drawer.
  - Compact top utility bar with global search (`⌘K`), theme toggle, and notifications.
- **Dashboard Reading Order (`DashboardView.tsx`)**:
  1. Compact header with greeting, date filter, currency switcher (when multi-currency), and single `Create invoice` CTA.
  2. Unified charcoal-gradient financial overview displaying Collected revenue (primary emphasis + `AnimatedNumber`), Outstanding balance, and Overdue balance separated by subtle dividers.
  3. Actionable invoice workspace directly below: clean table with subtle muted-blue selected row highlight and an aligned **neutral** side detail panel (View/PDF, Edit, Record Payment, Cancel with confirm dialog). Responsive slide-over drawer on mobile/tablet.
  4. One dominant muted-blue revenue trend area chart + one supporting invoice status donut chart. Detailed ageing breakdown and activity heatmap remain in Reports.

## 6. Motion & Animated Financial Figures

- **`AnimatedNumber`** (`src/components/ui/MotionPrimitives.tsx`):
  - Uses `requestAnimationFrame` with cubic ease-out (`600–900ms`, default `720ms`).
  - Interpolates smoothly from the previous numeric value to the new target value (e.g., on filter or currency switch).
  - Preserves exact currency formatting throughout the transition.
  - Respects `prefers-reduced-motion: reduce` (renders target immediately).
  - Never restarts when the target value is unchanged.

## 7. Three Distinct UPI QR Templates & Persistent Preferences

### Truly Distinct Layouts (`UpiQrPaymentCard.tsx` & `renderUpiQrCardPngBlob()`)
1. **Minimal Premium (`minimal-premium`)**: Clean editorial white card with hairline top accent rule, left-aligned merchant identity paired with amount badge, generous unboxed quiet zone, structured hairline instruction strip, and calm bottom UPI bar.
2. **Vibrant Modern (`vibrant-modern`)**: Bold asymmetric `#4869B2` muted-blue header banner carrying business identity and high-visibility INR amount, crisp floating white QR stage with subtle framed corners, horizontal metadata row, and tinted pill-style compatible app footer.
3. **Charcoal Signature (`charcoal-signature`)**: Executive dark charcoal gradient (`#292D35 → #20242C → #303641`) card with crisp metallic typography, prominent light-text amount block, and an isolated high-contrast white QR plate (never placing QR modules directly on a dark gradient), plus dark-bordered footer instructions.

### Persistent Last-Used Settings & Account Safety
- **Firestore Wire Compatibility**: The existing deployed `firestore.rules` validates 20 exact keys inside `application_settings/{userId}.upiQrDesign` and `presetId` in `['minimal-white', 'premium-dark', 'modern-business', 'brand-custom']`. The client maps the 3 canonical UI template IDs bidirectionally (`minimal-premium ↔ minimal-white`, `vibrant-modern ↔ modern-business`, `charcoal-signature ↔ premium-dark`) so live cloud persistence works cleanly without weakening rules or failing on undeployed rules.
- **Account-Isolated Local Fallback**: Keyed strictly by `invogen:upi-qr-prefs:${uid || 'sandbox'}` to store `lastUsedAt`, `rememberCustomAmount`, and optional `lastCustomAmount` so accounts and demo mode never leak settings into each other.
- **Auto-Save & Restore**: Valid configs are saved automatically on successful QR generation (never on incomplete/invalid inputs or raw keystrokes) and on explicit `Save Design as Default`. Reopening displays a subtle `"Using your last saved settings"` banner.
- **Payment Amount Protection**: New standalone QRs open with an empty amount field by default (unless the user explicitly enables `"Remember amount for new standalone QRs"`). Invoice-linked QRs always populate the invoice's exact remaining balance.

## 8. Implementation Verification Strategy

- `npx tsc --noEmit` — zero TypeScript errors.
- `npx eslint firestore.rules` — clean security rules validation.
- `npx tsx --test src/lib/*.test.ts` — unit tests covering finance, CSV, ownership, and new UPI template/persistence helpers.
- `compile_applet` + `lint_applet` — full production build and lint verification.
- Manual checklist documented honestly where live Firebase Emulator (Java absent in container) or real mobile camera UPI scan verification requires the user's environment.
