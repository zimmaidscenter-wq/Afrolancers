export type AccountType = 'freelancer' | 'client' | 'company' | 'admin';
export type AdminRole = 'user' | 'super_admin' | 'finance_admin' | 'support_admin' | 'content_admin' | 'moderator';

export type CurrencyCode =
  | 'USD'
  | 'EUR'
  | 'GBP'
  | 'ZAR'
  | 'NGN'
  | 'KES'
  | 'GHS'
  | 'BWP'
  | 'ZMW'
  | 'EGP'
  | 'CAD'
  | 'BRL'
  | 'MXN'
  | 'AUD'
  | 'NZD'
  | 'INR'
  | 'SGD'
  | 'HKD'
  | 'JPY'
  | 'IDR'
  | 'PHP';

export interface UserAccount {
  uid: string;
  email: string;
  fullName: string;
  username: string;
  phone?: string;
  country?: string;
  city?: string;
  accountType: AccountType;
  role: AdminRole;
  avatarUrl?: string;
  verified: boolean;
  suspended: boolean;
  twoFactorEnabled?: boolean;
  aiCredits: number;
  proposalTokens?: number;
  lastMonthlyTokenGrantAt?: unknown;
  lastRefundProposalId?: string;
  premiumVerificationPaid?: boolean;
  corporatePackageId?: string;
  subscriptionPlanId?: string;
  subscriptionStatus?: 'active' | 'trial' | 'cancelled' | 'expired';
  notificationPrefs?: Record<string, boolean>;
  termsAccepted: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PortfolioItem {
  id: string;
  title: string;
  summary: string;
  url?: string;
  imageUrl?: string;
  mediaType?: 'image' | 'pdf' | 'video' | 'link';
  tags?: string[];
}

export interface PublicProfile {
  uid: string;
  accountType: 'freelancer' | 'client' | 'company';
  displayName: string;
  username: string;
  headline?: string;
  bio?: string;
  avatarUrl?: string;
  country: string;
  city?: string;
  languages?: string[];
  skills?: string[];
  experienceYears?: number;
  hourlyRate?: number;
  currency?: string;
  availabilityStatus?: 'available' | 'busy' | 'unavailable';
  education?: string;
  certifications?: string[];
  employmentHistory?: string[];
  portfolioItems?: PortfolioItem[];
  portfolioPromoted?: boolean;
  companyWebsite?: string;
  industry?: string;
  verified?: boolean;
  achievementTier?: 'Standard' | 'Rising Talent' | 'Top Rated' | 'Elite Pro';
  featured?: boolean;
  ratingAvg?: number;
  reviewCount?: number;
  completedProjects?: number;
  responseTimeHours?: number;
  profileCompletion?: number;
  status: 'published' | 'hidden' | 'draft';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description?: string;
  iconName?: string;
  subcategories?: string[];
  active: boolean;
  sortOrder: number;
}

export interface JobPosting {
  id: string;
  clientId: string;
  clientName: string;
  title: string;
  slug?: string;
  category: string;
  subcategory?: string;
  description: string;
  requiredSkills?: string[];
  experienceLevel?: 'entry' | 'intermediate' | 'expert';
  jobType: 'fixed' | 'hourly' | 'contract';
  duration?: string;
  locationType?: 'remote' | 'onsite' | 'hybrid';
  country?: string;
  city?: string;
  budgetMin: number;
  budgetMax: number;
  currency: string;
  freelancersNeeded?: number;
  deadline?: string;
  featured?: boolean;
  status: 'draft' | 'published' | 'paused' | 'closed' | 'in_progress' | 'completed';
  proposalCount?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Proposal {
  id: string;
  jobId: string;
  jobTitle?: string;
  clientId: string;
  freelancerId: string;
  freelancerName?: string;
  freelancerHeadline?: string;
  coverLetter: string;
  proposedAmount: number;
  currency: string;
  deliveryDays: number;
  sampleLinks?: string[];
  aiGenerated?: boolean;
  tokenCost?: number;
  invited?: boolean;
  tokensRefunded?: boolean;
  status: 'submitted' | 'viewed' | 'shortlisted' | 'interviewing' | 'accepted' | 'rejected' | 'withdrawn';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ServicePackage {
  tier: 'Basic' | 'Standard' | 'Premium';
  price: number;
  description: string;
  deliveryDays: number;
  revisions: number;
  features: string[];
}

export interface ServiceListing {
  id: string;
  sellerId: string;
  sellerName: string;
  title: string;
  slug?: string;
  category: string;
  description: string;
  imageUrl?: string;
  skills?: string[];
  tags?: string[];
  startingPrice: number;
  currency: string;
  deliveryDays: number;
  revisions?: number;
  packages?: ServicePackage[];
  faqs?: Array<{ q: string; a: string }>;
  featured?: boolean;
  sponsored?: boolean;
  ratingAvg?: number;
  orderCount?: number;
  status: 'published' | 'paused' | 'draft';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ServiceOrder {
  id: string;
  serviceId: string;
  serviceTitle?: string;
  packageTier: 'Basic' | 'Standard' | 'Premium';
  sellerId: string;
  sellerName?: string;
  buyerId: string;
  buyerName?: string;
  amount: number;
  platformFee?: number;
  netSellerAmount?: number;
  currency: string;
  requirements?: string;
  deliverableNote?: string;
  deliverableUrl?: string;
  revisionNote?: string;
  paymentProvider?: string;
  paymentReference?: string;
  paymentStatus: 'pending_payment' | 'paid' | 'refunded';
  status: 'awaiting_payment' | 'in_progress' | 'delivered' | 'revision_requested' | 'completed' | 'disputed' | 'cancelled';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Project {
  id: string;
  jobId?: string;
  proposalId?: string;
  title: string;
  description?: string;
  clientId: string;
  clientName?: string;
  freelancerId: string;
  freelancerName?: string;
  budget: number;
  currency: string;
  status: 'active' | 'completed' | 'disputed' | 'cancelled';
  progressPercent?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Milestone {
  id: string;
  projectId: string;
  title: string;
  description?: string;
  amount: number;
  currency: string;
  dueDate?: string;
  status: 'pending' | 'funded' | 'in_progress' | 'submitted' | 'approved' | 'released' | 'disputed';
  deliverableSummary?: string;
  deliverableUrl?: string;
  revisionFeedback?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProjectTask {
  id: string;
  projectId: string;
  title: string;
  assignedTo?: string;
  priority?: 'low' | 'medium' | 'high';
  dueDate?: string;
  completed: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Conversation {
  id: string;
  participantA: string;
  participantAName?: string;
  participantB: string;
  participantBName?: string;
  projectId?: string;
  lastMessage?: string;
  lastSenderId?: string;
  reported?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName?: string;
  body: string;
  translatedBody?: string;
  attachmentName?: string;
  attachmentUrl?: string;
  createdAt?: unknown;
}

export interface Review {
  id: string;
  targetUserId: string;
  reviewerId: string;
  reviewerName?: string;
  referenceType: 'project' | 'service_order';
  referenceId: string;
  communication?: number;
  quality?: number;
  professionalism?: number;
  timeliness?: number;
  overall: number;
  comment: string;
  sellerResponse?: string;
  verified?: boolean;
  flagged?: boolean;
  createdAt?: unknown;
}

export type TransactionType =
  | 'milestone'
  | 'service_order'
  | 'subscription'
  | 'featured_listing'
  | 'ai_credits'
  | 'proposal_tokens'
  | 'corporate_package'
  | 'verification_service'
  | 'portfolio_promotion'
  | 'withdrawal'
  | 'refund'
  | 'ad_campaign';

export type PaymentProviderId =
  | 'stripe'
  | 'paypal'
  | 'paynow'
  | 'paystack'
  | 'flutterwave'
  | 'dpo'
  | 'adyen'
  | 'dlocal'
  | 'razorpay'
  | 'xendit'
  | 'airwallex'
  | 'pesapal'
  | 'pesepay';

export interface TransactionRecord {
  id: string;
  userId: string;
  counterpartyId?: string;
  type: TransactionType;
  referenceId?: string;
  amount: number;
  platformFee?: number;
  netAmount?: number;
  currency: string;
  provider: PaymentProviderId;
  providerTxId?: string;
  idempotencyKey: string;
  status: 'pending' | 'verified' | 'failed' | 'refunded';
  invoiceNumber: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WithdrawalRequest {
  id: string;
  userId: string;
  userName?: string;
  amount: number;
  currency: string;
  method: string;
  accountDetails?: string;
  status: 'pending' | 'approved' | 'paid' | 'rejected';
  adminNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface NotificationItem {
  id: string;
  userId: string;
  title: string;
  body: string;
  type?: string;
  link?: string;
  read: boolean;
  createdAt?: unknown;
}

export interface SupportTicket {
  id: string;
  userId: string;
  userName?: string;
  subject: string;
  category: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  description: string;
  status: 'open' | 'in_progress' | 'awaiting_user' | 'resolved' | 'closed';
  adminReply?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DisputeRecord {
  id: string;
  referenceType: 'project' | 'service_order';
  referenceId: string;
  openerId: string;
  respondentId: string;
  reason: string;
  aiSummary?: string;
  resolutionNote?: string;
  status: 'open' | 'under_review' | 'resolved' | 'closed';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BlogPost {
  id: string;
  title: string;
  slug: string;
  category: string;
  excerpt?: string;
  content: string;
  imageUrl?: string;
  authorName?: string;
  tags?: string[];
  metaTitle?: string;
  metaDescription?: string;
  status: 'draft' | 'published' | 'scheduled';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SubscriptionPlan {
  id: string;
  audience: 'freelancer' | 'client';
  name: string;
  subtitle: string;
  monthlyPrice: number;
  annualPrice: number;
  currency: string;
  proposalLimit: number;
  jobLimit: number;
  aiCreditAllowance: number;
  proposalTokenMonthly?: number;
  commissionPct?: number;
  features: string[];
  active: boolean;
}

export interface CommissionOverride {
  id: string;
  label: string;
  scope: 'category' | 'country' | 'campaign';
  matchValue: string;
  commissionPct: number;
  active: boolean;
  note?: string;
}

export interface TokenPack {
  id: string;
  tokens: number;
  price: number;
  label?: string;
}

export interface ProposalTokenConfig {
  registrationBonus: number;
  monthlyFree: number;
  monthlyPro: number;
  monthlyElite: number;
  minApplyCost: number;
  maxApplyCost: number;
  budgetThresholds: Array<{ maxBudget: number; cost: number }>;
  categoryAdjustments: Record<string, number>;
  packs: TokenPack[];
}

export interface CorporatePackage {
  id: string;
  name: string;
  subtitle: string;
  price: number;
  currency: string;
  jobSlots: number;
  aiCreditsIncluded: number;
  shortlistSupport: boolean;
  features: string[];
  active: boolean;
}

export interface TokenTransactionRecord {
  id: string;
  userId: string;
  creditType: 'proposal_tokens' | 'ai_credits';
  action:
    | 'registration_bonus'
    | 'monthly_allocation'
    | 'job_application'
    | 'job_refund'
    | 'purchase'
    | 'ai_usage'
    | 'admin_grant'
    | 'award';
  delta: number;
  balanceAfter: number;
  referenceId?: string;
  note: string;
  createdAt?: unknown;
}

export interface JobInvitation {
  id: string;
  jobId: string;
  jobTitle: string;
  clientId: string;
  clientName: string;
  freelancerId: string;
  freelancerName?: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt?: unknown;
}

export interface MonetisationConfig {
  freelancerCommissionPct: number;
  tierCommissions: {
    free: number;
    pro: number;
    elite: number;
  };
  commissionOverrides: CommissionOverride[];
  clientServiceFeePct: number;
  minCommission: number;
  maxCommission: number;
  featuredJobPrice: number;
  featuredProfilePrice: number;
  featuredServicePrice: number;
  sponsoredServicePrice: number;
  premiumVerificationPrice: number;
  portfolioPromotionPrice: number;
  adPlacementPrices: {
    homepage_banner: number;
    marketplace_sidebar: number;
    category_spotlight: number;
  };
  aiCreditPackPrice: number;
  aiCreditPackAmount: number;
  aiCreditPacks: TokenPack[];
  proposalTokenConfig: ProposalTokenConfig;
  corporatePackages: CorporatePackage[];
  trialDays: number;
  plans: SubscriptionPlan[];
}

export interface FreelancerOfTheMonth {
  uid: string;
  displayName: string;
  headline?: string;
  avatarUrl?: string;
  country?: string;
  city?: string;
  monthLabel: string;
  awardNote?: string;
  tokensAwarded: number;
  awardedAt?: string;
}

export type CmsPageKey =
  | 'home'
  | 'freelancers'
  | 'jobs'
  | 'services'
  | 'aiTalent'
  | 'categories'
  | 'pricing'
  | 'howItWorks'
  | 'about'
  | 'contact'
  | 'blog'
  | 'support';

export interface CmsPageCopy {
  kicker: string;
  title: string;
  subtitle: string;
  description?: string;
  seoTitle?: string;
  seoDescription?: string;
  ctaLabel?: string;
  imageUrl?: string;
}

export interface SiteCmsConfig {
  siteName: string;
  tagline: string;
  heroHeadline: string;
  heroSubheadline: string;
  footerTagline?: string;
  newsletterPrompt?: string;
  announcementText: string;
  announcementEnabled: boolean;
  maintenanceMode: boolean;
  contactEmail: string;
  supportPhone: string;
  officeAddress: string;
  legalPrivacy?: string;
  legalTerms?: string;
  legalEscrow?: string;
  freelancerOfTheMonth?: FreelancerOfTheMonth;
  pages?: Partial<Record<CmsPageKey, CmsPageCopy>>;
  faqs: Array<{ question: string; answer: string }>;
  testimonials: Array<{ name: string; role: string; company: string; quote: string; outcome: string }>;
}
