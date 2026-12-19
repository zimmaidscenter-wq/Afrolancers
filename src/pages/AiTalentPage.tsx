import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { AlertCircle, Bot, CheckCircle2, Loader2 } from 'lucide-react';
import { authFetch, db } from '../lib/firebase';
import { SeoHead } from '../components/SeoHead';
import { usePlatform } from '../context/PlatformContext';
import type { PublicProfile } from '../types/marketplace';

interface AiRecommendation {
  uid: string;
  matchScore: number;
  explanation: string;
  matchedSkills: string[];
}

export const AiTalentPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { cms, formatMoney } = usePlatform();
  const pageCms = cms.pages?.aiTalent;
  const [prompt, setPrompt] = useState(
    searchParams.get('q') ||
      'Find me an experienced web developer who can build an e-commerce website for $500, preferably based in South Africa or Zimbabwe.',
  );
  const [candidates, setCandidates] = useState<PublicProfile[]>([]);
  const [summary, setSummary] = useState('');
  const [disclaimer, setDisclaimer] = useState('');
  const [recommendations, setRecommendations] = useState<AiRecommendation[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    getDocs(query(collection(db, 'publicProfiles'), where('status', '==', 'published'), limit(40)))
      .then((snap) => setCandidates(snap.docs.map((d) => d.data() as PublicProfile).filter((p) => p.accountType === 'freelancer')))
      .catch(() => {});
  }, []);

  const handleMatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const resp = await authFetch('/api/ai/talent-match', {
        method: 'POST',
        body: JSON.stringify({
          query: prompt,
          candidates: candidates.map((c) => ({
            uid: c.uid,
            displayName: c.displayName,
            headline: c.headline,
            country: c.country,
            city: c.city,
            skills: c.skills,
            hourlyRate: c.hourlyRate,
            experienceYears: c.experienceYears,
            ratingAvg: c.ratingAvg,
            languages: c.languages,
          })),
        }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        setError(json.error || 'AI matching unavailable.');
        return;
      }
      setSummary(json.summary || '');
      setDisclaimer(json.disclaimer || 'Inspect full profiles before making hiring decisions.');
      setRecommendations(json.recommendations || []);
    } catch {
      setError('Unable to reach AI Talent Matcher.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-[#F5F5F5] dark:bg-neutral-950 min-h-screen py-10 transition-colors">
      <SeoHead
        title={pageCms?.seoTitle || 'AI Talent Marketplace'}
        description={
          pageCms?.seoDescription ||
          'Describe your hiring brief in ordinary language and discover ranked freelancer recommendations on Afro-Lancers.com.'
        }
      />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="bg-[#111111] dark:bg-neutral-900 border border-neutral-800 text-white rounded-2xl p-6 sm:p-8 space-y-4">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--brand-accent)]">
            <Bot className="w-4 h-4" />
            <span>{pageCms?.kicker || 'AI Talent Marketplace'}</span>
          </div>
          <h1 className="font-display text-3xl font-bold">
            {pageCms?.title || 'Describe who you need in plain language.'}
          </h1>
          <p className="text-sm text-neutral-300">
            {pageCms?.subtitle || 'AI analyzes skills, experience, budget, country, languages, and ratings across published Afro-Lancers profiles.'}{' '}
            ({candidates.length} active profiles indexed).
          </p>
          <form onSubmit={handleMatch} className="space-y-3 pt-2">
            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              className="w-full p-4 text-sm text-[#111111] dark:text-white bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:outline-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-neutral-400">
                AI suggestions are advisory only. Always inspect profiles before hiring.
              </span>
              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center gap-2 px-6 py-3 bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-white text-sm font-semibold rounded-xl disabled:opacity-50"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{loading ? 'Analyzing Talent...' : pageCms?.ctaLabel || 'Find Matching Talent'}</span>
              </button>
            </div>
          </form>
        </div>

        {error && (
          <div className="flex items-start gap-2.5 p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-300">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[var(--brand-accent)]" />
            <span>{error}</span>
          </div>
        )}

        {summary && (
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-2">
            <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">Recruitment Analysis</h2>
            <p className="text-sm text-neutral-700 dark:text-neutral-300">{summary}</p>
            {disclaimer && <p className="text-xs text-neutral-500 dark:text-neutral-400 pt-1">{disclaimer}</p>}
          </div>
        )}

        {recommendations.length > 0 && (
          <div className="space-y-4">
            {recommendations.map((rec) => {
              const prof = candidates.find((c) => c.uid === rec.uid);
              if (!prof) return null;
              return (
                <div key={rec.uid} className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <Link to={`/profile/${prof.uid}`} className="font-display text-lg font-bold text-[#111111] dark:text-white hover:text-[var(--brand-accent)]">
                        {prof.displayName}
                      </Link>
                      {prof.verified && <CheckCircle2 className="w-4 h-4 text-[var(--brand-accent)]" />}
                      <span className="font-mono text-xs font-bold text-[var(--brand-accent)] tabular-nums">
                        {rec.matchScore}% Fit
                      </span>
                    </div>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      {prof.headline} &middot; {prof.city ? `${prof.city}, ` : ''}{prof.country} &middot; {formatMoney(prof.hourlyRate || 25, prof.currency || 'USD')}/hr
                    </p>
                    <p className="text-sm text-neutral-700 dark:text-neutral-300 pt-1">{rec.explanation}</p>
                    {rec.matchedSkills?.length > 0 && (
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">Matched skills: {rec.matchedSkills.join(' · ')}</p>
                    )}
                  </div>
                  <Link
                    to={`/profile/${prof.uid}`}
                    className="px-4 py-2.5 bg-[#111111] dark:bg-white text-white dark:text-[#111111] text-xs font-semibold rounded-xl hover:bg-[#202020] dark:hover:bg-neutral-200 whitespace-nowrap shrink-0 self-start sm:self-center"
                  >
                    Inspect Profile
                  </Link>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
