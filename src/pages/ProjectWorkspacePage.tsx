import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  ListTodo,
  MessageSquare,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  Star,
} from 'lucide-react';
import { authFetch, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { flagContactViolation, inspectContactSharing } from '../lib/contactSafety';
import { safeHttpUrl } from '../lib/urlSafety';
import { useAuth } from '../context/AuthContext';
import { usePlatform } from '../context/PlatformContext';
import { SeoHead } from '../components/SeoHead';
import { CheckoutModal, type CheckoutPayload } from '../components/CheckoutModal';
import { FileUploadButton } from '../components/FileUploadButton';
import type { DisputeRecord, Milestone, Project, ProjectTask, Review } from '../types/marketplace';

interface AiPmPlan {
  progressSummary: string;
  suggestedTasks: Array<{ title: string; priority: 'low' | 'medium' | 'high' }>;
  suggestedMilestones: Array<{ title: string; description: string; percentage: number }>;
  risks: string[];
}

export const ProjectWorkspacePage: React.FC = () => {
  const { projectId } = useParams<{ projectId: string }>();
  const { firebaseUser, userAccount, isAdmin } = useAuth();
  const { formatMoney } = usePlatform();
  const navigate = useNavigate();

  const [project, setProject] = useState<Project | null>(null);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [tasks, setTasks] = useState<ProjectTask[]>([]);
  const [disputes, setDisputes] = useState<DisputeRecord[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusMessage, setStatusMessage] = useState('');

  // Milestone create & deliverable forms
  const [msTitle, setMsTitle] = useState('');
  const [msDesc, setMsDesc] = useState('');
  const [msAmount, setMsAmount] = useState(100);
  const [msDueDate, setMsDueDate] = useState('');
  const [deliverableNotes, setDeliverableNotes] = useState<Record<string, string>>({});
  const [deliverableUrls, setDeliverableUrls] = useState<Record<string, string>>({});
  const [revisionNotes, setRevisionNotes] = useState<Record<string, string>>({});

  // Task create form
  const [taskTitle, setTaskTitle] = useState('');
  const [taskPriority, setTaskPriority] = useState<'low' | 'medium' | 'high'>('medium');

  // AI Project Manager
  const [aiPmBusy, setAiPmBusy] = useState(false);
  const [aiPlan, setAiPlan] = useState<AiPmPlan | null>(null);

  // Checkout Modal for paying / funding milestone
  const [checkoutPayload, setCheckoutPayload] = useState<CheckoutPayload | null>(null);
  const [activePaymentMilestone, setActivePaymentMilestone] = useState<Milestone | null>(null);
  const [safetyWarning, setSafetyWarning] = useState('');

  // Review form
  const [reviewOverall, setReviewOverall] = useState(5);
  const [reviewComm, setReviewComm] = useState(5);
  const [reviewQual, setReviewQual] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);
  const [creatingMilestone, setCreatingMilestone] = useState(false);
  const [msActionBusyId, setMsActionBusyId] = useState('');

  // Dispute form
  const [showDisputeBox, setShowDisputeBox] = useState(false);
  const [disputeReason, setDisputeReason] = useState('');
  const [disputeAiBusy, setDisputeAiBusy] = useState(false);
  const [disputeAiSummary, setDisputeAiSummary] = useState('');

  const loadWorkspace = useCallback(async () => {
    if (!projectId || !firebaseUser) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const projSnap = await getDoc(doc(db, 'projects', projectId));
      if (!projSnap.exists()) {
        setProject(null);
        setLoading(false);
        return;
      }
      const projData = { id: projSnap.id, ...projSnap.data() } as Project;
      setProject(projData);

      const [msSnap, taskSnap, revSnap, dispSnap] = await Promise.all([
        getDocs(collection(db, 'projects', projectId, 'milestones')),
        getDocs(collection(db, 'projects', projectId, 'tasks')),
        getDocs(query(collection(db, 'reviews'), where('referenceId', '==', projectId), limit(10))),
        getDocs(query(collection(db, 'disputes'), where('referenceId', '==', projectId), limit(5))),
      ]);
      setMilestones(msSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Milestone)));
      setTasks(taskSnap.docs.map((d) => ({ id: d.id, ...d.data() } as ProjectTask)));
      setReviews(revSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Review)));
      setDisputes(dispSnap.docs.map((d) => ({ id: d.id, ...d.data() } as DisputeRecord)));
    } catch (err) {
      console.warn('Workspace load warning:', err);
    } finally {
      setLoading(false);
    }
  }, [projectId, firebaseUser]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const isClient = Boolean(firebaseUser && project && project.clientId === firebaseUser.uid);
  const isFreelancer = Boolean(firebaseUser && project && project.freelancerId === firebaseUser.uid);
  const canAccess = isClient || isFreelancer || isAdmin;

  const syncProgress = async (nextTasks: ProjectTask[]) => {
    if (!project || nextTasks.length === 0 || project.status === 'completed') return;
    const completedCount = nextTasks.filter((t) => t.completed).length;
    const pct = Math.round((completedCount / nextTasks.length) * 100);
    try {
      await updateDoc(doc(db, 'projects', project.id), {
        progressPercent: pct,
        updatedAt: serverTimestamp(),
      });
      setProject((prev) => (prev ? { ...prev, progressPercent: pct } : prev));
    } catch {
      // Non-blocking progress sync
    }
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!project || !taskTitle.trim()) return;
    const taskId = `tsk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newTask: ProjectTask = {
      id: taskId,
      projectId: project.id,
      title: taskTitle.trim().slice(0, 200),
      priority: taskPriority,
      completed: false,
    };
    try {
      await setDoc(doc(db, 'projects', project.id, 'tasks', taskId), {
        ...newTask,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const updated = [...tasks, newTask];
      setTasks(updated);
      setTaskTitle('');
      await syncProgress(updated);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `projects/${project.id}/tasks/${taskId}`);
    }
  };

  const handleToggleTask = async (task: ProjectTask) => {
    if (!project) return;
    const nextCompleted = !task.completed;
    try {
      await updateDoc(doc(db, 'projects', project.id, 'tasks', task.id), {
        completed: nextCompleted,
        updatedAt: serverTimestamp(),
      });
      const updated = tasks.map((t) => (t.id === task.id ? { ...t, completed: nextCompleted } : t));
      setTasks(updated);
      await syncProgress(updated);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `projects/${project.id}/tasks/${task.id}`);
    }
  };

  const handleCreateMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingMilestone || !project || !isClient || msTitle.trim().length < 2) return;
    setCreatingMilestone(true);
    const msId = `ms_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    try {
      await setDoc(doc(db, 'projects', project.id, 'milestones', msId), {
        projectId: project.id,
        title: msTitle.trim().slice(0, 160),
        description: msDesc.trim().slice(0, 1500),
        amount: Math.max(0, Number(msAmount) || 0),
        currency: project.currency || 'USD',
        dueDate: msDueDate.trim().slice(0, 40),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setMsTitle('');
      setMsDesc('');
      setMsAmount(100);
      setMsDueDate('');
      setStatusMessage('Milestone added to project schedule.');
      await loadWorkspace();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `projects/${project.id}/milestones/${msId}`);
    } finally {
      setCreatingMilestone(false);
    }
  };

  const handleFreelancerMilestoneUpdate = async (ms: Milestone, nextStatus: 'in_progress' | 'submitted') => {
    if (!project || msActionBusyId) return;
    const summaryText = (deliverableNotes[ms.id] ?? ms.deliverableSummary ?? '').slice(0, 2000);
    const inspection = inspectContactSharing(summaryText);
    if (inspection.flagged) {
      setSafetyWarning(inspection.warningMessage);
      await flagContactViolation({
        userId: firebaseUser?.uid,
        source: `milestone deliverable (${ms.title})`,
        inspection,
      });
      return;
    }
    const rawUrl = (deliverableUrls[ms.id] ?? ms.deliverableUrl ?? '').trim();
    const cleanedUrl = rawUrl ? safeHttpUrl(rawUrl) : '';
    if (rawUrl && !cleanedUrl) {
      setSafetyWarning('Deliverable link must start with https:// or http://');
      return;
    }
    setSafetyWarning('');
    setMsActionBusyId(ms.id);
    try {
      await updateDoc(doc(db, 'projects', project.id, 'milestones', ms.id), {
        status: nextStatus,
        deliverableSummary: summaryText,
        deliverableUrl: (cleanedUrl || '').slice(0, 500),
        updatedAt: serverTimestamp(),
      });
      setStatusMessage(`Milestone "${ms.title}" updated to ${nextStatus.replace('_', ' ')}.`);
      await loadWorkspace();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `projects/${project.id}/milestones/${ms.id}`);
    } finally {
      setMsActionBusyId('');
    }
  };

  const handleClientMilestoneDecision = async (ms: Milestone, nextStatus: 'approved' | 'in_progress' | 'released') => {
    if (!project || !isClient || msActionBusyId) return;
    if (ms.status === 'released') {
      setStatusMessage(`Milestone "${ms.title}" has already been released.`);
      return;
    }
    if (nextStatus === 'released' && !['funded', 'submitted', 'approved'].includes(ms.status)) {
      setSafetyWarning('Milestone must be funded or submitted before payment can be released.');
      return;
    }
    if (nextStatus === 'in_progress') {
      const inspection = inspectContactSharing(revisionNotes[ms.id] || '');
      if (inspection.flagged) {
        setSafetyWarning(inspection.warningMessage);
        await flagContactViolation({
          userId: firebaseUser?.uid,
          source: `milestone revision note (${ms.title})`,
          inspection,
        });
        return;
      }
    }
    setSafetyWarning('');
    setMsActionBusyId(ms.id);
    try {
      await updateDoc(doc(db, 'projects', project.id, 'milestones', ms.id), {
        status: nextStatus,
        revisionFeedback: nextStatus === 'in_progress' ? (revisionNotes[ms.id] || 'Revision requested').slice(0, 2000) : '',
        updatedAt: serverTimestamp(),
      });
      if (nextStatus === 'released' || nextStatus === 'approved') {
        try {
          await setDoc(doc(db, 'notifications', `notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`), {
            userId: project.freelancerId,
            title: nextStatus === 'released' ? 'Milestone Payment Released' : 'Milestone Approved',
            body:
              nextStatus === 'released'
                ? `${project.clientName || 'Your client'} released payment for milestone "${ms.title}" (${ms.currency} ${ms.amount}).`
                : `${project.clientName || 'Your client'} approved milestone "${ms.title}".`,
            type: 'milestone_payment',
            link: `/projects/${project.id}`,
            read: false,
            createdAt: serverTimestamp(),
          });
        } catch {
          // Notification write non-blocking
        }
      }
      setStatusMessage(
        nextStatus === 'released'
          ? `Payment released for milestone "${ms.title}".`
          : nextStatus === 'approved'
          ? `Milestone "${ms.title}" approved. You can now release payment.`
          : `Revision requested on "${ms.title}".`,
      );
      await loadWorkspace();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `projects/${project.id}/milestones/${ms.id}`);
    } finally {
      setMsActionBusyId('');
    }
  };

  const openMilestoneCheckout = (ms: Milestone) => {
    if (!project) return;
    setActivePaymentMilestone(ms);
    setCheckoutPayload({
      type: 'milestone',
      referenceId: ms.id,
      title: `${project.title} — ${ms.title}`,
      subtotal: ms.amount,
      currency: ms.currency,
      counterpartyId: project.freelancerId,
    });
  };

  const handleMilestonePaymentVerified = async () => {
    if (!project || !activePaymentMilestone) return;
    const ms = activePaymentMilestone;
    const nextStatus: Milestone['status'] =
      ms.status === 'submitted' || ms.status === 'approved' ? 'released' : 'funded';
    try {
      await updateDoc(doc(db, 'projects', project.id, 'milestones', ms.id), {
        status: nextStatus,
        revisionFeedback: '',
        updatedAt: serverTimestamp(),
      });
      try {
        await setDoc(doc(db, 'notifications', `notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`), {
          userId: project.freelancerId,
          title: nextStatus === 'released' ? 'Milestone Paid & Released' : 'Milestone Funded by Client',
          body: `${project.clientName || 'Client'} ${nextStatus === 'released' ? 'paid and released' : 'funded'} "${ms.title}" (${ms.currency} ${ms.amount}).`,
          type: 'milestone_payment',
          link: `/projects/${project.id}`,
          read: false,
          createdAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking notification
      }
      setStatusMessage(
        nextStatus === 'released'
          ? `Milestone "${ms.title}" paid and released to ${project.freelancerName || 'freelancer'}.`
          : `Milestone "${ms.title}" funded and secured for delivery.`,
      );
      setCheckoutPayload(null);
      setActivePaymentMilestone(null);
      await loadWorkspace();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `projects/${project.id}/milestones/${ms.id}`);
    }
  };

  const handleCompleteProject = async () => {
    if (!project || !isClient) return;
    try {
      await updateDoc(doc(db, 'projects', project.id), {
        status: 'completed',
        progressPercent: 100,
        updatedAt: serverTimestamp(),
      });
      setProject({ ...project, status: 'completed', progressPercent: 100 });
      setStatusMessage('Project marked as completed. Both parties can now leave verified reviews.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `projects/${project.id}`);
    }
  };

  const handleRunAiPm = async () => {
    if (!project) return;
    setAiPmBusy(true);
    setStatusMessage('');
    try {
      const resp = await authFetch('/api/ai/project-manager', {
        method: 'POST',
        body: JSON.stringify({
          projectTitle: project.title,
          projectDescription: project.description,
          budget: project.budget,
          currency: project.currency,
          existingTasks: tasks.map((t) => ({ title: t.title, completed: t.completed })),
          existingMilestones: milestones.map((m) => ({ title: m.title, amount: m.amount, status: m.status })),
        }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        setStatusMessage(json.error || 'AI Project Manager unavailable.');
        return;
      }
      setAiPlan(json);
    } finally {
      setAiPmBusy(false);
    }
  };

  const handleAddSuggestedTask = async (title: string, priority: 'low' | 'medium' | 'high' = 'medium') => {
    if (!project) return;
    const taskId = `tsk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    await setDoc(doc(db, 'projects', project.id, 'tasks', taskId), {
      projectId: project.id,
      title: title.slice(0, 200),
      priority,
      completed: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await loadWorkspace();
  };

  const handleOpenProjectChat = async () => {
    if (!firebaseUser || !project) return;
    const ids = [project.clientId, project.freelancerId].sort();
    const convId = `conv_${ids[0].slice(0, 12)}_${ids[1].slice(0, 12)}`;
    try {
      const existing = await getDoc(doc(db, 'conversations', convId));
      if (!existing.exists()) {
        await setDoc(doc(db, 'conversations', convId), {
          participantA: project.clientId,
          participantAName: project.clientName || 'Client',
          participantB: project.freelancerId,
          participantBName: project.freelancerName || 'Freelancer',
          projectId: project.id,
          lastMessage: '',
          lastSenderId: '',
          reported: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      navigate(`/dashboard?tab=messages&conv=${convId}`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `conversations/${convId}`);
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingReview || !firebaseUser || !project || reviewComment.trim().length < 4) return;
    const inspection = inspectContactSharing(reviewComment);
    if (inspection.flagged) {
      setSafetyWarning(inspection.warningMessage);
      await flagContactViolation({
        userId: firebaseUser.uid,
        source: `project review (${project.id})`,
        inspection,
      });
      return;
    }
    setSafetyWarning('');
    setSubmittingReview(true);
    const targetUserId = isClient ? project.freelancerId : project.clientId;
    const revId = `rev_${project.id.slice(0, 12)}_${firebaseUser.uid.slice(0, 10)}`;
    try {
      await setDoc(doc(db, 'reviews', revId), {
        targetUserId,
        reviewerId: firebaseUser.uid,
        reviewerName: userAccount?.fullName || firebaseUser.displayName || 'Marketplace Member',
        referenceType: 'project',
        referenceId: project.id,
        communication: reviewComm,
        quality: reviewQual,
        professionalism: reviewOverall,
        timeliness: reviewOverall,
        overall: reviewOverall,
        comment: reviewComment.trim().slice(0, 2000),
        verified: true,
        flagged: false,
        createdAt: serverTimestamp(),
      });
      setReviewComment('');
      setStatusMessage('Verified review published.');
      await loadWorkspace();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `reviews/${revId}`);
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleGenerateDisputeAi = async () => {
    if (!project || disputeReason.trim().length < 5) return;
    setDisputeAiBusy(true);
    try {
      const resp = await authFetch('/api/ai/dispute-summary', {
        method: 'POST',
        body: JSON.stringify({
          dispute: { projectTitle: project.title, reason: disputeReason },
          milestones: milestones.map((m) => ({ title: m.title, amount: m.amount, status: m.status })),
          messages: [],
        }),
      });
      if (resp.ok) {
        const json = await resp.json();
        setDisputeAiSummary(json.summary || '');
      }
    } finally {
      setDisputeAiBusy(false);
    }
  };

  const handleSubmitDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !project || disputeReason.trim().length < 5) return;
    const respondentId = isClient ? project.freelancerId : project.clientId;
    const dispId = `disp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    try {
      await setDoc(doc(db, 'disputes', dispId), {
        referenceType: 'project',
        referenceId: project.id,
        openerId: firebaseUser.uid,
        respondentId,
        reason: disputeReason.trim().slice(0, 3000),
        aiSummary: disputeAiSummary.slice(0, 4000),
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setShowDisputeBox(false);
      setDisputeReason('');
      setStatusMessage('Dispute case opened and queued for human administrator mediation.');
      await loadWorkspace();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `disputes/${dispId}`);
    }
  };

  if (!firebaseUser) {
    return (
      <div className="max-w-2xl mx-auto p-12 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-[#111111] dark:text-white">Sign in to open your project workspace</h1>
        <Link to="/auth" className="inline-flex px-5 py-2.5 bg-[var(--brand-accent)] text-white text-sm font-semibold rounded-xl">
          Sign In
        </Link>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto p-8 space-y-4">
        <div className="h-40 bg-[#F5F5F5] dark:bg-neutral-800 rounded-2xl animate-pulse" />
        <div className="h-72 bg-[#F5F5F5] dark:bg-neutral-800 rounded-2xl animate-pulse" />
      </div>
    );
  }

  if (!project || !canAccess) {
    return (
      <div className="max-w-2xl mx-auto p-12 text-center space-y-4">
        <ShieldAlert className="w-10 h-10 text-[var(--brand-accent)] mx-auto" />
        <h1 className="font-display text-2xl font-bold text-[#111111] dark:text-white">Workspace unavailable</h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-300">
          This project does not exist or is restricted to its assigned client, freelancer, and platform administrators.
        </p>
        <Link to="/dashboard" className="inline-flex px-5 py-2.5 bg-[#111111] text-white text-sm font-semibold rounded-xl">
          Back to Dashboard
        </Link>
      </div>
    );
  }

  const alreadyReviewed = reviews.some((r) => r.reviewerId === firebaseUser.uid);

  return (
    <div className="bg-[#F5F5F5] dark:bg-neutral-950 min-h-screen py-10 transition-colors">
      <SeoHead title={`Workspace: ${project.title}`} description="Manage project milestones, tasks, and deliverables." />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
        {/* Top Project Summary Header */}
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 sm:p-8">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                <Link to="/dashboard" className="hover:text-[#111111] dark:text-white">Dashboard</Link>
                <span>&middot;</span>
                <span>Project Workspace</span>
                <span>&middot;</span>
                <span className="font-semibold uppercase text-[var(--brand-accent)]">{project.status}</span>
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#111111] dark:text-white">{project.title}</h1>
              <p className="text-xs text-neutral-600 dark:text-neutral-300">
                Client:{' '}
                <Link to={`/profile/${project.clientId}`} className="font-semibold text-[#111111] dark:text-white hover:text-[var(--brand-accent)]">
                  {project.clientName || 'Client'}
                </Link>
                {' '}&middot;{' '}
                Freelancer:{' '}
                <Link to={`/profile/${project.freelancerId}`} className="font-semibold text-[#111111] dark:text-white hover:text-[var(--brand-accent)]">
                  {project.freelancerName || 'Freelancer'}
                </Link>
                {' '}&middot;{' '}
                <span className="font-mono font-bold tabular-nums">
                  Budget: {formatMoney(project.budget, project.currency)}
                </span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleOpenProjectChat}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border border-neutral-300 rounded-xl hover:border-[#111111]"
              >
                <MessageSquare className="w-4 h-4" />
                <span>Project Chat</span>
              </button>
              <button
                type="button"
                disabled={aiPmBusy}
                onClick={handleRunAiPm}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-[#111111] text-white rounded-xl hover:bg-[#202020] disabled:opacity-50"
              >
                <Bot className="w-4 h-4 text-[var(--brand-accent)]" />
                <span>{aiPmBusy ? 'Analyzing...' : 'AI Project Manager'}</span>
              </button>
              {isClient && project.status === 'active' && (
                <button
                  type="button"
                  onClick={handleCompleteProject}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold bg-[var(--brand-accent)] text-white rounded-xl hover:bg-[var(--brand-accent-hover)]"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Mark Completed</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowDisputeBox((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-neutral-700 dark:text-neutral-300 border border-neutral-200 rounded-xl hover:bg-[#F5F5F5]"
              >
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                <span>Dispute</span>
              </button>
            </div>
          </div>

          {/* Progress Bar */}
          <div className="mt-6 pt-5 border-t border-neutral-100 dark:border-neutral-800">
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="font-semibold text-neutral-700 dark:text-neutral-300">Delivery Progress</span>
              <span className="font-mono font-bold text-[#111111] dark:text-white tabular-nums">{project.progressPercent ?? 0}%</span>
            </div>
            <div className="h-2 bg-[#F5F5F5] rounded-full overflow-hidden">
              <div
                className="h-full bg-[var(--brand-accent)] transition-all"
                style={{ width: `${Math.min(100, Math.max(0, project.progressPercent ?? 0))}%` }}
              />
            </div>
          </div>

          {project.description && (
            <p className="text-sm text-neutral-700 dark:text-neutral-300 mt-4 leading-relaxed whitespace-pre-line">{project.description}</p>
          )}
          {statusMessage && (
            <p className="mt-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs font-medium text-emerald-900 dark:text-emerald-200">
              {statusMessage}
            </p>
          )}
          {safetyWarning && (
            <div className="mt-4 p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-semibold text-red-800 dark:text-red-200 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[var(--brand-accent)]" />
              <span>{safetyWarning}</span>
            </div>
          )}
        </div>

        {/* AI Project Manager Panel */}
        {aiPlan && (
          <div className="bg-[#111111] text-white rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[var(--brand-accent)]" />
                <h2 className="font-display text-lg font-bold">AI Project Manager Brief</h2>
              </div>
              <button type="button" onClick={() => setAiPlan(null)} className="text-xs text-neutral-400 hover:text-white">
                Dismiss
              </button>
            </div>
            <p className="text-sm text-neutral-300 leading-relaxed">{aiPlan.progressSummary}</p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-neutral-400">Suggested Tasks (Click to add)</p>
                {aiPlan.suggestedTasks?.map((t, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleAddSuggestedTask(t.title, t.priority)}
                    className="w-full text-left p-3 rounded-xl bg-[#202020] hover:bg-white/10 border border-white/10 text-xs flex items-center justify-between gap-2"
                  >
                    <span>{t.title}</span>
                    <span className="text-[var(--brand-accent)] font-semibold shrink-0">+ Add</span>
                  </button>
                ))}
              </div>
              <div className="space-y-2">
                <p className="text-xs font-semibold text-neutral-400">Key Schedule &amp; Scope Risks</p>
                <ul className="space-y-2 text-xs text-neutral-300">
                  {aiPlan.risks?.map((r, idx) => (
                    <li key={idx} className="p-3 rounded-xl bg-[#202020] border border-white/10">
                      {r}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}

        {/* Dispute Escalation Box */}
        {showDisputeBox && (
          <form onSubmit={handleSubmitDispute} className="bg-white dark:bg-neutral-900 border border-amber-300 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">Open Dispute Mediation Case</h2>
              <button
                type="button"
                disabled={disputeAiBusy || disputeReason.trim().length < 5}
                onClick={handleGenerateDisputeAi}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#111111] text-white rounded-lg disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                <span>{disputeAiBusy ? 'Summarizing...' : 'Draft AI Neutral Summary'}</span>
              </button>
            </div>
            <textarea
              rows={3}
              required
              value={disputeReason}
              onChange={(e) => setDisputeReason(e.target.value)}
              placeholder="Explain the milestone disagreement, missed deliverable, or billing issue..."
              className="w-full p-3 text-sm border border-neutral-200 dark:border-neutral-700 rounded-xl bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
            />
            {disputeAiSummary && (
              <div className="p-3 rounded-xl bg-[#F5F5F5] text-xs text-neutral-700 dark:text-neutral-300 whitespace-pre-line">
                {disputeAiSummary}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowDisputeBox(false)} className="px-4 py-2 text-xs font-semibold border border-neutral-200 rounded-lg">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold bg-amber-600 text-white rounded-lg hover:bg-amber-700">
                Submit Dispute to Admin
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Milestones */}
          <div className="lg:col-span-7 space-y-6">
            <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-xl font-bold text-[#111111] dark:text-white">Milestones &amp; Deliverables</h2>
                <span className="font-mono text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">{milestones.length} total</span>
              </div>

              {milestones.length === 0 ? (
                <p className="text-sm text-neutral-500 dark:text-neutral-400">No milestones added yet.</p>
              ) : (
                <div className="space-y-4">
                  {milestones.map((ms) => (
                    <div key={ms.id} className="p-4 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-[#F5F5F5] dark:bg-neutral-800/70 space-y-3">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="text-xs text-neutral-500 dark:text-neutral-400 capitalize">
                            Status: <span className="font-semibold text-[#111111] dark:text-white">{ms.status.replace('_', ' ')}</span>
                            {ms.dueDate ? ` · Due ${ms.dueDate}` : ''}
                          </p>
                          <h3 className="font-display text-base font-bold text-[#111111] dark:text-white mt-0.5">{ms.title}</h3>
                          {ms.description && <p className="text-xs text-neutral-600 dark:text-neutral-300 mt-1">{ms.description}</p>}
                        </div>
                        <span className="font-mono text-base font-bold text-[#111111] dark:text-white tabular-nums shrink-0">
                          {formatMoney(ms.amount, ms.currency)}
                        </span>
                      </div>

                      {ms.deliverableSummary && (
                        <div className="p-3 bg-white dark:bg-neutral-900 rounded-lg border border-neutral-200 dark:border-neutral-700 text-xs space-y-1">
                          <p className="font-semibold text-[#111111] dark:text-white">Submitted Deliverable</p>
                          <p className="text-neutral-700 dark:text-neutral-300">{ms.deliverableSummary}</p>
                          {(() => {
                            const safeUrl = safeHttpUrl(ms.deliverableUrl);
                            if (!safeUrl) return null;
                            return (
                              <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[var(--brand-accent)] font-semibold">
                                <span>Open Deliverable Link</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            );
                          })()}
                        </div>
                      )}

                      {ms.revisionFeedback && (
                        <p className="text-xs text-amber-800 bg-amber-50 p-2.5 rounded-lg border border-amber-200">
                          Revision feedback: {ms.revisionFeedback}
                        </p>
                      )}

                      {/* Freelancer deliverable actions */}
                      {isFreelancer && ['pending', 'funded', 'in_progress'].includes(ms.status) && (
                        <div className="bg-white dark:bg-neutral-900 p-3 rounded-xl border border-neutral-200 dark:border-neutral-700 space-y-2">
                          <input
                            type="text"
                            placeholder="Deliverable summary notes..."
                            value={deliverableNotes[ms.id] ?? ''}
                            onChange={(e) => setDeliverableNotes((prev) => ({ ...prev, [ms.id]: e.target.value }))}
                            className="w-full px-3 py-1.5 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                          />
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="url"
                              placeholder="Optional deliverable URL or upload file"
                              value={deliverableUrls[ms.id] ?? ''}
                              onChange={(e) => setDeliverableUrls((prev) => ({ ...prev, [ms.id]: e.target.value }))}
                              className="flex-1 min-w-[180px] px-3 py-1.5 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                            />
                            <FileUploadButton
                              kind="deliverable"
                              label="Upload File"
                              onUploaded={(res) => {
                                setDeliverableUrls((prev) => ({ ...prev, [ms.id]: res.downloadUrl }));
                                setDeliverableNotes((prev) =>
                                  prev[ms.id]?.trim()
                                    ? prev
                                    : { ...prev, [ms.id]: `Uploaded deliverable: ${res.fileName}` },
                                );
                                setSafetyWarning('');
                                setStatusMessage(`Deliverable "${res.fileName}" uploaded to Firebase Storage.`);
                              }}
                              onError={(msg) => setSafetyWarning(msg)}
                            />
                            <button
                              type="button"
                              onClick={() => handleFreelancerMilestoneUpdate(ms, 'in_progress')}
                              className="px-3 py-1.5 text-xs font-semibold border border-neutral-300 dark:border-neutral-700 rounded-lg"
                            >
                              Mark In Progress
                            </button>
                            <button
                              type="button"
                              onClick={() => handleFreelancerMilestoneUpdate(ms, 'submitted')}
                              className="px-3 py-1.5 text-xs font-semibold bg-[#111111] text-white rounded-lg"
                            >
                              Submit Deliverable
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Client funding / payment & approval actions */}
                      {isClient && ms.status !== 'released' && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {(ms.status === 'pending' || ms.status === 'in_progress') && (
                            <button
                              type="button"
                              onClick={() => openMilestoneCheckout(ms)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[var(--brand-accent)] text-white rounded-lg hover:bg-[var(--brand-accent-hover)]"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              <span>Pay / Fund Milestone</span>
                            </button>
                          )}
                          {ms.status === 'funded' && (
                            <button
                              type="button"
                              disabled={msActionBusyId === ms.id}
                              onClick={() => handleClientMilestoneDecision(ms, 'released')}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-50"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>{msActionBusyId === ms.id ? 'Releasing...' : 'Release Funded Payment'}</span>
                            </button>
                          )}
                          {(ms.status === 'submitted' || ms.status === 'approved') && (
                            <button
                              type="button"
                              disabled={msActionBusyId === ms.id}
                              onClick={() => openMilestoneCheckout(ms)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[var(--brand-accent)] text-white rounded-lg hover:bg-[var(--brand-accent-hover)] disabled:opacity-50"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              <span>Pay &amp; Release Milestone</span>
                            </button>
                          )}
                          {ms.status === 'submitted' && (
                            <>
                              <button
                                type="button"
                                disabled={msActionBusyId === ms.id}
                                onClick={() => handleClientMilestoneDecision(ms, 'approved')}
                                className="px-3.5 py-1.5 text-xs font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-50"
                              >
                                Approve Only
                              </button>
                              <input
                                type="text"
                                placeholder="Revision note..."
                                value={revisionNotes[ms.id] ?? ''}
                                onChange={(e) => setRevisionNotes((prev) => ({ ...prev, [ms.id]: e.target.value }))}
                                className="px-2.5 py-1.5 text-xs bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-lg text-[#111111] dark:text-white"
                              />
                              <button
                                type="button"
                                disabled={msActionBusyId === ms.id}
                                onClick={() => handleClientMilestoneDecision(ms, 'in_progress')}
                                className="px-3 py-1.5 text-xs font-semibold border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 dark:text-white rounded-lg disabled:opacity-50"
                              >
                                Request Revision
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {isClient && project.status === 'active' && (
                <form onSubmit={handleCreateMilestone} className="pt-4 border-t border-neutral-200 space-y-3">
                  <h3 className="font-display text-sm font-bold text-[#111111] dark:text-white">Add New Milestone</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      required
                      value={msTitle}
                      onChange={(e) => setMsTitle(e.target.value)}
                      placeholder="Milestone title"
                      className="sm:col-span-2 px-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                    />
                    <input
                      type="number"
                      min="1"
                      required
                      value={msAmount}
                      onChange={(e) => setMsAmount(Number(e.target.value))}
                      placeholder="Amount"
                      className="px-3 py-2 text-xs font-mono border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={msDesc}
                      onChange={(e) => setMsDesc(e.target.value)}
                      placeholder="Deliverable criteria..."
                      className="flex-1 min-w-[180px] px-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                    />
                    <input
                      type="date"
                      value={msDueDate}
                      onChange={(e) => setMsDueDate(e.target.value)}
                      className="px-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                    />
                    <button
                      type="submit"
                      disabled={creatingMilestone}
                      className="inline-flex items-center gap-1 px-4 py-2 text-xs font-semibold bg-[#111111] text-white rounded-lg disabled:opacity-50"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{creatingMilestone ? 'Adding...' : 'Add Milestone'}</span>
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* Verified Review Form */}
            {project.status === 'completed' && !alreadyReviewed && (isClient || isFreelancer) && (
              <form onSubmit={handleSubmitReview} className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
                <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">Leave a Verified Project Review</h2>
                <div className="grid grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Overall (1-5)</label>
                    <input type="number" min="1" max="5" value={reviewOverall} onChange={(e) => setReviewOverall(Number(e.target.value))} className="w-full px-3 py-2 border border-neutral-200 rounded-lg font-mono" />
                  </div>
                  <div>
                    <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Communication</label>
                    <input type="number" min="1" max="5" value={reviewComm} onChange={(e) => setReviewComm(Number(e.target.value))} className="w-full px-3 py-2 border border-neutral-200 rounded-lg font-mono" />
                  </div>
                  <div>
                    <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Quality</label>
                    <input type="number" min="1" max="5" value={reviewQual} onChange={(e) => setReviewQual(Number(e.target.value))} className="w-full px-3 py-2 border border-neutral-200 rounded-lg font-mono" />
                  </div>
                </div>
                <textarea
                  rows={3}
                  required
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="Share honest feedback on delivery quality, communication, and timeliness..."
                  className="w-full p-3 text-sm border border-neutral-200 dark:border-neutral-700 rounded-xl bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                />
                <button type="submit" disabled={submittingReview} className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-[var(--brand-accent)] text-white text-xs font-semibold rounded-xl disabled:opacity-50">
                  <Star className="w-3.5 h-3.5" />
                  <span>{submittingReview ? 'Publishing...' : 'Publish Verified Review'}</span>
                </button>
              </form>
            )}
          </div>

          {/* Right Column: Project Tasks & Disputes */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white flex items-center gap-2">
                  <ListTodo className="w-4 h-4 text-[var(--brand-accent)]" />
                  <span>Project Task Board</span>
                </h2>
                <span className="font-mono text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
                  {tasks.filter((t) => t.completed).length}/{tasks.length}
                </span>
              </div>

              <form onSubmit={handleAddTask} className="flex gap-2">
                <input
                  type="text"
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="Add workspace task..."
                  className="flex-1 px-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                />
                <select
                  value={taskPriority}
                  onChange={(e) => setTaskPriority(e.target.value as 'low' | 'medium' | 'high')}
                  className="px-2 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                >
                  <option value="low">Low</option>
                  <option value="medium">Med</option>
                  <option value="high">High</option>
                </select>
                <button type="submit" className="px-3 py-2 bg-[#111111] text-white text-xs font-semibold rounded-lg">
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>

              {tasks.length === 0 ? (
                <p className="text-xs text-neutral-500 dark:text-neutral-400">No tasks added yet. Add tasks manually or run AI Project Manager.</p>
              ) : (
                <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {tasks.map((t) => (
                    <label key={t.id} className="flex items-start gap-3 py-2.5 cursor-pointer text-xs">
                      <input
                        type="checkbox"
                        checked={t.completed}
                        onChange={() => handleToggleTask(t)}
                        className="mt-0.5 accent-[var(--brand-accent)]"
                      />
                      <span className={`flex-1 ${t.completed ? 'line-through text-neutral-400' : 'text-[#111111] dark:text-white font-medium'}`}>
                        {t.title}
                      </span>
                      <span className="text-[11px] text-neutral-400 capitalize">{t.priority || 'medium'}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            {disputes.length > 0 && (
              <div className="bg-white dark:bg-neutral-900 border border-amber-200 rounded-2xl p-6 space-y-3">
                <h2 className="font-display text-base font-bold text-[#111111] dark:text-white">Active Dispute Cases</h2>
                {disputes.map((d) => (
                  <div key={d.id} className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs space-y-1">
                    <p className="font-semibold text-amber-900 capitalize">Status: {d.status.replace('_', ' ')}</p>
                    <p className="text-neutral-800">{d.reason}</p>
                    {d.resolutionNote && <p className="text-emerald-800 font-medium">Admin Note: {d.resolutionNote}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <CheckoutModal
        open={Boolean(checkoutPayload)}
        payload={checkoutPayload}
        onClose={() => {
          setCheckoutPayload(null);
          setActivePaymentMilestone(null);
        }}
        onVerified={handleMilestonePaymentVerified}
      />
    </div>
  );
};
