import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  ChevronDown,
  Globe,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldCheck,
  X,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { useAuth } from '../context/AuthContext';
import { usePlatform } from '../context/PlatformContext';
import { useThemeLanguage } from '../context/ThemeLanguageContext';
import type { CurrencyCode } from '../types/marketplace';

export const Navbar: React.FC = () => {
  const { firebaseUser, userAccount, isAdmin, unreadCount, notifications, markNotificationRead, logout } = useAuth();
  const { selectedCurrency, setSelectedCurrency, supportedCurrencies } = usePlatform();
  const { darkMode, t } = useThemeLanguage();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const isActive = (path: string) =>
    path === '/' ? location.pathname === '/' : location.pathname.startsWith(path);

  return (
    <header className="sticky top-0 z-40 bg-white/95 dark:bg-neutral-950/95 backdrop-blur border-b border-neutral-200 dark:border-neutral-800 transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <Link to="/" className="shrink-0 focus-visible:outline-2 focus-visible:outline-[var(--brand-accent)] rounded-md">
          <BrandLogo variant={darkMode ? 'light' : 'dark'} size="md" />
        </Link>

        {/* Zone 2: Clean single-line navigation links */}
        <nav className="hidden lg:flex items-center gap-6 text-sm font-bold text-neutral-700 dark:text-neutral-200">
          <Link
            to="/freelancers"
            className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#111111] dark:hover:text-white ${
              isActive('/freelancers')
                ? 'text-[#111111] dark:text-white font-bold underline decoration-[var(--brand-accent)] decoration-2 underline-offset-8'
                : ''
            }`}
          >
            {t('nav.findFreelancers')}
          </Link>
          <Link
            to="/jobs"
            className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#111111] dark:hover:text-white ${
              isActive('/jobs')
                ? 'text-[#111111] dark:text-white font-bold underline decoration-[var(--brand-accent)] decoration-2 underline-offset-8'
                : ''
            }`}
          >
            {t('nav.findJobs')}
          </Link>
          <Link
            to="/services"
            className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#111111] dark:hover:text-white ${
              isActive('/services')
                ? 'text-[#111111] dark:text-white font-bold underline decoration-[var(--brand-accent)] decoration-2 underline-offset-8'
                : ''
            }`}
          >
            {t('nav.exploreServices')}
          </Link>
          <Link
            to="/categories"
            className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#111111] dark:hover:text-white ${
              isActive('/categories')
                ? 'text-[#111111] dark:text-white font-bold underline decoration-[var(--brand-accent)] decoration-2 underline-offset-8'
                : ''
            }`}
          >
            {t('nav.categories')}
          </Link>
          <Link
            to="/pricing"
            className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#111111] dark:hover:text-white ${
              isActive('/pricing')
                ? 'text-[#111111] dark:text-white font-bold underline decoration-[var(--brand-accent)] decoration-2 underline-offset-8'
                : ''
            }`}
          >
            {t('nav.pricing')}
          </Link>

          <div className="relative">
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              className="inline-flex items-center gap-1 font-bold whitespace-nowrap shrink-0 hover:text-[#111111] dark:hover:text-white transition-colors py-1"
            >
              <span>{t('nav.company')}</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            {moreOpen && (
              <div
                onMouseLeave={() => setMoreOpen(false)}
                className="absolute left-0 mt-2 w-48 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl shadow-lg py-2 z-50"
              >
                <Link to="/ai-talent" onClick={() => setMoreOpen(false)} className="block px-4 py-2 text-sm text-neutral-700 dark:text-neutral-200 hover:bg-[#F5F5F5] dark:hover:bg-neutral-800">
                  AI Talent Search
                </Link>
                <Link to="/how-it-works" onClick={() => setMoreOpen(false)} className="block px-4 py-2 text-sm text-neutral-700 dark:text-neutral-200 hover:bg-[#F5F5F5] dark:hover:bg-neutral-800">
                  How It Works
                </Link>
                <Link to="/blog" onClick={() => setMoreOpen(false)} className="block px-4 py-2 text-sm text-neutral-700 dark:text-neutral-200 hover:bg-[#F5F5F5] dark:hover:bg-neutral-800">
                  Blog &amp; Guides
                </Link>
                <Link to="/support" onClick={() => setMoreOpen(false)} className="block px-4 py-2 text-sm text-neutral-700 dark:text-neutral-200 hover:bg-[#F5F5F5] dark:hover:bg-neutral-800">
                  Help &amp; Support
                </Link>
                <Link to="/about" onClick={() => setMoreOpen(false)} className="block px-4 py-2 text-sm text-neutral-700 dark:text-neutral-200 hover:bg-[#F5F5F5] dark:hover:bg-neutral-800">
                  About Us
                </Link>
                <Link to="/contact" onClick={() => setMoreOpen(false)} className="block px-4 py-2 text-sm text-neutral-700 dark:text-neutral-200 hover:bg-[#F5F5F5] dark:hover:bg-neutral-800">
                  Contact
                </Link>
              </div>
            )}
          </div>
        </nav>

        {/* Zone 3: Currency + Primary Action / User Account */}
        <div className="flex items-center gap-3 shrink-0">
          <label className="hidden sm:inline-flex items-center gap-1 text-xs text-neutral-600 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700 rounded-lg px-2 py-1.5 bg-[#F5F5F5] dark:bg-neutral-900">
            <Globe className="w-3.5 h-3.5 text-neutral-500 dark:text-neutral-400" />
            <select
              aria-label="Currency selector"
              value={selectedCurrency}
              onChange={(e) => setSelectedCurrency(e.target.value as CurrencyCode)}
              className="bg-transparent font-mono text-xs font-medium text-[#111111] dark:text-neutral-100 focus:outline-none cursor-pointer"
            >
              {supportedCurrencies.map((c) => (
                <option key={c} value={c} className="bg-white dark:bg-neutral-900 text-[#111111] dark:text-neutral-100">
                  {c}
                </option>
              ))}
            </select>
          </label>

          {!firebaseUser ? (
            <>
              <Link
                to="/auth"
                className="hidden sm:inline-block text-sm font-medium text-[#111111] dark:text-neutral-200 hover:text-[var(--brand-accent)] transition-colors whitespace-nowrap shrink-0 px-2"
              >
                {t('nav.login')}
              </Link>
              <Link
                to="/auth?mode=join"
                className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {t('nav.join')}
              </Link>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((v) => !v)}
                  aria-label="Notifications"
                  className="relative p-2 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:bg-[#F5F5F5] dark:hover:bg-neutral-800 text-[#111111] dark:text-neutral-100"
                >
                  <Bell className="w-4 h-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[var(--brand-accent)] text-white text-[10px] font-mono flex items-center justify-center">
                      {unreadCount}
                    </span>
                  )}
                </button>
                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-80 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl shadow-lg p-3 z-50">
                    <div className="flex items-center justify-between pb-2 border-b border-neutral-100 dark:border-neutral-800">
                      <span className="text-xs font-semibold text-[#111111] dark:text-white">Notifications</span>
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        className="text-xs text-neutral-500 hover:text-[#111111] dark:hover:text-white"
                      >
                        Close
                      </button>
                    </div>
                    <div className="max-h-64 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800">
                      {notifications.length === 0 ? (
                        <p className="py-4 text-xs text-neutral-500 text-center">No notifications yet.</p>
                      ) : (
                        notifications.slice(0, 8).map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              markNotificationRead(n.id);
                              setNotifOpen(false);
                              if (n.link) navigate(n.link);
                            }}
                            className={`w-full text-left py-2.5 px-2 hover:bg-[#F5F5F5] dark:hover:bg-neutral-800 rounded transition-colors ${
                              !n.read ? 'bg-[var(--brand-accent-soft)]' : ''
                            }`}
                          >
                            <p className="text-xs font-semibold text-[#111111] dark:text-white">{n.title}</p>
                            <p className="text-xs text-neutral-600 dark:text-neutral-300 mt-0.5 line-clamp-2">{n.body}</p>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              <Link
                to="/dashboard"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-[#111111] dark:bg-neutral-800 hover:bg-[#202020] dark:hover:bg-neutral-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <LayoutDashboard className="w-4 h-4" />
                <span>{userAccount?.fullName ? userAccount.fullName.split(' ')[0] : 'Dashboard'}</span>
              </Link>

              {isAdmin && (
                <Link
                  to="/admin"
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Admin</span>
                </Link>
              )}

              <button
                type="button"
                onClick={() => logout()}
                aria-label="Log out"
                title="Sign out"
                className="hidden sm:inline-flex p-2 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:bg-[#F5F5F5] dark:hover:bg-neutral-800 text-neutral-600 dark:text-neutral-300 hover:text-[#111111] dark:hover:text-white"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Mobile Menu Toggle */}
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label="Toggle navigation menu"
            className="lg:hidden p-2.5 rounded-lg border border-neutral-200 dark:border-neutral-700 text-[#111111] dark:text-white"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="lg:hidden border-t border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 px-4 py-4 space-y-2">
          {[
            { to: '/', label: 'Home', bold: false },
            { to: '/freelancers', label: t('nav.findFreelancers'), bold: true },
            { to: '/jobs', label: t('nav.findJobs'), bold: true },
            { to: '/services', label: t('nav.exploreServices'), bold: true },
            { to: '/ai-talent', label: 'AI Talent Search', bold: false },
            { to: '/categories', label: t('nav.categories'), bold: true },
            { to: '/how-it-works', label: 'How It Works', bold: false },
            { to: '/pricing', label: t('nav.pricing'), bold: true },
            { to: '/blog', label: 'Blog', bold: false },
            { to: '/support', label: 'Support', bold: false },
            { to: '/about', label: 'About Us', bold: false },
            { to: '/contact', label: 'Contact', bold: false },
          ].map((item) => (
            <Link
              key={item.to}
              to={item.to}
              onClick={() => setMobileOpen(false)}
              className={`block px-3 py-2.5 text-sm ${item.bold ? 'font-bold' : 'font-medium'} text-[#111111] dark:text-neutral-100 hover:bg-[#F5F5F5] dark:hover:bg-neutral-800 rounded-lg`}
            >
              {item.label}
            </Link>
          ))}
          {isAdmin && (
            <Link
              to="/admin"
              onClick={() => setMobileOpen(false)}
              className="block px-3 py-2.5 text-sm font-semibold text-[var(--brand-accent)] hover:bg-[#F5F5F5] dark:hover:bg-neutral-800 rounded-lg"
            >
              Administrator Console
            </Link>
          )}
          <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
            <select
              aria-label="Mobile Currency"
              value={selectedCurrency}
              onChange={(e) => setSelectedCurrency(e.target.value as CurrencyCode)}
              className="px-3 py-2 border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-[#111111] dark:text-white rounded-lg text-sm font-mono"
            >
              {supportedCurrencies.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            {firebaseUser ? (
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  logout();
                }}
                className="px-4 py-2 text-sm font-medium text-neutral-700 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-700 rounded-lg"
              >
                Sign out
              </button>
            ) : (
              <Link
                to="/auth"
                onClick={() => setMobileOpen(false)}
                className="px-4 py-2 text-sm font-semibold text-white bg-[#111111] dark:bg-neutral-800 rounded-lg"
              >
                {t('nav.login')}
              </Link>
            )}
          </div>
        </div>
      )}
    </header>
  );
};
