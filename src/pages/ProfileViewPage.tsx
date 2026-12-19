import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { collection, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { Award, Bookmark, CheckCircle2, Clock, ExternalLink, MapPin, MessageSquare, Sparkles, Star, Trophy } from 'lucide-react';
import { authFetch, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { isFreelancerShortlisted, toggleShortlistedFreelancer } from '../lib/shortlist';
import { safeHttpUrl } from '../lib/urlSafety';
import { useAuth } from '../context/AuthContext';
import { usePlatform } from '../context/PlatformContext';
import { SeoHead } from '../components/SeoHead';
import { ResilientImage } from '../components/ResilientImage';
import type { JobPosting, PublicProfile, Review, ServiceListing } from '../types/marketplace';

export const ProfileViewPage: React.FC = () => {
  const { uid } = useParams<{ uid: string }>();
  const { firebaseUser, userAccount } = useAuth();
  const { cms, formatMoney } = usePlatform();
  const navigate = useNavigate();

  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [services, setServices] = useState<ServiceListing[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [clientJobs, setClientJobs] = useState<JobPosting[]>([]);
  const [inviteJobId, setInviteJobId] = useState('');
  const [inviteNote, setInviteNote] = useState('');
  const [shortlisted, setShortlisted] = useState(false);
  const [reviewSummary, setReviewSummary] = useState<{ summary: string; strengths: string[]; improvementAreas: string[] } | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (firebaseUser && uid) {
      setShortlisted(isFreelancerShortlisted(firebaseUser.uid, uid));
    } else {
      setShortlisted(false);
    }
  }, [firebaseUser, uid]);

  useEffect(() => {
    if (!uid) return;
    const load = async () => {
      setLoading(true);
      try {
        const snap = await getDoc(doc(db, 'publicProfiles', uid));
        if (snap.exists()) {
          setProfile(snap.data() as PublicProfile);
        }
        const [svcSnap, revSnap] = await Promise.all([
          getDocs(query(collection(db, 'services'), where('sellerId', '==', uid), where('status', '==', 'published'), limit(6))),
          getDocs(query(collection(db, 'reviews'), where('targetUserId', '==', uid), limit(20))),
        ]);
        setServices(svcSnap.docs.map((d) => ({ id: d.id, ...d.data() } as ServiceListing)));
        setReviews(revSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Review)));
        if (firebaseUser && firebaseUser.uid !== uid) {
          try {
            const myJobsSnap = await getDocs(
              query(collection(db, 'jobs'), where('clientId', '==', firebaseUser.uid), limit(25)),
            );
            const openJobs = myJobsSnap.docs
              .map((d) => ({ id: d.id, ...d.data() } as JobPosting))
              .filter((j) => j.status === 'published');
            setClientJobs(openJobs);
            if (openJobs[0]) setInviteJobId(openJobs[0].id);
          } catch {
            // Optional client job preload
          }
        }
      } catch (err) {
        console.warn('Profile load error:', err);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [uid, firebaseUser]);

  const handleInviteToJob = async () => {
    if (!firebaseUser || !profile || !inviteJobId) return;
    const job = clientJobs.find((j) => j.id === inviteJobId);
    if (!job) return;
    const invId = `inv_${job.id.slice(0, 12)}_${profile.uid.slice(0, 12)}`;
    try {
      await setDoc(doc(db, 'jobInvitations', invId), {
        jobId: job.id,
        jobTitle: job.title,
        clientId: firebaseUser.uid,
        clientName: userAccount?.fullName || firebaseUser.displayName || 'Client',
        freelancerId: profile.uid,
        freelancerName: profile.displayName,
        status: 'pending',
        createdAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'notifications', `invn_${Date.now()}`), {
        userId: profile.uid,
        title: `Free Job Invitation: ${job.title}`,
        body: `${userAccount?.fullName || 'A client'} invited you to apply for "${job.title}". Responding costs 0 Proposal Tokens.`,
        type: 'invitation',
        link: `/jobs/${job.id}`,
        read: false,
        createdAt: serverTimestamp(),
      });
      setInviteNote(`Invitation sent for "${job.title}". They can respond with 0 Proposal Tokens.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `jobInvitations/${invId}`);
    }
  };

  const startConversation = async () => {
    if (!firebaseUser || !profile) {
      navigate('/auth');
      return;
    }
    if (firebaseUser.uid === profile.uid) return;
    const ids = [firebaseUser.uid, profile.uid].sort();
    const convId = `conv_${ids[0].slice(0, 12)}_${ids[1].slice(0, 12)}`;
    try {
      const existing = await getDoc(doc(db, 'conversations', convId));
      if (!existing.exists()) {
        await setDoc(doc(db, 'conversations', convId), {
          participantA: firebaseUser.uid,
          participantAName: userAccount?.fullName || firebaseUser.displayName || 'Member',
          participantB: profile.uid,
          participantBName: profile.displayName,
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

  const handleSummarizeReviews = async () => {
    if (reviews.length === 0) return;
    setSummarizing(true);
    try {
      const resp = await authFetch('/api/ai/review-summary', {
        method: 'POST',
        body: JSON.stringify({ reviews }),
      });
      if (resp.ok) {
        setReviewSummary(await resp.json());
      }
    } finally {
      setSummarizing(false);
    }
  };

  if (loading) {
    return <div className="max-w-5xl mx-auto p-8"><div className="h-64 bg-[#F5F5F5] dark:bg-neutral-900 rounded-2xl animate-pulse" /></div>;
  }

  if (!profile) {
    return (
      <div className="max-w-3xl mx-auto p-12 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-[#111111] dark:text-white">Profile not found or hidden</h1>
        <Link to="/freelancers" className="inline-flex px-5 py-2.5 bg-[#111111] dark:bg-white text-white dark:text-[#111111] text-sm font-semibold rounded-xl">
          Browse Freelancers
        </Link>
      </div>
    );
  }

  return (
    <div className="bg-[#F5F5F5] dark:bg-neutral-950 min-h-screen py-10 transition-colors">
      <SeoHead
        title={`${profile.displayName} – ${profile.headline || 'Professional Profile'}`}
        description={profile.bio || `${profile.displayName} on Afro-Lancers.com`}
        jsonLd={{
          '@context': 'https://schema.org',
          '@type': 'Person',
          name: profile.displayName,
          jobTitle: profile.headline || 'Freelancer',
          address: { '@type': 'PostalAddress', addressCountry: profile.country, addressLocality: profile.city || '' },
        }}
      />

      <div className="max-w-6xl mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left Main Profile */}
        <div className="lg:col-span-8 space-y-6">
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 sm:p-8 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center gap-6">
              <div className="w-24 h-24 rounded-2xl overflow-hidden border border-neutral-200 dark:border-neutral-700 shrink-0">
                <ResilientImage src={profile.avatarUrl} alt={profile.displayName} fallbackLabel={profile.displayName.slice(0, 2).toUpperCase()} />
              </div>
              <div className="space-y-1.5 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#111111] dark:text-white">{profile.displayName}</h1>
                  {profile.verified && <CheckCircle2 className="w-5 h-5 text-[var(--brand-accent)]" />}
                  {cms.freelancerOfTheMonth?.uid === profile.uid && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#111111] dark:bg-white text-white dark:text-[#111111] text-[11px] font-bold">
                      <Trophy className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                      <span>
                        Freelancer of the Month ({cms.freelancerOfTheMonth.monthLabel}) &middot; +
                        {cms.freelancerOfTheMonth.tokensAwarded || 200} Tokens
                      </span>
                    </span>
                  )}
                </div>
                <p className="text-base text-neutral-700 dark:text-neutral-200 font-medium">{profile.headline || 'Marketplace Specialist'}</p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" />{profile.city ? `${profile.city}, ` : ''}{profile.country}</span>
                  <span>&middot;</span>
                  <span className="inline-flex items-center gap-1"><Award className="w-3.5 h-3.5 text-[var(--brand-accent)]" />{profile.achievementTier || 'Standard'}</span>
                  <span>&middot;</span>
                  <span>Availability: {profile.availabilityStatus || 'available'}</span>
                </p>
              </div>
            </div>

            <div className="pt-4 border-t border-neutral-100 dark:border-neutral-800">
              <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white mb-2">About</h2>
              <p className="text-sm text-neutral-700 dark:text-neutral-300 leading-relaxed whitespace-pre-line">
                {profile.bio || 'No biography added yet.'}
              </p>
            </div>

            {profile.skills && profile.skills.length > 0 && (
              <div className="pt-4 border-t border-neutral-100 dark:border-neutral-800">
                <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white mb-2">Skills &amp; Expertise</h2>
                <p className="text-sm text-neutral-700 dark:text-neutral-300">{profile.skills.join(' · ')}</p>
              </div>
            )}

            {profile.education && (
              <div className="pt-4 border-t border-neutral-100 dark:border-neutral-800">
                <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white mb-2">Education &amp; Qualifications</h2>
                <p className="text-sm text-neutral-700 dark:text-neutral-300 whitespace-pre-line">{profile.education}</p>
              </div>
            )}
          </div>

          {/* Portfolio */}
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 sm:p-8 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-bold text-[#111111] dark:text-white">Portfolio &amp; Case Studies</h2>
              {profile.portfolioPromoted && (
                <span className="text-[11px] font-bold text-[var(--brand-accent)]">Promoted Portfolio</span>
              )}
            </div>
            {!profile.portfolioItems || profile.portfolioItems.length === 0 ? (
              <p className="text-sm text-neutral-500 dark:text-neutral-400">No portfolio items added yet.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {profile.portfolioItems.map((item) => (
                  <div key={item.id} className="border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 space-y-2">
                    {item.imageUrl && (
                      <div className="aspect-[16/9] rounded-lg overflow-hidden bg-[#F5F5F5] dark:bg-neutral-800">
                        <ResilientImage src={item.imageUrl} alt={item.title} />
                      </div>
                    )}
                    <h3 className="font-display text-sm font-bold text-[#111111] dark:text-white">{item.title}</h3>
                    <p className="text-xs text-neutral-600 dark:text-neutral-300">{item.summary}</p>
                    {(() => {
                      const safeSampleUrl = safeHttpUrl(item.url);
                      if (!safeSampleUrl) return null;
                      return (
                        <a href={safeSampleUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-accent)]">
                          <span>View Work Sample</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      );
                    })()}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Active Services */}
          {services.length > 0 && (
            <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 sm:p-8 space-y-4">
              <h2 className="font-display text-xl font-bold text-[#111111] dark:text-white">Service Packages</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {services.map((s) => (
                  <Link key={s.id} to={`/services/${s.id}`} className="border border-neutral-200 dark:border-neutral-800 hover:border-[#111111] dark:hover:border-white rounded-xl p-4 transition-colors">
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">{s.category}</p>
                    <h3 className="font-display text-sm font-bold text-[#111111] dark:text-white mt-1">{s.title}</h3>
                    <p className="font-mono text-sm font-bold text-[var(--brand-accent)] mt-3 tabular-nums">
                      From {formatMoney(s.startingPrice, s.currency)}
                    </p>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Reviews */}
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 sm:p-8 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <h2 className="font-display text-xl font-bold text-[#111111] dark:text-white">Verified Client Reviews ({reviews.length})</h2>
              {reviews.length > 0 && (
                <button
                  type="button"
                  disabled={summarizing}
                  onClick={handleSummarizeReviews}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-neutral-200 dark:border-neutral-700 rounded-lg hover:bg-[#F5F5F5] dark:hover:bg-neutral-800"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                  <span>{summarizing ? 'Summarizing...' : 'AI Review Summary'}</span>
                </button>
              )}
            </div>

            {reviewSummary && (
              <div className="p-4 rounded-xl bg-[#F5F5F5] dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs space-y-2">
                <p className="font-semibold text-[#111111] dark:text-white">AI Review Summary</p>
                <p className="text-neutral-700 dark:text-neutral-300">{reviewSummary.summary}</p>
                {reviewSummary.strengths?.length > 0 && (
                  <p className="text-neutral-600 dark:text-neutral-400">Strengths: {reviewSummary.strengths.join(' · ')}</p>
                )}
              </div>
            )}

            {reviews.length === 0 ? (
              <p className="text-sm text-neutral-500 dark:text-neutral-400">No verified reviews recorded yet.</p>
            ) : (
              <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {reviews.map((r) => (
                  <div key={r.id} className="py-4 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#111111] dark:text-white">{r.reviewerName || 'Verified Client'}</span>
                      <span className="inline-flex items-center gap-1 font-mono font-bold tabular-nums">
                        <Star className="w-3.5 h-3.5 text-[var(--brand-accent)] fill-[var(--brand-accent)]" />
                        {r.overall.toFixed(1)}
                      </span>
                    </div>
                    <p className="text-sm text-neutral-700 dark:text-neutral-300">{r.comment}</p>
                    {r.sellerResponse && (
                      <p className="text-xs text-neutral-500 dark:text-neutral-400 pl-3 border-l border-neutral-300 dark:border-neutral-700 mt-2">
                        Response: {r.sellerResponse}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Sidebar Stats & Actions */}
        <div className="lg:col-span-4 space-y-6">
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-5 sticky top-24">
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-neutral-500 dark:text-neutral-400">Standard Rate</span>
              <span className="font-mono text-2xl font-bold text-[#111111] dark:text-white tabular-nums">
                {formatMoney(profile.hourlyRate || 25, profile.currency || 'USD')}/hr
              </span>
            </div>

            <div className="space-y-3 text-xs border-t border-b border-neutral-100 dark:border-neutral-800 py-4">
              <div className="flex justify-between">
                <span className="text-neutral-500 dark:text-neutral-400">Completed Projects</span>
                <span className="font-mono font-semibold tabular-nums">{profile.completedProjects || 0}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500 dark:text-neutral-400">Experience</span>
                <span className="font-mono font-semibold tabular-nums">{profile.experienceYears || 1}+ yrs</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500 dark:text-neutral-400">Avg. Response Time</span>
                <span className="inline-flex items-center gap-1 font-mono font-semibold tabular-nums">
                  <Clock className="w-3.5 h-3.5 text-neutral-400" />
                  {profile.responseTimeHours || 4}h
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500 dark:text-neutral-400">Languages</span>
                <span className="font-medium text-[#111111] dark:text-white">{(profile.languages || ['English']).join(', ')}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={startConversation}
              className="w-full py-3 px-4 bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-white text-sm font-semibold rounded-xl transition-colors inline-flex items-center justify-center gap-2"
            >
              <MessageSquare className="w-4 h-4" />
              <span>Message {profile.displayName.split(' ')[0]}</span>
            </button>
            {firebaseUser && firebaseUser.uid !== profile.uid && (
              <button
                type="button"
                onClick={() => {
                  const res = toggleShortlistedFreelancer(firebaseUser.uid, {
                    uid: profile.uid,
                    displayName: profile.displayName,
                    headline: profile.headline,
                    country: profile.country,
                    hourlyRate: profile.hourlyRate,
                    currency: profile.currency,
                    avatarUrl: profile.avatarUrl,
                  });
                  setShortlisted(res.added);
                }}
                className={`w-full py-2.5 px-4 border text-xs font-semibold rounded-xl transition-colors inline-flex items-center justify-center gap-2 ${
                  shortlisted
                    ? 'border-[var(--brand-accent)] bg-red-50 dark:bg-red-950/30 text-[var(--brand-accent)]'
                    : 'border-neutral-300 dark:border-neutral-700 hover:border-[#111111] dark:hover:border-white text-[#111111] dark:text-white'
                }`}
              >
                <Bookmark className={`w-3.5 h-3.5 ${shortlisted ? 'fill-[var(--brand-accent)]' : ''}`} />
                <span>{shortlisted ? 'Shortlisted Freelancer' : 'Shortlist Freelancer'}</span>
              </button>
            )}
            <Link
              to="/jobs"
              className="w-full py-3 px-4 border border-neutral-300 dark:border-neutral-700 hover:border-[#111111] dark:hover:border-white text-[#111111] dark:text-white text-sm font-semibold rounded-xl transition-colors block text-center"
            >
              Post a Job &amp; Invite
            </Link>

            {firebaseUser && firebaseUser.uid !== profile.uid && clientJobs.length > 0 && (
              <div className="pt-4 border-t border-neutral-100 dark:border-neutral-800 space-y-2.5">
                <p className="text-xs font-bold text-[#111111] dark:text-white">
                  Invite to an Open Job (0 Token Cost for Freelancer)
                </p>
                <select
                  value={inviteJobId}
                  onChange={(e) => setInviteJobId(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                >
                  {clientJobs.map((j) => (
                    <option key={j.id} value={j.id}>{j.title}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleInviteToJob}
                  className="w-full py-2.5 px-3 bg-[#111111] dark:bg-white text-white dark:text-[#111111] text-xs font-semibold rounded-lg"
                >
                  Send Free Job Invitation
                </button>
                {inviteNote && <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">{inviteNote}</p>}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
