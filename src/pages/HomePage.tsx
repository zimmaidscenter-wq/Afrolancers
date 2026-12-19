import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { collection, doc, getDocs, limit, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import {
  ArrowRight,
  BellRing,
  Bot,
  Briefcase,
  Check,
  CheckCircle2,
  ChevronRight,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  Trophy,
  Users,
} from 'lucide-react';
import { authFetch, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { notifyFreelancersForJob } from '../lib/jobNotifications';
import { flagContactViolation, inspectContactSharing } from '../lib/contactSafety';
import { safeHttpUrl } from '../lib/urlSafety';
import { useAuth } from '../context/AuthContext';
import { usePlatform } from '../context/PlatformContext';
import { useThemeLanguage } from '../context/ThemeLanguageContext';
import { SeoHead } from '../components/SeoHead';
import { ResilientImage } from '../components/ResilientImage';
import type { JobPosting, PublicProfile, ServiceListing } from '../types/marketplace';

type DirectoryTab = 'freelancers' | 'jobs' | 'services';

export const HomePage: React.FC = () => {
  const { firebaseUser, userAccount, isAdmin } = useAuth();
  const { categories, monetisation, cms, selectedCurrency, formatMoney } = usePlatform();
  const { t } = useThemeLanguage();
  const navigate = useNavigate();

  const [searchMode, setSearchMode] = useState<'freelancers' | 'jobs' | 'services' | 'ai'>('freelancers');
  const [searchText, setSearchText] = useState('');
  const [activeDirectoryTab, setActiveDirectoryTab] = useState<DirectoryTab>('freelancers');

  const [freelancers, setFreelancers] = useState<PublicProfile[]>([]);
  const [jobs, setJobs] = useState<JobPosting[]>([]);
  const [services, setServices] = useState<ServiceListing[]>([]);
  const [ads, setAds] = useState<Array<{ id: string; title: string; advertiserName: string; targetUrl?: string; bannerUrl?: string }>>([]);
  const [loading, setLoading] = useState(true);

  // Inline Job Posting + Freelancer Notification Facility
  const [inlineTitle, setInlineTitle] = useState('');
  const [inlineCategory, setInlineCategory] = useState('Web Development');
  const [inlineSubcategory, setInlineSubcategory] = useState('');
  const [inlineJobType, setInlineJobType] = useState<'fixed' | 'hourly' | 'contract'>('fixed');
  const [inlineSkills, setInlineSkills] = useState('');
  const [inlineBudgetMin, setInlineBudgetMin] = useState(250);
  const [inlineBudgetMax, setInlineBudgetMax] = useState(750);
  const [inlineDescription, setInlineDescription] = useState('');
  const [inlineAiBusy, setInlineAiBusy] = useState(false);
  const [inlineSubmitting, setInlineSubmitting] = useState(false);
  const [inlineError, setInlineError] = useState('');
  const [inlineResult, setInlineResult] = useState<{
    jobId: string;
    title: string;
    notifiedCount: number;
    matchedCount: number;
  } | null>(null);

  useEffect(() => {
    if (categories.length > 0 && !categories.some((c) => c.name === inlineCategory)) {
      setInlineCategory(categories[0].name);
    }
  }, [categories, inlineCategory]);

  const inlineCategoryObj = categories.find((c) => c.name === inlineCategory);
  const inlineSubcategoryOptions = inlineCategoryObj?.subcategories || [];

  useEffect(() => {
    if (inlineSubcategoryOptions.length > 0 && !inlineSubcategoryOptions.includes(inlineSubcategory)) {
      setInlineSubcategory(inlineSubcategoryOptions[0]);
    } else if (inlineSubcategoryOptions.length === 0) {
      setInlineSubcategory('');
    }
  }, [inlineCategory, inlineSubcategoryOptions, inlineSubcategory]);

  const loadMarketplacePreview = async () => {
    try {
      const [profSnap, jobSnap, svcSnap, adSnap] = await Promise.all([
        getDocs(query(collection(db, 'publicProfiles'), where('status', '==', 'published'), limit(6))),
        getDocs(query(collection(db, 'jobs'), where('status', '==', 'published'), limit(6))),
        getDocs(query(collection(db, 'services'), where('status', '==', 'published'), limit(6))),
        getDocs(query(collection(db, 'adCampaigns'), where('status', '==', 'active'), limit(2))),
      ]);
      setFreelancers(profSnap.docs.map((d) => d.data() as PublicProfile));
      setJobs(jobSnap.docs.map((d) => ({ id: d.id, ...d.data() } as JobPosting)));
      setServices(svcSnap.docs.map((d) => ({ id: d.id, ...d.data() } as ServiceListing)));
      setAds(adSnap.docs.map((d) => ({ id: d.id, ...d.data() } as { id: string; title: string; advertiserName: string; targetUrl?: string; bannerUrl?: string })));
    } catch (err) {
      console.warn('Public homepage fetch note:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMarketplacePreview();
  }, []);

  const handleHeroSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = encodeURIComponent(searchText.trim());
    if (searchMode === 'ai') navigate(`/ai-talent?q=${q}`);
    else if (searchMode === 'jobs') navigate(`/jobs?q=${q}`);
    else if (searchMode === 'services') navigate(`/services?q=${q}`);
    else navigate(`/freelancers?q=${q}`);
  };

  const handleInlineAiDraft = async () => {
    const promptSeed = inlineTitle.trim() || inlineDescription.trim();
    if (!promptSeed) {
      setInlineError('Enter a short job title or rough notes first so AI can draft the specification.');
      return;
    }
    if (!firebaseUser) {
      navigate('/auth?mode=join&type=client');
      return;
    }
    setInlineError('');
    setInlineAiBusy(true);
    try {
      const resp = await authFetch('/api/ai/job-description', {
        method: 'POST',
        body: JSON.stringify({ brief: promptSeed, currency: selectedCurrency || 'USD' }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        setInlineError(json.error || 'Could not draft job description with AI.');
        return;
      }
      if (json.title) setInlineTitle(json.title);
      if (json.description) setInlineDescription(json.description);
      if (json.category) setInlineCategory(json.category);
      if (Array.isArray(json.requiredSkills)) setInlineSkills(json.requiredSkills.join(', '));
      if (json.suggestedBudgetMin) setInlineBudgetMin(Number(json.suggestedBudgetMin));
      if (json.suggestedBudgetMax) setInlineBudgetMax(Number(json.suggestedBudgetMax));
    } catch {
      setInlineError('Unable to reach AI drafting service right now.');
    } finally {
      setInlineAiBusy(false);
    }
  };

  const handleInlineJobSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setInlineError('');
    setInlineResult(null);

    if (!firebaseUser) {
      navigate('/auth?mode=join&type=client');
      return;
    }
    if (userAccount && !['client', 'company'].includes(userAccount.accountType) && !isAdmin) {
      setInlineError('Inline job posting is reserved for Client & Company accounts.');
      return;
    }

    const cleanTitle = inlineTitle.trim();
    const cleanDesc = inlineDescription.trim();
    if (cleanTitle.length < 4) {
      setInlineError('Please enter a job title (at least 4 characters).');
      return;
    }
    if (cleanDesc.length < 10) {
      setInlineError('Please enter a job description (at least 10 characters).');
      return;
    }

    const safety = inspectContactSharing(`${cleanTitle}\n${cleanDesc}`);
    if (safety.flagged) {
      setInlineError(safety.warningMessage);
      await flagContactViolation({
        userId: firebaseUser.uid,
        source: 'homepage inline job composer',
        inspection: safety,
      });
      return;
    }

    setInlineSubmitting(true);
    const id = `job_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const slug =
      cleanTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 80) || id;
    const skills = inlineSkills
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 15);
    const minBudget = Math.max(0, Number(inlineBudgetMin) || 0);
    const maxBudget = Math.max(minBudget, Number(inlineBudgetMax) || minBudget);
    const currency = selectedCurrency || 'USD';
    const clientName = userAccount?.fullName || firebaseUser.displayName || 'Client';

    try {
      await setDoc(doc(db, 'jobs', id), {
        clientId: firebaseUser.uid,
        clientName,
        title: cleanTitle.slice(0, 160),
        slug,
        category: inlineCategory,
        subcategory: inlineSubcategory.slice(0, 80),
        description: cleanDesc.slice(0, 8000),
        requiredSkills: skills,
        experienceLevel: 'intermediate',
        jobType: inlineJobType,
        locationType: 'remote',
        country: userAccount?.country || 'International',
        city: userAccount?.city || '',
        budgetMin: minBudget,
        budgetMax: maxBudget,
        currency,
        freelancersNeeded: 1,
        featured: false,
        status: 'published',
        proposalCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const dispatchStats = await notifyFreelancersForJob({
        id,
        title: cleanTitle,
        category: inlineCategory,
        requiredSkills: skills,
        budgetMin: minBudget,
        budgetMax: maxBudget,
        currency,
        clientId: firebaseUser.uid,
        clientName,
      });

      setInlineResult({
        jobId: id,
        title: cleanTitle,
        notifiedCount: dispatchStats.notifiedCount,
        matchedCount: dispatchStats.matchedCount,
      });
      setInlineTitle('');
      setInlineSkills('');
      setInlineDescription('');
      setActiveDirectoryTab('jobs');
      await loadMarketplacePreview();
    } catch (err) {
      setInlineError('Could not publish the job right now. Ensure your account is verified.');
      handleFirestoreError(err, OperationType.CREATE, `jobs/${id}`);
    } finally {
      setInlineSubmitting(false);
    }
  };

  const homeCms = cms.pages?.home;

  return (
    <div className="bg-white dark:bg-neutral-950 transition-colors">
      <SeoHead
        title={homeCms?.seoTitle || "Work. Hire. Grow. | Africa's AI Freelancing Marketplace"}
        description={homeCms?.seoDescription || cms.heroSubheadline}
      />

      {/* 1. Organized Editorial Hero + Widescreen 16:9 Landscape Photograph of Freelancers */}
      <section className="border-b border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-10 pb-14 lg:pt-14 lg:pb-16 space-y-10">
          {/* Upper Organized Split: Value Prop + Multi-Marketplace Search */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-end">
            <div className="lg:col-span-7 space-y-5">
              <p className="text-xs font-semibold text-[var(--brand-accent)]">
                {homeCms?.kicker || t('hero.kicker')}
              </p>
              <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.4rem] font-bold tracking-tight text-[#111111] dark:text-white leading-[1.06]">
                {cms.heroHeadline}
              </h1>
              <p className="text-base sm:text-lg text-neutral-600 dark:text-neutral-300 max-w-2xl leading-relaxed">
                {cms.heroSubheadline}
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  to="/auth?mode=join&type=freelancer"
                  className="px-5 py-3 bg-[#111111] dark:bg-white hover:bg-[#202020] dark:hover:bg-neutral-200 text-white dark:text-[#111111] text-sm font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0"
                >
                  {homeCms?.ctaLabel || t('hero.joinFreelancer')}
                </Link>
                <Link
                  to="/auth?mode=join&type=client"
                  className="px-5 py-3 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 hover:border-[#111111] dark:hover:border-white text-[#111111] dark:text-white text-sm font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0"
                >
                  {t('hero.hireTalent')}
                </Link>
                <a
                  href="#inline-job-post"
                  className="px-5 py-3 text-sm font-semibold text-[var(--brand-accent)] hover:underline inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <BellRing className="w-4 h-4" />
                  <span>{t('inline.kicker')}</span>
                </a>
              </div>
            </div>

            {/* Right Column: Clean Multi-Marketplace Search */}
            <div className="lg:col-span-5">
              <form
                onSubmit={handleHeroSearch}
                className="bg-[#F5F5F5] dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-3 space-y-2.5"
              >
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 bg-white dark:bg-neutral-950 rounded-xl border border-neutral-200/80 dark:border-neutral-800">
                  {[
                    { id: 'freelancers', label: t('hero.tab.freelancers') },
                    { id: 'jobs', label: t('hero.tab.jobs') },
                    { id: 'services', label: t('hero.tab.services') },
                    { id: 'ai', label: t('hero.tab.ai') },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setSearchMode(tab.id as typeof searchMode)}
                      className={`px-2.5 py-2 text-[11px] font-semibold rounded-lg transition-colors truncate ${
                        searchMode === tab.id
                          ? 'bg-[#111111] dark:bg-white text-white dark:text-[#111111]'
                          : 'text-neutral-600 dark:text-neutral-300 hover:text-[#111111] dark:hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
                <div className="relative">
                  <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder={
                      searchMode === 'ai'
                        ? 'Describe who you need in plain language...'
                        : searchMode === 'jobs'
                        ? 'Search remote jobs, contracts, or skills...'
                        : searchMode === 'services'
                        ? 'Search fixed-scope service gigs...'
                        : 'Search skills, specialists, or countries...'
                    }
                    className="w-full bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-700 rounded-xl pl-10 pr-4 py-3 text-sm text-[#111111] dark:text-white placeholder:text-neutral-400 focus:outline-none focus:border-[var(--brand-accent)]"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-3 bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-white text-sm font-semibold rounded-xl transition-colors"
                >
                  {searchMode === 'ai' ? t('hero.matchAi') : t('hero.searchMarket')}
                </button>
              </form>
            </div>
          </div>

          {/* Wide 16:9 Landscape Picture of Freelancers Collaborating */}
          <div className="relative aspect-[16/9] max-h-[500px] w-full rounded-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800 bg-[#F5F5F5] dark:bg-neutral-900">
            <ResilientImage
              src="/src/assets/images/hero_freelancers_landscape_1797291398109.jpg"
              alt="African and global digital freelancers collaborating together in a modern workspace"
              className="w-full h-full object-cover object-center"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent flex items-end p-6 sm:p-10">
              <div className="max-w-2xl text-white">
                <p className="text-xs font-semibold uppercase tracking-wider text-neutral-200">
                  {t('hero.landscapeSub')}
                </p>
              </div>
            </div>
          </div>

          {/* 4-Column Marketplace Pillars Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 pt-2">
            {[
              { label: 'Skilled Freelancers', detail: 'Verified portfolios & skill assessments' },
              { label: 'Reliable Jobs', detail: 'Fixed-price, hourly & contract milestones' },
              { label: 'Packaged Services', detail: 'Basic, Standard & Premium gig tiers' },
              { label: 'Multi-Currency Ready', detail: '21 global currencies across Africa, EU, Americas, AU & Asia' },
            ].map((item) => (
              <div key={item.label} className="space-y-1">
                <p className="text-sm font-semibold text-[#111111] dark:text-white">{item.label}</p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">{item.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 2. Inline Job Post & Instant Freelancer Notification Facility */}
      <section
        id="inline-job-post"
        className="bg-[#F5F5F5] dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-5 space-y-5">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--brand-accent)]">
              <BellRing className="w-4 h-4" />
              <span>{t('inline.kicker')}</span>
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#111111] dark:text-white leading-tight">
              {t('inline.title')}
            </h2>
            <p className="text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed">
              {t('inline.subtitle')}
            </p>

            <div className="space-y-3 pt-2">
              {[
                '1. Enter your project requirements or click Draft with AI.',
                '2. Publish directly to the live Afro-Lancers Job Board.',
                '3. Matching published freelancers receive instant in-app notifications with a direct proposal link.',
              ].map((line) => (
                <div
                  key={line}
                  className="bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl px-4 py-3 text-xs font-medium text-neutral-700 dark:text-neutral-200 flex items-start gap-2.5"
                >
                  <CheckCircle2 className="w-4 h-4 text-[var(--brand-accent)] shrink-0 mt-0.5" />
                  <span>{line}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7 bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 sm:p-8 shadow-xs">
            <form onSubmit={handleInlineJobSubmit} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-neutral-100 dark:border-neutral-800">
                <h3 className="font-display text-lg font-bold text-[#111111] dark:text-white">
                  Inline Job Composer
                </h3>
                <button
                  type="button"
                  disabled={inlineAiBusy}
                  onClick={handleInlineAiDraft}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#111111] dark:bg-neutral-800 hover:bg-[#202020] dark:hover:bg-neutral-700 text-white rounded-lg transition-colors disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  <span>{inlineAiBusy ? 'Drafting...' : t('inline.aiDraft')}</span>
                </button>
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  Job Title *
                </label>
                <input
                  type="text"
                  value={inlineTitle}
                  onChange={(e) => setInlineTitle(e.target.value)}
                  placeholder="e.g. React & Payment Integration Engineer for E-Commerce Launch"
                  className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl text-[#111111] dark:text-white placeholder:text-neutral-400 focus:outline-none focus:border-[var(--brand-accent)]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                    Category
                  </label>
                  <select
                    value={inlineCategory}
                    onChange={(e) => setInlineCategory(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl text-[#111111] dark:text-white"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                    Subcategory / Specialty
                  </label>
                  <select
                    value={inlineSubcategory}
                    onChange={(e) => setInlineSubcategory(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl text-[#111111] dark:text-white"
                  >
                    {inlineSubcategoryOptions.length === 0 ? (
                      <option value="">General</option>
                    ) : (
                      inlineSubcategoryOptions.map((sub) => (
                        <option key={sub} value={sub}>
                          {sub}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                    Contract Type
                  </label>
                  <select
                    value={inlineJobType}
                    onChange={(e) => setInlineJobType(e.target.value as 'fixed' | 'hourly' | 'contract')}
                    className="w-full px-3 py-2.5 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl text-[#111111] dark:text-white"
                  >
                    <option value="fixed">Fixed Price</option>
                    <option value="hourly">Hourly</option>
                    <option value="contract">Contract</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                    Budget ({selectedCurrency || 'USD'})
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min="1"
                      value={inlineBudgetMin}
                      onChange={(e) => setInlineBudgetMin(Number(e.target.value))}
                      aria-label="Minimum budget"
                      className="w-full px-2.5 py-2.5 text-sm font-mono bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl text-[#111111] dark:text-white"
                    />
                    <span className="text-neutral-400">-</span>
                    <input
                      type="number"
                      min="1"
                      value={inlineBudgetMax}
                      onChange={(e) => setInlineBudgetMax(Number(e.target.value))}
                      aria-label="Maximum budget"
                      className="w-full px-2.5 py-2.5 text-sm font-mono bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl text-[#111111] dark:text-white"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  Required Skills (comma-separated — used to match &amp; notify freelancers)
                </label>
                <input
                  type="text"
                  value={inlineSkills}
                  onChange={(e) => setInlineSkills(e.target.value)}
                  placeholder="React, TypeScript, Figma, UI/UX, Marketing"
                  className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl text-[#111111] dark:text-white placeholder:text-neutral-400 focus:outline-none focus:border-[var(--brand-accent)]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  Scope &amp; Deliverables *
                </label>
                <textarea
                  rows={3}
                  value={inlineDescription}
                  onChange={(e) => setInlineDescription(e.target.value)}
                  placeholder="Summarize project goals, timeline, and key deliverables..."
                  className="w-full p-3.5 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl text-[#111111] dark:text-white placeholder:text-neutral-400 focus:outline-none focus:border-[var(--brand-accent)]"
                />
              </div>

              {(() => {
                const liveInlineWarn = inspectContactSharing(`${inlineTitle}\n${inlineDescription}`);
                if (!liveInlineWarn.flagged) return null;
                return (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[var(--brand-accent)]" />
                    <span>{liveInlineWarn.warningMessage}</span>
                  </div>
                );
              })()}

              {inlineError && (
                <p className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[var(--brand-accent)]" />
                  <span>{inlineError}</span>
                </p>
              )}

              {inlineResult && (
                <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
                  <p className="font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>
                      &ldquo;{inlineResult.title}&rdquo; is now live! Instant alerts sent to{' '}
                      <strong className="font-mono">{inlineResult.notifiedCount}</strong> published freelancers
                      {inlineResult.matchedCount > 0 ? ` (${inlineResult.matchedCount} direct skill matches)` : ''}.
                    </span>
                  </p>
                  <Link
                    to={`/jobs/${inlineResult.jobId}`}
                    className="inline-flex items-center gap-1 font-semibold underline hover:opacity-80"
                  >
                    <span>Open Job Posting</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                {!firebaseUser ? (
                  <Link
                    to="/auth?mode=join&type=client"
                    className="text-xs font-medium text-neutral-600 dark:text-neutral-400 hover:text-[var(--brand-accent)] underline"
                  >
                    {t('inline.signInPrompt')}
                  </Link>
                ) : (
                  <span className="text-xs text-neutral-500 dark:text-neutral-400">
                    Posting as {userAccount?.fullName || firebaseUser.displayName || 'Verified Member'}
                  </span>
                )}
                <button
                  type="submit"
                  disabled={inlineSubmitting}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-white text-sm font-semibold rounded-xl transition-colors disabled:opacity-50 whitespace-nowrap"
                >
                  <Send className="w-4 h-4" />
                  <span>{inlineSubmitting ? 'Publishing & Notifying...' : t('inline.submit')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      </section>

      {/* 2B. Freelancer of the Month (+200 Tokens Award Spotlight) */}
      <section className="bg-white dark:bg-neutral-950 border-b border-neutral-200 dark:border-neutral-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
          {cms.freelancerOfTheMonth?.uid ? (
            <div className="rounded-2xl bg-[#111111] dark:bg-neutral-900 border border-[#202020] dark:border-neutral-800 p-6 sm:p-8 text-white flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
              <div className="flex flex-col sm:flex-row sm:items-center gap-5">
                <div className="w-20 h-20 rounded-2xl overflow-hidden border-2 border-[var(--brand-accent)] shrink-0 bg-neutral-800">
                  <ResilientImage
                    src={cms.freelancerOfTheMonth.avatarUrl}
                    alt={cms.freelancerOfTheMonth.displayName}
                    fallbackLabel={cms.freelancerOfTheMonth.displayName.slice(0, 2).toUpperCase()}
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--brand-accent)]">
                    <Trophy className="w-4 h-4" />
                    <span>
                      {t('fotm.kicker')} &middot; {cms.freelancerOfTheMonth.monthLabel}
                    </span>
                  </div>
                  <h2 className="font-display text-2xl font-bold text-white">
                    {cms.freelancerOfTheMonth.displayName}
                  </h2>
                  <p className="text-sm text-neutral-300">
                    {cms.freelancerOfTheMonth.headline || t('fotm.title')}
                    {cms.freelancerOfTheMonth.country ? ` · ${cms.freelancerOfTheMonth.city ? `${cms.freelancerOfTheMonth.city}, ` : ''}${cms.freelancerOfTheMonth.country}` : ''}
                  </p>
                  {cms.freelancerOfTheMonth.awardNote && (
                    <p className="text-xs text-neutral-400 max-w-2xl leading-relaxed">
                      &ldquo;{cms.freelancerOfTheMonth.awardNote}&rdquo;
                    </p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <div className="px-4 py-2.5 rounded-xl bg-white/10 border border-white/15 text-xs">
                  <p className="text-neutral-400">Winner Reward</p>
                  <p className="font-mono text-base font-bold text-[var(--brand-accent)] tabular-nums">
                    +{cms.freelancerOfTheMonth.tokensAwarded || 200} Tokens
                  </p>
                </div>
                <Link
                  to={`/profile/${cms.freelancerOfTheMonth.uid}`}
                  className="inline-flex items-center gap-2 px-5 py-3 bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-white text-xs font-semibold rounded-xl transition-colors"
                >
                  <span>{t('fotm.cta')}</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl bg-[#F5F5F5] dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 p-6 sm:p-8 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
              <div className="space-y-1.5 max-w-2xl">
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--brand-accent)]">
                  <Trophy className="w-4 h-4" />
                  <span>{t('fotm.kicker')}</span>
                </div>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-[#111111] dark:text-white">
                  {t('fotm.emptyTitle')}
                </h2>
                <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed">
                  {t('fotm.emptyBody')}
                </p>
              </div>
              <Link
                to="/freelancers"
                className="inline-flex items-center gap-2 px-5 py-3 bg-[#111111] dark:bg-white text-white dark:text-[#111111] text-xs font-semibold rounded-xl hover:opacity-90 shrink-0"
              >
                <span>Browse Top Freelancers</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          )}
        </div>
      </section>

      {/* 3. Smart Organized Tabbed Directory (Freelancers · Jobs · Services) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-16 border-b border-neutral-200 dark:border-neutral-800 space-y-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[var(--brand-accent)] mb-1">{t('market.kicker')}</p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#111111] dark:text-white">
              {t('market.title')}
            </h2>
          </div>

          <div className="inline-flex p-1 bg-[#F5F5F5] dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl self-start">
            {([
              { id: 'freelancers', label: `${t('market.tab.talent')} (${freelancers.length})` },
              { id: 'jobs', label: `${t('market.tab.jobs')} (${jobs.length})` },
              { id: 'services', label: `${t('market.tab.services')} (${services.length})` },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveDirectoryTab(tab.id)}
                className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  activeDirectoryTab === tab.id
                    ? 'bg-[#111111] dark:bg-white text-white dark:text-[#111111]'
                    : 'text-neutral-600 dark:text-neutral-300 hover:text-[#111111] dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-56 bg-[#F5F5F5] dark:bg-neutral-900 rounded-2xl border border-neutral-200 dark:border-neutral-800 animate-pulse"
              />
            ))}
          </div>
        ) : activeDirectoryTab === 'freelancers' ? (
          freelancers.length === 0 ? (
            <div className="bg-[#F5F5F5] dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-10 text-center space-y-3">
              <Users className="w-8 h-8 text-neutral-400 mx-auto" />
              <h3 className="font-display text-lg font-bold text-[#111111] dark:text-white">
                No published freelancer profiles yet
              </h3>
              <p className="text-sm text-neutral-600 dark:text-neutral-400 max-w-md mx-auto">
                Afro-Lancers displays real published database records only. Register and publish your freelancer profile to appear here.
              </p>
              <div className="pt-2">
                <Link
                  to="/auth?mode=join&type=freelancer"
                  className="inline-flex px-5 py-2.5 bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-white text-sm font-semibold rounded-xl"
                >
                  Create Freelancer Profile
                </Link>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {freelancers.map((prof) => (
                  <Link
                    key={prof.uid}
                    to={`/profile/${prof.uid}`}
                    className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 hover:border-[#111111] dark:hover:border-white rounded-2xl p-6 transition-colors flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-start gap-4">
                        <div className="w-14 h-14 rounded-xl overflow-hidden border border-neutral-200 dark:border-neutral-700 shrink-0">
                          <ResilientImage
                            src={prof.avatarUrl}
                            alt={prof.displayName}
                            fallbackLabel={prof.displayName.slice(0, 2).toUpperCase()}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <h3 className="font-display text-base font-bold text-[#111111] dark:text-white truncate">
                              {prof.displayName}
                            </h3>
                            {prof.verified && <CheckCircle2 className="w-4 h-4 text-[var(--brand-accent)] shrink-0" />}
                          </div>
                          <p className="text-xs text-neutral-600 dark:text-neutral-300 line-clamp-1 mt-0.5">
                            {prof.headline || 'Specialist'}
                          </p>
                          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                            {prof.city ? `${prof.city}, ` : ''}
                            {prof.country} &middot; {prof.achievementTier || 'Standard'}
                          </p>
                        </div>
                      </div>
                      <p className="text-xs text-neutral-600 dark:text-neutral-300 mt-4 line-clamp-2">
                        {prof.bio || 'Published specialist available for remote and regional projects.'}
                      </p>
                      {prof.skills && prof.skills.length > 0 && (
                        <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-3 truncate">
                          {prof.skills.slice(0, 4).join(' · ')}
                        </p>
                      )}
                    </div>
                    <div className="mt-5 pt-4 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between text-xs">
                      <span className="font-mono font-semibold text-[#111111] dark:text-white tabular-nums">
                        {formatMoney(prof.hourlyRate || 25, prof.currency || 'USD')}/hr
                      </span>
                      <span className="inline-flex items-center gap-1 text-neutral-600 dark:text-neutral-300 font-mono tabular-nums">
                        <Star className="w-3.5 h-3.5 text-[var(--brand-accent)] fill-[var(--brand-accent)]" />
                        {(prof.ratingAvg || 0).toFixed(1)} ({prof.reviewCount || 0})
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
              <div className="text-right">
                <Link
                  to="/freelancers"
                  className="text-sm font-semibold text-[#111111] dark:text-white hover:text-[var(--brand-accent)] inline-flex items-center gap-1"
                >
                  <span>Browse all freelancers</span>
                  <ChevronRight className="w-4 h-4" />
                </Link>
              </div>
            </div>
          )
        ) : activeDirectoryTab === 'jobs' ? (
          jobs.length === 0 ? (
            <div className="bg-[#F5F5F5] dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-8 text-center space-y-3">
              <Briefcase className="w-7 h-7 text-neutral-400 mx-auto" />
              <p className="text-sm font-semibold text-[#111111] dark:text-white">No live jobs published yet</p>
              <p className="text-xs text-neutral-600 dark:text-neutral-400">
                Use the inline job composer above or open the Job Board to publish and notify freelancers.
              </p>
              <Link to="/jobs" className="inline-flex px-4 py-2 bg-[#111111] dark:bg-white text-white dark:text-[#111111] text-xs font-semibold rounded-lg">
                Open Job Board
              </Link>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {jobs.map((job) => (
                  <Link
                    key={job.id}
                    to={`/jobs/${job.id}`}
                    className="p-6 rounded-2xl border border-neutral-200 dark:border-neutral-800 hover:border-[#111111] dark:hover:border-white bg-white dark:bg-neutral-900 transition-colors flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                        <span>
                          {job.category} &middot; {job.jobType} &middot; {job.locationType || 'remote'}
                        </span>
                        {job.featured && <span className="font-semibold text-[var(--brand-accent)]">Featured</span>}
                      </div>
                      <h3 className="font-display text-lg font-bold text-[#111111] dark:text-white mt-2">
                        {job.title}
                      </h3>
                      <p className="text-sm text-neutral-600 dark:text-neutral-300 mt-2 line-clamp-2">
                        {job.description}
                      </p>
                    </div>
                    <div className="mt-5 pt-4 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between text-xs">
                      <span className="font-mono font-semibold text-[#111111] dark:text-white tabular-nums">
                        {formatMoney(job.budgetMin, job.currency)} &ndash; {formatMoney(job.budgetMax, job.currency)}
                      </span>
                      <span className="text-neutral-500 dark:text-neutral-400">
                        {job.clientName} &middot; {job.proposalCount || 0} proposals
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
              <div className="text-right">
                <Link
                  to="/jobs"
                  className="text-sm font-semibold text-[#111111] dark:text-white hover:text-[var(--brand-accent)] inline-flex items-center gap-1"
                >
                  <span>Explore all jobs</span>
                  <ChevronRight className="w-4 h-4" />
                </Link>
              </div>
            </div>
          )
        ) : services.length === 0 ? (
          <div className="bg-[#F5F5F5] dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-8 text-center space-y-3">
            <Sparkles className="w-7 h-7 text-neutral-400 mx-auto" />
            <p className="text-sm font-semibold text-[#111111] dark:text-white">No packaged services published yet</p>
            <p className="text-xs text-neutral-600 dark:text-neutral-400">
              Freelancers can publish Basic, Standard, and Premium service packages.
            </p>
            <Link to="/services" className="inline-flex px-4 py-2 bg-[#111111] dark:bg-white text-white dark:text-[#111111] text-xs font-semibold rounded-lg">
              Create a Service
            </Link>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {services.map((svc) => (
                <Link
                  key={svc.id}
                  to={`/services/${svc.id}`}
                  className="group rounded-2xl border border-neutral-200 dark:border-neutral-800 hover:border-[#111111] dark:hover:border-white overflow-hidden bg-white dark:bg-neutral-900 transition-colors flex flex-col"
                >
                  <div className="aspect-[4/3] bg-[#F5F5F5] dark:bg-neutral-800 overflow-hidden">
                    <ResilientImage
                      src={svc.imageUrl || '/src/assets/images/service_web_engineering_1797289272296.jpg'}
                      alt={svc.title}
                      className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                    />
                  </div>
                  <div className="p-5 flex-1 flex flex-col justify-between">
                    <div>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">
                        {svc.category} &middot; {svc.sellerName}
                      </p>
                      <h3 className="font-display text-base font-bold text-[#111111] dark:text-white mt-1.5 line-clamp-2">
                        {svc.title}
                      </h3>
                    </div>
                    <div className="mt-4 pt-3 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between text-xs">
                      <span className="font-mono font-bold text-[#111111] dark:text-white tabular-nums">
                        From {formatMoney(svc.startingPrice, svc.currency)}
                      </span>
                      <span className="text-neutral-500 dark:text-neutral-400">{svc.deliveryDays}d delivery</span>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
            <div className="text-right">
              <Link
                to="/services"
                className="text-sm font-semibold text-[#111111] dark:text-white hover:text-[var(--brand-accent)] inline-flex items-center gap-1"
              >
                <span>Browse services marketplace</span>
                <ChevronRight className="w-4 h-4" />
              </Link>
            </div>
          </div>
        )}
      </section>

      {/* 4. Popular Freelancing Categories */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-16 border-b border-neutral-200 dark:border-neutral-800">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <p className="text-xs font-semibold text-[var(--brand-accent)] mb-1">{t('categories.kicker')}</p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#111111] dark:text-white">
              {t('categories.title')}
            </h2>
          </div>
          <Link
            to="/categories"
            className="text-sm font-semibold text-[#111111] dark:text-white hover:text-[var(--brand-accent)] inline-flex items-center gap-1 whitespace-nowrap"
          >
            <span>View all {categories.length} categories</span>
            <ChevronRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {categories.slice(0, 12).map((cat) => (
            <Link
              key={cat.id}
              to={`/freelancers/${cat.slug}`}
              className="group p-5 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 hover:border-[#111111] dark:hover:border-white transition-colors flex flex-col justify-between"
            >
              <div>
                <h3 className="font-display text-base font-bold text-[#111111] dark:text-white group-hover:text-[var(--brand-accent)] transition-colors">
                  {cat.name}
                </h3>
                <p className="text-xs text-neutral-600 dark:text-neutral-300 mt-1.5 line-clamp-2">{cat.description}</p>
              </div>
              <p className="text-xs text-neutral-400 dark:text-neutral-500 mt-4 pt-3 border-t border-neutral-100 dark:border-neutral-800 line-clamp-2">
                {(cat.subcategories || []).slice(0, 4).join(' · ') || 'Explore specialists'}
                {(cat.subcategories || []).length > 4 ? ` · +${(cat.subcategories || []).length - 4} more` : ''}
              </p>
            </Link>
          ))}
        </div>
      </section>

      {/* 5. AI Talent Search Callout */}
      <section className="bg-[#111111] dark:bg-neutral-900 text-white border-b border-[#202020] dark:border-neutral-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--brand-accent)]">
              <Bot className="w-4 h-4" />
              <span>{t('ai.kicker')}</span>
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold">{t('ai.title')}</h2>
            <p className="text-sm text-neutral-300">
              Example: &ldquo;Find an experienced web developer who can build an e-commerce store for $500, preferably based in South Africa or Zimbabwe.&rdquo;
            </p>
          </div>
          <Link
            to="/ai-talent"
            className="inline-flex items-center gap-2 px-5 py-3 bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-white text-sm font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0"
          >
            <span>{t('ai.cta')}</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </section>

      {/* Sponsored Ad Slot (Strictly labeled when active) */}
      {ads.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {ads.map((ad) => {
              const targetHref = safeHttpUrl(ad.targetUrl);
              const bannerSrc = safeHttpUrl(ad.bannerUrl);
              const content = (
                <>
                  <div className="flex items-center gap-3.5 min-w-0">
                    {bannerSrc && (
                      <ResilientImage
                        src={bannerSrc}
                        alt={ad.title}
                        className="w-16 h-12 rounded-xl object-cover shrink-0 border border-neutral-200 dark:border-neutral-700"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                        Sponsored &middot; {ad.advertiserName}
                      </p>
                      <p className="font-display text-base font-bold text-[#111111] dark:text-white mt-1 truncate">
                        {ad.title}
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[var(--brand-accent)] shrink-0" />
                </>
              );
              return targetHref ? (
                <a
                  key={ad.id}
                  href={targetHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-5 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-[#F5F5F5] dark:bg-neutral-900 flex items-center justify-between gap-4 hover:border-[#111111] dark:hover:border-white"
                >
                  {content}
                </a>
              ) : (
                <div
                  key={ad.id}
                  className="p-5 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-[#F5F5F5] dark:bg-neutral-900 flex items-center justify-between gap-4"
                >
                  {content}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 6. How It Works & AI Capabilities */}
      <section className="bg-[#F5F5F5] dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 grid grid-cols-1 lg:grid-cols-2 gap-12">
          <div className="space-y-6">
            <div>
              <p className="text-xs font-semibold text-[var(--brand-accent)] mb-1">{t('how.kicker')}</p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#111111] dark:text-white">
                {t('how.title')}
              </h2>
            </div>
            <div className="space-y-5">
              {[
                { num: '01.', title: 'Publish a Brief or Discover Talent', body: 'Post a job with AI-assisted scope and budget guidance, or browse packaged services and verified specialist profiles.' },
                { num: '02.', title: 'Compare Proposals & Shortlist', body: 'Review tailored proposals, generate role-specific interview questions, and chat directly in private threads.' },
                { num: '03.', title: 'Collaborate in Milestone Workspaces', body: 'Track tasks, submit deliverables, request revisions, approve milestones, and download verified PDF invoices.' },
              ].map((step) => (
                <div
                  key={step.num}
                  className="bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl p-5"
                >
                  <h3 className="font-display text-base font-bold text-[#111111] dark:text-white">
                    {step.num} {step.title}
                  </h3>
                  <p className="text-sm text-neutral-600 dark:text-neutral-300 mt-1.5">{step.body}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-6">
            <div>
              <p className="text-xs font-semibold text-[var(--brand-accent)] mb-1">Intelligent Productivity</p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#111111] dark:text-white">
                AI-Powered Marketplace Suite
              </h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[
                { title: 'AI Talent Matcher', desc: 'Ranks published freelancers against plain-language hiring briefs.' },
                { title: 'AI Proposal & Profile Writer', desc: 'Drafts tailored pitches and optimizes skills for marketplace discovery.' },
                { title: 'AI Project Manager', desc: 'Breaks complex projects into actionable tasks, schedules, and milestones.' },
                { title: 'AI Translator & Dispute Analyst', desc: 'Translates client-freelancer threads while preserving original records.' },
              ].map((feat) => (
                <div
                  key={feat.title}
                  className="bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl p-5"
                >
                  <h3 className="text-sm font-bold text-[#111111] dark:text-white">{feat.title}</h3>
                  <p className="text-xs text-neutral-600 dark:text-neutral-300 mt-1.5 leading-relaxed">{feat.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 7. Testimonials & Dual Registration Invitations */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-16 border-b border-neutral-200 dark:border-neutral-800">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-12">
          {cms.testimonials.map((item) => (
            <div
              key={item.name}
              className="p-6 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 space-y-4"
            >
              <p className="text-sm text-[#111111] dark:text-neutral-100 leading-relaxed">&ldquo;{item.quote}&rdquo;</p>
              <div className="flex items-center justify-between text-xs pt-3 border-t border-neutral-100 dark:border-neutral-800">
                <div>
                  <p className="font-semibold text-[#111111] dark:text-white">{item.name}</p>
                  <p className="text-neutral-500 dark:text-neutral-400">
                    {item.role} &middot; {item.company}
                  </p>
                </div>
                <span className="font-mono font-semibold text-[var(--brand-accent)]">{item.outcome}</span>
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="p-8 rounded-2xl bg-[#111111] dark:bg-neutral-900 border border-neutral-800 text-white space-y-4">
            <p className="text-xs font-semibold text-[var(--brand-accent)]">For Professionals</p>
            <h3 className="font-display text-2xl font-bold">Showcase your craft. Win global contracts.</h3>
            <p className="text-sm text-neutral-300">
              Build your portfolio, sell three-tier service packages, take skill assessments, and manage milestone payouts.
            </p>
            <Link
              to="/auth?mode=join&type=freelancer"
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-white text-sm font-semibold rounded-xl transition-colors"
            >
              <span>Join as Freelancer</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>

          <div className="p-8 rounded-2xl bg-[#F5F5F5] dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-[#111111] dark:text-white space-y-4">
            <p className="text-xs font-semibold text-[var(--brand-accent)]">For Businesses &amp; Clients</p>
            <h3 className="font-display text-2xl font-bold">Hire vetted specialists with clarity.</h3>
            <p className="text-sm text-neutral-600 dark:text-neutral-300">
              Post jobs in minutes, shortlist candidates with AI interview guides, and download clean PDF invoices.
            </p>
            <Link
              to="/auth?mode=join&type=client"
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#111111] dark:bg-white hover:bg-[#202020] dark:hover:bg-neutral-200 text-white dark:text-[#111111] text-sm font-semibold rounded-xl transition-colors"
            >
              <span>Join as Client or Business</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* 8. Pricing & FAQs */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-16">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <p className="text-xs font-semibold text-[var(--brand-accent)] mb-1">{t('plans.kicker')}</p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#111111] dark:text-white">
              {t('plans.title')}
            </h2>
          </div>
          <Link
            to="/pricing"
            className="text-sm font-semibold text-[#111111] dark:text-white hover:text-[var(--brand-accent)] inline-flex items-center gap-1"
          >
            <span>Compare all plans</span>
            <ChevronRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-16">
          {monetisation.plans.slice(0, 3).map((plan) => (
            <div
              key={plan.id}
              className="p-6 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 flex flex-col justify-between"
            >
              <div>
                <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">{plan.subtitle}</p>
                <h3 className="font-display text-xl font-bold text-[#111111] dark:text-white mt-1">{plan.name}</h3>
                <p className="font-mono text-3xl font-bold text-[#111111] dark:text-white mt-4 tabular-nums">
                  {formatMoney(plan.monthlyPrice, plan.currency)}
                  <span className="text-xs font-sans font-normal text-neutral-500 dark:text-neutral-400"> / month</span>
                </p>
                <ul className="mt-5 space-y-2.5 text-sm text-neutral-600 dark:text-neutral-300">
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-start gap-2">
                      <Check className="w-4 h-4 text-[var(--brand-accent)] shrink-0 mt-0.5" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <Link
                to="/pricing"
                className="mt-6 block text-center py-2.5 px-4 rounded-xl border border-[#111111] dark:border-neutral-600 text-sm font-semibold text-[#111111] dark:text-white hover:bg-[#111111] dark:hover:bg-white hover:text-white dark:hover:text-[#111111] transition-colors"
              >
                Select {plan.name}
              </Link>
            </div>
          ))}
        </div>

        {/* FAQs */}
        <div className="max-w-3xl">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--brand-accent)] mb-2">
            <ShieldCheck className="w-4 h-4" />
            <span>{t('faq.kicker')}</span>
          </div>
          <h2 className="font-display text-2xl font-bold text-[#111111] dark:text-white mb-6">{t('faq.title')}</h2>
          <div className="divide-y divide-neutral-200 dark:divide-neutral-800 border-t border-b border-neutral-200 dark:border-neutral-800">
            {cms.faqs.map((faq) => (
              <div key={faq.question} className="py-5">
                <h3 className="text-sm font-bold text-[#111111] dark:text-white">{faq.question}</h3>
                <p className="text-sm text-neutral-600 dark:text-neutral-300 mt-2 leading-relaxed">{faq.answer}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
};
