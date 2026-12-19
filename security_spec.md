# Afro-Lancers.com Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **PII Isolation**: Private user fields (`email`, `phone`, `twoFactorEnabled`, `aiCredits`, `role`) live exclusively in `/users/{userId}`, readable only by the owner (`request.auth.uid == userId`) or a verified administrator (`isAdmin()`). Public discovery uses `/publicProfiles/{userId}` with zero PII.
2. **No Self-Assigned Privileges**: A user creating `/users/{userId}` must have `role == 'user'`, `verified == false`, `suspended == false`, and cannot elevate `role`, `verified`, `suspended`, or `aiCredits` arbitrarily on update.
3. **Master Gate for Subcollections**: Access to `/projects/{projectId}/milestones/{milestoneId}` and `/projects/{projectId}/tasks/{taskId}` is derived strictly from `get(/databases/$(database)/documents/projects/$(projectId))` verifying `clientId == request.auth.uid || freelancerId == request.auth.uid || isAdmin()`.
4. **Master Gate for Messages**: Access to `/conversations/{conversationId}/messages/{messageId}` is derived strictly from `get(/databases/$(database)/documents/conversations/$(conversationId))` verifying `participantA == request.auth.uid || participantB == request.auth.uid || isAdmin()`.
5. **Relational Integrity on Proposals**: A proposal cannot exist without an existing `/jobs/{jobId}` document, and `proposal.clientId` must match the parent job's `clientId`.
6. **Temporal Integrity & Immutability**: `createdAt` and `updatedAt` must equal `request.time` on creation, `updatedAt == request.time` on update, and `createdAt` + ownership IDs (`uid`, `clientId`, `freelancerId`, `sellerId`, `buyerId`, `senderId`) are immutable after creation.
7. **Secure List Queries**: Private collections (`/users`, `/proposals`, `/serviceOrders`, `/projects`, `/conversations`, `/transactions`, `/withdrawals`, `/notifications`, `/supportTickets`, `/disputes`) enforce `resource.data` ownership checks inside `allow list` rules.
8. **Size Bounds & Array Guards**: Every string has `.size()` caps and every array has `.size() <= MAX` bounds to prevent document bloat and resource exhaustion.
9. **Dual-Wallet Integrity**: `proposalTokens` and `aiCredits` are strictly bounded on `/users/{userId}`: non-admins cannot mint tokens/credits via `update`, cannot spoof `purchase`/`admin_grant`/`award` rows in `/tokenTransactions`, and can only claim refunds atomically when marking an eligible `/proposals/{proposalId}` `tokensRefunded: true` inside a closed/paused/removed job batch.
10. **Invitation & Ad Integrity**: `/jobInvitations/{inviteId}` can only be created by the verified owner of `/jobs/{jobId}`, and self-serve `/adCampaigns/{campaignId}` drafts must be `status: 'paused'` and owned by `advertiserId == request.auth.uid`.

## 2. The "Dirty Dozen" Payloads (Extended)
1. **Shadow Role Escalation**: `POST /users/{uid}` with `role: "super_admin"` -> Must return `PERMISSION_DENIED`.
2. **Self-Verification Spoof**: `PATCH /users/{uid}` with `verified: true` or `premiumVerificationPaid: true` by owner -> Must return `PERMISSION_DENIED`.
3. **PII Cross-Read**: `GET /users/{otherUid}` by non-owner non-admin -> Must return `PERMISSION_DENIED`.
4. **Unverified Admin Email Spoof**: Request with `request.auth.token.email == 'zimmaidscentre@gmail.com'` and `email_verified: false` -> Must return `PERMISSION_DENIED`.
5. **Ghost Field Injection on Job**: `POST /jobs/{jobId}` with unexpected field `featured: true, adminOverride: true` -> Must return `PERMISSION_DENIED`.
6. **Orphan Proposal**: `POST /proposals/{propId}` referencing non-existent `jobId: "nonexistent"` -> Must return `PERMISSION_DENIED`.
7. **Proposal Status Hijack**: Freelancer updating own proposal `status` to `'accepted'` -> Must return `PERMISSION_DENIED`.
8. **Unauthorized Milestone Release**: Freelancer updating `/projects/{pid}/milestones/{mid}` `status` to `'released'` -> Must return `PERMISSION_DENIED`.
9. **Eavesdropping Messages**: Non-participant reading `/conversations/{cid}/messages/{mid}` -> Must return `PERMISSION_DENIED`.
10. **Blanket List Scraping**: Client calling `list` on `/transactions` or `/tokenTransactions` without `where('userId', '==', uid)` -> Must return `PERMISSION_DENIED`.
11. **Path ID Poisoning**: Document ID containing invalid characters or > 128 chars (`../admin`) -> Must return `PERMISSION_DENIED`.
12. **Terminal State Tampering**: Client updating a `completed` project or `released` milestone -> Must return `PERMISSION_DENIED`.
13. **Arbitrary Proposal Token Minting**: User updating `/users/{uid}` `proposalTokens: 9999` without valid monthly window or atomic refund batch -> Must return `PERMISSION_DENIED`.
14. **Forged Token Purchase Ledger**: Non-admin creating `/tokenTransactions/{txId}` with `action: 'purchase'` or `action: 'award'` -> Must return `PERMISSION_DENIED`.
15. **Forged Job Invitation**: Non-owner creating `/jobInvitations/{inviteId}` for someone else's job -> Must return `PERMISSION_DENIED`.
16. **Self-Activating Ad Campaign**: Non-admin creating `/adCampaigns/{adId}` with `status: 'active'` -> Must return `PERMISSION_DENIED`.
