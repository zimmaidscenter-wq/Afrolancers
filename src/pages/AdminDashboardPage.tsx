import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  Activity,
  BarChart3,
  Bot,
  Coins,
  CreditCard,
  DollarSign,
  Download,
  FileText,
  Landmark,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
  Users,
} from 'lucide-react';
import { authFetch, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { usePlatform } from '../context/PlatformContext';
import { DEFAULT_CATEGORIES } from '../lib/defaultData';
import { logTokenTransaction } from '../lib/monetisation';
import { aggregateAdminLedger, checkTransactionBalance, computeWalletBalance, toCents } from '../lib/financialMath';
import { exportTransactionsCsv } from '../lib/pdfInvoice';
import { SeoHead } from '../components/SeoHead';
import { AdminStatisticsBoard } from '../components/admin/AdminStatisticsBoard';
import { AdminFinanceDashboard } from '../components/admin/AdminFinanceDashboard';
import { AdminCmsManager } from '../components/admin/AdminCmsManager';
import type {
  BlogPost,
  Category,
  CommissionOverride,
  Conversation,
  DisputeRecord,
  JobPosting,
  MonetisationConfig,
  PaymentProviderId,
  Project,
  Proposal,
  PublicProfile,
  Review,
  ServiceListing,
  ServiceOrder,
  SiteCmsConfig,
  SupportTicket,
  TokenTransactionRecord,
  TransactionRecord,
  UserAccount,
  WithdrawalRequest,
} from '../types/marketplace';

type AdminTab = 'overview' | 'statistics' | 'finance' | 'users' | 'marketplace' | 'monetisation' | 'payments' | 'ai' | 'cms';

interface CouponDoc {
  id: string;
  code: string;
  discountPercent: number;
  active: boolean;
}

interface AdCampaignDoc {
  id: string;
  title: string;
  advertiserName: string;
  placement: 'homepage_banner' | 'marketplace_sidebar' | 'category_spotlight';
  targetUrl?: string;
  price?: number;
  currency?: string;
  status: 'active' | 'paused' | 'ended';
}

interface SecurityEventDoc {
  id: string;
  userId: string;
  eventType: string;
  severity: string;
  detail: string;
}

export const AdminDashboardPage: React.FC = () => {
  const { firebaseUser, authReady, isAdmin } = useAuth();
  const { monetisation, cms, selectedCurrency, convertAmount, formatMoney, reloadPlatformData } = usePlatform();

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);

  // Firestore Admin Collections
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [profiles, setProfiles] = useState<PublicProfile[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [jobs, setJobs] = useState<JobPosting[]>([]);
  const [services, setServices] = useState<ServiceListing[]>([]);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [serviceOrders, setServiceOrders] = useState<ServiceOrder[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [tokenTransactions, setTokenTransactions] = useState<TokenTransactionRecord[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [disputes, setDisputes] = useState<DisputeRecord[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [blogPosts, setBlogPosts] = useState<BlogPost[]>([]);
  const [coupons, setCoupons] = useState<CouponDoc[]>([]);
  const [ads, setAds] = useState<AdCampaignDoc[]>([]);
  const [securityEvents, setSecurityEvents] = useState<SecurityEventDoc[]>([]);
  const [flaggedConversations, setFlaggedConversations] = useState<Conversation[]>([]);
  const [adminUids, setAdminUids] = useState<Set<string>>(new Set());

  // Server Config States
  const [paymentAdminCfg, setPaymentAdminCfg] = useState<Record<string, unknown> | null>(null);
  const [aiAdminCfg, setAiAdminCfg] = useState<{
    configured: boolean;
    config: {
      enabled: boolean;
      model: string;
      dailyLimitPerUser: number;
      dailyGlobalLimit: number;
      features: Record<string, boolean>;
    };
    allowedModels: string[];
    metrics: { totalCalls: number; successCalls: number; errorCalls: number; totalCostUsd: number };
    recentLogs: Array<{ id: string; userId: string; feature: string; model: string; status: string; latencyMs: number; createdAt: string }>;
  } | null>(null);
  const [integrationsCfg, setIntegrationsCfg] = useState<{
    email: { provider: string; fromEmail: string; configured: boolean };
    videoMeetings: { provider: string; domain: string };
    analytics: { gaMeasurementId: string; gscVerificationCode: string };
  } | null>(null);

  // AI Executive & Fraud
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiReport, setAiReport] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [verifyingTxId, setVerifyingTxId] = useState('');
  const [processingWithdrawalId, setProcessingWithdrawalId] = useState('');
  const [wdPayoutRefs, setWdPayoutRefs] = useState<Record<string, string>>({});
  const [fraudResult, setFraudResult] = useState<{ target: string; riskLevel: string; flags: string[]; recommendation: string } | null>(null);

  // Filters & Forms
  const [userSearch, setUserSearch] = useState('');
  const [newCatName, setNewCatName] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [newCatSubcategories, setNewCatSubcategories] = useState('');
  const [monetisationDraft, setMonetisationDraft] = useState<MonetisationConfig>(monetisation);
  const [cmsDraft, setCmsDraft] = useState<SiteCmsConfig>(cms);

  // Special Commission Override Builder
  const [ovrLabel, setOvrLabel] = useState('');
  const [ovrScope, setOvrScope] = useState<'category' | 'country' | 'campaign'>('category');
  const [ovrMatch, setOvrMatch] = useState('');
  const [ovrPct, setOvrPct] = useState(5);

  // Coupon & Ad forms
  const [couponCode, setCouponCode] = useState('');
  const [couponPct, setCouponPct] = useState(15);
  const [adTitle, setAdTitle] = useState('');
  const [adAdvertiser, setAdAdvertiser] = useState('');
  const [adPlacement, setAdPlacement] = useState<'homepage_banner' | 'marketplace_sidebar' | 'category_spotlight'>('homepage_banner');
  const [adUrl, setAdUrl] = useState('');
  const [adPrice, setAdPrice] = useState(99);

  // Payment provider credentials forms (write-only inputs, never pre-populated with secrets)
  const [stripeMode, setStripeMode] = useState<'sandbox' | 'live'>('sandbox');
  const [stripeEnabled, setStripeEnabled] = useState(false);
  const [stripePubKey, setStripePubKey] = useState('');
  const [stripeSecKey, setStripeSecKey] = useState('');
  const [stripeWebhookSec, setStripeWebhookSec] = useState('');

  const [paypalMode, setPaypalMode] = useState<'sandbox' | 'live'>('sandbox');
  const [paypalEnabled, setPaypalEnabled] = useState(false);
  const [paypalClientId, setPaypalClientId] = useState('');
  const [paypalSecret, setPaypalSecret] = useState('');

  const [paynowMode, setPaynowMode] = useState<'sandbox' | 'live'>('sandbox');
  const [paynowEnabled, setPaynowEnabled] = useState(false);
  const [paynowIntId, setPaynowIntId] = useState('');
  const [paynowIntKey, setPaynowIntKey] = useState('');
  const [paynowResultUrl, setPaynowResultUrl] = useState('');
  const [paynowReturnUrl, setPaynowReturnUrl] = useState('');
  const [paynowMerchantEmail, setPaynowMerchantEmail] = useState('');

  const [paystackMode, setPaystackMode] = useState<'sandbox' | 'live'>('sandbox');
  const [paystackEnabled, setPaystackEnabled] = useState(false);
  const [paystackPubKey, setPaystackPubKey] = useState('');
  const [paystackSecKey, setPaystackSecKey] = useState('');

  const [flutterwaveMode, setFlutterwaveMode] = useState<'sandbox' | 'live'>('sandbox');
  const [flutterwaveEnabled, setFlutterwaveEnabled] = useState(false);
  const [flutterwavePubKey, setFlutterwavePubKey] = useState('');
  const [flutterwaveSecKey, setFlutterwaveSecKey] = useState('');
  const [flutterwaveSecHash, setFlutterwaveSecHash] = useState('');

  const [dpoMode, setDpoMode] = useState<'sandbox' | 'live'>('sandbox');
  const [dpoEnabled, setDpoEnabled] = useState(false);
  const [dpoCompanyToken, setDpoCompanyToken] = useState('');
  const [dpoServiceType, setDpoServiceType] = useState('');
  const [dpoWebhookSecret, setDpoWebhookSecret] = useState('');

  const [adyenMode, setAdyenMode] = useState<'sandbox' | 'live'>('sandbox');
  const [adyenEnabled, setAdyenEnabled] = useState(false);
  const [adyenApiKey, setAdyenApiKey] = useState('');
  const [adyenMerchantAccount, setAdyenMerchantAccount] = useState('');
  const [adyenHmacKey, setAdyenHmacKey] = useState('');
  const [adyenLiveUrlPrefix, setAdyenLiveUrlPrefix] = useState('');

  const [dlocalMode, setDlocalMode] = useState<'sandbox' | 'live'>('sandbox');
  const [dlocalEnabled, setDlocalEnabled] = useState(false);
  const [dlocalXLogin, setDlocalXLogin] = useState('');
  const [dlocalXTransKey, setDlocalXTransKey] = useState('');
  const [dlocalSecretKey, setDlocalSecretKey] = useState('');

  const [razorpayMode, setRazorpayMode] = useState<'sandbox' | 'live'>('sandbox');
  const [razorpayEnabled, setRazorpayEnabled] = useState(false);
  const [razorpayKeyId, setRazorpayKeyId] = useState('');
  const [razorpayKeySecret, setRazorpayKeySecret] = useState('');
  const [razorpayWebhookSecret, setRazorpayWebhookSecret] = useState('');

  const [xenditMode, setXenditMode] = useState<'sandbox' | 'live'>('sandbox');
  const [xenditEnabled, setXenditEnabled] = useState(false);
  const [xenditSecretKey, setXenditSecretKey] = useState('');
  const [xenditCallbackToken, setXenditCallbackToken] = useState('');

  const [airwallexMode, setAirwallexMode] = useState<'sandbox' | 'live'>('sandbox');
  const [airwallexEnabled, setAirwallexEnabled] = useState(false);
  const [airwallexClientId, setAirwallexClientId] = useState('');
  const [airwallexApiKey, setAirwallexApiKey] = useState('');
  const [airwallexWebhookSecret, setAirwallexWebhookSecret] = useState('');

  const [pesapalMode, setPesapalMode] = useState<'sandbox' | 'live'>('sandbox');
  const [pesapalEnabled, setPesapalEnabled] = useState(false);
  const [pesapalConsumerKey, setPesapalConsumerKey] = useState('');
  const [pesapalConsumerSecret, setPesapalConsumerSecret] = useState('');
  const [pesapalIpnId, setPesapalIpnId] = useState('');
  const [pesapalWebhookSecret, setPesapalWebhookSecret] = useState('');

  const [pesepayMode, setPesepayMode] = useState<'sandbox' | 'live'>('sandbox');
  const [pesepayEnabled, setPesepayEnabled] = useState(false);
  const [pesepayIntegrationKey, setPesepayIntegrationKey] = useState('');
  const [pesepayEncryptionKey, setPesepayEncryptionKey] = useState('');
  const [pesepayWebhookSecret, setPesepayWebhookSecret] = useState('');

  // Blog Post & Support Ticket Reply
  const [blogTitle, setBlogTitle] = useState('');
  const [blogCategory, setBlogCategory] = useState('Remote Work');
  const [blogContent, setBlogContent] = useState('');
  const [ticketReplies, setTicketReplies] = useState<Record<string, string>>({});
  const [disputeNotes, setDisputeNotes] = useState<Record<string, string>>({});

  // Freelancer of the Month Award State
  const [awardUid, setAwardUid] = useState('');
  const [awardMonth, setAwardMonth] = useState('December 2026');
  const [awardNote, setAwardNote] = useState(
    'Outstanding client satisfaction, verified delivery quality, and marketplace professionalism.',
  );
  const [awardBusy, setAwardBusy] = useState(false);

  useEffect(() => {
    setMonetisationDraft(monetisation);
  }, [monetisation]);

  useEffect(() => {
    setCmsDraft(cms);
    if (cms.freelancerOfTheMonth?.uid) {
      setAwardUid((prev) => prev || cms.freelancerOfTheMonth?.uid || '');
    }
  }, [cms]);

  const loadAllAdminData = useCallback(async () => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [
        uSnap,
        pSnap,
        cSnap,
        jSnap,
        sSnap,
        propSnap,
        projSnap,
        ordSnap,
        revSnap,
        tokSnap,
        txSnap,
        wdSnap,
        dispSnap,
        tktSnap,
        blogSnap,
        cpnSnap,
        adSnap,
        secSnap,
        admSnap,
        convSnap,
      ] = await Promise.all([
        getDocs(query(collection(db, 'users'), limit(100))),
        getDocs(query(collection(db, 'publicProfiles'), limit(100))),
        getDocs(query(collection(db, 'categories'), limit(60))),
        getDocs(query(collection(db, 'jobs'), limit(80))),
        getDocs(query(collection(db, 'services'), limit(80))),
        getDocs(query(collection(db, 'proposals'), limit(100))),
        getDocs(query(collection(db, 'projects'), limit(100))),
        getDocs(query(collection(db, 'serviceOrders'), limit(100))),
        getDocs(query(collection(db, 'reviews'), limit(100))),
        getDocs(query(collection(db, 'tokenTransactions'), limit(100))),
        getDocs(query(collection(db, 'transactions'), limit(100))),
        getDocs(query(collection(db, 'withdrawals'), limit(60))),
        getDocs(query(collection(db, 'disputes'), limit(50))),
        getDocs(query(collection(db, 'supportTickets'), limit(60))),
        getDocs(query(collection(db, 'blogPosts'), limit(40))),
        getDocs(query(collection(db, 'coupons'), limit(40))),
        getDocs(query(collection(db, 'adCampaigns'), limit(40))),
        getDocs(query(collection(db, 'securityEvents'), limit(50))),
        getDocs(query(collection(db, 'admins'), limit(30))),
        getDocs(query(collection(db, 'conversations'), where('reported', '==', true), limit(40))),
      ]);

      setUsers(uSnap.docs.map((d) => d.data() as UserAccount));
      const fetchedProfiles = pSnap.docs.map((d) => d.data() as PublicProfile);
      setProfiles(fetchedProfiles);
      setAwardUid((prev) => prev || fetchedProfiles.find((p) => p.accountType === 'freelancer')?.uid || '');
      setCategories(cSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Category)));
      setJobs(jSnap.docs.map((d) => ({ id: d.id, ...d.data() } as JobPosting)));
      setServices(sSnap.docs.map((d) => ({ id: d.id, ...d.data() } as ServiceListing)));
      setProposals(propSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Proposal)));
      setProjects(projSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Project)));
      setServiceOrders(ordSnap.docs.map((d) => ({ id: d.id, ...d.data() } as ServiceOrder)));
      setReviews(revSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Review)));
      setTokenTransactions(tokSnap.docs.map((d) => ({ id: d.id, ...d.data() } as TokenTransactionRecord)));
      setTransactions(txSnap.docs.map((d) => ({ id: d.id, ...d.data() } as TransactionRecord)));
      setWithdrawals(wdSnap.docs.map((d) => ({ id: d.id, ...d.data() } as WithdrawalRequest)));
      setDisputes(dispSnap.docs.map((d) => ({ id: d.id, ...d.data() } as DisputeRecord)));
      setTickets(tktSnap.docs.map((d) => ({ id: d.id, ...d.data() } as SupportTicket)));
      setBlogPosts(blogSnap.docs.map((d) => ({ id: d.id, ...d.data() } as BlogPost)));
      setCoupons(cpnSnap.docs.map((d) => ({ id: d.id, ...d.data() } as CouponDoc)));
      setAds(adSnap.docs.map((d) => ({ id: d.id, ...d.data() } as AdCampaignDoc)));
      setSecurityEvents(secSnap.docs.map((d) => ({ id: d.id, ...d.data() } as SecurityEventDoc)));
      setAdminUids(new Set(admSnap.docs.map((d) => d.id)));
      setFlaggedConversations(convSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Conversation)));

      const [payResp, aiResp, intResp] = await Promise.all([
        authFetch('/api/payments/admin/config'),
        authFetch('/api/ai/admin/config'),
        authFetch('/api/admin/integrations'),
      ]);
      if (payResp.ok) {
        const pJson = await payResp.json();
        setPaymentAdminCfg(pJson);
        setStripeEnabled(Boolean(pJson.stripe?.enabled));
        setStripeMode(pJson.stripe?.mode || 'sandbox');
        setPaypalEnabled(Boolean(pJson.paypal?.enabled));
        setPaypalMode(pJson.paypal?.mode || 'sandbox');
        setPaynowEnabled(Boolean(pJson.paynow?.enabled));
        setPaynowMode(pJson.paynow?.mode || 'sandbox');
        setPaynowResultUrl(pJson.paynow?.resultUrl || '');
        setPaynowReturnUrl(pJson.paynow?.returnUrl || '');
        setPaynowMerchantEmail(pJson.paynow?.merchantEmail || '');
        setPaystackEnabled(Boolean(pJson.paystack?.enabled));
        setPaystackMode(pJson.paystack?.mode || 'sandbox');
        setFlutterwaveEnabled(Boolean(pJson.flutterwave?.enabled));
        setFlutterwaveMode(pJson.flutterwave?.mode || 'sandbox');
        setDpoEnabled(Boolean(pJson.dpo?.enabled));
        setDpoMode(pJson.dpo?.mode || 'sandbox');
        setDpoServiceType(pJson.dpo?.serviceType || '');
        setAdyenEnabled(Boolean(pJson.adyen?.enabled));
        setAdyenMode(pJson.adyen?.mode || 'sandbox');
        setAdyenMerchantAccount(pJson.adyen?.merchantAccount || '');
        setAdyenLiveUrlPrefix(pJson.adyen?.liveUrlPrefix || '');
        setDlocalEnabled(Boolean(pJson.dlocal?.enabled));
        setDlocalMode(pJson.dlocal?.mode || 'sandbox');
        setRazorpayEnabled(Boolean(pJson.razorpay?.enabled));
        setRazorpayMode(pJson.razorpay?.mode || 'sandbox');
        setXenditEnabled(Boolean(pJson.xendit?.enabled));
        setXenditMode(pJson.xendit?.mode || 'sandbox');
        setAirwallexEnabled(Boolean(pJson.airwallex?.enabled));
        setAirwallexMode(pJson.airwallex?.mode || 'sandbox');
        setPesapalEnabled(Boolean(pJson.pesapal?.enabled));
        setPesapalMode(pJson.pesapal?.mode || 'sandbox');
        setPesapalIpnId(pJson.pesapal?.ipnId || '');
        setPesepayEnabled(Boolean(pJson.pesepay?.enabled));
        setPesepayMode(pJson.pesepay?.mode || 'sandbox');
      }
      if (aiResp.ok) setAiAdminCfg(await aiResp.json());
      if (intResp.ok) setIntegrationsCfg(await intResp.json());
    } catch (err) {
      console.warn('Admin load warning:', err);
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    loadAllAdminData();
  }, [loadAllAdminData]);

  if (!authReady) {
    return <div className="max-w-7xl mx-auto p-10"><div className="h-64 bg-[#F5F5F5] rounded-2xl animate-pulse" /></div>;
  }

  if (!firebaseUser || !isAdmin) {
    return (
      <div className="max-w-2xl mx-auto p-12 text-center space-y-4">
        <Lock className="w-10 h-10 text-[var(--brand-accent)] mx-auto" />
        <h1 className="font-display text-2xl font-bold text-[#111111] dark:text-white">Administrator Access Required</h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-300">
          This control center is restricted to verified platform administrators (`zimmaidscentre@gmail.com` or assigned admin roles).
        </p>
        <Link to="/" className="inline-flex px-5 py-2.5 bg-[#111111] text-white text-sm font-semibold rounded-xl">
          Return Home
        </Link>
      </div>
    );
  }

  const adminLedger = aggregateAdminLedger({
    transactions,
    withdrawals,
    convertAmount,
    targetCurrency: selectedCurrency,
  });
  const verifiedTxs = transactions.filter((t) => t.status === 'verified' && t.type !== 'refund' && t.type !== 'withdrawal');
  const totalGmv = adminLedger.totalGmv;
  const totalPlatformRev = adminLedger.netPlatformRevenue;
  const pendingWithdrawals = adminLedger.pendingWithdrawalCount;
  const maxBar = Math.max(1, users.length, jobs.length, services.length, verifiedTxs.length);

  const handleRunAiAdminReport = async () => {
    setAiBusy(true);
    try {
      const resp = await authFetch('/api/ai/admin-report', {
        method: 'POST',
        body: JSON.stringify({
          stats: {
            users: users.length,
            freelancers: users.filter((u) => u.accountType === 'freelancer').length,
            clients: users.filter((u) => u.accountType === 'client' || u.accountType === 'company').length,
            jobs: jobs.length,
            services: services.length,
            verifiedTransactions: verifiedTxs.length,
            totalGmv,
            totalPlatformRev,
            pendingWithdrawals,
            openDisputes: disputes.filter((d) => d.status === 'open').length,
          },
          question: aiQuestion || 'Generate an executive operational briefing and identify immediate priorities.',
        }),
      });
      const json = await resp.json();
      setAiReport(json.report || json.error || 'No report returned.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleFraudCheck = async (targetLabel: string, payload: unknown) => {
    const resp = await authFetch('/api/ai/fraud-check', {
      method: 'POST',
      body: JSON.stringify({ targetType: targetLabel, payload }),
    });
    const json = await resp.json();
    if (resp.ok) {
      setFraudResult({ target: targetLabel, riskLevel: json.riskLevel, flags: json.flags || [], recommendation: json.recommendation });
    } else {
      setNotice(json.error || 'Fraud check unavailable.');
    }
  };

  const toggleUserVerify = async (u: UserAccount) => {
    const next = !u.verified;
    await updateDoc(doc(db, 'users', u.uid), { verified: next, updatedAt: serverTimestamp() });
    try {
      await updateDoc(doc(db, 'publicProfiles', u.uid), { verified: next, updatedAt: serverTimestamp() });
    } catch {
      // Public profile might not exist yet
    }
    setNotice(`User ${u.fullName} ${next ? 'verified' : 'unverified'}.`);
    await loadAllAdminData();
  };

  const toggleUserSuspend = async (u: UserAccount) => {
    const next = !u.suspended;
    await updateDoc(doc(db, 'users', u.uid), { suspended: next, updatedAt: serverTimestamp() });
    setNotice(`User ${u.fullName} ${next ? 'suspended' : 'restored'}.`);
    await loadAllAdminData();
  };

  const toggleSubAdmin = async (u: UserAccount) => {
    if (adminUids.has(u.uid)) {
      await deleteDoc(doc(db, 'admins', u.uid));
      setNotice(`Removed sub-admin access for ${u.fullName}.`);
    } else {
      await setDoc(doc(db, 'admins', u.uid), {
        uid: u.uid,
        email: u.email,
        role: 'moderator',
        assignedBy: firebaseUser.uid,
        createdAt: serverTimestamp(),
      });
      setNotice(`Granted moderator admin access to ${u.fullName}.`);
    }
    await loadAllAdminData();
  };

  const grantUserTokens = async (u: UserAccount, creditType: 'proposal_tokens' | 'ai_credits', amount: number) => {
    const isProposal = creditType === 'proposal_tokens';
    const current = isProposal ? (u.proposalTokens ?? 0) : (u.aiCredits ?? 0);
    const nextBal = Math.max(0, current + amount);
    await updateDoc(doc(db, 'users', u.uid), {
      ...(isProposal ? { proposalTokens: nextBal } : { aiCredits: nextBal }),
      updatedAt: serverTimestamp(),
    });
    await logTokenTransaction({
      userId: u.uid,
      creditType,
      action: 'admin_grant',
      delta: amount,
      balanceAfter: nextBal,
      note: `Administrator granted +${amount} ${isProposal ? 'Proposal Tokens' : 'AI Credits'}.`,
    });
    try {
      const notifId = `notif_tok_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await setDoc(doc(db, 'notifications', notifId), {
        userId: u.uid,
        title: `+${amount} ${isProposal ? 'Proposal Tokens' : 'AI Credits'} Added`,
        body: `An administrator credited +${amount} ${isProposal ? 'Proposal Tokens (for job bids)' : 'AI Credits (for AI tools)'} to your account (new balance: ${nextBal}).`,
        type: 'tokens',
        link: '/dashboard',
        read: false,
        createdAt: serverTimestamp(),
      });
    } catch {
      // Non-blocking notification
    }
    setNotice(`Granted +${amount} ${isProposal ? 'Proposal Tokens' : 'AI Credits'} to ${u.fullName} (balance: ${nextBal}).`);
    await loadAllAdminData();
  };

  const handleAwardFreelancerOfTheMonth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!awardUid) return;
    const selectedProfile = profiles.find((p) => p.uid === awardUid);
    if (!selectedProfile) return;
    setAwardBusy(true);
    try {
      const userSnap = await getDoc(doc(db, 'users', awardUid));
      const existingPt = userSnap.exists() ? Number((userSnap.data() as UserAccount).proposalTokens || 0) : 0;
      const nextPt = existingPt + 200;

      if (userSnap.exists()) {
        await updateDoc(doc(db, 'users', awardUid), {
          proposalTokens: nextPt,
          updatedAt: serverTimestamp(),
        });
        await logTokenTransaction({
          userId: awardUid,
          creditType: 'proposal_tokens',
          action: 'award',
          delta: 200,
          balanceAfter: nextPt,
          note: `Freelancer of the Month (${awardMonth.trim() || 'December 2026'}) +200 Proposal Tokens award.`,
        });
      }

      try {
        await updateDoc(doc(db, 'publicProfiles', awardUid), {
          featured: true,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking featured sync
      }

      const nextCms: SiteCmsConfig = {
        ...cmsDraft,
        freelancerOfTheMonth: {
          uid: selectedProfile.uid,
          displayName: selectedProfile.displayName,
          headline: selectedProfile.headline || 'Featured Afro-Lancers Specialist',
          avatarUrl: selectedProfile.avatarUrl || '',
          country: selectedProfile.country || '',
          city: selectedProfile.city || '',
          monthLabel: awardMonth.trim() || 'December 2026',
          awardNote: awardNote.trim(),
          tokensAwarded: 200,
          awardedAt: new Date().toISOString(),
        },
      };

      await setDoc(doc(db, 'platformSettings', 'siteCms'), {
        key: 'siteCms',
        data: nextCms,
        updatedAt: serverTimestamp(),
      });
      setCmsDraft(nextCms);

      const notifId = `notif_fotm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await setDoc(doc(db, 'notifications', notifId), {
        userId: awardUid,
        title: `Congratulations! Freelancer of the Month (+200 Proposal Tokens)`,
        body: `You have been crowned Afro-Lancers Freelancer of the Month (${awardMonth.trim() || 'December 2026'}) and awarded 200 Proposal Tokens!`,
        type: 'award',
        link: '/dashboard',
        read: false,
        createdAt: serverTimestamp(),
      });

      await reloadPlatformData();
      await loadAllAdminData();
      setNotice(
        `${selectedProfile.displayName} crowned Freelancer of the Month (${awardMonth.trim()}) and credited +200 Proposal Tokens!`,
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `publicProfiles/${awardUid}`);
    } finally {
      setAwardBusy(false);
    }
  };

  const handleAdminModerateJob = async (j: JobPosting, nextStatus: 'published' | 'paused' | 'closed') => {
    try {
      await updateDoc(doc(db, 'jobs', j.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });

      let refundedCount = 0;
      if (nextStatus === 'paused' || nextStatus === 'closed') {
        const propSnap = await getDocs(query(collection(db, 'proposals'), where('jobId', '==', j.id), limit(80)));
        for (const pDoc of propSnap.docs) {
          const prop = { id: pDoc.id, ...pDoc.data() } as Proposal;
          const cost = Number(prop.tokenCost || 0);
          if (cost > 0 && !prop.tokensRefunded && prop.status !== 'accepted' && prop.status !== 'withdrawn') {
            try {
              const applicantSnap = await getDoc(doc(db, 'users', prop.freelancerId));
              const currentPt = applicantSnap.exists() ? Number((applicantSnap.data() as UserAccount).proposalTokens || 0) : 0;
              const nextPt = currentPt + cost;
              const batch = writeBatch(db);
              if (applicantSnap.exists()) {
                batch.update(doc(db, 'users', prop.freelancerId), {
                  proposalTokens: nextPt,
                  lastRefundProposalId: prop.id,
                  updatedAt: serverTimestamp(),
                });
              }
              batch.update(doc(db, 'proposals', prop.id), {
                tokensRefunded: true,
                updatedAt: serverTimestamp(),
              });
              await batch.commit();
              await logTokenTransaction({
                userId: prop.freelancerId,
                creditType: 'proposal_tokens',
                action: 'job_refund',
                delta: cost,
                balanceAfter: nextPt,
                referenceId: j.id,
                note: `Refunded +${cost} Proposal Tokens after job "${j.title}" was ${nextStatus} by administration.`,
              });
              await setDoc(doc(db, 'notifications', `notif_ref_${Date.now()}_${prop.id.slice(0, 6)}`), {
                userId: prop.freelancerId,
                title: `+${cost} Proposal Tokens Refunded`,
                body: `Job "${j.title}" was ${nextStatus} by administration. Your ${cost} Proposal Tokens have been refunded.`,
                type: 'tokens',
                link: '/dashboard?tab=finance',
                read: false,
                createdAt: serverTimestamp(),
              });
              refundedCount += 1;
            } catch {
              // Non-blocking per-proposal refund fallback
            }
          }
        }
      }

      setNotice(
        `Job "${j.title}" updated to ${nextStatus}${refundedCount > 0 ? ` (${refundedCount} proposal token refunds issued)` : ''}.`,
      );
      await loadAllAdminData();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `jobs/${j.id}`);
    }
  };

  const handleVerifyTransaction = async (t: TransactionRecord) => {
    if (verifyingTxId) return;
    if (t.status !== 'pending') {
      setNotice(`Transaction ${t.invoiceNumber} is already ${t.status}; duplicate fulfillment blocked.`);
      return;
    }
    setVerifyingTxId(t.id);
    try {
      const txRef = doc(db, 'transactions', t.id);
      const tokenLogsToWrite: Array<{
        userId: string;
        creditType: 'proposal_tokens' | 'ai_credits';
        action: 'purchase' | 'monthly_allocation';
        delta: number;
        balanceAfter: number;
        referenceId: string;
        note: string;
      }> = [];
      let verifiedInvoice = t.invoiceNumber;
      let notifPayload: { userId: string; title: string; body: string; link?: string } | null = null;
      let sellerNotifPayload: { userId: string; title: string; body: string; link?: string } | null = null;

      await runTransaction(db, async (trx) => {
        const txSnap = await trx.get(txRef);
        if (!txSnap.exists()) {
          throw new Error('Transaction record no longer exists.');
        }
        const freshTx = { id: txSnap.id, ...(txSnap.data() as Omit<TransactionRecord, 'id'>) };
        if (freshTx.status !== 'pending') {
          throw new Error(`Transaction ${freshTx.invoiceNumber} is already ${freshTx.status}; duplicate fulfillment blocked.`);
        }
        const balanceCheck = checkTransactionBalance(freshTx);
        if (!balanceCheck.balanced) {
          throw new Error(`Balance check failed: ${balanceCheck.reason || 'Imbalanced transaction'}`);
        }
        verifiedInvoice = freshTx.invoiceNumber;

        // Cross-check service order beneficiary and amount BEFORE verifying
        if (freshTx.type === 'service_order' && freshTx.referenceId) {
          const orderRef = doc(db, 'serviceOrders', freshTx.referenceId);
          const orderSnap = await trx.get(orderRef);
          if (!orderSnap.exists()) {
            throw new Error(`Referenced service order ${freshTx.referenceId} not found.`);
          }
          const orderData = orderSnap.data() as ServiceOrder;
          if (orderData.sellerId !== freshTx.counterpartyId) {
            throw new Error(`Beneficiary mismatch: transaction names ${freshTx.counterpartyId}, order seller is ${orderData.sellerId}.`);
          }
          if (toCents(orderData.amount) !== toCents(freshTx.amount)) {
            throw new Error(`Amount mismatch: transaction is ${freshTx.amount}, order total is ${orderData.amount}.`);
          }
          trx.update(orderRef, {
            paymentStatus: 'paid',
            status: 'in_progress',
            paymentProvider: freshTx.provider,
            paymentReference: freshTx.providerTxId || freshTx.invoiceNumber,
            updatedAt: serverTimestamp(),
          });
          notifPayload = {
            userId: freshTx.userId,
            title: 'Service Order Payment Verified',
            body: `Your service order payment (Invoice ${freshTx.invoiceNumber}) is verified and now In Progress.`,
            link: '/dashboard?tab=orders',
          };
          sellerNotifPayload = {
            userId: freshTx.counterpartyId || orderData.sellerId,
            title: 'Paid Service Order Ready',
            body: `Payment verified for order ${freshTx.referenceId}. You can now deliver work in Service Orders.`,
            link: '/dashboard?tab=orders',
          };
        } else if (freshTx.type === 'proposal_tokens' && freshTx.userId) {
          const match = (freshTx.referenceId || '').match(/^pt_(\d+)_/);
          const tokenCount = match ? Number(match[1]) : 50;
          if (!Number.isInteger(tokenCount) || tokenCount <= 0) {
            throw new Error('Invalid Proposal Token pack quantity.');
          }
          const userRef = doc(db, 'users', freshTx.userId);
          const userSnap = await trx.get(userRef);
          if (userSnap.exists()) {
            const currentPt = Number((userSnap.data() as UserAccount).proposalTokens || 0);
            const nextPt = currentPt + tokenCount;
            trx.update(userRef, { proposalTokens: nextPt, updatedAt: serverTimestamp() });
            tokenLogsToWrite.push({
              userId: freshTx.userId,
              creditType: 'proposal_tokens',
              action: 'purchase',
              delta: tokenCount,
              balanceAfter: nextPt,
              referenceId: freshTx.referenceId || freshTx.id,
              note: `Invoice ${freshTx.invoiceNumber}: +${tokenCount} Proposal Tokens purchased.`,
            });
            notifPayload = {
              userId: freshTx.userId,
              title: `+${tokenCount} Proposal Tokens Credited`,
              body: `Invoice ${freshTx.invoiceNumber} verified. +${tokenCount} Proposal Tokens added for job bids.`,
              link: '/dashboard?tab=finance',
            };
          }
        } else if (freshTx.type === 'ai_credits' && freshTx.userId) {
          const match = (freshTx.referenceId || '').match(/^(?:ai|tokens)_(\d+)_/);
          const creditCount = match ? Number(match[1]) : monetisation.aiCreditPackAmount;
          if (!Number.isInteger(creditCount) || creditCount <= 0) {
            throw new Error('Invalid AI Credit pack quantity.');
          }
          const userRef = doc(db, 'users', freshTx.userId);
          const userSnap = await trx.get(userRef);
          if (userSnap.exists()) {
            const currentCredits = Number((userSnap.data() as UserAccount).aiCredits || 0);
            const nextCredits = currentCredits + creditCount;
            trx.update(userRef, { aiCredits: nextCredits, updatedAt: serverTimestamp() });
            tokenLogsToWrite.push({
              userId: freshTx.userId,
              creditType: 'ai_credits',
              action: 'purchase',
              delta: creditCount,
              balanceAfter: nextCredits,
              referenceId: freshTx.referenceId || freshTx.id,
              note: `Invoice ${freshTx.invoiceNumber}: +${creditCount} AI Credits purchased.`,
            });
            notifPayload = {
              userId: freshTx.userId,
              title: `+${creditCount} AI Credits Credited`,
              body: `Invoice ${freshTx.invoiceNumber} verified. +${creditCount} AI Credits added to your workspace.`,
              link: '/dashboard?tab=finance',
            };
          }
        } else if (freshTx.type === 'subscription' && freshTx.userId && freshTx.referenceId) {
          const plan = monetisation.plans.find((p) => p.id === freshTx.referenceId);
          const userRef = doc(db, 'users', freshTx.userId);
          const userSnap = await trx.get(userRef);
          if (userSnap.exists()) {
            const uData = userSnap.data() as UserAccount;
            const bonusAi = plan?.aiCreditAllowance || 0;
            const bonusPt = plan?.proposalTokenMonthly || 0;
            const nextAi = (uData.aiCredits || 0) + bonusAi;
            const nextPt = (uData.proposalTokens || 0) + bonusPt;
            trx.update(userRef, {
              subscriptionPlanId: freshTx.referenceId,
              subscriptionStatus: 'active',
              aiCredits: nextAi,
              proposalTokens: nextPt,
              updatedAt: serverTimestamp(),
            });
            if (bonusPt > 0) {
              tokenLogsToWrite.push({
                userId: freshTx.userId,
                creditType: 'proposal_tokens',
                action: 'monthly_allocation',
                delta: bonusPt,
                balanceAfter: nextPt,
                referenceId: freshTx.referenceId,
                note: `Plan ${plan?.name || freshTx.referenceId} activation (+${bonusPt} Proposal Tokens).`,
              });
            }
            if (bonusAi > 0) {
              tokenLogsToWrite.push({
                userId: freshTx.userId,
                creditType: 'ai_credits',
                action: 'purchase',
                delta: bonusAi,
                balanceAfter: nextAi,
                referenceId: freshTx.referenceId,
                note: `Plan ${plan?.name || freshTx.referenceId} activation (+${bonusAi} AI Credits).`,
              });
            }
            notifPayload = {
              userId: freshTx.userId,
              title: `Subscription Active: ${plan?.name || freshTx.referenceId}`,
              body: `Your subscription is active (Invoice ${freshTx.invoiceNumber}).`,
            };
          }
        } else if (freshTx.type === 'verification_service' && freshTx.userId) {
          trx.update(doc(db, 'users', freshTx.userId), {
            verified: true,
            premiumVerificationPaid: true,
            updatedAt: serverTimestamp(),
          });
          notifPayload = {
            userId: freshTx.userId,
            title: 'Premium Verification Approved',
            body: `Your Trusted Verified Badge is now active across Afro-Lancers.com (Invoice ${freshTx.invoiceNumber}).`,
            link: '/dashboard?tab=profile',
          };
        } else if (freshTx.type === 'corporate_package' && freshTx.userId && freshTx.referenceId) {
          const pkg = monetisation.corporatePackages?.find((p) => p.id === freshTx.referenceId);
          const userRef = doc(db, 'users', freshTx.userId);
          const userSnap = await trx.get(userRef);
          if (userSnap.exists()) {
            const uData = userSnap.data() as UserAccount;
            const addAi = pkg?.aiCreditsIncluded || 0;
            const nextAi = (uData.aiCredits || 0) + addAi;
            trx.update(userRef, {
              corporatePackageId: freshTx.referenceId,
              aiCredits: nextAi,
              updatedAt: serverTimestamp(),
            });
            if (addAi > 0) {
              tokenLogsToWrite.push({
                userId: freshTx.userId,
                creditType: 'ai_credits',
                action: 'purchase',
                delta: addAi,
                balanceAfter: nextAi,
                referenceId: freshTx.referenceId,
                note: `Corporate package "${pkg?.name || freshTx.referenceId}" (+${addAi} AI Credits).`,
              });
            }
            notifPayload = {
              userId: freshTx.userId,
              title: `Corporate Package Active: ${pkg?.name || freshTx.referenceId}`,
              body: `Your enterprise recruitment package and ${addAi} AI Credits are now active.`,
            };
          }
        } else if (freshTx.type === 'portfolio_promotion' && freshTx.userId) {
          const profRef = doc(db, 'publicProfiles', freshTx.userId);
          const profSnap = await trx.get(profRef);
          if (profSnap.exists()) {
            trx.update(profRef, { portfolioPromoted: true, updatedAt: serverTimestamp() });
          }
          notifPayload = {
            userId: freshTx.userId,
            title: 'Premium Portfolio Promotion Active',
            body: `Your portfolio showcase is now promoted in talent discovery (Invoice ${freshTx.invoiceNumber}).`,
            link: '/dashboard?tab=profile',
          };
        } else if (freshTx.type === 'featured_listing' && freshTx.referenceId) {
          if (freshTx.referenceId.startsWith('job_')) {
            trx.update(doc(db, 'jobs', freshTx.referenceId), { featured: true, updatedAt: serverTimestamp() });
          } else if (freshTx.referenceId.startsWith('svc_')) {
            trx.update(doc(db, 'services', freshTx.referenceId), { sponsored: true, featured: true, updatedAt: serverTimestamp() });
          } else {
            trx.update(doc(db, 'publicProfiles', freshTx.referenceId), { featured: true, updatedAt: serverTimestamp() });
          }
          notifPayload = {
            userId: freshTx.userId,
            title: 'Listing Boost Activated',
            body: `Your featured/sponsored promotion (${freshTx.referenceId}) is now live.`,
          };
        } else if (freshTx.type === 'ad_campaign' && freshTx.referenceId) {
          trx.update(doc(db, 'adCampaigns', freshTx.referenceId), { status: 'active', updatedAt: serverTimestamp() });
          notifPayload = {
            userId: freshTx.userId,
            title: 'Ad Campaign Activated',
            body: `Your advertising placement (${freshTx.referenceId}) is now live across Afro-Lancers.com.`,
          };
        } else if (freshTx.type === 'milestone' && freshTx.counterpartyId) {
          notifPayload = {
            userId: freshTx.userId,
            title: 'Milestone Payment Verified',
            body: `Milestone invoice ${freshTx.invoiceNumber} verified in the ledger.`,
            link: '/dashboard?tab=projects',
          };
          sellerNotifPayload = {
            userId: freshTx.counterpartyId,
            title: 'Milestone Funded & Verified',
            body: `Client payment verified (Invoice ${freshTx.invoiceNumber}). Net earnings credited: ${formatMoney(freshTx.netAmount ?? 0, freshTx.currency)}.`,
            link: '/dashboard?tab=finance',
          };
        }

        trx.update(txRef, {
          status: 'verified',
          updatedAt: serverTimestamp(),
        });
      });

      if (t.type === 'verification_service' && t.userId) {
        try {
          await updateDoc(doc(db, 'publicProfiles', t.userId), { verified: true, updatedAt: serverTimestamp() });
        } catch {
          // Profile may not exist yet
        }
      }
      for (const entry of tokenLogsToWrite) {
        await logTokenTransaction(entry);
      }
      if (notifPayload) {
        try {
          await setDoc(doc(db, 'notifications', `notif_tx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`), {
            userId: (notifPayload as { userId: string }).userId,
            title: (notifPayload as { title: string }).title,
            body: (notifPayload as { body: string }).body,
            type: 'payment',
            link: (notifPayload as { link?: string }).link || '/dashboard',
            read: false,
            createdAt: serverTimestamp(),
          });
        } catch {
          // Non-blocking notification
        }
      }
      if (sellerNotifPayload) {
        try {
          await setDoc(doc(db, 'notifications', `notif_txs_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`), {
            userId: (sellerNotifPayload as { userId: string }).userId,
            title: (sellerNotifPayload as { title: string }).title,
            body: (sellerNotifPayload as { body: string }).body,
            type: 'order',
            link: (sellerNotifPayload as { link?: string }).link || '/dashboard?tab=finance',
            read: false,
            createdAt: serverTimestamp(),
          });
        } catch {
          // Non-blocking notification
        }
      }

      setNotice(`Transaction ${verifiedInvoice} atomically verified, balanced, and fulfilled.`);
      await loadAllAdminData();
    } catch (err) {
      if (err instanceof Error && !('code' in err)) {
        setNotice(`Verification blocked: ${err.message}`);
      } else {
        handleFirestoreError(err, OperationType.UPDATE, `transactions/${t.id}`);
      }
    } finally {
      setVerifyingTxId('');
    }
  };

  const handleRefundTransaction = async (t: TransactionRecord) => {
    if (verifyingTxId || t.status === 'refunded') return;
    setVerifyingTxId(t.id);
    try {
      await updateDoc(doc(db, 'transactions', t.id), {
        status: 'refunded',
        updatedAt: serverTimestamp(),
      });
      if (t.userId) {
        try {
          await setDoc(doc(db, 'notifications', `notif_ref_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`), {
            userId: t.userId,
            title: `Payment Refunded (${t.invoiceNumber})`,
            body: `Invoice ${t.invoiceNumber} (${formatMoney(t.amount, t.currency)}) has been marked as refunded in the ledger.`,
            type: 'payment',
            link: '/dashboard?tab=finance',
            read: false,
            createdAt: serverTimestamp(),
          });
        } catch {
          // Non-blocking notification
        }
      }
      setNotice(`Transaction ${t.invoiceNumber} marked as refunded.`);
      await loadAllAdminData();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `transactions/${t.id}`);
    } finally {
      setVerifyingTxId('');
    }
  };

  const handleSeedCategories = async () => {
    for (let i = 0; i < DEFAULT_CATEGORIES.length; i += 1) {
      const c = DEFAULT_CATEGORIES[i];
      await setDoc(doc(db, 'categories', c.slug), {
        name: c.name,
        slug: c.slug,
        description: c.description,
        iconName: c.iconName,
        subcategories: c.subcategories,
        active: true,
        sortOrder: i + 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await reloadPlatformData();
    await loadAllAdminData();
    setNotice(`All ${DEFAULT_CATEGORIES.length} global marketplace categories & subcategories saved to Firestore.`);
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newCatName.trim().length < 2) return;
    const slug = newCatName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
    const subcategories = newCatSubcategories
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 25);
    await setDoc(doc(db, 'categories', slug), {
      name: newCatName.trim(),
      slug,
      description: newCatDesc.trim(),
      iconName: 'Layers',
      subcategories,
      active: true,
      sortOrder: categories.length + 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    setNewCatName('');
    setNewCatDesc('');
    setNewCatSubcategories('');
    await reloadPlatformData();
    await loadAllAdminData();
  };

  const handleSaveMonetisation = async (e: React.FormEvent) => {
    e.preventDefault();
    const syncedPlans = monetisationDraft.plans.map((pl) => {
      if (pl.id === 'freelancer-free') {
        return {
          ...pl,
          commissionPct: monetisationDraft.tierCommissions.free,
          proposalTokenMonthly: monetisationDraft.proposalTokenConfig.monthlyFree,
        };
      }
      if (pl.id === 'freelancer-pro') {
        return {
          ...pl,
          commissionPct: monetisationDraft.tierCommissions.pro,
          proposalTokenMonthly: monetisationDraft.proposalTokenConfig.monthlyPro,
        };
      }
      if (pl.id === 'freelancer-elite') {
        return {
          ...pl,
          commissionPct: monetisationDraft.tierCommissions.elite,
          proposalTokenMonthly: monetisationDraft.proposalTokenConfig.monthlyElite,
        };
      }
      return pl;
    });
    const nextConfig: MonetisationConfig = {
      ...monetisationDraft,
      freelancerCommissionPct: monetisationDraft.tierCommissions.free,
      plans: syncedPlans,
    };
    await setDoc(doc(db, 'platformSettings', 'monetisation'), {
      key: 'monetisation',
      data: nextConfig,
      updatedAt: serverTimestamp(),
    });
    setMonetisationDraft(nextConfig);
    await reloadPlatformData();
    setNotice('All commissions, special overrides, Proposal Token rules, AI Credit packs, and 10 revenue stream prices saved.');
  };

  const handleAddCommissionOverride = () => {
    if (!ovrLabel.trim() || !ovrMatch.trim()) return;
    const newOvr: CommissionOverride = {
      id: `ovr_${Date.now().toString(36)}`,
      label: ovrLabel.trim(),
      scope: ovrScope,
      matchValue: ovrMatch.trim(),
      commissionPct: Math.max(0, Math.min(50, Number(ovrPct) || 0)),
      active: true,
    };
    setMonetisationDraft((prev) => ({
      ...prev,
      commissionOverrides: [newOvr, ...(prev.commissionOverrides || [])],
    }));
    setOvrLabel('');
    setOvrMatch('');
  };

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!couponCode.trim()) return;
    const clean = couponCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    await setDoc(doc(db, 'coupons', clean), {
      code: clean,
      discountPercent: Number(couponPct),
      active: true,
      createdAt: serverTimestamp(),
    });
    setCouponCode('');
    await loadAllAdminData();
  };

  const handleCreateAd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adTitle.trim() || !adAdvertiser.trim()) return;
    const id = `ad_${Date.now()}`;
    await setDoc(doc(db, 'adCampaigns', id), {
      title: adTitle.trim(),
      advertiserName: adAdvertiser.trim(),
      placement: adPlacement,
      targetUrl: adUrl.trim(),
      price: Number(adPrice) || 0,
      currency: 'USD',
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    setAdTitle('');
    setAdAdvertiser('');
    setAdUrl('');
    await loadAllAdminData();
  };

  const savePaymentProvider = async (provider: PaymentProviderId) => {
    const payload =
      provider === 'stripe'
        ? { enabled: stripeEnabled, mode: stripeMode, publishableKey: stripePubKey, secretKey: stripeSecKey, webhookSecret: stripeWebhookSec }
        : provider === 'paypal'
        ? { enabled: paypalEnabled, mode: paypalMode, clientId: paypalClientId, clientSecret: paypalSecret }
        : provider === 'paynow'
        ? { enabled: paynowEnabled, mode: paynowMode, integrationId: paynowIntId, integrationKey: paynowIntKey, resultUrl: paynowResultUrl, returnUrl: paynowReturnUrl, merchantEmail: paynowMerchantEmail }
        : provider === 'paystack'
        ? { enabled: paystackEnabled, mode: paystackMode, publicKey: paystackPubKey, secretKey: paystackSecKey }
        : provider === 'flutterwave'
        ? { enabled: flutterwaveEnabled, mode: flutterwaveMode, publicKey: flutterwavePubKey, secretKey: flutterwaveSecKey, secretHash: flutterwaveSecHash }
        : provider === 'dpo'
        ? { enabled: dpoEnabled, mode: dpoMode, companyToken: dpoCompanyToken, serviceType: dpoServiceType, webhookSecret: dpoWebhookSecret }
        : provider === 'adyen'
        ? { enabled: adyenEnabled, mode: adyenMode, apiKey: adyenApiKey, merchantAccount: adyenMerchantAccount, hmacKey: adyenHmacKey, liveUrlPrefix: adyenLiveUrlPrefix }
        : provider === 'dlocal'
        ? { enabled: dlocalEnabled, mode: dlocalMode, xLogin: dlocalXLogin, xTransKey: dlocalXTransKey, secretKey: dlocalSecretKey }
        : provider === 'razorpay'
        ? { enabled: razorpayEnabled, mode: razorpayMode, keyId: razorpayKeyId, keySecret: razorpayKeySecret, webhookSecret: razorpayWebhookSecret }
        : provider === 'xendit'
        ? { enabled: xenditEnabled, mode: xenditMode, secretKey: xenditSecretKey, callbackToken: xenditCallbackToken }
        : provider === 'airwallex'
        ? { enabled: airwallexEnabled, mode: airwallexMode, clientId: airwallexClientId, apiKey: airwallexApiKey, webhookSecret: airwallexWebhookSecret }
        : provider === 'pesapal'
        ? { enabled: pesapalEnabled, mode: pesapalMode, consumerKey: pesapalConsumerKey, consumerSecret: pesapalConsumerSecret, ipnId: pesapalIpnId, webhookSecret: pesapalWebhookSecret }
        : { enabled: pesepayEnabled, mode: pesepayMode, integrationKey: pesepayIntegrationKey, encryptionKey: pesepayEncryptionKey, webhookSecret: pesepayWebhookSecret };

    const resp = await authFetch('/api/payments/admin/config', {
      method: 'POST',
      body: JSON.stringify({ provider, payload }),
    });
    const json = await resp.json();
    if (resp.ok) {
      setNotice(`${provider.toUpperCase()} configuration encrypted and saved (${json.connectionStatus}).`);
      if (provider === 'paystack') setPaystackSecKey('');
      if (provider === 'flutterwave') {
        setFlutterwaveSecKey('');
        setFlutterwaveSecHash('');
      }
      if (provider === 'dpo') {
        setDpoCompanyToken('');
        setDpoWebhookSecret('');
      }
      if (provider === 'adyen') {
        setAdyenApiKey('');
        setAdyenHmacKey('');
      }
      if (provider === 'dlocal') {
        setDlocalXTransKey('');
        setDlocalSecretKey('');
      }
      if (provider === 'razorpay') {
        setRazorpayKeySecret('');
        setRazorpayWebhookSecret('');
      }
      if (provider === 'xendit') {
        setXenditSecretKey('');
        setXenditCallbackToken('');
      }
      if (provider === 'airwallex') {
        setAirwallexApiKey('');
        setAirwallexWebhookSecret('');
      }
      if (provider === 'pesapal') {
        setPesapalConsumerSecret('');
        setPesapalWebhookSecret('');
      }
      if (provider === 'pesepay') {
        setPesepayIntegrationKey('');
        setPesepayEncryptionKey('');
        setPesepayWebhookSecret('');
      }
      await loadAllAdminData();
      await reloadPlatformData();
    } else {
      setNotice(json.error || `Failed to save ${provider}.`);
    }
  };

  const testPaymentProvider = async (provider: PaymentProviderId) => {
    const resp = await authFetch(`/api/payments/admin/test/${provider}`, { method: 'POST' });
    const json = await resp.json();
    setNotice(
      json.ok
        ? `${provider.toUpperCase()} connectivity test passed (${json.status}).`
        : `${provider.toUpperCase()} test failed: ${json.error}`,
    );
    await loadAllAdminData();
  };

  const saveAiConfig = async () => {
    if (!aiAdminCfg) return;
    const resp = await authFetch('/api/ai/admin/config', {
      method: 'POST',
      body: JSON.stringify(aiAdminCfg.config),
    });
    if (resp.ok) {
      setNotice('AI model & safety controls updated.');
      await loadAllAdminData();
    }
  };

  const handleSaveCms = async (e: React.FormEvent) => {
    e.preventDefault();
    await setDoc(doc(db, 'platformSettings', 'siteCms'), {
      key: 'siteCms',
      data: cmsDraft,
      updatedAt: serverTimestamp(),
    });
    await reloadPlatformData();
    setNotice('All-pages CMS, SEO metadata, legal summaries & site settings saved.');
  };

  const handlePublishBlog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (blogTitle.trim().length < 3 || blogContent.trim().length < 10) return;
    const id = `post_${Date.now()}`;
    const slug = blogTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 80);
    await setDoc(doc(db, 'blogPosts', id), {
      title: blogTitle.trim(),
      slug,
      category: blogCategory,
      excerpt: blogContent.trim().slice(0, 180),
      content: blogContent.trim(),
      authorName: 'Afro-Lancers Editorial',
      status: 'published',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    setBlogTitle('');
    setBlogContent('');
    setNotice('Blog article published and added to sitemap.');
    await loadAllAdminData();
  };

  const handleToggleBlogStatus = async (post: BlogPost) => {
    const nextStatus = post.status === 'published' ? 'draft' : 'published';
    await updateDoc(doc(db, 'blogPosts', post.id), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    setNotice(`Blog article "${post.title}" marked as ${nextStatus}.`);
    await loadAllAdminData();
  };

  const handleDeleteBlog = async (postId: string) => {
    await deleteDoc(doc(db, 'blogPosts', postId));
    setNotice('Blog article removed.');
    await loadAllAdminData();
  };

  const handleProcessWithdrawal = async (w: WithdrawalRequest, status: 'paid' | 'rejected', payoutRef?: string) => {
    if (processingWithdrawalId) return;
    if (w.status !== 'pending' && w.status !== 'approved') {
      setNotice(`Withdrawal ${w.id} is already ${w.status}; duplicate update blocked.`);
      return;
    }
    const cleanRef = (payoutRef ?? wdPayoutRefs[w.id] ?? '').trim();
    if (status === 'paid' && cleanRef.length < 4) {
      setNotice('Enter a bank/gateway payout reference (minimum 4 characters) before marking a withdrawal as paid.');
      return;
    }
    setProcessingWithdrawalId(w.id);
    try {
      await runTransaction(db, async (trx) => {
        const wdRef = doc(db, 'withdrawals', w.id);
        const wdSnap = await trx.get(wdRef);
        if (!wdSnap.exists()) {
          throw new Error('Withdrawal request no longer exists.');
        }
        const freshWd = { id: wdSnap.id, ...(wdSnap.data() as Omit<WithdrawalRequest, 'id'>) };
        if (freshWd.status !== 'pending' && freshWd.status !== 'approved') {
          throw new Error(`Withdrawal ${freshWd.id} is already ${freshWd.status}; duplicate payout blocked.`);
        }

        if (status === 'paid') {
          if (!freshWd.accountDetails || freshWd.accountDetails.trim().length < 6) {
            throw new Error('Missing verified beneficiary account details.');
          }
          if (toCents(freshWd.amount) < 500) {
            throw new Error('Withdrawal amount is below the $5.00 minimum.');
          }
          const userSnap = await trx.get(doc(db, 'users', freshWd.userId));
          if (!userSnap.exists()) {
            throw new Error('Beneficiary user account not found.');
          }
          if ((userSnap.data() as UserAccount).suspended === true) {
            throw new Error('Cannot release payout to a suspended user account.');
          }
          // Deterministic ledger doc ID prevents duplicate payout recording across retries/tabs
          const payoutTxRef = doc(db, 'transactions', `tx_wd_${freshWd.id}`);
          const payoutTxSnap = await trx.get(payoutTxRef);
          if (payoutTxSnap.exists()) {
            throw new Error(`Duplicate payout blocked: ledger record tx_wd_${freshWd.id} already exists.`);
          }
          const balanceWithoutThisWd = computeWalletBalance({
            transactions,
            withdrawals: withdrawals.filter((other) => other.id !== freshWd.id),
            userId: freshWd.userId,
          });
          if (balanceWithoutThisWd.availableBalanceCents < toCents(freshWd.amount)) {
            throw new Error(
              `Insufficient verified earnings (${formatMoney(balanceWithoutThisWd.availableBalance, freshWd.currency)} available vs ${formatMoney(freshWd.amount, freshWd.currency)} requested).`,
            );
          }

          const methodLower = (freshWd.method || '').toLowerCase();
          const mappedProvider: PaymentProviderId =
            methodLower.includes('paystack')
              ? 'paystack'
              : methodLower.includes('flutterwave')
              ? 'flutterwave'
              : methodLower.includes('dpo')
              ? 'dpo'
              : methodLower.includes('adyen') || methodLower.includes('sepa')
              ? 'adyen'
              : methodLower.includes('dlocal')
              ? 'dlocal'
              : methodLower.includes('razorpay') || methodLower.includes('upi')
              ? 'razorpay'
              : methodLower.includes('xendit')
              ? 'xendit'
              : methodLower.includes('airwallex')
              ? 'airwallex'
              : methodLower.includes('pesapal')
              ? 'pesapal'
              : methodLower.includes('pesepay')
              ? 'pesepay'
              : methodLower.includes('paynow') || methodLower.includes('ecocash')
              ? 'paynow'
              : methodLower.includes('paypal')
              ? 'paypal'
              : 'stripe';

          trx.set(payoutTxRef, {
            userId: freshWd.userId,
            counterpartyId: '',
            type: 'withdrawal',
            referenceId: freshWd.id,
            amount: freshWd.amount,
            platformFee: 0,
            netAmount: freshWd.amount,
            currency: freshWd.currency || 'USD',
            provider: mappedProvider,
            providerTxId: cleanRef.slice(0, 200),
            idempotencyKey: `wd_payout_${freshWd.id}`,
            status: 'verified',
            invoiceNumber: `WD-${freshWd.id.slice(-8).toUpperCase()}`,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        trx.update(wdRef, {
          status,
          adminNote: (cleanRef || (status === 'rejected' ? 'Rejected by administrator' : 'Paid')).slice(0, 500),
          updatedAt: serverTimestamp(),
        });
      });

      if (w.userId) {
        try {
          await setDoc(doc(db, 'notifications', `notif_wd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`), {
            userId: w.userId,
            title: status === 'paid' ? 'Withdrawal Payout Sent' : 'Withdrawal Request Rejected',
            body:
              status === 'paid'
                ? `Your withdrawal of ${formatMoney(w.amount, w.currency)} via ${w.method} has been settled (Ref: ${cleanRef}).`
                : `Your withdrawal request of ${formatMoney(w.amount, w.currency)} was rejected. Funds remain available in your balance.`,
            type: 'payment',
            link: '/dashboard?tab=finance',
            read: false,
            createdAt: serverTimestamp(),
          });
        } catch {
          // Non-blocking notification
        }
      }
      setWdPayoutRefs((prev) => {
        const next = { ...prev };
        delete next[w.id];
        return next;
      });
      setNotice(
        status === 'paid'
          ? `Withdrawal ${w.id} atomically settled with ledger entry tx_wd_${w.id} (Ref: ${cleanRef}).`
          : `Withdrawal ${w.id} marked as rejected.`,
      );
      await loadAllAdminData();
    } catch (err) {
      if (err instanceof Error && !('code' in err)) {
        setNotice(`Payout blocked: ${err.message}`);
      } else {
        handleFirestoreError(err, OperationType.UPDATE, `withdrawals/${w.id}`);
      }
    } finally {
      setProcessingWithdrawalId('');
    }
  };

  const handleSaveIntegrations = async () => {
    if (!integrationsCfg) return;
    const resp = await authFetch('/api/admin/integrations', {
      method: 'POST',
      body: JSON.stringify(integrationsCfg),
    });
    if (resp.ok) setNotice('Video meeting & analytics integrations saved.');
  };

  return (
    <div className="bg-[#F5F5F5] dark:bg-neutral-950 min-h-screen py-10 transition-colors">
      <SeoHead title="Administrator Console" description="Afro-Lancers.com marketplace governance, monetisation, and payment controls." />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="bg-[#111111] text-white rounded-2xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[var(--brand-accent)] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              <span>Super Administrator Console</span>
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold mt-1">Afro-Lancers.com Governance</h1>
          </div>
          <button
            type="button"
            onClick={() => loadAllAdminData()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#202020] hover:bg-white/10 border border-white/15 rounded-xl self-start"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh Live Data</span>
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {([
            { id: 'overview', label: 'Overview & AI Brief', icon: Activity },
            { id: 'statistics', label: 'Statistics Board', icon: BarChart3 },
            { id: 'finance', label: 'Finance Dashboard', icon: Landmark },
            { id: 'users', label: 'Users & RBAC', icon: Users },
            { id: 'marketplace', label: 'Categories & Moderation', icon: Layers },
            { id: 'monetisation', label: 'Monetisation & Ads', icon: DollarSign },
            { id: 'payments', label: 'Payments & Ledger', icon: CreditCard },
            { id: 'ai', label: 'AI Controls', icon: Bot },
            { id: 'cms', label: 'All-Pages CMS & Settings', icon: FileText },
          ] as const).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-xl border ${
                  activeTab === t.id
                    ? 'bg-[var(--brand-accent)] text-white border-[var(--brand-accent)]'
                    : 'bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-200 border-neutral-200 dark:border-neutral-800 hover:border-neutral-400 dark:hover:border-neutral-600'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {notice && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-900 flex justify-between">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice('')} className="underline">Dismiss</button>
          </div>
        )}

        {fraudResult && (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-xs space-y-1">
            <div className="flex justify-between font-bold text-amber-950">
              <span>AI Fraud Signal Analysis ({fraudResult.target}) — Risk: {fraudResult.riskLevel}</span>
              <button type="button" onClick={() => setFraudResult(null)} className="underline">Close</button>
            </div>
            <p className="text-amber-900">{fraudResult.recommendation}</p>
            {fraudResult.flags.length > 0 && <p className="text-amber-800">Signals: {fraudResult.flags.join(' · ')}</p>}
          </div>
        )}

        {loading ? (
          <div className="h-64 bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-200 dark:border-neutral-800 animate-pulse" />
        ) : (
          <>
            {/* OVERVIEW TAB */}
            {activeTab === 'overview' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5">
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">Registered Users</p>
                    <p className="font-mono text-3xl font-bold text-[#111111] dark:text-white mt-2 tabular-nums">{users.length}</p>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">{profiles.filter((p) => p.status === 'published').length} published profiles</p>
                  </div>
                  <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5">
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">Jobs &amp; Services</p>
                    <p className="font-mono text-3xl font-bold text-[#111111] dark:text-white mt-2 tabular-nums">{jobs.length} / {services.length}</p>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">{categories.length} categories configured</p>
                  </div>
                  <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5">
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">Verified GMV &amp; Platform Fees</p>
                    <p className="font-mono text-2xl font-bold text-[var(--brand-accent)] mt-2 tabular-nums">
                      {formatMoney(totalGmv)} <span className="text-sm text-neutral-500 dark:text-neutral-400">({formatMoney(totalPlatformRev)} fee)</span>
                    </p>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">{pendingWithdrawals} pending withdrawals</p>
                  </div>
                  <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5">
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">AI Calls &amp; Est. Spend</p>
                    <p className="font-mono text-3xl font-bold text-[#111111] dark:text-white mt-2 tabular-nums">{aiAdminCfg?.metrics.totalCalls ?? 0}</p>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 font-mono">${(aiAdminCfg?.metrics.totalCostUsd ?? 0).toFixed(4)} USD session</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  {/* Real Distribution SVG Chart */}
                  <div className="lg:col-span-5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
                    <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">Real-Time Record Volume</h2>
                    <div className="space-y-3 text-xs">
                      {[
                        { label: 'Users', count: users.length, color: '#111111' },
                        { label: 'Open & Draft Jobs', count: jobs.length, color: 'var(--brand-accent)' },
                        { label: 'Service Gigs', count: services.length, color: '#525252' },
                        { label: 'Verified Payments', count: verifiedTxs.length, color: '#059669' },
                      ].map((row) => (
                        <div key={row.label} className="space-y-1">
                          <div className="flex justify-between font-medium">
                            <span>{row.label}</span>
                            <span className="font-mono font-bold tabular-nums">{row.count}</span>
                          </div>
                          <svg className="w-full h-2.5 rounded-full bg-[#F5F5F5]" viewBox="0 0 100 4" preserveAspectRatio="none">
                            <rect width={Math.max(2, (row.count / maxBar) * 100)} height="4" fill={row.color} rx="2" />
                          </svg>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* AI Administrator Assistant */}
                  <div className="lg:col-span-7 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-[var(--brand-accent)]" />
                        <span>AI Administrator Assistant</span>
                      </h2>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={aiQuestion}
                        onChange={(e) => setAiQuestion(e.target.value)}
                        placeholder="Ask about marketplace growth, pending payouts, or risk..."
                        className="flex-1 px-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                      />
                      <button
                        type="button"
                        disabled={aiBusy}
                        onClick={handleRunAiAdminReport}
                        className="px-4 py-2 text-xs font-semibold bg-[#111111] text-white rounded-lg"
                      >
                        {aiBusy ? 'Analyzing...' : 'Generate Executive Brief'}
                      </button>
                    </div>
                    {aiReport && (
                      <div className="p-4 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800/70 border border-neutral-200 dark:border-neutral-700 text-xs text-neutral-800 whitespace-pre-line max-h-60 overflow-y-auto">
                        {aiReport}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* USERS & RBAC TAB */}
            {activeTab === 'users' && (
              <div className="space-y-6">
                {/* Freelancer of the Month Award Card */}
                <form
                  onSubmit={handleAwardFreelancerOfTheMonth}
                  className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-[var(--brand-accent)] flex items-center gap-1.5">
                        <Trophy className="w-4 h-4" />
                        <span>Motivation &amp; Spotlight Program</span>
                      </p>
                      <h2 className="font-display text-xl font-bold text-[#111111] dark:text-white mt-0.5">
                        Freelancer of the Month (+200 Tokens Award)
                      </h2>
                    </div>
                    {cmsDraft.freelancerOfTheMonth && (
                      <span className="text-xs font-semibold px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-900">
                        Current: {cmsDraft.freelancerOfTheMonth.displayName} ({cmsDraft.freelancerOfTheMonth.monthLabel})
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                    <div>
                      <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Select Freelancer *</label>
                      <select
                        required
                        value={awardUid}
                        onChange={(e) => setAwardUid(e.target.value)}
                        className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                      >
                        <option value="">Choose a freelancer...</option>
                        {profiles
                          .filter((p) => p.accountType === 'freelancer')
                          .map((p) => (
                            <option key={p.uid} value={p.uid}>
                              {p.displayName} ({p.country || 'Africa'})
                            </option>
                          ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Award Month Label *</label>
                      <input
                        type="text"
                        required
                        value={awardMonth}
                        onChange={(e) => setAwardMonth(e.target.value)}
                        placeholder="December 2026"
                        className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Winner Citation Note</label>
                      <input
                        type="text"
                        value={awardNote}
                        onChange={(e) => setAwardNote(e.target.value)}
                        placeholder="Reason for selection..."
                        className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={awardBusy || !awardUid}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-white text-xs font-semibold rounded-xl disabled:opacity-50"
                  >
                    <Trophy className="w-4 h-4" />
                    <span>{awardBusy ? 'Crowning Winner...' : 'Award Winner & Grant 200 Tokens'}</span>
                  </button>
                </form>

                <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="font-display text-xl font-bold text-[#111111] dark:text-white">Accounts &amp; Verification ({users.length})</h2>
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Search name, email, role..."
                      className="w-64 px-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                    />
                  </div>
                  <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                    {users
                      .filter((u) => !userSearch || [u.fullName, u.email, u.accountType].join(' ').toLowerCase().includes(userSearch.toLowerCase()))
                      .map((u) => (
                        <div key={u.uid} className="py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div>
                            <p className="font-bold text-[#111111] dark:text-white">
                              {u.fullName} <span className="font-normal text-neutral-500 dark:text-neutral-400">({u.email})</span>
                            </p>
                            <p className="text-neutral-500 dark:text-neutral-400">
                              {u.accountType} &middot; Plan: {u.subscriptionPlanId || 'free'} &middot; Verified: {u.verified ? 'Yes' : 'No'} &middot;{' '}
                              <span className="font-mono font-semibold text-[#111111] dark:text-white">Proposal Tokens: {u.proposalTokens ?? 0}</span> &middot;{' '}
                              <span className="font-mono font-semibold text-[var(--brand-accent)]">AI Credits: {u.aiCredits ?? 0}</span>
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => grantUserTokens(u, 'proposal_tokens', 50)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 rounded-lg font-semibold"
                            >
                              <Coins className="w-3.5 h-3.5" />
                              <span>+50 Proposal Tokens</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => grantUserTokens(u, 'ai_credits', 50)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 border border-purple-300 dark:border-purple-800 bg-purple-50 dark:bg-purple-950/40 text-purple-900 dark:text-purple-200 rounded-lg font-semibold"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              <span>+50 AI Credits</span>
                            </button>
                            <button type="button" onClick={() => toggleUserVerify(u)} className="px-3 py-1.5 border border-neutral-300 dark:border-neutral-700 rounded-lg dark:text-white font-semibold">
                              {u.verified ? 'Unverify' : 'Verify Badge'}
                            </button>
                            <button type="button" onClick={() => toggleUserSuspend(u)} className="px-3 py-1.5 border border-neutral-300 dark:border-neutral-700 rounded-lg dark:text-white font-semibold text-[var(--brand-accent)]">
                              {u.suspended ? 'Restore' : 'Suspend'}
                            </button>
                            <button type="button" onClick={() => toggleSubAdmin(u)} className="px-3 py-1.5 border border-neutral-300 dark:border-neutral-700 rounded-lg dark:text-white font-semibold">
                              {adminUids.has(u.uid) ? 'Revoke Admin' : 'Make Moderator'}
                            </button>
                            <button type="button" onClick={() => handleFraudCheck(`User ${u.email}`, u)} className="px-3 py-1.5 bg-[#111111] text-white rounded-lg font-semibold">
                              AI Risk Check
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              </div>
            )}

            {/* MARKETPLACE, CATEGORIES & DISPUTES TAB */}
            {activeTab === 'marketplace' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-6 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">Categories ({categories.length})</h2>
                    <button type="button" onClick={handleSeedCategories} className="px-3 py-1.5 text-xs font-semibold bg-[#111111] text-white rounded-lg">
                      Sync {DEFAULT_CATEGORIES.length} Global Categories
                    </button>
                  </div>
                  <form onSubmit={handleAddCategory} className="space-y-2">
                    <div className="flex gap-2">
                      <input type="text" required value={newCatName} onChange={(e) => setNewCatName(e.target.value)} placeholder="New category name" className="flex-1 px-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                      <input type="text" value={newCatDesc} onChange={(e) => setNewCatDesc(e.target.value)} placeholder="Short description" className="flex-1 px-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                      <button type="submit" className="px-3 py-2 text-xs font-semibold bg-[var(--brand-accent)] text-white rounded-lg">
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={newCatSubcategories}
                      onChange={(e) => setNewCatSubcategories(e.target.value)}
                      placeholder="Subcategories (comma-separated, e.g. Solar Design, EV Systems, Microgrids)"
                      className="w-full px-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                    />
                  </form>
                  <div className="max-h-72 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800 text-xs">
                    {categories.map((c) => (
                      <div key={c.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-bold text-[#111111] dark:text-white">{c.name}</p>
                          <p className="text-neutral-500 dark:text-neutral-400 truncate">
                            {c.slug}
                            {c.subcategories && c.subcategories.length > 0 ? ` · ${c.subcategories.join(', ')}` : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteDoc(doc(db, 'categories', c.id));
                            await loadAllAdminData();
                          }}
                          className="text-neutral-400 hover:text-[var(--brand-accent)] shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Disputes & Listings Moderation */}
                <div className="lg:col-span-6 space-y-6">
                  <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3">
                    <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 text-[var(--brand-accent)]" />
                      <span>Disputes Queue ({disputes.length})</span>
                    </h2>
                    {disputes.length === 0 ? (
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">No open disputes.</p>
                    ) : (
                      disputes.map((d) => (
                        <div key={d.id} className="p-3.5 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800/70 border border-neutral-200 dark:border-neutral-700 text-xs space-y-2">
                          <div className="flex justify-between font-bold">
                            <span>{d.referenceType} #{d.referenceId.slice(0, 10)}</span>
                            <span className="uppercase text-[var(--brand-accent)]">{d.status}</span>
                          </div>
                          <p className="text-neutral-700">{d.reason}</p>
                          {d.aiSummary && <p className="p-2 bg-white rounded border border-neutral-200 text-neutral-600 dark:text-neutral-300">{d.aiSummary}</p>}
                          <div className="flex gap-2">
                            <input
                              type="text"
                              placeholder="Resolution note..."
                              value={disputeNotes[d.id] || ''}
                              onChange={(e) => setDisputeNotes((p) => ({ ...p, [d.id]: e.target.value }))}
                              className="flex-1 bg-white px-2.5 py-1.5 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                await updateDoc(doc(db, 'disputes', d.id), {
                                  status: 'resolved',
                                  resolutionNote: disputeNotes[d.id] || 'Resolved by administrator',
                                  updatedAt: serverTimestamp(),
                                });
                                await loadAllAdminData();
                              }}
                              className="px-3 py-1.5 bg-emerald-600 text-white rounded-lg font-semibold"
                            >
                              Resolve
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3">
                    <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">Recent Jobs Moderation ({jobs.length})</h2>
                    <div className="max-h-60 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800 text-xs">
                      {jobs.slice(0, 15).map((j) => (
                        <div key={j.id} className="py-2.5 flex items-center justify-between gap-2">
                          <div>
                            <p className="font-bold text-[#111111] dark:text-white">{j.title}</p>
                            <p className="text-neutral-500 dark:text-neutral-400">{j.clientName} &middot; {j.status}</p>
                          </div>
                          <div className="flex gap-2">
                            <button type="button" onClick={() => handleFraudCheck(`Job: ${j.title}`, j)} className="px-2.5 py-1 border border-neutral-300 dark:border-neutral-700 rounded-lg dark:text-white">
                              Scan
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAdminModerateJob(j, j.status === 'paused' ? 'published' : 'paused')}
                              className="px-2.5 py-1 border border-neutral-300 dark:border-neutral-700 rounded-lg dark:text-white"
                            >
                              {j.status === 'paused' ? 'Publish' : 'Pause (Refund)'}
                            </button>
                            {j.status !== 'closed' && (
                              <button
                                type="button"
                                onClick={() => handleAdminModerateJob(j, 'closed')}
                                className="px-2.5 py-1 border border-red-300 dark:border-red-900 text-[var(--brand-accent)] rounded-lg"
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* MONETISATION & ADS TAB */}
            {activeTab === 'monetisation' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <form onSubmit={handleSaveMonetisation} className="lg:col-span-7 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-6">
                  <div>
                    <h2 className="font-display text-xl font-bold text-[#111111] dark:text-white">
                      Commissions, Proposal Tokens, AI Credits &amp; 10 Revenue Streams
                    </h2>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                      Changes publish immediately across Pricing, Checkout, and Job Proposal workflows.
                    </p>
                  </div>

                  {/* 1. Tiered Commission Rates */}
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-[#111111] dark:text-white">Tiered Marketplace Commissions &amp; Fees</p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                      <div>
                        <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Free Tier Comm. (%)</label>
                        <input
                          type="number"
                          step="0.5"
                          value={monetisationDraft.tierCommissions.free}
                          onChange={(e) =>
                            setMonetisationDraft({
                              ...monetisationDraft,
                              freelancerCommissionPct: Number(e.target.value),
                              tierCommissions: { ...monetisationDraft.tierCommissions, free: Number(e.target.value) },
                            })
                          }
                          className="w-full px-3 py-2 font-mono border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Pro Tier Comm. (%)</label>
                        <input
                          type="number"
                          step="0.5"
                          value={monetisationDraft.tierCommissions.pro}
                          onChange={(e) =>
                            setMonetisationDraft({
                              ...monetisationDraft,
                              tierCommissions: { ...monetisationDraft.tierCommissions, pro: Number(e.target.value) },
                            })
                          }
                          className="w-full px-3 py-2 font-mono border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Elite Tier Comm. (%)</label>
                        <input
                          type="number"
                          step="0.5"
                          value={monetisationDraft.tierCommissions.elite}
                          onChange={(e) =>
                            setMonetisationDraft({
                              ...monetisationDraft,
                              tierCommissions: { ...monetisationDraft.tierCommissions, elite: Number(e.target.value) },
                            })
                          }
                          className="w-full px-3 py-2 font-mono border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Client Service Fee (%)</label>
                        <input
                          type="number"
                          step="0.5"
                          value={monetisationDraft.clientServiceFeePct}
                          onChange={(e) => setMonetisationDraft({ ...monetisationDraft, clientServiceFeePct: Number(e.target.value) })}
                          className="w-full px-3 py-2 font-mono border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Min / Max Fee ($)</label>
                        <div className="flex gap-1.5">
                          <input
                            type="number"
                            value={monetisationDraft.minCommission}
                            onChange={(e) => setMonetisationDraft({ ...monetisationDraft, minCommission: Number(e.target.value) })}
                            className="w-1/2 px-2 py-2 font-mono border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                          />
                          <input
                            type="number"
                            value={monetisationDraft.maxCommission}
                            onChange={(e) => setMonetisationDraft({ ...monetisationDraft, maxCommission: Number(e.target.value) })}
                            className="w-1/2 px-2 py-2 font-mono border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Trial Days</label>
                        <input
                          type="number"
                          value={monetisationDraft.trialDays}
                          onChange={(e) => setMonetisationDraft({ ...monetisationDraft, trialDays: Number(e.target.value) })}
                          className="w-full px-3 py-2 font-mono border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                        />
                      </div>
                    </div>
                  </div>

                  {/* 2. Special Commission Overrides */}
                  <div className="space-y-2.5 pt-3 border-t border-neutral-100 dark:border-neutral-800 text-xs">
                    <p className="font-bold text-[#111111] dark:text-white">
                      Special Commission Overrides (Category, Country, Promo Campaign)
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <input
                        type="text"
                        value={ovrLabel}
                        onChange={(e) => setOvrLabel(e.target.value)}
                        placeholder="Label (e.g. Zimbabwe Launch)"
                        className="sm:col-span-4 px-2.5 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                      />
                      <select
                        value={ovrScope}
                        onChange={(e) => setOvrScope(e.target.value as 'category' | 'country' | 'campaign')}
                        className="sm:col-span-3 px-2 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                      >
                        <option value="category">Category</option>
                        <option value="country">Country</option>
                        <option value="campaign">Promo Campaign</option>
                      </select>
                      <input
                        type="text"
                        value={ovrMatch}
                        onChange={(e) => setOvrMatch(e.target.value)}
                        placeholder="Match (e.g. AI & Machine Learning or all)"
                        className="sm:col-span-3 px-2.5 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                      />
                      <div className="sm:col-span-2 flex gap-1">
                        <input
                          type="number"
                          step="0.5"
                          value={ovrPct}
                          onChange={(e) => setOvrPct(Number(e.target.value))}
                          className="w-14 px-2 py-2 font-mono border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={handleAddCommissionOverride}
                          className="px-2.5 py-2 bg-[#111111] text-white rounded-lg font-semibold"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      {(monetisationDraft.commissionOverrides || []).map((ovr, idx) => (
                        <div key={ovr.id} className="p-2.5 rounded-lg bg-[#F5F5F5] dark:bg-neutral-800/70 flex items-center justify-between gap-2">
                          <div>
                            <span className="font-bold text-[#111111] dark:text-white">{ovr.label}</span> &middot;{' '}
                            <span className="uppercase text-neutral-500">{ovr.scope}</span>: {ovr.matchValue} &rarr;{' '}
                            <span className="font-mono font-bold text-[var(--brand-accent)]">{ovr.commissionPct}%</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                const next = [...monetisationDraft.commissionOverrides];
                                next[idx] = { ...ovr, active: !ovr.active };
                                setMonetisationDraft({ ...monetisationDraft, commissionOverrides: next });
                              }}
                              className={`px-2 py-0.5 rounded font-semibold ${ovr.active ? 'bg-emerald-600 text-white' : 'bg-neutral-300 text-neutral-700'}`}
                            >
                              {ovr.active ? 'Active' : 'Off'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setMonetisationDraft({
                                  ...monetisationDraft,
                                  commissionOverrides: monetisationDraft.commissionOverrides.filter((x) => x.id !== ovr.id),
                                })
                              }
                              className="text-neutral-400 hover:text-[var(--brand-accent)]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* 3. Boosts, Verification & Ad Slot Prices */}
                  <div className="space-y-2 pt-3 border-t border-neutral-100 dark:border-neutral-800 text-xs">
                    <p className="font-bold text-[#111111] dark:text-white">Boosts, Verification, Portfolio &amp; Ad Placement Prices (USD)</p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Featured Profile ($)</label>
                        <input type="number" value={monetisationDraft.featuredProfilePrice} onChange={(e) => setMonetisationDraft({ ...monetisationDraft, featuredProfilePrice: Number(e.target.value) })} className="w-full px-3 py-2 font-mono border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Featured Job ($)</label>
                        <input type="number" value={monetisationDraft.featuredJobPrice} onChange={(e) => setMonetisationDraft({ ...monetisationDraft, featuredJobPrice: Number(e.target.value) })} className="w-full px-3 py-2 font-mono border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Sponsored Service ($)</label>
                        <input type="number" value={monetisationDraft.sponsoredServicePrice} onChange={(e) => setMonetisationDraft({ ...monetisationDraft, sponsoredServicePrice: Number(e.target.value) })} className="w-full px-3 py-2 font-mono border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Premium Verification ($)</label>
                        <input type="number" value={monetisationDraft.premiumVerificationPrice} onChange={(e) => setMonetisationDraft({ ...monetisationDraft, premiumVerificationPrice: Number(e.target.value) })} className="w-full px-3 py-2 font-mono border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Portfolio Promotion ($)</label>
                        <input type="number" value={monetisationDraft.portfolioPromotionPrice} onChange={(e) => setMonetisationDraft({ ...monetisationDraft, portfolioPromotionPrice: Number(e.target.value) })} className="w-full px-3 py-2 font-mono border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Homepage Banner Ad ($)</label>
                        <input
                          type="number"
                          value={monetisationDraft.adPlacementPrices.homepage_banner}
                          onChange={(e) =>
                            setMonetisationDraft({
                              ...monetisationDraft,
                              adPlacementPrices: { ...monetisationDraft.adPlacementPrices, homepage_banner: Number(e.target.value) },
                            })
                          }
                          className="w-full px-3 py-2 font-mono border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                        />
                      </div>
                    </div>
                  </div>

                  {/* 4. Proposal Token System & 6 Packs */}
                  <div className="space-y-3 pt-3 border-t border-neutral-100 dark:border-neutral-800 text-xs">
                    <p className="font-bold text-[#111111] dark:text-white">Proposal Token Allocations, Costs &amp; Packs (Separate from AI Credits)</p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Signup Bonus</label>
                        <input
                          type="number"
                          value={monetisationDraft.proposalTokenConfig.registrationBonus}
                          onChange={(e) =>
                            setMonetisationDraft({
                              ...monetisationDraft,
                              proposalTokenConfig: { ...monetisationDraft.proposalTokenConfig, registrationBonus: Number(e.target.value) },
                            })
                          }
                          className="w-full px-2.5 py-1.5 font-mono border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Monthly (Free / Pro / Elite)</label>
                        <div className="flex gap-1">
                          <input
                            type="number"
                            value={monetisationDraft.proposalTokenConfig.monthlyFree}
                            onChange={(e) =>
                              setMonetisationDraft({
                                ...monetisationDraft,
                                proposalTokenConfig: { ...monetisationDraft.proposalTokenConfig, monthlyFree: Number(e.target.value) },
                              })
                            }
                            className="w-1/3 px-1.5 py-1.5 font-mono border border-neutral-200 dark:border-neutral-700 rounded bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                          />
                          <input
                            type="number"
                            value={monetisationDraft.proposalTokenConfig.monthlyPro}
                            onChange={(e) =>
                              setMonetisationDraft({
                                ...monetisationDraft,
                                proposalTokenConfig: { ...monetisationDraft.proposalTokenConfig, monthlyPro: Number(e.target.value) },
                              })
                            }
                            className="w-1/3 px-1.5 py-1.5 font-mono border border-neutral-200 dark:border-neutral-700 rounded bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                          />
                          <input
                            type="number"
                            value={monetisationDraft.proposalTokenConfig.monthlyElite}
                            onChange={(e) =>
                              setMonetisationDraft({
                                ...monetisationDraft,
                                proposalTokenConfig: { ...monetisationDraft.proposalTokenConfig, monthlyElite: Number(e.target.value) },
                              })
                            }
                            className="w-1/3 px-1.5 py-1.5 font-mono border border-neutral-200 dark:border-neutral-700 rounded bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Min / Max Bid Cost</label>
                        <div className="flex gap-1">
                          <input
                            type="number"
                            value={monetisationDraft.proposalTokenConfig.minApplyCost}
                            onChange={(e) =>
                              setMonetisationDraft({
                                ...monetisationDraft,
                                proposalTokenConfig: { ...monetisationDraft.proposalTokenConfig, minApplyCost: Number(e.target.value) },
                              })
                            }
                            className="w-1/2 px-2 py-1.5 font-mono border border-neutral-200 dark:border-neutral-700 rounded bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                          />
                          <input
                            type="number"
                            value={monetisationDraft.proposalTokenConfig.maxApplyCost}
                            onChange={(e) =>
                              setMonetisationDraft({
                                ...monetisationDraft,
                                proposalTokenConfig: { ...monetisationDraft.proposalTokenConfig, maxApplyCost: Number(e.target.value) },
                              })
                            }
                            className="w-1/2 px-2 py-1.5 font-mono border border-neutral-200 dark:border-neutral-700 rounded bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {monetisationDraft.proposalTokenConfig.packs.map((pack, idx) => (
                        <div key={pack.id} className="p-2.5 rounded-lg bg-[#F5F5F5] dark:bg-neutral-800/70 flex items-center justify-between gap-2">
                          <input
                            type="number"
                            value={pack.tokens}
                            onChange={(e) => {
                              const next = [...monetisationDraft.proposalTokenConfig.packs];
                              next[idx] = { ...pack, tokens: Number(e.target.value) };
                              setMonetisationDraft({
                                ...monetisationDraft,
                                proposalTokenConfig: { ...monetisationDraft.proposalTokenConfig, packs: next },
                              });
                            }}
                            className="w-16 px-1.5 py-1 font-mono border border-neutral-200 dark:border-neutral-700 rounded bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                          />
                          <span className="text-neutral-500">tok $</span>
                          <input
                            type="number"
                            step="0.25"
                            value={pack.price}
                            onChange={(e) => {
                              const next = [...monetisationDraft.proposalTokenConfig.packs];
                              next[idx] = { ...pack, price: Number(e.target.value) };
                              setMonetisationDraft({
                                ...monetisationDraft,
                                proposalTokenConfig: { ...monetisationDraft.proposalTokenConfig, packs: next },
                              });
                            }}
                            className="w-16 px-1.5 py-1 font-mono border border-neutral-200 dark:border-neutral-700 rounded bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* 5. AI Credit Packs & Corporate Packages */}
                  <div className="space-y-2.5 pt-3 border-t border-neutral-100 dark:border-neutral-800 text-xs">
                    <p className="font-bold text-[#111111] dark:text-white">AI Credit Packages (USD)</p>
                    <div className="grid grid-cols-2 gap-2">
                      {(monetisationDraft.aiCreditPacks || []).map((pack, idx) => (
                        <div key={pack.id} className="p-2.5 rounded-lg bg-[#F5F5F5] dark:bg-neutral-800/70 flex items-center justify-between gap-2">
                          <span className="font-semibold">{pack.tokens} AI Credits</span>
                          <div className="flex items-center gap-1">
                            <span>$</span>
                            <input
                              type="number"
                              step="0.5"
                              value={pack.price}
                              onChange={(e) => {
                                const next = [...monetisationDraft.aiCreditPacks];
                                next[idx] = { ...pack, price: Number(e.target.value) };
                                setMonetisationDraft({ ...monetisationDraft, aiCreditPacks: next });
                              }}
                              className="w-16 px-2 py-1 font-mono border border-neutral-200 dark:border-neutral-700 rounded bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* 6. Subscription Plan Prices */}
                  <div className="space-y-2 pt-3 border-t border-neutral-100 dark:border-neutral-800">
                    <p className="text-xs font-bold text-[#111111] dark:text-white">Subscription Plan Monthly Prices &amp; Corporate Recruitment (USD)</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                      {monetisationDraft.plans.map((pl, idx) => (
                        <div key={pl.id} className="p-2.5 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800/70 flex items-center justify-between gap-2">
                          <span className="font-semibold">{pl.name} ({pl.audience})</span>
                          <input
                            type="number"
                            value={pl.monthlyPrice}
                            onChange={(e) => {
                              const nextPlans = [...monetisationDraft.plans];
                              nextPlans[idx] = { ...pl, monthlyPrice: Number(e.target.value), annualPrice: Number(e.target.value) * 10 };
                              setMonetisationDraft({ ...monetisationDraft, plans: nextPlans });
                            }}
                            className="w-20 bg-white dark:bg-neutral-950 dark:text-white px-2 py-1 font-mono border border-neutral-200 dark:border-neutral-700 rounded"
                          />
                        </div>
                      ))}
                      {(monetisationDraft.corporatePackages || []).map((pkg, idx) => (
                        <div key={pkg.id} className="p-2.5 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800/70 flex items-center justify-between gap-2">
                          <span className="font-semibold">{pkg.name} (corp)</span>
                          <input
                            type="number"
                            value={pkg.price}
                            onChange={(e) => {
                              const next = [...monetisationDraft.corporatePackages];
                              next[idx] = { ...pkg, price: Number(e.target.value) };
                              setMonetisationDraft({ ...monetisationDraft, corporatePackages: next });
                            }}
                            className="w-20 bg-white dark:bg-neutral-950 dark:text-white px-2 py-1 font-mono border border-neutral-200 dark:border-neutral-700 rounded"
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  <button type="submit" className="w-full py-3 bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-white text-xs font-semibold rounded-xl">
                    Save All Monetisation Rules &amp; Pricing
                  </button>
                </form>

                <div className="lg:col-span-5 space-y-6">
                  {/* Coupons */}
                  <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3">
                    <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">Promo Coupons ({coupons.length})</h2>
                    <form onSubmit={handleCreateCoupon} className="flex gap-2">
                      <input type="text" required value={couponCode} onChange={(e) => setCouponCode(e.target.value)} placeholder="CODE20" className="flex-1 px-3 py-2 text-xs uppercase border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                      <input type="number" min="1" max="100" value={couponPct} onChange={(e) => setCouponPct(Number(e.target.value))} className="w-20 px-2 py-2 text-xs font-mono border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                      <button type="submit" className="px-3 py-2 text-xs font-semibold bg-[#111111] text-white rounded-lg">Add</button>
                    </form>
                    <div className="space-y-1.5 text-xs">
                      {coupons.map((c) => (
                        <div key={c.id} className="flex items-center justify-between p-2.5 bg-[#F5F5F5] dark:bg-neutral-800/70 rounded-lg">
                          <span className="font-mono font-bold">{c.code} ({c.discountPercent}% off)</span>
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteDoc(doc(db, 'coupons', c.id));
                              await loadAllAdminData();
                            }}
                            className="text-neutral-400 hover:text-[var(--brand-accent)]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Sponsored Ad Campaigns */}
                  <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3">
                    <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">Sponsored Ad Placements ({ads.length})</h2>
                    <form onSubmit={handleCreateAd} className="space-y-2 text-xs">
                      <input type="text" required value={adTitle} onChange={(e) => setAdTitle(e.target.value)} placeholder="Campaign headline" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                      <div className="grid grid-cols-2 gap-2">
                        <input type="text" required value={adAdvertiser} onChange={(e) => setAdAdvertiser(e.target.value)} placeholder="Advertiser" className="px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                        <select value={adPlacement} onChange={(e) => setAdPlacement(e.target.value as AdCampaignDoc['placement'])} className="px-2 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white">
                          <option value="homepage_banner">Homepage Banner</option>
                          <option value="marketplace_sidebar">Sidebar Spotlight</option>
                          <option value="category_spotlight">Category Spotlight</option>
                        </select>
                      </div>
                      <div className="flex gap-2">
                        <input type="url" value={adUrl} onChange={(e) => setAdUrl(e.target.value)} placeholder="Target URL" className="flex-1 px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                        <input type="number" value={adPrice} onChange={(e) => setAdPrice(Number(e.target.value))} className="w-20 px-2 py-2 font-mono border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                        <button type="submit" className="px-3 py-2 bg-[var(--brand-accent)] text-white font-semibold rounded-lg">Launch</button>
                      </div>
                    </form>
                    <div className="space-y-1.5 text-xs">
                      {ads.map((a) => (
                        <div key={a.id} className="flex items-center justify-between gap-2 p-2.5 bg-[#F5F5F5] dark:bg-neutral-800/70 rounded-lg">
                          <span className="min-w-0 truncate">
                            <span className="font-bold">{a.title}</span> &middot; {a.advertiserName} ({a.status})
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={async () => {
                                await updateDoc(doc(db, 'adCampaigns', a.id), {
                                  status: a.status === 'active' ? 'paused' : 'active',
                                  updatedAt: serverTimestamp(),
                                });
                                await loadAllAdminData();
                              }}
                              className="px-2 py-0.5 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 font-semibold"
                            >
                              {a.status === 'active' ? 'Pause' : 'Activate'}
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await deleteDoc(doc(db, 'adCampaigns', a.id));
                                await loadAllAdminData();
                              }}
                              className="text-neutral-400 hover:text-[var(--brand-accent)]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* PAYMENTS & LEDGER TAB */}
            {activeTab === 'payments' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                  {/* Stripe */}
                  <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">Stripe Gateway</h2>
                      <span className="font-mono font-semibold text-[var(--brand-accent)]">
                        {String((paymentAdminCfg?.stripe as { connectionStatus?: string } | undefined)?.connectionStatus || 'unconfigured')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-2 font-semibold">
                        <input type="checkbox" checked={stripeEnabled} onChange={(e) => setStripeEnabled(e.target.checked)} className="accent-[var(--brand-accent)]" />
                        <span>Enable Stripe</span>
                      </label>
                      <select value={stripeMode} onChange={(e) => setStripeMode(e.target.value as 'sandbox' | 'live')} className="px-2 py-1 border border-neutral-200 dark:border-neutral-700 rounded bg-white dark:bg-neutral-950 text-[#111111] dark:text-white">
                        <option value="sandbox">Sandbox / Test</option>
                        <option value="live">Live Production</option>
                      </select>
                    </div>
                    <input type="text" value={stripePubKey} onChange={(e) => setStripePubKey(e.target.value)} placeholder="Publishable Key (pk_...)" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <input type="password" value={stripeSecKey} onChange={(e) => setStripeSecKey(e.target.value)} placeholder="Secret Key (sk_...) — encrypted vault" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <input type="password" value={stripeWebhookSec} onChange={(e) => setStripeWebhookSec(e.target.value)} placeholder="Webhook Signing Secret (whsec_...)" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <div className="flex gap-2 pt-1">
                      <button type="button" onClick={() => savePaymentProvider('stripe')} className="flex-1 py-2 bg-[#111111] text-white font-semibold rounded-lg">Save</button>
                      <button type="button" onClick={() => testPaymentProvider('stripe')} className="px-3 py-2 border border-neutral-300 dark:border-neutral-700 font-semibold rounded-lg">Test</button>
                    </div>
                  </div>

                  {/* PayPal */}
                  <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">PayPal Gateway</h2>
                      <span className="font-mono font-semibold text-[var(--brand-accent)]">
                        {String((paymentAdminCfg?.paypal as { connectionStatus?: string } | undefined)?.connectionStatus || 'unconfigured')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-2 font-semibold">
                        <input type="checkbox" checked={paypalEnabled} onChange={(e) => setPaypalEnabled(e.target.checked)} className="accent-[var(--brand-accent)]" />
                        <span>Enable PayPal</span>
                      </label>
                      <select value={paypalMode} onChange={(e) => setPaypalMode(e.target.value as 'sandbox' | 'live')} className="px-2 py-1 border border-neutral-200 dark:border-neutral-700 rounded bg-white dark:bg-neutral-950 text-[#111111] dark:text-white">
                        <option value="sandbox">Sandbox</option>
                        <option value="live">Live</option>
                      </select>
                    </div>
                    <input type="text" value={paypalClientId} onChange={(e) => setPaypalClientId(e.target.value)} placeholder="PayPal Client ID" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <input type="password" value={paypalSecret} onChange={(e) => setPaypalSecret(e.target.value)} placeholder="PayPal Client Secret — encrypted vault" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <div className="flex gap-2 pt-1">
                      <button type="button" onClick={() => savePaymentProvider('paypal')} className="flex-1 py-2 bg-[#111111] text-white font-semibold rounded-lg">Save</button>
                      <button type="button" onClick={() => testPaymentProvider('paypal')} className="px-3 py-2 border border-neutral-300 dark:border-neutral-700 font-semibold rounded-lg">Test</button>
                    </div>
                  </div>

                  {/* Paynow */}
                  <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">Paynow Gateway</h2>
                      <span className="font-mono font-semibold text-[var(--brand-accent)]">
                        {String((paymentAdminCfg?.paynow as { connectionStatus?: string } | undefined)?.connectionStatus || 'unconfigured')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-2 font-semibold">
                        <input type="checkbox" checked={paynowEnabled} onChange={(e) => setPaynowEnabled(e.target.checked)} className="accent-[var(--brand-accent)]" />
                        <span>Enable Paynow</span>
                      </label>
                      <select value={paynowMode} onChange={(e) => setPaynowMode(e.target.value as 'sandbox' | 'live')} className="px-2 py-1 border border-neutral-200 dark:border-neutral-700 rounded bg-white dark:bg-neutral-950 text-[#111111] dark:text-white">
                        <option value="sandbox">Sandbox</option>
                        <option value="live">Live</option>
                      </select>
                    </div>
                    <input type="text" value={paynowIntId} onChange={(e) => setPaynowIntId(e.target.value)} placeholder="Paynow Integration ID" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <input type="password" value={paynowIntKey} onChange={(e) => setPaynowIntKey(e.target.value)} placeholder="Paynow Integration Key — encrypted vault" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <input type="email" value={paynowMerchantEmail} onChange={(e) => setPaynowMerchantEmail(e.target.value)} placeholder="Merchant Registered Email (optional in sandbox)" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <input type="url" value={paynowResultUrl} onChange={(e) => setPaynowResultUrl(e.target.value)} placeholder="Result Webhook URL" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <div className="flex gap-2 pt-1">
                      <button type="button" onClick={() => savePaymentProvider('paynow')} className="flex-1 py-2 bg-[#111111] text-white font-semibold rounded-lg">Save</button>
                      <button type="button" onClick={() => testPaymentProvider('paynow')} className="px-3 py-2 border border-neutral-300 dark:border-neutral-700 font-semibold rounded-lg">Test</button>
                    </div>
                  </div>

                  {/* Paystack */}
                  <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">Paystack Gateway</h2>
                      <span className="font-mono font-semibold text-[var(--brand-accent)]">
                        {String((paymentAdminCfg?.paystack as { connectionStatus?: string } | undefined)?.connectionStatus || 'unconfigured')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-2 font-semibold">
                        <input type="checkbox" checked={paystackEnabled} onChange={(e) => setPaystackEnabled(e.target.checked)} className="accent-[var(--brand-accent)]" />
                        <span>Enable Paystack</span>
                      </label>
                      <select value={paystackMode} onChange={(e) => setPaystackMode(e.target.value as 'sandbox' | 'live')} className="px-2 py-1 border border-neutral-200 dark:border-neutral-700 rounded bg-white dark:bg-neutral-950 text-[#111111] dark:text-white">
                        <option value="sandbox">Test</option>
                        <option value="live">Live</option>
                      </select>
                    </div>
                    <input type="text" value={paystackPubKey} onChange={(e) => setPaystackPubKey(e.target.value)} placeholder="Public Key (pk_test_... / pk_live_...)" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <input type="password" value={paystackSecKey} onChange={(e) => setPaystackSecKey(e.target.value)} placeholder="Secret Key (sk_...) — encrypted vault" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Webhook: <span className="font-mono">/api/payments/webhooks/paystack</span> (HMAC-SHA512 signed)
                    </p>
                    <div className="flex gap-2 pt-1">
                      <button type="button" onClick={() => savePaymentProvider('paystack')} className="flex-1 py-2 bg-[#111111] text-white font-semibold rounded-lg">Save</button>
                      <button type="button" onClick={() => testPaymentProvider('paystack')} className="px-3 py-2 border border-neutral-300 dark:border-neutral-700 font-semibold rounded-lg">Test</button>
                    </div>
                  </div>

                  {/* Flutterwave */}
                  <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">Flutterwave Gateway</h2>
                      <span className="font-mono font-semibold text-[var(--brand-accent)]">
                        {String((paymentAdminCfg?.flutterwave as { connectionStatus?: string } | undefined)?.connectionStatus || 'unconfigured')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-2 font-semibold">
                        <input type="checkbox" checked={flutterwaveEnabled} onChange={(e) => setFlutterwaveEnabled(e.target.checked)} className="accent-[var(--brand-accent)]" />
                        <span>Enable Flutterwave</span>
                      </label>
                      <select value={flutterwaveMode} onChange={(e) => setFlutterwaveMode(e.target.value as 'sandbox' | 'live')} className="px-2 py-1 border border-neutral-200 dark:border-neutral-700 rounded bg-white dark:bg-neutral-950 text-[#111111] dark:text-white">
                        <option value="sandbox">Test / Sandbox</option>
                        <option value="live">Live</option>
                      </select>
                    </div>
                    <input type="text" value={flutterwavePubKey} onChange={(e) => setFlutterwavePubKey(e.target.value)} placeholder="Public Key (FLWPUBK_...)" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <input type="password" value={flutterwaveSecKey} onChange={(e) => setFlutterwaveSecKey(e.target.value)} placeholder="Secret Key (FLWSECK_...) — encrypted vault" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <input type="password" value={flutterwaveSecHash} onChange={(e) => setFlutterwaveSecHash(e.target.value)} placeholder="Webhook Secret Hash (verif-hash)" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Webhook: <span className="font-mono">/api/payments/webhooks/flutterwave</span>
                    </p>
                    <div className="flex gap-2 pt-1">
                      <button type="button" onClick={() => savePaymentProvider('flutterwave')} className="flex-1 py-2 bg-[#111111] text-white font-semibold rounded-lg">Save</button>
                      <button type="button" onClick={() => testPaymentProvider('flutterwave')} className="px-3 py-2 border border-neutral-300 dark:border-neutral-700 font-semibold rounded-lg">Test</button>
                    </div>
                  </div>

                  {/* DPO Pay (Africa) */}
                  <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <div>
                        <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">DPO Pay</h2>
                        <p className="text-[11px] text-neutral-500">East, Central &amp; Southern Africa</p>
                      </div>
                      <span className="font-mono font-semibold text-[var(--brand-accent)]">
                        {String((paymentAdminCfg?.dpo as { connectionStatus?: string } | undefined)?.connectionStatus || 'unconfigured')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-2 font-semibold">
                        <input type="checkbox" checked={dpoEnabled} onChange={(e) => setDpoEnabled(e.target.checked)} className="accent-[var(--brand-accent)]" />
                        <span>Enable DPO Pay</span>
                      </label>
                      <select value={dpoMode} onChange={(e) => setDpoMode(e.target.value as 'sandbox' | 'live')} className="px-2 py-1 border border-neutral-200 dark:border-neutral-700 rounded bg-white dark:bg-neutral-950 text-[#111111] dark:text-white">
                        <option value="sandbox">Test</option>
                        <option value="live">Live</option>
                      </select>
                    </div>
                    <input type="password" value={dpoCompanyToken} onChange={(e) => setDpoCompanyToken(e.target.value)} placeholder="Company Token — encrypted vault" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <input type="text" value={dpoServiceType} onChange={(e) => setDpoServiceType(e.target.value)} placeholder="Service Type ID (e.g. 5525)" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <input type="password" value={dpoWebhookSecret} onChange={(e) => setDpoWebhookSecret(e.target.value)} placeholder="Webhook Secret (x-dpo-webhook-secret)" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Webhook: <span className="font-mono">/api/payments/webhooks/dpo</span>
                    </p>
                    <div className="flex gap-2 pt-1">
                      <button type="button" onClick={() => savePaymentProvider('dpo')} className="flex-1 py-2 bg-[#111111] text-white font-semibold rounded-lg">Save</button>
                      <button type="button" onClick={() => testPaymentProvider('dpo')} className="px-3 py-2 border border-neutral-300 dark:border-neutral-700 font-semibold rounded-lg">Test</button>
                    </div>
                  </div>

                  {/* Adyen (Europe / UK / Global) */}
                  <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <div>
                        <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">Adyen</h2>
                        <p className="text-[11px] text-neutral-500">All Europe, UK, Americas, AU &amp; APAC</p>
                      </div>
                      <span className="font-mono font-semibold text-[var(--brand-accent)]">
                        {String((paymentAdminCfg?.adyen as { connectionStatus?: string } | undefined)?.connectionStatus || 'unconfigured')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-2 font-semibold">
                        <input type="checkbox" checked={adyenEnabled} onChange={(e) => setAdyenEnabled(e.target.checked)} className="accent-[var(--brand-accent)]" />
                        <span>Enable Adyen</span>
                      </label>
                      <select value={adyenMode} onChange={(e) => setAdyenMode(e.target.value as 'sandbox' | 'live')} className="px-2 py-1 border border-neutral-200 dark:border-neutral-700 rounded bg-white dark:bg-neutral-950 text-[#111111] dark:text-white">
                        <option value="sandbox">Test</option>
                        <option value="live">Live</option>
                      </select>
                    </div>
                    <input type="text" value={adyenMerchantAccount} onChange={(e) => setAdyenMerchantAccount(e.target.value)} placeholder="Merchant Account Name" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <input type="password" value={adyenApiKey} onChange={(e) => setAdyenApiKey(e.target.value)} placeholder="API Key (x-api-key) — encrypted vault" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <input type="password" value={adyenHmacKey} onChange={(e) => setAdyenHmacKey(e.target.value)} placeholder="Webhook HMAC Key (hex)" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <input type="text" value={adyenLiveUrlPrefix} onChange={(e) => setAdyenLiveUrlPrefix(e.target.value)} placeholder="Live URL Prefix (required in Live mode)" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <div className="flex gap-2 pt-1">
                      <button type="button" onClick={() => savePaymentProvider('adyen')} className="flex-1 py-2 bg-[#111111] text-white font-semibold rounded-lg">Save</button>
                      <button type="button" onClick={() => testPaymentProvider('adyen')} className="px-3 py-2 border border-neutral-300 dark:border-neutral-700 font-semibold rounded-lg">Test</button>
                    </div>
                  </div>

                  {/* dLocal (LATAM, Africa & Emerging Asia) */}
                  <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <div>
                        <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">dLocal</h2>
                        <p className="text-[11px] text-neutral-500">Americas/LATAM, Africa &amp; Emerging Asia</p>
                      </div>
                      <span className="font-mono font-semibold text-[var(--brand-accent)]">
                        {String((paymentAdminCfg?.dlocal as { connectionStatus?: string } | undefined)?.connectionStatus || 'unconfigured')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-2 font-semibold">
                        <input type="checkbox" checked={dlocalEnabled} onChange={(e) => setDlocalEnabled(e.target.checked)} className="accent-[var(--brand-accent)]" />
                        <span>Enable dLocal</span>
                      </label>
                      <select value={dlocalMode} onChange={(e) => setDlocalMode(e.target.value as 'sandbox' | 'live')} className="px-2 py-1 border border-neutral-200 dark:border-neutral-700 rounded bg-white dark:bg-neutral-950 text-[#111111] dark:text-white">
                        <option value="sandbox">Sandbox</option>
                        <option value="live">Live</option>
                      </select>
                    </div>
                    <input type="text" value={dlocalXLogin} onChange={(e) => setDlocalXLogin(e.target.value)} placeholder="X-Login" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <input type="password" value={dlocalXTransKey} onChange={(e) => setDlocalXTransKey(e.target.value)} placeholder="X-Trans-Key — encrypted vault" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <input type="password" value={dlocalSecretKey} onChange={(e) => setDlocalSecretKey(e.target.value)} placeholder="Secret Key (V2-HMAC-SHA256)" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Webhook: <span className="font-mono">/api/payments/webhooks/dlocal</span>
                    </p>
                    <div className="flex gap-2 pt-1">
                      <button type="button" onClick={() => savePaymentProvider('dlocal')} className="flex-1 py-2 bg-[#111111] text-white font-semibold rounded-lg">Save</button>
                      <button type="button" onClick={() => testPaymentProvider('dlocal')} className="px-3 py-2 border border-neutral-300 dark:border-neutral-700 font-semibold rounded-lg">Test</button>
                    </div>
                  </div>

                  {/* Razorpay (India & South Asia) */}
                  <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <div>
                        <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">Razorpay</h2>
                        <p className="text-[11px] text-neutral-500">India &amp; South Asia (UPI, NetBanking)</p>
                      </div>
                      <span className="font-mono font-semibold text-[var(--brand-accent)]">
                        {String((paymentAdminCfg?.razorpay as { connectionStatus?: string } | undefined)?.connectionStatus || 'unconfigured')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-2 font-semibold">
                        <input type="checkbox" checked={razorpayEnabled} onChange={(e) => setRazorpayEnabled(e.target.checked)} className="accent-[var(--brand-accent)]" />
                        <span>Enable Razorpay</span>
                      </label>
                      <select value={razorpayMode} onChange={(e) => setRazorpayMode(e.target.value as 'sandbox' | 'live')} className="px-2 py-1 border border-neutral-200 dark:border-neutral-700 rounded bg-white dark:bg-neutral-950 text-[#111111] dark:text-white">
                        <option value="sandbox">Test</option>
                        <option value="live">Live</option>
                      </select>
                    </div>
                    <input type="text" value={razorpayKeyId} onChange={(e) => setRazorpayKeyId(e.target.value)} placeholder="Key ID (rzp_test_... / rzp_live_...)" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <input type="password" value={razorpayKeySecret} onChange={(e) => setRazorpayKeySecret(e.target.value)} placeholder="Key Secret — encrypted vault" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <input type="password" value={razorpayWebhookSecret} onChange={(e) => setRazorpayWebhookSecret(e.target.value)} placeholder="Webhook Secret (x-razorpay-signature)" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Webhook: <span className="font-mono">/api/payments/webhooks/razorpay</span>
                    </p>
                    <div className="flex gap-2 pt-1">
                      <button type="button" onClick={() => savePaymentProvider('razorpay')} className="flex-1 py-2 bg-[#111111] text-white font-semibold rounded-lg">Save</button>
                      <button type="button" onClick={() => testPaymentProvider('razorpay')} className="px-3 py-2 border border-neutral-300 dark:border-neutral-700 font-semibold rounded-lg">Test</button>
                    </div>
                  </div>

                  {/* Xendit (Southeast Asia) */}
                  <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <div>
                        <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">Xendit</h2>
                        <p className="text-[11px] text-neutral-500">Southeast Asia (ID, PH, TH, MY, VN)</p>
                      </div>
                      <span className="font-mono font-semibold text-[var(--brand-accent)]">
                        {String((paymentAdminCfg?.xendit as { connectionStatus?: string } | undefined)?.connectionStatus || 'unconfigured')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-2 font-semibold">
                        <input type="checkbox" checked={xenditEnabled} onChange={(e) => setXenditEnabled(e.target.checked)} className="accent-[var(--brand-accent)]" />
                        <span>Enable Xendit</span>
                      </label>
                      <select value={xenditMode} onChange={(e) => setXenditMode(e.target.value as 'sandbox' | 'live')} className="px-2 py-1 border border-neutral-200 dark:border-neutral-700 rounded bg-white dark:bg-neutral-950 text-[#111111] dark:text-white">
                        <option value="sandbox">Test</option>
                        <option value="live">Live</option>
                      </select>
                    </div>
                    <input type="password" value={xenditSecretKey} onChange={(e) => setXenditSecretKey(e.target.value)} placeholder="Secret API Key (xnd_...) — encrypted vault" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <input type="password" value={xenditCallbackToken} onChange={(e) => setXenditCallbackToken(e.target.value)} placeholder="Callback Token (x-callback-token)" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Webhook: <span className="font-mono">/api/payments/webhooks/xendit</span>
                    </p>
                    <div className="flex gap-2 pt-1">
                      <button type="button" onClick={() => savePaymentProvider('xendit')} className="flex-1 py-2 bg-[#111111] text-white font-semibold rounded-lg">Save</button>
                      <button type="button" onClick={() => testPaymentProvider('xendit')} className="px-3 py-2 border border-neutral-300 dark:border-neutral-700 font-semibold rounded-lg">Test</button>
                    </div>
                  </div>

                  {/* Airwallex (Australia / NZ / APAC / Global) */}
                  <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <div>
                        <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">Airwallex</h2>
                        <p className="text-[11px] text-neutral-500">Australia, NZ, APAC, EU, UK &amp; US</p>
                      </div>
                      <span className="font-mono font-semibold text-[var(--brand-accent)]">
                        {String((paymentAdminCfg?.airwallex as { connectionStatus?: string } | undefined)?.connectionStatus || 'unconfigured')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-2 font-semibold">
                        <input type="checkbox" checked={airwallexEnabled} onChange={(e) => setAirwallexEnabled(e.target.checked)} className="accent-[var(--brand-accent)]" />
                        <span>Enable Airwallex</span>
                      </label>
                      <select value={airwallexMode} onChange={(e) => setAirwallexMode(e.target.value as 'sandbox' | 'live')} className="px-2 py-1 border border-neutral-200 dark:border-neutral-700 rounded bg-white dark:bg-neutral-950 text-[#111111] dark:text-white">
                        <option value="sandbox">Demo / Sandbox</option>
                        <option value="live">Live</option>
                      </select>
                    </div>
                    <input type="text" value={airwallexClientId} onChange={(e) => setAirwallexClientId(e.target.value)} placeholder="Client ID" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <input type="password" value={airwallexApiKey} onChange={(e) => setAirwallexApiKey(e.target.value)} placeholder="API Key — encrypted vault" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <input type="password" value={airwallexWebhookSecret} onChange={(e) => setAirwallexWebhookSecret(e.target.value)} placeholder="Webhook Secret (x-signature)" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Webhook: <span className="font-mono">/api/payments/webhooks/airwallex</span>
                    </p>
                    <div className="flex gap-2 pt-1">
                      <button type="button" onClick={() => savePaymentProvider('airwallex')} className="flex-1 py-2 bg-[#111111] text-white font-semibold rounded-lg">Save</button>
                      <button type="button" onClick={() => testPaymentProvider('airwallex')} className="px-3 py-2 border border-neutral-300 dark:border-neutral-700 font-semibold rounded-lg">Test</button>
                    </div>
                  </div>

                  {/* Pesapal (East & Southern Africa) */}
                  <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <div>
                        <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">Pesapal</h2>
                        <p className="text-[11px] text-neutral-500">KE, UG, TZ, RW, MW, ZM, ZW</p>
                      </div>
                      <span className="font-mono font-semibold text-[var(--brand-accent)]">
                        {String((paymentAdminCfg?.pesapal as { connectionStatus?: string } | undefined)?.connectionStatus || 'unconfigured')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-2 font-semibold">
                        <input type="checkbox" checked={pesapalEnabled} onChange={(e) => setPesapalEnabled(e.target.checked)} className="accent-[var(--brand-accent)]" />
                        <span>Enable Pesapal</span>
                      </label>
                      <select value={pesapalMode} onChange={(e) => setPesapalMode(e.target.value as 'sandbox' | 'live')} className="px-2 py-1 border border-neutral-200 dark:border-neutral-700 rounded bg-white dark:bg-neutral-950 text-[#111111] dark:text-white">
                        <option value="sandbox">Sandbox</option>
                        <option value="live">Live</option>
                      </select>
                    </div>
                    <input type="text" value={pesapalConsumerKey} onChange={(e) => setPesapalConsumerKey(e.target.value)} placeholder="Consumer Key" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <input type="password" value={pesapalConsumerSecret} onChange={(e) => setPesapalConsumerSecret(e.target.value)} placeholder="Consumer Secret — encrypted vault" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <input type="text" value={pesapalIpnId} onChange={(e) => setPesapalIpnId(e.target.value)} placeholder="IPN Notification ID (optional — auto-registers)" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <input type="password" value={pesapalWebhookSecret} onChange={(e) => setPesapalWebhookSecret(e.target.value)} placeholder="Webhook Secret (optional x-pesapal-webhook-secret)" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      IPN Webhook: <span className="font-mono">/api/payments/webhooks/pesapal</span>
                    </p>
                    <div className="flex gap-2 pt-1">
                      <button type="button" onClick={() => savePaymentProvider('pesapal')} className="flex-1 py-2 bg-[#111111] text-white font-semibold rounded-lg">Save</button>
                      <button type="button" onClick={() => testPaymentProvider('pesapal')} className="px-3 py-2 border border-neutral-300 dark:border-neutral-700 font-semibold rounded-lg">Test</button>
                    </div>
                  </div>

                  {/* Pesepay (Zimbabwe) */}
                  <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <div>
                        <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">Pesepay</h2>
                        <p className="text-[11px] text-neutral-500">Zimbabwe (EcoCash, OneMoney, InnBucks, Zimswitch, USD)</p>
                      </div>
                      <span className="font-mono font-semibold text-[var(--brand-accent)]">
                        {String((paymentAdminCfg?.pesepay as { connectionStatus?: string } | undefined)?.connectionStatus || 'unconfigured')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-2 font-semibold">
                        <input type="checkbox" checked={pesepayEnabled} onChange={(e) => setPesepayEnabled(e.target.checked)} className="accent-[var(--brand-accent)]" />
                        <span>Enable Pesepay</span>
                      </label>
                      <select value={pesepayMode} onChange={(e) => setPesepayMode(e.target.value as 'sandbox' | 'live')} className="px-2 py-1 border border-neutral-200 dark:border-neutral-700 rounded bg-white dark:bg-neutral-950 text-[#111111] dark:text-white">
                        <option value="sandbox">Sandbox</option>
                        <option value="live">Live</option>
                      </select>
                    </div>
                    <input type="password" value={pesepayIntegrationKey} onChange={(e) => setPesepayIntegrationKey(e.target.value)} placeholder="Integration Key — encrypted vault" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <input type="password" value={pesepayEncryptionKey} onChange={(e) => setPesepayEncryptionKey(e.target.value)} placeholder="Encryption Key (32 characters) — encrypted vault" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <input type="password" value={pesepayWebhookSecret} onChange={(e) => setPesepayWebhookSecret(e.target.value)} placeholder="Webhook Secret (optional x-pesepay-webhook-secret)" className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Result Webhook: <span className="font-mono">/api/payments/webhooks/pesepay</span>
                    </p>
                    <div className="flex gap-2 pt-1">
                      <button type="button" onClick={() => savePaymentProvider('pesepay')} className="flex-1 py-2 bg-[#111111] text-white font-semibold rounded-lg">Save</button>
                      <button type="button" onClick={() => testPaymentProvider('pesepay')} className="px-3 py-2 border border-neutral-300 dark:border-neutral-700 font-semibold rounded-lg">Test</button>
                    </div>
                  </div>
                </div>

                {/* Withdrawals & Ledger */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3">
                    <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">Payout Withdrawals Queue ({withdrawals.length})</h2>
                    {withdrawals.length === 0 ? (
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">No withdrawal requests recorded.</p>
                    ) : (
                      withdrawals.map((w) => (
                        <div key={w.id} className="p-3 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800/70 text-xs flex items-center justify-between gap-2">
                          <div>
                            <p className="font-bold text-[#111111] dark:text-white">{w.userName} &middot; {formatMoney(w.amount, w.currency)}</p>
                            <p className="text-neutral-500 dark:text-neutral-400">{w.method} &middot; {w.accountDetails} &middot; {w.status}</p>
                          </div>
                          {(w.status === 'pending' || w.status === 'approved') && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <input
                                type="text"
                                value={wdPayoutRefs[w.id] ?? ''}
                                onChange={(e) => setWdPayoutRefs((prev) => ({ ...prev, [w.id]: e.target.value }))}
                                placeholder="Payout ref..."
                                className="w-28 px-2 py-1 text-[11px] font-mono border border-neutral-300 dark:border-neutral-700 rounded bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                              />
                              <button
                                type="button"
                                disabled={processingWithdrawalId === w.id || (wdPayoutRefs[w.id] ?? '').trim().length < 4}
                                onClick={() => handleProcessWithdrawal(w, 'paid', wdPayoutRefs[w.id])}
                                className="px-2.5 py-1 bg-emerald-600 text-white font-semibold rounded disabled:opacity-50"
                              >
                                {processingWithdrawalId === w.id ? 'Saving...' : 'Mark Paid'}
                              </button>
                              <button
                                type="button"
                                disabled={processingWithdrawalId === w.id}
                                onClick={() => handleProcessWithdrawal(w, 'rejected')}
                                className="px-2.5 py-1 border border-neutral-300 bg-white rounded disabled:opacity-50"
                              >
                                Reject
                              </button>
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>

                  <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">Transactions Ledger ({transactions.length})</h2>
                      {transactions.length > 0 && (
                        <button type="button" onClick={() => exportTransactionsCsv(transactions)} className="inline-flex items-center gap-1 text-xs font-semibold border border-neutral-200 px-3 py-1.5 rounded-lg">
                          <Download className="w-3.5 h-3.5" />
                          <span>CSV</span>
                        </button>
                      )}
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800 text-xs">
                      {transactions.map((t) => (
                        <div key={t.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="font-mono font-bold text-[#111111] dark:text-white">{t.invoiceNumber}</span>{' '}
                            <span className="text-neutral-500 dark:text-neutral-400">
                              &middot; {t.type.replace('_', ' ')} &middot; {t.provider} &middot;{' '}
                              <span className="font-semibold uppercase text-[#111111] dark:text-white">{t.status}</span>
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold tabular-nums">{formatMoney(t.amount, t.currency)}</span>
                            {t.status === 'pending' && (
                              <button
                                type="button"
                                disabled={verifyingTxId === t.id}
                                onClick={() => handleVerifyTransaction(t)}
                                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold rounded disabled:opacity-50"
                              >
                                {verifyingTxId === t.id ? 'Verifying...' : 'Verify & Fulfill'}
                              </button>
                            )}
                            {t.status === 'verified' && t.type !== 'refund' && t.type !== 'withdrawal' && (
                              <button
                                type="button"
                                disabled={verifyingTxId === t.id}
                                onClick={() => handleRefundTransaction(t)}
                                className="px-2.5 py-1 border border-red-300 text-red-700 dark:text-red-300 text-[11px] font-semibold rounded disabled:opacity-50"
                              >
                                Refund
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Webhook Reconciliation Events */}
                <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">
                      Gateway Webhook Reconciliation Log
                    </h2>
                    <span className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400">
                      Stripe &middot; PayPal &middot; Paynow &middot; Pesepay &middot; Paystack &middot; Flutterwave &middot; DPO Pay &middot; Pesapal &middot; Adyen &middot; dLocal &middot; Razorpay &middot; Xendit &middot; Airwallex
                    </span>
                  </div>
                  {(() => {
                    const logs =
                      (paymentAdminCfg?.webhookLogs as
                        | Array<{ id: string; provider: string; eventId: string; status: string; receivedAt: string }>
                        | undefined) || [];
                    if (logs.length === 0) {
                      return (
                        <p className="text-xs text-neutral-500 dark:text-neutral-400">
                          No signed webhook events received yet in this server session.
                        </p>
                      );
                    }
                    return (
                      <div className="max-h-52 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800 text-xs">
                        {logs.map((ev) => (
                          <div key={ev.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <span className="font-semibold uppercase text-[#111111] dark:text-white">{ev.provider}</span>{' '}
                              <span className="font-mono text-neutral-500 dark:text-neutral-400">&middot; {ev.eventId}</span>
                            </div>
                            <span className="font-mono text-emerald-600 dark:text-emerald-400 font-semibold">
                              {ev.status} &middot; {new Date(ev.receivedAt).toLocaleString()}
                            </span>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              </div>
            )}

            {/* AI CONTROLS TAB */}
            {activeTab === 'ai' && aiAdminCfg && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-6 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4 text-xs">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-xl font-bold text-[#111111] dark:text-white">AI Model &amp; Feature Controls</h2>
                    <span className={`font-semibold px-2.5 py-1 rounded ${aiAdminCfg.configured ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>
                      Server Secret: {aiAdminCfg.configured ? 'Configured' : 'Not Configured'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Active Model</label>
                      <select
                        value={aiAdminCfg.config.model}
                        onChange={(e) =>
                          setAiAdminCfg({ ...aiAdminCfg, config: { ...aiAdminCfg.config, model: e.target.value } })
                        }
                        className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white bg-white"
                      >
                        {aiAdminCfg.allowedModels.map((m) => (
                          <option key={m} value={m}>{m}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Daily Limit Per User</label>
                      <input
                        type="number"
                        value={aiAdminCfg.config.dailyLimitPerUser}
                        onChange={(e) =>
                          setAiAdminCfg({
                            ...aiAdminCfg,
                            config: { ...aiAdminCfg.config, dailyLimitPerUser: Number(e.target.value) },
                          })
                        }
                        className="w-full px-3 py-2 font-mono border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 font-semibold">
                    <input
                      type="checkbox"
                      checked={aiAdminCfg.config.enabled}
                      onChange={(e) =>
                        setAiAdminCfg({ ...aiAdminCfg, config: { ...aiAdminCfg.config, enabled: e.target.checked } })
                      }
                      className="accent-[var(--brand-accent)]"
                    />
                    <span>Global AI Workflows Enabled</span>
                  </label>

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                    {Object.entries(aiAdminCfg.config.features).map(([k, val]) => (
                      <label key={k} className="flex items-center gap-2 capitalize">
                        <input
                          type="checkbox"
                          checked={val}
                          onChange={(e) =>
                            setAiAdminCfg({
                              ...aiAdminCfg,
                              config: {
                                ...aiAdminCfg.config,
                                features: { ...aiAdminCfg.config.features, [k]: e.target.checked },
                              },
                            })
                          }
                          className="accent-[var(--brand-accent)]"
                        />
                        <span>{k}</span>
                      </label>
                    ))}
                  </div>

                  <button type="button" onClick={saveAiConfig} className="w-full py-2.5 bg-[#111111] text-white font-semibold rounded-xl">
                    Save AI Controls
                  </button>
                </div>

                <div className="lg:col-span-6 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3 text-xs">
                  <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">Recent AI Activity Logs</h2>
                  {aiAdminCfg.recentLogs.length === 0 ? (
                    <p className="text-neutral-500 dark:text-neutral-400">No AI requests recorded in current server session.</p>
                  ) : (
                    <div className="max-h-96 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800">
                      {aiAdminCfg.recentLogs.map((l) => (
                        <div key={l.id} className="py-2 flex items-center justify-between gap-2">
                          <span><span className="font-bold">{l.feature}</span> &middot; {l.model}</span>
                          <span className="font-mono text-neutral-500 dark:text-neutral-400">{l.status} &middot; {l.latencyMs}ms</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* STATISTICS BOARD TAB */}
            {activeTab === 'statistics' && (
              <AdminStatisticsBoard
                users={users}
                profiles={profiles}
                jobs={jobs}
                services={services}
                proposals={proposals}
                projects={projects}
                serviceOrders={serviceOrders}
                reviews={reviews}
                tokenTransactions={tokenTransactions}
                tickets={tickets}
                disputes={disputes}
                securityEvents={securityEvents}
                ads={ads}
                formatMoney={formatMoney}
              />
            )}

            {/* FINANCE DASHBOARD TAB */}
            {activeTab === 'finance' && (
              <AdminFinanceDashboard
                transactions={transactions}
                withdrawals={withdrawals}
                projects={projects}
                serviceOrders={serviceOrders}
                monetisation={monetisation}
                selectedCurrency={selectedCurrency}
                convertAmount={convertAmount}
                formatMoney={formatMoney}
                onExportCsv={() => exportTransactionsCsv(transactions)}
                onProcessWithdrawal={handleProcessWithdrawal}
              />
            )}

            {/* ALL-PAGES CMS, SETTINGS, BLOG, INTEGRATIONS & SECURITY TAB */}
            {activeTab === 'cms' && (
              <AdminCmsManager
                cmsDraft={cmsDraft}
                setCmsDraft={setCmsDraft}
                onSaveCms={handleSaveCms}
                blogPosts={blogPosts}
                blogTitle={blogTitle}
                setBlogTitle={setBlogTitle}
                blogCategory={blogCategory}
                setBlogCategory={setBlogCategory}
                blogContent={blogContent}
                setBlogContent={setBlogContent}
                onPublishBlog={handlePublishBlog}
                onToggleBlogStatus={handleToggleBlogStatus}
                onDeleteBlog={handleDeleteBlog}
                integrationsCfg={integrationsCfg}
                setIntegrationsCfg={setIntegrationsCfg}
                onSaveIntegrations={handleSaveIntegrations}
                tickets={tickets}
                ticketReplies={ticketReplies}
                setTicketReplies={setTicketReplies}
                onResolveTicket={async (ticketId) => {
                  await updateDoc(doc(db, 'supportTickets', ticketId), {
                    status: 'resolved',
                    adminReply: ticketReplies[ticketId] || 'Resolved by Support',
                    updatedAt: serverTimestamp(),
                  });
                  await loadAllAdminData();
                }}
                securityEvents={securityEvents}
                flaggedConversations={flaggedConversations}
                onClearFlaggedConversation={async (convId) => {
                  await updateDoc(doc(db, 'conversations', convId), {
                    reported: false,
                    updatedAt: serverTimestamp(),
                  });
                  await loadAllAdminData();
                }}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
};
