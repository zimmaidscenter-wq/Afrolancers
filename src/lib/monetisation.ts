import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import type { JobPosting, MonetisationConfig, TokenTransactionRecord } from '../types/marketplace';

/**
 * Resolve the effective freelancer commission percentage given subscription tier,
 * category, country, and active promotional campaigns configured in Admin.
 */
export function resolveCommissionRate(params: {
  monetisation: MonetisationConfig;
  subscriptionPlanId?: string;
  category?: string;
  country?: string;
}): { pct: number; sourceLabel: string } {
  const { monetisation, subscriptionPlanId, category, country } = params;
  const tiers = monetisation.tierCommissions || {
    free: monetisation.freelancerCommissionPct ?? 10,
    pro: 8,
    elite: 5,
  };

  let basePct = tiers.free ?? 10;
  let sourceLabel = 'Free Tier (10%)';

  if (subscriptionPlanId === 'freelancer-elite') {
    basePct = tiers.elite ?? 5;
    sourceLabel = `Elite Plan (${basePct}%)`;
  } else if (subscriptionPlanId === 'freelancer-pro') {
    basePct = tiers.pro ?? 8;
    sourceLabel = `Pro Plan (${basePct}%)`;
  } else {
    sourceLabel = `Free Tier (${basePct}%)`;
  }

  const activeOverrides = (monetisation.commissionOverrides || []).filter((o) => o.active);

  // Check matching category, country, or campaign overrides.
  // Pick the most beneficial (lowest) matching override if multiple match, or exact match.
  const matching: Array<{ pct: number; label: string }> = [];

  for (const ovr of activeOverrides) {
    const target = (ovr.matchValue || '').trim().toLowerCase();
    if (ovr.scope === 'category' && category && category.toLowerCase().includes(target)) {
      matching.push({ pct: ovr.commissionPct, label: `${ovr.label} (${ovr.commissionPct}%)` });
    } else if (ovr.scope === 'country' && country && country.toLowerCase().includes(target)) {
      matching.push({ pct: ovr.commissionPct, label: `${ovr.label} (${ovr.commissionPct}%)` });
    } else if (ovr.scope === 'campaign' && (target === 'all' || !target || (category && category.toLowerCase().includes(target)))) {
      matching.push({ pct: ovr.commissionPct, label: `${ovr.label} (${ovr.commissionPct}%)` });
    }
  }

  if (matching.length > 0) {
    // Apply the lowest applicable override or override rate
    matching.sort((a, b) => a.pct - b.pct);
    const best = matching[0];
    if (best.pct <= basePct) {
      return { pct: best.pct, sourceLabel: best.label };
    }
  }

  return { pct: basePct, sourceLabel };
}

/**
 * Compute Proposal Token cost (default 2-10 tokens) for applying to a job,
 * factoring in budget bracket, category modifier, and free client invitations.
 */
export function calculateProposalTokenCost(params: {
  job: Pick<JobPosting, 'budgetMax' | 'budgetMin' | 'category'>;
  monetisation: MonetisationConfig;
  invited?: boolean;
}): { cost: number; reason: string } {
  const { job, monetisation, invited } = params;
  if (invited) {
    return {
      cost: 0,
      reason: 'Client Invitation — Free to respond (0 Proposal Tokens)',
    };
  }

  const cfg = monetisation.proposalTokenConfig;
  const minCost = Math.max(1, cfg?.minApplyCost ?? 2);
  const maxCost = Math.max(minCost, cfg?.maxApplyCost ?? 10);
  const budget = Math.max(Number(job.budgetMax) || 0, Number(job.budgetMin) || 0);

  let baseCost = minCost;
  const thresholds = [...(cfg?.budgetThresholds || [])].sort((a, b) => a.maxBudget - b.maxBudget);
  if (thresholds.length > 0) {
    const matchedBracket = thresholds.find((t) => budget <= t.maxBudget);
    baseCost = matchedBracket ? matchedBracket.cost : thresholds[thresholds.length - 1].cost;
  } else {
    if (budget > 5000) baseCost = 10;
    else if (budget > 2000) baseCost = 8;
    else if (budget > 750) baseCost = 6;
    else if (budget > 250) baseCost = 4;
    else baseCost = 2;
  }

  const catAdj = cfg?.categoryAdjustments?.[job.category] ?? 0;
  const clamped = Math.min(maxCost, Math.max(minCost, Math.round(baseCost + catAdj)));

  return {
    cost: clamped,
    reason: `${clamped} Proposal Tokens (budget & category scale: ${minCost}–${maxCost})`,
  };
}

/**
 * Resolve monthly free Proposal Token allocation for a user's subscription tier.
 */
export function getMonthlyProposalTokenAllowance(
  monetisation: MonetisationConfig,
  subscriptionPlanId?: string,
  accountType?: string,
): number {
  if (accountType !== 'freelancer') return 0;
  const cfg = monetisation.proposalTokenConfig;
  if (subscriptionPlanId === 'freelancer-elite') return cfg?.monthlyElite ?? 100;
  if (subscriptionPlanId === 'freelancer-pro') return cfg?.monthlyPro ?? 50;
  return cfg?.monthlyFree ?? 10;
}

/**
 * Append a transaction history row to /tokenTransactions for transparency & auditing.
 */
export async function logTokenTransaction(entry: Omit<TokenTransactionRecord, 'id' | 'createdAt'>): Promise<void> {
  const id = `ttx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  try {
    await setDoc(doc(db, 'tokenTransactions', id), {
      userId: entry.userId,
      creditType: entry.creditType,
      action: entry.action,
      delta: entry.delta,
      balanceAfter: Math.max(0, entry.balanceAfter),
      referenceId: (entry.referenceId || '').slice(0, 128),
      note: entry.note.slice(0, 300),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Non-blocking token ledger write warning:', err);
  }
}

/**
 * Deep-merge loaded monetisation doc from Firestore with defaults so new nested
 * configuration blocks (tierCommissions, proposalTokenConfig, aiCreditPacks, etc.)
 * are always defined cleanly.
 */
export function mergeMonetisationConfig(
  defaults: MonetisationConfig,
  partial?: Partial<MonetisationConfig> | null,
): MonetisationConfig {
  if (!partial) return defaults;
  return {
    ...defaults,
    ...partial,
    tierCommissions: {
      ...defaults.tierCommissions,
      ...(partial.tierCommissions || {}),
    },
    commissionOverrides: Array.isArray(partial.commissionOverrides)
      ? partial.commissionOverrides
      : defaults.commissionOverrides,
    adPlacementPrices: {
      ...defaults.adPlacementPrices,
      ...(partial.adPlacementPrices || {}),
    },
    aiCreditPacks:
      Array.isArray(partial.aiCreditPacks) && partial.aiCreditPacks.length > 0
        ? partial.aiCreditPacks
        : defaults.aiCreditPacks,
    proposalTokenConfig: {
      ...defaults.proposalTokenConfig,
      ...(partial.proposalTokenConfig || {}),
      budgetThresholds:
        partial.proposalTokenConfig?.budgetThresholds?.length
          ? partial.proposalTokenConfig.budgetThresholds
          : defaults.proposalTokenConfig.budgetThresholds,
      categoryAdjustments: {
        ...defaults.proposalTokenConfig.categoryAdjustments,
        ...(partial.proposalTokenConfig?.categoryAdjustments || {}),
      },
      packs:
        partial.proposalTokenConfig?.packs?.length
          ? partial.proposalTokenConfig.packs
          : defaults.proposalTokenConfig.packs,
    },
    corporatePackages:
      Array.isArray(partial.corporatePackages) && partial.corporatePackages.length > 0
        ? partial.corporatePackages
        : defaults.corporatePackages,
    plans:
      Array.isArray(partial.plans) && partial.plans.length > 0
        ? partial.plans.map((pl) => {
            const defPlan = defaults.plans.find((dp) => dp.id === pl.id);
            return defPlan ? { ...defPlan, ...pl } : pl;
          })
        : defaults.plans,
  };
}
