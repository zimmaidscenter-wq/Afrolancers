import React, { useMemo } from 'react';
import {
  Award,
  BarChart3,
  Briefcase,
  CheckCircle2,
  Coins,
  Globe2,
  Layers,
  ShieldAlert,
  Star,
  Users,
} from 'lucide-react';
import type {
  DisputeRecord,
  JobPosting,
  Project,
  Proposal,
  PublicProfile,
  Review,
  ServiceListing,
  ServiceOrder,
  SupportTicket,
  TokenTransactionRecord,
  UserAccount,
} from '../../types/marketplace';

interface AdminStatisticsBoardProps {
  users: UserAccount[];
  profiles: PublicProfile[];
  jobs: JobPosting[];
  services: ServiceListing[];
  proposals: Proposal[];
  projects: Project[];
  serviceOrders: ServiceOrder[];
  reviews: Review[];
  tokenTransactions: TokenTransactionRecord[];
  tickets: SupportTicket[];
  disputes: DisputeRecord[];
  securityEvents: Array<{ id: string; userId: string; eventType: string; severity: string; detail: string }>;
  ads: Array<{ id: string; title: string; placement: string; status: string }>;
  formatMoney: (amount: number, sourceCurrency?: string) => string;
}

export const AdminStatisticsBoard: React.FC<AdminStatisticsBoardProps> = ({
  users,
  profiles,
  jobs,
  services,
  proposals,
  projects,
  serviceOrders,
  reviews,
  tokenTransactions,
  tickets,
  disputes,
  securityEvents,
  ads,
  formatMoney,
}) => {
  const stats = useMemo(() => {
    const freelancers = users.filter((u) => u.accountType === 'freelancer');
    const clients = users.filter((u) => u.accountType === 'client' || u.accountType === 'company');
    const verifiedUsers = users.filter((u) => u.verified).length;
    const suspendedUsers = users.filter((u) => u.suspended).length;
    const publishedProfiles = profiles.filter((p) => p.status === 'published').length;

    const openJobs = jobs.filter((j) => j.status === 'published' || j.status === 'in_progress').length;
    const closedJobs = jobs.filter((j) => j.status === 'closed' || j.status === 'completed').length;
    const publishedServices = services.filter((s) => s.status === 'published').length;
    const featuredListings =
      jobs.filter((j) => j.featured).length +
      services.filter((s) => s.featured || s.sponsored).length +
      profiles.filter((p) => p.featured || p.portfolioPromoted).length;

    const acceptedProposals = proposals.filter((p) => p.status === 'accepted').length;
    const shortlistedProposals = proposals.filter((p) => p.status === 'shortlisted').length;
    const proposalConversionPct =
      proposals.length > 0 ? Math.round((acceptedProposals / proposals.length) * 100) : 0;

    const activeProjects = projects.filter((p) => p.status === 'active').length;
    const completedProjects = projects.filter((p) => p.status === 'completed').length;
    const completedOrders = serviceOrders.filter((o) => o.status === 'completed').length;
    const activeOrders = serviceOrders.filter((o) => ['in_progress', 'delivered', 'revision_requested'].includes(o.status)).length;

    const avgRating =
      reviews.length > 0
        ? (reviews.reduce((sum, r) => sum + (Number(r.overall) || 0), 0) / reviews.length).toFixed(2)
        : '—';

    const totalProposalTokensBalance = users.reduce((sum, u) => sum + (u.proposalTokens ?? 0), 0);
    const totalAiCreditsBalance = users.reduce((sum, u) => sum + (u.aiCredits ?? 0), 0);
    const avgJobBudget =
      jobs.length > 0
        ? jobs.reduce((sum, j) => sum + ((Number(j.budgetMin) + Number(j.budgetMax)) / 2 || 0), 0) / jobs.length
        : 0;

    // Category distribution across jobs & services
    const categoryCounts = new Map<string, number>();
    [...jobs, ...services].forEach((item) => {
      const cat = item.category || 'Other';
      categoryCounts.set(cat, (categoryCounts.get(cat) || 0) + 1);
    });
    const topCategories = Array.from(categoryCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
    const maxCatCount = Math.max(1, ...topCategories.map((c) => c[1]));

    // Geographic distribution across users (fallback to profiles)
    const countryCounts = new Map<string, number>();
    const geoSource = users.length > 0 ? users : profiles;
    geoSource.forEach((u) => {
      const c = (u.country || 'Unspecified').trim() || 'Unspecified';
      countryCounts.set(c, (countryCounts.get(c) || 0) + 1);
    });
    const topCountries = Array.from(countryCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
    const maxCountryCount = Math.max(1, ...topCountries.map((c) => c[1]));

    // Subscription Tier Mix
    const tierCounts = new Map<string, number>();
    users.forEach((u) => {
      const rawPlan = u.subscriptionPlanId || 'free';
      const tier = rawPlan.replace(/^(freelancer-|client-)/i, '').toLowerCase();
      tierCounts.set(tier, (tierCounts.get(tier) || 0) + 1);
    });
    const tierBreakdown = Array.from(tierCounts.entries()).sort((a, b) => b[1] - a[1]);
    const maxTierCount = Math.max(1, ...tierBreakdown.map((t) => t[1]));

    const openTickets = tickets.filter((t) => t.status === 'open' || t.status === 'in_progress').length;
    const openDisputes = disputes.filter((d) => d.status === 'open' || d.status === 'under_review').length;
    const activeAds = ads.filter((a) => a.status === 'active').length;
    const contactFlags = securityEvents.filter((e) => e.eventType === 'OFF_PLATFORM_CONTACT_FLAG').length;

    return {
      freelancersCount: freelancers.length,
      clientsCount: clients.length,
      verifiedUsers,
      verifiedPct: users.length > 0 ? Math.round((verifiedUsers / users.length) * 100) : 0,
      suspendedUsers,
      publishedProfiles,
      openJobs,
      closedJobs,
      publishedServices,
      featuredListings,
      acceptedProposals,
      shortlistedProposals,
      proposalConversionPct,
      activeProjects,
      completedProjects,
      completedOrders,
      activeOrders,
      avgRating,
      totalProposalTokensBalance,
      totalAiCreditsBalance,
      avgJobBudget,
      topCategories,
      maxCatCount,
      topCountries,
      maxCountryCount,
      tierBreakdown,
      maxTierCount,
      openTickets,
      openDisputes,
      activeAds,
      contactFlags,
    };
  }, [users, profiles, jobs, services, proposals, projects, serviceOrders, reviews, tickets, disputes, ads, securityEvents]);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[var(--brand-accent)] flex items-center gap-1.5">
            <BarChart3 className="w-4 h-4" />
            <span>Marketplace Telemetry &amp; Growth Board</span>
          </p>
          <h2 className="font-display text-xl font-bold text-[#111111] dark:text-white mt-0.5">
            Live Platform Statistics &amp; Conversion Metrics
          </h2>
        </div>
        <div className="flex flex-wrap gap-3 text-xs">
          <div className="px-3 py-2 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800 font-mono">
            Avg Job Budget: <span className="font-bold text-[#111111] dark:text-white">{formatMoney(stats.avgJobBudget)}</span>
          </div>
          <div className="px-3 py-2 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800 font-mono">
            Avg Review: <span className="font-bold text-[var(--brand-accent)]">{stats.avgRating} / 5.0</span>
          </div>
        </div>
      </div>

      {/* Top 4 Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
            <span>User Composition</span>
            <Users className="w-4 h-4 text-[var(--brand-accent)]" />
          </div>
          <p className="font-mono text-3xl font-bold text-[#111111] dark:text-white tabular-nums">{users.length}</p>
          <p className="text-xs text-neutral-600 dark:text-neutral-300">
            {stats.freelancersCount} freelancers &middot; {stats.clientsCount} clients &middot; {stats.publishedProfiles} live profiles
          </p>
        </div>

        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
            <span>Supply &amp; Demand</span>
            <Briefcase className="w-4 h-4 text-[var(--brand-accent)]" />
          </div>
          <p className="font-mono text-3xl font-bold text-[#111111] dark:text-white tabular-nums">
            {stats.openJobs} <span className="text-base font-normal text-neutral-400">/ {stats.publishedServices} gigs</span>
          </p>
          <p className="text-xs text-neutral-600 dark:text-neutral-300">
            {proposals.length} bids &middot; <span className="font-semibold text-emerald-600 dark:text-emerald-400">{stats.proposalConversionPct}%</span> hire conversion
          </p>
        </div>

        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
            <span>Active Delivery &amp; Quality</span>
            <Star className="w-4 h-4 text-[var(--brand-accent)]" />
          </div>
          <p className="font-mono text-3xl font-bold text-[#111111] dark:text-white tabular-nums">
            {stats.activeProjects + stats.activeOrders}
          </p>
          <p className="text-xs text-neutral-600 dark:text-neutral-300">
            {stats.completedProjects + stats.completedOrders} completed &middot; {reviews.length} verified reviews
          </p>
        </div>

        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
            <span>Dual-Wallet Circulation</span>
            <Coins className="w-4 h-4 text-[var(--brand-accent)]" />
          </div>
          <p className="font-mono text-2xl font-bold text-[#111111] dark:text-white tabular-nums">
            {stats.totalProposalTokensBalance.toLocaleString()} PT
          </p>
          <p className="text-xs text-neutral-600 dark:text-neutral-300 font-mono">
            {stats.totalAiCreditsBalance.toLocaleString()} AI Credits &middot; {tokenTransactions.length} ledger logs
          </p>
        </div>
      </div>

      {/* Distribution Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Top Categories */}
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-bold text-[#111111] dark:text-white flex items-center gap-2">
              <Layers className="w-4 h-4 text-[var(--brand-accent)]" />
              <span>Top Categories (Jobs + Gigs)</span>
            </h3>
          </div>
          {stats.topCategories.length === 0 ? (
            <p className="text-xs text-neutral-500 dark:text-neutral-400">No job or service listings recorded yet.</p>
          ) : (
            <div className="space-y-3 text-xs">
              {stats.topCategories.map(([name, count]) => (
                <div key={name} className="space-y-1">
                  <div className="flex justify-between gap-2 font-medium text-[#111111] dark:text-neutral-200">
                    <span className="truncate">{name}</span>
                    <span className="font-mono font-bold tabular-nums shrink-0">{count}</span>
                  </div>
                  <svg className="w-full h-2.5 rounded-full bg-[#F5F5F5] dark:bg-neutral-800" viewBox="0 0 100 4" preserveAspectRatio="none">
                    <rect width={Math.max(4, (count / stats.maxCatCount) * 100)} height="4" fill="var(--brand-accent)" rx="2" />
                  </svg>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Country Distribution */}
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
          <h3 className="font-display text-base font-bold text-[#111111] dark:text-white flex items-center gap-2">
            <Globe2 className="w-4 h-4 text-[var(--brand-accent)]" />
            <span>Global Footprint by Country</span>
          </h3>
          {stats.topCountries.length === 0 ? (
            <p className="text-xs text-neutral-500 dark:text-neutral-400">No user geography data yet.</p>
          ) : (
            <div className="space-y-3 text-xs">
              {stats.topCountries.map(([country, count]) => (
                <div key={country} className="space-y-1">
                  <div className="flex justify-between gap-2 font-medium text-[#111111] dark:text-neutral-200">
                    <span className="truncate">{country}</span>
                    <span className="font-mono font-bold tabular-nums shrink-0">{count}</span>
                  </div>
                  <svg className="w-full h-2.5 rounded-full bg-[#F5F5F5] dark:bg-neutral-800" viewBox="0 0 100 4" preserveAspectRatio="none">
                    <rect width={Math.max(4, (count / stats.maxCountryCount) * 100)} height="4" fill="#059669" rx="2" />
                  </svg>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Subscription Tiers */}
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
          <h3 className="font-display text-base font-bold text-[#111111] dark:text-white flex items-center gap-2">
            <Award className="w-4 h-4 text-[var(--brand-accent)]" />
            <span>Membership &amp; Tier Adoption</span>
          </h3>
          {stats.tierBreakdown.length === 0 ? (
            <p className="text-xs text-neutral-500 dark:text-neutral-400">No membership records yet.</p>
          ) : (
            <div className="space-y-3 text-xs">
              {stats.tierBreakdown.map(([tier, count]) => (
                <div key={tier} className="space-y-1">
                  <div className="flex justify-between gap-2 font-medium text-[#111111] dark:text-neutral-200">
                    <span className="capitalize">{tier}</span>
                    <span className="font-mono font-bold tabular-nums shrink-0">
                      {count} ({users.length > 0 ? Math.round((count / users.length) * 100) : 0}%)
                    </span>
                  </div>
                  <svg className="w-full h-2.5 rounded-full bg-[#F5F5F5] dark:bg-neutral-800" viewBox="0 0 100 4" preserveAspectRatio="none">
                    <rect width={Math.max(4, (count / stats.maxTierCount) * 100)} height="4" fill="#111111" className="dark:fill-white" rx="2" />
                  </svg>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Funnel & Trust Matrix */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
          <h3 className="font-display text-base font-bold text-[#111111] dark:text-white">
            Marketplace Pipeline &amp; Funnel Health
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800/70">
              <p className="text-neutral-500 dark:text-neutral-400">Proposals Submitted</p>
              <p className="font-mono text-xl font-bold text-[#111111] dark:text-white mt-1 tabular-nums">{proposals.length}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800/70">
              <p className="text-neutral-500 dark:text-neutral-400">Shortlisted Bids</p>
              <p className="font-mono text-xl font-bold text-[#111111] dark:text-white mt-1 tabular-nums">{stats.shortlistedProposals}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800/70">
              <p className="text-neutral-500 dark:text-neutral-400">Accepted Hires</p>
              <p className="font-mono text-xl font-bold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">{stats.acceptedProposals}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800/70">
              <p className="text-neutral-500 dark:text-neutral-400">Active Projects</p>
              <p className="font-mono text-xl font-bold text-[#111111] dark:text-white mt-1 tabular-nums">{stats.activeProjects}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800/70">
              <p className="text-neutral-500 dark:text-neutral-400">Completed Projects</p>
              <p className="font-mono text-xl font-bold text-[#111111] dark:text-white mt-1 tabular-nums">{stats.completedProjects}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800/70">
              <p className="text-neutral-500 dark:text-neutral-400">Promoted Items</p>
              <p className="font-mono text-xl font-bold text-[var(--brand-accent)] mt-1 tabular-nums">{stats.featuredListings}</p>
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
          <h3 className="font-display text-base font-bold text-[#111111] dark:text-white flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-[var(--brand-accent)]" />
            <span>Trust, Safety &amp; Governance Pulse</span>
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800/70">
              <p className="text-neutral-500 dark:text-neutral-400">Verified Accounts</p>
              <p className="font-mono text-xl font-bold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
                {stats.verifiedUsers} <span className="text-xs font-normal text-neutral-500">({stats.verifiedPct}%)</span>
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800/70">
              <p className="text-neutral-500 dark:text-neutral-400">Suspended Users</p>
              <p className="font-mono text-xl font-bold text-[#111111] dark:text-white mt-1 tabular-nums">{stats.suspendedUsers}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800/70">
              <p className="text-neutral-500 dark:text-neutral-400">Open Disputes</p>
              <p className="font-mono text-xl font-bold text-[var(--brand-accent)] mt-1 tabular-nums">{stats.openDisputes}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800/70">
              <p className="text-neutral-500 dark:text-neutral-400">Open Support Tickets</p>
              <p className="font-mono text-xl font-bold text-[#111111] dark:text-white mt-1 tabular-nums">{stats.openTickets}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800/70">
              <p className="text-neutral-500 dark:text-neutral-400">Off-Platform Flags</p>
              <p className="font-mono text-xl font-bold text-[#111111] dark:text-white mt-1 tabular-nums">{stats.contactFlags}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800/70">
              <p className="text-neutral-500 dark:text-neutral-400">Active Ad Slots</p>
              <p className="font-mono text-xl font-bold text-[#111111] dark:text-white mt-1 tabular-nums flex items-center gap-1">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>{stats.activeAds}</span>
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
