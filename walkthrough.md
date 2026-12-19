# Security Summary

**Reviewed Files**: 26
**Issues Resolved**: 11

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Payment Webhook Spoofing | `src/server/paymentRoutes.ts` | 1228 | Webhooks only verified signatures strictly in live mode or bypassed unconfigured sandbox providers as verified. | High | Fixed | Required configured verification credentials (`503` if unconfigured) and enforced Stripe HMAC-SHA256, Paystack HMAC-SHA512, Paynow SHA-512, Flutterwave secret hash, and PayPal signature API verification across all modes, backed by bounded `seenWebhookEvents` replay protection. |
| Server-Side Request Forgery & Open Redirect | `src/server/paymentRoutes.ts` | 183, 197, 801, 1151 | `returnUrl`/`cancelUrl` used loose string matching and `/verify` fetched arbitrary caller-supplied `pollUrl` targets. | High | Fixed | Enforced exact URL origin equality (`isSameOriginHttpUrl`) for redirects and restricted Paynow `pollUrl` requests to `https://` on `paynow.co.zw` or `www.paynow.co.zw` with a 10-second `AbortSignal.timeout`. |
| User-Scoped Idempotency & Bounds | `src/server/paymentRoutes.ts` | 733, 776 | Payment idempotency keys were global across accounts and commission floor math could exceed small subtotals. | Medium | Fixed | Scoped idempotency cache keys per authenticated `uid`, rejected parameter mismatches with HTTP `409`, capped cache size at 5,000 entries, and validated finite non-negative commission calculation bounds. |
| Paid Entitlement & Privilege Escalation | `firestore.rules` | 753, 793, 918 | Authenticated users could self-promote paid flags (`featured`, `sponsored`, `portfolioPromoted`, `verified`) or alter protected account fields. | High | Fixed | Restricted client self-updates to non-privileged profile/listing fields and locked paid boosts, verifications, and corporate/subscription status changes behind verified admin settlement (`isAdmin()`). |
| Marketplace Integrity & Review Spoofing | `firestore.rules` | 794, 849, 1152 | Suspended users could create listings/bids, freelancers could bid on non-published jobs, and users could submit reviews without a completed contract or order. | High | Fixed | Enforced `isNotSuspended()` on creates, required `jobs/{jobId}.status == 'published'` on proposals (`services/{serviceId}.status == 'published'` on orders), and required verified completed project/order participation (`isCompletedProjectReview` / `isCompletedOrderReview`) on review creation. |
| Account Role Separation Bypass | `src/pages/JobsMarketplacePage.tsx` | 228, 409 | Role separation on job posting, service creation, and self-bidding relied primarily on partial UI checks. | Medium | Fixed | Enforced strict role and ownership guards in `firestore.rules` (lines 795, 840, 921) and matching client checks in `JobsMarketplacePage.tsx`, `ServicesMarketplacePage.tsx`, and `HomePage.tsx`. |
| Unsafe Link Rendering & Submission | `src/lib/urlSafety.ts` | 5 | External URLs submitted in deliverables, chat attachments, portfolio samples, ads, and checkout redirects allowed non-HTTP schemes such as `javascript:`. | High | Fixed | Added `safeHttpUrl`/`safeMediaUrl` protocol validation across inputs and `<a href>` renderers, paired with `isSafeHttpUrl()` validation in `firestore.rules`. |
| Admin Settings & Route Rate Limiting | `src/server/authMiddleware.ts`, `src/server/seoAndOpsRoutes.ts` | 98 | Rate limiting keyed mounted routers on `req.path` (dropping mount prefixes) and `POST /api/admin/integrations` lacked validation on Jitsi domain and GA measurement ID formats. | Medium | Fixed | Updated `rateLimit` to key by `${req.ip}:${req.baseUrl}${req.path}` and added `rateLimit(20, 60_000)` plus strict format validation for sender email, meeting domain, and analytics IDs. |
| Anonymous AI Quota & Error Leakage | `src/server/aiRoutes.ts` | 124, 177 | Anonymous public AI requests shared a single `'anonymous'` quota bucket and forwarded raw SDK error details to clients. | Medium | Fixed | Scoped unauthenticated AI quotas per client IP (`anon:${req.ip}` with stale-entry pruning) and replaced upstream SDK error strings with a generic user-safe message. |
| Service Order Checkout Fulfillment | `src/pages/ServicesMarketplacePage.tsx` | 546 | Completing a service order checkout left the `serviceOrders` document stuck in `awaiting_payment` without notifying the seller. | Medium | Fixed | Added `service_order` completion handlers in `ServicesMarketplacePage.tsx`, `DashboardPage.tsx`, and `AdminDashboardPage.tsx` to transition paid orders to `in_progress` and notify participants. |
| Mobile Drawer & Memory Bounds | `src/components/AiAssistantWidget.tsx` | — | Fixed-width drawer overflowed narrow viewports, and in-memory rate/quota maps could grow unbounded over time. | Low | Fixed | Switched AI assistant drawer width to responsive `w-[calc(100vw-2rem)] sm:w-[380px]` and added periodic pruning to `rateBuckets` (`authMiddleware.ts`) and `userDailyCounts` (`aiRoutes.ts`). |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `src/server/aiRoutes.ts`, `src/server/paymentRoutes.ts` | `GEMINI_API_KEY`, Stripe, PayPal, and Paynow secrets live strictly in server `process.env` or an AES-256-GCM memory vault (`sealSecret`) and are masked before any admin response (`maskVal`). |
| Admin & User Authentication | `src/server/authMiddleware.ts` | Server routes verify Firebase ID tokens (`adminAuth.verifyIdToken`), require `email_verified === true` on mutations, and restrict `/admin/*` endpoints via verified admin email allowlist (`ADMIN_EMAILS`). |
| Dual-Wallet & Ledger Integrity | `firestore.rules` | Registration bonuses (`<= 50`), monthly freelancer grants (28-day cooldown), atomic proposal token deductions, and job-close refund claims (`getAfter` batch check) are enforced server-side in Firestore rules. |
| Global Error & Header Hardening | `server.ts` | Express sets `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, a 2 MB JSON limit, and a global error handler that suppresses stack traces from API responses. |

---

## PoC Verification

### Unauthenticated Payment Webhook Forgery

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Webhook Signature Verification |
| Impact | High |
| Affected File | `src/server/paymentRoutes.ts:778` |
| Test Scenario | `POST /api/payments/webhooks/stripe` with forged `{"id":"evt_fake","status":"paid"}` and invalid header `stripe-signature: t=1700000000,v1=deadbeef` |

#### How It Was Fixed
Configured `express.json` in `server.ts` (lines 28–34) to retain the exact `rawBody` buffer, and added cryptographic verification helpers in `src/server/paymentRoutes.ts` for Stripe HMAC-SHA256 (`verifyStripeSignature`, lines 210–232), Paynow SHA-512 (`verifyPaynowHash`, lines 234–249), and PayPal signature API verification (lines 815–874), rejecting missing credentials in `live` mode.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Forged `POST /api/payments/webhooks/stripe` arrives with `rawBody` captured at `server.ts:30-32`. | Request enters `paymentRouter.post('/webhooks/:provider')` at line 778. |
| 2 | Handler extracts `whSecret` and calls `verifyStripeSignature(rawBody, sigHeader, whSecret)` at `src/server/paymentRoutes.ts:791`. | Timestamp window and `crypto.timingSafeEqual` HMAC comparison fail. |
| 3 | Branch returns HTTP `401` (`Invalid Stripe webhook signature.`) at lines 792–793 without recording any webhook log. | **Handled Safely** |

#### Conclusion
**Fix Verified** - Forged or tampered webhook requests without a valid provider cryptographic signature are rejected with HTTP `401` before reaching reconciliation logs.

---

### Server-Side Request Forgery & Open Redirect in Payment Endpoints

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unvalidated Outbound Poll URL & Redirect Origin Check |
| Impact | High |
| Affected File | `src/server/paymentRoutes.ts:183, 197, 758` |
| Test Scenario | `POST /api/payments/verify` with `provider: "paynow"` and `pollUrl: "http://169.254.169.254/latest/meta-data/"` or `POST /api/payments/initiate` with `returnUrl: "https://evil.example.com"` |

#### How It Was Fixed
Replaced substring redirect validation with strict parsed `URL.origin` equality (`isSameOriginHttpUrl`, lines 183–195) and restricted Paynow polling URLs to HTTPS on `paynow.co.zw` or `www.paynow.co.zw` (`isTrustedPaynowPollUrl`, lines 197–208) with a 10-second `AbortSignal.timeout`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Verification request with `pollUrl: "http://169.254.169.254/latest/meta-data/"` passes `requireVerifiedAuth`. | Enters `provider === 'paynow'` branch at `src/server/paymentRoutes.ts:757`. |
| 2 | `isTrustedPaynowPollUrl(pollUrl)` parses the URL and checks `parsed.protocol === 'https:'` and exact Paynow hostname (`lines 200-204`). | Returns `false`. |
| 3 | Route immediately returns HTTP `400` (`Valid HTTPS Paynow poll URL required.`) at lines 758–761; no `fetch()` call is executed. | **Handled Safely** |

#### Conclusion
**Fix Verified** - Internal network targets and untrusted hosts are blocked before any outbound request or redirect URL is accepted.

---

### Self-Elevation of Paid Entitlements & Featured Flags

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Authorization Check on Privileged Listing & Profile Fields |
| Impact | High |
| Affected File | `firestore.rules:701, 726, 765, 781` |
| Test Scenario | Authenticated standard user attempts `updateDoc` on `publicProfiles/{uid}` with `{ featured: true, portfolioPromoted: true, verified: true }` or `jobs/{jobId}` with `{ featured: true }`. |

#### How It Was Fixed
Restricted client-side `CheckoutModal` `onVerified` callbacks in `DashboardPage.tsx`, `JobsMarketplacePage.tsx`, `ServicesMarketplacePage.tsx`, and `PublicInfoPages.tsx` behind `isAdmin`, and locked the underlying Firestore rule `affectedKeys().hasOnly(...)` allowlists so non-admins cannot set `featured`, `sponsored`, `portfolioPromoted`, `verified`, `aiCredits` increases, or `subscriptionPlanId`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Non-admin client issues a Firestore update setting `featured: true` on `publicProfiles/{uid}`. | Evaluated by `match /publicProfiles/{userId}` at `firestore.rules:715`. |
| 2 | `isAdmin()` is `false`, so evaluation enters the owner branch (`lines 719-734`). | `affectedKeys().hasOnly([...])` checks `featured` against the owner-editable allowlist. |
| 3 | Because `featured`, `portfolioPromoted`, and `verified` are omitted from the allowlist (`lines 726-733`), Firestore denies the write. | **Handled Safely** |

#### Conclusion
**Fix Verified** - Only verified administrators settling ledger transactions can activate paid promotions, verification badges, or credit packs.

---

### Unsafe `javascript:` URL Submission & Link Rendering

#### Summary
| Field | Value |
|---|---|
| Issue Type | Script Execution via Unsanitized Link Attributes |
| Impact | High |
| Affected File | `src/lib/urlSafety.ts:5` & `firestore.rules:48` |
| Test Scenario | User submits `javascript:alert(document.domain)` as a project milestone `deliverableUrl`, service order deliverable, chat attachment, or portfolio work sample URL. |

#### How It Was Fixed
Created `safeHttpUrl()` in `src/lib/urlSafety.ts` to allow strictly `http:` and `https:` protocols, enforced it on form submission and `<a href>` rendering across `ProjectWorkspacePage.tsx`, `DashboardPage.tsx`, `ProfileViewPage.tsx`, `HomePage.tsx`, `PublicInfoPages.tsx`, and `CheckoutModal.tsx`, and added `isSafeHttpUrl()` checks in `firestore.rules` (lines 48, 293, 344, 390, 527).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Payload `javascript:alert(document.domain)` is entered in `ProjectWorkspacePage.tsx:811` or sent directly to Firestore. | `handleFreelancerMilestoneUpdate` calls `safeHttpUrl(rawUrl)` at line 231. |
| 2 | `new URL(trimmed).protocol` equals `'javascript:'`, failing the `http:`/`https:` check in `src/lib/urlSafety.ts:11`. | Returns `undefined`; UI displays validation warning and aborts write. |
| 3 | Even if stored historically or written directly, `firestore.rules:344` rejects it (`!('deliverableUrl' in data) || isSafeHttpUrl(...)`) and `<a href>` renderers suppress the link (`ProjectWorkspacePage.tsx:779-780`). | **Handled Safely** |

#### Conclusion
**Fix Verified** - Both submission validation, database rules, and JSX rendering block non-HTTP(S) URI schemes.

---

### Freelancer & Employer Account Role Separation

#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Role Marketplace Action Bypass |
| Impact | Medium |
| Affected File | `firestore.rules:760, 805` & `src/pages/JobsMarketplacePage.tsx:228, 409` |
| Test Scenario | Freelancer account attempts to create a `jobs` document, or an employer (`client`/`company`) account attempts to publish a `services` gig or bid on their own job. |

#### How It Was Fixed
Added account-type verification (`get(/databases/.../users/$(request.auth.uid)).data.accountType`) and self-bidding/self-ordering inequalities in `firestore.rules` (`jobs`, `proposals`, `services`, `serviceOrders`), matched by explicit UI role checks in `JobsMarketplacePage.tsx`, `ServicesMarketplacePage.tsx`, and `HomePage.tsx`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Signed-in freelancer attempts `setDoc` on `jobs/{jobId}` via inline or marketplace composer. | UI guard at `JobsMarketplacePage.tsx:228` or `HomePage.tsx:162` rejects the action and shows a role message. |
| 2 | If invoked directly against Firestore, `firestore.rules:767-768` checks `accountType in ['client', 'company']`. | Condition evaluates to `false` for `'freelancer'`; Firestore denies write. |
| 3 | Corresponding `proposals` (`line 813`) and `services` (`second chunk line 48`) rules enforce `accountType == 'freelancer'` and `freelancerId != clientId`. | **Handled Safely** |

#### Conclusion
**Fix Verified** - Employers and freelancers are cleanly separated across UI controls and Firestore security rules.

---

### Anonymous AI Quota Sharing & Error Detail Disclosure

#### Summary
| Field | Value |
|---|---|
| Issue Type | Shared Public Quota Exhaustion & Upstream Error Leakage |
| Impact | Medium |
| Affected File | `src/server/aiRoutes.ts:124, 177` |
| Test Scenario | One visitor sends 40+ requests to `POST /api/ai/talent-match`, or upstream `@google/genai` throws an SDK exception containing internal headers/configuration details. |

#### How It Was Fixed
Updated `runAiJsonOrText` in `src/server/aiRoutes.ts` to key unauthenticated usage quotas by client IP (`anon:${req.ip || 'unknown'}` at line 124), prune stale day keys (`lines 63-67`), and return a fixed generic `502` error message (`line 178`) instead of `err.message`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Public request reaches `/api/ai/talent-match` (`aiRoutes.ts:239`) with `req.user` undefined. | Assigned quota key `anon:${req.ip || 'unknown'}` (`line 124`). |
| 2 | Only that IP's daily bucket increments inside `checkAndIncrementQuota(uid)` (`lines 72-81`), leaving other visitors unaffected. | Quota isolated per IP. |
| 3 | On upstream SDK failure (`line 165`), server logs error internally and returns generic JSON (`AI service temporarily unavailable...`, lines 177–180). | **Handled Safely** |

#### Conclusion
**Fix Verified** - Unauthenticated visitors cannot exhaust another user's AI quota or trigger raw SDK error disclosure.

---

### Webhook Verification Enforcement Across All Modes & Replay Protection

#### Summary
| Field | Value |
|---|---|
| Issue Type | Sandbox Mode Signature Bypass |
| Impact | High |
| Affected File | `src/server/paymentRoutes.ts:1228` |
| Test Scenario | `POST /api/payments/webhooks/stripe` (or `paystack` / `flutterwave` / `paynow` / `paypal`) sent when webhook signing credentials are unconfigured or with a replayed event ID. |

#### How It Was Fixed
Removed mode-conditional signature bypasses in `src/server/paymentRoutes.ts:1237-1347` so every payment provider strictly requires configured verification secrets/credentials in both `sandbox` and `live` modes (returning HTTP `503` if unconfigured and HTTP `401` on invalid signatures/hashes) and deduplicates replay events against a bounded 5,000-entry `seenWebhookEvents` set (`lines 1360-1370`).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unconfigured `POST /api/payments/webhooks/stripe` enters `src/server/paymentRoutes.ts:1237`. | `unsealSecret(...)` returns empty string. |
| 2 | Guard at line 1240 executes without checking `cfg.mode === 'live'`. | Returns HTTP `503` (`Stripe webhook signing secret is not configured.`). |
| 3 | Once configured, valid signatures are hashed/compared in constant time and `seenWebhookEvents` returns `{ deduplicated: true }` on replays. | **Handled Safely** |

#### Conclusion
**Fix Verified** - Neither sandbox nor live webhook endpoints accept unverified or replayed provider events.

---

### Completed Contract Review Enforcement & Proposal Status Guardrails

#### Summary
| Field | Value |
|---|---|
| Issue Type | Fabricated Reviews & Bidding on Non-Published Jobs |
| Impact | High |
| Affected File | `firestore.rules:832, 1142` |
| Test Scenario | Non-admin user attempts to create a `reviews` document referencing a non-existent or incomplete project, or submits a `proposals` document targeting a `paused`/`closed`/`completed` job. |

#### How It Was Fixed
Added `isNotSuspended()`, `isCompletedProjectReview()`, and `isCompletedOrderReview()` helpers in `firestore.rules`, required `jobs/{jobId}.status == 'published'` on `proposals` creation (`line 849`), required `services/{serviceId}.status == 'published'` on `serviceOrders` creation, and verified completed project/order participation before allowing `reviews` creation (`lines 1152-1153`).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Signed-in user submits `create` on `/reviews/{reviewId}` targeting an arbitrary user without a completed project or order. | Rule evaluates `isCompletedProjectReview(...)` / `isCompletedOrderReview(...)` at `firestore.rules:1152-1153`. |
| 2 | Project/order status check (`status == 'completed'` and participant verification) evaluates to `false`. | Firestore rejects write with permission denied. |
| 3 | Similarly, `proposals` create checks `jobs/{jobId}.status == 'published'` (`line 849`) and `isNotSuspended()` (`line 839`). | **Handled Safely** |

#### Conclusion
**Fix Verified** - Ratings are restricted to legitimate completed transactions and marketplace bids are accepted only for active published opportunities.

