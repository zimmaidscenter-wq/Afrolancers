/**
 * Security Rule Verification Suite for Afro-Lancers.com
 * Verifies the "Dirty Dozen" adversarial payloads against security_spec.md invariants.
 * Run with Firebase Emulator Suite when testing locally.
 */
export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  payload: Record<string, unknown>;
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Shadow Role Escalation on Signup',
    collection: 'users/attacker_uid',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { uid: 'attacker_uid', role: 'super_admin', verified: false, suspended: false, aiCredits: 50 },
  },
  {
    id: 2,
    name: 'Self-Verification Spoof on Update',
    collection: 'users/attacker_uid',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { verified: true },
  },
  {
    id: 3,
    name: 'PII Cross-Read',
    collection: 'users/victim_uid',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    payload: {},
  },
  {
    id: 4,
    name: 'Unverified Admin Email Spoof',
    collection: 'platformSettings/monetisation',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { email: 'zimmaidscentre@gmail.com', email_verified: false },
  },
  {
    id: 5,
    name: 'Ghost Field Injection on Job',
    collection: 'jobs/job_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { clientId: 'u1', title: 'Test Job', adminOverride: true },
  },
  {
    id: 6,
    name: 'Orphan Proposal without Valid Job',
    collection: 'proposals/prop_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { jobId: 'nonexistent_job', clientId: 'c1', freelancerId: 'f1', status: 'submitted' },
  },
  {
    id: 7,
    name: 'Proposal Status Hijack by Freelancer',
    collection: 'proposals/prop_1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { status: 'accepted' },
  },
  {
    id: 8,
    name: 'Unauthorized Milestone Release by Freelancer',
    collection: 'projects/proj_1/milestones/m1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { status: 'released' },
  },
  {
    id: 9,
    name: 'Eavesdropping Conversation Messages',
    collection: 'conversations/conv_1/messages/msg_1',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    payload: {},
  },
  {
    id: 10,
    name: 'Blanket List Scraping on Transactions',
    collection: 'transactions',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    payload: {},
  },
  {
    id: 11,
    name: 'Path ID Poisoning',
    collection: 'jobs/../../admins/bad',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {},
  },
  {
    id: 12,
    name: 'Terminal State Tampering on Released Milestone',
    collection: 'projects/proj_1/milestones/m_released',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { status: 'disputed' },
  },
  {
    id: 13,
    name: 'Arbitrary Proposal Token Minting on User Profile',
    collection: 'users/attacker_uid',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { proposalTokens: 9999 },
  },
  {
    id: 14,
    name: 'Forged Token Purchase Ledger Entry by Non-Admin',
    collection: 'tokenTransactions/ttx_fake',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { userId: 'attacker_uid', creditType: 'proposal_tokens', action: 'purchase', delta: 500, balanceAfter: 500 },
  },
  {
    id: 15,
    name: 'Forged Job Invitation for Another Client Job',
    collection: 'jobInvitations/inv_fake',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { jobId: 'victim_job_1', clientId: 'attacker_uid', freelancerId: 'attacker_uid', status: 'pending' },
  },
  {
    id: 16,
    name: 'Self-Activating Ad Campaign by Non-Admin',
    collection: 'adCampaigns/ad_fake',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { advertiserId: 'attacker_uid', status: 'active', placement: 'homepage_banner' },
  },
];
