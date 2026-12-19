import React, { useEffect, useState } from 'react';
import { collection, doc, getDocs, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore';
import { AlertCircle, CheckCircle2, CreditCard, Lock, ShieldAlert, X } from 'lucide-react';
import { authFetch, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { resolveCommissionRate } from '../lib/monetisation';
import { calculateEscrowFees, resolveTransactionLedgerAmounts, type EscrowFeeBreakdown } from '../lib/financialMath';
import { safeHttpUrl } from '../lib/urlSafety';
import type { PaymentProviderId, TransactionType } from '../types/marketplace';
import { useAuth } from '../context/AuthContext';
import { usePlatform } from '../context/PlatformContext';

export interface CheckoutPayload {
  type: Exclude<TransactionType, 'withdrawal' | 'refund'>;
  referenceId: string;
  title: string;
  subtotal: number;
  currency: string;
  counterpartyId?: string;
  category?: string;
  country?: string;
  planId?: string;
  metaNote?: string;
}

interface CheckoutModalProps {
  open: boolean;
  payload: CheckoutPayload | null;
  onClose: () => void;
  onInitiated?: (result: { provider: string; reference: string; checkoutUrl?: string; txId: string }) => void;
  onVerified?: (result: { provider: string; reference: string; txId: string; providerTxId?: string }) => void | Promise<void>;
}

export const CheckoutModal: React.FC<CheckoutModalProps> = ({ open, payload, onClose, onInitiated, onVerified }) => {
  const { firebaseUser, userAccount, isAdmin } = useAuth();
  const { monetisation, providers, formatMoney } = usePlatform();
  const [selectedProvider, setSelectedProvider] = useState<PaymentProviderId>('stripe');
  const [regionFilter, setRegionFilter] = useState<'all' | 'africa' | 'europe' | 'americas' | 'australia' | 'asia'>('all');
  const [couponCode, setCouponCode] = useState('');
  const [couponDiscountPct, setCouponDiscountPct] = useState(0);
  const [couponMessage, setCouponMessage] = useState('');
  const [breakdown, setBreakdown] = useState<EscrowFeeBreakdown | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [errorCode, setErrorCode] = useState('');
  const [verifyMsg, setVerifyMsg] = useState('');
  const [verifiedDone, setVerifiedDone] = useState(false);
  const [successInfo, setSuccessInfo] = useState<{
    checkoutUrl?: string;
    pollUrl?: string;
    reference: string;
    provider: PaymentProviderId;
    txId: string;
  } | null>(null);

  const isProjectEscrow = payload?.type === 'milestone' || payload?.type === 'service_order';

  const resolvedRate = payload
    ? resolveCommissionRate({
        monetisation,
        // Never apply the buyer's plan/country to freelancer commission on escrow transactions
        subscriptionPlanId: isProjectEscrow ? (payload.planId || 'free') : (payload.planId || userAccount?.subscriptionPlanId),
        category: payload.category,
        country: isProjectEscrow ? payload.country : (payload.country || userAccount?.country),
      })
    : { pct: monetisation.freelancerCommissionPct, sourceLabel: 'Standard Tier' };

  const localBreakdown: EscrowFeeBreakdown | null = payload
    ? calculateEscrowFees({
        subtotal: Math.max(0, Number(payload.subtotal) || 0),
        freelancerCommissionPct: isProjectEscrow ? resolvedRate.pct : 0,
        clientFeePct: isProjectEscrow ? monetisation.clientServiceFeePct : 0,
        minCommission: isProjectEscrow ? monetisation.minCommission : 0,
        maxCommission: monetisation.maxCommission,
        couponDiscountPct,
      })
    : null;

  useEffect(() => {
    if (!open || !payload) return;
    setErrorMsg('');
    setErrorCode('');
    setVerifyMsg('');
    setVerifiedDone(false);
    setSuccessInfo(null);
    let cancelled = false;
    fetch('/api/payments/calculate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subtotal: payload.subtotal,
        freelancerCommissionPct: isProjectEscrow ? resolvedRate.pct : 0,
        clientFeePct: isProjectEscrow ? monetisation.clientServiceFeePct : 0,
        minCommission: isProjectEscrow ? monetisation.minCommission : 0,
        maxCommission: monetisation.maxCommission,
        couponDiscountPct,
      }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d && typeof d.totalPayableCents === 'number') setBreakdown(d);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, payload, monetisation, couponDiscountPct, isProjectEscrow, resolvedRate.pct]);

  if (!open || !payload) return null;

  const applyCoupon = async () => {
    setCouponMessage('');
    if (!couponCode.trim()) return;
    try {
      const q = query(
        collection(db, 'coupons'),
        where('code', '==', couponCode.trim().toUpperCase()),
        where('active', '==', true),
      );
      const snap = await getDocs(q);
      if (snap.empty) {
        setCouponDiscountPct(0);
        setCouponMessage('Coupon not found or inactive.');
        return;
      }
      const c = snap.docs[0].data() as { discountPercent: number };
      setCouponDiscountPct(c.discountPercent);
      setCouponMessage(`Applied ${c.discountPercent}% discount.`);
    } catch {
      setCouponMessage('Could not validate coupon right now.');
    }
  };

  const activeBreakdown = breakdown ?? localBreakdown;

  const recordTransaction = async (providerRef: string) => {
    if (!firebaseUser || !activeBreakdown) return '';
    const idempotencyKey = `idem_${firebaseUser.uid.slice(0, 8)}_${payload.type}_${payload.referenceId}_${Date.now()}`;
    const ledger = resolveTransactionLedgerAmounts({
      type: payload.type,
      breakdown: activeBreakdown,
    });
    const invoiceNumber = `INV-${Date.now().toString().slice(-8)}`;
    const txId = `tx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    await setDoc(doc(db, 'transactions', txId), {
      userId: firebaseUser.uid,
      counterpartyId: payload.counterpartyId || '',
      type: payload.type,
      referenceId: payload.referenceId,
      amount: ledger.amount,
      platformFee: ledger.platformFee,
      netAmount: ledger.netAmount,
      currency: payload.currency || 'USD',
      provider: selectedProvider,
      providerTxId: providerRef,
      idempotencyKey,
      status: 'pending',
      invoiceNumber,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return txId;
  };

  const handleCheckout = async () => {
    if (submitting || !activeBreakdown) return;
    if (!firebaseUser) {
      setErrorMsg('Please sign in first to initiate a payment.');
      return;
    }
    setSubmitting(true);
    setErrorMsg('');
    setErrorCode('');
    setVerifyMsg('');

    const idempotencyKey = `idem_${firebaseUser.uid.slice(0, 8)}_${payload.type}_${payload.referenceId}_${Date.now()}`;
    const totalPayable = activeBreakdown.totalPayable;

    try {
      const resp = await authFetch('/api/payments/initiate', {
        method: 'POST',
        body: JSON.stringify({
          provider: selectedProvider,
          amount: totalPayable,
          currency: payload.currency || 'USD',
          description: payload.title,
          idempotencyKey,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        setErrorMsg(json.error || 'Payment initiation could not be completed.');
        setErrorCode(json.code || '');
        setSubmitting(false);
        return;
      }

      let txId = '';
      try {
        txId = await recordTransaction(json.reference || '');
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.CREATE, `transactions/${txId || 'new'}`);
      }

      setSuccessInfo({
        checkoutUrl: json.checkoutUrl,
        pollUrl: json.pollUrl,
        reference: json.reference,
        provider: selectedProvider,
        txId,
      });
      onInitiated?.({ provider: selectedProvider, reference: json.reference, checkoutUrl: json.checkoutUrl, txId });
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Network error initiating payment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogPendingOrder = async () => {
    if (!firebaseUser) return;
    setSubmitting(true);
    setErrorMsg('');
    const manualRef = `REQ-${Date.now().toString().slice(-8)}`;
    try {
      const txId = await recordTransaction(manualRef);
      setSuccessInfo({
        reference: manualRef,
        provider: selectedProvider,
        txId,
      });
      setVerifyMsg(
        'Invoice logged in the platform ledger. Complete gateway credentials or ask an administrator to verify & settle this transaction in Payments & Ledger.',
      );
      onInitiated?.({ provider: selectedProvider, reference: manualRef, txId });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'transactions/pending');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyPayment = async () => {
    if (!successInfo || !firebaseUser) return;
    setVerifying(true);
    setVerifyMsg('');
    try {
      const resp = await authFetch('/api/payments/verify', {
        method: 'POST',
        body: JSON.stringify({
          provider: successInfo.provider,
          reference: successInfo.reference,
          pollUrl: successInfo.pollUrl,
        }),
      });
      const json = await resp.json();
      if (resp.ok && json.verified) {
        if (isAdmin && successInfo.txId) {
          try {
            await updateDoc(doc(db, 'transactions', successInfo.txId), {
              status: 'verified',
              providerTxId: json.providerTxId || successInfo.reference,
              updatedAt: serverTimestamp(),
            });
          } catch {
            // Non-blocking admin ledger status sync
          }
        }
        setVerifiedDone(true);
        setVerifyMsg('Payment verified by gateway! Completing update...');
        await onVerified?.({
          provider: successInfo.provider,
          reference: successInfo.reference,
          txId: successInfo.txId,
          providerTxId: json.providerTxId,
        });
      } else {
        setVerifyMsg(
          json.error ||
            `Gateway status is currently "${json.status || 'pending'}". Complete hosted checkout first, then click Verify Payment again.`,
        );
      }
    } catch (e) {
      setVerifyMsg(e instanceof Error ? e.message : 'Could not verify payment right now.');
    } finally {
      setVerifying(false);
    }
  };

  const activeProviderMeta = providers?.[selectedProvider];

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-5 max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 border-b border-neutral-100 dark:border-neutral-800 pb-4">
          <div>
            <p className="text-xs font-semibold text-[var(--brand-accent)]">Secure Checkout</p>
            <h2 className="font-display text-xl font-bold text-[#111111] dark:text-white mt-0.5">{payload.title}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close checkout" className="p-1.5 rounded-lg hover:bg-[#F5F5F5] dark:hover:bg-neutral-800 text-[#111111] dark:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Provider Selector */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">Select Payment Provider</p>
            <div className="flex flex-wrap gap-1">
              {([
                { id: 'all', label: 'All' },
                { id: 'africa', label: 'Africa' },
                { id: 'europe', label: 'Europe' },
                { id: 'americas', label: 'Americas' },
                { id: 'australia', label: 'Australia' },
                { id: 'asia', label: 'Asia' },
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRegionFilter(tab.id)}
                  className={`px-2 py-0.5 text-[10px] font-semibold rounded border transition-colors ${
                    regionFilter === tab.id
                      ? 'border-[var(--brand-accent)] bg-[var(--brand-accent)] text-white'
                      : 'border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 hover:border-neutral-400'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-56 overflow-y-auto pr-0.5">
            {([
              { id: 'stripe', regions: ['all', 'europe', 'americas', 'australia', 'asia'], tag: 'Global' },
              { id: 'paypal', regions: ['all', 'africa', 'europe', 'americas', 'australia', 'asia'], tag: 'Global' },
              { id: 'paynow', regions: ['all', 'africa'], tag: 'Zimbabwe' },
              { id: 'pesepay', regions: ['all', 'africa'], tag: 'Zimbabwe' },
              { id: 'paystack', regions: ['all', 'africa'], tag: 'NG/GH/ZA/KE' },
              { id: 'flutterwave', regions: ['all', 'africa'], tag: 'Pan-Africa' },
              { id: 'dpo', regions: ['all', 'africa'], tag: 'E/S Africa' },
              { id: 'pesapal', regions: ['all', 'africa'], tag: 'E/S Africa' },
              { id: 'adyen', regions: ['all', 'europe', 'americas', 'australia', 'asia'], tag: 'EU & Global' },
              { id: 'dlocal', regions: ['all', 'americas', 'africa', 'asia'], tag: 'LATAM & Em.' },
              { id: 'razorpay', regions: ['all', 'asia'], tag: 'India / UPI' },
              { id: 'xendit', regions: ['all', 'asia'], tag: 'SE Asia' },
              { id: 'airwallex', regions: ['all', 'australia', 'europe', 'americas', 'asia'], tag: 'AU/NZ/APAC' },
            ] as Array<{ id: PaymentProviderId; regions: string[]; tag: string }>)
              .filter((item) => item.regions.includes(regionFilter))
              .map(({ id: p, tag }) => {
                const info = providers?.[p];
                const isSelected = selectedProvider === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setSelectedProvider(p)}
                    className={`p-2.5 rounded-xl border text-left transition-colors ${
                      isSelected
                        ? 'border-[#111111] dark:border-white bg-[#111111] dark:bg-white text-white dark:text-[#111111]'
                        : 'border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-[#111111] dark:text-white hover:border-neutral-400'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-bold truncate">{info?.name || p}</span>
                      <CreditCard className="w-3.5 h-3.5 opacity-70 shrink-0" />
                    </div>
                    <p className={`text-[10px] mt-0.5 truncate ${isSelected ? 'text-neutral-300 dark:text-neutral-600' : 'text-neutral-500 dark:text-neutral-400'}`}>
                      {tag} &middot; {info?.enabled && info?.configured ? `${info.mode} ready` : 'Setup'}
                    </p>
                  </button>
                );
              })}
          </div>
          {activeProviderMeta?.coverage && (
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              Coverage: {activeProviderMeta.coverage}
            </p>
          )}
          {activeProviderMeta && (!activeProviderMeta.enabled || !activeProviderMeta.configured) && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
              <div>
                <p className="font-semibold">Administrator Configuration Required</p>
                <p className="mt-0.5">
                  {activeProviderMeta.name} merchant credentials have not been configured or approved yet in Admin &rarr; Payment Settings.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Coupon */}
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-neutral-700 dark:text-neutral-300">Promo / Coupon Code</label>
          <div className="flex gap-2">
            <input
              type="text"
              value={couponCode}
              onChange={(e) => setCouponCode(e.target.value)}
              placeholder="Enter coupon code"
              className="flex-1 px-3 py-2 text-sm bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:border-[var(--brand-accent)]"
            />
            <button
              type="button"
              onClick={applyCoupon}
              className="px-4 py-2 text-xs font-semibold border border-neutral-200 dark:border-neutral-700 text-[#111111] dark:text-white rounded-lg hover:bg-[#F5F5F5] dark:hover:bg-neutral-800"
            >
              Apply
            </button>
          </div>
          {couponMessage && <p className="text-xs text-neutral-600 dark:text-neutral-400">{couponMessage}</p>}
        </div>

        {/* Breakdown */}
        {activeBreakdown && (
          <div className="bg-[#F5F5F5] dark:bg-neutral-950 rounded-xl p-4 space-y-2 text-sm">
            {payload.metaNote && (
              <p className="text-xs text-neutral-500 dark:text-neutral-400 pb-1 border-b border-neutral-200 dark:border-neutral-800">
                {payload.metaNote}
              </p>
            )}
            <div className="flex justify-between text-neutral-600 dark:text-neutral-300">
              <span>Subtotal</span>
              <span className="font-mono tabular-nums">{formatMoney(activeBreakdown.subtotal, payload.currency)}</span>
            </div>
            {activeBreakdown.discount > 0 && (
              <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                <span>Coupon Discount</span>
                <span className="font-mono tabular-nums">-{formatMoney(activeBreakdown.discount, payload.currency)}</span>
              </div>
            )}
            {isProjectEscrow && (
              <>
                <div className="flex justify-between text-neutral-600 dark:text-neutral-300">
                  <span>Client Service Fee ({monetisation.clientServiceFeePct}%)</span>
                  <span className="font-mono tabular-nums">{formatMoney(activeBreakdown.clientServiceFee, payload.currency)}</span>
                </div>
                <div className="flex justify-between text-xs text-neutral-500 dark:text-neutral-400">
                  <span>Freelancer Commission ({resolvedRate.sourceLabel})</span>
                  <span className="font-mono tabular-nums">{formatMoney(activeBreakdown.freelancerCommission, payload.currency)}</span>
                </div>
                <div className="flex justify-between text-xs text-emerald-700 dark:text-emerald-400">
                  <span>Freelancer Receives (Net Payout)</span>
                  <span className="font-mono tabular-nums font-semibold">{formatMoney(activeBreakdown.netFreelancerPayout, payload.currency)}</span>
                </div>
              </>
            )}
            <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 flex justify-between font-bold text-[#111111] dark:text-white">
              <span>Total Payable</span>
              <span className="font-mono tabular-nums">{formatMoney(activeBreakdown.totalPayable, payload.currency)}</span>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-300 space-y-2">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[var(--brand-accent)]" />
              <span>{errorMsg}</span>
            </div>
            {(errorCode === 'PROVIDER_DISABLED' || errorCode === 'PROVIDER_NOT_CONFIGURED') && (
              <button
                type="button"
                disabled={submitting}
                onClick={handleLogPendingOrder}
                className="px-3 py-1.5 bg-[#111111] dark:bg-white text-white dark:text-[#111111] text-[11px] font-semibold rounded-lg"
              >
                {payload.type === 'proposal_tokens'
                  ? 'Log Proposal Token Purchase for Settlement'
                  : payload.type === 'ai_credits'
                  ? 'Log AI Credits Top-Up for Settlement'
                  : 'Log Pending Invoice for Admin Settlement'}
              </button>
            )}
          </div>
        )}

        {successInfo ? (
          <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 space-y-3">
            <div className="flex items-center gap-2 text-emerald-900 dark:text-emerald-200 font-semibold text-sm">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>
                {verifiedDone
                  ? `Payment Verified (${successInfo.reference})`
                  : `Checkout Reference Logged (${successInfo.reference})`}
              </span>
            </div>
            <p className="text-xs text-emerald-800 dark:text-emerald-300">
              {verifyMsg ||
                'Payment confirmation is verified server-side via webhook and provider API after you complete checkout.'}
            </p>
            <div className="flex flex-col gap-2">
              {(() => {
                const safeCheckoutUrl = safeHttpUrl(successInfo.checkoutUrl);
                if (!safeCheckoutUrl) return null;
                return (
                  <>
                    <a
                      href={safeCheckoutUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center w-full py-2.5 px-4 bg-[#111111] dark:bg-white text-white dark:text-[#111111] text-xs font-semibold rounded-lg hover:bg-[#202020]"
                    >
                      Continue to {successInfo.provider.toUpperCase()} Hosted Checkout
                    </a>
                    {!verifiedDone && (
                      <button
                        type="button"
                        disabled={verifying}
                        onClick={handleVerifyPayment}
                        className="inline-flex items-center justify-center w-full py-2.5 px-4 bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-white text-xs font-semibold rounded-lg disabled:opacity-50"
                      >
                        {verifying ? 'Verifying with Gateway...' : 'Verify Payment & Complete'}
                      </button>
                    )}
                  </>
                );
              })()}
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400">
              <Lock className="w-3.5 h-3.5" />
              <span>Server-verified payment flow</span>
            </div>
            <button
              type="button"
              disabled={submitting}
              onClick={handleCheckout}
              className="px-5 py-2.5 bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-50"
            >
              {submitting ? 'Initiating...' : 'Proceed to Payment'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
