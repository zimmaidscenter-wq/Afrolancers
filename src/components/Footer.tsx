import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { BrandLogo } from './BrandLogo';
import { usePlatform } from '../context/PlatformContext';
import { useThemeLanguage } from '../context/ThemeLanguageContext';

export const Footer: React.FC = () => {
  const { cms } = usePlatform();
  const { t } = useThemeLanguage();
  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [subscribedMsg, setSubscribedMsg] = useState('');

  const handleSubscribe = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newsletterEmail.includes('@')) return;
    setSubscribedMsg('Thank you for subscribing to Afro-Lancers.com marketplace updates.');
    setNewsletterEmail('');
  };

  return (
    <footer className="bg-[#111111] dark:bg-neutral-950 text-white border-t border-[#202020] dark:border-neutral-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-10 pb-12 border-b border-white/10">
          <div className="lg:col-span-2 space-y-4">
            <BrandLogo variant="light" size="lg" />
            <p className="text-sm text-neutral-300 max-w-sm leading-relaxed">
              {cms.footerTagline || t('footer.tagline')}
            </p>
            <form onSubmit={handleSubscribe} className="pt-2 max-w-sm">
              <label htmlFor="footer-newsletter" className="block text-xs font-medium text-neutral-400 mb-2">
                {cms.newsletterPrompt || 'Marketplace dispatch & remote work opportunities'}
              </label>
              <div className="flex gap-2">
                <input
                  id="footer-newsletter"
                  type="email"
                  required
                  value={newsletterEmail}
                  onChange={(e) => setNewsletterEmail(e.target.value)}
                  placeholder="Enter your email"
                  className="flex-1 bg-[#202020] border border-white/15 rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-[var(--brand-accent)]"
                />
                <button
                  type="submit"
                  className="px-4 py-2.5 bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  {t('footer.subscribe')}
                </button>
              </div>
              {subscribedMsg && <p className="text-xs text-emerald-400 mt-2">{subscribedMsg}</p>}
            </form>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-white">Marketplace</h3>
            <ul className="space-y-2 text-sm text-neutral-400">
              <li><Link to="/freelancers" className="hover:text-white transition-colors">{t('nav.findFreelancers')}</Link></li>
              <li><Link to="/jobs" className="hover:text-white transition-colors">{t('nav.findJobs')}</Link></li>
              <li><Link to="/services" className="hover:text-white transition-colors">{t('nav.exploreServices')}</Link></li>
              <li><Link to="/ai-talent" className="hover:text-white transition-colors">AI Talent Search</Link></li>
              <li><Link to="/categories" className="hover:text-white transition-colors">{t('nav.categories')}</Link></li>
            </ul>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-white">Platform</h3>
            <ul className="space-y-2 text-sm text-neutral-400">
              <li><Link to="/how-it-works" className="hover:text-white transition-colors">How It Works</Link></li>
              <li><Link to="/pricing" className="hover:text-white transition-colors">{t('nav.pricing')}</Link></li>
              <li><Link to="/dashboard" className="hover:text-white transition-colors">Workspace Dashboard</Link></li>
              <li><Link to="/blog" className="hover:text-white transition-colors">Editorial Blog</Link></li>
              <li><Link to="/support" className="hover:text-white transition-colors">Help &amp; Support</Link></li>
            </ul>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-white">{t('nav.company')}</h3>
            <ul className="space-y-2 text-sm text-neutral-400">
              <li><Link to="/about" className="hover:text-white transition-colors">About Us</Link></li>
              <li><Link to="/contact" className="hover:text-white transition-colors">Contact Us</Link></li>
              <li><a href="/sitemap.xml" className="hover:text-white transition-colors">XML Sitemap</a></li>
              <li className="text-xs text-neutral-500 pt-2">{cms.contactEmail}</li>
              <li className="text-xs text-neutral-500 font-mono">{cms.supportPhone}</li>
              <li className="text-xs text-neutral-500 leading-relaxed">{cms.officeAddress}</li>
            </ul>
          </div>
        </div>

        <div className="pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-neutral-400">
          <p>&copy; {new Date().getFullYear()} {cms.siteName || 'Afro-Lancers.com'}. All rights reserved.</p>
          <div className="flex items-center gap-6">
            <Link to="/support" className="hover:text-white transition-colors">Privacy &amp; Terms</Link>
            <Link to="/freelancers/zimbabwe" className="hover:text-white transition-colors">Zimbabwe Talent</Link>
            <Link to="/freelancers/south-africa" className="hover:text-white transition-colors">South Africa Talent</Link>
          </div>
        </div>
      </div>
    </footer>
  );
};
