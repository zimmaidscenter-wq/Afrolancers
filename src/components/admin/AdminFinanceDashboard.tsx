import React, { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  CreditCard,
  DollarSign,
  Download,
  Filter,
  Landmark,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import type {
  CurrencyCode,
  MonetisationConfig,
  Project,
  ServiceOrder,
  TransactionRecord,
  WithdrawalRequest,
} from '../../types/marketplace';
import { aggregateAdminLedger, reconcilePlatformLedger } from '../../lib/financialMath';

interface AdminFinanceDashboardProps {
  transactions: TransactionRecord[];
  withdrawals: WithdrawalRequest[];
  projects: Project[];
  serviceOrders: ServiceOrder[];
  monetisation: MonetisationConfig;
  selectedCurrency: CurrencyCode;
  convertAmount: (amount: number, fromCurrency?: string, toCurrency?: string) => number;
  formatMoney: (amount: number, sourceCurrency?: string) => string;
  onExportCsv: () => void;
  onProcessWithdrawal: (w: WithdrawalRequest, status: 'paid' | 'rejected', payoutRef?: string) => Promise<void>;
}

const STREAM_LABELS: Record<string, string> = {
  milestone: 'Project Milestones',
  service_order: 'Service Gig Orders',
  subscription: 'Monthly / Annual Subscriptions',
  proposal_tokens: 'Proposal Token Packs',
  ai_credits: 'AI Credit Packages',
  featured_listing: 'Featured Profile / Job / Gig',
  portfolio_promotion: 'Portfolio Promotions',
  corporate_package: 'Corporate Hiring Suites',
  verification_service: 'Premium Verification',
  ad_campaign: 'Advertising Placements',
};

const GATEWAY_LABELS: Record<string, { label: string; color: string }> = {
  stripe: { label: 'Stripe', color: '#635BFF' },
  paypal: { label: 'PayPal', color: '#0070BA' },
  paynow: { label: 'Paynow', color: '#059669' },
  paystack: { label: 'Paystack', color: '#0AA5DB' },
  flutterwave: { label: 'Flutterwave', color: '#F59E0B' },
  dpo: { label: 'DPO Pay', color: '#10B981' },
  adyen: { label: 'Adyen', color: '#0ABF53' },
  dlocal: { label: 'dLocal', color: '#F97316' },
  razorpay: { label: 'Razorpay', color: '#3395FF' },
  xendit: { label: 'Xendit', color: '#1D4ED8' },
  airwallex: { label: 'Airwallex', color: '#E11D48' },
  pesapal: { label: 'Pesapal', color: '#0284C7' },
  pesepay: { label: 'Pesepay', color: '#0D9488' },
};

export const AdminFinanceDashboard: React.FC<AdminFinanceDashboardProps> = ({
  transactions,
  withdrawals,
  projects,
  serviceOrders,
  monetisation,
  selectedCurrency,
  convertAmount,
  formatMoney,
  onExportCsv,
  onProcessWithdrawal,
}) => {
  const [txSearch, setTxSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [providerFilter, setProviderFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [busyWithdrawalId, setBusyWithdrawalId] = useState('');
  const [payoutRefs, setPayoutRefs] = useState<Record<string, string>>({});

  const reconciliation = useMemo(
    () => reconcilePlatformLedger({ transactions, withdrawals, serviceOrders }),
    [transactions, withdrawals, serviceOrders],
  );

  const finance = useMemo(() => {
    const verifiedTxs = transactions.filter((t) => t.status === 'verified' && t.type !== 'refund' && t.type !== 'withdrawal');
    const summary = aggregateAdminLedger({
      transactions,
      withdrawals,
      convertAmount,
      targetCurrency: selectedCurrency,
    });

    const activeProjectValue = projects
      .filter((p) => p.status === 'active')
      .reduce((sum, p) => sum + convertAmount(Number(p.budget) || 0, p.currency || 'USD', selectedCurrency), 0);

    const activeOrdersValue = serviceOrders
      .filter((o) => ['in_progress', 'delivered', 'revision_requested'].includes(o.status))
      .reduce((sum, o) => sum + convertAmount(Number(o.amount) || 0, o.currency || 'USD', selectedCurrency), 0);

    const escrowCommitment = activeProjectValue + activeOrdersValue;
    const pendingWithdrawalsList = withdrawals.filter((w) => w.status === 'pending' || w.status === 'approved');

    // Revenue by stream
    const streamTotals = new Map<string, { volume: number; count: number }>();
    Object.keys(STREAM_LABELS).forEach((k) => streamTotals.set(k, { volume: 0, count: 0 }));
    verifiedTxs.forEach((t) => {
      const cur = streamTotals.get(t.type) || { volume: 0, count: 0 };
      cur.volume += convertAmount(Number(t.amount) || 0, t.currency || 'USD', selectedCurrency);
      cur.count += 1;
      streamTotals.set(t.type, cur);
    });
    const sortedStreams = Array.from(streamTotals.entries()).sort((a, b) => b[1].volume - a[1].volume);
    const maxStreamVol = Math.max(1, ...sortedStreams.map((s) => s[1].volume));

    // Gateway split
    const gatewayTotals = new Map<string, { volume: number; count: number }>();
    Object.keys(GATEWAY_LABELS).forEach((g) => gatewayTotals.set(g, { volume: 0, count: 0 }));
    verifiedTxs.forEach((t) => {
      const p = (t.provider || 'stripe').toLowerCase();
      const cur = gatewayTotals.get(p) || { volume: 0, count: 0 };
      cur.volume += convertAmount(Number(t.amount) || 0, t.currency || 'USD', selectedCurrency);
      cur.count += 1;
      gatewayTotals.set(p, cur);
    });
    const maxGatewayVol = Math.max(1, ...Array.from(gatewayTotals.values()).map((v) => v.volume));

    // Currency mix
    const currencyCounts = new Map<string, { count: number; nativeVolume: number }>();
    verifiedTxs.forEach((t) => {
      const c = (t.currency || 'USD').toUpperCase();
      const cur = currencyCounts.get(c) || { count: 0, nativeVolume: 0 };
      cur.count += 1;
      cur.nativeVolume += Number(t.amount) || 0;
      currencyCounts.set(c, cur);
    });
    const currencyMix = Array.from(currencyCounts.entries()).sort((a, b) => b[1].count - a[1].count);

    return {
      ...summary,
      escrowCommitment,
      pendingWithdrawalsList,
      sortedStreams,
      maxStreamVol,
      gatewayTotals: Array.from(gatewayTotals.entries()),
      maxGatewayVol,
      currencyMix,
    };
  }, [transactions, withdrawals, projects, serviceOrders, convertAmount, selectedCurrency]);

  const filteredTransactions = useMemo(() => {
    const q = txSearch.trim().toLowerCase();
    return transactions.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (providerFilter !== 'all' && (t.provider || '').toLowerCase() !== providerFilter) return false;
      if (typeFilter !== 'all' && t.type !== typeFilter) return false;
      if (q) {
        const hay = [t.id, t.type, t.provider, t.currency, t.userId, t.counterpartyId || '', t.providerTxId || '', t.invoiceNumber || '']
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [transactions, txSearch, statusFilter, providerFilter, typeFilter]);

  return (
    <div className="space-y-6">
      {/* Finance Header */}
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[var(--brand-accent)] flex items-center gap-1.5">
            <Landmark className="w-4 h-4" />
            <span>Platform Treasury &amp; Financial Ledger ({selectedCurrency})</span>
          </p>
          <h2 className="font-display text-xl font-bold text-[#111111] dark:text-white mt-0.5">
            Revenue Streams, Gateway Flows &amp; Payout Operations
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="px-3 py-2 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800 font-mono">
            Commissions: {monetisation.tierCommissions?.free ?? 10}% / {monetisation.tierCommissions?.pro ?? 8}% / {monetisation.tierCommissions?.elite ?? 5}%
          </span>
          <button
            type="button"
            onClick={onExportCsv}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#111111] dark:bg-white text-white dark:text-[#111111] font-semibold rounded-xl"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Ledger CSV</span>
          </button>
        </div>
      </div>

      {/* Zero-Tolerance Launch Reconciliation Board */}
      <div
        className={`rounded-2xl border p-5 space-y-4 ${
          reconciliation.reconciled
            ? 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900'
            : 'bg-red-50/70 dark:bg-red-950/20 border-red-200 dark:border-red-900'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck
              className={`w-5 h-5 ${
                reconciliation.reconciled ? 'text-emerald-600 dark:text-emerald-400' : 'text-[var(--brand-accent)]'
              }`}
            />
            <div>
              <h3 className="font-display text-sm font-bold text-[#111111] dark:text-white">
                Zero-Tolerance Financial Reconciliation Audit
              </h3>
              <p className="text-[11px] text-neutral-600 dark:text-neutral-300 font-mono">
                {reconciliation.checkedTransactions} tx &middot; {reconciliation.checkedWithdrawals} payouts &middot;{' '}
                {reconciliation.checkedOrders} orders &middot; {reconciliation.checkedWallets} wallets &middot; Variance:{' '}
                {formatMoney(reconciliation.totalVariance, 'USD')}
              </p>
            </div>
          </div>
          <span
            className={`px-3 py-1 rounded-lg font-mono text-[11px] font-bold uppercase self-start sm:self-auto ${
              reconciliation.reconciled
                ? 'bg-emerald-600 text-white'
                : 'bg-[var(--brand-accent)] text-white'
            }`}
          >
            {reconciliation.reconciled ? '100% Reconciled' : `${reconciliation.issues.length} Issue(s) Found`}
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
          {[
            ['Zero incorrect beneficiary payments', reconciliation.checks.zeroIncorrectBeneficiaries],
            ['Zero duplicate payouts', reconciliation.checks.zeroDuplicatePayouts],
            ['Zero unexplained balance differences', reconciliation.checks.zeroUnexplainedBalances],
            ['Zero commission calculation errors', reconciliation.checks.zeroCommissionErrors],
            ['Zero unauthorised withdrawals', reconciliation.checks.zeroUnauthorizedWithdrawals],
            ['100% financial reconciliation', reconciliation.checks.fullReconciliation],
          ].map(([label, ok]) => (
            <div
              key={String(label)}
              className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white/80 dark:bg-neutral-900/70 border border-neutral-200/70 dark:border-neutral-800"
            >
              <CheckCircle2 className={`w-4 h-4 shrink-0 ${ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-[var(--brand-accent)]'}`} />
              <span className="font-medium text-[#111111] dark:text-white">{label}</span>
            </div>
          ))}
        </div>
        {reconciliation.issues.length > 0 && (
          <div className="space-y-1.5 text-[11px] max-h-40 overflow-y-auto">
            {reconciliation.issues.slice(0, 15).map((issue, idx) => (
              <div
                key={`${issue.recordId}_${idx}`}
                className="px-3 py-2 rounded-lg bg-white dark:bg-neutral-900 border border-red-200 dark:border-red-900 font-mono text-red-800 dark:text-red-300"
              >
                [{issue.category}] {issue.recordId}: {issue.detail}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Top 4 Financial KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
            <span>Verified Gross Volume (GMV)</span>
            <DollarSign className="w-4 h-4 text-[var(--brand-accent)]" />
          </div>
          <p className="font-mono text-2xl font-bold text-[#111111] dark:text-white tabular-nums">
            {formatMoney(finance.totalGmv, selectedCurrency)}
          </p>
          <p className="text-xs text-neutral-600 dark:text-neutral-300">
            {finance.verifiedCount} settled &middot; Avg {formatMoney(finance.avgOrderValue, selectedCurrency)}
          </p>
        </div>

        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
            <span>Net Platform Revenue</span>
            <ArrowUpRight className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatMoney(finance.netPlatformRevenue, selectedCurrency)}
          </p>
          <p className="text-xs text-neutral-600 dark:text-neutral-300">
            Effective take rate: <span className="font-mono font-bold">{finance.effectiveTakeRate}%</span>
          </p>
        </div>

        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
            <span>Active Contract &amp; Order Scope</span>
            <Wallet className="w-4 h-4 text-[var(--brand-accent)]" />
          </div>
          <p className="font-mono text-2xl font-bold text-[#111111] dark:text-white tabular-nums">
            {formatMoney(finance.escrowCommitment, selectedCurrency)}
          </p>
          <p className="text-xs text-neutral-600 dark:text-neutral-300">
            Freelancer net earned: {formatMoney(finance.totalFreelancerPayoutsEarned, selectedCurrency)}
          </p>
        </div>

        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
            <span>Payouts &amp; Refunds</span>
            <ArrowDownRight className="w-4 h-4 text-[var(--brand-accent)]" />
          </div>
          <p className="font-mono text-2xl font-bold text-[var(--brand-accent)] tabular-nums">
            {formatMoney(finance.pendingWithdrawalSum, selectedCurrency)}
          </p>
          <p className="text-xs text-neutral-600 dark:text-neutral-300">
            {finance.pendingWithdrawalsList.length} pending &middot; Paid {formatMoney(finance.paidWithdrawalSum, selectedCurrency)} &middot; {finance.refundFailCount} refunds/fails
          </p>
        </div>
      </div>

      {/* Monetisation Streams + Payment Gateway Volume Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
          <h3 className="font-display text-base font-bold text-[#111111] dark:text-white">
            10-Stream Revenue Volume Breakdown
          </h3>
          <div className="space-y-3 text-xs">
            {finance.sortedStreams.map(([key, val]) => (
              <div key={key} className="space-y-1">
                <div className="flex justify-between gap-2 font-medium text-[#111111] dark:text-neutral-200">
                  <span>
                    {STREAM_LABELS[key] || key}{' '}
                    <span className="text-neutral-400 font-mono">({val.count})</span>
                  </span>
                  <span className="font-mono font-bold tabular-nums">
                    {formatMoney(val.volume, selectedCurrency)}
                  </span>
                </div>
                <svg className="w-full h-2 rounded-full bg-[#F5F5F5] dark:bg-neutral-800" viewBox="0 0 100 4" preserveAspectRatio="none">
                  <rect
                    width={val.volume > 0 ? Math.max(4, (val.volume / finance.maxStreamVol) * 100) : 0}
                    height="4"
                    fill="var(--brand-accent)"
                    rx="2"
                  />
                </svg>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-[#111111] dark:text-white flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-[var(--brand-accent)]" />
              <span>Gateway Volume Split</span>
            </h3>
            <div className="space-y-3 text-xs">
              {finance.gatewayTotals.map(([gw, val]) => {
                const meta = GATEWAY_LABELS[gw] || { label: gw.toUpperCase(), color: '#525252' };
                return (
                  <div key={gw} className="space-y-1">
                    <div className="flex justify-between gap-2 font-medium text-[#111111] dark:text-neutral-200">
                      <span>
                        {meta.label} <span className="text-neutral-400 font-mono">({val.count})</span>
                      </span>
                      <span className="font-mono font-bold tabular-nums">
                        {formatMoney(val.volume, selectedCurrency)}
                      </span>
                    </div>
                    <svg className="w-full h-2 rounded-full bg-[#F5F5F5] dark:bg-neutral-800" viewBox="0 0 100 4" preserveAspectRatio="none">
                      <rect
                        width={val.volume > 0 ? Math.max(4, (val.volume / finance.maxGatewayVol) * 100) : 0}
                        height="4"
                        fill={meta.color}
                        rx="2"
                      />
                    </svg>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3 text-xs">
            <h3 className="font-display text-base font-bold text-[#111111] dark:text-white">
              Settlement Currency Mix
            </h3>
            {finance.currencyMix.length === 0 ? (
              <p className="text-neutral-500 dark:text-neutral-400">No verified multi-currency settlements yet.</p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {finance.currencyMix.map(([cur, info]) => (
                  <div key={cur} className="p-2.5 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800/70">
                    <p className="font-mono font-bold text-[#111111] dark:text-white">{cur}</p>
                    <p className="font-mono text-[11px] text-neutral-600 dark:text-neutral-300 tabular-nums">
                      {info.nativeVolume.toLocaleString(undefined, { maximumFractionDigits: 2 })} ({info.count})
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Pending Withdrawal Approvals Queue */}
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4 text-xs">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-base font-bold text-[#111111] dark:text-white">
            Pending Withdrawal &amp; Payout Approvals ({finance.pendingWithdrawalsList.length})
          </h3>
          <span className="font-mono font-bold text-[var(--brand-accent)]">
            {formatMoney(finance.pendingWithdrawalSum, selectedCurrency)} queued
          </span>
        </div>
        {finance.pendingWithdrawalsList.length === 0 ? (
          <p className="text-neutral-500 dark:text-neutral-400 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>All freelancer withdrawal requests are settled.</span>
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {finance.pendingWithdrawalsList.map((w) => (
              <div
                key={w.id}
                className="p-3.5 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800/70 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="font-bold text-[#111111] dark:text-white truncate">
                    {w.userName || w.userId} &middot;{' '}
                    <span className="font-mono">{formatMoney(w.amount, w.currency)}</span>
                  </p>
                  <p className="text-neutral-500 dark:text-neutral-400 truncate">
                    {w.method}{w.accountDetails ? ` (${w.accountDetails})` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <input
                    type="text"
                    value={payoutRefs[w.id] ?? ''}
                    onChange={(e) => setPayoutRefs((prev) => ({ ...prev, [w.id]: e.target.value }))}
                    placeholder="Transfer ref..."
                    className="w-28 px-2 py-1.5 text-[11px] font-mono border border-neutral-300 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                  />
                  <button
                    type="button"
                    disabled={busyWithdrawalId === w.id || (payoutRefs[w.id] ?? '').trim().length < 4}
                    onClick={async () => {
                      setBusyWithdrawalId(w.id);
                      try {
                        await onProcessWithdrawal(w, 'paid', payoutRefs[w.id]);
                        setPayoutRefs((prev) => {
                          const next = { ...prev };
                          delete next[w.id];
                          return next;
                        });
                      } finally {
                        setBusyWithdrawalId('');
                      }
                    }}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-lg disabled:opacity-50"
                  >
                    {busyWithdrawalId === w.id ? 'Processing...' : 'Mark Paid'}
                  </button>
                  <button
                    type="button"
                    disabled={busyWithdrawalId === w.id}
                    onClick={async () => {
                      setBusyWithdrawalId(w.id);
                      try {
                        await onProcessWithdrawal(w, 'rejected');
                      } finally {
                        setBusyWithdrawalId('');
                      }
                    }}
                    className="px-3 py-1.5 border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 font-semibold rounded-lg disabled:opacity-50"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Filterable Financial Ledger Table */}
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4 text-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <h3 className="font-display text-base font-bold text-[#111111] dark:text-white flex items-center gap-2">
            <Filter className="w-4 h-4 text-[var(--brand-accent)]" />
            <span>Financial Transactions Ledger ({filteredTransactions.length})</span>
          </h3>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={txSearch}
              onChange={(e) => setTxSearch(e.target.value)}
              placeholder="Search ref, user ID, type..."
              className="px-3 py-1.5 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2.5 py-1.5 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
            >
              <option value="all">All Statuses</option>
              <option value="verified">Verified</option>
              <option value="pending">Pending</option>
              <option value="failed">Failed</option>
              <option value="refunded">Refunded</option>
            </select>
            <select
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value)}
              className="px-2.5 py-1.5 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
            >
              <option value="all">All Gateways</option>
              {Object.entries(GATEWAY_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-2.5 py-1.5 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
            >
              <option value="all">All Revenue Streams</option>
              {Object.entries(STREAM_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-neutral-200 dark:border-neutral-800 text-[11px] uppercase text-neutral-500 dark:text-neutral-400">
                <th className="py-2 pr-3">ID / Ref</th>
                <th className="py-2 pr-3">Stream</th>
                <th className="py-2 pr-3">Gateway</th>
                <th className="py-2 pr-3 text-right">Amount</th>
                <th className="py-2 pr-3 text-right">Platform Fee</th>
                <th className="py-2 pr-3 text-right">Net Payout</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {filteredTransactions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-neutral-500 dark:text-neutral-400">
                    No ledger records match the active filter.
                  </td>
                </tr>
              ) : (
                filteredTransactions.slice(0, 60).map((t) => (
                  <tr key={t.id}>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-neutral-600 dark:text-neutral-300">
                      {t.id.slice(0, 14)}
                    </td>
                    <td className="py-2.5 pr-3 font-medium text-[#111111] dark:text-white">
                      {STREAM_LABELS[t.type] || t.type}
                    </td>
                    <td className="py-2.5 pr-3 uppercase font-mono text-[11px]">
                      {t.provider}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono font-bold tabular-nums text-[#111111] dark:text-white">
                      {formatMoney(t.amount, t.currency)}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                      {formatMoney(t.platformFee || 0, t.currency)}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-neutral-600 dark:text-neutral-300">
                      {formatMoney(t.netAmount || 0, t.currency)}
                    </td>
                    <td className="py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded uppercase font-mono text-[10px] font-bold ${
                          t.status === 'verified'
                            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                            : t.status === 'failed' || t.status === 'refunded'
                            ? 'bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-300'
                            : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300'
                        }`}
                      >
                        {t.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
