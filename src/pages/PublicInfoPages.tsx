import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  collection,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  doc,
  where,
} from 'firebase/firestore';
import {
  ArrowRight,
  Award,
  BadgeCheck,
  BookOpen,
  Building2,
  Check,
  CheckCircle2,
  Coins,
  Globe2,
  HelpCircle,
  Layers,
  Mail,
  MapPin,
  Megaphone,
  Percent,
  Phone,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { usePlatform } from '../context/PlatformContext';
import { logTokenTransaction } from '../lib/monetisation';
import { safeHttpUrl } from '../lib/urlSafety';
import { SeoHead } from '../components/SeoHead';
import { ResilientImage } from '../components/ResilientImage';
import { FileUploadButton } from '../components/FileUploadButton';
import { CheckoutModal, type CheckoutPayload } from '../components/CheckoutModal';
import type { BlogPost, SupportTicket } from '../types/marketplace';

/* -------------------------------------------------------------------------- */
/* 1. Categories Directory Page                                               */
/* -------------------------------------------------------------------------- */
export const CategoriesPage: React.FC = () => {
  const { categories, cms } = usePlatform();
  const [filter, setFilter] = useState('');
  const pageCms = cms.pages?.categories;

  const filtered = categories.filter(
    (c) =>
      !filter.trim() ||
      c.name.toLowerCase().includes(filter.toLowerCase()) ||
      (c.subcategories || []).some((s) => s.toLowerCase().includes(filter.toLowerCase())),
  );

  const totalSubcategories = filtered.reduce((sum, c) => sum + (c.subcategories?.length || 0), 0);

  return (
    <div className="bg-[#F5F5F5] dark:bg-neutral-950 min-h-screen py-12 transition-colors">
      <SeoHead
        title={pageCms?.seoTitle || 'All Global Freelancing Categories & Specialties'}
        description={
          pageCms?.seoDescription ||
          'Explore 30+ specialized freelance categories and 250+ subcategories across software, design, marketing, engineering, healthcare, logistics, and global consulting.'
        }
      />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-[var(--brand-accent)]">
              {pageCms?.kicker || 'Global Marketplace Taxonomy'} &middot; {filtered.length} Categories &middot; {totalSubcategories} Subcategories
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#111111] dark:text-white">
              {pageCms?.title || 'Explore Talent & Service Categories'}
            </h1>
            {pageCms?.subtitle && (
              <p className="text-sm text-neutral-600 dark:text-neutral-300 max-w-2xl">{pageCms.subtitle}</p>
            )}
          </div>
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter categories or specialties..."
            className="w-full md:w-72 bg-white dark:bg-neutral-900 text-[#111111] dark:text-white px-4 py-2.5 text-sm border border-neutral-200 dark:border-neutral-700 rounded-xl shrink-0"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {filtered.map((cat) => (
            <div key={cat.id} className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 flex flex-col justify-between space-y-4">
              <div>
                <div className="flex items-center justify-between mb-4">
                  <div className="w-10 h-10 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800 flex items-center justify-center text-[var(--brand-accent)]">
                    <Layers className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400">
                    {(cat.subcategories || []).length} specialties
                  </span>
                </div>
                <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">{cat.name}</h2>
                <p className="text-xs text-neutral-600 dark:text-neutral-300 mt-1.5 leading-relaxed">{cat.description}</p>
                {cat.subcategories && cat.subcategories.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-neutral-100 dark:border-neutral-800 flex flex-wrap gap-1.5">
                    {cat.subcategories.map((sub) => (
                      <Link
                        key={sub}
                        to={`/freelancers?q=${encodeURIComponent(sub)}`}
                        className="px-2 py-1 text-[11px] rounded-md border border-neutral-200 dark:border-neutral-700 bg-[#F5F5F5] dark:bg-neutral-950 text-neutral-700 dark:text-neutral-300 hover:border-[var(--brand-accent)] hover:text-[var(--brand-accent)] transition-colors"
                      >
                        {sub}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-4 pt-2 text-xs font-semibold">
                <Link to={`/freelancers/${cat.slug}`} className="text-[#111111] dark:text-white hover:text-[var(--brand-accent)]">
                  Find Talent &rarr;
                </Link>
                <Link to={`/jobs?q=${encodeURIComponent(cat.name)}`} className="text-neutral-500 dark:text-neutral-400 hover:text-[#111111] dark:hover:text-white">
                  Browse Jobs
                </Link>
                <Link to={`/services?q=${encodeURIComponent(cat.name)}`} className="text-neutral-500 dark:text-neutral-400 hover:text-[#111111] dark:hover:text-white">
                  Services
                </Link>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 2. Pricing, Commissions & 10 Revenue Streams Page                          */
/* -------------------------------------------------------------------------- */
export const PricingPage: React.FC = () => {
  const { firebaseUser, userAccount, isAdmin, refreshAccount } = useAuth();
  const { monetisation, cms, formatMoney } = usePlatform();
  const pricingCms = cms.pages?.pricing;
  const navigate = useNavigate();

  const [audience, setAudience] = useState<'freelancer' | 'client'>('freelancer');
  const [billing, setBilling] = useState<'monthly' | 'annual'>('monthly');
  const [checkoutPayload, setCheckoutPayload] = useState<CheckoutPayload | null>(null);
  const [pricingNotice, setPricingNotice] = useState('');

  // Self-serve Advertising Placement Draft
  const [adSlot, setAdSlot] = useState<'homepage_banner' | 'marketplace_sidebar' | 'category_spotlight'>('homepage_banner');
  const [adTitle, setAdTitle] = useState('');
  const [adTargetUrl, setAdTargetUrl] = useState('https://');
  const [adBannerUrl, setAdBannerUrl] = useState('');
  const [adBusy, setAdBusy] = useState(false);

  const visiblePlans = monetisation.plans.filter((p) => p.active !== false && p.audience === audience);
  const ptCfg = monetisation.proposalTokenConfig;
  const activeOverrides = (monetisation.commissionOverrides || []).filter((o) => o.active);
  const adPrices = monetisation.adPlacementPrices || {
    homepage_banner: 99,
    marketplace_sidebar: 59,
    category_spotlight: 45,
  };

  const requireAuth = () => {
    if (!firebaseUser) {
      navigate('/auth');
      return false;
    }
    return true;
  };

  const handleLaunchSelfServeAd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireAuth() || !firebaseUser) return;
    if (adTitle.trim().length < 3) return;
    const rawTarget = adTargetUrl.trim();
    const cleanedTarget = rawTarget && rawTarget !== 'https://' ? safeHttpUrl(rawTarget) : '';
    if (rawTarget && rawTarget !== 'https://' && !cleanedTarget) {
      setPricingNotice('Destination URL must be a valid https:// or http:// web address.');
      return;
    }
    setAdBusy(true);
    try {
      const adId = `ad_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
      const slotPrice = adPrices[adSlot] ?? 99;
      await setDoc(doc(db, 'adCampaigns', adId), {
        title: adTitle.trim().slice(0, 140),
        advertiserName: (userAccount?.fullName || firebaseUser.displayName || 'Advertiser').slice(0, 120),
        advertiserId: firebaseUser.uid,
        placement: adSlot,
        targetUrl: (cleanedTarget || '').slice(0, 400),
        bannerUrl: (safeHttpUrl(adBannerUrl) || '').slice(0, 500),
        price: slotPrice,
        currency: 'USD',
        status: 'paused',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setCheckoutPayload({
        type: 'ad_campaign',
        referenceId: adId,
        title: `Advertising Placement: ${adSlot.replace('_', ' ')}`,
        subtotal: slotPrice,
        currency: 'USD',
        metaNote: `Campaign "${adTitle.trim()}" will go live upon settlement verification.`,
      });
      setAdTitle('');
      setAdBannerUrl('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'adCampaigns/draft');
    } finally {
      setAdBusy(false);
    }
  };

  return (
    <div className="bg-[#F5F5F5] dark:bg-neutral-950 min-h-screen py-12 transition-colors">
      <SeoHead
        title={pricingCms?.seoTitle || 'Pricing, Commissions, Proposal Tokens & AI Credits'}
        description={
          pricingCms?.seoDescription ||
          'Afro-Lancers.com tiered commissions (10% Free, 8% Pro, 5% Elite), Proposal Token packs, separate AI Credit packages, corporate hiring suites, and marketplace promotions.'
        }
      />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-12">
        {/* Header & Plan Switcher */}
        <div className="text-center max-w-3xl mx-auto space-y-3">
          <p className="text-xs font-semibold text-[var(--brand-accent)]">
            {pricingCms?.kicker || 'Built for African & Global Talent'}
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#111111] dark:text-white">
            {pricingCms?.title || 'Transparent Subscriptions, Commissions & Dual-Credit Pricing'}
          </h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-300">
            Launch rates start at <span className="font-semibold text-[#111111] dark:text-white">{monetisation.tierCommissions?.free ?? 10}% Free</span>,{' '}
            <span className="font-semibold text-[#111111] dark:text-white">{monetisation.tierCommissions?.pro ?? 8}% Pro</span>, and{' '}
            <span className="font-semibold text-[#111111] dark:text-white">{monetisation.tierCommissions?.elite ?? 5}% Elite</span> commission &mdash;{' '}
            {pricingCms?.subtitle || 'with Proposal Tokens kept strictly separate from AI Credits.'}
          </p>

          <div className="pt-4 flex flex-wrap items-center justify-center gap-3">
            <div className="inline-flex p-1 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl">
              <button
                type="button"
                onClick={() => setAudience('freelancer')}
                className={`px-4 py-2 text-xs font-semibold rounded-lg ${audience === 'freelancer' ? 'bg-[#111111] dark:bg-white text-white dark:text-[#111111]' : 'text-neutral-600 dark:text-neutral-300'}`}
              >
                Freelancer Plans (1)
              </button>
              <button
                type="button"
                onClick={() => setAudience('client')}
                className={`px-4 py-2 text-xs font-semibold rounded-lg ${audience === 'client' ? 'bg-[#111111] dark:bg-white text-white dark:text-[#111111]' : 'text-neutral-600 dark:text-neutral-300'}`}
              >
                Client Subscriptions (2)
              </button>
            </div>

            <div className="inline-flex p-1 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl">
              <button
                type="button"
                onClick={() => setBilling('monthly')}
                className={`px-3.5 py-2 text-xs font-semibold rounded-lg ${billing === 'monthly' ? 'bg-[var(--brand-accent)] text-white' : 'text-neutral-600 dark:text-neutral-300'}`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setBilling('annual')}
                className={`px-3.5 py-2 text-xs font-semibold rounded-lg ${billing === 'annual' ? 'bg-[var(--brand-accent)] text-white' : 'text-neutral-600 dark:text-neutral-300'}`}
              >
                Annual Billing
              </button>
            </div>
          </div>
        </div>

        {pricingNotice && (
          <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs font-medium text-emerald-900 dark:text-emerald-200 flex items-center justify-between">
            <span>{pricingNotice}</span>
            <button type="button" onClick={() => setPricingNotice('')} className="underline ml-4">Dismiss</button>
          </div>
        )}

        {/* Subscription Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {visiblePlans.map((plan, idx) => {
            const price = billing === 'annual' ? plan.annualPrice : plan.monthlyPrice;
            const featured = idx === 1;
            const tierComm =
              plan.id === 'freelancer-elite'
                ? monetisation.tierCommissions?.elite ?? plan.commissionPct ?? 5
                : plan.id === 'freelancer-pro'
                ? monetisation.tierCommissions?.pro ?? plan.commissionPct ?? 8
                : plan.id === 'freelancer-free'
                ? monetisation.tierCommissions?.free ?? plan.commissionPct ?? 10
                : undefined;
            const monthlyPt =
              plan.id === 'freelancer-elite'
                ? ptCfg?.monthlyElite ?? plan.proposalTokenMonthly ?? 100
                : plan.id === 'freelancer-pro'
                ? ptCfg?.monthlyPro ?? plan.proposalTokenMonthly ?? 50
                : plan.id === 'freelancer-free'
                ? ptCfg?.monthlyFree ?? plan.proposalTokenMonthly ?? 10
                : undefined;

            return (
              <div
                key={plan.id}
                className={`rounded-2xl p-7 flex flex-col justify-between space-y-6 ${
                  featured
                    ? 'bg-[#111111] dark:bg-neutral-900 text-white border border-[#111111] dark:border-[var(--brand-accent)]'
                    : 'bg-white dark:bg-neutral-900 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-800'
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="font-display text-xl font-bold">{plan.name}</h2>
                      <p className={`text-xs mt-1 ${featured ? 'text-neutral-400' : 'text-neutral-500 dark:text-neutral-400'}`}>{plan.subtitle}</p>
                    </div>
                    {tierComm !== undefined && (
                      <span className="px-2.5 py-1 rounded-lg bg-[var(--brand-accent)]/15 text-[var(--brand-accent)] font-mono text-xs font-bold shrink-0">
                        {tierComm}% Comm
                      </span>
                    )}
                  </div>
                  <div className="flex items-baseline gap-1">
                    <span className="font-mono text-3xl font-bold tabular-nums">{formatMoney(price, plan.currency)}</span>
                    <span className={`text-xs ${featured ? 'text-neutral-400' : 'text-neutral-500 dark:text-neutral-400'}`}>
                      /{billing === 'annual' ? 'year' : 'month'}
                    </span>
                  </div>
                  {monthlyPt !== undefined && (
                    <div className={`text-xs px-3 py-2 rounded-xl border ${featured ? 'bg-white/5 border-white/10 text-neutral-200' : 'bg-[#F5F5F5] dark:bg-neutral-800/70 border-neutral-200 dark:border-neutral-700'}`}>
                      Includes <span className="font-mono font-bold text-[var(--brand-accent)]">{monthlyPt}</span> Proposal Tokens/mo &middot;{' '}
                      <span className="font-mono font-bold">{plan.aiCreditAllowance}</span> AI Credits
                    </div>
                  )}
                  <ul className="space-y-2.5 pt-2 border-t border-neutral-200/20 text-xs">
                    {plan.features.map((f) => (
                      <li key={f} className="flex items-start gap-2">
                        <Check className="w-4 h-4 text-[var(--brand-accent)] shrink-0 mt-0.5" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (!requireAuth()) return;
                    if (price <= 0) {
                      navigate('/dashboard');
                      return;
                    }
                    setCheckoutPayload({
                      type: 'subscription',
                      referenceId: plan.id,
                      planId: plan.id,
                      title: `${plan.name} (${billing})`,
                      subtotal: price,
                      currency: plan.currency || 'USD',
                      metaNote:
                        audience === 'freelancer'
                          ? `Sets commission rate to ${tierComm ?? 10}% and grants ${monthlyPt ?? 10} monthly Proposal Tokens.`
                          : `Unlocks ${plan.jobLimit} concurrent jobs and ${plan.aiCreditAllowance} AI Credits.`,
                    });
                  }}
                  className={`w-full py-3 rounded-xl text-xs font-semibold transition-colors ${
                    featured
                      ? 'bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-white'
                      : 'bg-[#111111] dark:bg-white hover:bg-[#202020] dark:hover:bg-neutral-200 text-white dark:text-[#111111]'
                  }`}
                >
                  {price <= 0 ? 'Get Started Free' : `Subscribe to ${plan.name}`}
                </button>
              </div>
            );
          })}
        </div>

        {/* Tiered Commission & Special Overrides Transparency */}
        <section className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 sm:p-8 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[var(--brand-accent)] flex items-center gap-1.5">
                <Percent className="w-4 h-4" />
                <span>Tiered &amp; Promotional Commission Structure</span>
              </p>
              <h2 className="font-display text-2xl font-bold text-[#111111] dark:text-white mt-0.5">
                Fair, Growth-Focused Marketplace Commissions
              </h2>
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Client checkout fee: <span className="font-mono font-bold text-[#111111] dark:text-white">{monetisation.clientServiceFeePct}%</span> &middot; Min fee: <span className="font-mono font-bold">{formatMoney(monetisation.minCommission)}</span>
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="p-4 rounded-xl bg-[#F5F5F5] dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800">
              <p className="text-neutral-500 dark:text-neutral-400 font-semibold">Free Members</p>
              <p className="font-mono text-2xl font-bold text-[#111111] dark:text-white mt-1 tabular-nums">{monetisation.tierCommissions?.free ?? 10}%</p>
              <p className="text-neutral-600 dark:text-neutral-300 mt-1">Affordable launch rate to attract new freelancers worldwide.</p>
            </div>
            <div className="p-4 rounded-xl bg-[#F5F5F5] dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800">
              <p className="text-neutral-500 dark:text-neutral-400 font-semibold">Pro Members</p>
              <p className="font-mono text-2xl font-bold text-[var(--brand-accent)] mt-1 tabular-nums">{monetisation.tierCommissions?.pro ?? 8}%</p>
              <p className="text-neutral-600 dark:text-neutral-300 mt-1">Competitive edge for established full-time specialists.</p>
            </div>
            <div className="p-4 rounded-xl bg-[#F5F5F5] dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800">
              <p className="text-neutral-500 dark:text-neutral-400 font-semibold">Elite Members</p>
              <p className="font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">{monetisation.tierCommissions?.elite ?? 5}%</p>
              <p className="text-neutral-600 dark:text-neutral-300 mt-1">Premium retention rate for high-volume international pros &amp; agencies.</p>
            </div>
          </div>
          {activeOverrides.length > 0 && (
            <div className="pt-3 border-t border-neutral-100 dark:border-neutral-800 space-y-2">
              <p className="text-xs font-bold text-[#111111] dark:text-white">Active Special Category, Country &amp; Promotional Commission Rates:</p>
              <div className="flex flex-wrap gap-2">
                {activeOverrides.map((ovr) => (
                  <span
                    key={ovr.id}
                    className="px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs font-semibold text-emerald-900 dark:text-emerald-200"
                  >
                    {ovr.label} ({ovr.scope}: {ovr.matchValue}) &rarr; <span className="font-mono font-bold">{ovr.commissionPct}%</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Dual-Credit System: Proposal Tokens (Jobs) vs AI Credits (AI Tools) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Proposal Tokens */}
          <section id="proposal-tokens" className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 sm:p-8 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[var(--brand-accent)] flex items-center gap-1.5">
                  <Coins className="w-4 h-4" />
                  <span>Wallet 1 &middot; Job Applications Only</span>
                </p>
                <h2 className="font-display text-2xl font-bold text-[#111111] dark:text-white mt-0.5">
                  Afro-Lancers Proposal Tokens
                </h2>
              </div>
              {firebaseUser && (
                <span className="px-3 py-1 rounded-lg bg-[#F5F5F5] dark:bg-neutral-800 font-mono text-xs font-bold text-[#111111] dark:text-white">
                  Balance: {userAccount?.proposalTokens ?? 0}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-[#F5F5F5] dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800">
                <p className="text-neutral-500 dark:text-neutral-400">On Signup</p>
                <p className="font-mono text-lg font-bold text-[#111111] dark:text-white">{ptCfg.registrationBonus} Free</p>
              </div>
              <div className="p-3 rounded-xl bg-[#F5F5F5] dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800">
                <p className="text-neutral-500 dark:text-neutral-400">Monthly Grants</p>
                <p className="font-mono text-sm font-bold text-[#111111] dark:text-white mt-0.5">
                  {ptCfg.monthlyFree} / {ptCfg.monthlyPro} / {ptCfg.monthlyElite}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#F5F5F5] dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800">
                <p className="text-neutral-500 dark:text-neutral-400">Per Bid</p>
                <p className="font-mono text-lg font-bold text-[#111111] dark:text-white">{ptCfg.minApplyCost}&ndash;{ptCfg.maxApplyCost}</p>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900">
                <p className="text-emerald-800 dark:text-emerald-300">Client Invites</p>
                <p className="font-mono text-lg font-bold text-emerald-700 dark:text-emerald-400">0 Free</p>
              </div>
            </div>

            <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">
              Proposal Tokens are spent strictly on submitting job proposals ({ptCfg.minApplyCost}&ndash;{ptCfg.maxApplyCost} depending on budget &amp; category). Client invitations are free to answer, and tokens are automatically refunded if a job is cancelled by the client or removed by administration.
            </p>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {ptCfg.packs.map((pack) => (
                <button
                  key={pack.id}
                  type="button"
                  onClick={() => {
                    if (!requireAuth() || !firebaseUser) return;
                    setCheckoutPayload({
                      type: 'proposal_tokens',
                      referenceId: `pt_${pack.tokens}_${firebaseUser.uid}`,
                      title: `${pack.tokens} Proposal Tokens (${pack.label || 'Pack'})`,
                      subtotal: pack.price,
                      currency: 'USD',
                      metaNote: 'Strictly for job applications. Separate from AI Credits.',
                    });
                  }}
                  className="p-3.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-[#F5F5F5] dark:bg-neutral-950 hover:border-[var(--brand-accent)] text-left transition-colors"
                >
                  <p className="text-[10px] font-bold uppercase text-neutral-500 dark:text-neutral-400">{pack.label || 'Token Pack'}</p>
                  <p className="font-mono text-lg font-bold text-[#111111] dark:text-white mt-0.5 tabular-nums">{pack.tokens} tokens</p>
                  <p className="font-mono text-sm font-bold text-[var(--brand-accent)] tabular-nums">{formatMoney(pack.price, 'USD')}</p>
                </button>
              ))}
            </div>
          </section>

          {/* AI Credit Packages (Stream #6) */}
          <section id="ai-credits" className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 sm:p-8 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[var(--brand-accent)] flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" />
                  <span>Wallet 2 &middot; Stream #6 &middot; AI Productivity Tools</span>
                </p>
                <h2 className="font-display text-2xl font-bold text-[#111111] dark:text-white mt-0.5">
                  AI Credit Packages
                </h2>
              </div>
              {firebaseUser && (
                <span className="px-3 py-1 rounded-lg bg-[#F5F5F5] dark:bg-neutral-800 font-mono text-xs font-bold text-[#111111] dark:text-white">
                  Balance: {userAccount?.aiCredits ?? 0}
                </span>
              )}
            </div>

            <div className="p-4 rounded-xl bg-[#111111] text-white text-xs space-y-1.5">
              <p className="font-bold text-amber-300">Separate from Proposal Tokens</p>
              <p className="text-neutral-300 leading-relaxed">
                AI Credits never interfere with your Proposal Token balance. They power AI Proposal Writing, Profile Optimization, Portfolio Case Study Generation, Skill Readiness Checks, and Multi-Language Chat &amp; Brief Translations.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {(monetisation.aiCreditPacks || []).map((pack) => (
                <button
                  key={pack.id}
                  type="button"
                  onClick={() => {
                    if (!requireAuth() || !firebaseUser) return;
                    setCheckoutPayload({
                      type: 'ai_credits',
                      referenceId: `ai_${pack.tokens}_${firebaseUser.uid}`,
                      title: `${pack.tokens} AI Credits (${pack.label || 'AI Pack'})`,
                      subtotal: pack.price,
                      currency: 'USD',
                      metaNote: 'Strictly for AI tools (proposal writer, optimizer, translator). Separate from Proposal Tokens.',
                    });
                  }}
                  className="p-4 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-[#F5F5F5] dark:bg-neutral-950 hover:border-[var(--brand-accent)] text-left transition-colors"
                >
                  <p className="text-[10px] font-bold uppercase text-neutral-500 dark:text-neutral-400">{pack.label || 'AI Pack'}</p>
                  <p className="font-mono text-xl font-bold text-[#111111] dark:text-white mt-0.5 tabular-nums">{pack.tokens} AI Credits</p>
                  <p className="font-mono text-sm font-bold text-[var(--brand-accent)] mt-0.5 tabular-nums">{formatMoney(pack.price, 'USD')}</p>
                </button>
              ))}
            </div>
          </section>
        </div>

        {/* Streams #3, #4, #5, #8, #10: Marketplace Boosts & Verification */}
        <section className="space-y-4">
          <div>
            <p className="text-xs font-semibold text-[var(--brand-accent)]">Growth, Visibility &amp; Trust Add-Ons</p>
            <h2 className="font-display text-2xl font-bold text-[#111111] dark:text-white">
              Featured Listings, Verification &amp; Portfolio Promotion
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-1.5">
                <Award className="w-5 h-5 text-[var(--brand-accent)]" />
                <p className="text-[11px] font-bold uppercase text-neutral-400">Stream #3</p>
                <h3 className="font-display text-base font-bold text-[#111111] dark:text-white">Featured Freelancer Profile</h3>
                <p className="text-xs text-neutral-600 dark:text-neutral-300">Pin your talent card at the top of Find Freelancers search.</p>
              </div>
              <div className="space-y-2">
                <p className="font-mono text-xl font-bold text-[#111111] dark:text-white tabular-nums">{formatMoney(monetisation.featuredProfilePrice)}</p>
                <button
                  type="button"
                  onClick={() => {
                    if (!requireAuth() || !firebaseUser) return;
                    setCheckoutPayload({
                      type: 'featured_listing',
                      referenceId: firebaseUser.uid,
                      title: 'Featured Freelancer Profile (30 Days)',
                      subtotal: monetisation.featuredProfilePrice,
                      currency: 'USD',
                    });
                  }}
                  className="w-full py-2 bg-[#111111] dark:bg-white text-white dark:text-[#111111] text-xs font-semibold rounded-xl"
                >
                  Promote Profile
                </button>
              </div>
            </div>

            <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-1.5">
                <Zap className="w-5 h-5 text-[var(--brand-accent)]" />
                <p className="text-[11px] font-bold uppercase text-neutral-400">Stream #4</p>
                <h3 className="font-display text-base font-bold text-[#111111] dark:text-white">Featured Job Posting</h3>
                <p className="text-xs text-neutral-600 dark:text-neutral-300">Priority placement for client briefs to attract senior proposals faster.</p>
              </div>
              <div className="space-y-2">
                <p className="font-mono text-xl font-bold text-[#111111] dark:text-white tabular-nums">{formatMoney(monetisation.featuredJobPrice)}</p>
                <button
                  type="button"
                  onClick={() => navigate(firebaseUser ? '/dashboard?tab=jobs' : '/jobs')}
                  className="w-full py-2 bg-[#111111] dark:bg-white text-white dark:text-[#111111] text-xs font-semibold rounded-xl"
                >
                  Boost a Job
                </button>
              </div>
            </div>

            <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-1.5">
                <Sparkles className="w-5 h-5 text-[var(--brand-accent)]" />
                <p className="text-[11px] font-bold uppercase text-neutral-400">Stream #5</p>
                <h3 className="font-display text-base font-bold text-[#111111] dark:text-white">Sponsored Service Listing</h3>
                <p className="text-xs text-neutral-600 dark:text-neutral-300">Highlight your fixed-tier gig above category results in Explore Services.</p>
              </div>
              <div className="space-y-2">
                <p className="font-mono text-xl font-bold text-[#111111] dark:text-white tabular-nums">{formatMoney(monetisation.sponsoredServicePrice)}</p>
                <button
                  type="button"
                  onClick={() => navigate('/services')}
                  className="w-full py-2 bg-[#111111] dark:bg-white text-white dark:text-[#111111] text-xs font-semibold rounded-xl"
                >
                  Sponsor a Service
                </button>
              </div>
            </div>

            <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-1.5">
                <BadgeCheck className="w-5 h-5 text-[var(--brand-accent)]" />
                <p className="text-[11px] font-bold uppercase text-neutral-400">Stream #8</p>
                <h3 className="font-display text-base font-bold text-[#111111] dark:text-white">Premium Verification</h3>
                <p className="text-xs text-neutral-600 dark:text-neutral-300">Priority identity &amp; credential review to earn the Verified Trust Badge.</p>
              </div>
              <div className="space-y-2">
                <p className="font-mono text-xl font-bold text-[#111111] dark:text-white tabular-nums">{formatMoney(monetisation.premiumVerificationPrice)}</p>
                <button
                  type="button"
                  onClick={() => {
                    if (!requireAuth() || !firebaseUser) return;
                    setCheckoutPayload({
                      type: 'verification_service',
                      referenceId: firebaseUser.uid,
                      title: 'Premium Identity & Credential Verification',
                      subtotal: monetisation.premiumVerificationPrice,
                      currency: 'USD',
                      metaNote: 'Priority review unlocks Verified Trust Badge across profile and proposals.',
                    });
                  }}
                  className="w-full py-2 bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-white text-xs font-semibold rounded-xl"
                >
                  Get Verified
                </button>
              </div>
            </div>

            <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-1.5">
                <Layers className="w-5 h-5 text-[var(--brand-accent)]" />
                <p className="text-[11px] font-bold uppercase text-neutral-400">Stream #10</p>
                <h3 className="font-display text-base font-bold text-[#111111] dark:text-white">Portfolio Promotion</h3>
                <p className="text-xs text-neutral-600 dark:text-neutral-300">Promote your case studies with a Promoted Portfolio highlight &amp; priority rank.</p>
              </div>
              <div className="space-y-2">
                <p className="font-mono text-xl font-bold text-[#111111] dark:text-white tabular-nums">{formatMoney(monetisation.portfolioPromotionPrice)}</p>
                <button
                  type="button"
                  onClick={() => {
                    if (!requireAuth() || !firebaseUser) return;
                    setCheckoutPayload({
                      type: 'portfolio_promotion',
                      referenceId: firebaseUser.uid,
                      title: 'Premium Portfolio Promotion (30 Days)',
                      subtotal: monetisation.portfolioPromotionPrice,
                      currency: 'USD',
                    });
                  }}
                  className="w-full py-2 bg-[#111111] dark:bg-white text-white dark:text-[#111111] text-xs font-semibold rounded-xl"
                >
                  Promote Portfolio
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Streams #7 & #9: Corporate Recruitment Packages & Advertising Placements */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Stream #7 Corporate Recruitment */}
          <section id="corporate" className="lg:col-span-7 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 sm:p-8 space-y-5">
            <div>
              <p className="text-xs font-semibold text-[var(--brand-accent)] flex items-center gap-1.5">
                <Building2 className="w-4 h-4" />
                <span>Stream #7 &middot; Enterprise Talent Acquisition</span>
              </p>
              <h2 className="font-display text-2xl font-bold text-[#111111] dark:text-white mt-0.5">
                Corporate Recruitment Packages
              </h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {(monetisation.corporatePackages || [])
                .filter((p) => p.active !== false)
                .map((pkg) => (
                  <div key={pkg.id} className="p-5 rounded-xl bg-[#F5F5F5] dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 flex flex-col justify-between space-y-4">
                    <div className="space-y-2">
                      <h3 className="font-display text-lg font-bold text-[#111111] dark:text-white">{pkg.name}</h3>
                      <p className="text-xs text-neutral-600 dark:text-neutral-300">{pkg.subtitle}</p>
                      <p className="font-mono text-2xl font-bold text-[var(--brand-accent)] tabular-nums">{formatMoney(pkg.price, pkg.currency)}</p>
                      <ul className="space-y-1.5 pt-2 text-xs text-neutral-700 dark:text-neutral-300">
                        {pkg.features.map((f) => (
                          <li key={f} className="flex items-start gap-1.5">
                            <Check className="w-3.5 h-3.5 text-[var(--brand-accent)] shrink-0 mt-0.5" />
                            <span>{f}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (!requireAuth()) return;
                        setCheckoutPayload({
                          type: 'corporate_package',
                          referenceId: pkg.id,
                          title: pkg.name,
                          subtotal: pkg.price,
                          currency: pkg.currency || 'USD',
                          metaNote: `Includes ${pkg.jobSlots} Featured Job Slots & ${pkg.aiCreditsIncluded} AI Credits.`,
                        });
                      }}
                      className="w-full py-2.5 bg-[#111111] dark:bg-white text-white dark:text-[#111111] text-xs font-semibold rounded-xl"
                    >
                      Purchase {pkg.name}
                    </button>
                  </div>
                ))}
            </div>
          </section>

          {/* Stream #9 Advertising Placements */}
          <section id="advertising" className="lg:col-span-5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 sm:p-8 space-y-4">
            <div>
              <p className="text-xs font-semibold text-[var(--brand-accent)] flex items-center gap-1.5">
                <Megaphone className="w-4 h-4" />
                <span>Stream #9 &middot; Brand &amp; Partner Visibility</span>
              </p>
              <h2 className="font-display text-2xl font-bold text-[#111111] dark:text-white mt-0.5">
                Advertising Placements
              </h2>
              <p className="text-xs text-neutral-600 dark:text-neutral-300 mt-1">
                Book homepage banners, marketplace sidebar spots, or category spotlights directly.
              </p>
            </div>

            <form onSubmit={handleLaunchSelfServeAd} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">Placement Slot</label>
                <select
                  value={adSlot}
                  onChange={(e) => setAdSlot(e.target.value as 'homepage_banner' | 'marketplace_sidebar' | 'category_spotlight')}
                  className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                >
                  <option value="homepage_banner">Homepage Partner Banner ({formatMoney(adPrices.homepage_banner)})</option>
                  <option value="marketplace_sidebar">Marketplace Sidebar Spotlight ({formatMoney(adPrices.marketplace_sidebar)})</option>
                  <option value="category_spotlight">Category Directory Spotlight ({formatMoney(adPrices.category_spotlight)})</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">Campaign Headline *</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={adTitle}
                  onChange={(e) => setAdTitle(e.target.value)}
                  placeholder="e.g. Fast Cross-Border Payouts for African Teams"
                  className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                />
              </div>
              <div>
                <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">Destination URL</label>
                <input
                  type="url"
                  value={adTargetUrl}
                  onChange={(e) => setAdTargetUrl(e.target.value)}
                  placeholder="https://yourcompany.com"
                  className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                />
              </div>
              <div className="p-3 rounded-xl bg-[#F5F5F5] dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <label className="block font-semibold text-[#111111] dark:text-white">Banner Creative (Optional)</label>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">JPG, PNG or WEBP up to 5 MB.</p>
                  </div>
                  <FileUploadButton
                    kind="ad_banner"
                    label="Upload Banner"
                    onUploaded={(res) => {
                      setAdBannerUrl(res.downloadUrl);
                      setPricingNotice('');
                    }}
                    onError={(msg) => setPricingNotice(msg)}
                  />
                </div>
                {safeHttpUrl(adBannerUrl) && (
                  <div className="flex items-center gap-3 pt-1">
                    <ResilientImage
                      src={adBannerUrl}
                      alt="Ad banner preview"
                      className="w-20 h-12 rounded-lg object-cover border border-neutral-200 dark:border-neutral-700"
                    />
                    <button
                      type="button"
                      onClick={() => setAdBannerUrl('')}
                      className="font-semibold text-neutral-500 hover:text-[var(--brand-accent)]"
                    >
                      Remove banner
                    </button>
                  </div>
                )}
              </div>
              <button
                type="submit"
                disabled={adBusy}
                className="w-full py-3 bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-white font-semibold rounded-xl disabled:opacity-50"
              >
                {adBusy ? 'Preparing Campaign...' : `Book Placement (${formatMoney(adPrices[adSlot] ?? 99)})`}
              </button>
            </form>
          </section>
        </div>
      </div>

      <CheckoutModal
        open={Boolean(checkoutPayload)}
        payload={checkoutPayload}
        onClose={() => setCheckoutPayload(null)}
        onVerified={async () => {
          if (!checkoutPayload || !firebaseUser) return;
          if (isAdmin && checkoutPayload.type === 'featured_listing' && checkoutPayload.referenceId === firebaseUser.uid) {
            await updateDoc(doc(db, 'publicProfiles', firebaseUser.uid), {
              featured: true,
              updatedAt: serverTimestamp(),
            });
            await refreshAccount();
            setPricingNotice('Featured Freelancer Profile activated!');
          } else if (isAdmin && checkoutPayload.type === 'portfolio_promotion' && checkoutPayload.referenceId === firebaseUser.uid) {
            await updateDoc(doc(db, 'publicProfiles', firebaseUser.uid), {
              portfolioPromoted: true,
              updatedAt: serverTimestamp(),
            });
            await refreshAccount();
            setPricingNotice('Premium Portfolio Promotion activated!');
          } else if (isAdmin) {
            if (checkoutPayload.type === 'proposal_tokens') {
              const m = checkoutPayload.referenceId.match(/^pt_(\d+)_/);
              const count = m ? Number(m[1]) : 50;
              const nextBal = (userAccount?.proposalTokens ?? 0) + count;
              await updateDoc(doc(db, 'users', firebaseUser.uid), {
                proposalTokens: nextBal,
                updatedAt: serverTimestamp(),
              });
              await logTokenTransaction({
                userId: firebaseUser.uid,
                creditType: 'proposal_tokens',
                action: 'purchase',
                delta: count,
                balanceAfter: nextBal,
                referenceId: checkoutPayload.referenceId,
                note: `Purchased +${count} Proposal Tokens.`,
              });
              await refreshAccount();
              setPricingNotice(`Credited +${count} Proposal Tokens.`);
            } else if (checkoutPayload.type === 'ai_credits') {
              const m = checkoutPayload.referenceId.match(/^ai_(\d+)_/);
              const count = m ? Number(m[1]) : monetisation.aiCreditPackAmount;
              const nextBal = (userAccount?.aiCredits ?? 0) + count;
              await updateDoc(doc(db, 'users', firebaseUser.uid), {
                aiCredits: nextBal,
                updatedAt: serverTimestamp(),
              });
              await logTokenTransaction({
                userId: firebaseUser.uid,
                creditType: 'ai_credits',
                action: 'purchase',
                delta: count,
                balanceAfter: nextBal,
                referenceId: checkoutPayload.referenceId,
                note: `Purchased +${count} AI Credits.`,
              });
              await refreshAccount();
              setPricingNotice(`Credited +${count} AI Credits.`);
            } else if (checkoutPayload.type === 'ad_campaign') {
              await updateDoc(doc(db, 'adCampaigns', checkoutPayload.referenceId), {
                status: 'active',
                updatedAt: serverTimestamp(),
              });
              setPricingNotice('Advertising campaign activated!');
            }
          } else {
            setPricingNotice('Payment verified and queued for entitlement activation.');
          }
          setCheckoutPayload(null);
        }}
      />
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 3. How It Works Page                                                       */
/* -------------------------------------------------------------------------- */
export const HowItWorksPage: React.FC = () => {
  const { cms } = usePlatform();
  const pageCms = cms.pages?.howItWorks;
  return (
    <div className="bg-white dark:bg-neutral-950 min-h-screen py-12 transition-colors">
      <SeoHead
        title={pageCms?.seoTitle || 'How Afro-Lancers.com Works'}
        description={
          pageCms?.seoDescription ||
          'Learn how clients hire vetted African and global freelancers, fund milestones, and collaborate inside AI-powered workspaces.'
        }
      />
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-12">
        <div className="max-w-2xl space-y-3">
          <p className="text-xs font-semibold text-[var(--brand-accent)]">{pageCms?.kicker || 'Marketplace Workflow'}</p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#111111] dark:text-white">
            {pageCms?.title || 'From Project Brief to Verified Delivery'}
          </h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed">
            {pageCms?.subtitle ||
              'Whether you are booking a fixed-tier service gig, running a multi-milestone engineering contract, or using AI Talent Search to shortlist vetted specialists, every step stays organized in one place.'}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <div className="p-7 rounded-2xl bg-[#F5F5F5] dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-5">
            <h2 className="font-display text-xl font-bold text-[#111111] dark:text-white">For Clients &amp; Businesses</h2>
            <ol className="space-y-4 text-sm text-neutral-700 dark:text-neutral-300">
              <li><span className="font-bold text-[#111111] dark:text-white">1. Post a Job or Describe Your Need:</span> Use the AI Job Description &amp; Budget Estimator or search talent with natural language.</li>
              <li><span className="font-bold text-[#111111] dark:text-white">2. Compare Proposals &amp; Packages:</span> Shortlist bids, run AI Interview Questions, or select Basic/Standard/Premium gig tiers.</li>
              <li><span className="font-bold text-[#111111] dark:text-white">3. Manage Milestones &amp; Fund Securely:</span> Track deliverables inside your Project Workspace and check out with Stripe, PayPal, Paynow, Paystack, or Flutterwave.</li>
              <li><span className="font-bold text-[#111111] dark:text-white">4. Approve &amp; Export PDF Invoices:</span> Review submitted work, request revisions, and download accounting-ready PDF receipts.</li>
            </ol>
            <Link to="/jobs" className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--brand-accent)]">
              <span>Post a Job Today</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="p-7 rounded-2xl bg-[#111111] dark:bg-neutral-900 border border-neutral-800 text-white space-y-5">
            <h2 className="font-display text-xl font-bold">For Freelancers &amp; Agencies</h2>
            <ol className="space-y-4 text-sm text-neutral-300">
              <li><span className="font-bold text-white">1. Build a High-Trust Profile:</span> Showcase skills, portfolio case studies, hourly rates, and AI skill check results.</li>
              <li><span className="font-bold text-white">2. Publish 3-Tier Service Gigs:</span> Let global buyers purchase fixed-scope packages directly without slow negotiations.</li>
              <li><span className="font-bold text-white">3. Bid Smarter with AI:</span> Draft tailored proposals and collaborate across languages using the built-in AI Translator.</li>
              <li><span className="font-bold text-white">4. Deliver &amp; Withdraw Earnings:</span> Submit milestone deliverables cleanly and track settlements and payout requests in your ledger.</li>
            </ol>
            <Link to="/auth?type=freelancer" className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--brand-accent)]">
              <span>Create Freelancer Account</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 4. About Us Page                                                           */
/* -------------------------------------------------------------------------- */
export const AboutPage: React.FC = () => {
  const { cms } = usePlatform();
  const pageCms = cms.pages?.about;
  return (
    <div className="bg-[#F5F5F5] dark:bg-neutral-950 min-h-screen py-12 transition-colors">
      <SeoHead
        title={pageCms?.seoTitle || 'About Afro-Lancers.com'}
        description={
          pageCms?.seoDescription ||
          "Our mission: Work. Hire. Grow. Connecting Africa's finest digital talent with international businesses."
        }
      />
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-12">
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-7 p-8 sm:p-10 space-y-5">
            <p className="text-xs font-semibold text-[var(--brand-accent)]">{pageCms?.kicker || cms.tagline || 'Work. Hire. Grow.'}</p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#111111] dark:text-white">
              {pageCms?.title || 'Built to Showcase African & Global Independent Talent'}
            </h1>
            <p className="text-sm text-neutral-700 dark:text-neutral-300 leading-relaxed">
              {pageCms?.subtitle ||
                'Afro-Lancers.com bridges the gap between ambitious organizations worldwide and top-tier engineers, designers, marketers, finance specialists, and consultants across Africa and the global diaspora.'}
            </p>
            <p className="text-sm text-neutral-700 dark:text-neutral-300 leading-relaxed">
              {pageCms?.description ||
                'By pairing multi-currency regional & international payment support (Paynow, Paystack, Flutterwave, PayPal, Stripe) with transparent milestones and practical AI productivity workflows, Afro-Lancers makes remote collaboration straightforward and trustworthy.'}
            </p>
            <div className="grid grid-cols-3 gap-4 pt-4 border-t border-neutral-100 dark:border-neutral-800 text-xs">
              <div>
                <Globe2 className="w-5 h-5 text-[var(--brand-accent)] mb-1.5" />
                <p className="font-bold text-[#111111] dark:text-white">9 Currencies</p>
                <p className="text-neutral-500 dark:text-neutral-400">USD, ZAR, GBP, EUR &amp; African markets</p>
              </div>
              <div>
                <Sparkles className="w-5 h-5 text-[var(--brand-accent)] mb-1.5" />
                <p className="font-bold text-[#111111] dark:text-white">16 AI Workflows</p>
                <p className="text-neutral-500 dark:text-neutral-400">Matching, scoping, translation &amp; PM</p>
              </div>
              <div>
                <ShieldCheck className="w-5 h-5 text-[var(--brand-accent)] mb-1.5" />
                <p className="font-bold text-[#111111] dark:text-white">Verified Ledger</p>
                <p className="text-neutral-500 dark:text-neutral-400">PDF receipts &amp; human dispute review</p>
              </div>
            </div>
          </div>
          <div className="lg:col-span-5 bg-[#111111] flex items-center justify-center p-6">
            <div className="w-full max-w-sm rounded-xl overflow-hidden shadow-lg">
              <ResilientImage
                src={pageCms?.imageUrl || '/assets/aistudio/Afro-lancers_Coming_Soon_Poster_a30fa51f.png'}
                alt={`${cms.siteName || 'Afro-Lancers.com'} ${cms.tagline || 'Work. Hire. Grow.'}`}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 5. Contact & Ticket Submission Page                                        */
/* -------------------------------------------------------------------------- */
export const ContactPage: React.FC = () => {
  const { firebaseUser, userAccount } = useAuth();
  const { cms } = usePlatform();
  const navigate = useNavigate();

  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState('General Inquiry');
  const [description, setDescription] = useState('');
  const [sent, setSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      navigate('/auth');
      return;
    }
    const id = `tkt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    try {
      await setDoc(doc(db, 'supportTickets', id), {
        userId: firebaseUser.uid,
        userName: userAccount?.fullName || firebaseUser.displayName || 'User',
        subject: subject.trim().slice(0, 160),
        category,
        priority: 'medium',
        description: description.trim().slice(0, 4000),
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setSent(true);
      setSubject('');
      setDescription('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `supportTickets/${id}`);
    }
  };

  const contactCms = cms.pages?.contact;

  return (
    <div className="bg-[#F5F5F5] dark:bg-neutral-950 min-h-screen py-12 transition-colors">
      <SeoHead
        title={contactCms?.seoTitle || 'Contact Afro-Lancers.com'}
        description={contactCms?.seoDescription || 'Get in touch with the Afro-Lancers.com team or open a support ticket.'}
      />
      <div className="max-w-5xl mx-auto px-4 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-8">
        <div className="md:col-span-5 space-y-5">
          <p className="text-xs font-semibold text-[var(--brand-accent)]">{contactCms?.kicker || 'Contact Us'}</p>
          <h1 className="font-display text-3xl font-bold text-[#111111] dark:text-white">
            {contactCms?.title || "We're Here to Help"}
          </h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed">
            {contactCms?.subtitle ||
              'Reach out for enterprise hiring partnerships, merchant payment assistance, or marketplace account inquiries.'}
          </p>
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4 text-sm">
            <p className="flex items-center gap-3 text-neutral-700 dark:text-neutral-200">
              <Mail className="w-4 h-4 text-[var(--brand-accent)] shrink-0" />
              <a href={`mailto:${cms.contactEmail}`} className="hover:text-[var(--brand-accent)] transition-colors">
                {cms.contactEmail}
              </a>
            </p>
            <p className="flex items-center gap-3 text-neutral-700 dark:text-neutral-200 font-mono">
              <Phone className="w-4 h-4 text-[var(--brand-accent)] shrink-0" />
              <a href={`tel:${cms.supportPhone.replace(/\s+/g, '')}`} className="hover:text-[var(--brand-accent)] transition-colors">
                {cms.supportPhone}
              </a>
            </p>
            <p className="flex items-start gap-3 text-neutral-700 dark:text-neutral-200">
              <MapPin className="w-4 h-4 text-[var(--brand-accent)] shrink-0 mt-0.5" />
              <span>{cms.officeAddress}</span>
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="md:col-span-7 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 sm:p-8 space-y-4">
          <h2 className="font-display text-xl font-bold text-[#111111] dark:text-white">Send a Direct Support Message</h2>
          {!firebaseUser && (
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Sign in to track ticket replies directly in Help &amp; Support.
            </p>
          )}
          <div>
            <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Topic</label>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full px-3 py-2 text-sm border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white">
              <option>General Inquiry</option>
              <option>Enterprise Hiring</option>
              <option>Payment &amp; Billing</option>
              <option>Trust &amp; Safety</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Subject *</label>
            <input type="text" required minLength={3} value={subject} onChange={(e) => setSubject(e.target.value)} className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg" />
          </div>
          <div>
            <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Message *</label>
            <textarea rows={4} required minLength={5} value={description} onChange={(e) => setDescription(e.target.value)} className="w-full p-3 text-sm bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg" />
          </div>
          {sent && (
            <p className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" />
              <span>Ticket logged. Track updates anytime in Help &amp; Support.</span>
            </p>
          )}
          <button type="submit" className="w-full py-3 bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-white text-sm font-semibold rounded-xl">
            {firebaseUser ? 'Submit Message' : 'Sign In & Submit'}
          </button>
        </form>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 6. Blog & Editorial Guides Page                                            */
/* -------------------------------------------------------------------------- */
export const BlogPage: React.FC = () => {
  const { slug } = useParams<{ slug?: string }>();
  const { cms } = usePlatform();
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const snap = await getDocs(query(collection(db, 'blogPosts'), where('status', '==', 'published'), limit(30)));
        setPosts(snap.docs.map((d) => ({ id: d.id, ...d.data() } as BlogPost)));
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const activePost = slug ? posts.find((p) => p.slug === slug || p.id === slug) : null;

  if (activePost) {
    return (
      <div className="bg-white dark:bg-neutral-950 min-h-screen py-12 transition-colors">
        <SeoHead
          title={activePost.metaTitle || activePost.title}
          description={activePost.metaDescription || activePost.excerpt || activePost.title}
          jsonLd={{
            '@context': 'https://schema.org',
            '@type': 'Article',
            headline: activePost.title,
            author: { '@type': 'Person', name: activePost.authorName || 'Afro-Lancers Editorial' },
          }}
        />
        <article className="max-w-3xl mx-auto px-4 sm:px-6 space-y-6">
          <Link to="/blog" className="text-xs font-semibold text-[var(--brand-accent)] hover:underline">
            &larr; Back to Blog
          </Link>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">{activePost.category} &middot; {activePost.authorName || 'Afro-Lancers Editorial'}</p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#111111] dark:text-white">{activePost.title}</h1>
          {activePost.imageUrl && (
            <div className="aspect-[16/9] rounded-2xl overflow-hidden bg-[#F5F5F5] dark:bg-neutral-900">
              <ResilientImage src={activePost.imageUrl} alt={activePost.title} />
            </div>
          )}
          <div className="text-base text-neutral-800 dark:text-neutral-200 leading-relaxed whitespace-pre-line">{activePost.content}</div>
        </article>
      </div>
    );
  }

  const blogCms = cms.pages?.blog;

  return (
    <div className="bg-[#F5F5F5] dark:bg-neutral-950 min-h-screen py-12 transition-colors">
      <SeoHead
        title={blogCms?.seoTitle || 'Blog & Remote Work Guides'}
        description={
          blogCms?.seoDescription ||
          'Insights on African remote work, hiring playbooks, pricing, and digital freelancing.'
        }
      />
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
        <div className="space-y-1">
          <p className="text-xs font-semibold text-[var(--brand-accent)]">{blogCms?.kicker || 'Editorial Dispatch'}</p>
          <h1 className="font-display text-3xl font-bold text-[#111111] dark:text-white">
            {blogCms?.title || 'Freelancing & Hiring Guides'}
          </h1>
          {blogCms?.subtitle && (
            <p className="text-sm text-neutral-600 dark:text-neutral-300 max-w-2xl">{blogCms.subtitle}</p>
          )}
        </div>

        {loading ? (
          <div className="h-48 bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-200 dark:border-neutral-800 animate-pulse" />
        ) : posts.length === 0 ? (
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-12 text-center space-y-3">
            <BookOpen className="w-8 h-8 text-neutral-400 mx-auto" />
            <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">No editorial articles published yet</h2>
            <p className="text-xs text-neutral-600 dark:text-neutral-300">
              Platform administrators can publish SEO-indexed guides anytime from Admin &rarr; CMS &amp; Blog.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {posts.map((post) => (
              <Link
                key={post.id}
                to={`/blog/${post.slug}`}
                className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 hover:border-[#111111] dark:hover:border-white rounded-2xl overflow-hidden transition-colors flex flex-col"
              >
                {post.imageUrl && (
                  <div className="aspect-[16/9] bg-[#F5F5F5] dark:bg-neutral-800">
                    <ResilientImage src={post.imageUrl} alt={post.title} />
                  </div>
                )}
                <div className="p-5 flex-1 flex flex-col justify-between space-y-3">
                  <div>
                    <p className="text-xs text-[var(--brand-accent)] font-semibold">{post.category}</p>
                    <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white mt-1">{post.title}</h2>
                    <p className="text-xs text-neutral-600 dark:text-neutral-300 mt-2 line-clamp-3">{post.excerpt || post.content}</p>
                  </div>
                  <span className="text-xs font-semibold text-[#111111] dark:text-white">Read Article &rarr;</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 7. Help, Support Tickets & Policies Page                                   */
/* -------------------------------------------------------------------------- */
export const SupportPage: React.FC = () => {
  const { firebaseUser, userAccount } = useAuth();
  const { cms } = usePlatform();

  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState('Account & Verification');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high' | 'urgent'>('medium');
  const [description, setDescription] = useState('');
  const [msg, setMsg] = useState('');

  const loadTickets = async () => {
    if (!firebaseUser) return;
    const snap = await getDocs(query(collection(db, 'supportTickets'), where('userId', '==', firebaseUser.uid), limit(20)));
    setTickets(snap.docs.map((d) => ({ id: d.id, ...d.data() } as SupportTicket)));
  };

  useEffect(() => {
    loadTickets();
  }, [firebaseUser]);

  const createTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    const id = `tkt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    try {
      await setDoc(doc(db, 'supportTickets', id), {
        userId: firebaseUser.uid,
        userName: userAccount?.fullName || firebaseUser.displayName || 'Member',
        subject: subject.trim().slice(0, 160),
        category,
        priority,
        description: description.trim().slice(0, 4000),
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setSubject('');
      setDescription('');
      setMsg('Support ticket opened.');
      await loadTickets();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `supportTickets/${id}`);
    }
  };

  const supportCms = cms.pages?.support;

  return (
    <div className="bg-[#F5F5F5] dark:bg-neutral-950 min-h-screen py-12 transition-colors">
      <SeoHead
        title={supportCms?.seoTitle || 'Help Center & Support Tickets'}
        description={supportCms?.seoDescription || 'Frequently asked questions, marketplace policies, and support ticket management.'}
      />
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-10">
        <div className="space-y-1">
          <p className="text-xs font-semibold text-[var(--brand-accent)]">{supportCms?.kicker || 'Help & Safety'}</p>
          <h1 className="font-display text-3xl font-bold text-[#111111] dark:text-white">
            {supportCms?.title || 'Support Center & Policies'}
          </h1>
          {supportCms?.subtitle && (
            <p className="text-sm text-neutral-600 dark:text-neutral-300 max-w-2xl">{supportCms.subtitle}</p>
          )}
        </div>

        {(cms.legalPrivacy || cms.legalTerms || cms.legalEscrow) && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {cms.legalPrivacy && (
              <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-1.5">
                <p className="text-xs font-semibold text-[var(--brand-accent)]">Privacy &amp; Data Protection</p>
                <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">{cms.legalPrivacy}</p>
              </div>
            )}
            {cms.legalTerms && (
              <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-1.5">
                <p className="text-xs font-semibold text-[var(--brand-accent)]">Marketplace Terms</p>
                <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">{cms.legalTerms}</p>
              </div>
            )}
            {cms.legalEscrow && (
              <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-1.5">
                <p className="text-xs font-semibold text-[var(--brand-accent)]">Escrow &amp; Token Refunds</p>
                <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">{cms.legalEscrow}</p>
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* FAQs */}
          <div className="lg:col-span-6 space-y-4">
            <h2 className="font-display text-xl font-bold text-[#111111] dark:text-white flex items-center gap-2">
              <HelpCircle className="w-5 h-5 text-[var(--brand-accent)]" />
              <span>Frequently Asked Questions</span>
            </h2>
            <div className="space-y-3">
              {cms.faqs.map((faq, idx) => (
                <div key={idx} className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-2">
                  <h3 className="font-display text-sm font-bold text-[#111111] dark:text-white">{faq.question}</h3>
                  <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">{faq.answer}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Support Ticket Console */}
          <div className="lg:col-span-6 space-y-6">
            <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
              <h2 className="font-display text-xl font-bold text-[#111111] dark:text-white">Open a Support Ticket</h2>
              {!firebaseUser ? (
                <div className="space-y-3">
                  <p className="text-xs text-neutral-600 dark:text-neutral-300">Sign in to create and track support requests directly with our team.</p>
                  <Link to="/auth" className="inline-flex px-4 py-2 bg-[var(--brand-accent)] text-white text-xs font-semibold rounded-xl">
                    Sign In
                  </Link>
                </div>
              ) : (
                <form onSubmit={createTicket} className="space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <select value={category} onChange={(e) => setCategory(e.target.value)} className="px-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white">
                      <option>Account &amp; Verification</option>
                      <option>Payments &amp; Withdrawals</option>
                      <option>Project Dispute</option>
                      <option>Technical Bug</option>
                    </select>
                    <select value={priority} onChange={(e) => setPriority(e.target.value as 'low' | 'medium' | 'high' | 'urgent')} className="px-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white">
                      <option value="low">Low Priority</option>
                      <option value="medium">Medium Priority</option>
                      <option value="high">High Priority</option>
                      <option value="urgent">Urgent</option>
                    </select>
                  </div>
                  <input type="text" required minLength={3} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg" />
                  <textarea rows={3} required minLength={5} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Describe your issue..." className="w-full p-3 text-sm bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg" />
                  {msg && <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">{msg}</p>}
                  <button type="submit" className="w-full py-2.5 bg-[#111111] dark:bg-white text-white dark:text-[#111111] text-xs font-semibold rounded-xl">
                    Create Ticket
                  </button>
                </form>
              )}
            </div>

            {firebaseUser && tickets.length > 0 && (
              <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3">
                <h3 className="font-display text-base font-bold text-[#111111] dark:text-white">Your Tickets ({tickets.length})</h3>
                {tickets.map((t) => (
                  <div key={t.id} className="p-3.5 rounded-xl bg-[#F5F5F5] dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs space-y-1">
                    <div className="flex justify-between font-bold text-[#111111] dark:text-white">
                      <span>{t.subject}</span>
                      <span className="uppercase text-[var(--brand-accent)]">{t.status.replace('_', ' ')}</span>
                    </div>
                    <p className="text-neutral-600 dark:text-neutral-300">{t.description}</p>
                    {t.adminReply && (
                      <p className="text-emerald-800 dark:text-emerald-200 bg-white dark:bg-neutral-900 p-2 rounded border border-emerald-200 dark:border-emerald-900 mt-1">
                        Support Reply: {t.adminReply}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
