# Afro-Lancers.com — Work. Hire. Grow.

Afro-Lancers.com is an international AI-powered freelancing marketplace connecting verified African and global freelancers with clients and businesses across project work, fixed-tier service packages, and AI-assisted talent matching.

---

## Architecture & Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, React Router DOM, Lucide Icons, `jsPDF` (PDF receipts/invoices & CSV ledger exports).
- **Backend Server**: Express (`server.ts`) running on port `3000` with Vite middleware in development and static asset serving in production.
- **Database & Auth**: Firebase Authentication (Google Sign-In) & Cloud Firestore (`firebase-applet-config.json`), protected by hardened field-level and RBAC rules (`firestore.rules`).
- **AI Workflows**: `@google/genai` server-side endpoints (`src/server/aiRoutes.ts`) using `gemini-4-hydrogen` (and admin-selectable `gemini-3.5-flash-lite`) with `GEMINI_API_KEY` kept strictly server-side.
- **Payment Gateways**: Server-side AES-256-GCM encrypted credential vault & initiation/verification endpoints (`src/server/paymentRoutes.ts`) supporting Stripe, PayPal, and Paynow across 9 currencies (`USD`, `ZAR`, `GBP`, `EUR`, `BWP`, `ZMW`, `KES`, `NGN`, `GHS`).

---

## Environment Variables

Configure secrets via `.env` or your hosting runtime (see `.env.example`):

- `GEMINI_API_KEY` — Server-side Gemini API key for the 16 AI marketplace workflows.
- `APP_URL` — Public HTTPS URL used for payment callbacks and canonical sitemap URLs.
- Optional payment gateway defaults (can also be configured securely by the administrator in **Admin -> Payments & Ledger**):
  - `STRIPE_PUBLISHABLE_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`
  - `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID`
  - `PAYNOW_INTEGRATION_ID`, `PAYNOW_INTEGRATION_KEY`

---

## Bootstrapped Administrator Account

- **Super Admin Email**: `zimmaidscentre@gmail.com`
- Sign in via `/auth` using Google Sign-In with `zimmaidscentre@gmail.com` (`email_verified == true`) to unlock `/admin`.
- From `/admin`, you can:
  - Assign additional sub-admin moderators (`/admins/{uid}`).
  - Sync all 20+ marketplace categories into Firestore (`Categories & Moderation`).
  - Configure commissions, client fees, featured promotion prices, subscription plans, coupons, and sponsored ads (`Monetisation & Ads`).
  - Save and test **Stripe**, **PayPal**, and **Paynow** merchant keys (`Payments & Ledger`).
  - Manage AI models, per-user/global daily quotas, and feature toggles (`AI Controls`).
  - Update homepage CMS content, publish SEO blog posts, and review support tickets & security events (`CMS, Blog & Security`).

---

## Local Verification & Build Commands

```bash
npm install
npx eslint firestore.rules
npm run lint
npm run build
```

Production start:

```bash
npm start
```

---

## Backup & Disaster Recovery Checklist

1. **Firestore Exports**: Schedule daily automated Cloud Firestore exports to a separate regional GCS bucket (`gcloud firestore export`).
2. **Rules & Blueprint Version Control**: Keep `firestore.rules` and `firebase-blueprint.json` under source control and lint with `npx eslint firestore.rules` before every deployment.
3. **Payment Ledger Reconciliation**: Reconcile `/transactions` (`status: 'verified'`) against Stripe/PayPal/Paynow dashboard settlements and webhook logs before releasing payout withdrawals.
4. **Incident & Dispute Response**: Review `/securityEvents` and `/disputes` queues daily from `/admin`.

---

## System Verification Status

| Component | Status | Notes |
| --- | --- | --- |
| Firebase Auth & Firestore Provisioning | Verified | Provisioned (`firebase-applet-config.json`) |
| Firestore Security Rules & ESLint | Verified | Hardened RBAC + deployed rules (`npx eslint firestore.rules` clean) |
| Server-Side AI Endpoints (16 tools) | Implemented | `@google/genai` server proxy; requires runtime `GEMINI_API_KEY` |
| Payment Gateways (Stripe / PayPal / Paynow) | Implemented | Encrypted server vault + idempotency + verification; requires merchant keys in Admin |
| PDF Invoices & CSV Ledger Exports | Implemented | Client-side `jsPDF` receipts & CSV download |
| SEO (`/sitemap.xml`, `/robots.txt`, JSON-LD) | Implemented | Dynamic canonical metadata & structured schema |
