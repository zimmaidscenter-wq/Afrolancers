import type { TransactionRecord, TransactionType, WithdrawalRequest } from '../types/marketplace';

export const ESCROW_TRANSACTION_TYPES = new Set<string>(['milestone', 'service_order']);

export const DIRECT_REVENUE_TRANSACTION_TYPES = new Set<string>([
  'subscription',
  'proposal_tokens',
  'ai_credits',
  'featured_listing',
  'portfolio_promotion',
  'corporate_package',
  'verification_service',
  'ad_campaign',
]);

/**
 * Convert a monetary amount into exact integer cents.
 * Adds tiny epsilon guard against IEEE-754 drift (e.g. 1.005 * 100 = 100.49999999999999).
 */
export function toCents(amount: number): number {
  const n = Number(amount);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Math.sign(n) * 1e-9) * 100);
}

/**
 * Convert integer cents back to a clean 2-decimal currency number.
 */
export function fromCents(cents: number): number {
  if (!Number.isFinite(cents)) return 0;
  return Math.round(cents) / 100;
}

export interface EscrowFeeInput {
  subtotal: number;
  freelancerCommissionPct?: number;
  clientFeePct?: number;
  minCommission?: number;
  maxCommission?: number;
  couponDiscountPct?: number;
}

export interface EscrowFeeBreakdown {
  subtotal: number;
  discount: number;
  discountedSubtotal: number;
  appliedCommissionPct: number;
  appliedClientFeePct: number;
  clientServiceFee: number;
  freelancerCommission: number;
  totalPlatformFee: number;
  totalPayable: number;
  netFreelancerPayout: number;
  // Exact integer cent values for strict reconciliation assertions
  subtotalCents: number;
  discountCents: number;
  discountedSubtotalCents: number;
  clientServiceFeeCents: number;
  freelancerCommissionCents: number;
  totalPlatformFeeCents: number;
  totalPayableCents: number;
  netFreelancerPayoutCents: number;
}

/**
 * Single source of truth for Afro-Lancers marketplace fee & commission calculations.
 * Uses integer-cent arithmetic exclusively so floating-point drift cannot occur and
 * the double-entry invariant always holds identically:
 *   totalPayableCents === totalPlatformFeeCents + netFreelancerPayoutCents
 */
export function calculateEscrowFees(input: EscrowFeeInput): EscrowFeeBreakdown {
  const rawSubtotal = Number(input.subtotal);
  if (!Number.isFinite(rawSubtotal) || rawSubtotal < 0) {
    throw new RangeError('Subtotal must be a non-negative finite number.');
  }

  const rawCommPct = Number(input.freelancerCommissionPct ?? 10);
  const rawClientFeePct = Number(input.clientFeePct ?? 3);
  const rawCouponPct = Number(input.couponDiscountPct ?? 0);
  const rawMinComm = input.minCommission === undefined || input.minCommission === null ? 1 : Number(input.minCommission);
  const rawMaxComm = input.maxCommission === undefined || input.maxCommission === null ? 2500 : Number(input.maxCommission);

  const appliedCommissionPct = Number.isFinite(rawCommPct) ? Math.min(100, Math.max(0, rawCommPct)) : 0;
  const appliedClientFeePct = Number.isFinite(rawClientFeePct) ? Math.min(100, Math.max(0, rawClientFeePct)) : 0;
  const clampedDiscountPct = Number.isFinite(rawCouponPct) ? Math.min(100, Math.max(0, rawCouponPct)) : 0;

  const minFloorEnabledAmount = Number.isFinite(rawMinComm) ? Math.max(0, rawMinComm) : 0;
  // Preserve explicit maxCommission === 0 (never coerce 0 to 2500)
  const boundedMaxCommission = Number.isFinite(rawMaxComm) ? Math.max(0, rawMaxComm) : 2500;
  const minCommissionCents = toCents(minFloorEnabledAmount);
  const maxCommissionCents = toCents(boundedMaxCommission);

  const subtotalCents = toCents(rawSubtotal);
  const discountCents = Math.min(subtotalCents, Math.round((subtotalCents * clampedDiscountPct) / 100));
  const discountedSubtotalCents = Math.max(0, subtotalCents - discountCents);

  let freelancerCommissionCents = 0;
  if (discountedSubtotalCents > 0 && appliedCommissionPct > 0) {
    const rawCommissionCents = Math.round((discountedSubtotalCents * appliedCommissionPct) / 100);
    // Floor cannot exceed either the transaction subtotal or an explicit maxCommission cap.
    const effectiveMinCents = Math.min(discountedSubtotalCents, maxCommissionCents, minCommissionCents);
    const effectiveMaxCents = Math.min(discountedSubtotalCents, maxCommissionCents);
    freelancerCommissionCents = Math.min(effectiveMaxCents, Math.max(effectiveMinCents, rawCommissionCents));
  }

  const clientServiceFeeCents =
    discountedSubtotalCents > 0 && appliedClientFeePct > 0
      ? Math.round((discountedSubtotalCents * appliedClientFeePct) / 100)
      : 0;

  const totalPlatformFeeCents = clientServiceFeeCents + freelancerCommissionCents;
  const totalPayableCents = discountedSubtotalCents + clientServiceFeeCents;
  const netFreelancerPayoutCents = Math.max(0, discountedSubtotalCents - freelancerCommissionCents);

  return {
    subtotal: fromCents(subtotalCents),
    discount: fromCents(discountCents),
    discountedSubtotal: fromCents(discountedSubtotalCents),
    appliedCommissionPct,
    appliedClientFeePct,
    clientServiceFee: fromCents(clientServiceFeeCents),
    freelancerCommission: fromCents(freelancerCommissionCents),
    totalPlatformFee: fromCents(totalPlatformFeeCents),
    totalPayable: fromCents(totalPayableCents),
    netFreelancerPayout: fromCents(netFreelancerPayoutCents),
    subtotalCents,
    discountCents,
    discountedSubtotalCents,
    clientServiceFeeCents,
    freelancerCommissionCents,
    totalPlatformFeeCents,
    totalPayableCents,
    netFreelancerPayoutCents,
  };
}

/**
 * Compute balanced double-entry ledger fields for a transaction record.
 * Guarantees amount === platformFee + netAmount to the exact cent:
 * - Escrow (milestone, service_order): platformFee = clientServiceFee + freelancerCommission, netAmount = netFreelancerPayout
 * - Direct platform revenue (subscriptions, tokens, AI credits, boosts, ads): platformFee = totalPayable, netAmount = 0
 */
export function resolveTransactionLedgerAmounts(params: {
  type: TransactionType;
  breakdown: Pick<EscrowFeeBreakdown, 'totalPayableCents' | 'totalPlatformFeeCents' | 'netFreelancerPayoutCents'>;
}): { amount: number; platformFee: number; netAmount: number } {
  const { type, breakdown } = params;
  if (ESCROW_TRANSACTION_TYPES.has(type)) {
    return {
      amount: fromCents(breakdown.totalPayableCents),
      platformFee: fromCents(breakdown.totalPlatformFeeCents),
      netAmount: fromCents(breakdown.netFreelancerPayoutCents),
    };
  }
  return {
    amount: fromCents(breakdown.totalPayableCents),
    platformFee: fromCents(breakdown.totalPayableCents),
    netAmount: 0,
  };
}

export interface WalletBalanceSummary {
  totalClientSpend: number;
  totalClientRefunds: number;
  netClientSpend: number;
  totalFreelancerGrossEarned: number;
  totalFreelancerFeesPaid: number;
  totalFreelancerNetEarned: number;
  pendingWithdrawals: number;
  paidWithdrawals: number;
  availableBalance: number;
  availableBalanceCents: number;
}

/**
 * Strictly separates client expenditure from freelancer withdrawable earnings in integer cents.
 * Only verified escrow settlements (milestone / service_order) where counterpartyId === userId
 * contribute to withdrawable freelancer balance.
 */
export function computeWalletBalance(params: {
  transactions: TransactionRecord[];
  withdrawals: WithdrawalRequest[];
  userId: string;
}): WalletBalanceSummary {
  const { transactions, withdrawals, userId } = params;

  let clientSpendCents = 0;
  let clientRefundsCents = 0;
  let freelancerGrossCents = 0;
  let freelancerNetCents = 0;

  for (const tx of transactions) {
    const amountCents = toCents(tx.amount);
    const feeCents = toCents(tx.platformFee ?? 0);
    const explicitNetCents = typeof tx.netAmount === 'number' && Number.isFinite(tx.netAmount) ? toCents(tx.netAmount) : null;

    if (tx.status === 'verified' && tx.userId === userId && tx.type !== 'withdrawal' && tx.type !== 'refund') {
      clientSpendCents += amountCents;
    }

    if ((tx.status === 'refunded' || (tx.status === 'verified' && tx.type === 'refund')) && tx.userId === userId) {
      clientRefundsCents += amountCents;
    }

    if (
      tx.status === 'verified' &&
      tx.counterpartyId === userId &&
      ESCROW_TRANSACTION_TYPES.has(tx.type)
    ) {
      freelancerGrossCents += amountCents;
      const earnedCents = explicitNetCents !== null ? explicitNetCents : Math.max(0, amountCents - feeCents);
      freelancerNetCents += Math.max(0, earnedCents);
    }
  }

  let pendingWithdrawalCents = 0;
  let paidWithdrawalCents = 0;

  for (const w of withdrawals) {
    if (w.userId !== userId) continue;
    const wCents = toCents(w.amount);
    if (w.status === 'pending' || w.status === 'approved') {
      pendingWithdrawalCents += wCents;
    } else if (w.status === 'paid') {
      paidWithdrawalCents += wCents;
    }
  }

  const availableBalanceCents = Math.max(0, freelancerNetCents - pendingWithdrawalCents - paidWithdrawalCents);

  return {
    totalClientSpend: fromCents(clientSpendCents),
    totalClientRefunds: fromCents(clientRefundsCents),
    netClientSpend: fromCents(Math.max(0, clientSpendCents - clientRefundsCents)),
    totalFreelancerGrossEarned: fromCents(freelancerGrossCents),
    totalFreelancerFeesPaid: fromCents(Math.max(0, freelancerGrossCents - freelancerNetCents)),
    totalFreelancerNetEarned: fromCents(freelancerNetCents),
    pendingWithdrawals: fromCents(pendingWithdrawalCents),
    paidWithdrawals: fromCents(paidWithdrawalCents),
    availableBalance: fromCents(availableBalanceCents),
    availableBalanceCents,
  };
}

export interface AdminLedgerSummary {
  verifiedCount: number;
  totalGmv: number;
  netPlatformRevenue: number;
  totalFreelancerPayoutsEarned: number;
  avgOrderValue: number;
  effectiveTakeRate: string;
  pendingWithdrawalCount: number;
  pendingWithdrawalSum: number;
  paidWithdrawalSum: number;
  refundFailCount: number;
  refundFailSum: number;
}

/**
 * Shared integer-cent aggregation for Admin Overview and Admin Finance Dashboard
 * so platform GMV, net revenue, freelancer earnings, and withdrawal liabilities match identically.
 */
export function aggregateAdminLedger(params: {
  transactions: TransactionRecord[];
  withdrawals: WithdrawalRequest[];
  convertAmount?: (amount: number, fromCurrency?: string, toCurrency?: string) => number;
  targetCurrency?: string;
}): AdminLedgerSummary {
  const { transactions, withdrawals, convertAmount, targetCurrency = 'USD' } = params;
  const cvt = (val: number, cur?: string) =>
    convertAmount ? convertAmount(Number(val) || 0, cur || 'USD', targetCurrency) : Number(val) || 0;

  let verifiedCount = 0;
  let totalGmvCents = 0;
  let netPlatformRevCents = 0;
  let freelancerEarnedCents = 0;
  let refundFailCount = 0;
  let refundFailCents = 0;

  for (const t of transactions) {
    if (t.status === 'verified' && t.type !== 'refund' && t.type !== 'withdrawal') {
      verifiedCount += 1;
      const amtCents = toCents(cvt(t.amount, t.currency));
      totalGmvCents += amtCents;

      const feeRaw = Number(t.platformFee) || 0;
      const feeCents = toCents(cvt(feeRaw, t.currency));

      if (ESCROW_TRANSACTION_TYPES.has(t.type)) {
        // Legacy records where platformFee was omitted fall back to amt - netAmount
        const netRaw = typeof t.netAmount === 'number' && Number.isFinite(t.netAmount) ? t.netAmount : 0;
        const netCents = toCents(cvt(netRaw, t.currency));
        const resolvedFeeCents = feeCents > 0 ? feeCents : Math.max(0, amtCents - netCents);
        const resolvedNetCents = netRaw > 0 ? netCents : Math.max(0, amtCents - resolvedFeeCents);
        netPlatformRevCents += resolvedFeeCents;
        freelancerEarnedCents += resolvedNetCents;
      } else if (DIRECT_REVENUE_TRANSACTION_TYPES.has(t.type)) {
        // Direct platform purchases belong 100% to platform revenue — never freelancer payouts.
        netPlatformRevCents += feeCents > 0 ? feeCents : amtCents;
      } else if (feeCents > 0) {
        netPlatformRevCents += feeCents;
      }
    } else if (t.status === 'refunded' || t.status === 'failed' || (t.status === 'verified' && t.type === 'refund')) {
      refundFailCount += 1;
      refundFailCents += toCents(cvt(t.amount, t.currency));
    }
  }

  let pendingWithdrawalCount = 0;
  let pendingWithdrawalCents = 0;
  let paidWithdrawalCents = 0;

  for (const w of withdrawals) {
    const wCents = toCents(cvt(w.amount, w.currency));
    if (w.status === 'pending' || w.status === 'approved') {
      pendingWithdrawalCount += 1;
      pendingWithdrawalCents += wCents;
    } else if (w.status === 'paid') {
      paidWithdrawalCents += wCents;
    }
  }

  const totalGmv = fromCents(totalGmvCents);
  const netPlatformRevenue = fromCents(netPlatformRevCents);
  const effectiveTakeRate = totalGmvCents > 0 ? ((netPlatformRevCents / totalGmvCents) * 100).toFixed(1) : '0.0';
  const avgOrderValue = verifiedCount > 0 ? fromCents(Math.round(totalGmvCents / verifiedCount)) : 0;

  return {
    verifiedCount,
    totalGmv,
    netPlatformRevenue,
    totalFreelancerPayoutsEarned: fromCents(freelancerEarnedCents),
    avgOrderValue,
    effectiveTakeRate,
    pendingWithdrawalCount,
    pendingWithdrawalSum: fromCents(pendingWithdrawalCents),
    paidWithdrawalSum: fromCents(paidWithdrawalCents),
    refundFailCount,
    refundFailSum: fromCents(refundFailCents),
  };
}

export interface TransactionBalanceCheck {
  balanced: boolean;
  amountCents: number;
  feeCents: number;
  netCents: number;
  varianceCents: number;
  reason?: string;
}

/**
 * Verify a single transaction balances strictly to the exact cent.
 * - Escrow & direct revenue: amount === platformFee + netAmount
 * - Withdrawals & refunds: amount > 0, fees >= 0, fees <= amount
 */
export function checkTransactionBalance(tx: TransactionRecord): TransactionBalanceCheck {
  const amountCents = toCents(tx.amount);
  const feeCents = toCents(tx.platformFee ?? 0);
  const netCents = toCents(tx.netAmount ?? 0);

  if (amountCents < 0 || feeCents < 0 || netCents < 0) {
    return {
      balanced: false,
      amountCents,
      feeCents,
      netCents,
      varianceCents: amountCents - (feeCents + netCents),
      reason: 'Negative monetary value detected.',
    };
  }

  if (tx.type === 'withdrawal' || tx.type === 'refund') {
    if (feeCents > amountCents || netCents > amountCents) {
      return {
        balanced: false,
        amountCents,
        feeCents,
        netCents,
        varianceCents: amountCents - (feeCents + netCents),
        reason: 'Fee or net amount exceeds total transaction amount.',
      };
    }
    return { balanced: true, amountCents, feeCents, netCents, varianceCents: 0 };
  }

  if (ESCROW_TRANSACTION_TYPES.has(tx.type)) {
    if (!tx.counterpartyId || tx.counterpartyId === tx.userId) {
      return {
        balanced: false,
        amountCents,
        feeCents,
        netCents,
        varianceCents: amountCents - (feeCents + netCents),
        reason: 'Escrow transaction is missing a valid distinct freelancer beneficiary.',
      };
    }
  }

  const varianceCents = amountCents - (feeCents + netCents);
  if (varianceCents !== 0) {
    return {
      balanced: false,
      amountCents,
      feeCents,
      netCents,
      varianceCents,
      reason: `Ledger imbalance of ${fromCents(varianceCents).toFixed(2)} (${tx.currency}).`,
    };
  }

  return { balanced: true, amountCents, feeCents, netCents, varianceCents: 0 };
}

export type ReconciliationCategory =
  | 'beneficiary'
  | 'duplicate_payout'
  | 'balance_variance'
  | 'commission_error'
  | 'unauthorized_withdrawal';

export interface ReconciliationIssue {
  category: ReconciliationCategory;
  severity: 'critical';
  recordId: string;
  detail: string;
}

export interface ReconciliationReport {
  reconciled: boolean;
  checkedTransactions: number;
  checkedWithdrawals: number;
  checkedOrders: number;
  checkedWallets: number;
  totalVarianceCents: number;
  totalVariance: number;
  checks: {
    zeroIncorrectBeneficiaries: boolean;
    zeroDuplicatePayouts: boolean;
    zeroUnexplainedBalances: boolean;
    zeroCommissionErrors: boolean;
    zeroUnauthorizedWithdrawals: boolean;
    fullReconciliation: boolean;
  };
  issues: ReconciliationIssue[];
}

/**
 * Zero-tolerance full platform financial reconciliation audit across transactions,
 * withdrawals, service orders, and per-user wallets (exact integer-cent math).
 */
export function reconcilePlatformLedger(params: {
  transactions: TransactionRecord[];
  withdrawals: WithdrawalRequest[];
  serviceOrders?: Array<{
    id: string;
    sellerId: string;
    buyerId: string;
    amount: number;
    platformFee?: number;
    netSellerAmount?: number;
    currency?: string;
  }>;
}): ReconciliationReport {
  const { transactions, withdrawals, serviceOrders = [] } = params;
  const issues: ReconciliationIssue[] = [];

  // 1. Check duplicate idempotency keys & duplicate withdrawal ledger payouts
  const seenIdemKeys = new Map<string, string>();
  const seenWdPayouts = new Set<string>();

  let verifiedGmvCents = 0;
  let verifiedRevenueCents = 0;
  let verifiedFreelancerCents = 0;

  for (const tx of transactions) {
    if (tx.idempotencyKey) {
      const priorId = seenIdemKeys.get(tx.idempotencyKey);
      if (priorId && priorId !== tx.id) {
        issues.push({
          category: 'duplicate_payout',
          severity: 'critical',
          recordId: tx.id,
          detail: `Duplicate idempotency key "${tx.idempotencyKey}" also used by ${priorId}.`,
        });
      } else {
        seenIdemKeys.set(tx.idempotencyKey, tx.id);
      }
    }

    if (tx.type === 'withdrawal' && tx.referenceId) {
      if (seenWdPayouts.has(tx.referenceId)) {
        issues.push({
          category: 'duplicate_payout',
          severity: 'critical',
          recordId: tx.id,
          detail: `Duplicate payout ledger entry recorded for withdrawal ${tx.referenceId}.`,
        });
      } else {
        seenWdPayouts.add(tx.referenceId);
      }
    }

    const bal = checkTransactionBalance(tx);
    if (!bal.balanced) {
      const isBeneficiaryIssue =
        ESCROW_TRANSACTION_TYPES.has(tx.type) && (!tx.counterpartyId || tx.counterpartyId === tx.userId);
      issues.push({
        category: isBeneficiaryIssue ? 'beneficiary' : 'commission_error',
        severity: 'critical',
        recordId: tx.id,
        detail: bal.reason || 'Transaction failed balance check.',
      });
    }

    if (tx.status === 'verified' && tx.type !== 'refund' && tx.type !== 'withdrawal') {
      verifiedGmvCents += bal.amountCents;
      if (ESCROW_TRANSACTION_TYPES.has(tx.type)) {
        verifiedRevenueCents += bal.feeCents;
        verifiedFreelancerCents += bal.netCents;
      } else if (DIRECT_REVENUE_TRANSACTION_TYPES.has(tx.type)) {
        verifiedRevenueCents += bal.feeCents > 0 ? bal.feeCents : bal.amountCents;
      } else {
        verifiedRevenueCents += bal.feeCents;
      }
    }
  }

  // 2. Cross-verify service order beneficiaries & amounts against escrow transactions
  const orderMap = new Map(serviceOrders.map((o) => [o.id, o]));
  for (const order of serviceOrders) {
    if (order.sellerId === order.buyerId) {
      issues.push({
        category: 'beneficiary',
        severity: 'critical',
        recordId: order.id,
        detail: `Service order ${order.id} has identical buyer and seller (${order.sellerId}).`,
      });
    }
    const orderFeeCents = toCents(order.platformFee ?? 0);
    const orderNetCents = toCents(order.netSellerAmount ?? 0);
    const orderAmtCents = toCents(order.amount);
    if (order.platformFee !== undefined && order.netSellerAmount !== undefined && orderAmtCents !== orderFeeCents + orderNetCents) {
      issues.push({
        category: 'commission_error',
        severity: 'critical',
        recordId: order.id,
        detail: `Service order ${order.id} fee + net (${fromCents(orderFeeCents + orderNetCents).toFixed(2)}) != amount (${fromCents(orderAmtCents).toFixed(2)}).`,
      });
    }
  }
  for (const tx of transactions) {
    if (tx.type === 'service_order' && tx.referenceId && orderMap.has(tx.referenceId)) {
      const order = orderMap.get(tx.referenceId)!;
      if (tx.counterpartyId && tx.counterpartyId !== order.sellerId) {
        issues.push({
          category: 'beneficiary',
          severity: 'critical',
          recordId: tx.id,
          detail: `Transaction ${tx.id} beneficiary (${tx.counterpartyId}) does not match order seller (${order.sellerId}).`,
        });
      }
      if (toCents(tx.amount) !== toCents(order.amount)) {
        issues.push({
          category: 'balance_variance',
          severity: 'critical',
          recordId: tx.id,
          detail: `Transaction ${tx.id} amount (${fromCents(toCents(tx.amount)).toFixed(2)}) does not match order amount (${fromCents(toCents(order.amount)).toFixed(2)}).`,
        });
      }
    }
  }

  // 3. Check all withdrawals for missing payout details, invalid amount, missing payout reference, or over-withdrawal
  const walletUserIds = new Set<string>();
  for (const tx of transactions) {
    if (tx.counterpartyId) walletUserIds.add(tx.counterpartyId);
  }
  for (const w of withdrawals) {
    walletUserIds.add(w.userId);
    const wCents = toCents(w.amount);
    if (wCents < 500) {
      issues.push({
        category: 'unauthorized_withdrawal',
        severity: 'critical',
        recordId: w.id,
        detail: `Withdrawal ${w.id} is below the $5.00 minimum (${fromCents(wCents).toFixed(2)}).`,
      });
    }
    if (!w.accountDetails || w.accountDetails.trim().length < 6) {
      issues.push({
        category: 'beneficiary',
        severity: 'critical',
        recordId: w.id,
        detail: `Withdrawal ${w.id} is missing verified payout account details.`,
      });
    }
    if (w.status === 'paid' && (!w.adminNote || w.adminNote.trim().length < 4)) {
      issues.push({
        category: 'unauthorized_withdrawal',
        severity: 'critical',
        recordId: w.id,
        detail: `Paid withdrawal ${w.id} is missing a settlement reference note.`,
      });
    }
  }

  // 4. Verify no freelancer wallet is over-withdrawn (earned < pending + approved + paid)
  for (const uid of walletUserIds) {
    let earnedCents = 0;
    for (const tx of transactions) {
      if (tx.status === 'verified' && tx.counterpartyId === uid && ESCROW_TRANSACTION_TYPES.has(tx.type)) {
        const netCents = typeof tx.netAmount === 'number' ? toCents(tx.netAmount) : Math.max(0, toCents(tx.amount) - toCents(tx.platformFee ?? 0));
        earnedCents += Math.max(0, netCents);
      }
    }
    let committedCents = 0;
    for (const w of withdrawals) {
      if (w.userId === uid && (w.status === 'pending' || w.status === 'approved' || w.status === 'paid')) {
        committedCents += toCents(w.amount);
      }
    }
    if (committedCents > earnedCents) {
      issues.push({
        category: 'unauthorized_withdrawal',
        severity: 'critical',
        recordId: uid,
        detail: `User ${uid} committed withdrawals (${fromCents(committedCents).toFixed(2)}) exceed verified net earnings (${fromCents(earnedCents).toFixed(2)}).`,
      });
    }
  }

  // 5. Global reconciliation invariant: GMV === Revenue + Freelancer Net Earned
  const totalVarianceCents = verifiedGmvCents - (verifiedRevenueCents + verifiedFreelancerCents);
  if (totalVarianceCents !== 0) {
    issues.push({
      category: 'balance_variance',
      severity: 'critical',
      recordId: 'GLOBAL_LEDGER',
      detail: `Global GMV variance of ${fromCents(totalVarianceCents).toFixed(2)} detected.`,
    });
  }

  const hasCat = (cat: ReconciliationCategory) => issues.some((i) => i.category === cat);
  const checks = {
    zeroIncorrectBeneficiaries: !hasCat('beneficiary'),
    zeroDuplicatePayouts: !hasCat('duplicate_payout'),
    zeroUnexplainedBalances: !hasCat('balance_variance'),
    zeroCommissionErrors: !hasCat('commission_error'),
    zeroUnauthorizedWithdrawals: !hasCat('unauthorized_withdrawal'),
    fullReconciliation: issues.length === 0 && totalVarianceCents === 0,
  };

  return {
    reconciled: checks.fullReconciliation,
    checkedTransactions: transactions.length,
    checkedWithdrawals: withdrawals.length,
    checkedOrders: serviceOrders.length,
    checkedWallets: walletUserIds.size,
    totalVarianceCents,
    totalVariance: fromCents(totalVarianceCents),
    checks,
    issues,
  };
}
