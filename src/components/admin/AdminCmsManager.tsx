import React, { useState } from 'react';
import {
  CheckCircle2,
  FileText,
  Flag,
  Globe2,
  HelpCircle,
  MessageSquareQuote,
  Plus,
  Settings2,
  Trash2,
} from 'lucide-react';
import { DEFAULT_CMS } from '../../lib/defaultData';
import type {
  BlogPost,
  CmsPageCopy,
  CmsPageKey,
  Conversation,
  SiteCmsConfig,
  SupportTicket,
} from '../../types/marketplace';

interface AdminCmsManagerProps {
  cmsDraft: SiteCmsConfig;
  setCmsDraft: React.Dispatch<React.SetStateAction<SiteCmsConfig>>;
  onSaveCms: (e: React.FormEvent) => Promise<void>;
  blogPosts: BlogPost[];
  blogTitle: string;
  setBlogTitle: (v: string) => void;
  blogCategory: string;
  setBlogCategory: (v: string) => void;
  blogContent: string;
  setBlogContent: (v: string) => void;
  onPublishBlog: (e: React.FormEvent) => Promise<void>;
  onToggleBlogStatus: (post: BlogPost) => Promise<void>;
  onDeleteBlog: (postId: string) => Promise<void>;
  integrationsCfg: {
    email: { provider: string; fromEmail: string; configured: boolean };
    videoMeetings: { provider: string; domain: string };
    analytics: { gaMeasurementId: string; gscVerificationCode: string };
  } | null;
  setIntegrationsCfg: React.Dispatch<
    React.SetStateAction<{
      email: { provider: string; fromEmail: string; configured: boolean };
      videoMeetings: { provider: string; domain: string };
      analytics: { gaMeasurementId: string; gscVerificationCode: string };
    } | null>
  >;
  onSaveIntegrations: () => Promise<void>;
  tickets: SupportTicket[];
  ticketReplies: Record<string, string>;
  setTicketReplies: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  onResolveTicket: (ticketId: string) => Promise<void>;
  securityEvents: Array<{ id: string; userId: string; eventType: string; severity: string; detail: string }>;
  flaggedConversations: Conversation[];
  onClearFlaggedConversation: (convId: string) => Promise<void>;
}

const CMS_PAGE_TABS: Array<{ key: CmsPageKey; label: string; route: string }> = [
  { key: 'home', label: 'Home Page', route: '/' },
  { key: 'freelancers', label: 'Find Freelancers', route: '/freelancers' },
  { key: 'jobs', label: 'Find Jobs', route: '/jobs' },
  { key: 'services', label: 'Explore Services', route: '/services' },
  { key: 'aiTalent', label: 'AI Talent Search', route: '/ai-talent' },
  { key: 'categories', label: 'Categories', route: '/categories' },
  { key: 'pricing', label: 'Pricing & Tokens', route: '/pricing' },
  { key: 'howItWorks', label: 'How It Works', route: '/how-it-works' },
  { key: 'about', label: 'About Us', route: '/about' },
  { key: 'contact', label: 'Contact Us', route: '/contact' },
  { key: 'blog', label: 'Blog & Guides', route: '/blog' },
  { key: 'support', label: 'Support & Policies', route: '/support' },
];

export const AdminCmsManager: React.FC<AdminCmsManagerProps> = ({
  cmsDraft,
  setCmsDraft,
  onSaveCms,
  blogPosts,
  blogTitle,
  setBlogTitle,
  blogCategory,
  setBlogCategory,
  blogContent,
  setBlogContent,
  onPublishBlog,
  onToggleBlogStatus,
  onDeleteBlog,
  integrationsCfg,
  setIntegrationsCfg,
  onSaveIntegrations,
  tickets,
  ticketReplies,
  setTicketReplies,
  onResolveTicket,
  securityEvents,
  flaggedConversations,
  onClearFlaggedConversation,
}) => {
  const [selectedPageKey, setSelectedPageKey] = useState<CmsPageKey>('home');

  // New FAQ & Testimonial inputs
  const [newFaqQ, setNewFaqQ] = useState('');
  const [newFaqA, setNewFaqA] = useState('');
  const [newTestName, setNewTestName] = useState('');
  const [newTestRole, setNewTestRole] = useState('');
  const [newTestCompany, setNewTestCompany] = useState('');
  const [newTestOutcome, setNewTestOutcome] = useState('');
  const [newTestQuote, setNewTestQuote] = useState('');

  const activePageCopy: CmsPageCopy = {
    ...(DEFAULT_CMS.pages?.[selectedPageKey] || { kicker: '', title: '', subtitle: '' }),
    ...(cmsDraft.pages?.[selectedPageKey] || {}),
  };

  const updatePageField = (field: keyof CmsPageCopy, value: string) => {
    setCmsDraft((prev) => {
      const nextPages = { ...(prev.pages || {}) };
      const current = {
        ...(DEFAULT_CMS.pages?.[selectedPageKey] || { kicker: '', title: '', subtitle: '' }),
        ...(nextPages[selectedPageKey] || {}),
        [field]: value,
      };
      nextPages[selectedPageKey] = current;

      const updated: SiteCmsConfig = { ...prev, pages: nextPages };
      if (selectedPageKey === 'home') {
        if (field === 'title') updated.heroHeadline = value;
        if (field === 'subtitle') updated.heroSubheadline = value;
      }
      return updated;
    });
  };

  const handleAddFaq = () => {
    if (!newFaqQ.trim() || !newFaqA.trim()) return;
    setCmsDraft((prev) => ({
      ...prev,
      faqs: [...prev.faqs, { question: newFaqQ.trim(), answer: newFaqA.trim() }],
    }));
    setNewFaqQ('');
    setNewFaqA('');
  };

  const handleAddTestimonial = () => {
    if (!newTestName.trim() || !newTestQuote.trim()) return;
    setCmsDraft((prev) => ({
      ...prev,
      testimonials: [
        ...prev.testimonials,
        {
          name: newTestName.trim(),
          role: newTestRole.trim() || 'Client',
          company: newTestCompany.trim() || 'Partner Company',
          outcome: newTestOutcome.trim() || 'Verified Delivery',
          quote: newTestQuote.trim(),
        },
      ],
    }));
    setNewTestName('');
    setNewTestRole('');
    setNewTestCompany('');
    setNewTestOutcome('');
    setNewTestQuote('');
  };

  return (
    <div className="space-y-6">
      {/* Main All-Pages CMS Form */}
      <form onSubmit={onSaveCms} className="space-y-6 text-xs">
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[var(--brand-accent)] flex items-center gap-1.5">
              <FileText className="w-4 h-4" />
              <span>All-Pages Content Management &amp; Global Site Settings</span>
            </p>
            <h2 className="font-display text-xl font-bold text-[#111111] dark:text-white mt-0.5">
              Live Public Pages, SEO Metadata, Policies &amp; Branding
            </h2>
          </div>
          <button
            type="submit"
            className="px-5 py-2.5 bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-white font-semibold rounded-xl self-start sm:self-auto"
          >
            Publish All CMS &amp; Settings
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Global Site Identity, Footer, Contact, Policies & Maintenance */}
          <div className="lg:col-span-5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-[#111111] dark:text-white flex items-center gap-2">
              <Settings2 className="w-4 h-4 text-[var(--brand-accent)]" />
              <span>Global Site Settings &amp; Policies</span>
            </h3>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Site Name</label>
                <input
                  type="text"
                  value={cmsDraft.siteName}
                  onChange={(e) => setCmsDraft({ ...cmsDraft, siteName: e.target.value })}
                  className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                />
              </div>
              <div>
                <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Brand Tagline</label>
                <input
                  type="text"
                  value={cmsDraft.tagline}
                  onChange={(e) => setCmsDraft({ ...cmsDraft, tagline: e.target.value })}
                  className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Footer Tagline</label>
              <textarea
                rows={2}
                value={cmsDraft.footerTagline || ''}
                onChange={(e) => setCmsDraft({ ...cmsDraft, footerTagline: e.target.value })}
                className="w-full p-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Newsletter Prompt Label</label>
              <input
                type="text"
                value={cmsDraft.newsletterPrompt || ''}
                onChange={(e) => setCmsDraft({ ...cmsDraft, newsletterPrompt: e.target.value })}
                className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Support Email</label>
                <input
                  type="email"
                  value={cmsDraft.contactEmail}
                  onChange={(e) => setCmsDraft({ ...cmsDraft, contactEmail: e.target.value })}
                  className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                />
              </div>
              <div>
                <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Support Phone</label>
                <input
                  type="text"
                  value={cmsDraft.supportPhone}
                  onChange={(e) => setCmsDraft({ ...cmsDraft, supportPhone: e.target.value })}
                  className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Office Address</label>
              <input
                type="text"
                value={cmsDraft.officeAddress || ''}
                onChange={(e) => setCmsDraft({ ...cmsDraft, officeAddress: e.target.value })}
                className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
              />
            </div>

            <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 space-y-2.5">
              <label className="flex items-center gap-2 font-medium text-[#111111] dark:text-white">
                <input
                  type="checkbox"
                  checked={cmsDraft.announcementEnabled}
                  onChange={(e) => setCmsDraft({ ...cmsDraft, announcementEnabled: e.target.checked })}
                  className="accent-[var(--brand-accent)]"
                />
                <span>Show Top Site Announcement Banner</span>
              </label>
              <input
                type="text"
                value={cmsDraft.announcementText}
                onChange={(e) => setCmsDraft({ ...cmsDraft, announcementText: e.target.value })}
                placeholder="Announcement banner copy..."
                className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
              />
              <label className="flex items-center gap-2 font-semibold text-red-700 dark:text-red-400">
                <input
                  type="checkbox"
                  checked={cmsDraft.maintenanceMode}
                  onChange={(e) => setCmsDraft({ ...cmsDraft, maintenanceMode: e.target.checked })}
                  className="accent-[var(--brand-accent)]"
                />
                <span>Enable Maintenance Mode (Admins still access console)</span>
              </label>
            </div>

            <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 space-y-2">
              <p className="font-bold text-[#111111] dark:text-white">Legal &amp; Policy Summaries (/support)</p>
              <div>
                <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Privacy &amp; Data Protection</label>
                <textarea
                  rows={2}
                  value={cmsDraft.legalPrivacy || ''}
                  onChange={(e) => setCmsDraft({ ...cmsDraft, legalPrivacy: e.target.value })}
                  className="w-full p-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                />
              </div>
              <div>
                <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Marketplace Terms</label>
                <textarea
                  rows={2}
                  value={cmsDraft.legalTerms || ''}
                  onChange={(e) => setCmsDraft({ ...cmsDraft, legalTerms: e.target.value })}
                  className="w-full p-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                />
              </div>
              <div>
                <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Escrow &amp; Token Refunds</label>
                <textarea
                  rows={2}
                  value={cmsDraft.legalEscrow || ''}
                  onChange={(e) => setCmsDraft({ ...cmsDraft, legalEscrow: e.target.value })}
                  className="w-full p-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                />
              </div>
            </div>
          </div>

          {/* Right: Per-Page Editor Across All 12 Pages */}
          <div className="lg:col-span-7 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-[#111111] dark:text-white flex items-center gap-2">
                <Globe2 className="w-4 h-4 text-[var(--brand-accent)]" />
                <span>All-Pages Copy &amp; SEO Editor (12 Pages)</span>
              </h3>
              <span className="font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                Route: {CMS_PAGE_TABS.find((p) => p.key === selectedPageKey)?.route}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {CMS_PAGE_TABS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => setSelectedPageKey(p.key)}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors ${
                    selectedPageKey === p.key
                      ? 'bg-[#111111] dark:bg-white text-white dark:text-[#111111] border-[#111111] dark:border-white'
                      : 'bg-[#F5F5F5] dark:bg-neutral-950 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-neutral-400'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="p-4 rounded-xl bg-[#F5F5F5] dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Section Kicker / Eyebrow</label>
                  <input
                    type="text"
                    value={activePageCopy.kicker}
                    onChange={(e) => updatePageField('kicker', e.target.value)}
                    className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-900 text-[#111111] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Primary CTA Button Label</label>
                  <input
                    type="text"
                    value={activePageCopy.ctaLabel || ''}
                    onChange={(e) => updatePageField('ctaLabel', e.target.value)}
                    placeholder="Optional action label"
                    className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-900 text-[#111111] dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Page H1 Headline</label>
                <input
                  type="text"
                  value={activePageCopy.title}
                  onChange={(e) => updatePageField('title', e.target.value)}
                  className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-900 text-[#111111] dark:text-white font-semibold"
                />
              </div>

              <div>
                <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Subtitle / Lead Description</label>
                <textarea
                  rows={2}
                  value={activePageCopy.subtitle}
                  onChange={(e) => updatePageField('subtitle', e.target.value)}
                  className="w-full p-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-900 text-[#111111] dark:text-white"
                />
              </div>

              {selectedPageKey === 'about' && (
                <>
                  <div>
                    <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Secondary Body Paragraph</label>
                    <textarea
                      rows={2}
                      value={activePageCopy.description || ''}
                      onChange={(e) => updatePageField('description', e.target.value)}
                      className="w-full p-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-900 text-[#111111] dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Poster Image URL</label>
                    <input
                      type="text"
                      value={activePageCopy.imageUrl || ''}
                      onChange={(e) => updatePageField('imageUrl', e.target.value)}
                      className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-900 text-[#111111] dark:text-white"
                    />
                  </div>
                </>
              )}

              <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 space-y-2.5">
                <p className="font-bold text-[#111111] dark:text-white">Search Engine Metadata (SEO)</p>
                <div>
                  <label className="block text-neutral-600 dark:text-neutral-300 mb-1">SEO &lt;title&gt;</label>
                  <input
                    type="text"
                    value={activePageCopy.seoTitle || ''}
                    onChange={(e) => updatePageField('seoTitle', e.target.value)}
                    className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-900 text-[#111111] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-neutral-600 dark:text-neutral-300 mb-1">SEO Meta Description</label>
                  <textarea
                    rows={2}
                    value={activePageCopy.seoDescription || ''}
                    onChange={(e) => updatePageField('seoDescription', e.target.value)}
                    className="w-full p-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-900 text-[#111111] dark:text-white"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-2.5 bg-[#111111] dark:bg-white text-white dark:text-[#111111] font-semibold rounded-xl"
            >
              Save All CMS Pages &amp; Site Settings
            </button>
          </div>
        </div>

        {/* FAQs & Testimonials CMS Editors */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* FAQ Manager */}
          <div className="lg:col-span-6 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-[#111111] dark:text-white flex items-center gap-2">
              <HelpCircle className="w-4 h-4 text-[var(--brand-accent)]" />
              <span>FAQs Manager ({cmsDraft.faqs.length})</span>
            </h3>
            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {cmsDraft.faqs.map((f, idx) => (
                <div key={idx} className="p-3 rounded-xl bg-[#F5F5F5] dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={f.question}
                      onChange={(e) =>
                        setCmsDraft((prev) => ({
                          ...prev,
                          faqs: prev.faqs.map((item, i) => (i === idx ? { ...item, question: e.target.value } : item)),
                        }))
                      }
                      className="flex-1 px-2.5 py-1.5 border border-neutral-200 dark:border-neutral-700 rounded bg-white dark:bg-neutral-900 text-[#111111] dark:text-white font-semibold"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setCmsDraft((prev) => ({
                          ...prev,
                          faqs: prev.faqs.filter((_, i) => i !== idx),
                        }))
                      }
                      className="p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded"
                      aria-label="Remove FAQ"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={f.answer}
                    onChange={(e) =>
                      setCmsDraft((prev) => ({
                        ...prev,
                        faqs: prev.faqs.map((item, i) => (i === idx ? { ...item, answer: e.target.value } : item)),
                      }))
                    }
                    className="w-full p-2 border border-neutral-200 dark:border-neutral-700 rounded bg-white dark:bg-neutral-900 text-[#111111] dark:text-white"
                  />
                </div>
              ))}
            </div>
            <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 space-y-2">
              <input
                type="text"
                value={newFaqQ}
                onChange={(e) => setNewFaqQ(e.target.value)}
                placeholder="New FAQ question..."
                className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newFaqA}
                  onChange={(e) => setNewFaqA(e.target.value)}
                  placeholder="New FAQ answer..."
                  className="flex-1 px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                />
                <button
                  type="button"
                  onClick={handleAddFaq}
                  className="inline-flex items-center gap-1 px-3 py-2 bg-[#111111] dark:bg-white text-white dark:text-[#111111] font-semibold rounded-lg"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add FAQ</span>
                </button>
              </div>
            </div>
          </div>

          {/* Testimonials Manager */}
          <div className="lg:col-span-6 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-[#111111] dark:text-white flex items-center gap-2">
              <MessageSquareQuote className="w-4 h-4 text-[var(--brand-accent)]" />
              <span>Success Stories &amp; Testimonials ({cmsDraft.testimonials.length})</span>
            </h3>
            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {cmsDraft.testimonials.map((tItem, idx) => (
                <div key={idx} className="p-3 rounded-xl bg-[#F5F5F5] dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#111111] dark:text-white">
                      {tItem.name} &middot; {tItem.company}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setCmsDraft((prev) => ({
                          ...prev,
                          testimonials: prev.testimonials.filter((_, i) => i !== idx),
                        }))
                      }
                      className="p-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded"
                      aria-label="Remove testimonial"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={tItem.quote}
                    onChange={(e) =>
                      setCmsDraft((prev) => ({
                        ...prev,
                        testimonials: prev.testimonials.map((item, i) => (i === idx ? { ...item, quote: e.target.value } : item)),
                      }))
                    }
                    className="w-full p-2 border border-neutral-200 dark:border-neutral-700 rounded bg-white dark:bg-neutral-900 text-[#111111] dark:text-white"
                  />
                </div>
              ))}
            </div>
            <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={newTestName}
                  onChange={(e) => setNewTestName(e.target.value)}
                  placeholder="Person name"
                  className="px-3 py-1.5 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                />
                <input
                  type="text"
                  value={newTestRole}
                  onChange={(e) => setNewTestRole(e.target.value)}
                  placeholder="Role (e.g. CTO)"
                  className="px-3 py-1.5 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                />
                <input
                  type="text"
                  value={newTestCompany}
                  onChange={(e) => setNewTestCompany(e.target.value)}
                  placeholder="Company"
                  className="px-3 py-1.5 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                />
                <input
                  type="text"
                  value={newTestOutcome}
                  onChange={(e) => setNewTestOutcome(e.target.value)}
                  placeholder="Outcome badge"
                  className="px-3 py-1.5 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                />
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newTestQuote}
                  onChange={(e) => setNewTestQuote(e.target.value)}
                  placeholder="Quote text..."
                  className="flex-1 px-3 py-1.5 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                />
                <button
                  type="button"
                  onClick={handleAddTestimonial}
                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#111111] dark:bg-white text-white dark:text-[#111111] font-semibold rounded-lg"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Story</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </form>

      {/* Blog Publisher & Article Manager + Integrations */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start text-xs">
        <div className="lg:col-span-6 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
          <form onSubmit={onPublishBlog} className="space-y-3">
            <h3 className="font-display text-base font-bold text-[#111111] dark:text-white">
              Blog Publisher &amp; Articles ({blogPosts.length})
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={blogTitle}
                onChange={(e) => setBlogTitle(e.target.value)}
                placeholder="Article title"
                className="px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
              />
              <input
                type="text"
                value={blogCategory}
                onChange={(e) => setBlogCategory(e.target.value)}
                placeholder="Category"
                className="px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
              />
            </div>
            <textarea
              rows={3}
              required
              value={blogContent}
              onChange={(e) => setBlogContent(e.target.value)}
              placeholder="Full article content..."
              className="w-full p-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
            />
            <button type="submit" className="px-4 py-2 bg-[var(--brand-accent)] text-white font-semibold rounded-lg">
              Publish Post
            </button>
          </form>

          {blogPosts.length > 0 && (
            <div className="pt-3 border-t border-neutral-100 dark:border-neutral-800 space-y-2 max-h-56 overflow-y-auto">
              {blogPosts.map((post) => (
                <div
                  key={post.id}
                  className="p-2.5 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800/70 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-[#111111] dark:text-white truncate">{post.title}</p>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      {post.category} &middot; <span className="uppercase">{post.status}</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleBlogStatus(post)}
                      className="px-2.5 py-1 border border-neutral-300 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-900 text-[#111111] dark:text-white font-semibold"
                    >
                      {post.status === 'published' ? 'Unpublish' : 'Publish'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteBlog(post.id)}
                      className="p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded"
                      aria-label="Delete post"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-6 space-y-6">
          {integrationsCfg && (
            <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3">
              <h3 className="font-display text-base font-bold text-[#111111] dark:text-white">
                Video Meetings, Email &amp; Analytics Integrations
              </h3>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Jitsi Video Domain</label>
                  <input
                    type="text"
                    value={integrationsCfg.videoMeetings.domain}
                    onChange={(e) =>
                      setIntegrationsCfg({
                        ...integrationsCfg,
                        videoMeetings: { ...integrationsCfg.videoMeetings, domain: e.target.value },
                      })
                    }
                    placeholder="meet.jit.si"
                    className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-neutral-600 dark:text-neutral-300 mb-1">GA4 Measurement ID</label>
                  <input
                    type="text"
                    value={integrationsCfg.analytics.gaMeasurementId}
                    onChange={(e) =>
                      setIntegrationsCfg({
                        ...integrationsCfg,
                        analytics: { ...integrationsCfg.analytics, gaMeasurementId: e.target.value },
                      })
                    }
                    placeholder="G-XXXXXXXXXX"
                    className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                  />
                </div>
              </div>
              <div>
                <label className="block text-neutral-600 dark:text-neutral-300 mb-1">Google Search Console Code</label>
                <input
                  type="text"
                  value={integrationsCfg.analytics.gscVerificationCode}
                  onChange={(e) =>
                    setIntegrationsCfg({
                      ...integrationsCfg,
                      analytics: { ...integrationsCfg.analytics, gscVerificationCode: e.target.value },
                    })
                  }
                  placeholder="Optional site-verification token"
                  className="w-full px-3 py-2 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
                />
              </div>
              <button
                type="button"
                onClick={onSaveIntegrations}
                className="px-4 py-2 bg-[#111111] dark:bg-white text-white dark:text-[#111111] font-semibold rounded-lg"
              >
                Save Integrations
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Support Tickets & Security Audit Log */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start text-xs">
        <div className="lg:col-span-6 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3">
          <h3 className="font-display text-base font-bold text-[#111111] dark:text-white">
            Support Tickets Queue ({tickets.length})
          </h3>
          {tickets.length === 0 ? (
            <p className="text-neutral-500 dark:text-neutral-400">No support tickets queued.</p>
          ) : (
            tickets.map((t) => (
              <div key={t.id} className="p-3 rounded-xl bg-[#F5F5F5] dark:bg-neutral-800/70 space-y-2">
                <div className="flex justify-between font-bold text-[#111111] dark:text-white">
                  <span>{t.subject} ({t.userName})</span>
                  <span className="uppercase text-[var(--brand-accent)]">{t.status}</span>
                </div>
                <p className="text-neutral-700 dark:text-neutral-300">{t.description}</p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Reply to user..."
                    value={ticketReplies[t.id] || ''}
                    onChange={(e) => setTicketReplies((p) => ({ ...p, [t.id]: e.target.value }))}
                    className="flex-1 bg-white dark:bg-neutral-950 text-[#111111] dark:text-white px-2.5 py-1.5 border border-neutral-200 dark:border-neutral-700 rounded"
                  />
                  <button
                    type="button"
                    onClick={() => onResolveTicket(t.id)}
                    className="px-3 py-1.5 bg-[#111111] dark:bg-white text-white dark:text-[#111111] font-semibold rounded"
                  >
                    Reply &amp; Resolve
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="lg:col-span-6 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4">
          <div className="space-y-3">
            <h3 className="font-display text-base font-bold text-[#111111] dark:text-white flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>Security Audit &amp; Off-Platform Contact Flags ({securityEvents.length})</span>
            </h3>
            <div className="max-h-56 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800">
              {securityEvents.map((ev) => {
                const isHigh =
                  ev.severity === 'high' ||
                  ev.severity === 'critical' ||
                  ev.eventType === 'OFF_PLATFORM_CONTACT_FLAG';
                return (
                  <div key={ev.id} className="py-2 flex items-start justify-between gap-2">
                    <span>
                      <span
                        className={`font-mono font-bold ${
                          isHigh ? 'text-[var(--brand-accent)]' : 'text-[#111111] dark:text-white'
                        }`}
                      >
                        {ev.eventType}
                      </span>{' '}
                      &middot; {ev.detail}
                    </span>
                    <span
                      className={`uppercase font-semibold px-2 py-0.5 rounded shrink-0 ${
                        isHigh
                          ? 'bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-300'
                          : 'text-neutral-500 dark:text-neutral-400'
                      }`}
                    >
                      {ev.severity}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="pt-3 border-t border-neutral-100 dark:border-neutral-800 space-y-2.5">
            <h4 className="font-display text-sm font-bold text-[#111111] dark:text-white flex items-center gap-1.5">
              <Flag className="w-4 h-4 text-[var(--brand-accent)]" />
              <span>Flagged Conversations ({flaggedConversations.length})</span>
            </h4>
            {flaggedConversations.length === 0 ? (
              <p className="text-neutral-500 dark:text-neutral-400">No conversations currently flagged.</p>
            ) : (
              <div className="space-y-2 max-h-44 overflow-y-auto">
                {flaggedConversations.map((c) => (
                  <div
                    key={c.id}
                    className="p-2.5 rounded-xl bg-red-50/70 dark:bg-red-950/30 border border-red-200 dark:border-red-900 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-[#111111] dark:text-white truncate">
                        {c.participantAName || c.participantA} &harr; {c.participantBName || c.participantB}
                      </p>
                      <p className="text-neutral-600 dark:text-neutral-300 truncate">{c.lastMessage || 'No snippet'}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onClearFlaggedConversation(c.id)}
                      className="px-2.5 py-1 border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-[#111111] dark:text-white rounded-lg font-semibold shrink-0"
                    >
                      Clear Flag
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
