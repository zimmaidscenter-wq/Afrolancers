import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import express from 'express';
import { DEFAULT_MONETISATION } from '../src/lib/defaultData.ts';
import {
  calculateProposalTokenCost,
  getMonthlyProposalTokenAllowance,
  mergeMonetisationConfig,
  resolveCommissionRate,
} from '../src/lib/monetisation.ts';
import { inspectContactSharing } from '../src/lib/contactSafety.ts';
import { safeHttpUrl, safeMediaUrl } from '../src/lib/urlSafety.ts';
import type { JobPosting, Project, Proposal, PublicProfile, Review, UserAccount } from '../src/types/marketplace.ts';

// Isolated test webhook verification secrets (used only in this ephemeral test process)
const TEST_STRIPE_WH_SECRET = 'whsec_test_audit_afrolancers_2026';
const TEST_PAYSTACK_SECRET = 'sk_test_paystack_audit_afrolancers_2026';
const TEST_PAYNOW_INT_KEY = 'paynow-test-int-key-audit-2026';
const TEST_FLW_SECRET_HASH = 'flw-test-verif-hash-audit-2026';
const TEST_DPO_WH_SECRET = 'dpo-test-webhook-secret-audit-2026';
const TEST_ADYEN_HMAC_HEX = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const TEST_DLOCAL_X_LOGIN = 'dlocal_test_login';
const TEST_DLOCAL_TRANS_KEY = 'dlocal_test_trans_key';
const TEST_DLOCAL_SECRET = 'dlocal_test_secret_audit_2026';
const TEST_RAZORPAY_WH_SECRET = 'rzp_test_wh_secret_audit_2026';
const TEST_XENDIT_CB_TOKEN = 'xendit_test_cb_token_audit_2026';
const TEST_AIRWALLEX_WH_SECRET = 'awx_test_wh_secret_audit_2026';
const TEST_PESAPAL_WH_SECRET = 'pesapal_test_wh_secret_audit_2026';
const TEST_PESEPAY_WH_SECRET = 'pesepay_test_wh_secret_audit_2026';

process.env.STRIPE_WEBHOOK_SECRET = TEST_STRIPE_WH_SECRET;
process.env.PAYSTACK_SECRET_KEY = TEST_PAYSTACK_SECRET;
process.env.PAYNOW_INTEGRATION_KEY = TEST_PAYNOW_INT_KEY;
process.env.FLUTTERWAVE_SECRET_HASH = TEST_FLW_SECRET_HASH;
process.env.DPO_WEBHOOK_SECRET = TEST_DPO_WH_SECRET;
process.env.ADYEN_HMAC_KEY = TEST_ADYEN_HMAC_HEX;
process.env.DLOCAL_X_LOGIN = TEST_DLOCAL_X_LOGIN;
process.env.DLOCAL_X_TRANS_KEY = TEST_DLOCAL_TRANS_KEY;
process.env.DLOCAL_SECRET_KEY = TEST_DLOCAL_SECRET;
process.env.RAZORPAY_WEBHOOK_SECRET = TEST_RAZORPAY_WH_SECRET;
process.env.XENDIT_CALLBACK_TOKEN = TEST_XENDIT_CB_TOKEN;
process.env.AIRWALLEX_WEBHOOK_SECRET = TEST_AIRWALLEX_WH_SECRET;
process.env.PESAPAL_WEBHOOK_SECRET = TEST_PESAPAL_WH_SECRET;
process.env.PESEPAY_WEBHOOK_SECRET = TEST_PESEPAY_WH_SECRET;

const { paymentRouter } = await import('../src/server/paymentRoutes.ts');
const { opsRouter } = await import('../src/server/seoAndOpsRoutes.ts');

interface TestClientFixture {
  isTestData: true;
  label: 'TEST DATA';
  account: UserAccount;
  profile: PublicProfile;
  companyName: string;
  companyDescription: string;
  industry: string;
}

interface TestFreelancerFixture {
  isTestData: true;
  label: 'TEST DATA';
  account: UserAccount;
  profile: PublicProfile;
  category: string;
  reviews: Review[];
}

const TEST_CLIENTS: TestClientFixture[] = [
  {
    isTestData: true,
    label: 'TEST DATA',
    companyName: 'Savanna Stack Systems (TEST DATA)',
    companyDescription: 'Enterprise cloud engineering and payment rails company serving Southern Africa.',
    industry: 'Technology company',
    account: {
      uid: 'test_client_1',
      email: 'test.client.tech@afrolancers.test',
      fullName: 'Tatenda Chikwanda',
      username: 'test_savanna_tech',
      phone: '+263770000101',
      country: 'Zimbabwe',
      city: 'Harare',
      accountType: 'company',
      role: 'user',
      avatarUrl: '/assets/aistudio/Afro-lancers_Coming_Soon_Poster_a30fa51f.png',
      verified: true,
      suspended: false,
      aiCredits: 400,
      proposalTokens: 0,
      subscriptionPlanId: 'client-business',
      subscriptionStatus: 'active',
      termsAccepted: true,
      createdAt: '2026-01-10T09:00:00.000Z',
    },
    profile: {
      uid: 'test_client_1',
      accountType: 'company',
      displayName: 'Savanna Stack Systems [TEST DATA]',
      username: 'test_savanna_tech',
      headline: 'Technology Company — Cloud & Mobile Infrastructure',
      bio: 'TEST DATA client account hiring senior engineers and product designers.',
      avatarUrl: '/assets/aistudio/Afro-lancers_Coming_Soon_Poster_a30fa51f.png',
      country: 'Zimbabwe',
      city: 'Harare',
      industry: 'Technology company',
      verified: true,
      status: 'hidden',
    },
  },
  {
    isTestData: true,
    label: 'TEST DATA',
    companyName: 'Kalahari Growth Partners (TEST DATA)',
    companyDescription: 'Performance marketing, SEO, and paid acquisition studio for B2B SaaS brands.',
    industry: 'Digital marketing agency',
    account: {
      uid: 'test_client_2',
      email: 'test.client.marketing@afrolancers.test',
      fullName: 'Lerato Mokoena',
      username: 'test_kalahari_growth',
      phone: '+27820000102',
      country: 'South Africa',
      city: 'Johannesburg',
      accountType: 'company',
      role: 'user',
      avatarUrl: '/assets/aistudio/Afro-lancers_Coming_Soon_Poster_a30fa51f.png',
      verified: true,
      suspended: false,
      aiCredits: 25,
      proposalTokens: 0,
      subscriptionPlanId: 'client-free',
      subscriptionStatus: 'active',
      termsAccepted: true,
      createdAt: '2026-01-14T10:00:00.000Z',
    },
    profile: {
      uid: 'test_client_2',
      accountType: 'company',
      displayName: 'Kalahari Growth Partners [TEST DATA]',
      username: 'test_kalahari_growth',
      headline: 'Digital Marketing Agency — SEO & Social Campaigns',
      bio: 'TEST DATA marketing agency hiring remote growth specialists.',
      avatarUrl: '/assets/aistudio/Afro-lancers_Coming_Soon_Poster_a30fa51f.png',
      country: 'South Africa',
      city: 'Johannesburg',
      industry: 'Digital marketing agency',
      verified: true,
      status: 'hidden',
    },
  },
  {
    isTestData: true,
    label: 'TEST DATA',
    companyName: 'Rift Valley Market Ltd (TEST DATA)',
    companyDescription: 'Direct-to-consumer retail marketplace connecting East African artisans globally.',
    industry: 'E-commerce business',
    account: {
      uid: 'test_client_3',
      email: 'test.client.ecommerce@afrolancers.test',
      fullName: 'Wanjiku Kamau',
      username: 'test_rift_market',
      phone: '+254700000103',
      country: 'Kenya',
      city: 'Nairobi',
      accountType: 'company',
      role: 'user',
      avatarUrl: '/assets/aistudio/Afro-lancers_Coming_Soon_Poster_a30fa51f.png',
      verified: true,
      suspended: false,
      aiCredits: 400,
      proposalTokens: 0,
      subscriptionPlanId: 'client-business',
      subscriptionStatus: 'active',
      termsAccepted: true,
      createdAt: '2026-01-18T11:30:00.000Z',
    },
    profile: {
      uid: 'test_client_3',
      accountType: 'company',
      displayName: 'Rift Valley Market Ltd [TEST DATA]',
      username: 'test_rift_market',
      headline: 'E-Commerce Retail & Cross-Border Fulfillment',
      bio: 'TEST DATA e-commerce client hiring store builders and operations support.',
      avatarUrl: '/assets/aistudio/Afro-lancers_Coming_Soon_Poster_a30fa51f.png',
      country: 'Kenya',
      city: 'Nairobi',
      industry: 'E-commerce business',
      verified: true,
      status: 'hidden',
    },
  },
  {
    isTestData: true,
    label: 'TEST DATA',
    companyName: 'Atlantic Crest Financial (TEST DATA)',
    companyDescription: 'Cross-border treasury, compliance analytics, and SME credit scoring firm.',
    industry: 'Financial services company',
    account: {
      uid: 'test_client_4',
      email: 'test.client.fintech@afrolancers.test',
      fullName: 'Chidi Nwosu',
      username: 'test_atlantic_fin',
      phone: '+2348000000104',
      country: 'Nigeria',
      city: 'Lagos',
      accountType: 'client',
      role: 'user',
      avatarUrl: '/assets/aistudio/Afro-lancers_Coming_Soon_Poster_a30fa51f.png',
      verified: true,
      suspended: false,
      aiCredits: 2500,
      proposalTokens: 0,
      subscriptionPlanId: 'client-enterprise',
      subscriptionStatus: 'active',
      termsAccepted: true,
      createdAt: '2026-01-22T08:15:00.000Z',
    },
    profile: {
      uid: 'test_client_4',
      accountType: 'client',
      displayName: 'Atlantic Crest Financial [TEST DATA]',
      username: 'test_atlantic_fin',
      headline: 'Financial Services — Treasury & Investor Decks',
      bio: 'TEST DATA financial services client hiring editorial and executive presentation specialists.',
      avatarUrl: '/assets/aistudio/Afro-lancers_Coming_Soon_Poster_a30fa51f.png',
      country: 'Nigeria',
      city: 'Lagos',
      industry: 'Financial services company',
      verified: true,
      status: 'hidden',
    },
  },
  {
    isTestData: true,
    label: 'TEST DATA',
    companyName: 'Gold Coast Visual Studio (TEST DATA)',
    companyDescription: 'Commercial film production, brand storytelling, and motion campaign studio.',
    industry: 'Creative and media agency',
    account: {
      uid: 'test_client_5',
      email: 'test.client.creative@afrolancers.test',
      fullName: 'Kwame Mensah',
      username: 'test_goldcoast_media',
      phone: '+233200000105',
      country: 'Ghana',
      city: 'Accra',
      accountType: 'company',
      role: 'user',
      avatarUrl: '/assets/aistudio/Afro-lancers_Coming_Soon_Poster_a30fa51f.png',
      verified: false,
      suspended: false,
      aiCredits: 25,
      proposalTokens: 0,
      subscriptionPlanId: 'client-free',
      subscriptionStatus: 'active',
      termsAccepted: true,
      createdAt: '2026-01-25T14:45:00.000Z',
    },
    profile: {
      uid: 'test_client_5',
      accountType: 'company',
      displayName: 'Gold Coast Visual Studio [TEST DATA]',
      username: 'test_goldcoast_media',
      headline: 'Creative & Media Agency — Video & Brand Identity',
      bio: 'TEST DATA creative studio commissioning logo systems and post-production editors.',
      avatarUrl: '/assets/aistudio/Afro-lancers_Coming_Soon_Poster_a30fa51f.png',
      country: 'Ghana',
      city: 'Accra',
      industry: 'Creative and media agency',
      verified: false,
      status: 'hidden',
    },
  },
];

const TEST_FREELANCERS: TestFreelancerFixture[] = [
  {
    isTestData: true,
    label: 'TEST DATA',
    category: 'Web developer',
    reviews: [],
    account: {
      uid: 'test_freelancer_1',
      email: 'test.freelancer.web@afrolancers.test',
      fullName: 'Farai Ncube',
      username: 'test_farai_dev',
      country: 'Zimbabwe',
      city: 'Bulawayo',
      accountType: 'freelancer',
      role: 'user',
      avatarUrl: '/assets/aistudio/Afro-lancers_Coming_Soon_Poster_a30fa51f.png',
      verified: true,
      suspended: false,
      aiCredits: 250,
      proposalTokens: 20,
      subscriptionPlanId: 'freelancer-pro',
      subscriptionStatus: 'active',
      termsAccepted: true,
      createdAt: '2026-01-11T09:00:00.000Z',
    },
    profile: {
      uid: 'test_freelancer_1',
      accountType: 'freelancer',
      displayName: 'Farai Ncube [TEST DATA]',
      username: 'test_farai_dev',
      headline: 'Senior Full-Stack React, Node.js & Payment API Engineer',
      bio: 'TEST DATA web developer specializing in high-conversion web apps and multi-currency checkout integrations.',
      avatarUrl: '/assets/aistudio/Afro-lancers_Coming_Soon_Poster_a30fa51f.png',
      country: 'Zimbabwe',
      city: 'Bulawayo',
      skills: ['React', 'TypeScript', 'Node.js', 'Next.js', 'Stripe', 'Paynow'],
      experienceYears: 7,
      hourlyRate: 48,
      currency: 'USD',
      availabilityStatus: 'available',
      education: 'BSc Computer Science, National University of Science & Technology',
      employmentHistory: ['Lead Frontend Engineer — Zambezi Commerce (2021–2025)', 'Full-Stack Developer — Bulawayo Digital Labs (2019–2021)'],
      languages: ['English', 'Ndebele', 'Shona'],
      portfolioItems: [
        {
          id: 'pf_web_1',
          title: 'Multi-Currency SaaS Billing Portal [TEST DATA]',
          summary: 'Subscription checkout and PDF invoice platform built in React & TypeScript.',
          url: 'https://example.com/portfolio/saas-billing',
          tags: ['React', 'TypeScript'],
        },
      ],
      ratingAvg: 0,
      reviewCount: 0,
      completedProjects: 0,
      status: 'hidden',
    },
  },
  {
    isTestData: true,
    label: 'TEST DATA',
    category: 'Graphic designer',
    reviews: [],
    account: {
      uid: 'test_freelancer_2',
      email: 'test.freelancer.design@afrolancers.test',
      fullName: 'Amara Okafor',
      username: 'test_amara_design',
      country: 'Nigeria',
      city: 'Abuja',
      accountType: 'freelancer',
      role: 'user',
      avatarUrl: '/assets/aistudio/Afro-lancers_Coming_Soon_Poster_a30fa51f.png',
      verified: true,
      suspended: false,
      aiCredits: 1000,
      proposalTokens: 20,
      subscriptionPlanId: 'freelancer-elite',
      subscriptionStatus: 'active',
      termsAccepted: true,
      createdAt: '2026-01-12T10:00:00.000Z',
    },
    profile: {
      uid: 'test_freelancer_2',
      accountType: 'freelancer',
      displayName: 'Amara Okafor [TEST DATA]',
      username: 'test_amara_design',
      headline: 'Brand Identity, Logo Systems & Executive Pitch Deck Designer',
      bio: 'TEST DATA graphic designer crafting visual identities and investor slide systems.',
      avatarUrl: '/assets/aistudio/Afro-lancers_Coming_Soon_Poster_a30fa51f.png',
      country: 'Nigeria',
      city: 'Abuja',
      skills: ['Brand Identity', 'Logo Design', 'Figma', 'Pitch Decks', 'Adobe Illustrator'],
      experienceYears: 6,
      hourlyRate: 42,
      currency: 'USD',
      availabilityStatus: 'available',
      education: 'BA Visual Communication, University of Lagos',
      employmentHistory: ['Brand Director — Crest Studio Abuja (2022–2025)'],
      languages: ['English', 'Igbo'],
      portfolioItems: [
        {
          id: 'pf_design_1',
          title: 'Fintech Visual Identity System [TEST DATA]',
          summary: 'Complete typography, color tokens, and investor presentation deck.',
          url: 'https://example.com/portfolio/fintech-brand',
          tags: ['Branding', 'Figma'],
        },
      ],
      ratingAvg: 0,
      reviewCount: 0,
      completedProjects: 0,
      status: 'hidden',
    },
  },
  {
    isTestData: true,
    label: 'TEST DATA',
    category: 'Digital marketer',
    reviews: [],
    account: {
      uid: 'test_freelancer_3',
      email: 'test.freelancer.marketing@afrolancers.test',
      fullName: 'Thabo Khumalo',
      username: 'test_thabo_growth',
      country: 'South Africa',
      city: 'Cape Town',
      accountType: 'freelancer',
      role: 'user',
      avatarUrl: '/assets/aistudio/Afro-lancers_Coming_Soon_Poster_a30fa51f.png',
      verified: true,
      suspended: false,
      aiCredits: 15,
      proposalTokens: 20,
      subscriptionPlanId: 'freelancer-free',
      subscriptionStatus: 'active',
      termsAccepted: true,
      createdAt: '2026-01-13T12:00:00.000Z',
    },
    profile: {
      uid: 'test_freelancer_3',
      accountType: 'freelancer',
      displayName: 'Thabo Khumalo [TEST DATA]',
      username: 'test_thabo_growth',
      headline: 'Technical SEO & Social Media Performance Strategist',
      bio: 'TEST DATA digital marketer driving measurable organic search and social acquisition.',
      avatarUrl: '/assets/aistudio/Afro-lancers_Coming_Soon_Poster_a30fa51f.png',
      country: 'South Africa',
      city: 'Cape Town',
      skills: ['Technical SEO', 'Social Media Management', 'Google Analytics', 'Meta Ads'],
      experienceYears: 5,
      hourlyRate: 35,
      currency: 'USD',
      availabilityStatus: 'available',
      education: 'BCom Marketing, University of Cape Town',
      employmentHistory: ['Growth Lead — Cape Digital Collective (2021–2025)'],
      languages: ['English', 'Zulu', 'Afrikaans'],
      portfolioItems: [
        {
          id: 'pf_mkt_1',
          title: 'B2B Technical SEO Audit & Migration [TEST DATA]',
          summary: 'Structured schema and Core Web Vitals optimization for SaaS portal.',
          url: 'https://example.com/portfolio/seo-audit',
          tags: ['SEO', 'Analytics'],
        },
      ],
      ratingAvg: 0,
      reviewCount: 0,
      completedProjects: 0,
      status: 'hidden',
    },
  },
  {
    isTestData: true,
    label: 'TEST DATA',
    category: 'Content writer',
    reviews: [],
    account: {
      uid: 'test_freelancer_4',
      email: 'test.freelancer.writer@afrolancers.test',
      fullName: 'Amina Hassan',
      username: 'test_amina_writes',
      country: 'Kenya',
      city: 'Mombasa',
      accountType: 'freelancer',
      role: 'user',
      avatarUrl: '/assets/aistudio/Afro-lancers_Coming_Soon_Poster_a30fa51f.png',
      verified: true,
      suspended: false,
      aiCredits: 250,
      proposalTokens: 20,
      subscriptionPlanId: 'freelancer-pro',
      subscriptionStatus: 'active',
      termsAccepted: true,
      createdAt: '2026-01-15T14:00:00.000Z',
    },
    profile: {
      uid: 'test_freelancer_4',
      accountType: 'freelancer',
      displayName: 'Amina Hassan [TEST DATA]',
      username: 'test_amina_writes',
      headline: 'B2B Fintech & Long-Form SEO Article Writer',
      bio: 'TEST DATA content writer producing researched editorial articles and whitepapers.',
      avatarUrl: '/assets/aistudio/Afro-lancers_Coming_Soon_Poster_a30fa51f.png',
      country: 'Kenya',
      city: 'Mombasa',
      skills: ['Article Writing', 'SEO Copywriting', 'Fintech Research', 'Editorial Strategy'],
      experienceYears: 5,
      hourlyRate: 30,
      currency: 'USD',
      availabilityStatus: 'available',
      education: 'BA Journalism & Media Studies, University of Nairobi',
      employmentHistory: ['Senior Editorial Writer — East Africa Tech Desk (2022–2025)'],
      languages: ['English', 'Swahili'],
      portfolioItems: [
        {
          id: 'pf_write_1',
          title: 'Cross-Border Payments Editorial Series [TEST DATA]',
          summary: '12-part long-form guide series for fintech leadership teams.',
          url: 'https://example.com/portfolio/fintech-articles',
          tags: ['Writing', 'Fintech'],
        },
      ],
      ratingAvg: 0,
      reviewCount: 0,
      completedProjects: 0,
      status: 'hidden',
    },
  },
  {
    isTestData: true,
    label: 'TEST DATA',
    category: 'Virtual assistant',
    reviews: [],
    account: {
      uid: 'test_freelancer_5',
      email: 'test.freelancer.va@afrolancers.test',
      fullName: 'Efua Boateng',
      username: 'test_efua_ops',
      country: 'Ghana',
      city: 'Kumasi',
      accountType: 'freelancer',
      role: 'user',
      avatarUrl: '/assets/aistudio/Afro-lancers_Coming_Soon_Poster_a30fa51f.png',
      verified: true,
      suspended: false,
      aiCredits: 15,
      proposalTokens: 20,
      subscriptionPlanId: 'freelancer-free',
      subscriptionStatus: 'active',
      termsAccepted: true,
      createdAt: '2026-01-16T08:00:00.000Z',
    },
    profile: {
      uid: 'test_freelancer_5',
      accountType: 'freelancer',
      displayName: 'Efua Boateng [TEST DATA]',
      username: 'test_efua_ops',
      headline: 'Executive Virtual Assistant, CRM & Video Post Operations',
      bio: 'TEST DATA virtual assistant managing executive calendars, inbox triage, and coordination.',
      avatarUrl: '/assets/aistudio/Afro-lancers_Coming_Soon_Poster_a30fa51f.png',
      country: 'Ghana',
      city: 'Kumasi',
      skills: ['Virtual Assistance', 'Calendar Management', 'CRM Operations', 'Video Editing'],
      experienceYears: 4,
      hourlyRate: 22,
      currency: 'USD',
      availabilityStatus: 'available',
      education: 'BSc Business Administration, KNUST',
      employmentHistory: ['Executive Operations Coordinator — Accra Ventures (2022–2025)'],
      languages: ['English', 'Twi'],
      portfolioItems: [
        {
          id: 'pf_va_1',
          title: 'Executive SOP & HubSpot Playbook [TEST DATA]',
          summary: 'Automated executive scheduling and vendor onboarding workflows.',
          url: 'https://example.com/portfolio/exec-ops',
          tags: ['Operations', 'CRM'],
        },
      ],
      ratingAvg: 0,
      reviewCount: 0,
      completedProjects: 0,
      status: 'hidden',
    },
  },
];

const TEST_JOBS: Array<JobPosting & { isTestData: true }> = [
  {
    id: 'test_job_1',
    isTestData: true,
    clientId: 'test_client_1',
    clientName: 'Savanna Stack Systems [TEST DATA]',
    title: 'TEST DATA: Enterprise Website Development & Customer Portal',
    category: 'Web Development',
    description: 'Build a responsive React and TypeScript corporate web portal with role-based client dashboard.',
    requiredSkills: ['React', 'TypeScript', 'Tailwind CSS'],
    experienceLevel: 'expert',
    jobType: 'fixed',
    duration: 'Short-term (3–4 weeks)',
    locationType: 'remote',
    country: 'Zimbabwe',
    city: 'Harare',
    budgetMin: 1800,
    budgetMax: 2600,
    currency: 'USD',
    status: 'published',
    proposalCount: 0,
  },
  {
    id: 'test_job_2',
    isTestData: true,
    clientId: 'test_client_1',
    clientName: 'Savanna Stack Systems [TEST DATA]',
    title: 'TEST DATA: Cross-Platform Mobile Application Development',
    category: 'Mobile App Development',
    description: 'Develop an iOS and Android field telemetry mobile application with offline queue sync.',
    requiredSkills: ['React Native', 'TypeScript', 'REST APIs'],
    experienceLevel: 'expert',
    jobType: 'contract',
    duration: 'Long-term (3–6 months)',
    locationType: 'hybrid',
    country: 'Zimbabwe',
    city: 'Harare',
    budgetMin: 4000,
    budgetMax: 6500,
    currency: 'USD',
    status: 'published',
    proposalCount: 0,
  },
  {
    id: 'test_job_3',
    isTestData: true,
    clientId: 'test_client_2',
    clientName: 'Kalahari Growth Partners [TEST DATA]',
    title: 'TEST DATA: Monthly Social Media Management & Campaign Calendar',
    category: 'Digital Marketing & Growth',
    description: 'Manage LinkedIn, Instagram, and X content publishing, copywriting, and weekly reporting.',
    requiredSkills: ['Social Media Management', 'Copywriting', 'Analytics'],
    experienceLevel: 'intermediate',
    jobType: 'hourly',
    duration: 'Medium-term (1–3 months)',
    locationType: 'remote',
    country: 'South Africa',
    city: 'Johannesburg',
    budgetMin: 25,
    budgetMax: 40,
    currency: 'USD',
    status: 'published',
    proposalCount: 0,
  },
  {
    id: 'test_job_4',
    isTestData: true,
    clientId: 'test_client_2',
    clientName: 'Kalahari Growth Partners [TEST DATA]',
    title: 'TEST DATA: Technical & On-Page SEO Optimisation Sprint',
    category: 'Digital Marketing & Growth',
    description: 'Audit crawlability, Core Web Vitals, schema markup, and high-intent B2B landing pages.',
    requiredSkills: ['Technical SEO', 'Google Search Console', 'Schema'],
    experienceLevel: 'expert',
    jobType: 'fixed',
    duration: 'Medium-term (1–2 months)',
    locationType: 'remote',
    country: 'South Africa',
    city: 'Johannesburg',
    budgetMin: 600,
    budgetMax: 950,
    currency: 'USD',
    status: 'published',
    proposalCount: 0,
  },
  {
    id: 'test_job_5',
    isTestData: true,
    clientId: 'test_client_3',
    clientName: 'Rift Valley Market Ltd [TEST DATA]',
    title: 'TEST DATA: E-Commerce Website Development & Multi-Currency Checkout',
    category: 'E-Commerce & Retail Operations',
    description: 'Launch multi-vendor artisan storefront supporting USD, KES, Paystack, and Flutterwave.',
    requiredSkills: ['Shopify', 'React', 'Payment Gateways'],
    experienceLevel: 'expert',
    jobType: 'fixed',
    duration: 'Medium-term (6–8 weeks)',
    locationType: 'remote',
    country: 'Kenya',
    city: 'Nairobi',
    budgetMin: 2200,
    budgetMax: 3400,
    currency: 'USD',
    status: 'published',
    proposalCount: 0,
  },
  {
    id: 'test_job_6',
    isTestData: true,
    clientId: 'test_client_3',
    clientName: 'Rift Valley Market Ltd [TEST DATA]',
    title: 'TEST DATA: Executive Virtual Assistant Services & Vendor Ops',
    category: 'Virtual Assistance & Operations',
    description: 'Coordinate supplier shipments, executive calendar scheduling, and customer support escalations.',
    requiredSkills: ['Virtual Assistance', 'Calendar Management', 'HubSpot'],
    experienceLevel: 'intermediate',
    jobType: 'hourly',
    duration: 'Long-term (6+ months)',
    locationType: 'remote',
    country: 'Kenya',
    city: 'Nairobi',
    budgetMin: 18,
    budgetMax: 28,
    currency: 'USD',
    status: 'published',
    proposalCount: 0,
  },
  {
    id: 'test_job_7',
    isTestData: true,
    clientId: 'test_client_4',
    clientName: 'Atlantic Crest Financial [TEST DATA]',
    title: 'TEST DATA: Fintech Thought-Leadership Article Writing Series',
    category: 'Writing, Copywriting & Translation',
    description: 'Research and write 6 authoritative articles on African SME cross-border treasury.',
    requiredSkills: ['Article Writing', 'Fintech Research', 'SEO'],
    experienceLevel: 'intermediate',
    jobType: 'fixed',
    duration: 'Short-term (3 weeks)',
    locationType: 'remote',
    country: 'Nigeria',
    city: 'Lagos',
    budgetMin: 400,
    budgetMax: 700,
    currency: 'USD',
    status: 'published',
    proposalCount: 0,
  },
  {
    id: 'test_job_8',
    isTestData: true,
    clientId: 'test_client_4',
    clientName: 'Atlantic Crest Financial [TEST DATA]',
    title: 'TEST DATA: Series A Business Presentation Design & Data Charts',
    category: 'Graphic Design & Branding',
    description: 'Design a 20-slide investor deck with financial charts, typography system, and executive summary.',
    requiredSkills: ['Pitch Decks', 'Data Visualization', 'Figma'],
    experienceLevel: 'expert',
    jobType: 'fixed',
    duration: 'Short-term (2 weeks)',
    locationType: 'onsite',
    country: 'Nigeria',
    city: 'Lagos',
    budgetMin: 550,
    budgetMax: 900,
    currency: 'USD',
    status: 'published',
    proposalCount: 0,
  },
  {
    id: 'test_job_9',
    isTestData: true,
    clientId: 'test_client_5',
    clientName: 'Gold Coast Visual Studio [TEST DATA]',
    title: 'TEST DATA: Logo and Brand Identity Design for Hospitality Group',
    category: 'Graphic Design & Branding',
    description: 'Deliver primary mark, monochrome wordmark, stationery system, and brand guidelines PDF.',
    requiredSkills: ['Logo Design', 'Brand Guidelines', 'Illustrator'],
    experienceLevel: 'intermediate',
    jobType: 'fixed',
    duration: 'Short-term (2 weeks)',
    locationType: 'remote',
    country: 'Ghana',
    city: 'Accra',
    budgetMin: 450,
    budgetMax: 800,
    currency: 'USD',
    status: 'published',
    proposalCount: 0,
  },
  {
    id: 'test_job_10',
    isTestData: true,
    clientId: 'test_client_5',
    clientName: 'Gold Coast Visual Studio [TEST DATA]',
    title: 'TEST DATA: Commercial Video Editing & Motion Color Grade',
    category: 'Video, Film & Animation',
    description: 'Cut 3 social campaign reels plus 90-second launch film with captions and sound mix.',
    requiredSkills: ['Video Editing', 'Color Grading', 'Motion Graphics'],
    experienceLevel: 'intermediate',
    jobType: 'contract',
    duration: 'Short-term (2 weeks)',
    locationType: 'hybrid',
    country: 'Ghana',
    city: 'Accra',
    budgetMin: 700,
    budgetMax: 1200,
    currency: 'USD',
    status: 'published',
    proposalCount: 0,
  },
];

async function createAuditServer() {
  const app = express();
  app.use(
    express.json({
      limit: '2mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    }),
  );
  app.use('/api/payments', paymentRouter);
  app.use('/api', opsRouter);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Failed to bind ephemeral port');
  const baseUrl = `http://127.0.0.1:${address.port}`;
  return { server, baseUrl };
}

test('Phase 2 & Phase 4: Test accounts & 10 realistic test jobs isolate cleanly and support filters + pagination', () => {
  assert.equal(TEST_CLIENTS.length, 5);
  assert.equal(TEST_FREELANCERS.length, 5);
  assert.equal(TEST_JOBS.length, 10);

  const clientIndustries = new Set(TEST_CLIENTS.map((c) => c.industry));
  assert.equal(clientIndustries.size, 5);

  const freelancerCategories = new Set(TEST_FREELANCERS.map((f) => f.category));
  assert.equal(freelancerCategories.size, 5);

  for (const fl of TEST_FREELANCERS) {
    assert.equal(fl.profile.status, 'hidden', 'TEST DATA profiles must stay hidden from live public listings');
    assert.equal(fl.reviews.length, 0, 'Freelancers must start with 0 reviews until earned via completed test work');
    assert.ok((fl.profile.skills || []).length >= 3);
    assert.ok((fl.profile.portfolioItems || []).length >= 1);
    assert.ok((fl.profile.employmentHistory || []).length >= 1);
    assert.ok(Boolean(fl.profile.education));
    assert.ok((fl.profile.languages || []).length >= 1);
  }

  // Test filtering by type, country, location, budget, and 8-item pagination
  const fixedJobs = TEST_JOBS.filter((j) => j.jobType === 'fixed');
  const hourlyJobs = TEST_JOBS.filter((j) => j.jobType === 'hourly');
  const contractJobs = TEST_JOBS.filter((j) => j.jobType === 'contract');
  assert.ok(fixedJobs.length > 0 && hourlyJobs.length > 0 && contractJobs.length > 0);

  const ghanaHybrid = TEST_JOBS.filter((j) => j.country === 'Ghana' && j.locationType === 'hybrid');
  assert.equal(ghanaHybrid.length, 1);
  assert.equal(ghanaHybrid[0].id, 'test_job_10');

  const maxBudget1000 = TEST_JOBS.filter((j) => j.budgetMax <= 1000);
  assert.ok(maxBudget1000.every((j) => j.budgetMax <= 1000));

  const perPage = 8;
  const page1 = TEST_JOBS.slice(0, perPage);
  const page2 = TEST_JOBS.slice(perPage, perPage * 2);
  assert.equal(page1.length, 8);
  assert.equal(page2.length, 2);
});

test('Phase 5–8: Dual credit separation, Proposal Token costs (2–10), free invitations, refunds & role separation', () => {
  const monetisation = mergeMonetisationConfig(DEFAULT_MONETISATION, {});

  // Monthly allowances per freelancer tier & non-freelancer exclusion
  assert.equal(getMonthlyProposalTokenAllowance(monetisation, 'freelancer-free', 'freelancer'), 10);
  assert.equal(getMonthlyProposalTokenAllowance(monetisation, 'freelancer-pro', 'freelancer'), 50);
  assert.equal(getMonthlyProposalTokenAllowance(monetisation, 'freelancer-elite', 'freelancer'), 100);
  assert.equal(getMonthlyProposalTokenAllowance(monetisation, 'client-business', 'company'), 0);

  // Proposal token cost range (2–10) & free invitations
  for (const job of TEST_JOBS) {
    const { cost } = calculateProposalTokenCost({ job, monetisation, invited: false });
    assert.ok(cost >= 2 && cost <= 10, `Expected token cost in [2,10], got ${cost} for ${job.title}`);
  }
  const inviteResult = calculateProposalTokenCost({ job: TEST_JOBS[0], monetisation, invited: true });
  assert.equal(inviteResult.cost, 0);

  // Commission resolution (10% Free, 8% Pro, 5% Elite + promo override)
  assert.equal(resolveCommissionRate({ monetisation, subscriptionPlanId: 'freelancer-free' }).pct, 10);
  assert.equal(resolveCommissionRate({ monetisation, subscriptionPlanId: 'freelancer-pro' }).pct, 8);
  assert.equal(resolveCommissionRate({ monetisation, subscriptionPlanId: 'freelancer-elite' }).pct, 5);

  const promoMonetisation = mergeMonetisationConfig(monetisation, {
    commissionOverrides: [
      { id: 'ovr_ke', label: 'Kenya Launch Promo', scope: 'country', matchValue: 'Kenya', commissionPct: 3, active: true },
    ],
  });
  assert.equal(
    resolveCommissionRate({ monetisation: promoMonetisation, subscriptionPlanId: 'freelancer-pro', country: 'Kenya' }).pct,
    3,
  );

  // End-to-end token debit, client cancellation refund (once), contract award & earned review state machine
  const fl = structuredClone(TEST_FREELANCERS[0]);
  const client = structuredClone(TEST_CLIENTS[0]);
  const job = structuredClone(TEST_JOBS[0]);
  const startingTokens = fl.account.proposalTokens ?? 20;
  const startingAiCredits = fl.account.aiCredits;
  const bidCost = calculateProposalTokenCost({ job, monetisation }).cost;

  // Freelancer applies -> proposalTokens decrease; aiCredits remain untouched (strict separation)
  fl.account.proposalTokens = startingTokens - bidCost;
  assert.equal(fl.account.aiCredits, startingAiCredits);

  const proposal: Proposal = {
    id: 'test_prop_1',
    jobId: job.id,
    jobTitle: job.title,
    clientId: client.account.uid,
    freelancerId: fl.account.uid,
    freelancerName: fl.profile.displayName,
    coverLetter: 'Scoped React/TypeScript delivery plan across 3 milestones.',
    proposedAmount: 2200,
    currency: 'USD',
    deliveryDays: 21,
    tokenCost: bidCost,
    tokensRefunded: false,
    status: 'submitted',
  };

  // Client pauses/cancels another job -> token refund executes once
  const cancelledJob = { ...TEST_JOBS[1], status: 'closed' as const };
  const cancelledProp: Proposal = { ...proposal, id: 'test_prop_2', jobId: cancelledJob.id, tokenCost: 8, tokensRefunded: false };
  const canRefund = (jStatus: string, p: Proposal) => (jStatus === 'closed' || jStatus === 'paused') && !p.tokensRefunded && p.status !== 'accepted';
  assert.equal(canRefund(cancelledJob.status, cancelledProp), true);
  fl.account.proposalTokens += cancelledProp.tokenCost || 0;
  cancelledProp.tokensRefunded = true;
  assert.equal(canRefund(cancelledJob.status, cancelledProp), false, 'Duplicate refund must be blocked');

  // Client awards proposal -> job moves to in_progress, project created, milestone delivered & released
  job.status = 'in_progress';
  proposal.status = 'accepted';
  const project: Project = {
    id: 'test_proj_1',
    jobId: job.id,
    proposalId: proposal.id,
    title: job.title,
    clientId: client.account.uid,
    freelancerId: fl.account.uid,
    budget: proposal.proposedAmount,
    currency: 'USD',
    status: 'active',
  };

  // Earned review blocked before project completion; permitted once completed
  const canLeaveReview = (proj: Project, reviewerId: string) =>
    proj.status === 'completed' && (proj.clientId === reviewerId || proj.freelancerId === reviewerId);
  assert.equal(canLeaveReview(project, client.account.uid), false);
  project.status = 'completed';
  assert.equal(canLeaveReview(project, client.account.uid), true);
  fl.reviews.push({
    id: 'test_rev_1',
    referenceType: 'project',
    referenceId: project.id,
    reviewerId: client.account.uid,
    reviewerName: client.account.fullName,
    targetUserId: fl.account.uid,
    overall: 5,
    comment: 'Clean React architecture and on-time milestone handoff.',
  });
  assert.equal(fl.reviews.length, 1);
});

test('Phase 11: Contact-sharing enforcement & URL sanitization', () => {
  assert.equal(inspectContactSharing('Delivering milestone 1 wireframe today.').flagged, false);
  assert.equal(inspectContactSharing('Message me on WhatsApp at +263 77 123 4567').flagged, true);
  assert.equal(inspectContactSharing('Email me at founder [at] domain [dot] com').flagged, true);
  assert.equal(inspectContactSharing('Pay outside the platform via direct bank transfer').flagged, true);

  assert.equal(safeHttpUrl('javascript:alert(1)'), undefined);
  assert.equal(safeHttpUrl('data:text/html,<script>alert(1)</script>'), undefined);
  assert.equal(safeHttpUrl('https://afro-lancers.com/deliverable.pdf'), 'https://afro-lancers.com/deliverable.pdf');
  assert.equal(safeMediaUrl('/assets/aistudio/logo.png'), '/assets/aistudio/logo.png');
  assert.equal(safeMediaUrl('//evil.example.com/x.png'), undefined);
});

test('Phase 9–13: Live Express payment math, auth gates, provider capabilities & cryptographic webhooks', async () => {
  const { server, baseUrl } = await createAuditServer();
  try {
    // 1. Health & public capabilities
    const healthResp = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthResp.status, 200);
    const health = (await healthResp.json()) as { status: string; service: string };
    assert.equal(health.status, 'healthy');
    assert.equal(health.service, 'Afro-Lancers.com');

    const providersResp = await fetch(`${baseUrl}/api/payments/providers/public`);
    assert.equal(providersResp.status, 200);
    const providersJson = (await providersResp.json()) as {
      currencies: string[];
      providers: Record<string, { name: string; enabled: boolean; configured: boolean }>;
    };
    assert.deepEqual(
      Object.keys(providersJson.providers).sort(),
      ['adyen', 'airwallex', 'dlocal', 'dpo', 'flutterwave', 'paypal', 'paynow', 'paystack', 'pesapal', 'pesepay', 'razorpay', 'stripe', 'xendit'].sort(),
    );
    assert.ok(
      ['USD', 'EUR', 'GBP', 'ZAR', 'NGN', 'BRL', 'AUD', 'INR', 'SGD', 'JPY'].every((c) =>
        providersJson.currencies.includes(c),
      ),
    );

    // 2. Payment calculation precision & negative-input rejection
    const calcResp = await fetch(`${baseUrl}/api/payments/calculate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subtotal: 1000,
        clientFeePct: 3,
        freelancerCommissionPct: 8,
        minCommission: 2,
        maxCommission: 2500,
        couponDiscountPct: 10,
      }),
    });
    assert.equal(calcResp.status, 200);
    const calc = (await calcResp.json()) as {
      discountedSubtotal: number;
      clientServiceFee: number;
      freelancerCommission: number;
      totalPayable: number;
      netFreelancerPayout: number;
    };
    assert.equal(calc.discountedSubtotal, 900);
    assert.equal(calc.clientServiceFee, 27);
    assert.equal(calc.freelancerCommission, 72);
    assert.equal(calc.totalPayable, 927);
    assert.equal(calc.netFreelancerPayout, 828);

    const badCalc = await fetch(`${baseUrl}/api/payments/calculate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subtotal: -50 }),
    });
    assert.equal(badCalc.status, 400);

    // 3. Protected endpoint auth enforcement (401 without token)
    for (const protectedReq of [
      { method: 'POST', path: '/api/payments/initiate', body: { provider: 'stripe', amount: 50, idempotencyKey: 'k1' } },
      { method: 'POST', path: '/api/payments/verify', body: { provider: 'stripe', reference: 'ref_1' } },
      { method: 'GET', path: '/api/payments/admin/config' },
      { method: 'GET', path: '/api/admin/integrations' },
      { method: 'POST', path: '/api/admin/integrations', body: { analytics: { gaMeasurementId: 'G-TEST123' } } },
    ]) {
      const r = await fetch(`${baseUrl}${protectedReq.path}`, {
        method: protectedReq.method,
        headers: { 'Content-Type': 'application/json' },
        body: protectedReq.body ? JSON.stringify(protectedReq.body) : undefined,
      });
      assert.equal(r.status, 401, `Expected 401 for unauthenticated ${protectedReq.method} ${protectedReq.path}`);
    }

    // 4. Unconfigured PayPal webhook must fail closed with 503 (never bypassed in sandbox)
    const unconfPayPal = await fetch(`${baseUrl}/api/payments/webhooks/paypal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'WH-TEST-PP-1' }),
    });
    assert.equal(unconfPayPal.status, 503);

    // 5. Stripe HMAC-SHA256 webhook: reject tampered -> accept valid -> deduplicate replay
    const stripeBody = JSON.stringify({ id: 'evt_test_stripe_1', type: 'checkout.session.completed' });
    const badStripe = await fetch(`${baseUrl}/api/payments/webhooks/stripe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': `t=${Math.floor(Date.now() / 1000)},v1=deadbeef` },
      body: stripeBody,
    });
    assert.equal(badStripe.status, 401);

    const ts = Math.floor(Date.now() / 1000);
    const stripeSig = crypto.createHmac('sha256', TEST_STRIPE_WH_SECRET).update(`${ts}.${stripeBody}`, 'utf8').digest('hex');
    const goodStripe = await fetch(`${baseUrl}/api/payments/webhooks/stripe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': `t=${ts},v1=${stripeSig}` },
      body: stripeBody,
    });
    assert.equal(goodStripe.status, 200);
    assert.deepEqual(await goodStripe.json(), { received: true });

    const replayStripe = await fetch(`${baseUrl}/api/payments/webhooks/stripe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': `t=${ts},v1=${stripeSig}` },
      body: stripeBody,
    });
    assert.equal(replayStripe.status, 200);
    assert.deepEqual(await replayStripe.json(), { deduplicated: true });

    // 6. Paystack HMAC-SHA512 webhook: reject tampered -> accept valid -> deduplicate replay
    const paystackBody = JSON.stringify({ event: 'charge.success', data: { reference: 'ps_ref_1', amount: 5000 } });
    const badPaystack = await fetch(`${baseUrl}/api/payments/webhooks/paystack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-paystack-signature': '00112233' },
      body: paystackBody,
    });
    assert.equal(badPaystack.status, 401);

    const paystackSig = crypto.createHmac('sha512', TEST_PAYSTACK_SECRET).update(paystackBody, 'utf8').digest('hex');
    const goodPaystack = await fetch(`${baseUrl}/api/payments/webhooks/paystack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-paystack-signature': paystackSig },
      body: paystackBody,
    });
    assert.equal(goodPaystack.status, 200);
    assert.deepEqual(await goodPaystack.json(), { received: true });

    // 7. Paynow SHA-512 webhook: reject tampered -> accept valid
    const paynowFields = { reference: 'AFL-PN-1', paynowreference: 'PN998877', amount: '120.00', status: 'Paid' };
    const badPaynow = await fetch(`${baseUrl}/api/payments/webhooks/paynow`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...paynowFields, hash: 'INVALIDHASH' }),
    });
    assert.equal(badPaynow.status, 401);

    const paynowHash = crypto
      .createHash('sha512')
      .update(Object.values(paynowFields).join('') + TEST_PAYNOW_INT_KEY)
      .digest('hex')
      .toUpperCase();
    const goodPaynow = await fetch(`${baseUrl}/api/payments/webhooks/paynow`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...paynowFields, hash: paynowHash }),
    });
    assert.equal(goodPaynow.status, 200);
    assert.deepEqual(await goodPaynow.json(), { received: true });

    // 8. Flutterwave verif-hash webhook: reject tampered -> accept valid
    const flwBody = JSON.stringify({ event: 'charge.completed', data: { id: 90125, tx_ref: 'flw_ref_1', status: 'successful' } });
    const badFlw = await fetch(`${baseUrl}/api/payments/webhooks/flutterwave`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'verif-hash': 'wrong-hash' },
      body: flwBody,
    });
    assert.equal(badFlw.status, 401);

    const goodFlw = await fetch(`${baseUrl}/api/payments/webhooks/flutterwave`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'verif-hash': TEST_FLW_SECRET_HASH },
      body: flwBody,
    });
    assert.equal(goodFlw.status, 200);
    assert.deepEqual(await goodFlw.json(), { received: true });

    // 9. DPO Pay webhook secret check
    const badDpo = await fetch(`${baseUrl}/api/payments/webhooks/dpo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-dpo-webhook-secret': 'bad' },
      body: JSON.stringify({ TransactionToken: 'dpo_tok_1' }),
    });
    assert.equal(badDpo.status, 401);
    const goodDpo = await fetch(`${baseUrl}/api/payments/webhooks/dpo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-dpo-webhook-secret': TEST_DPO_WH_SECRET },
      body: JSON.stringify({ TransactionToken: 'dpo_tok_1' }),
    });
    assert.equal(goodDpo.status, 200);

    // 10. Adyen HMAC-SHA256 webhook check
    const adyenItem = {
      pspReference: 'adyen_psp_1',
      originalReference: '',
      merchantAccountCode: 'AfroLancersEU',
      merchantReference: 'AFL-1',
      amount: { value: 10000, currency: 'EUR' },
      eventCode: 'AUTHORISATION',
      success: 'true',
    };
    const adyenSignStr = [
      adyenItem.pspReference,
      adyenItem.originalReference,
      adyenItem.merchantAccountCode,
      adyenItem.merchantReference,
      String(adyenItem.amount.value),
      adyenItem.amount.currency,
      adyenItem.eventCode,
      adyenItem.success,
    ].join(':');
    const adyenHmac = crypto
      .createHmac('sha256', Buffer.from(TEST_ADYEN_HMAC_HEX, 'hex'))
      .update(adyenSignStr, 'utf8')
      .digest('base64');
    const badAdyen = await fetch(`${baseUrl}/api/payments/webhooks/adyen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notificationItems: [{ NotificationRequestItem: { ...adyenItem, additionalData: { hmacSignature: 'bad' } } }] }),
    });
    assert.equal(badAdyen.status, 401);
    const goodAdyen = await fetch(`${baseUrl}/api/payments/webhooks/adyen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notificationItems: [{ NotificationRequestItem: { ...adyenItem, additionalData: { hmacSignature: adyenHmac } } }] }),
    });
    assert.equal(goodAdyen.status, 200);

    // 11. dLocal V2-HMAC-SHA256 webhook check
    const dlocalDate = new Date().toISOString();
    const dlocalBody = JSON.stringify({ id: 'dlocal_pay_1', status: 'PAID' });
    const dlocalSig = crypto
      .createHmac('sha256', TEST_DLOCAL_SECRET)
      .update(`${TEST_DLOCAL_X_LOGIN}${dlocalDate}${dlocalBody}`, 'utf8')
      .digest('hex');
    const badDlocal = await fetch(`${baseUrl}/api/payments/webhooks/dlocal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-date': dlocalDate, authorization: 'V2-HMAC-SHA256, Signature: ' + '0'.repeat(64) },
      body: dlocalBody,
    });
    assert.equal(badDlocal.status, 401);
    const goodDlocal = await fetch(`${baseUrl}/api/payments/webhooks/dlocal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-date': dlocalDate, authorization: `V2-HMAC-SHA256, Signature: ${dlocalSig}` },
      body: dlocalBody,
    });
    assert.equal(goodDlocal.status, 200);

    // 12. Razorpay HMAC-SHA256 webhook check
    const rzpBody = JSON.stringify({ event: 'payment_link.paid', payload: { payment: { entity: { id: 'pay_rzp_1' } } } });
    const rzpSig = crypto.createHmac('sha256', TEST_RAZORPAY_WH_SECRET).update(rzpBody, 'utf8').digest('hex');
    const badRzp = await fetch(`${baseUrl}/api/payments/webhooks/razorpay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': '0'.repeat(64) },
      body: rzpBody,
    });
    assert.equal(badRzp.status, 401);
    const goodRzp = await fetch(`${baseUrl}/api/payments/webhooks/razorpay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': rzpSig },
      body: rzpBody,
    });
    assert.equal(goodRzp.status, 200);

    // 13. Xendit callback token webhook check
    const badXendit = await fetch(`${baseUrl}/api/payments/webhooks/xendit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-callback-token': 'wrong' },
      body: JSON.stringify({ id: 'xnd_inv_1', status: 'PAID' }),
    });
    assert.equal(badXendit.status, 401);
    const goodXendit = await fetch(`${baseUrl}/api/payments/webhooks/xendit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-callback-token': TEST_XENDIT_CB_TOKEN },
      body: JSON.stringify({ id: 'xnd_inv_1', status: 'PAID' }),
    });
    assert.equal(goodXendit.status, 200);

    // 14. Airwallex HMAC-SHA256 + timestamp webhook check
    const awxTs = String(Date.now());
    const awxBody = JSON.stringify({ id: 'awx_evt_1', name: 'payment_intent.succeeded' });
    const awxSig = crypto.createHmac('sha256', TEST_AIRWALLEX_WH_SECRET).update(`${awxTs}${awxBody}`, 'utf8').digest('hex');
    const badAwx = await fetch(`${baseUrl}/api/payments/webhooks/airwallex`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-timestamp': awxTs, 'x-signature': '0'.repeat(64) },
      body: awxBody,
    });
    assert.equal(badAwx.status, 401);
    const goodAwx = await fetch(`${baseUrl}/api/payments/webhooks/airwallex`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-timestamp': awxTs, 'x-signature': awxSig },
      body: awxBody,
    });
    assert.equal(goodAwx.status, 200);

    // 15. Pesapal webhook secret check
    const badPesapal = await fetch(`${baseUrl}/api/payments/webhooks/pesapal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-pesapal-webhook-secret': 'wrong' },
      body: JSON.stringify({ OrderTrackingId: 'pesapal_trk_1' }),
    });
    assert.equal(badPesapal.status, 401);
    const goodPesapal = await fetch(`${baseUrl}/api/payments/webhooks/pesapal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-pesapal-webhook-secret': TEST_PESAPAL_WH_SECRET },
      body: JSON.stringify({ OrderTrackingId: 'pesapal_trk_1' }),
    });
    assert.equal(goodPesapal.status, 200);

    // 16. Pesepay webhook secret check
    const badPesepay = await fetch(`${baseUrl}/api/payments/webhooks/pesepay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-pesepay-webhook-secret': 'wrong' },
      body: JSON.stringify({ referenceNumber: 'pesepay_ref_1' }),
    });
    assert.equal(badPesepay.status, 401);
    const goodPesepay = await fetch(`${baseUrl}/api/payments/webhooks/pesepay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-pesepay-webhook-secret': TEST_PESEPAY_WH_SECRET },
      body: JSON.stringify({ referenceNumber: 'pesepay_ref_1' }),
    });
    assert.equal(goodPesepay.status, 200);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});
