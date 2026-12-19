import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Award,
  Bookmark,
  Briefcase,
  CheckCircle2,
  Coins,
  CreditCard,
  Download,
  Edit3,
  ExternalLink,
  Flag,
  FolderKanban,
  Languages,
  MessageSquare,
  Package,
  Plus,
  Send,
  Shield,
  ShieldAlert,
  Sparkles,
  Trash2,
  Trophy,
  UserCheck,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import { authFetch, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { usePlatform } from '../context/PlatformContext';
import { inspectContactSharing, flagContactViolation } from '../lib/contactSafety';
import { logTokenTransaction } from '../lib/monetisation';
import { computeWalletBalance, fromCents, toCents } from '../lib/financialMath';
import { downloadInvoicePdf, exportTransactionsCsv } from '../lib/pdfInvoice';
import { getShortlistedFreelancers, toggleShortlistedFreelancer, type ShortlistedFreelancer } from '../lib/shortlist';
import { safeHttpUrl } from '../lib/urlSafety';
import { SeoHead } from '../components/SeoHead';
import { ResilientImage } from '../components/ResilientImage';
import { FileUploadButton } from '../components/FileUploadButton';
import { CheckoutModal, type CheckoutPayload } from '../components/CheckoutModal';
import type {
  ChatMessage,
  Conversation,
  JobPosting,
  PortfolioItem,
  Project,
  Proposal,
  ServiceOrder,
  TokenTransactionRecord,
  TransactionRecord,
  WithdrawalRequest,
} from '../types/marketplace';

type DashboardTab = 'overview' | 'profile' | 'jobs' | 'orders' | 'projects' | 'messages' | 'finance';

export const DashboardPage: React.FC = () => {
  const { firebaseUser, authReady, userAccount, publicProfile, needsOnboarding, isAdmin, refreshAccount, logout } = useAuth();
  const { monetisation, cms, formatMoney } = usePlatform();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const initialTab = (searchParams.get('tab') as DashboardTab) || 'overview';
  const [activeTab, setActiveTab] = useState<DashboardTab>(initialTab);
  const [checkoutPayload, setCheckoutPayload] = useState<CheckoutPayload | null>(null);
  const [tokenModalMode, setTokenModalMode] = useState<'proposal_tokens' | 'ai_credits' | null>(null);
  const [notice, setNotice] = useState('');
  const [safetyWarning, setSafetyWarning] = useState('');

  // Marketplace user records
  const [myJobs, setMyJobs] = useState<JobPosting[]>([]);
  const [myProposals, setMyProposals] = useState<Proposal[]>([]);
  const [myOrders, setMyOrders] = useState<ServiceOrder[]>([]);
  const [myProjects, setMyProjects] = useState<Project[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [tokenTransactions, setTokenTransactions] = useState<TokenTransactionRecord[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [loadingData, setLoadingData] = useState(true);

  // Profile & Portfolio Form
  const [displayName, setDisplayName] = useState('');
  const [headline, setHeadline] = useState('');
  const [bio, setBio] = useState('');
  const [country, setCountry] = useState('');
  const [city, setCity] = useState('');
  const [phone, setPhone] = useState('');
  const [hourlyRate, setHourlyRate] = useState(25);
  const [experienceYears, setExperienceYears] = useState(2);
  const [availabilityStatus, setAvailabilityStatus] = useState<'available' | 'busy' | 'unavailable'>('available');
  const [skillsCsv, setSkillsCsv] = useState('');
  const [languagesCsv, setLanguagesCsv] = useState('English');
  const [education, setEducation] = useState('');
  const [companyWebsite, setCompanyWebsite] = useState('');
  const [industry, setIndustry] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [profileStatus, setProfileStatus] = useState<'published' | 'hidden' | 'draft'>('published');
  const [portfolioItems, setPortfolioItems] = useState<PortfolioItem[]>([]);
  const [savingProfile, setSavingProfile] = useState(false);

  // AI Profile & Portfolio & Skill Assessment
  const [aiProfileNotes, setAiProfileNotes] = useState('');
  const [aiProfileTips, setAiProfileTips] = useState<{ missingInformation?: string[]; seoTips?: string[] } | null>(null);
  const [aiProfileBusy, setAiProfileBusy] = useState(false);
  const [portTitle, setPortTitle] = useState('');
  const [portSummary, setPortSummary] = useState('');
  const [portUrl, setPortUrl] = useState('');
  const [portImageUrl, setPortImageUrl] = useState('');
  const [rawPortNotes, setRawPortNotes] = useState('');
  const [aiPortBusy, setAiPortBusy] = useState(false);

  const [assessSkill, setAssessSkill] = useState('React & TypeScript');
  const [assessLevel, setAssessLevel] = useState<'entry' | 'intermediate' | 'expert'>('intermediate');
  const [assessQuiz, setAssessQuiz] = useState<{
    skill: string;
    questions: Array<{ id: string; question: string; options: string[] }>;
  } | null>(null);
  const [assessAnswers, setAssessAnswers] = useState<Record<string, number>>({});
  const [assessResult, setAssessResult] = useState<{
    scorePercent: number;
    passed: boolean;
    feedback: string;
    badgeLabel: string;
    disclaimer: string;
  } | null>(null);
  const [assessBusy, setAssessBusy] = useState(false);

  // Service Order delivery / revision inputs
  const [orderDeliveryNote, setOrderDeliveryNote] = useState<Record<string, string>>({});
  const [orderDeliveryUrl, setOrderDeliveryUrl] = useState<Record<string, string>>({});
  const [orderRevisionNote, setOrderRevisionNote] = useState<Record<string, string>>({});

  // Messaging Center
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string>(searchParams.get('conv') || '');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [msgText, setMsgText] = useState('');
  const [attachName, setAttachName] = useState('');
  const [attachUrl, setAttachUrl] = useState('');
  const [targetLang, setTargetLang] = useState('French');
  const [translatingId, setTranslatingId] = useState('');
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [videoDomain, setVideoDomain] = useState('meet.jit.si');

  // Withdrawals & Privacy & Shortlist & Job Edit
  const [wdAmount, setWdAmount] = useState(50);
  const [wdMethod, setWdMethod] = useState('Bank Transfer / Ecocash / Wise');
  const [wdDetails, setWdDetails] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);
  const [sendingMsg, setSendingMsg] = useState(false);
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(false);
  const [shortlisted, setShortlisted] = useState<ShortlistedFreelancer[]>([]);
  const [editingJob, setEditingJob] = useState<JobPosting | null>(null);
  const [editJobTitle, setEditJobTitle] = useState('');
  const [editJobDesc, setEditJobDesc] = useState('');
  const [editJobType, setEditJobType] = useState<'fixed' | 'hourly' | 'contract'>('fixed');
  const [editLocationType, setEditLocationType] = useState<'remote' | 'onsite' | 'hybrid'>('remote');
  const [editBudgetMin, setEditBudgetMin] = useState(0);
  const [editBudgetMax, setEditBudgetMax] = useState(0);
  const [savingJobEdit, setSavingJobEdit] = useState(false);
  const proposalTokensRef = useRef(0);
  useEffect(() => {
    proposalTokensRef.current = Number(userAccount?.proposalTokens ?? 0);
  }, [userAccount?.proposalTokens]);

  useEffect(() => {
    if (firebaseUser) {
      setShortlisted(getShortlistedFreelancers(firebaseUser.uid));
    } else {
      setShortlisted([]);
    }
  }, [firebaseUser, activeTab]);

  useEffect(() => {
    const tabParam = searchParams.get('tab') as DashboardTab | null;
    if (tabParam) setActiveTab(tabParam);
    const convParam = searchParams.get('conv');
    if (convParam) setActiveConvId(convParam);
  }, [searchParams]);

  useEffect(() => {
    if (authReady && !firebaseUser) {
      navigate('/auth');
    } else if (authReady && firebaseUser && needsOnboarding) {
      navigate('/auth');
    }
  }, [authReady, firebaseUser, needsOnboarding, navigate]);

  useEffect(() => {
    if (publicProfile || userAccount) {
      setDisplayName(publicProfile?.displayName || userAccount?.fullName || '');
      setHeadline(publicProfile?.headline || '');
      setBio(publicProfile?.bio || '');
      setCountry(publicProfile?.country || userAccount?.country || 'Zimbabwe');
      setCity(publicProfile?.city || userAccount?.city || 'Harare');
      setPhone(userAccount?.phone || '');
      setHourlyRate(publicProfile?.hourlyRate ?? 25);
      setExperienceYears(publicProfile?.experienceYears ?? 2);
      setAvailabilityStatus(publicProfile?.availabilityStatus || 'available');
      setSkillsCsv((publicProfile?.skills || []).join(', '));
      setLanguagesCsv((publicProfile?.languages || ['English']).join(', '));
      setEducation(publicProfile?.education || '');
      setCompanyWebsite(publicProfile?.companyWebsite || '');
      setIndustry(publicProfile?.industry || '');
      setAvatarUrl(publicProfile?.avatarUrl || userAccount?.avatarUrl || '');
      setProfileStatus(publicProfile?.status || 'published');
      setPortfolioItems(publicProfile?.portfolioItems || []);
      setTwoFactorEnabled(Boolean(userAccount?.twoFactorEnabled));
    }
  }, [publicProfile, userAccount]);

  const loadDashboardData = useCallback(async () => {
    if (!firebaseUser) return;
    setLoadingData(true);
    try {
      const uid = firebaseUser.uid;
      const [
        jobsSnap,
        propSnap,
        buyerOrdersSnap,
        sellerOrdersSnap,
        clientProjSnap,
        flProjSnap,
        txUserSnap,
        txCounterSnap,
        wdSnap,
        ttxSnap,
      ] = await Promise.all([
        getDocs(query(collection(db, 'jobs'), where('clientId', '==', uid), limit(30))),
        getDocs(query(collection(db, 'proposals'), where('freelancerId', '==', uid), limit(40))),
        getDocs(query(collection(db, 'serviceOrders'), where('buyerId', '==', uid), limit(30))),
        getDocs(query(collection(db, 'serviceOrders'), where('sellerId', '==', uid), limit(30))),
        getDocs(query(collection(db, 'projects'), where('clientId', '==', uid), limit(30))),
        getDocs(query(collection(db, 'projects'), where('freelancerId', '==', uid), limit(30))),
        getDocs(query(collection(db, 'transactions'), where('userId', '==', uid), limit(40))),
        getDocs(query(collection(db, 'transactions'), where('counterpartyId', '==', uid), limit(40))),
        getDocs(query(collection(db, 'withdrawals'), where('userId', '==', uid), limit(25))),
        getDocs(query(collection(db, 'tokenTransactions'), where('userId', '==', uid), limit(40))),
      ]);

      setMyJobs(jobsSnap.docs.map((d) => ({ id: d.id, ...d.data() } as JobPosting)));
      const loadedProposals = propSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Proposal));
      setMyProposals(loadedProposals);

      const ordMap = new Map<string, ServiceOrder>();
      [...buyerOrdersSnap.docs, ...sellerOrdersSnap.docs].forEach((d) =>
        ordMap.set(d.id, { id: d.id, ...d.data() } as ServiceOrder),
      );
      setMyOrders(Array.from(ordMap.values()));

      const projMap = new Map<string, Project>();
      [...clientProjSnap.docs, ...flProjSnap.docs].forEach((d) =>
        projMap.set(d.id, { id: d.id, ...d.data() } as Project),
      );
      setMyProjects(Array.from(projMap.values()));

      const txMap = new Map<string, TransactionRecord>();
      [...txUserSnap.docs, ...txCounterSnap.docs].forEach((d) =>
        txMap.set(d.id, { id: d.id, ...d.data() } as TransactionRecord),
      );
      setTransactions(Array.from(txMap.values()));
      setWithdrawals(wdSnap.docs.map((d) => ({ id: d.id, ...d.data() } as WithdrawalRequest)));
      const ttxList = ttxSnap.docs.map((d) => ({ id: d.id, ...d.data() } as TokenTransactionRecord));
      ttxList.sort((a, b) => {
        const sA = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        const sB = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        return sB - sA;
      });
      setTokenTransactions(ttxList);

      // Automatic Proposal Token refunds for jobs cancelled by client or removed by administration
      const refundCandidates = loadedProposals.filter(
        (p) => (p.tokenCost ?? 0) > 0 && !p.tokensRefunded && p.status !== 'accepted',
      );
      if (refundCandidates.length > 0 && firebaseUser.emailVerified) {
        let runningBalance = proposalTokensRef.current;
        let totalRefunded = 0;
        for (const cand of refundCandidates.slice(0, 5)) {
          try {
            const jobSnap = await getDoc(doc(db, 'jobs', cand.jobId));
            const jobStatus = jobSnap.exists() ? (jobSnap.data()?.status as string | undefined) : 'removed';
            if (!jobSnap.exists() || jobStatus === 'closed' || jobStatus === 'paused') {
              const refundCost = Number(cand.tokenCost || 0);
              const nextBal = runningBalance + refundCost;
              const batch = writeBatch(db);
              batch.update(doc(db, 'proposals', cand.id), {
                tokensRefunded: true,
                updatedAt: serverTimestamp(),
              });
              batch.update(doc(db, 'users', uid), {
                proposalTokens: nextBal,
                lastRefundProposalId: cand.id,
                updatedAt: serverTimestamp(),
              });
              await batch.commit();
              runningBalance = nextBal;
              totalRefunded += refundCost;
              await logTokenTransaction({
                userId: uid,
                creditType: 'proposal_tokens',
                action: 'job_refund',
                delta: refundCost,
                balanceAfter: nextBal,
                referenceId: cand.jobId,
                note: `Refunded +${refundCost} Proposal Tokens for closed/removed job "${cand.jobTitle || cand.jobId}".`,
              });
            }
          } catch {
            // Skip individual refund checks cleanly
          }
        }
        if (totalRefunded > 0) {
          setNotice(`+${totalRefunded} Proposal Tokens automatically refunded for cancelled or removed jobs.`);
          await refreshAccount();
        }
      }
    } catch (err) {
      console.warn('Dashboard fetch warning:', err);
    } finally {
      setLoadingData(false);
    }
  }, [firebaseUser, refreshAccount]);

  useEffect(() => {
    loadDashboardData();
    fetch('/api/integrations/public')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.videoMeetings?.domain) setVideoDomain(d.videoMeetings.domain);
      })
      .catch(() => {});
  }, [loadDashboardData]);

  // Real-time conversations listener
  useEffect(() => {
    if (!firebaseUser) return;
    const uid = firebaseUser.uid;
    let listA: Conversation[] = [];
    let listB: Conversation[] = [];

    const mergeAndSet = () => {
      const map = new Map<string, Conversation>();
      [...listA, ...listB].forEach((c) => map.set(c.id, c));
      const all = Array.from(map.values());
      setConversations(all);
      setActiveConvId((prev) => prev || all[0]?.id || '');
    };

    const unsubA = onSnapshot(
      query(collection(db, 'conversations'), where('participantA', '==', uid), limit(30)),
      (snap) => {
        listA = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Conversation));
        mergeAndSet();
      },
    );
    const unsubB = onSnapshot(
      query(collection(db, 'conversations'), where('participantB', '==', uid), limit(30)),
      (snap) => {
        listB = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Conversation));
        mergeAndSet();
      },
    );
    return () => {
      unsubA();
      unsubB();
    };
  }, [firebaseUser]);

  // Real-time messages listener for selected conversation
  useEffect(() => {
    if (!activeConvId) {
      setMessages([]);
      return;
    }
    const unsub = onSnapshot(
      query(collection(db, 'conversations', activeConvId, 'messages'), limit(80)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as ChatMessage));
        list.sort((a, b) => {
          const tA = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
          const tB = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
          return tA - tB;
        });
        setMessages(list);
      },
      (err) => {
        console.warn('Messages listener warning:', err);
      },
    );
    return unsub;
  }, [activeConvId]);

  const computedCompletion = useMemo(() => {
    let score = 20;
    if (displayName.trim()) score += 10;
    if (headline.trim().length >= 5) score += 15;
    if (bio.trim().length >= 30) score += 20;
    if (skillsCsv.split(',').filter((s) => s.trim()).length >= 3) score += 15;
    if (portfolioItems.length > 0) score += 10;
    if (education.trim() || companyWebsite.trim()) score += 10;
    return Math.min(100, score);
  }, [displayName, headline, bio, skillsCsv, portfolioItems, education, companyWebsite]);

  const liveProfileInspection = useMemo(
    () =>
      inspectContactSharing(
        [headline, bio, education, companyWebsite, ...portfolioItems.map((p) => `${p.title} ${p.summary}`)].join('\n'),
      ),
    [headline, bio, education, companyWebsite, portfolioItems],
  );
  const liveMessageInspection = useMemo(() => inspectContactSharing(msgText), [msgText]);
  const proposalTokenPacks = useMemo(
    () => monetisation.proposalTokenConfig?.packs || [],
    [monetisation.proposalTokenConfig],
  );
  const aiCreditPacks = useMemo(() => monetisation.aiCreditPacks || [], [monetisation.aiCreditPacks]);

  const switchTab = (tab: DashboardTab) => {
    setActiveTab(tab);
    setSearchParams({ tab });
  };

  const proposalTokenBalance = userAccount?.proposalTokens ?? 0;
  const aiCreditBalance = userAccount?.aiCredits ?? 0;
  const proposalTokensLow = userAccount?.accountType === 'freelancer' && proposalTokenBalance <= 4;
  const aiCreditsDepleted = aiCreditBalance <= 0;
  const aiCreditsLow = aiCreditBalance <= 5;

  const ensureAiCreditsAvailable = () => {
    if ((userAccount?.aiCredits ?? 0) <= 0) {
      setNotice('Your AI Credits are depleted. Top up an AI Credit package (separate from Proposal Tokens).');
      setTokenModalMode('ai_credits');
      return false;
    }
    return true;
  };

  const deductOneAiCredit = async (note = 'AI productivity tool usage') => {
    if (!firebaseUser) return;
    const current = userAccount?.aiCredits ?? 0;
    if (current <= 0) return;
    const nextBal = Math.max(0, current - 1);
    try {
      await updateDoc(doc(db, 'users', firebaseUser.uid), {
        aiCredits: nextBal,
        updatedAt: serverTimestamp(),
      });
      await logTokenTransaction({
        userId: firebaseUser.uid,
        creditType: 'ai_credits',
        action: 'ai_usage',
        delta: -1,
        balanceAfter: nextBal,
        note,
      });
      await refreshAccount();
    } catch {
      // Non-blocking AI credit sync
    }
  };

  const openProposalTokenTopUp = (tokens: number, price: number, label?: string) => {
    if (!firebaseUser) return;
    setTokenModalMode(null);
    setCheckoutPayload({
      type: 'proposal_tokens',
      referenceId: `pt_${tokens}_${firebaseUser.uid}`,
      title: `${tokens} Proposal Tokens (${label || 'Pack'})`,
      subtotal: price,
      currency: 'USD',
      metaNote: 'Proposal Tokens are dedicated strictly to applying for jobs (never consumed by AI tools).',
    });
  };

  const openAiCreditTopUp = (tokens: number, price: number, label?: string) => {
    if (!firebaseUser) return;
    setTokenModalMode(null);
    setCheckoutPayload({
      type: 'ai_credits',
      referenceId: `ai_${tokens}_${firebaseUser.uid}`,
      title: `${tokens} AI Credits (${label || 'Pack'})`,
      subtotal: price,
      currency: 'USD',
      metaNote: 'AI Credits power AI Proposal Writer, Profile Optimizer, Skill Checks, and Translations.',
    });
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    const publicTextToInspect = [
      headline,
      bio,
      education,
      companyWebsite,
      ...portfolioItems.map((p) => `${p.title} ${p.summary}`),
    ].join('\n');
    const inspection = inspectContactSharing(publicTextToInspect);
    if (inspection.flagged) {
      setSafetyWarning(inspection.warningMessage);
      await flagContactViolation({
        userId: firebaseUser.uid,
        source: 'public profile',
        inspection,
      });
      return;
    }
    if (companyWebsite.trim() && !safeHttpUrl(companyWebsite)) {
      setSafetyWarning('Company website must start with https:// or http://');
      return;
    }
    setSafetyWarning('');
    setSavingProfile(true);
    setNotice('');
    const uid = firebaseUser.uid;
    const skills = skillsCsv.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 20);
    const languages = languagesCsv.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 10);

    try {
      const cleanAvatar = safeHttpUrl(avatarUrl)?.slice(0, 500) || '';
      await updateDoc(doc(db, 'users', uid), {
        fullName: displayName.trim().slice(0, 120) || 'Member',
        phone: phone.trim().slice(0, 40),
        country: country.trim().slice(0, 80) || 'Zimbabwe',
        city: city.trim().slice(0, 80) || 'Harare',
        avatarUrl: cleanAvatar,
        updatedAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'publicProfiles', uid), {
        displayName: displayName.trim().slice(0, 120) || 'Member',
        headline: headline.trim().slice(0, 160),
        bio: bio.trim().slice(0, 3000),
        avatarUrl: cleanAvatar,
        country: country.trim().slice(0, 80) || 'Zimbabwe',
        city: city.trim().slice(0, 80) || 'Harare',
        hourlyRate: Math.max(0, Number(hourlyRate) || 0),
        experienceYears: Math.max(0, Number(experienceYears) || 0),
        availabilityStatus,
        skills,
        languages: languages.length > 0 ? languages : ['English'],
        education: education.trim().slice(0, 1000),
        companyWebsite: companyWebsite.trim().slice(0, 300),
        industry: industry.trim().slice(0, 100),
        portfolioItems: portfolioItems.slice(0, 12),
        profileCompletion: computedCompletion,
        status: profileStatus,
        updatedAt: serverTimestamp(),
      });
      await refreshAccount();
      setNotice('Profile and portfolio saved successfully.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `publicProfiles/${uid}`);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAiProfileBuilder = async () => {
    if (!ensureAiCreditsAvailable()) return;
    setAiProfileBusy(true);
    setNotice('');
    try {
      const resp = await authFetch('/api/ai/profile-builder', {
        method: 'POST',
        body: JSON.stringify({
          currentProfile: { displayName, headline, bio, skills: skillsCsv, country, experienceYears },
          notes: aiProfileNotes || `Optimize my ${userAccount?.accountType || 'freelancer'} profile for international clients.`,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        setNotice(json.error || 'AI Profile Builder unavailable.');
        return;
      }
      await deductOneAiCredit('AI Profile Builder & Optimizer');
      if (json.headline) setHeadline(json.headline);
      if (json.bio) setBio(json.bio);
      if (Array.isArray(json.suggestedSkills)) setSkillsCsv(json.suggestedSkills.join(', '));
      setAiProfileTips({ missingInformation: json.missingInformation, seoTips: json.seoTips });
      setNotice('AI Profile Builder drafted updates below (1 AI Credit used). Click Save Profile to publish.');
    } finally {
      setAiProfileBusy(false);
    }
  };

  const handleGeneratePortfolioCaseStudy = async () => {
    if (!rawPortNotes.trim()) return;
    if (!ensureAiCreditsAvailable()) return;
    setAiPortBusy(true);
    try {
      const resp = await authFetch('/api/ai/portfolio', {
        method: 'POST',
        body: JSON.stringify({ rawNotes: rawPortNotes, role: headline || 'Specialist' }),
      });
      const json = await resp.json();
      if (resp.ok && json.title) {
        await deductOneAiCredit('AI Portfolio Case Study Generator');
        setPortTitle(json.title);
        setPortSummary(`${json.summary}\nOutcome: ${json.outcome || ''}`.trim());
      } else {
        setNotice(json.error || 'Portfolio generator unavailable.');
      }
    } finally {
      setAiPortBusy(false);
    }
  };

  const handleAddPortfolioItem = () => {
    if (!portTitle.trim() || !portSummary.trim()) return;
    const rawUrl = portUrl.trim();
    const cleanedUrl = rawUrl ? safeHttpUrl(rawUrl) : '';
    if (rawUrl && !cleanedUrl) {
      setSafetyWarning('Portfolio link must start with https:// or http://');
      return;
    }
    setSafetyWarning('');
    const cleanImgUrl = portImageUrl ? safeHttpUrl(portImageUrl) || '' : '';
    const item: PortfolioItem = {
      id: `port_${Date.now()}`,
      title: portTitle.trim().slice(0, 120),
      summary: portSummary.trim().slice(0, 600),
      url: cleanedUrl || '',
      imageUrl: cleanImgUrl,
      mediaType: cleanImgUrl
        ? 'image'
        : cleanedUrl?.toLowerCase().includes('.pdf')
        ? 'pdf'
        : 'link',
    };
    setPortfolioItems((prev) => [item, ...prev].slice(0, 12));
    setPortTitle('');
    setPortSummary('');
    setPortUrl('');
    setPortImageUrl('');
    setRawPortNotes('');
  };

  const handleStartAssessment = async () => {
    if (!ensureAiCreditsAvailable()) return;
    setAssessBusy(true);
    setAssessResult(null);
    setAssessAnswers({});
    try {
      const resp = await authFetch('/api/ai/skill-assessment', {
        method: 'POST',
        body: JSON.stringify({ skill: assessSkill, level: assessLevel, mode: 'generate' }),
      });
      const json = await resp.json();
      if (resp.ok && json.questions) {
        await deductOneAiCredit(`AI Skill Assessment (${assessSkill})`);
        setAssessQuiz(json);
      } else {
        setNotice(json.error || 'Could not generate skill assessment.');
      }
    } finally {
      setAssessBusy(false);
    }
  };

  const handleGradeAssessment = async () => {
    if (!assessQuiz) return;
    setAssessBusy(true);
    try {
      const resp = await authFetch('/api/ai/skill-assessment', {
        method: 'POST',
        body: JSON.stringify({
          skill: assessSkill,
          level: assessLevel,
          mode: 'grade',
          questions: assessQuiz.questions,
          answers: assessAnswers,
        }),
      });
      const json = await resp.json();
      if (resp.ok) setAssessResult(json);
    } finally {
      setAssessBusy(false);
    }
  };

  const handleJobStatusChange = async (job: JobPosting, status: JobPosting['status']) => {
    try {
      await updateDoc(doc(db, 'jobs', job.id), { status, updatedAt: serverTimestamp() });
      setMyJobs((prev) => prev.map((j) => (j.id === job.id ? { ...j, status } : j)));
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `jobs/${job.id}`);
    }
  };

  const openEditJobModal = (job: JobPosting) => {
    setEditingJob(job);
    setEditJobTitle(job.title);
    setEditJobDesc(job.description);
    setEditJobType(job.jobType);
    setEditLocationType(job.locationType || 'remote');
    setEditBudgetMin(job.budgetMin);
    setEditBudgetMax(job.budgetMax);
  };

  const handleSaveJobEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingJob || !firebaseUser || savingJobEdit) return;
    if (editJobTitle.trim().length < 4 || editJobDesc.trim().length < 10) {
      setNotice('Job title (min 4 chars) and description (min 10 chars) are required.');
      return;
    }
    const safety = inspectContactSharing(`${editJobTitle}\n${editJobDesc}`);
    if (safety.flagged) {
      setSafetyWarning(safety.warningMessage);
      await flagContactViolation({
        userId: firebaseUser.uid,
        source: `job edit (${editingJob.id})`,
        inspection: safety,
      });
      return;
    }
    setSafetyWarning('');
    setSavingJobEdit(true);
    const minB = Math.max(0, Number(editBudgetMin) || 0);
    const maxB = Math.max(minB, Number(editBudgetMax) || minB);
    try {
      await updateDoc(doc(db, 'jobs', editingJob.id), {
        title: editJobTitle.trim().slice(0, 160),
        description: editJobDesc.trim().slice(0, 8000),
        jobType: editJobType,
        locationType: editLocationType,
        budgetMin: minB,
        budgetMax: maxB,
        updatedAt: serverTimestamp(),
      });
      setMyJobs((prev) =>
        prev.map((j) =>
          j.id === editingJob.id
            ? {
                ...j,
                title: editJobTitle.trim().slice(0, 160),
                description: editJobDesc.trim().slice(0, 8000),
                jobType: editJobType,
                locationType: editLocationType,
                budgetMin: minB,
                budgetMax: maxB,
              }
            : j,
        ),
      );
      setEditingJob(null);
      setNotice('Job posting updated successfully.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `jobs/${editingJob.id}`);
    } finally {
      setSavingJobEdit(false);
    }
  };

  const handleWithdrawProposal = async (p: Proposal) => {
    try {
      await updateDoc(doc(db, 'proposals', p.id), { status: 'withdrawn', updatedAt: serverTimestamp() });
      setMyProposals((prev) => prev.map((x) => (x.id === p.id ? { ...x, status: 'withdrawn' } : x)));
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `proposals/${p.id}`);
    }
  };

  const handleSellerDeliverOrder = async (order: ServiceOrder) => {
    const noteText = orderDeliveryNote[order.id] || 'Completed deliverable package.';
    const inspection = inspectContactSharing(noteText);
    if (inspection.flagged) {
      setSafetyWarning(inspection.warningMessage);
      await flagContactViolation({
        userId: firebaseUser?.uid,
        source: 'service order delivery note',
        inspection,
      });
      return;
    }
    const rawUrl = (orderDeliveryUrl[order.id] || '').trim();
    const cleanedUrl = rawUrl ? safeHttpUrl(rawUrl) : '';
    if (rawUrl && !cleanedUrl) {
      setSafetyWarning('Deliverable link must start with https:// or http://');
      return;
    }
    setSafetyWarning('');
    try {
      await updateDoc(doc(db, 'serviceOrders', order.id), {
        status: 'delivered',
        deliverableNote: noteText.slice(0, 3000),
        deliverableUrl: (cleanedUrl || '').slice(0, 500),
        updatedAt: serverTimestamp(),
      });
      await loadDashboardData();
      setNotice('Order marked delivered and sent to buyer for approval.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `serviceOrders/${order.id}`);
    }
  };

  const handleBuyerOrderAction = async (order: ServiceOrder, nextStatus: 'completed' | 'revision_requested') => {
    const revText = orderRevisionNote[order.id] || 'Please review details.';
    if (nextStatus === 'revision_requested') {
      const inspection = inspectContactSharing(revText);
      if (inspection.flagged) {
        setSafetyWarning(inspection.warningMessage);
        await flagContactViolation({
          userId: firebaseUser?.uid,
          source: 'service order revision request',
          inspection,
        });
        return;
      }
    }
    setSafetyWarning('');
    try {
      await updateDoc(doc(db, 'serviceOrders', order.id), {
        status: nextStatus,
        revisionNote: nextStatus === 'revision_requested' ? revText.slice(0, 2000) : '',
        updatedAt: serverTimestamp(),
      });
      await loadDashboardData();
      setNotice(nextStatus === 'completed' ? 'Order marked completed.' : 'Revision requested from seller.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `serviceOrders/${order.id}`);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sendingMsg || !firebaseUser || !activeConvId || !msgText.trim()) return;
    const inspection = inspectContactSharing(msgText);
    if (inspection.flagged) {
      setSafetyWarning(inspection.warningMessage);
      await flagContactViolation({
        userId: firebaseUser.uid,
        source: 'direct message',
        inspection,
        conversationId: activeConvId,
      });
      return;
    }
    const rawAttachUrl = attachUrl.trim();
    const cleanedAttachUrl = rawAttachUrl ? safeHttpUrl(rawAttachUrl) : '';
    if (rawAttachUrl && !cleanedAttachUrl) {
      setSafetyWarning('Attachment URL must start with https:// or http://');
      return;
    }
    setSafetyWarning('');
    setSendingMsg(true);
    const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const body = msgText.trim().slice(0, 4000);
    try {
      await setDoc(doc(db, 'conversations', activeConvId, 'messages', msgId), {
        senderId: firebaseUser.uid,
        senderName: userAccount?.fullName || firebaseUser.displayName || 'Member',
        body,
        attachmentName: attachName.trim().slice(0, 160),
        attachmentUrl: (cleanedAttachUrl || '').slice(0, 500),
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'conversations', activeConvId), {
        lastMessage: body.slice(0, 500),
        lastSenderId: firebaseUser.uid,
        updatedAt: serverTimestamp(),
      });
      setMsgText('');
      setAttachName('');
      setAttachUrl('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `conversations/${activeConvId}/messages/${msgId}`);
    } finally {
      setSendingMsg(false);
    }
  };

  const handleTranslateMessage = async (msg: ChatMessage) => {
    if (!ensureAiCreditsAvailable()) return;
    setTranslatingId(msg.id);
    try {
      const resp = await authFetch('/api/ai/translate', {
        method: 'POST',
        body: JSON.stringify({ text: msg.body, targetLanguage: targetLang }),
      });
      const json = await resp.json();
      if (resp.ok && json.translatedText) {
        await deductOneAiCredit(`AI Message Translation -> ${targetLang}`);
        setTranslations((prev) => ({
          ...prev,
          [msg.id]: `[${json.detectedLanguage || 'Auto'} -> ${targetLang}] ${json.translatedText}`,
        }));
      }
    } finally {
      setTranslatingId('');
    }
  };

  const handleReportConversation = async (convId: string) => {
    try {
      await updateDoc(doc(db, 'conversations', convId), {
        reported: true,
        updatedAt: serverTimestamp(),
      });
      setNotice('Conversation flagged for administrator moderation review.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `conversations/${convId}`);
    }
  };

  const handleRequestWithdrawal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (withdrawing || !firebaseUser) return;
    const rawNum = Number(wdAmount);
    const requestedCents = toCents(rawNum);
    const roundedAmount = fromCents(requestedCents);
    if (!Number.isFinite(rawNum) || requestedCents < 500) {
      setNotice('Minimum withdrawal request amount is $5.00 USD.');
      return;
    }
    const walletCheck = computeWalletBalance({
      transactions,
      withdrawals,
      userId: firebaseUser.uid,
    });
    if (requestedCents > walletCheck.availableBalanceCents) {
      setNotice(
        `Insufficient withdrawable balance. Available: ${formatMoney(walletCheck.availableBalance, 'USD')} (Earned ${formatMoney(walletCheck.totalFreelancerNetEarned, 'USD')} minus pending/paid payouts).`,
      );
      return;
    }
    if (wdDetails.trim().length < 6) {
      setNotice('Please provide complete destination payout account details (minimum 6 characters).');
      return;
    }
    setWithdrawing(true);
    const wdId = `wd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    try {
      await setDoc(doc(db, 'withdrawals', wdId), {
        userId: firebaseUser.uid,
        userName: userAccount?.fullName || 'Member',
        amount: roundedAmount,
        currency: 'USD',
        method: wdMethod.slice(0, 60),
        accountDetails: wdDetails.trim().slice(0, 300),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setWdDetails('');
      setNotice(`Withdrawal request for ${formatMoney(roundedAmount, 'USD')} submitted for administrator review and settlement.`);
      await loadDashboardData();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `withdrawals/${wdId}`);
    } finally {
      setWithdrawing(false);
    }
  };

  const handleToggleTwoFactor = async () => {
    if (!firebaseUser) return;
    const next = !twoFactorEnabled;
    try {
      await updateDoc(doc(db, 'users', firebaseUser.uid), {
        twoFactorEnabled: next,
        updatedAt: serverTimestamp(),
      });
      setTwoFactorEnabled(next);
      setNotice(`Two-factor preference updated (${next ? 'Enabled' : 'Disabled'}).`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${firebaseUser.uid}`);
    }
  };

  const handleExportPersonalData = () => {
    const bundle = {
      exportedAt: new Date().toISOString(),
      account: userAccount,
      publicProfile,
      projects: myProjects,
      jobs: myJobs,
      proposals: myProposals,
      orders: myOrders,
      transactions,
      withdrawals,
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `afro-lancers-account-data-${firebaseUser?.uid.slice(0, 8) || 'user'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDeleteAccount = async () => {
    if (!firebaseUser) return;
    try {
      if (publicProfile) {
        await updateDoc(doc(db, 'publicProfiles', firebaseUser.uid), {
          status: 'hidden',
          updatedAt: serverTimestamp(),
        });
      }
      await deleteDoc(doc(db, 'users', firebaseUser.uid));
      await logout();
      navigate('/');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${firebaseUser.uid}`);
    }
  };

  if (!authReady || !firebaseUser) {
    return <div className="max-w-7xl mx-auto p-10"><div className="h-64 bg-[#F5F5F5] rounded-2xl animate-pulse" /></div>;
  }

  const walletSummary = computeWalletBalance({
    transactions,
    withdrawals,
    userId: firebaseUser.uid,
  });
  const isFreelancerAccount = userAccount?.accountType === 'freelancer';
  const overviewVolumeValue = isFreelancerAccount
    ? walletSummary.totalFreelancerNetEarned
    : walletSummary.netClientSpend;

  const activeConv = conversations.find((c) => c.id === activeConvId) || null;
  const isFotmWinner = cms.freelancerOfTheMonth?.uid === firebaseUser.uid;

  return (
    <div className="bg-[#F5F5F5] dark:bg-neutral-950 min-h-screen py-10 transition-colors">
      <SeoHead title="Workspace Dashboard" description="Manage your profile, jobs, projects, messages, and invoices." />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
        {/* Top Bar */}
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[var(--brand-accent)] uppercase">
              {userAccount?.accountType || 'Member'} Workspace
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#111111] dark:text-white">
              {userAccount?.fullName || firebaseUser.displayName || 'Your Dashboard'}
            </h1>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span>
                Plan: <span className="font-semibold text-[#111111] dark:text-white">{userAccount?.subscriptionPlanId || 'free'}</span>
              </span>
              <span>&middot;</span>
              <span>
                Proposal Tokens:{' '}
                <span
                  className={`font-mono font-bold tabular-nums px-1.5 py-0.5 rounded ${
                    proposalTokenBalance <= 0
                      ? 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                      : proposalTokensLow
                      ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                      : 'text-[#111111] dark:text-white'
                  }`}
                >
                  {proposalTokenBalance}
                </span>
              </span>
              <span>&middot;</span>
              <span>
                AI Credits:{' '}
                <span
                  className={`font-mono font-bold tabular-nums px-1.5 py-0.5 rounded ${
                    aiCreditsDepleted
                      ? 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                      : aiCreditsLow
                      ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                      : 'text-[#111111] dark:text-white'
                  }`}
                >
                  {aiCreditBalance}
                </span>
              </span>
              <span>&middot;</span>
              <span>
                Profile Strength: <span className="font-mono font-bold text-[var(--brand-accent)] tabular-nums">{computedCompletion}%</span>
              </span>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {publicProfile && (
              <Link
                to={`/profile/${firebaseUser.uid}`}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-neutral-300 dark:border-neutral-700 text-[#111111] dark:text-white rounded-xl hover:border-[#111111] dark:hover:border-white/60"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Public Profile</span>
              </Link>
            )}
            <button
              type="button"
              onClick={() => setTokenModalMode('proposal_tokens')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#111111] dark:bg-white text-white dark:text-[#111111] rounded-xl hover:bg-[#202020] dark:hover:bg-neutral-200"
            >
              <Coins className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
              <span>Buy Proposal Tokens</span>
            </button>
            <button
              type="button"
              onClick={() => setTokenModalMode('ai_credits')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-[var(--brand-accent)] text-[var(--brand-accent)] rounded-xl hover:bg-red-50 dark:hover:bg-red-950/30"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Buy AI Credits</span>
            </button>
          </div>
        </div>

        {/* Low Proposal Tokens or Low AI Credits Banner */}
        {(proposalTokensLow || aiCreditsLow) && (
          <div
            className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              proposalTokenBalance <= 0 || aiCreditsDepleted
                ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-950 dark:text-red-200'
                : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900 text-amber-950 dark:text-amber-200'
            }`}
          >
            <div className="flex items-start gap-2.5 text-xs">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[var(--brand-accent)]" />
              <div>
                <p className="font-bold">
                  {proposalTokensLow && aiCreditsLow
                    ? `Low Proposal Tokens (${proposalTokenBalance}) & AI Credits (${aiCreditBalance})`
                    : proposalTokensLow
                    ? `Low Proposal Tokens (${proposalTokenBalance} remaining for job applications)`
                    : `Low AI Credits (${aiCreditBalance} remaining for AI tools)`}
                </p>
                <p className="mt-0.5 opacity-90">
                  Proposal Tokens are used strictly to submit job proposals (2–10 per bid; invitations are free). AI Credits power AI proposals, profile optimization, skill checks &amp; translations.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0 self-start sm:self-auto">
              {proposalTokensLow && (
                <button
                  type="button"
                  onClick={() => setTokenModalMode('proposal_tokens')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-white rounded-xl"
                >
                  <Coins className="w-3.5 h-3.5" />
                  <span>Top Up Proposal Tokens</span>
                </button>
              )}
              {aiCreditsLow && (
                <button
                  type="button"
                  onClick={() => setTokenModalMode('ai_credits')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#111111] dark:bg-white text-white dark:text-[#111111] rounded-xl"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  <span>Top Up AI Credits</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Freelancer of the Month Winner Banner */}
        {isFotmWinner && cms.freelancerOfTheMonth && (
          <div className="p-4 rounded-2xl bg-[#111111] text-white border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[var(--brand-accent)] flex items-center justify-center shrink-0">
                <Trophy className="w-5 h-5 text-white" />
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                  Afro-Lancers Freelancer of the Month &middot; {cms.freelancerOfTheMonth.monthLabel}
                </p>
                <p className="text-sm font-bold">
                  Congratulations! You were awarded +{cms.freelancerOfTheMonth.tokensAwarded} Tokens &amp; Featured Spotlight.
                </p>
                {cms.freelancerOfTheMonth.awardNote && (
                  <p className="text-xs text-neutral-300 mt-0.5">{cms.freelancerOfTheMonth.awardNote}</p>
                )}
              </div>
            </div>
            <Link
              to={`/profile/${firebaseUser.uid}`}
              className="px-4 py-2 text-xs font-semibold bg-white text-[#111111] rounded-xl shrink-0 self-start sm:self-auto"
            >
              View Spotlight Profile
            </Link>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2">
          {([
            { id: 'overview', label: 'Overview', icon: UserCheck },
            { id: 'profile', label: 'Profile & Portfolio', icon: Award },
            { id: 'jobs', label: 'Jobs & Proposals', icon: Briefcase },
            { id: 'orders', label: 'Service Orders', icon: Package },
            { id: 'projects', label: 'Projects', icon: FolderKanban },
            { id: 'messages', label: 'Messages', icon: MessageSquare },
            { id: 'finance', label: 'Invoices & Payouts', icon: Wallet },
          ] as const).map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => switchTab(t.id)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-xl border transition-colors ${
                  active
                    ? 'bg-[#111111] text-white border-[#111111]'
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
          <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs font-medium text-emerald-900 dark:text-emerald-200 flex items-center justify-between">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice('')} className="underline ml-4">Dismiss</button>
          </div>
        )}

        {safetyWarning && (
          <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-medium text-red-900 dark:text-red-200 flex items-start justify-between gap-3">
            <div className="flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[var(--brand-accent)]" />
              <span>{safetyWarning}</span>
            </div>
            <button type="button" onClick={() => setSafetyWarning('')} className="underline shrink-0">Dismiss</button>
          </div>
        )}

        {/* OVERVIEW TAB */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5">
                <p className="text-xs text-neutral-500 dark:text-neutral-400">Active &amp; Completed Projects</p>
                <p className="font-mono text-3xl font-bold text-[#111111] dark:text-white mt-2 tabular-nums">{myProjects.length}</p>
              </div>
              <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5">
                <p className="text-xs text-neutral-500 dark:text-neutral-400">Jobs Posted / Proposals Sent</p>
                <p className="font-mono text-3xl font-bold text-[#111111] dark:text-white mt-2 tabular-nums">
                  {myJobs.length} / {myProposals.length}
                </p>
              </div>
              <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5">
                <p className="text-xs text-neutral-500 dark:text-neutral-400">Service Orders</p>
                <p className="font-mono text-3xl font-bold text-[#111111] dark:text-white mt-2 tabular-nums">{myOrders.length}</p>
              </div>
              <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5">
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  {isFreelancerAccount ? 'Net Freelancer Earnings' : 'Verified Net Spend'}
                </p>
                <p className="font-mono text-3xl font-bold text-[var(--brand-accent)] mt-2 tabular-nums">
                  {formatMoney(overviewVolumeValue)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
                <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">Quick Marketplace Actions</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Link to="/jobs" className="p-4 rounded-xl border border-neutral-200 hover:border-[#111111] transition-colors">
                    <p className="font-display text-sm font-bold text-[#111111] dark:text-white">Browse or Post Jobs</p>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">Use AI Job Description or Proposal Writer.</p>
                  </Link>
                  <Link to="/services" className="p-4 rounded-xl border border-neutral-200 hover:border-[#111111] transition-colors">
                    <p className="font-display text-sm font-bold text-[#111111] dark:text-white">Explore or Publish Gigs</p>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">3-tier Basic, Standard &amp; Premium services.</p>
                  </Link>
                  <Link to="/ai-talent" className="p-4 rounded-xl border border-neutral-200 hover:border-[#111111] transition-colors">
                    <p className="font-display text-sm font-bold text-[#111111] dark:text-white">AI Talent Search</p>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">Match real specialists to project briefs.</p>
                  </Link>
                  <button
                    type="button"
                    onClick={() => switchTab('profile')}
                    className="text-left p-4 rounded-xl border border-neutral-200 hover:border-[#111111] transition-colors"
                  >
                    <p className="font-display text-sm font-bold text-[#111111] dark:text-white">Upgrade Public Profile</p>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">Currently {computedCompletion}% complete.</p>
                  </button>
                </div>
              </div>

              <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
                <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">Recent Projects</h2>
                {loadingData ? (
                  <div className="h-24 bg-[#F5F5F5] rounded-xl animate-pulse" />
                ) : myProjects.length === 0 ? (
                  <p className="text-sm text-neutral-500 dark:text-neutral-400">No active projects yet. Accept a proposal or apply to jobs to start a workspace.</p>
                ) : (
                  <div className="space-y-3">
                    {myProjects.slice(0, 4).map((p) => (
                      <Link
                        key={p.id}
                        to={`/projects/${p.id}`}
                        className="block p-3.5 rounded-xl border border-neutral-200 hover:border-[#111111] flex items-center justify-between gap-3"
                      >
                        <div>
                          <p className="font-display text-sm font-bold text-[#111111] dark:text-white">{p.title}</p>
                          <p className="text-xs text-neutral-500 dark:text-neutral-400 capitalize">
                            {p.status} &middot; {p.progressPercent ?? 0}% complete
                          </p>
                        </div>
                        <span className="font-mono text-xs font-bold text-[var(--brand-accent)] tabular-nums">
                          {formatMoney(p.budget, p.currency)}
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* PROFILE & PORTFOLIO TAB */}
        {activeTab === 'profile' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form onSubmit={handleSaveProfile} className="lg:col-span-7 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 dark:border-neutral-800 pb-4">
                <div>
                  <h2 className="font-display text-xl font-bold text-[#111111] dark:text-white">Public Profile &amp; Skills</h2>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">Completion: {computedCompletion}%</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setCheckoutPayload({
                        type: 'featured_listing',
                        referenceId: firebaseUser.uid,
                        title: 'Featured Talent Profile Spotlight (30 Days)',
                        subtotal: monetisation.featuredProfilePrice,
                        currency: 'USD',
                        metaNote: 'Pins your profile at the top of Find Freelancers.',
                      })
                    }
                    className="px-3 py-2 text-xs font-semibold border border-[var(--brand-accent)] text-[var(--brand-accent)] rounded-xl hover:bg-red-50 dark:hover:bg-red-950/30"
                  >
                    Promote Profile ({formatMoney(monetisation.featuredProfilePrice)})
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setCheckoutPayload({
                        type: 'portfolio_promotion',
                        referenceId: firebaseUser.uid,
                        title: 'Premium Portfolio Promotion (30 Days)',
                        subtotal: monetisation.portfolioPromotionPrice,
                        currency: 'USD',
                        metaNote: 'Highlights your portfolio showcase & improves talent discovery.',
                      })
                    }
                    className="px-3 py-2 text-xs font-semibold border border-neutral-300 dark:border-neutral-700 text-[#111111] dark:text-white rounded-xl hover:border-[#111111]"
                  >
                    Promote Portfolio ({formatMoney(monetisation.portfolioPromotionPrice)})
                  </button>
                  {!userAccount?.verified && (
                    <button
                      type="button"
                      onClick={() =>
                        setCheckoutPayload({
                          type: 'verification_service',
                          referenceId: firebaseUser.uid,
                          title: 'Premium Identity & Skills Verification',
                          subtotal: monetisation.premiumVerificationPrice,
                          currency: 'USD',
                          metaNote: 'Priority verification review for Trusted Verified Badge.',
                        })
                      }
                      className="px-3 py-2 text-xs font-semibold bg-[#111111] dark:bg-white text-white dark:text-[#111111] rounded-xl"
                    >
                      Get Verified ({formatMoney(monetisation.premiumVerificationPrice)})
                    </button>
                  )}
                </div>
              </div>

              {/* AI Profile Builder */}
              <div className="p-4 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800/70 border border-neutral-200 dark:border-neutral-700 space-y-2.5">
                <p className="text-xs font-semibold text-[#111111] dark:text-white flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-[var(--brand-accent)]" />
                  <span>AI Profile Builder &amp; Optimizer</span>
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={aiProfileNotes}
                    onChange={(e) => setAiProfileNotes(e.target.value)}
                    placeholder="Notes about your target clients, strengths, or achievements..."
                    className="flex-1 bg-white dark:bg-neutral-950 dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg"
                  />
                  <button
                    type="button"
                    disabled={aiProfileBusy}
                    onClick={handleAiProfileBuilder}
                    className="px-4 py-2 text-xs font-semibold bg-[#111111] text-white rounded-lg whitespace-nowrap disabled:opacity-50"
                  >
                    {aiProfileBusy ? 'Drafting...' : 'Optimize with AI'}
                  </button>
                </div>
                {aiProfileTips && (
                  <div className="text-xs text-neutral-600 dark:text-neutral-300 space-y-1 pt-1">
                    {aiProfileTips.missingInformation && aiProfileTips.missingInformation.length > 0 && (
                      <p>Missing checklist: {aiProfileTips.missingInformation.join(' · ')}</p>
                    )}
                    {aiProfileTips.seoTips && aiProfileTips.seoTips.length > 0 && (
                      <p>Search tips: {aiProfileTips.seoTips.join(' · ')}</p>
                    )}
                  </div>
                )}
              </div>

              {/* Profile Photo Upload */}
              <div className="flex flex-wrap items-center gap-4 p-4 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800/70 border border-neutral-200 dark:border-neutral-700">
                <div className="w-16 h-16 rounded-2xl overflow-hidden border border-neutral-200 dark:border-neutral-700 shrink-0 bg-white dark:bg-neutral-900">
                  <ResilientImage
                    src={avatarUrl || undefined}
                    alt={displayName || 'Profile avatar'}
                    fallbackLabel={(displayName || 'AF').slice(0, 2).toUpperCase()}
                  />
                </div>
                <div className="flex-1 min-w-[200px] space-y-1">
                  <p className="text-xs font-semibold text-[#111111] dark:text-white">Profile Photo</p>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    JPG, PNG, WEBP, or GIF up to 5 MB stored securely in Firebase Storage.
                  </p>
                </div>
                <FileUploadButton
                  kind="avatar"
                  label="Upload Photo"
                  onError={(msg) => setSafetyWarning(msg)}
                  onUploaded={async (res) => {
                    const cleanUrl = res.downloadUrl.slice(0, 500);
                    setAvatarUrl(cleanUrl);
                    setSafetyWarning('');
                    try {
                      await updateDoc(doc(db, 'users', firebaseUser.uid), {
                        avatarUrl: cleanUrl,
                        updatedAt: serverTimestamp(),
                      });
                      await updateDoc(doc(db, 'publicProfiles', firebaseUser.uid), {
                        avatarUrl: cleanUrl,
                        updatedAt: serverTimestamp(),
                      });
                      await refreshAccount();
                      setNotice('Profile photo uploaded and saved.');
                    } catch (err) {
                      handleFirestoreError(err, OperationType.UPDATE, `publicProfiles/${firebaseUser.uid}`);
                    }
                  }}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Display Name *</label>
                  <input type="text" required value={displayName} onChange={(e) => setDisplayName(e.target.value)} className="w-full px-3 py-2 text-sm border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Headline</label>
                  <input type="text" value={headline} onChange={(e) => setHeadline(e.target.value)} placeholder="Senior Full-Stack Engineer & UI Specialist" className="w-full px-3 py-2 text-sm border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Country</label>
                  <input type="text" required value={country} onChange={(e) => setCountry(e.target.value)} className="w-full px-3 py-2 text-sm border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">City</label>
                  <input type="text" value={city} onChange={(e) => setCity(e.target.value)} className="w-full px-3 py-2 text-sm border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Phone (Private)</label>
                  <input type="text" value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full px-3 py-2 text-sm border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Hourly Rate (USD)</label>
                  <input type="number" min="1" value={hourlyRate} onChange={(e) => setHourlyRate(Number(e.target.value))} className="w-full px-3 py-2 text-sm font-mono border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Experience (Years)</label>
                  <input type="number" min="0" value={experienceYears} onChange={(e) => setExperienceYears(Number(e.target.value))} className="w-full px-3 py-2 text-sm font-mono border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Availability &amp; Visibility</label>
                  <div className="grid grid-cols-2 gap-2">
                    <select value={availabilityStatus} onChange={(e) => setAvailabilityStatus(e.target.value as 'available' | 'busy' | 'unavailable')} className="px-2 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white">
                      <option value="available">Available</option>
                      <option value="busy">Busy</option>
                      <option value="unavailable">Unavailable</option>
                    </select>
                    <select value={profileStatus} onChange={(e) => setProfileStatus(e.target.value as 'published' | 'hidden' | 'draft')} className="px-2 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white">
                      <option value="published">Published</option>
                      <option value="hidden">Hidden</option>
                      <option value="draft">Draft</option>
                    </select>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">Executive Bio</label>
                <textarea rows={4} value={bio} onChange={(e) => setBio(e.target.value)} className="w-full p-3 text-sm border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Skills (comma-separated)</label>
                  <input type="text" value={skillsCsv} onChange={(e) => setSkillsCsv(e.target.value)} placeholder="React, TypeScript, Stripe, Figma" className="w-full px-3 py-2 text-sm border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Languages (comma-separated)</label>
                  <input type="text" value={languagesCsv} onChange={(e) => setLanguagesCsv(e.target.value)} className="w-full px-3 py-2 text-sm border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Education &amp; Certifications</label>
                  <input type="text" value={education} onChange={(e) => setEducation(e.target.value)} className="w-full px-3 py-2 text-sm border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Company Website / Industry</label>
                  <input type="text" value={companyWebsite} onChange={(e) => setCompanyWebsite(e.target.value)} placeholder="https://..." className="w-full px-3 py-2 text-sm border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                </div>
              </div>

              {liveProfileInspection.flagged && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-900 dark:text-red-200 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[var(--brand-accent)]" />
                  <span>{liveProfileInspection.warningMessage}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={savingProfile}
                className="w-full py-3 bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-white text-sm font-semibold rounded-xl transition-colors disabled:opacity-50"
              >
                {savingProfile ? 'Saving Profile...' : 'Save Profile & Portfolio'}
              </button>
            </form>

            {/* Right column: Portfolio Builder & AI Skill Assessments */}
            <div className="lg:col-span-5 space-y-6">
              <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
                <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">Portfolio Case Studies ({portfolioItems.length}/12)</h2>
                <div className="p-3.5 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800/70 space-y-2">
                  <input
                    type="text"
                    value={rawPortNotes}
                    onChange={(e) => setRawPortNotes(e.target.value)}
                    placeholder="Raw notes to convert into a portfolio case study..."
                    className="w-full bg-white dark:bg-neutral-950 dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg"
                  />
                  <button
                    type="button"
                    disabled={aiPortBusy}
                    onClick={handleGeneratePortfolioCaseStudy}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#111111] text-white rounded-lg"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                    <span>{aiPortBusy ? 'Generating...' : 'AI Portfolio Generator'}</span>
                  </button>
                </div>

                <div className="space-y-2">
                  <input type="text" value={portTitle} onChange={(e) => setPortTitle(e.target.value)} placeholder="Case study title" className="w-full px-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                  <textarea rows={2} value={portSummary} onChange={(e) => setPortSummary(e.target.value)} placeholder="Challenge, solution, deliverable..." className="w-full p-2.5 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                  {portImageUrl && (
                    <div className="relative aspect-[16/9] rounded-lg overflow-hidden border border-neutral-200 dark:border-neutral-700">
                      <ResilientImage src={portImageUrl} alt="Portfolio preview" />
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <input type="url" value={portUrl} onChange={(e) => setPortUrl(e.target.value)} placeholder="Live URL or uploaded file link" className="flex-1 min-w-[160px] px-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                    <FileUploadButton
                      kind="portfolio"
                      label="Upload Media"
                      onError={(msg) => setSafetyWarning(msg)}
                      onUploaded={(res) => {
                        setSafetyWarning('');
                        if (res.contentType.startsWith('image/')) {
                          setPortImageUrl(res.downloadUrl);
                          setNotice('Portfolio image uploaded. Click Add and Save Profile to publish.');
                        } else {
                          setPortUrl(res.downloadUrl);
                          setNotice(`Uploaded "${res.fileName}" to portfolio link.`);
                        }
                      }}
                    />
                    <button type="button" onClick={handleAddPortfolioItem} className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold bg-[var(--brand-accent)] text-white rounded-lg">
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-2 pt-2">
                  {portfolioItems.map((item) => (
                    <div key={item.id} className="p-3 rounded-xl border border-neutral-200 flex items-start justify-between gap-2 text-xs">
                      <div>
                        <p className="font-bold text-[#111111] dark:text-white">{item.title}</p>
                        <p className="text-neutral-600 dark:text-neutral-300 mt-0.5 line-clamp-2">{item.summary}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPortfolioItems((prev) => prev.filter((x) => x.id !== item.id))}
                        className="text-neutral-400 hover:text-[var(--brand-accent)]"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* AI Skill Assessment */}
              <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">AI Skill Check</h2>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">Interactive platform readiness check (not a formal credential).</p>
                </div>
                <div className="flex gap-2">
                  <input type="text" value={assessSkill} onChange={(e) => setAssessSkill(e.target.value)} className="flex-1 px-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                  <select value={assessLevel} onChange={(e) => setAssessLevel(e.target.value as 'entry' | 'intermediate' | 'expert')} className="px-2 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white">
                    <option value="entry">Entry</option>
                    <option value="intermediate">Intermediate</option>
                    <option value="expert">Expert</option>
                  </select>
                  <button type="button" disabled={assessBusy} onClick={handleStartAssessment} className="px-3 py-2 text-xs font-semibold bg-[#111111] text-white rounded-lg">
                    {assessBusy ? '...' : 'Start'}
                  </button>
                </div>

                {assessQuiz && (
                  <div className="space-y-3 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                    {assessQuiz.questions.map((q, idx) => (
                      <div key={q.id} className="space-y-1.5 text-xs">
                        <p className="font-semibold text-[#111111] dark:text-white">{idx + 1}. {q.question}</p>
                        <div className="space-y-1">
                          {q.options.map((opt, optIdx) => (
                            <label key={optIdx} className="flex items-center gap-2 cursor-pointer text-neutral-700">
                              <input
                                type="radio"
                                name={`q_${q.id}`}
                                checked={assessAnswers[q.id] === optIdx}
                                onChange={() => setAssessAnswers((prev) => ({ ...prev, [q.id]: optIdx }))}
                                className="accent-[var(--brand-accent)]"
                              />
                              <span>{opt}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    ))}
                    <button type="button" disabled={assessBusy} onClick={handleGradeAssessment} className="w-full py-2.5 bg-[var(--brand-accent)] text-white text-xs font-semibold rounded-xl">
                      {assessBusy ? 'Grading...' : 'Submit Answers'}
                    </button>
                  </div>
                )}

                {assessResult && (
                  <div className="p-3.5 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800/70 border border-neutral-200 dark:border-neutral-700 text-xs space-y-1">
                    <p className="font-bold text-[#111111] dark:text-white">
                      Score: {assessResult.scorePercent}% &middot; {assessResult.badgeLabel}
                    </p>
                    <p className="text-neutral-700">{assessResult.feedback}</p>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">{assessResult.disclaimer}</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* JOBS & PROPOSALS TAB */}
        {activeTab === 'jobs' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">Jobs Posted by You ({myJobs.length})</h2>
                <Link to="/jobs" className="text-xs font-semibold text-[var(--brand-accent)] hover:underline">+ Post New Job</Link>
              </div>
              {myJobs.length === 0 ? (
                <p className="text-sm text-neutral-500 dark:text-neutral-400">You have not posted any jobs yet.</p>
              ) : (
                <div className="space-y-3">
                  {myJobs.map((job) => (
                    <div key={job.id} className="p-4 rounded-xl border border-neutral-200 bg-[#F5F5F5] dark:border-neutral-700 dark:bg-neutral-800/70 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <Link to={`/jobs/${job.id}`} className="font-display text-sm font-bold text-[#111111] dark:text-white hover:text-[var(--brand-accent)]">
                          {job.title}
                        </Link>
                        <span className="text-xs font-mono font-bold capitalize">{job.status}</span>
                      </div>
                      <p className="text-xs text-neutral-600 dark:text-neutral-300 font-mono">
                        {formatMoney(job.budgetMin, job.currency)} &ndash; {formatMoney(job.budgetMax, job.currency)}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Link to={`/jobs/${job.id}`} className="px-3 py-1 text-xs font-semibold bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 dark:text-white rounded-lg">
                          Manage Proposals
                        </Link>
                        {job.status !== 'completed' && (
                          <button
                            type="button"
                            onClick={() => openEditJobModal(job)}
                            className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 dark:text-white rounded-lg"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                        )}
                        {job.status === 'published' ? (
                          <button type="button" onClick={() => handleJobStatusChange(job, 'paused')} className="px-3 py-1 text-xs font-semibold bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 dark:text-white rounded-lg">
                            Pause
                          </button>
                        ) : job.status !== 'closed' && job.status !== 'completed' ? (
                          <button type="button" onClick={() => handleJobStatusChange(job, 'published')} className="px-3 py-1 text-xs font-semibold bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 dark:text-white rounded-lg">
                            Publish
                          </button>
                        ) : null}
                        {job.status !== 'closed' && job.status !== 'completed' && (
                          <button type="button" onClick={() => handleJobStatusChange(job, 'closed')} className="px-3 py-1 text-xs font-semibold border border-red-300 dark:border-red-900 text-red-700 dark:text-red-300 rounded-lg">
                            Close Job (Refund Tokens)
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setCheckoutPayload({
                              type: 'featured_listing',
                              referenceId: job.id,
                              title: `Feature Job: ${job.title}`,
                              subtotal: monetisation.featuredJobPrice,
                              currency: 'USD',
                            })
                          }
                          className="px-3 py-1 text-xs font-semibold bg-[#111111] text-white rounded-lg"
                        >
                          Promote ({formatMoney(monetisation.featuredJobPrice)})
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {shortlisted.length > 0 && (
                <div className="pt-4 mt-4 border-t border-neutral-200 dark:border-neutral-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-bold text-[#111111] dark:text-white inline-flex items-center gap-1.5">
                      <Bookmark className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                      <span>Shortlisted Freelancers ({shortlisted.length})</span>
                    </h3>
                    <Link to="/freelancers" className="text-xs font-semibold text-[var(--brand-accent)] hover:underline">
                      Browse More
                    </Link>
                  </div>
                  <div className="space-y-2">
                    {shortlisted.map((f) => (
                      <div key={f.uid} className="p-3 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-[#F5F5F5] dark:bg-neutral-800/70 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <Link to={`/profile/${f.uid}`} className="font-bold text-[#111111] dark:text-white hover:text-[var(--brand-accent)] truncate block">
                            {f.displayName}
                          </Link>
                          <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                            {f.headline || 'Specialist'} &middot; {f.country || 'Remote'}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <Link to={`/profile/${f.uid}`} className="px-2.5 py-1 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg font-semibold">
                            View / Invite
                          </Link>
                          <button
                            type="button"
                            onClick={() => {
                              const res = toggleShortlistedFreelancer(firebaseUser.uid, f);
                              setShortlisted(res.list);
                            }}
                            className="p-1 text-neutral-400 hover:text-[var(--brand-accent)]"
                            aria-label="Remove shortlisted freelancer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">Submitted Proposals ({myProposals.length})</h2>
                <Link to="/jobs" className="text-xs font-semibold text-[var(--brand-accent)] hover:underline">Browse Open Jobs</Link>
              </div>
              {myProposals.length === 0 ? (
                <p className="text-sm text-neutral-500 dark:text-neutral-400">You have not submitted proposals yet.</p>
              ) : (
                <div className="space-y-3">
                  {myProposals.map((p) => (
                    <div key={p.id} className="p-4 rounded-xl border border-neutral-200 bg-[#F5F5F5] dark:border-neutral-700 dark:bg-neutral-800/70 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <Link to={`/jobs/${p.jobId}`} className="font-display text-sm font-bold text-[#111111] dark:text-white hover:text-[var(--brand-accent)]">
                          {p.jobTitle || 'Job Proposal'}
                        </Link>
                        <span className="text-xs font-semibold uppercase text-[var(--brand-accent)]">{p.status}</span>
                      </div>
                      <p className="text-xs font-mono text-neutral-600 dark:text-neutral-300 tabular-nums">
                        {formatMoney(p.proposedAmount, p.currency)} &middot; {p.deliveryDays}d delivery
                      </p>
                      {(p.status === 'submitted' || p.status === 'viewed') && (
                        <button
                          type="button"
                          onClick={() => handleWithdrawProposal(p)}
                          className="px-3 py-1 text-xs font-semibold border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 dark:text-white rounded-lg hover:border-[#111111]"
                        >
                          Withdraw Proposal
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* SERVICE ORDERS TAB */}
        {activeTab === 'orders' && (
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
            <h2 className="font-display text-xl font-bold text-[#111111] dark:text-white">Service Package Orders ({myOrders.length})</h2>
            {myOrders.length === 0 ? (
              <p className="text-sm text-neutral-500 dark:text-neutral-400">No service orders yet. Visit Explore Services to browse or publish packages.</p>
            ) : (
              <div className="space-y-4">
                {myOrders.map((ord) => {
                  const isSeller = ord.sellerId === firebaseUser.uid;
                  return (
                    <div key={ord.id} className="p-5 rounded-xl border border-neutral-200 bg-[#F5F5F5] dark:border-neutral-700 dark:bg-neutral-800/70 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <p className="text-xs text-neutral-500 dark:text-neutral-400">
                            {isSeller ? `Seller Order · Buyer: ${ord.buyerName}` : `Buyer Order · Seller: ${ord.sellerName}`}
                            {' '}&middot; {ord.packageTier} Tier
                          </p>
                          <h3 className="font-display text-base font-bold text-[#111111] dark:text-white">{ord.serviceTitle || ord.serviceId}</h3>
                        </div>
                        <div className="text-right">
                          <p className="font-mono font-bold text-[#111111] dark:text-white tabular-nums">{formatMoney(ord.amount, ord.currency)}</p>
                          <p className="text-xs font-semibold uppercase text-[var(--brand-accent)]">{ord.status.replace('_', ' ')}</p>
                        </div>
                      </div>

                      {ord.requirements && <p className="text-xs text-neutral-700 dark:text-neutral-300 bg-white dark:bg-neutral-900 p-3 rounded-lg">Brief: {ord.requirements}</p>}
                      {ord.deliverableNote && (
                        <div className="text-xs bg-white dark:bg-neutral-900 p-3 rounded-lg border border-neutral-200 dark:border-neutral-700 space-y-1">
                          <p className="font-semibold text-[#111111] dark:text-white">Deliverable Note: {ord.deliverableNote}</p>
                          {(() => {
                            const safeDelivUrl = safeHttpUrl(ord.deliverableUrl);
                            if (!safeDelivUrl) return null;
                            return (
                              <a href={safeDelivUrl} target="_blank" rel="noopener noreferrer" className="text-[var(--brand-accent)] font-semibold inline-flex items-center gap-1">
                                <span>Open Deliverable</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            );
                          })()}
                        </div>
                      )}

                      {isSeller && (ord.status === 'in_progress' || ord.status === 'revision_requested') && (
                        <div className="flex flex-wrap gap-2">
                          <input
                            type="text"
                            placeholder="Delivery summary..."
                            value={orderDeliveryNote[ord.id] || ''}
                            onChange={(e) => setOrderDeliveryNote((p) => ({ ...p, [ord.id]: e.target.value }))}
                            className="flex-1 min-w-[160px] bg-white dark:bg-neutral-950 dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg"
                          />
                          <input
                            type="url"
                            placeholder="Deliverable link or upload file..."
                            value={orderDeliveryUrl[ord.id] || ''}
                            onChange={(e) => setOrderDeliveryUrl((p) => ({ ...p, [ord.id]: e.target.value }))}
                            className="flex-1 min-w-[160px] px-3 py-2 text-xs bg-white dark:bg-neutral-950 dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg"
                          />
                          <FileUploadButton
                            kind="deliverable"
                            label="Upload File"
                            onError={(msg) => setSafetyWarning(msg)}
                            onUploaded={(res) => {
                              setSafetyWarning('');
                              setOrderDeliveryUrl((p) => ({ ...p, [ord.id]: res.downloadUrl }));
                              if (!orderDeliveryNote[ord.id]) {
                                setOrderDeliveryNote((p) => ({ ...p, [ord.id]: `Delivered file: ${res.fileName}` }));
                              }
                              setNotice(`Uploaded "${res.fileName}" (${(res.size / 1024).toFixed(0)} KB). Click Deliver Order to submit.`);
                            }}
                          />
                          <button type="button" onClick={() => handleSellerDeliverOrder(ord)} className="px-4 py-2 text-xs font-semibold bg-[#111111] text-white rounded-lg">
                            Deliver Order
                          </button>
                        </div>
                      )}

                      {!isSeller && ord.status === 'awaiting_payment' && (
                        <button
                          type="button"
                          onClick={() =>
                            setCheckoutPayload({
                              type: 'service_order',
                              referenceId: ord.id,
                              title: `${ord.serviceTitle || 'Service'} (${ord.packageTier})`,
                              subtotal: ord.amount,
                              currency: ord.currency,
                              counterpartyId: ord.sellerId,
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[var(--brand-accent)] text-white rounded-lg"
                        >
                          <CreditCard className="w-3.5 h-3.5" />
                          <span>Complete Checkout</span>
                        </button>
                      )}

                      {!isSeller && ord.status === 'delivered' && (
                        <div className="flex flex-wrap gap-2">
                          <button type="button" onClick={() => handleBuyerOrderAction(ord, 'completed')} className="px-4 py-2 text-xs font-semibold bg-emerald-600 text-white rounded-lg">
                            Approve &amp; Complete
                          </button>
                          <input
                            type="text"
                            placeholder="Revision request..."
                            value={orderRevisionNote[ord.id] || ''}
                            onChange={(e) => setOrderRevisionNote((p) => ({ ...p, [ord.id]: e.target.value }))}
                            className="bg-white dark:bg-neutral-950 dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg"
                          />
                          <button type="button" onClick={() => handleBuyerOrderAction(ord, 'revision_requested')} className="px-4 py-2 text-xs font-semibold bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 dark:text-white rounded-lg">
                            Request Revision
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* PROJECTS TAB */}
        {activeTab === 'projects' && (
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
            <h2 className="font-display text-xl font-bold text-[#111111] dark:text-white">Project Workspaces ({myProjects.length})</h2>
            {myProjects.length === 0 ? (
              <p className="text-sm text-neutral-500 dark:text-neutral-400">No project workspaces yet.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {myProjects.map((p) => (
                  <Link
                    key={p.id}
                    to={`/projects/${p.id}`}
                    className="p-5 rounded-xl border border-neutral-200 hover:border-[#111111] bg-[#F5F5F5] dark:border-neutral-700 dark:hover:border-white/50 dark:bg-neutral-800/70 space-y-2 transition-colors"
                  >
                    <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
                      <span className="uppercase font-semibold text-[var(--brand-accent)]">{p.status}</span>
                      <span className="font-mono font-bold text-[#111111] dark:text-white tabular-nums">{p.progressPercent ?? 0}%</span>
                    </div>
                    <h3 className="font-display text-base font-bold text-[#111111] dark:text-white">{p.title}</h3>
                    <p className="text-xs text-neutral-600 dark:text-neutral-300">
                      Client: {p.clientName} &middot; Specialist: {p.freelancerName}
                    </p>
                    <p className="font-mono text-sm font-bold text-[#111111] dark:text-white tabular-nums pt-1">
                      {formatMoney(p.budget, p.currency)}
                    </p>
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}

        {/* MESSAGES TAB */}
        {activeTab === 'messages' && (
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[540px]">
            {/* Conversation Sidebar */}
            <div className="lg:col-span-4 border-r border-neutral-200 bg-[#F5F5F5] dark:border-neutral-700 dark:bg-neutral-800/70 p-4 space-y-3">
              <h2 className="font-display text-base font-bold text-[#111111] dark:text-white">Conversations</h2>
              {conversations.length === 0 ? (
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  No active conversations yet. Visit any freelancer profile or project workspace to start a thread.
                </p>
              ) : (
                <div className="space-y-2">
                  {conversations.map((c) => {
                    const otherName =
                      c.participantA === firebaseUser.uid ? c.participantBName || 'Member' : c.participantAName || 'Member';
                    const isSelected = activeConvId === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setActiveConvId(c.id)}
                        className={`w-full text-left p-3 rounded-xl border transition-colors ${
                          isSelected ? 'bg-[#111111] text-white border-[#111111]' : 'bg-white dark:bg-neutral-900 text-[#111111] dark:text-white border-neutral-200 dark:border-neutral-700'
                        }`}
                      >
                        <p className="text-xs font-bold">{otherName}</p>
                        <p className={`text-[11px] mt-0.5 line-clamp-1 ${isSelected ? 'text-neutral-300' : 'text-neutral-500 dark:text-neutral-400'}`}>
                          {c.lastMessage || 'Start messaging'}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Active Chat Thread */}
            <div className="lg:col-span-8 flex flex-col">
              {!activeConv ? (
                <div className="flex-1 flex items-center justify-center p-8 text-sm text-neutral-500 dark:text-neutral-400">
                  Select a conversation to view messages and translate across languages.
                </div>
              ) : (
                <>
                    <div className="p-4 border-b border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-display text-sm font-bold text-[#111111] dark:text-white">
                        {activeConv.participantA === firebaseUser.uid
                          ? activeConv.participantBName
                          : activeConv.participantAName}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        {activeConv.projectId && (
                          <Link to={`/projects/${activeConv.projectId}`} className="text-xs text-[var(--brand-accent)] hover:underline">
                            Open linked project workspace
                          </Link>
                        )}
                        {activeConv.reported && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 px-2 py-0.5 rounded">
                            <ShieldAlert className="w-3 h-3" />
                            <span>Flagged for off-platform contact review</span>
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        aria-label="Target translation language"
                        value={targetLang}
                        onChange={(e) => setTargetLang(e.target.value)}
                        className="px-2 py-1.5 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                      >
                        {['French', 'English', 'Portuguese', 'Swahili', 'Spanish', 'Arabic'].map((l) => (
                          <option key={l} value={l}>Translate: {l}</option>
                        ))}
                      </select>
                      <a
                        href={`https://${videoDomain}/afrolancers-${activeConv.id.replace(/[^a-zA-Z0-9]/g, '')}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold border border-neutral-200 dark:border-neutral-700 rounded-lg hover:bg-[#F5F5F5] dark:hover:bg-neutral-800 text-[#111111] dark:text-white"
                      >
                        <Video className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                        <span>Video Meet</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => handleReportConversation(activeConv.id)}
                        className="p-1.5 text-neutral-400 hover:text-[var(--brand-accent)]"
                        title="Report conversation"
                      >
                        <Flag className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 p-4 space-y-3 overflow-y-auto max-h-[380px] bg-[#F5F5F5]/50 dark:bg-neutral-950/60">
                    {messages.map((m) => {
                      const mine = m.senderId === firebaseUser.uid;
                      return (
                        <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                          <div
                            className={`max-w-[80%] rounded-2xl p-3.5 text-xs space-y-1.5 ${
                              mine ? 'bg-[#111111] text-white' : 'bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-[#111111] dark:text-white'
                            }`}
                          >
                            <p className="font-semibold opacity-75">{m.senderName || 'Member'}</p>
                            <p className="text-sm leading-relaxed whitespace-pre-line">{m.body}</p>
                            {(() => {
                              const safeAttachUrl = safeHttpUrl(m.attachmentUrl);
                              if (!safeAttachUrl) return null;
                              return (
                                <a
                                  href={safeAttachUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 underline text-[var(--brand-accent)]"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  <span>{m.attachmentName || 'Attachment'}</span>
                                </a>
                              );
                            })()}
                            {translations[m.id] && (
                              <p className="pt-2 mt-2 border-t border-white/15 text-xs opacity-90 italic">
                                {translations[m.id]}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={translatingId === m.id}
                            onClick={() => handleTranslateMessage(m)}
                            className="inline-flex items-center gap-1 text-[11px] text-neutral-500 dark:text-neutral-400 hover:text-[#111111] dark:text-white mt-1 px-1"
                          >
                            <Languages className="w-3 h-3" />
                            <span>{translatingId === m.id ? 'Translating...' : `Translate to ${targetLang}`}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  <form onSubmit={handleSendMessage} className="p-4 border-t border-neutral-200 dark:border-neutral-800 space-y-2 bg-white dark:bg-neutral-900">
                    {liveMessageInspection.flagged && (
                      <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-900 dark:text-red-200 flex items-start gap-2">
                        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[var(--brand-accent)]" />
                        <span>{liveMessageInspection.warningMessage}</span>
                      </div>
                    )}
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400 flex items-center gap-1">
                      <Shield className="w-3 h-3 text-[var(--brand-accent)]" />
                      <span>Keep all communication and payments on Afro-Lancers.com. Sharing phone numbers or email addresses is flagged and blocked.</span>
                    </p>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        required
                        value={msgText}
                        onChange={(e) => setMsgText(e.target.value)}
                        placeholder="Write your message..."
                        className="flex-1 px-3 py-2 text-sm border border-neutral-200 dark:border-neutral-700 rounded-xl bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                      />
                      <button type="submit" disabled={sendingMsg} className="px-4 py-2 bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 disabled:opacity-50">
                        <Send className="w-3.5 h-3.5" />
                        <span>{sendingMsg ? 'Sending...' : 'Send'}</span>
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2 items-center">
                      <input type="text" value={attachName} onChange={(e) => setAttachName(e.target.value)} placeholder="Attachment label" className="flex-1 min-w-[130px] px-2.5 py-1.5 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                      <input type="url" value={attachUrl} onChange={(e) => setAttachUrl(e.target.value)} placeholder="Attachment URL or upload" className="flex-1 min-w-[150px] px-2.5 py-1.5 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                      <FileUploadButton
                        kind="attachment"
                        label="Attach File"
                        onError={(msg) => setSafetyWarning(msg)}
                        onUploaded={(res) => {
                          setSafetyWarning('');
                          setAttachName(res.fileName.slice(0, 160));
                          setAttachUrl(res.downloadUrl);
                          setNotice(`Attached "${res.fileName}". Send your message to share it.`);
                        }}
                      />
                    </div>
                  </form>
                </>
              )}
            </div>
          </div>
        )}

        {/* FINANCE, INVOICES, WITHDRAWALS & SECURITY TAB */}
        {activeTab === 'finance' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-xl font-bold text-[#111111] dark:text-white">Transactions &amp; PDF Invoices</h2>
                {transactions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => exportTransactionsCsv(transactions)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-neutral-200 rounded-lg hover:bg-[#F5F5F5]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export CSV</span>
                  </button>
                )}
              </div>

              {transactions.length === 0 ? (
                <p className="text-sm text-neutral-500 dark:text-neutral-400">No payment ledger transactions recorded yet.</p>
              ) : (
                <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {transactions.map((tx) => (
                    <div key={tx.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div>
                        <p className="font-mono font-bold text-[#111111] dark:text-white">{tx.invoiceNumber} &middot; {tx.type.replace('_', ' ')}</p>
                        <p className="text-neutral-500 dark:text-neutral-400 uppercase">
                          {tx.provider} &middot; <span className="font-semibold text-[#111111] dark:text-white">{tx.status}</span>
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-sm font-bold tabular-nums">{formatMoney(tx.amount, tx.currency)}</span>
                        <button
                          type="button"
                          onClick={() =>
                            downloadInvoicePdf(tx, userAccount?.fullName || 'Member', userAccount?.email || '')
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-neutral-200 rounded-lg hover:border-[#111111]"
                        >
                          <Download className="w-3 h-3" />
                          <span>PDF</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Proposal Tokens & AI Credits Ledger */}
              <div className="pt-6 mt-6 border-t border-neutral-200 dark:border-neutral-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-lg font-bold text-[#111111] dark:text-white">
                      Proposal Tokens &amp; AI Credit History
                    </h3>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      Proposal Tokens: <strong className="font-mono">{proposalTokenBalance}</strong> &middot; AI Credits:{' '}
                      <strong className="font-mono">{aiCreditBalance}</strong>
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setTokenModalMode('proposal_tokens')}
                      className="px-2.5 py-1.5 text-[11px] font-semibold bg-[#111111] dark:bg-white text-white dark:text-[#111111] rounded-lg"
                    >
                      + Proposal Tokens
                    </button>
                    <button
                      type="button"
                      onClick={() => setTokenModalMode('ai_credits')}
                      className="px-2.5 py-1.5 text-[11px] font-semibold border border-[var(--brand-accent)] text-[var(--brand-accent)] rounded-lg"
                    >
                      + AI Credits
                    </button>
                  </div>
                </div>
                {tokenTransactions.length === 0 ? (
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">No credit movements logged yet.</p>
                ) : (
                  <div className="divide-y divide-neutral-100 dark:divide-neutral-800 max-h-80 overflow-y-auto">
                    {tokenTransactions.map((ttx) => (
                      <div key={ttx.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div>
                          <p className="font-semibold text-[#111111] dark:text-white">
                            {ttx.creditType === 'proposal_tokens' ? 'Proposal Tokens' : 'AI Credits'} &middot;{' '}
                            <span className="capitalize">{ttx.action.replace('_', ' ')}</span>
                          </p>
                          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">{ttx.note}</p>
                        </div>
                        <div className="text-right font-mono shrink-0">
                          <p className={`font-bold ${ttx.delta >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-[var(--brand-accent)]'}`}>
                            {ttx.delta >= 0 ? `+${ttx.delta}` : ttx.delta}
                          </p>
                          <p className="text-[10px] text-neutral-500 dark:text-neutral-400">Bal: {ttx.balanceAfter}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-5 space-y-6">
              {/* Withdrawal Requests */}
              <form onSubmit={handleRequestWithdrawal} className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3">
                <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">Request Payout Withdrawal</h2>
                <div className="grid grid-cols-3 gap-2 p-3 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800/70 text-[11px]">
                  <div>
                    <p className="text-neutral-500 dark:text-neutral-400">Available</p>
                    <p className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {formatMoney(walletSummary.availableBalance, 'USD')}
                    </p>
                  </div>
                  <div>
                    <p className="text-neutral-500 dark:text-neutral-400">Pending</p>
                    <p className="font-mono font-bold text-[#111111] dark:text-white tabular-nums">
                      {formatMoney(walletSummary.pendingWithdrawals, 'USD')}
                    </p>
                  </div>
                  <div>
                    <p className="text-neutral-500 dark:text-neutral-400">Paid Out</p>
                    <p className="font-mono font-bold text-[#111111] dark:text-white tabular-nums">
                      {formatMoney(walletSummary.paidWithdrawals, 'USD')}
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs text-neutral-600 dark:text-neutral-300 mb-1">Amount (USD)</label>
                    <input
                      type="number"
                      min="5"
                      step="0.01"
                      max={walletSummary.availableBalance > 0 ? walletSummary.availableBalance : undefined}
                      required
                      value={wdAmount}
                      onChange={(e) => setWdAmount(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm font-mono border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-neutral-600 dark:text-neutral-300 mb-1">Payout Method</label>
                    <input type="text" required value={wdMethod} onChange={(e) => setWdMethod(e.target.value)} className="w-full px-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white" />
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {['Paystack Transfer', 'Flutterwave Payout', 'Paynow / EcoCash', 'Pesepay', 'DPO / Mobile Money', 'Pesapal', 'Bank Transfer / Wise', 'Payoneer', 'Airwallex Global', 'PayPal', 'SEPA (Europe)', 'UPI / Razorpay (India)'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setWdMethod(preset)}
                      className={`px-2 py-1 text-[11px] font-semibold rounded border transition-colors ${
                        wdMethod === preset
                          ? 'border-[var(--brand-accent)] bg-[var(--brand-accent-soft)] text-[var(--brand-accent)]'
                          : 'border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 hover:border-neutral-400'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  required
                  minLength={6}
                  maxLength={300}
                  value={wdDetails}
                  onChange={(e) => setWdDetails(e.target.value)}
                  placeholder="Account identifier / IBAN / mobile wallet note..."
                  className="w-full px-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                />
                <button
                  type="submit"
                  disabled={withdrawing || walletSummary.availableBalance < 5}
                  className="w-full py-2.5 bg-[#111111] text-white text-xs font-semibold rounded-xl disabled:opacity-50"
                >
                  {withdrawing
                    ? 'Submitting...'
                    : walletSummary.availableBalance < 5
                    ? 'Minimum $5.00 Available Balance Required'
                    : 'Submit Withdrawal Request'}
                </button>
                {withdrawals.length > 0 && (
                  <div className="pt-2 space-y-1.5">
                    {withdrawals.slice(0, 4).map((w) => (
                      <div key={w.id} className="flex justify-between text-xs p-2 bg-[#F5F5F5] dark:bg-neutral-800 rounded-lg">
                        <span className="font-mono font-semibold">{formatMoney(w.amount, w.currency)}</span>
                        <span className="capitalize font-semibold">{w.status}</span>
                      </div>
                    ))}
                  </div>
                )}
              </form>

              {/* Privacy & Security */}
              <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
                <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white flex items-center gap-2">
                  <Shield className="w-4 h-4 text-[var(--brand-accent)]" />
                  <span>Account Security &amp; Data</span>
                </h2>
                <div className="flex items-center justify-between text-xs">
                  <div>
                    <p className="font-semibold text-[#111111] dark:text-white">2FA Verification Preference</p>
                    <p className="text-neutral-500 dark:text-neutral-400">Enforce stricter account sign-in checks</p>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleTwoFactor}
                    className={`px-3 py-1.5 rounded-lg font-semibold ${
                      twoFactorEnabled ? 'bg-emerald-600 text-white' : 'bg-[#F5F5F5] text-[#111111] dark:text-white'
                    }`}
                  >
                    {twoFactorEnabled ? 'Enabled' : 'Enable 2FA'}
                  </button>
                </div>
                <div className="pt-3 border-t border-neutral-100 dark:border-neutral-800 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleExportPersonalData}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-neutral-300 rounded-lg hover:bg-[#F5F5F5]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export Account Data (JSON)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteAccount}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[var(--brand-accent)] border border-red-200 rounded-lg hover:bg-red-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Delete Account Record</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {editingJob && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveJobEdit}
            className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800 pb-3">
              <h2 className="font-display text-xl font-bold text-[#111111] dark:text-white">Edit Job Posting</h2>
              <button type="button" onClick={() => setEditingJob(null)} className="p-1.5 rounded-lg hover:bg-[#F5F5F5] dark:hover:bg-neutral-800">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Title</label>
              <input
                type="text"
                required
                value={editJobTitle}
                onChange={(e) => setEditJobTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Job Type</label>
                <select
                  value={editJobType}
                  onChange={(e) => setEditJobType(e.target.value as 'fixed' | 'hourly' | 'contract')}
                  className="w-full px-3 py-2 text-sm border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                >
                  <option value="fixed">Fixed Price</option>
                  <option value="hourly">Hourly</option>
                  <option value="contract">Contract</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Location</label>
                <select
                  value={editLocationType}
                  onChange={(e) => setEditLocationType(e.target.value as 'remote' | 'onsite' | 'hybrid')}
                  className="w-full px-3 py-2 text-sm border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                >
                  <option value="remote">Remote</option>
                  <option value="hybrid">Hybrid</option>
                  <option value="onsite">On-site</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Min Budget (USD)</label>
                <input
                  type="number"
                  min="0"
                  value={editBudgetMin}
                  onChange={(e) => setEditBudgetMin(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Max Budget (USD)</label>
                <input
                  type="number"
                  min="0"
                  value={editBudgetMax}
                  onChange={(e) => setEditBudgetMax(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Description</label>
              <textarea
                rows={4}
                required
                value={editJobDesc}
                onChange={(e) => setEditJobDesc(e.target.value)}
                className="w-full p-3 text-sm bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingJob(null)} className="px-4 py-2 text-xs font-semibold border border-neutral-300 dark:border-neutral-700 rounded-xl">
                Cancel
              </button>
              <button type="submit" disabled={savingJobEdit} className="px-4 py-2 text-xs font-semibold bg-[var(--brand-accent)] text-white rounded-xl disabled:opacity-50">
                {savingJobEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {tokenModalMode && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-4 border-b border-neutral-100 dark:border-neutral-800 pb-3">
              <div>
                <p className="text-xs font-semibold text-[var(--brand-accent)]">
                  {tokenModalMode === 'proposal_tokens'
                    ? `Proposal Tokens Balance: ${proposalTokenBalance}`
                    : `AI Credits Balance: ${aiCreditBalance}`}
                </p>
                <h2 className="font-display text-xl font-bold text-[#111111] dark:text-white mt-0.5">
                  {tokenModalMode === 'proposal_tokens' ? 'Buy Proposal Tokens' : 'Buy AI Credit Packages'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setTokenModalMode(null)}
                aria-label="Close top-up modal"
                className="p-1.5 rounded-lg hover:bg-[#F5F5F5] dark:hover:bg-neutral-800 text-[#111111] dark:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex gap-1 p-1 bg-[#F5F5F5] dark:bg-neutral-950 rounded-xl border border-neutral-200 dark:border-neutral-800">
              <button
                type="button"
                onClick={() => setTokenModalMode('proposal_tokens')}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-lg ${
                  tokenModalMode === 'proposal_tokens'
                    ? 'bg-[#111111] dark:bg-white text-white dark:text-[#111111]'
                    : 'text-neutral-600 dark:text-neutral-300'
                }`}
              >
                Proposal Tokens (Jobs)
              </button>
              <button
                type="button"
                onClick={() => setTokenModalMode('ai_credits')}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-lg ${
                  tokenModalMode === 'ai_credits'
                    ? 'bg-[#111111] dark:bg-white text-white dark:text-[#111111]'
                    : 'text-neutral-600 dark:text-neutral-300'
                }`}
              >
                AI Credits (AI Tools)
              </button>
            </div>
            <p className="text-xs text-neutral-600 dark:text-neutral-300">
              {tokenModalMode === 'proposal_tokens'
                ? 'Proposal Tokens are used strictly to apply for jobs (2–10 tokens per job). Client invitations are free, and cancelled jobs refund tokens.'
                : 'AI Credits are separate from Proposal Tokens and unlock AI Proposal Writer, Profile Optimizer, Skill Assessments, and Translations.'}
            </p>
            <div className="grid grid-cols-2 gap-3">
              {tokenModalMode === 'proposal_tokens'
                ? proposalTokenPacks.map((pack) => (
                    <button
                      key={pack.id}
                      type="button"
                      onClick={() => openProposalTokenTopUp(pack.tokens, pack.price, pack.label)}
                      className="p-3.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-[#F5F5F5] dark:bg-neutral-800/70 hover:border-[var(--brand-accent)] text-left transition-colors"
                    >
                      <p className="text-[10px] font-semibold uppercase text-neutral-500 dark:text-neutral-400">{pack.label}</p>
                      <p className="font-mono text-lg font-bold text-[#111111] dark:text-white tabular-nums">
                        {pack.tokens} tokens
                      </p>
                      <p className="font-mono text-xs font-semibold text-[var(--brand-accent)] mt-0.5 tabular-nums">
                        {formatMoney(pack.price, 'USD')}
                      </p>
                    </button>
                  ))
                : aiCreditPacks.map((pack) => (
                    <button
                      key={pack.id}
                      type="button"
                      onClick={() => openAiCreditTopUp(pack.tokens, pack.price, pack.label)}
                      className="p-3.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-[#F5F5F5] dark:bg-neutral-800/70 hover:border-[var(--brand-accent)] text-left transition-colors"
                    >
                      <p className="text-[10px] font-semibold uppercase text-neutral-500 dark:text-neutral-400">{pack.label}</p>
                      <p className="font-mono text-lg font-bold text-[#111111] dark:text-white tabular-nums">
                        {pack.tokens} AI Credits
                      </p>
                      <p className="font-mono text-xs font-semibold text-[var(--brand-accent)] mt-0.5 tabular-nums">
                        {formatMoney(pack.price, 'USD')}
                      </p>
                    </button>
                  ))}
            </div>
          </div>
        </div>
      )}

      <CheckoutModal
        open={Boolean(checkoutPayload)}
        payload={checkoutPayload}
        onClose={() => setCheckoutPayload(null)}
        onVerified={async (res) => {
          if (!checkoutPayload || !firebaseUser) return;
          if (checkoutPayload.type === 'service_order' && checkoutPayload.referenceId) {
            await updateDoc(doc(db, 'serviceOrders', checkoutPayload.referenceId), {
              paymentStatus: 'paid',
              status: 'in_progress',
              paymentProvider: res.provider,
              paymentReference: res.providerTxId || res.reference,
              updatedAt: serverTimestamp(),
            });
            setNotice('Service order payment verified and moved to In Progress!');
          } else if (checkoutPayload.type === 'featured_listing') {
            if (isAdmin && checkoutPayload.referenceId === firebaseUser.uid) {
              await updateDoc(doc(db, 'publicProfiles', firebaseUser.uid), {
                featured: true,
                updatedAt: serverTimestamp(),
              });
              await refreshAccount();
              setNotice('Profile spotlight activated! Your profile is now Featured.');
            } else if (isAdmin && checkoutPayload.referenceId.startsWith('job_')) {
              await updateDoc(doc(db, 'jobs', checkoutPayload.referenceId), {
                featured: true,
                updatedAt: serverTimestamp(),
              });
              setNotice('Featured job boost activated!');
            } else {
              setNotice('Featured boost payment verified and queued for activation.');
            }
          } else if (checkoutPayload.type === 'portfolio_promotion') {
            if (isAdmin) {
              await updateDoc(doc(db, 'publicProfiles', firebaseUser.uid), {
                portfolioPromoted: true,
                updatedAt: serverTimestamp(),
              });
              await refreshAccount();
              setNotice('Premium Portfolio Promotion activated!');
            } else {
              setNotice('Portfolio promotion payment verified and queued for activation.');
            }
          } else if (checkoutPayload.type === 'proposal_tokens') {
            const match = checkoutPayload.referenceId.match(/^pt_(\d+)_/);
            const count = match ? Number(match[1]) : 50;
            if (isAdmin) {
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
              setNotice(`Verified & credited +${count} Proposal Tokens.`);
            } else {
              setNotice(`Proposal Token purchase (${count} tokens) verified and queued for automatic settlement.`);
            }
          } else if (checkoutPayload.type === 'ai_credits') {
            const match = checkoutPayload.referenceId.match(/^ai_(\d+)_/);
            const count = match ? Number(match[1]) : monetisation.aiCreditPackAmount;
            if (isAdmin) {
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
              setNotice(`Verified & credited +${count} AI Credits.`);
            } else {
              setNotice(`AI Credit purchase (${count} credits) verified and queued for settlement.`);
            }
          }
          await loadDashboardData();
          setCheckoutPayload(null);
        }}
      />
    </div>
  );
};
