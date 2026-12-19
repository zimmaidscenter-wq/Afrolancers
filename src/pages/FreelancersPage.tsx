import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { Bookmark, CheckCircle2, ChevronLeft, ChevronRight, MapPin, Search, Star, Trophy } from 'lucide-react';
import { db } from '../lib/firebase';
import { getShortlistedFreelancers, toggleShortlistedFreelancer } from '../lib/shortlist';
import { useAuth } from '../context/AuthContext';
import { usePlatform } from '../context/PlatformContext';
import { SeoHead } from '../components/SeoHead';
import { ResilientImage } from '../components/ResilientImage';
import type { PublicProfile } from '../types/marketplace';

const PAGE_SIZE = 9;

export const FreelancersPage: React.FC = () => {
  const { filter } = useParams<{ filter?: string }>();
  const [searchParams] = useSearchParams();
  const { firebaseUser } = useAuth();
  const { cms, formatMoney } = usePlatform();

  const [profiles, setProfiles] = useState<PublicProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(searchParams.get('q') || '');
  const [countryFilter, setCountryFilter] = useState('');
  const [availabilityFilter, setAvailabilityFilter] = useState('');
  const [maxRate, setMaxRate] = useState('');
  const [page, setPage] = useState(1);
  const [shortlistedIds, setShortlistedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!firebaseUser) {
      setShortlistedIds(new Set());
      return;
    }
    setShortlistedIds(new Set(getShortlistedFreelancers(firebaseUser.uid).map((f) => f.uid)));
  }, [firebaseUser]);

  useEffect(() => {
    if (filter) {
      const normalized = filter.replace(/-/g, ' ');
      if (['zimbabwe', 'south africa', 'kenya', 'nigeria', 'ghana', 'botswana', 'zambia'].includes(normalized.toLowerCase())) {
        setCountryFilter(normalized);
      } else {
        setSearch(normalized.replace(/s$/, ''));
      }
    }
  }, [filter]);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const snap = await getDocs(
          query(collection(db, 'publicProfiles'), where('status', '==', 'published'), limit(60)),
        );
        setProfiles(snap.docs.map((d) => d.data() as PublicProfile));
      } catch (err) {
        console.warn('Could not load freelancer profiles:', err);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const filtered = useMemo(() => {
    return profiles
      .filter((p) => {
        if (p.accountType !== 'freelancer') return false;
        if (countryFilter && !p.country.toLowerCase().includes(countryFilter.toLowerCase())) return false;
        if (availabilityFilter && p.availabilityStatus !== availabilityFilter) return false;
        if (maxRate && (p.hourlyRate || 0) > Number(maxRate)) return false;
        if (search.trim()) {
          const q = search.toLowerCase();
          const hay = [
            p.displayName,
            p.headline || '',
            p.bio || '',
            p.country,
            p.city || '',
            ...(p.skills || []),
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          (Number(Boolean(b.featured)) * 2 + Number(Boolean(b.portfolioPromoted))) -
          (Number(Boolean(a.featured)) * 2 + Number(Boolean(a.portfolioPromoted))),
      );
  }, [profiles, countryFilter, availabilityFilter, maxRate, search]);

  useEffect(() => {
    setPage(1);
  }, [countryFilter, availabilityFilter, maxRate, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paged = useMemo(
    () => filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filtered, page],
  );

  const pageCms = cms.pages?.freelancers;
  const pageTitle = filter
    ? `Freelancers · ${filter.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}`
    : pageCms?.title || 'Find Freelancers & Verified Specialists';

  return (
    <div className="bg-[#F5F5F5] dark:bg-neutral-950 min-h-screen py-10 transition-colors">
      <SeoHead
        title={filter ? pageTitle : pageCms?.seoTitle || pageTitle}
        description={
          pageCms?.seoDescription ||
          'Browse verified African and global freelancers by skill, country, availability, and hourly rate on Afro-Lancers.com.'
        }
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-[var(--brand-accent)]">{pageCms?.kicker || 'Talent Marketplace'}</p>
            <h1 className="font-display text-3xl font-bold text-[#111111] dark:text-white">{pageTitle}</h1>
            {!filter && pageCms?.subtitle && (
              <p className="text-sm text-neutral-600 dark:text-neutral-300 max-w-2xl">{pageCms.subtitle}</p>
            )}
          </div>
          <Link
            to="/ai-talent"
            className="px-4 py-2.5 bg-[#111111] dark:bg-white text-white dark:text-[#111111] text-xs font-semibold rounded-xl hover:bg-[#202020] dark:hover:bg-neutral-200 self-start shrink-0"
          >
            {pageCms?.ctaLabel || 'Try AI Talent Matching'}
          </Link>
        </div>

        {cms.freelancerOfTheMonth?.uid && (
          <Link
            to={`/profile/${cms.freelancerOfTheMonth.uid}`}
            className="block rounded-2xl bg-[#111111] dark:bg-neutral-900 border border-[#202020] dark:border-neutral-800 p-5 text-white hover:border-[var(--brand-accent)] transition-colors"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 rounded-xl overflow-hidden border-2 border-[var(--brand-accent)] shrink-0">
                  <ResilientImage
                    src={cms.freelancerOfTheMonth.avatarUrl}
                    alt={cms.freelancerOfTheMonth.displayName}
                    fallbackLabel={cms.freelancerOfTheMonth.displayName.slice(0, 2).toUpperCase()}
                  />
                </div>
                <div>
                  <p className="text-[11px] font-semibold text-[var(--brand-accent)] inline-flex items-center gap-1.5">
                    <Trophy className="w-3.5 h-3.5" />
                    <span>
                      Freelancer of the Month &middot; {cms.freelancerOfTheMonth.monthLabel} &middot; +
                      {cms.freelancerOfTheMonth.tokensAwarded || 200} Tokens Winner
                    </span>
                  </p>
                  <p className="font-display text-lg font-bold text-white">{cms.freelancerOfTheMonth.displayName}</p>
                  {cms.freelancerOfTheMonth.headline && (
                    <p className="text-xs text-neutral-300">{cms.freelancerOfTheMonth.headline}</p>
                  )}
                </div>
              </div>
              <span className="text-xs font-semibold text-[var(--brand-accent)] shrink-0">View Winner &rarr;</span>
            </div>
          </Link>
        )}

        {/* Filter Bar */}
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="lg:col-span-2 relative">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search skills, titles, or names..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:border-[var(--brand-accent)]"
            />
          </div>
          <input
            type="text"
            value={countryFilter}
            onChange={(e) => setCountryFilter(e.target.value)}
            placeholder="Country (e.g. Zimbabwe)"
            className="px-3 py-2 text-sm bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:border-[var(--brand-accent)]"
          />
          <select
            value={availabilityFilter}
            onChange={(e) => setAvailabilityFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white focus:outline-none focus:border-[var(--brand-accent)]"
          >
            <option value="">All availability</option>
            <option value="available">Available now</option>
            <option value="busy">Limited availability</option>
          </select>
          <input
            type="number"
            min="0"
            value={maxRate}
            onChange={(e) => setMaxRate(e.target.value)}
            placeholder="Max USD/hr"
            className="px-3 py-2 text-sm bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:border-[var(--brand-accent)]"
          />
        </div>

        {/* Results */}
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-60 bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-200 dark:border-neutral-800 animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-12 text-center space-y-3">
            <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">No matching freelancers found</h2>
            <p className="text-sm text-neutral-600 dark:text-neutral-300 max-w-md mx-auto">
              Adjust your search filters or register as a freelancer to publish the first profile matching this criteria.
            </p>
            <div className="pt-2 flex justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setCountryFilter('');
                  setAvailabilityFilter('');
                  setMaxRate('');
                }}
                className="px-4 py-2 text-xs font-semibold border border-neutral-300 dark:border-neutral-700 text-[#111111] dark:text-white rounded-lg hover:bg-[#F5F5F5] dark:hover:bg-neutral-800"
              >
                Reset Filters
              </button>
              <Link to="/auth?mode=join&type=freelancer" className="px-4 py-2 text-xs font-semibold bg-[var(--brand-accent)] text-white rounded-lg">
                Join as Freelancer
              </Link>
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {paged.map((p) => {
                const isSaved = shortlistedIds.has(p.uid);
                return (
                  <div
                    key={p.uid}
                    className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 hover:border-[#111111] dark:hover:border-white rounded-2xl p-6 transition-colors flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-start gap-4">
                        <Link
                          to={`/profile/${p.uid}`}
                          className="w-14 h-14 rounded-xl overflow-hidden border border-neutral-200 dark:border-neutral-700 shrink-0 block"
                        >
                          <ResilientImage src={p.avatarUrl} alt={p.displayName} fallbackLabel={p.displayName.slice(0, 2).toUpperCase()} />
                        </Link>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <Link to={`/profile/${p.uid}`} className="flex items-center gap-1.5 flex-wrap min-w-0">
                              <h2 className="font-display text-base font-bold text-[#111111] dark:text-white truncate hover:text-[var(--brand-accent)]">
                                {p.displayName}
                              </h2>
                              {p.verified && <CheckCircle2 className="w-4 h-4 text-[var(--brand-accent)] shrink-0" />}
                              {p.featured && (
                                <span className="text-[10px] font-bold text-[var(--brand-accent)]">Featured</span>
                              )}
                              {p.portfolioPromoted && !p.featured && (
                                <span className="text-[10px] font-bold text-neutral-500 dark:text-neutral-300">Promoted Portfolio</span>
                              )}
                              {cms.freelancerOfTheMonth?.uid === p.uid && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[var(--brand-accent)]">
                                  <Trophy className="w-3 h-3" />
                                  <span>FOTM</span>
                                </span>
                              )}
                            </Link>
                            {firebaseUser && firebaseUser.uid !== p.uid && (
                              <button
                                type="button"
                                aria-label={isSaved ? 'Remove from shortlist' : 'Shortlist freelancer'}
                                onClick={() => {
                                  const res = toggleShortlistedFreelancer(firebaseUser.uid, {
                                    uid: p.uid,
                                    displayName: p.displayName,
                                    headline: p.headline,
                                    country: p.country,
                                    hourlyRate: p.hourlyRate,
                                    currency: p.currency,
                                    avatarUrl: p.avatarUrl,
                                  });
                                  setShortlistedIds(new Set(res.list.map((f) => f.uid)));
                                }}
                                className={`p-1.5 rounded-lg border shrink-0 transition-colors ${
                                  isSaved
                                    ? 'border-[var(--brand-accent)] bg-red-50 dark:bg-red-950/30 text-[var(--brand-accent)]'
                                    : 'border-neutral-200 dark:border-neutral-700 text-neutral-500 hover:border-[#111111] dark:hover:border-white'
                                }`}
                              >
                                <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-[var(--brand-accent)]' : ''}`} />
                              </button>
                            )}
                          </div>
                          <p className="text-xs text-neutral-600 dark:text-neutral-300 line-clamp-1">{p.headline || 'Freelance Specialist'}</p>
                          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 inline-flex items-center gap-1">
                            <MapPin className="w-3 h-3" />
                            <span>{p.city ? `${p.city}, ` : ''}{p.country}</span>
                          </p>
                        </div>
                      </div>
                      <Link to={`/profile/${p.uid}`} className="block">
                        <p className="text-xs text-neutral-600 dark:text-neutral-300 mt-4 line-clamp-3">{p.bio || 'Available for direct hire and project contracts.'}</p>
                        {p.skills && p.skills.length > 0 && (
                          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-3 truncate">{p.skills.slice(0, 5).join(' · ')}</p>
                        )}
                      </Link>
                    </div>

                    <Link
                      to={`/profile/${p.uid}`}
                      className="mt-5 pt-4 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between text-xs"
                    >
                      <span className="font-mono font-bold text-[#111111] dark:text-white tabular-nums">
                        {formatMoney(p.hourlyRate || 25, p.currency || 'USD')}/hr
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono text-neutral-600 dark:text-neutral-300 tabular-nums">
                        <Star className="w-3.5 h-3.5 text-[var(--brand-accent)] fill-[var(--brand-accent)]" />
                        {(p.ratingAvg || 0).toFixed(1)} ({p.reviewCount || 0})
                      </span>
                    </Link>
                  </div>
                );
              })}
            </div>
            {totalPages > 1 && (
              <div className="flex items-center justify-between pt-2 text-xs">
                <span className="text-neutral-500 dark:text-neutral-400 font-mono">
                  Page {page} of {totalPages} ({filtered.length} freelancers)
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
    </div>
  );
};
