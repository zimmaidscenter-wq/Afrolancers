import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { BellRing, Bot, Briefcase, CheckCircle2, ChevronLeft, ChevronRight, Coins, Languages, Plus, Search, ShieldAlert, Sparkles, Star, X } from 'lucide-react';
import { authFetch, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { notifyFreelancersForJob } from '../lib/jobNotifications';
import { flagContactViolation, inspectContactSharing } from '../lib/contactSafety';
import { calculateProposalTokenCost, logTokenTransaction } from '../lib/monetisation';
import { useAuth } from '../context/AuthContext';
import { usePlatform } from '../context/PlatformContext';
import { useThemeLanguage } from '../context/ThemeLanguageContext';
import { LANGUAGES } from '../lib/i18n';
import { SeoHead } from '../components/SeoHead';
import { CheckoutModal, type CheckoutPayload } from '../components/CheckoutModal';
import type { JobInvitation, JobPosting, Proposal } from '../types/marketplace';

const JOBS_PAGE_SIZE = 8;

export const JobsMarketplacePage: React.FC = () => {
  const { idOrSlug } = useParams<{ idOrSlug?: string }>();
  const [searchParams] = useSearchParams();
  const { firebaseUser, userAccount, publicProfile, isAdmin, refreshAccount } = useAuth();
  const { categories, monetisation, cms, formatMoney } = usePlatform();
  const { language } = useThemeLanguage();
  const navigate = useNavigate();

  const [jobs, setJobs] = useState<JobPosting[]>([]);
  const [selectedJob, setSelectedJob] = useState<JobPosting | null>(null);
  const [jobProposals, setJobProposals] = useState<Proposal[]>([]);
  const [selectedJobInvitation, setSelectedJobInvitation] = useState<JobInvitation | null>(null);
  const [checkoutPayload, setCheckoutPayload] = useState<CheckoutPayload | null>(null);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState(searchParams.get('q') || '');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [countryFilter, setCountryFilter] = useState('');
  const [maxBudgetFilter, setMaxBudgetFilter] = useState('');
  const [page, setPage] = useState(1);
  const [showPostModal, setShowPostModal] = useState(false);
  const [publishingJob, setPublishingJob] = useState(false);
  const [estimatingBudget, setEstimatingBudget] = useState(false);
  const [submittingProposal, setSubmittingProposal] = useState(false);
  const [decisionBusyId, setDecisionBusyId] = useState('');
  const [interviewBusyId, setInterviewBusyId] = useState('');

  // Post Job Form
  const [aiBrief, setAiBrief] = useState('');
  const [aiGeneratingJob, setAiGeneratingJob] = useState(false);
  const [jobTitle, setJobTitle] = useState('');
  const [jobCategory, setJobCategory] = useState(categories[0]?.name || 'Web Development');
  const [jobSubcategory, setJobSubcategory] = useState('');
  const [jobDescription, setJobDescription] = useState('');
  const [jobType, setJobType] = useState<'fixed' | 'hourly' | 'contract'>('fixed');
  const [locationType, setLocationType] = useState<'remote' | 'onsite' | 'hybrid'>('remote');
  const [budgetMin, setBudgetMin] = useState(300);
  const [budgetMax, setBudgetMax] = useState(800);
  const [skillsText, setSkillsText] = useState('');
  const [budgetEstimateNote, setBudgetEstimateNote] = useState('');
  const [postingStatus, setPostingStatus] = useState('');
  const [alertDispatchNote, setAlertDispatchNote] = useState('');

  const selectedJobCatObj = categories.find((c) => c.name === jobCategory);
  const jobSubcategoryOptions = selectedJobCatObj?.subcategories || [];

  useEffect(() => {
    if (jobSubcategoryOptions.length > 0 && !jobSubcategoryOptions.includes(jobSubcategory)) {
      setJobSubcategory(jobSubcategoryOptions[0]);
    } else if (jobSubcategoryOptions.length === 0) {
      setJobSubcategory('');
    }
  }, [jobCategory, jobSubcategoryOptions, jobSubcategory]);

  // Dynamic AI Translation
  const [translatedJobText, setTranslatedJobText] = useState<Record<string, string>>({});
  const [translatingJob, setTranslatingJob] = useState(false);

  // Proposal Form
  const [coverLetter, setCoverLetter] = useState('');
  const [proposedAmount, setProposedAmount] = useState(450);
  const [deliveryDays, setDeliveryDays] = useState(14);
  const [aiGeneratedFlag, setAiGeneratedFlag] = useState(false);
  const [aiProposalBusy, setAiProposalBusy] = useState(false);
  const [proposalMsg, setProposalMsg] = useState('');
  const [interviewQs, setInterviewQs] = useState<Array<{ question: string; focusArea: string; strongAnswerSignals: string }>>([]);

  const loadJobs = async () => {
    setLoading(true);
    try {
      const snap = await getDocs(query(collection(db, 'jobs'), where('status', '==', 'published'), limit(60)));
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as JobPosting));
      setJobs(list);

      if (idOrSlug) {
        const direct = list.find((j) => j.id === idOrSlug || j.slug === idOrSlug);
        if (direct) {
          setSelectedJob(direct);
          setProposedAmount(direct.budgetMin || 300);
        } else {
          try {
            const single = await getDoc(doc(db, 'jobs', idOrSlug));
            if (single.exists()) setSelectedJob({ id: single.id, ...single.data() } as JobPosting);
          } catch {
            // Not accessible
          }
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadJobs();
  }, [idOrSlug]);

  useEffect(() => {
    if (!selectedJob || !firebaseUser) {
      setJobProposals([]);
      setSelectedJobInvitation(null);
      return;
    }
    const fetchProps = async () => {
      try {
        const q =
          selectedJob.clientId === firebaseUser.uid
            ? query(collection(db, 'proposals'), where('jobId', '==', selectedJob.id), where('clientId', '==', firebaseUser.uid), limit(30))
            : query(collection(db, 'proposals'), where('jobId', '==', selectedJob.id), where('freelancerId', '==', firebaseUser.uid), limit(10));
        const snap = await getDocs(q);
        setJobProposals(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Proposal)));

        if (selectedJob.clientId !== firebaseUser.uid) {
          const invSnap = await getDocs(
            query(collection(db, 'jobInvitations'), where('freelancerId', '==', firebaseUser.uid), limit(30)),
          );
          const match = invSnap.docs
            .map((d) => ({ id: d.id, ...d.data() } as JobInvitation))
            .find((inv) => inv.jobId === selectedJob.id);
          setSelectedJobInvitation(match || null);
        } else {
          setSelectedJobInvitation(null);
        }
      } catch {
        setJobProposals([]);
        setSelectedJobInvitation(null);
      }
    };
    fetchProps();
  }, [selectedJob, firebaseUser]);

  const filteredJobs = useMemo(() => {
    const maxBudget = Number(maxBudgetFilter);
    return jobs
      .filter((j) => {
        if (categoryFilter && j.category !== categoryFilter) return false;
        if (typeFilter && j.jobType !== typeFilter) return false;
        if (locationFilter && (j.locationType || 'remote') !== locationFilter) return false;
        if (countryFilter.trim() && !(j.country || 'Remote').toLowerCase().includes(countryFilter.trim().toLowerCase())) {
          return false;
        }
        if (maxBudgetFilter && Number.isFinite(maxBudget) && maxBudget > 0 && j.budgetMin > maxBudget) {
          return false;
        }
        if (search.trim()) {
          const q = search.toLowerCase();
          const hay = [j.title, j.description, j.category, j.subcategory || '', ...(j.requiredSkills || [])].join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)));
  }, [jobs, categoryFilter, typeFilter, locationFilter, countryFilter, maxBudgetFilter, search]);

  useEffect(() => {
    setPage(1);
  }, [categoryFilter, typeFilter, locationFilter, countryFilter, maxBudgetFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filteredJobs.length / JOBS_PAGE_SIZE));
  const pagedJobs = useMemo(
    () => filteredJobs.slice((page - 1) * JOBS_PAGE_SIZE, page * JOBS_PAGE_SIZE),
    [filteredJobs, page],
  );

  const proposalTokenQuote = useMemo(() => {
    if (!selectedJob) return { cost: 0, reason: '' };
    return calculateProposalTokenCost({
      job: selectedJob,
      monetisation,
      invited: Boolean(selectedJobInvitation),
    });
  }, [selectedJob, monetisation, selectedJobInvitation]);

  const handleGenerateJobWithAi = async () => {
    if (!aiBrief.trim()) return;
    setAiGeneratingJob(true);
    setPostingStatus('');
    try {
      const resp = await authFetch('/api/ai/job-description', {
        method: 'POST',
        body: JSON.stringify({ brief: aiBrief, currency: 'USD' }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        setPostingStatus(json.error || 'Could not generate job description.');
        return;
      }
      setJobTitle(json.title || '');
      setJobDescription(json.description || '');
      if (json.category) setJobCategory(json.category);
      if (Array.isArray(json.requiredSkills)) setSkillsText(json.requiredSkills.join(', '));
      if (json.suggestedBudgetMin) setBudgetMin(json.suggestedBudgetMin);
      if (json.suggestedBudgetMax) setBudgetMax(json.suggestedBudgetMax);
    } finally {
      setAiGeneratingJob(false);
    }
  };

  const handleEstimateBudget = async () => {
    setEstimatingBudget(true);
    setBudgetEstimateNote('');
    try {
      const resp = await authFetch('/api/ai/budget-estimator', {
        method: 'POST',
        body: JSON.stringify({
          scope: jobDescription || aiBrief || jobTitle,
          skills: skillsText.split(',').map((s) => s.trim()).filter(Boolean),
          currency: 'USD',
        }),
      });
      const json = await resp.json();
      if (resp.ok) {
        setBudgetMin(json.minBudget || budgetMin);
        setBudgetMax(json.maxBudget || budgetMax);
        setBudgetEstimateNote(`${json.rationale} (${json.disclaimer})`);
      } else {
        setBudgetEstimateNote(json.error || 'Budget estimator unavailable.');
      }
    } catch {
      setBudgetEstimateNote('Could not reach AI budget estimator.');
    } finally {
      setEstimatingBudget(false);
    }
  };

  const handlePublishJob = async (status: 'published' | 'draft') => {
    if (publishingJob) return;
    if (!firebaseUser) {
      navigate('/auth');
      return;
    }
    if (userAccount && !['client', 'company'].includes(userAccount.accountType) && !isAdmin) {
      setPostingStatus('Posting jobs is reserved for Client & Company accounts.');
      return;
    }
    if (!jobTitle.trim() || jobDescription.trim().length < 10) {
      setPostingStatus('Please provide a job title and at least 10 characters of description.');
      return;
    }
    const safety = inspectContactSharing(`${jobTitle}\n${jobDescription}`);
    if (safety.flagged) {
      setPostingStatus(safety.warningMessage);
      await flagContactViolation({
        userId: firebaseUser.uid,
        source: 'job posting form',
        inspection: safety,
      });
      return;
    }
    const id = `job_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const slug =
      jobTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 80) || id;
    const skills = skillsText.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 15);
    const minB = Math.max(0, Number(budgetMin) || 0);
    const maxB = Math.max(minB, Number(budgetMax) || 0);
    const clientName = userAccount?.fullName || firebaseUser.displayName || 'Client';

    setPublishingJob(true);
    try {
      await setDoc(doc(db, 'jobs', id), {
        clientId: firebaseUser.uid,
        clientName,
        title: jobTitle.trim().slice(0, 160),
        slug,
        category: jobCategory,
        subcategory: jobSubcategory.slice(0, 80),
        description: jobDescription.trim().slice(0, 8000),
        requiredSkills: skills,
        experienceLevel: 'intermediate',
        jobType,
        locationType,
        country: userAccount?.country || 'International',
        city: userAccount?.city || '',
        budgetMin: minB,
        budgetMax: maxB,
        currency: 'USD',
        freelancersNeeded: 1,
        featured: false,
        status,
        proposalCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (status === 'published') {
        const res = await notifyFreelancersForJob({
          id,
          title: jobTitle.trim(),
          category: jobCategory,
          requiredSkills: skills,
          budgetMin: minB,
          budgetMax: maxB,
          currency: 'USD',
          clientId: firebaseUser.uid,
          clientName,
        });
        setAlertDispatchNote(
          `Job published! Instant job-alert notifications dispatched to ${res.notifiedCount} published freelancers.`,
        );
      }

      setShowPostModal(false);
      setJobTitle('');
      setJobDescription('');
      await loadJobs();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `jobs/${id}`);
    } finally {
      setPublishingJob(false);
    }
  };

  const consumeAiCredit = async (note: string, refId?: string) => {
    if (!firebaseUser || !userAccount) return true;
    const currentCredits = Number(userAccount.aiCredits ?? 0);
    if (currentCredits < 1) return false;
    try {
      await updateDoc(doc(db, 'users', firebaseUser.uid), {
        aiCredits: currentCredits - 1,
        updatedAt: serverTimestamp(),
      });
      await logTokenTransaction({
        userId: firebaseUser.uid,
        creditType: 'ai_credits',
        action: 'ai_usage',
        delta: -1,
        balanceAfter: currentCredits - 1,
        referenceId: refId || '',
        note,
      });
      await refreshAccount();
    } catch {
      // Non-blocking deduction
    }
    return true;
  };

  const handleTranslateSelectedJob = async () => {
    if (!selectedJob) return;
    if (!firebaseUser) {
      navigate('/auth');
      return;
    }
    if ((userAccount?.aiCredits ?? 0) < 1) {
      setProposalMsg('You need at least 1 AI Credit for translations. Top up AI Credits on the Pricing or Dashboard page.');
      return;
    }
    const targetLangName = LANGUAGES.find((l) => l.code === language)?.label || 'French';
    setTranslatingJob(true);
    try {
      const resp = await authFetch('/api/ai/translate', {
        method: 'POST',
        body: JSON.stringify({
          text: `${selectedJob.title}\n\n${selectedJob.description}`,
          targetLanguage: targetLangName,
        }),
      });
      const json = await resp.json();
      if (resp.ok && json.translatedText) {
        setTranslatedJobText((prev) => ({
          ...prev,
          [selectedJob.id]: json.translatedText,
        }));
        await consumeAiCredit(`AI Translation (${targetLangName}) for "${selectedJob.title}"`, selectedJob.id);
      }
    } finally {
      setTranslatingJob(false);
    }
  };

  const handleGenerateProposalWithAi = async () => {
    if (!selectedJob || !firebaseUser) return;
    if ((userAccount?.aiCredits ?? 0) < 1) {
      setProposalMsg('Out of AI Credits for AI Proposal Writer. Purchase an AI Credit pack (Proposal Tokens are kept separate for job bids).');
      return;
    }
    setAiProposalBusy(true);
    setProposalMsg('');
    try {
      const resp = await authFetch('/api/ai/proposal', {
        method: 'POST',
        body: JSON.stringify({
          jobTitle: selectedJob.title,
          jobDescription: selectedJob.description,
          jobBudget: `${selectedJob.budgetMin}-${selectedJob.budgetMax}`,
          currency: selectedJob.currency,
          freelancerProfile: publicProfile || { displayName: userAccount?.fullName },
        }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        setProposalMsg(json.error || 'AI proposal generator unavailable.');
        return;
      }
      setCoverLetter(json.coverLetter || '');
      if (json.suggestedAmount) setProposedAmount(json.suggestedAmount);
      if (json.suggestedDeliveryDays) setDeliveryDays(json.suggestedDeliveryDays);
      setAiGeneratedFlag(true);
      await consumeAiCredit(`AI Proposal Draft for "${selectedJob.title}"`, selectedJob.id);
      setProposalMsg('Draft generated (1 AI Credit used). Review and edit before submitting with Proposal Tokens.');
    } finally {
      setAiProposalBusy(false);
    }
  };

  const handleSubmitProposal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingProposal) return;
    if (!firebaseUser || !selectedJob) {
      navigate('/auth');
      return;
    }
    if (selectedJob.status !== 'published') {
      setProposalMsg('Proposals can only be submitted to open published jobs.');
      return;
    }
    if (selectedJob.clientId === firebaseUser.uid) {
      setProposalMsg('You cannot submit a proposal to your own job.');
      return;
    }
    if (userAccount && userAccount.accountType !== 'freelancer' && !isAdmin) {
      setProposalMsg('Submitting proposals is reserved for Freelancer accounts.');
      return;
    }
    if (jobProposals.some((p) => p.status !== 'withdrawn')) {
      setProposalMsg('You have already submitted an active proposal for this job.');
      return;
    }
    if (coverLetter.trim().length < 10) {
      setProposalMsg('Please write at least 10 characters in your proposal.');
      return;
    }
    const safety = inspectContactSharing(coverLetter);
    if (safety.flagged) {
      setProposalMsg(safety.warningMessage);
      await flagContactViolation({
        userId: firebaseUser.uid,
        source: `proposal for job ${selectedJob.id}`,
        inspection: safety,
      });
      return;
    }

    const tokenCost = proposalTokenQuote.cost;
    const currentTokens = Number(userAccount?.proposalTokens ?? 0);
    if (tokenCost > 0 && currentTokens < tokenCost) {
      setProposalMsg(
        `This job requires ${tokenCost} Proposal Tokens, and your balance is ${currentTokens}. Top up Proposal Tokens below to continue.`,
      );
      return;
    }

    setSubmittingProposal(true);
    const propId = `prop_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'proposals', propId), {
        jobId: selectedJob.id,
        jobTitle: selectedJob.title,
        clientId: selectedJob.clientId,
        freelancerId: firebaseUser.uid,
        freelancerName: userAccount?.fullName || firebaseUser.displayName || 'Freelancer',
        freelancerHeadline: publicProfile?.headline || 'Marketplace Specialist',
        coverLetter: coverLetter.trim().slice(0, 6000),
        proposedAmount: Number(proposedAmount) || 100,
        currency: selectedJob.currency || 'USD',
        deliveryDays: Number(deliveryDays) || 7,
        sampleLinks: [],
        aiGenerated: aiGeneratedFlag,
        tokenCost,
        invited: Boolean(selectedJobInvitation),
        tokensRefunded: false,
        status: 'submitted',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (tokenCost > 0) {
        batch.update(doc(db, 'users', firebaseUser.uid), {
          proposalTokens: currentTokens - tokenCost,
          updatedAt: serverTimestamp(),
        });
      }

      if (selectedJobInvitation) {
        batch.update(doc(db, 'jobInvitations', selectedJobInvitation.id), {
          status: 'accepted',
        });
      }

      await batch.commit();

      if (tokenCost > 0) {
        await logTokenTransaction({
          userId: firebaseUser.uid,
          creditType: 'proposal_tokens',
          action: 'job_application',
          delta: -tokenCost,
          balanceAfter: currentTokens - tokenCost,
          referenceId: selectedJob.id,
          note: `Applied to "${selectedJob.title}" (${tokenCost} Proposal Tokens).`,
        });
      }

      await refreshAccount();

      try {
        await updateDoc(doc(db, 'jobs', selectedJob.id), {
          proposalCount: increment(1),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Client-owned field increment restricted to client; proposal saved cleanly
      }
      await setDoc(doc(db, 'notifications', `notif_${propId}`), {
        userId: selectedJob.clientId,
        title: 'New Job Proposal Received',
        body: `${userAccount?.fullName || 'A freelancer'} applied for "${selectedJob.title}".`,
        type: 'proposal',
        link: `/jobs/${selectedJob.id}`,
        read: false,
        createdAt: serverTimestamp(),
      });
      setCoverLetter('');
      setProposalMsg(
        tokenCost === 0
          ? 'Proposal submitted (0 Proposal Tokens — invited).'
          : `Proposal submitted (${tokenCost} Proposal Tokens used).`,
      );
      const snap = await getDocs(
        query(collection(db, 'proposals'), where('jobId', '==', selectedJob.id), where('freelancerId', '==', firebaseUser.uid), limit(10)),
      );
      setJobProposals(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Proposal)));
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `proposals/${propId}`);
    } finally {
      setSubmittingProposal(false);
    }
  };

  const handleCloseJobAndNotifyRefund = async (job: JobPosting) => {
    if (!firebaseUser || job.clientId !== firebaseUser.uid) return;
    try {
      await updateDoc(doc(db, 'jobs', job.id), {
        status: 'closed',
        updatedAt: serverTimestamp(),
      });
      for (const p of jobProposals) {
        if (p.tokenCost && p.tokenCost > 0 && !p.tokensRefunded && p.status !== 'accepted') {
          try {
            await setDoc(doc(db, 'notifications', `refn_${p.id}_${Date.now()}`), {
              userId: p.freelancerId,
              title: `Proposal Token Refund Available (+${p.tokenCost})`,
              body: `"${job.title}" was closed by the client. Open your Dashboard to claim your +${p.tokenCost} Proposal Token refund.`,
              type: 'tokens',
              link: '/dashboard?tab=finance',
              read: false,
              createdAt: serverTimestamp(),
            });
          } catch {
            // Non-blocking notification
          }
        }
      }
      setAlertDispatchNote(`Job "${job.title}" closed. Unused applicant Proposal Tokens are eligible for automatic refund.`);
      setSelectedJob(null);
      await loadJobs();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `jobs/${job.id}`);
    }
  };

  const handleProposalDecision = async (proposal: Proposal, nextStatus: Proposal['status']) => {
    if (!firebaseUser || !selectedJob || decisionBusyId) return;
    if (nextStatus === 'accepted' && (selectedJob.status !== 'published' || proposal.status === 'accepted')) {
      setAlertDispatchNote('This job has already been awarded or is no longer open for hiring.');
      return;
    }
    setDecisionBusyId(proposal.id);
    try {
      await updateDoc(doc(db, 'proposals', proposal.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      if (nextStatus === 'accepted') {
        const projectId = `proj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        await setDoc(doc(db, 'projects', projectId), {
          jobId: selectedJob.id,
          proposalId: proposal.id,
          title: selectedJob.title,
          description: selectedJob.description.slice(0, 3500),
          clientId: selectedJob.clientId,
          clientName: selectedJob.clientName,
          freelancerId: proposal.freelancerId,
          freelancerName: proposal.freelancerName || 'Freelancer',
          budget: proposal.proposedAmount,
          currency: proposal.currency,
          status: 'active',
          progressPercent: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await setDoc(doc(db, 'projects', projectId, 'milestones', `ms_${Date.now()}`), {
          projectId,
          title: 'Initial Project Milestone',
          description: 'Primary deliverable per accepted proposal.',
          amount: proposal.proposedAmount,
          currency: proposal.currency,
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        try {
          await updateDoc(doc(db, 'jobs', selectedJob.id), {
            status: 'in_progress',
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Non-blocking job status transition
        }
        await setDoc(doc(db, 'notifications', `notif_${projectId}`), {
          userId: proposal.freelancerId,
          title: 'Proposal Accepted — Workspace Ready',
          body: `You were hired for "${selectedJob.title}". Open your project workspace to start.`,
          type: 'hire',
          link: `/projects/${projectId}`,
          read: false,
          createdAt: serverTimestamp(),
        });
        navigate(`/projects/${projectId}`);
        return;
      }
      setJobProposals((prev) => prev.map((p) => (p.id === proposal.id ? { ...p, status: nextStatus } : p)));
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `proposals/${proposal.id}`);
    } finally {
      setDecisionBusyId('');
    }
  };

  const handleGenerateInterview = async (p: Proposal) => {
    if (!selectedJob || interviewBusyId) return;
    setInterviewBusyId(p.id);
    try {
      const resp = await authFetch('/api/ai/interview-questions', {
        method: 'POST',
        body: JSON.stringify({
          jobTitle: selectedJob.title,
          jobDescription: selectedJob.description,
          candidateHeadline: p.freelancerHeadline,
        }),
      });
      const json = await resp.json();
      if (resp.ok) {
        setInterviewQs(json.questions || []);
      } else {
        setAlertDispatchNote(json.error || 'Could not generate interview questions right now.');
      }
    } catch {
      setAlertDispatchNote('Network error generating interview questions.');
    } finally {
      setInterviewBusyId('');
    }
  };

  const pageCms = cms.pages?.jobs;

  return (
    <div className="bg-[#F5F5F5] dark:bg-neutral-950 min-h-screen py-10 transition-colors">
      <SeoHead
        title={pageCms?.seoTitle || 'Find Jobs & Projects'}
        description={
          pageCms?.seoDescription ||
          'Browse fixed-price, hourly, and contract freelance opportunities on Afro-Lancers.com.'
        }
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-[var(--brand-accent)]">{pageCms?.kicker || 'Job Marketplace'}</p>
            <h1 className="font-display text-3xl font-bold text-[#111111] dark:text-white">
              {pageCms?.title || 'Open Projects & Contracts'}
            </h1>
            {pageCms?.subtitle && (
              <p className="text-sm text-neutral-600 dark:text-neutral-300 max-w-2xl">{pageCms.subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              if (!firebaseUser) {
                navigate('/auth');
                return;
              }
              if (userAccount && !['client', 'company'].includes(userAccount.accountType) && !isAdmin) {
                setAlertDispatchNote('Posting jobs is reserved for Client & Company accounts. Freelancers can apply to open projects below.');
                return;
              }
              setShowPostModal(true);
            }}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-white text-sm font-semibold rounded-xl transition-colors self-start shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{pageCms?.ctaLabel || 'Post a Job'}</span>
          </button>
        </div>

        {alertDispatchNote && (
          <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs font-medium text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2">
              <BellRing className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>{alertDispatchNote}</span>
            </span>
            <button type="button" onClick={() => setAlertDispatchNote('')} className="text-xs underline shrink-0">
              Dismiss
            </button>
          </div>
        )}

        {/* Filters */}
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="lg:col-span-2 relative">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search jobs, skills, keywords..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:border-[var(--brand-accent)]"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.name}>{c.name}</option>
            ))}
          </select>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
          >
            <option value="">All Job Types</option>
            <option value="fixed">Fixed Price</option>
            <option value="hourly">Hourly</option>
            <option value="contract">Contract</option>
          </select>
          <select
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
          >
            <option value="">All Locations</option>
            <option value="remote">Remote</option>
            <option value="hybrid">Hybrid</option>
            <option value="onsite">On-site</option>
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={countryFilter}
              onChange={(e) => setCountryFilter(e.target.value)}
              placeholder="Country"
              className="px-2.5 py-2 text-sm bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg"
            />
            <input
              type="number"
              min="0"
              value={maxBudgetFilter}
              onChange={(e) => setMaxBudgetFilter(e.target.value)}
              placeholder="Max $"
              className="px-2.5 py-2 text-sm font-mono bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Job List */}
          <div className="lg:col-span-6 space-y-4">
            {loading ? (
              <div className="h-48 bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-200 dark:border-neutral-800 animate-pulse" />
            ) : filteredJobs.length === 0 ? (
              <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-10 text-center space-y-3">
                <Briefcase className="w-8 h-8 text-neutral-400 mx-auto" />
                <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">No jobs match your filters</h2>
                <p className="text-xs text-neutral-600 dark:text-neutral-400">
                  Post a job to receive proposals from verified freelancers.
                </p>
              </div>
            ) : (
              <>
                {pagedJobs.map((job) => (
                  <button
                    key={job.id}
                    type="button"
                    onClick={() => {
                      setSelectedJob(job);
                      setProposedAmount(job.budgetMin || 300);
                      setProposalMsg('');
                    }}
                    className={`w-full text-left p-5 rounded-2xl border transition-colors ${
                      selectedJob?.id === job.id
                        ? 'bg-white dark:bg-neutral-900 border-[#111111] dark:border-white shadow-sm'
                        : 'bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 hover:border-neutral-400 dark:hover:border-neutral-600'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
                      <span>
                        {job.category}
                        {job.subcategory ? ` / ${job.subcategory}` : ''} &middot; {job.jobType} &middot; {job.locationType || 'remote'}
                      </span>
                      {job.featured && <span className="text-[var(--brand-accent)] font-semibold">Featured</span>}
                    </div>
                    <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white mt-1.5">{job.title}</h2>
                    <p className="text-xs text-neutral-600 dark:text-neutral-300 mt-1.5 line-clamp-2">{job.description}</p>
                    <div className="mt-4 pt-3 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between text-xs">
                      <span className="font-mono font-bold text-[#111111] dark:text-white tabular-nums">
                        {formatMoney(job.budgetMin, job.currency)} &ndash; {formatMoney(job.budgetMax, job.currency)}
                      </span>
                      <span className="text-neutral-500 dark:text-neutral-400">{job.clientName}</span>
                    </div>
                  </button>
                ))}
                {totalPages > 1 && (
                  <div className="flex items-center justify-between pt-2 text-xs">
                    <span className="text-neutral-500 dark:text-neutral-400 font-mono">
                      Page {page} of {totalPages} ({filteredJobs.length} jobs)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={page <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 disabled:opacity-40"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        <span>Prev</span>
                      </button>
                      <button
                        type="button"
                        disabled={page >= totalPages}
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 disabled:opacity-40"
                      >
                        <span>Next</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Job Detail & Proposals Panel */}
          <div className="lg:col-span-6">
            {!selectedJob ? (
              <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-10 text-center text-sm text-neutral-500 dark:text-neutral-400">
                Select a job posting to view full requirements, translate into your language, submit a proposal, or manage candidates.
              </div>
            ) : (
              <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-6">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      {selectedJob.category}
                      {selectedJob.subcategory ? ` / ${selectedJob.subcategory}` : ''} &middot; {selectedJob.jobType} &middot; {selectedJob.country || 'Remote'}
                    </p>
                    <h2 className="font-display text-2xl font-bold text-[#111111] dark:text-white mt-1">
                      {selectedJob.title}
                    </h2>
                    <p className="font-mono text-base font-bold text-[var(--brand-accent)] mt-2 tabular-nums">
                      Budget: {formatMoney(selectedJob.budgetMin, selectedJob.currency)} &ndash; {formatMoney(selectedJob.budgetMax, selectedJob.currency)}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={translatingJob}
                    onClick={handleTranslateSelectedJob}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-neutral-200 dark:border-neutral-700 rounded-lg hover:bg-[#F5F5F5] dark:hover:bg-neutral-800 text-[#111111] dark:text-neutral-200 shrink-0"
                  >
                    <Languages className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                    <span>{translatingJob ? 'Translating...' : `Translate (${language.toUpperCase()})`}</span>
                  </button>
                </div>

                <p className="text-sm text-neutral-700 dark:text-neutral-300 leading-relaxed whitespace-pre-line">
                  {selectedJob.description}
                </p>

                {translatedJobText[selectedJob.id] && (
                  <div className="p-4 rounded-xl bg-[#F5F5F5] dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs space-y-1.5">
                    <p className="font-semibold text-[var(--brand-accent)]">
                      AI Translation ({language.toUpperCase()})
                    </p>
                    <p className="text-neutral-700 dark:text-neutral-200 whitespace-pre-line leading-relaxed">
                      {translatedJobText[selectedJob.id]}
                    </p>
                  </div>
                )}

                {selectedJob.requiredSkills && selectedJob.requiredSkills.length > 0 && (
                  <p className="text-xs text-neutral-600 dark:text-neutral-300">
                    <span className="font-semibold text-[#111111] dark:text-white">Skills: </span>
                    {selectedJob.requiredSkills.join(' · ')}
                  </p>
                )}

                {/* Client View: Manage Received Proposals & Job Promotion */}
                {firebaseUser && selectedJob.clientId === firebaseUser.uid ? (
                  <div className="pt-4 border-t border-neutral-200 dark:border-neutral-800 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-[#F5F5F5] dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800">
                      <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                        Manage Listing ({selectedJob.featured ? 'Featured Active' : 'Standard'})
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {!selectedJob.featured && (
                          <button
                            type="button"
                            onClick={() =>
                              setCheckoutPayload({
                                type: 'featured_listing',
                                referenceId: selectedJob.id,
                                title: `Feature Job: ${selectedJob.title}`,
                                subtotal: monetisation.featuredJobPrice,
                                currency: 'USD',
                                metaNote: 'Pins your job to the top of Job Marketplace search & job alert highlights.',
                              })
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#111111] dark:bg-white text-white dark:text-[#111111] text-xs font-semibold rounded-lg"
                          >
                            <Star className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                            <span>Feature Job ({formatMoney(monetisation.featuredJobPrice, 'USD')})</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleCloseJobAndNotifyRefund(selectedJob)}
                          className="px-3 py-1.5 text-xs font-semibold border border-red-300 dark:border-red-900 text-red-700 dark:text-red-300 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/30"
                        >
                          Cancel / Close Job (Refund Tokens)
                        </button>
                      </div>
                    </div>
                    <h3 className="font-display text-lg font-bold text-[#111111] dark:text-white">
                      Received Proposals ({jobProposals.length})
                    </h3>
                    {jobProposals.length === 0 ? (
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">No proposals submitted yet.</p>
                    ) : (
                      <div className="space-y-3">
                        {jobProposals.map((p) => (
                          <div
                            key={p.id}
                            className="p-4 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-[#F5F5F5] dark:bg-neutral-950 space-y-2"
                          >
                            <div className="flex items-center justify-between text-xs">
                              <Link
                                to={`/profile/${p.freelancerId}`}
                                className="font-bold text-[#111111] dark:text-white hover:text-[var(--brand-accent)]"
                              >
                                {p.freelancerName || 'Freelancer'}
                              </Link>
                              <span className="font-mono font-semibold text-[#111111] dark:text-white tabular-nums">
                                {formatMoney(p.proposedAmount, p.currency)} &middot; {p.deliveryDays}d &middot; {p.status}
                              </span>
                            </div>
                            <p className="text-xs text-neutral-700 dark:text-neutral-300 whitespace-pre-line">{p.coverLetter}</p>
                            <div className="flex flex-wrap gap-2 pt-2">
                              <button
                                type="button"
                                disabled={Boolean(decisionBusyId)}
                                onClick={() => handleProposalDecision(p, 'shortlisted')}
                                className="px-3 py-1.5 text-xs font-semibold bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-[#111111] dark:text-white rounded-lg hover:border-[#111111] dark:hover:border-white disabled:opacity-50"
                              >
                                {p.status === 'shortlisted' ? 'Shortlisted' : 'Shortlist'}
                              </button>
                              <button
                                type="button"
                                disabled={interviewBusyId === p.id}
                                onClick={() => handleGenerateInterview(p)}
                                className="px-3 py-1.5 text-xs font-semibold bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-[#111111] dark:text-white rounded-lg hover:border-[#111111] dark:hover:border-white disabled:opacity-50"
                              >
                                {interviewBusyId === p.id ? 'Drafting...' : 'AI Interview Questions'}
                              </button>
                              <button
                                type="button"
                                disabled={Boolean(decisionBusyId) || selectedJob.status !== 'published' || p.status === 'accepted'}
                                onClick={() => handleProposalDecision(p, 'accepted')}
                                className="px-3 py-1.5 text-xs font-semibold bg-[var(--brand-accent)] text-white rounded-lg hover:bg-[var(--brand-accent-hover)] disabled:opacity-50"
                              >
                                {decisionBusyId === p.id ? 'Opening...' : p.status === 'accepted' ? 'Hired' : 'Hire & Open Workspace'}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {interviewQs.length > 0 && (
                      <div className="p-4 rounded-xl bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-2">
                        <p className="text-xs font-bold text-[#111111] dark:text-white">AI Interview Guide</p>
                        {interviewQs.map((q, i) => (
                          <div key={i} className="text-xs space-y-0.5 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                            <p className="font-semibold text-[#111111] dark:text-white">{i + 1}. {q.question}</p>
                            <p className="text-neutral-500 dark:text-neutral-400">Look for: {q.strongAnswerSignals}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  /* Freelancer View: Submit Proposal */
                  <form onSubmit={handleSubmitProposal} className="pt-4 border-t border-neutral-200 dark:border-neutral-800 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-lg font-bold text-[#111111] dark:text-white">
                        Submit Your Proposal
                      </h3>
                      <button
                        type="button"
                        disabled={aiProposalBusy}
                        onClick={handleGenerateProposalWithAi}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#111111] dark:bg-neutral-800 text-white rounded-lg hover:bg-[#202020] disabled:opacity-50"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                        <span>{aiProposalBusy ? 'Drafting...' : 'Generate Proposal with AI'}</span>
                      </button>
                    </div>

                    <textarea
                      rows={5}
                      required
                      value={coverLetter}
                      onChange={(e) => setCoverLetter(e.target.value)}
                      placeholder="Explain your relevant experience, approach, and milestones..."
                      className="w-full p-3 text-sm bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-xl focus:outline-none focus:border-[var(--brand-accent)]"
                    />

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                          Proposed Amount ({selectedJob.currency})
                        </label>
                        <input
                          type="number"
                          min="1"
                          required
                          value={proposedAmount}
                          onChange={(e) => setProposedAmount(Number(e.target.value))}
                          className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                          Delivery Timeline (days)
                        </label>
                        <input
                          type="number"
                          min="1"
                          required
                          value={deliveryDays}
                          onChange={(e) => setDeliveryDays(Number(e.target.value))}
                          className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg"
                        />
                      </div>
                    </div>

                    {(() => {
                      const livePropWarn = inspectContactSharing(coverLetter);
                      if (!livePropWarn.flagged) return null;
                      return (
                        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[var(--brand-accent)]" />
                          <span>{livePropWarn.warningMessage}</span>
                        </div>
                      );
                    })()}

                    <div className="p-3.5 rounded-xl bg-[#F5F5F5] dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="space-y-0.5">
                        <p className="font-semibold text-[#111111] dark:text-white inline-flex items-center gap-1.5">
                          <Coins className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                          <span>
                            Application Cost:{' '}
                            {proposalTokenQuote.cost === 0
                              ? '0 Proposal Tokens (Invited)'
                              : `${proposalTokenQuote.cost} Proposal Tokens`}
                          </span>
                        </p>
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                          {proposalTokenQuote.reason} &middot; Refunded automatically if client cancels or admin removes job.
                        </p>
                      </div>
                      {firebaseUser && (
                        <div className="text-right">
                          <p className="font-mono font-bold text-[#111111] dark:text-white tabular-nums">
                            {userAccount?.proposalTokens ?? 0} Proposal Tokens
                          </p>
                          <Link
                            to="/pricing#proposal-tokens"
                            className="text-[11px] font-semibold text-[var(--brand-accent)] hover:underline"
                          >
                            + Top Up Proposal Tokens
                          </Link>
                        </div>
                      )}
                    </div>

                    {proposalMsg && (
                      <div className={`text-xs font-medium ${proposalMsg.startsWith('Trust & Safety') ? 'p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300' : 'text-[#111111] dark:text-white'}`}>
                        <p>{proposalMsg}</p>
                        {proposalMsg.includes('Top up Proposal Tokens') && (
                          <Link to="/pricing#proposal-tokens" className="inline-block mt-1 font-bold text-[var(--brand-accent)] underline">
                            Buy Proposal Token Packs (from $1.00) &rarr;
                          </Link>
                        )}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={submittingProposal}
                      className="w-full py-3 bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-white text-sm font-semibold rounded-xl transition-colors disabled:opacity-50"
                    >
                      {submittingProposal
                        ? 'Submitting Proposal...'
                        : proposalTokenQuote.cost === 0
                        ? 'Submit Free Invited Proposal'
                        : `Submit Proposal (${proposalTokenQuote.cost} Proposal Tokens)`}
                    </button>

                    {jobProposals.length > 0 && (
                      <div className="pt-3 border-t border-neutral-100 dark:border-neutral-800 space-y-2">
                        <p className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">Your Submitted Proposals</p>
                        {jobProposals.map((p) => (
                          <div key={p.id} className="flex items-center justify-between text-xs p-2.5 bg-[#F5F5F5] dark:bg-neutral-950 rounded-lg">
                            <span className="font-mono text-[#111111] dark:text-white">
                              {formatMoney(p.proposedAmount, p.currency)} &middot; {p.deliveryDays}d
                            </span>
                            <span className="inline-flex items-center gap-1 font-semibold capitalize text-[#111111] dark:text-white">
                              <CheckCircle2 className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                              {p.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </form>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Post Job Modal */}
      {showPostModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl max-w-2xl w-full p-6 max-h-[90vh] overflow-y-auto space-y-5">
            <div className="flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800 pb-3">
              <h2 className="font-display text-xl font-bold text-[#111111] dark:text-white">Post a New Job</h2>
              <button
                type="button"
                onClick={() => setShowPostModal(false)}
                className="p-1.5 rounded-lg hover:bg-[#F5F5F5] dark:hover:bg-neutral-800 text-[#111111] dark:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* AI Job Description Generator */}
            <div className="bg-[#F5F5F5] dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111111] dark:text-white">
                <Bot className="w-4 h-4 text-[var(--brand-accent)]" />
                <span>AI Job Description Generator</span>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={aiBrief}
                  onChange={(e) => setAiBrief(e.target.value)}
                  placeholder="Describe what you need (e.g. Build a React + Stripe e-commerce portal in 3 weeks)..."
                  className="flex-1 bg-white dark:bg-neutral-900 text-[#111111] dark:text-white px-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg"
                />
                <button
                  type="button"
                  disabled={aiGeneratingJob}
                  onClick={handleGenerateJobWithAi}
                  className="px-4 py-2 bg-[#111111] dark:bg-white text-white dark:text-[#111111] text-xs font-semibold rounded-lg whitespace-nowrap"
                >
                  {aiGeneratingJob ? 'Drafting...' : 'Draft with AI'}
                </button>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Job Title *</label>
                <input
                  type="text"
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  placeholder="e.g. Senior React & Payment Integration Engineer"
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Category</label>
                  <select
                    value={jobCategory}
                    onChange={(e) => setJobCategory(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                  >
                    {categories.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Subcategory / Specialty</label>
                  <select
                    value={jobSubcategory}
                    onChange={(e) => setJobSubcategory(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                  >
                    {jobSubcategoryOptions.length === 0 ? (
                      <option value="">General</option>
                    ) : (
                      jobSubcategoryOptions.map((sub) => (
                        <option key={sub} value={sub}>{sub}</option>
                      ))
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Job Type</label>
                  <select
                    value={jobType}
                    onChange={(e) => setJobType(e.target.value as 'fixed' | 'hourly' | 'contract')}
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
                    value={locationType}
                    onChange={(e) => setLocationType(e.target.value as 'remote' | 'onsite' | 'hybrid')}
                    className="w-full px-3 py-2 text-sm border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                  >
                    <option value="remote">Remote</option>
                    <option value="hybrid">Hybrid</option>
                    <option value="onsite">On-site</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Description *</label>
                <textarea
                  rows={5}
                  value={jobDescription}
                  onChange={(e) => setJobDescription(e.target.value)}
                  className="w-full p-3 text-sm bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  Required Skills (comma-separated)
                </label>
                <input
                  type="text"
                  value={skillsText}
                  onChange={(e) => setSkillsText(e.target.value)}
                  placeholder="React, TypeScript, Node.js, UI Design"
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Min Budget (USD)</label>
                  <input
                    type="number"
                    value={budgetMin}
                    onChange={(e) => setBudgetMin(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Max Budget (USD)</label>
                  <input
                    type="number"
                    value={budgetMax}
                    onChange={(e) => setBudgetMax(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg"
                  />
                </div>
                <button
                  type="button"
                  disabled={estimatingBudget}
                  onClick={handleEstimateBudget}
                  className="px-3 py-2 text-xs font-semibold border border-neutral-300 dark:border-neutral-700 text-[#111111] dark:text-white rounded-lg hover:bg-[#F5F5F5] dark:hover:bg-neutral-800 disabled:opacity-50"
                >
                  {estimatingBudget ? 'Estimating...' : 'AI Estimate Budget'}
                </button>
              </div>
              {(() => {
                const liveJobWarn = inspectContactSharing(`${jobTitle}\n${jobDescription}`);
                if (!liveJobWarn.flagged) return null;
                return (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[var(--brand-accent)]" />
                    <span>{liveJobWarn.warningMessage}</span>
                  </div>
                );
              })()}
              {budgetEstimateNote && <p className="text-xs text-neutral-600 dark:text-neutral-400">{budgetEstimateNote}</p>}
              {postingStatus && <p className="text-xs font-semibold text-[var(--brand-accent)]">{postingStatus}</p>}
            </div>

            <div className="flex justify-end gap-3 pt-2 border-t border-neutral-100 dark:border-neutral-800">
              <button
                type="button"
                disabled={publishingJob}
                onClick={() => handlePublishJob('draft')}
                className="px-4 py-2.5 text-xs font-semibold border border-neutral-300 dark:border-neutral-700 text-[#111111] dark:text-white rounded-xl hover:bg-[#F5F5F5] dark:hover:bg-neutral-800 disabled:opacity-50"
              >
                Save Draft
              </button>
              <button
                type="button"
                disabled={publishingJob}
                onClick={() => handlePublishJob('published')}
                className="px-5 py-2.5 text-xs font-semibold bg-[var(--brand-accent)] text-white rounded-xl hover:bg-[var(--brand-accent-hover)] disabled:opacity-50"
              >
                {publishingJob ? 'Publishing...' : 'Publish & Notify Freelancers'}
              </button>
            </div>
          </div>
        </div>
      )}

      <CheckoutModal
        open={Boolean(checkoutPayload)}
        payload={checkoutPayload}
        onClose={() => setCheckoutPayload(null)}
        onVerified={async () => {
          if (checkoutPayload?.type === 'featured_listing' && checkoutPayload.referenceId) {
            if (isAdmin) {
              await updateDoc(doc(db, 'jobs', checkoutPayload.referenceId), {
                featured: true,
                updatedAt: serverTimestamp(),
              });
              await loadJobs();
              setAlertDispatchNote('Featured job boost activated!');
            } else {
              setAlertDispatchNote('Featured job payment verified and queued for activation!');
            }
            setCheckoutPayload(null);
          }
        }}
      />
    </div>
  );
};
