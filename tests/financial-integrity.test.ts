import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import express from 'express';
import {
  aggregateAdminLedger,
  calculateEscrowFees,
  checkTransactionBalance,
  computeWalletBalance,
  fromCents,
  reconcilePlatformLedger,
  resolveTransactionLedgerAmounts,
  toCents,
} from '../src/lib/financialMath.ts';
import { DEFAULT_MONETISATION } from '../src/lib/defaultData.ts';
import { paymentRouter } from '../src/server/paymentRoutes.ts';
import type { TransactionRecord, WithdrawalRequest } from '../src/types/marketplace.ts';

function makeTx(overrides: Partial<TransactionRecord> & Pick<TransactionRecord, 'id' | 'type' | 'amount' | 'status'>): TransactionRecord {
  return {
    userId: 'client_1',
    counterpartyId: '',
    currency: 'USD',
    provider: 'stripe',
    idempotencyKey: `idem_${overrides.id}`,
    invoiceNumber: `INV-${overrides.id}`,
    ...overrides,
  };
}

function makeWithdrawal(
  overrides: Partial<WithdrawalRequest> & Pick<WithdrawalRequest, 'id' | 'userId' | 'amount' | 'status'>,
): WithdrawalRequest {
  return {
    currency: 'USD',
    method: 'Paystack Transfer',
    ...overrides,
  };
}

test('Phase 2: 10% commission matrix across required project values ($10 to $2,500)', () => {
  const cases = [
    { projectValue: 10, expectedFee: 1.0, expectedPayout: 9.0 },
    { projectValue: 25, expectedFee: 2.5, expectedPayout: 22.5 },
    { projectValue: 50, expectedFee: 5.0, expectedPayout: 45.0 },
    { projectValue: 100, expectedFee: 10.0, expectedPayout: 90.0 },
    { projectValue: 250, expectedFee: 25.0, expectedPayout: 225.0 },
    { projectValue: 500, expectedFee: 50.0, expectedPayout: 450.0 },
    { projectValue: 1000, expectedFee: 100.0, expectedPayout: 900.0 },
    { projectValue: 2500, expectedFee: 250.0, expectedPayout: 2250.0 },
  ];

  // With platform default minCommission ($1) and clientFeePct: 0
  for (const row of cases) {
    const res = calculateEscrowFees({
      subtotal: row.projectValue,
      freelancerCommissionPct: 10,
      clientFeePct: 0,
      minCommission: DEFAULT_MONETISATION.minCommission,
      maxCommission: DEFAULT_MONETISATION.maxCommission,
    });
    assert.equal(res.freelancerCommission, row.expectedFee, `10% fee mismatch for $${row.projectValue}`);
    assert.equal(res.netFreelancerPayout, row.expectedPayout, `10% net payout mismatch for $${row.projectValue}`);
    assert.equal(res.totalPayableCents, res.totalPlatformFeeCents + res.netFreelancerPayoutCents);
  }

  // Verify explicit minCommission floor ($2) only affects $10 (bumps $1.00 -> $2.00 floor)
  const flooredTen = calculateEscrowFees({
    subtotal: 10,
    freelancerCommissionPct: 10,
    clientFeePct: 0,
    minCommission: 2,
    maxCommission: 2500,
  });
  assert.equal(flooredTen.freelancerCommission, 2.0);
  assert.equal(flooredTen.netFreelancerPayout, 8.0);
  assert.equal(flooredTen.totalPayableCents, flooredTen.totalPlatformFeeCents + flooredTen.netFreelancerPayoutCents);
});

test('Phase 2: Additional commission rates (5%, 8%, 10%, 12%, 15%, 20%) + 3% client service fee', () => {
  const rates = [5, 8, 10, 12, 15, 20];
  const amounts = [10, 25, 50, 100, 250, 500, 1000, 2500];

  for (const pct of rates) {
    for (const amount of amounts) {
      const res = calculateEscrowFees({
        subtotal: amount,
        freelancerCommissionPct: pct,
        clientFeePct: 3,
        minCommission: 0,
        maxCommission: 2500,
      });
      const expectedCommCents = Math.round((toCents(amount) * pct) / 100);
      const expectedClientFeeCents = Math.round((toCents(amount) * 3) / 100);

      assert.equal(res.freelancerCommissionCents, expectedCommCents, `${pct}% comm on $${amount}`);
      assert.equal(res.clientServiceFeeCents, expectedClientFeeCents, `3% client fee on $${amount}`);
      assert.equal(res.totalPlatformFeeCents, expectedCommCents + expectedClientFeeCents);
      assert.equal(res.totalPayableCents, toCents(amount) + expectedClientFeeCents);
      assert.equal(res.netFreelancerPayoutCents, toCents(amount) - expectedCommCents);
      assert.equal(
        res.totalPayableCents,
        res.totalPlatformFeeCents + res.netFreelancerPayoutCents,
        `Double-entry imbalance for ${pct}% on $${amount}`,
      );
    }
  }
});

test('Phase 2: Decimal rounding, maxCommission=0 cap, coupons, and invalid inputs', () => {
  // Explicit maxCommission: 0 MUST cap commission at 0 (never coerce to 2500)
  const zeroCap = calculateEscrowFees({
    subtotal: 500,
    freelancerCommissionPct: 10,
    clientFeePct: 3,
    minCommission: 1,
    maxCommission: 0,
  });
  assert.equal(zeroCap.freelancerCommission, 0);
  assert.equal(zeroCap.netFreelancerPayout, 500);
  assert.equal(zeroCap.clientServiceFee, 15);
  assert.equal(zeroCap.totalPlatformFee, 15);
  assert.equal(zeroCap.totalPayable, 515);

  // Max cap enforcement ($250 cap on $5,000 @ 10%)
  const capped = calculateEscrowFees({
    subtotal: 5000,
    freelancerCommissionPct: 10,
    clientFeePct: 3,
    minCommission: 1,
    maxCommission: 250,
  });
  assert.equal(capped.freelancerCommission, 250);
  assert.equal(capped.netFreelancerPayout, 4750);
  assert.equal(capped.clientServiceFee, 150);
  assert.equal(capped.totalPlatformFee, 400);
  assert.equal(capped.totalPayable, 5150);

  // Classic floating-point stress amounts + coupon discounts
  const edgeAmounts = [0.01, 1.005, 10.05, 19.99, 33.33, 99.95, 12345.67];
  const coupons = [0, 10, 15, 50, 100];
  for (const amt of edgeAmounts) {
    for (const coupon of coupons) {
      const res = calculateEscrowFees({
        subtotal: amt,
        freelancerCommissionPct: 10,
        clientFeePct: 3,
        minCommission: 0,
        maxCommission: 5000,
        couponDiscountPct: coupon,
      });
      assert.equal(
        res.totalPayableCents,
        res.totalPlatformFeeCents + res.netFreelancerPayoutCents,
        `Invariant broken for $${amt} / ${coupon}% coupon`,
      );
      assert.equal(res.subtotal, fromCents(res.subtotalCents));
      assert.ok(res.netFreelancerPayout >= 0);
      if (coupon === 100) {
        assert.equal(res.totalPayable, 0);
        assert.equal(res.freelancerCommission, 0);
        assert.equal(res.netFreelancerPayout, 0);
      }
    }
  }

  // Reject negative, NaN, and Infinity subtotals
  assert.throws(() => calculateEscrowFees({ subtotal: -10 }), RangeError);
  assert.throws(() => calculateEscrowFees({ subtotal: Number.NaN }), RangeError);
  assert.throws(() => calculateEscrowFees({ subtotal: Number.POSITIVE_INFINITY }), RangeError);
});

test('Phase 3: Double-entry ledger resolution for escrow vs direct platform revenue', () => {
  // Escrow milestone: $100 subtotal, 10% freelancer commission, 3% client fee -> $103 = $13 fee + $90 net
  const escrowBreakdown = calculateEscrowFees({
    subtotal: 100,
    freelancerCommissionPct: 10,
    clientFeePct: 3,
    minCommission: 1,
    maxCommission: 2500,
  });
  const milestoneLedger = resolveTransactionLedgerAmounts({
    type: 'milestone',
    breakdown: escrowBreakdown,
  });
  assert.deepEqual(milestoneLedger, { amount: 103, platformFee: 13, netAmount: 90 });

  // Direct platform revenue (subscription, tokens, AI credits, boosts, ads): 100% platform revenue, 0 seller payout
  const directTypes = [
    'subscription',
    'proposal_tokens',
    'ai_credits',
    'featured_listing',
    'portfolio_promotion',
    'corporate_package',
    'verification_service',
    'ad_campaign',
  ] as const;

  const directBreakdown = calculateEscrowFees({
    subtotal: 29,
    freelancerCommissionPct: 0,
    clientFeePct: 0,
    minCommission: 0,
    maxCommission: 2500,
  });
  for (const type of directTypes) {
    const ledger = resolveTransactionLedgerAmounts({ type, breakdown: directBreakdown });
    assert.deepEqual(ledger, { amount: 29, platformFee: 29, netAmount: 0 }, `Direct revenue imbalance for ${type}`);
  }
});

test('Phase 4: Freelancer wallet balance separation & over-withdrawal safeguards', () => {
  const transactions: TransactionRecord[] = [
    // Verified milestone earned by freelancer_1 ($103 paid by client_1, $13 fee, $90 net earned)
    makeTx({ id: '1', type: 'milestone', userId: 'client_1', counterpartyId: 'freelancer_1', amount: 103, platformFee: 13, netAmount: 90, status: 'verified' }),
    // Verified service order earned by freelancer_1 ($257.50 paid, $32.50 fee, $225 net earned)
    makeTx({ id: '2', type: 'service_order', userId: 'client_2', counterpartyId: 'freelancer_1', amount: 257.5, platformFee: 32.5, netAmount: 225, status: 'verified' }),
    // Pending milestone (must NOT count toward withdrawable balance)
    makeTx({ id: '3', type: 'milestone', userId: 'client_1', counterpartyId: 'freelancer_1', amount: 515, platformFee: 65, netAmount: 450, status: 'pending' }),
    // Refunded order (must NOT count toward withdrawable balance)
    makeTx({ id: '4', type: 'service_order', userId: 'client_1', counterpartyId: 'freelancer_1', amount: 103, platformFee: 13, netAmount: 90, status: 'refunded' }),
    // Freelancer's own subscription purchase (client spend, NOT freelancer earnings!)
    makeTx({ id: '5', type: 'subscription', userId: 'freelancer_1', counterpartyId: '', amount: 19, platformFee: 19, netAmount: 0, status: 'verified' }),
  ];

  const withdrawals: WithdrawalRequest[] = [
    makeWithdrawal({ id: 'w1', userId: 'freelancer_1', amount: 100, status: 'paid' }),
    makeWithdrawal({ id: 'w2', userId: 'freelancer_1', amount: 50, status: 'pending' }),
    makeWithdrawal({ id: 'w3', userId: 'freelancer_1', amount: 25, status: 'approved' }),
    // Rejected withdrawal must NOT lock funds
    makeWithdrawal({ id: 'w4', userId: 'freelancer_1', amount: 40, status: 'rejected' }),
    // Different user's withdrawal must NOT affect freelancer_1
    makeWithdrawal({ id: 'w5', userId: 'freelancer_2', amount: 999, status: 'paid' }),
  ];

  const wallet = computeWalletBalance({ transactions, withdrawals, userId: 'freelancer_1' });
  assert.equal(wallet.totalFreelancerNetEarned, 315.0); // 90 + 225
  assert.equal(wallet.totalClientSpend, 19.0); // own subscription purchase
  assert.equal(wallet.paidWithdrawals, 100.0);
  assert.equal(wallet.pendingWithdrawals, 75.0); // 50 pending + 25 approved
  assert.equal(wallet.availableBalance, 140.0); // 315 - 100 - 75
  assert.equal(wallet.availableBalanceCents, 14000);

  // Admin ledger reconciliation across the same dataset
  const admin = aggregateAdminLedger({ transactions, withdrawals });
  assert.equal(admin.verifiedCount, 3);
  assert.equal(admin.totalGmv, 379.5); // 103 + 257.50 + 19
  assert.equal(admin.netPlatformRevenue, 64.5); // 13 + 32.50 + 19
  assert.equal(admin.totalFreelancerPayoutsEarned, 315.0); // 90 + 225 (NOT including $19 subscription!)
  assert.equal(toCents(admin.totalGmv), toCents(admin.netPlatformRevenue) + toCents(admin.totalFreelancerPayoutsEarned));
  assert.equal(admin.pendingWithdrawalCount, 2);
  assert.equal(admin.pendingWithdrawalSum, 75.0);
  assert.equal(admin.paidWithdrawalSum, 1099.0); // 100 + 999
});

test('Phase 4b: Admin ledger exact paid withdrawal sum and legacy escrow fee fallback', () => {
  const transactions: TransactionRecord[] = [
    // Legacy escrow transaction where platformFee was omitted (0) but netAmount was saved ($90 of $100)
    makeTx({ id: 'legacy1', type: 'milestone', userId: 'c1', counterpartyId: 'f1', amount: 100, platformFee: 0, netAmount: 90, status: 'verified' }),
    // Direct purchase where platformFee was erroneously 0 and netAmount was 29 (legacy bug)
    makeTx({ id: 'legacy2', type: 'proposal_tokens', userId: 'f1', counterpartyId: '', amount: 29, platformFee: 0, netAmount: 29, status: 'verified' }),
  ];
  const withdrawals: WithdrawalRequest[] = [
    makeWithdrawal({ id: 'w1', userId: 'f1', amount: 40, status: 'paid' }),
  ];

  const admin = aggregateAdminLedger({ transactions, withdrawals });
  assert.equal(admin.totalGmv, 129);
  assert.equal(admin.netPlatformRevenue, 39); // $10 inferred legacy escrow fee + $29 direct token pack
  assert.equal(admin.totalFreelancerPayoutsEarned, 90); // ONLY escrow, NOT $29 token pack!
  assert.equal(admin.paidWithdrawalSum, 40);
});

test('Phase 5: Express paymentRouter /calculate parity, auth guards, and webhook fail-closed', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/payments', paymentRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}/api/payments`;

  try {
    // 1. /calculate parity across 10% table
    for (const subtotal of [10, 25, 50, 100, 250, 500, 1000, 2500]) {
      const resp = await fetch(`${baseUrl}/calculate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subtotal,
          freelancerCommissionPct: 10,
          clientFeePct: 3,
          minCommission: 1,
          maxCommission: 2500,
        }),
      });
      assert.equal(resp.status, 200);
      const body = await resp.json();
      const expected = calculateEscrowFees({
        subtotal,
        freelancerCommissionPct: 10,
        clientFeePct: 3,
        minCommission: 1,
        maxCommission: 2500,
      });
      assert.deepEqual(body, expected);
    }

    // 2. /calculate respects maxCommission: 0
    const zeroCapResp = await fetch(`${baseUrl}/calculate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subtotal: 500,
        freelancerCommissionPct: 10,
        clientFeePct: 3,
        minCommission: 1,
        maxCommission: 0,
      }),
    });
    assert.equal(zeroCapResp.status, 200);
    const zeroCapBody = await zeroCapResp.json();
    assert.equal(zeroCapBody.freelancerCommission, 0);
    assert.equal(zeroCapBody.netFreelancerPayout, 500);

    // 3. /calculate rejects negative & oversized subtotals
    const badResp = await fetch(`${baseUrl}/calculate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subtotal: -50 }),
    });
    assert.equal(badResp.status, 400);

    const hugeResp = await fetch(`${baseUrl}/calculate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subtotal: 999_999_999 }),
    });
    assert.equal(hugeResp.status, 400);

    // 4. Protected endpoints reject unauthenticated callers
    const unauthInit = await fetch(`${baseUrl}/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'stripe', amount: 100, idempotencyKey: 'test_unauth_1' }),
    });
    assert.equal(unauthInit.status, 401);

    const unauthAdminCfg = await fetch(`${baseUrl}/admin/config`);
    assert.equal(unauthAdminCfg.status, 401);

    const unauthAdminSave = await fetch(`${baseUrl}/admin/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'stripe', enabled: false }),
    });
    assert.equal(unauthAdminSave.status, 401);

    // 5. Public providers endpoint never exposes secrets
    const pubResp = await fetch(`${baseUrl}/providers/public`);
    assert.equal(pubResp.status, 200);
    const pubText = await pubResp.text();
    assert.ok(!pubText.includes('secretKeyEnc'));
    assert.ok(!pubText.includes('sk_live_'));
    assert.ok(!pubText.includes('sk_test_'));

    // 6. Webhooks fail closed (401/503) without valid signature/secret across all 13 gateways
    for (const provider of ['stripe', 'paypal', 'paynow', 'paystack', 'flutterwave', 'dpo', 'adyen', 'dlocal', 'razorpay', 'xendit', 'airwallex', 'pesapal', 'pesepay']) {
      const whResp = await fetch(`${baseUrl}/webhooks/${provider}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: `evt_test_${provider}` }),
      });
      assert.ok(whResp.status === 401 || whResp.status === 503, `Expected 401/503 for unsigned ${provider} webhook, got ${whResp.status}`);
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Phase 6: Firestore rules enforce admin-only commission settings, zero-tolerance balance, and immutable payment/payout states', () => {
  const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');

  // Commission/monetisation settings strictly admin-writable
  assert.match(rules, /match \/platformSettings\/\{settingId\}[\s\S]*allow create, update: if isValidId\(settingId\) && isAdmin\(\)/);
  // Active (non-suspended) verified users required for transactions & withdrawals
  assert.match(rules, /function isActiveVerifiedUser\(\)[\s\S]*isVerifiedUser\(\) && isNotSuspended\(\)/);
  // Double-entry balance enforced inside isValidTransaction
  assert.match(rules, /math\.abs\(\(data\.platformFee \+ data\.netAmount\) - data\.amount\) < 0\.01/);
  // Escrow requires distinct non-empty beneficiary
  assert.match(rules, /data\.counterpartyId != data\.userId/);
  // Withdrawals enforce $5 minimum, required accountDetails, required payout ref on paid, immutable terminal states
  assert.match(rules, /data\.amount >= 5 && data\.amount <= 100000/);
  assert.match(rules, /isBoundedStr\(data\.accountDetails, 6, 300\)/);
  assert.match(rules, /!\(existing\(\)\.status in \['paid', 'rejected'\]\)/);
  assert.match(rules, /incoming\(\)\.status != 'paid' \|\| \('adminNote' in incoming\(\) && isBoundedStr\(incoming\(\)\.adminNote, 4, 500\)\)/);
  // Transactions immutable after refund and core ledger amounts locked on update
  assert.match(rules, /existing\(\)\.status != 'refunded'/);
  assert.match(rules, /incoming\(\)\.platformFee == existing\(\)\.platformFee/);
  assert.match(rules, /incoming\(\)\.netAmount == existing\(\)\.netAmount/);
});

test('Phase 7: Zero-Tolerance Launch Standard — reconciliation engine detects every violation class', () => {
  // 1. Clean 100% reconciled ledger passes ALL 6 checks with $0.00 variance
  const cleanTxs: TransactionRecord[] = [
    makeTx({ id: 't1', type: 'milestone', userId: 'c1', counterpartyId: 'f1', referenceId: 'ms_1', amount: 103, platformFee: 13, netAmount: 90, status: 'verified' }),
    makeTx({ id: 't2', type: 'service_order', userId: 'c2', counterpartyId: 'f1', referenceId: 'ord_1', amount: 257.5, platformFee: 32.5, netAmount: 225, status: 'verified' }),
    makeTx({ id: 't3', type: 'subscription', userId: 'c1', counterpartyId: '', referenceId: 'client-pro', amount: 29, platformFee: 29, netAmount: 0, status: 'verified' }),
    makeTx({ id: 'tx_wd_w1', type: 'withdrawal', userId: 'f1', counterpartyId: '', referenceId: 'w1', amount: 100, platformFee: 0, netAmount: 100, status: 'verified', idempotencyKey: 'wd_payout_w1' }),
  ];
  const cleanWds: WithdrawalRequest[] = [
    makeWithdrawal({ id: 'w1', userId: 'f1', amount: 100, status: 'paid', accountDetails: 'GTBank 0123456789', adminNote: 'PAYSTACK-REF-9001' }),
    makeWithdrawal({ id: 'w2', userId: 'f1', amount: 50, status: 'pending', accountDetails: 'GTBank 0123456789' }),
  ];
  const cleanOrders = [
    { id: 'ord_1', sellerId: 'f1', buyerId: 'c2', amount: 257.5, platformFee: 32.5, netSellerAmount: 225, currency: 'USD' },
  ];

  const cleanReport = reconcilePlatformLedger({ transactions: cleanTxs, withdrawals: cleanWds, serviceOrders: cleanOrders });
  assert.equal(cleanReport.reconciled, true);
  assert.equal(cleanReport.totalVarianceCents, 0);
  assert.equal(cleanReport.issues.length, 0);
  assert.deepEqual(cleanReport.checks, {
    zeroIncorrectBeneficiaries: true,
    zeroDuplicatePayouts: true,
    zeroUnexplainedBalances: true,
    zeroCommissionErrors: true,
    zeroUnauthorizedWithdrawals: true,
    fullReconciliation: true,
  });

  // 2. Wrong beneficiary detected (tx counterparty != order seller)
  const badBeneficiary = reconcilePlatformLedger({
    transactions: [
      makeTx({ id: 't_bad_ben', type: 'service_order', userId: 'c2', counterpartyId: 'attacker_99', referenceId: 'ord_1', amount: 257.5, platformFee: 32.5, netAmount: 225, status: 'verified' }),
    ],
    withdrawals: [],
    serviceOrders: cleanOrders,
  });
  assert.equal(badBeneficiary.checks.zeroIncorrectBeneficiaries, false);
  assert.equal(badBeneficiary.reconciled, false);

  // 3. Duplicate payout detected (same withdrawal reference recorded twice)
  const dupPayout = reconcilePlatformLedger({
    transactions: [
      makeTx({ id: 't_m', type: 'milestone', userId: 'c1', counterpartyId: 'f1', amount: 206, platformFee: 26, netAmount: 180, status: 'verified' }),
      makeTx({ id: 'tx_wd_a', type: 'withdrawal', userId: 'f1', referenceId: 'w1', amount: 50, platformFee: 0, netAmount: 50, status: 'verified', idempotencyKey: 'wd_1' }),
      makeTx({ id: 'tx_wd_b', type: 'withdrawal', userId: 'f1', referenceId: 'w1', amount: 50, platformFee: 0, netAmount: 50, status: 'verified', idempotencyKey: 'wd_2' }),
    ],
    withdrawals: [],
  });
  assert.equal(dupPayout.checks.zeroDuplicatePayouts, false);

  // 4. 1-cent commission calculation tampering detected
  const oneCentOff = makeTx({ id: 't_cent', type: 'milestone', userId: 'c1', counterpartyId: 'f1', amount: 103, platformFee: 12.99, netAmount: 90, status: 'verified' });
  assert.equal(checkTransactionBalance(oneCentOff).balanced, false);
  assert.equal(checkTransactionBalance(oneCentOff).varianceCents, 1);
  const commReport = reconcilePlatformLedger({ transactions: [oneCentOff], withdrawals: [] });
  assert.equal(commReport.checks.zeroCommissionErrors, false);
  assert.equal(commReport.checks.zeroUnexplainedBalances, false);
  assert.equal(commReport.totalVarianceCents, 1);

  // 5. Over-withdrawal, sub-minimum withdrawal, and missing payout reference detected
  const badWdReport = reconcilePlatformLedger({
    transactions: [
      makeTx({ id: 't_small', type: 'milestone', userId: 'c1', counterpartyId: 'f1', amount: 103, platformFee: 13, netAmount: 90, status: 'verified' }),
    ],
    withdrawals: [
      makeWithdrawal({ id: 'w_over', userId: 'f1', amount: 150, status: 'pending', accountDetails: 'GTBank 0123456789' }),
      makeWithdrawal({ id: 'w_low', userId: 'f1', amount: 2, status: 'pending', accountDetails: 'GTBank 0123456789' }),
      makeWithdrawal({ id: 'w_noref', userId: 'f1', amount: 10, status: 'paid', accountDetails: 'GTBank 0123456789' }),
    ],
  });
  assert.equal(badWdReport.checks.zeroUnauthorizedWithdrawals, false);
  assert.equal(badWdReport.reconciled, false);
});

test('Phase 7b: /calculate strictly rejects invalid percentage and bound inputs', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/payments', paymentRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}/api/payments`;

  try {
    const invalidPayloads = [
      { subtotal: 100, freelancerCommissionPct: -5 },
      { subtotal: 100, freelancerCommissionPct: 120 },
      { subtotal: 100, clientFeePct: -1 },
      { subtotal: 100, couponDiscountPct: 150 },
      { subtotal: 100, minCommission: -2 },
      { subtotal: 100, maxCommission: -10 },
    ];
    for (const payload of invalidPayloads) {
      const resp = await fetch(`${baseUrl}/calculate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      assert.equal(resp.status, 400, `Expected 400 for ${JSON.stringify(payload)}`);
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
