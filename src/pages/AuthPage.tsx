import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Lock, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BrandLogo } from '../components/BrandLogo';
import { SeoHead } from '../components/SeoHead';

export const AuthPage: React.FC = () => {
  const { firebaseUser, authReady, userAccount, needsOnboarding, loginWithGoogle, completeOnboarding } = useAuth();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const initialType = (searchParams.get('type') as 'freelancer' | 'client' | 'company') || 'freelancer';
  const [accountType, setAccountType] = useState<'freelancer' | 'client' | 'company'>(initialType);
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [country, setCountry] = useState('Zimbabwe');
  const [city, setCity] = useState('Harare');
  const [headline, setHeadline] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (authReady && firebaseUser && !needsOnboarding && userAccount) {
      navigate('/dashboard', { replace: true });
    }
  }, [authReady, firebaseUser, needsOnboarding, userAccount, navigate]);

  useEffect(() => {
    if (firebaseUser) {
      setFullName((prev) => prev || firebaseUser.displayName || '');
      setUsername((prev) => prev || (firebaseUser.email?.split('@')[0] ?? ''));
    }
  }, [firebaseUser]);

  const handleGoogleLogin = async () => {
    setError('');
    setBusy(true);
    try {
      await loginWithGoogle(accountType);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Google Sign-In was cancelled or failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleOnboardingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await completeOnboarding({
        fullName: fullName || firebaseUser?.displayName || 'Marketplace Member',
        username: username || (firebaseUser?.email?.split('@')[0] ?? 'member'),
        phone,
        country,
        city,
        accountType,
        headline,
        termsAccepted,
      });
      navigate('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not complete registration.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-[82vh] bg-[#F5F5F5] dark:bg-neutral-950 py-12 px-4 flex items-center justify-center transition-colors">
      <SeoHead
        title="Sign In or Join Afro-Lancers.com"
        description="Register as a freelancer, client, or business on Afro-Lancers.com."
      />

      <div className="max-w-4xl w-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-sm overflow-hidden grid grid-cols-1 md:grid-cols-12">
        {/* Left Brand Panel */}
        <div className="md:col-span-5 bg-[#111111] dark:bg-neutral-950 text-white p-8 flex flex-col justify-between">
          <div className="space-y-6">
            <BrandLogo variant="light" size="md" />
            <div>
              <p className="text-xs font-semibold text-[var(--brand-accent)] mb-2">Work. Hire. Grow.</p>
              <h1 className="font-display text-2xl font-bold leading-snug">
                One verified account for global freelancing &amp; hiring.
              </h1>
            </div>
            <ul className="space-y-3 text-xs text-neutral-300">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[var(--brand-accent)] shrink-0 mt-0.5" />
                <span>Verified Google authentication with strict role-based isolation</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[var(--brand-accent)] shrink-0 mt-0.5" />
                <span>25 starter AI credits and 20 free Proposal Tokens for freelancers</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[var(--brand-accent)] shrink-0 mt-0.5" />
                <span>Full project workspaces, milestones, messaging, and PDF invoices</span>
              </li>
            </ul>
          </div>

          <div className="pt-8 border-t border-white/10 text-xs text-neutral-400 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--brand-accent)]" />
            <span>Protected by Firebase Auth &amp; server-verified sessions</span>
          </div>
        </div>

        {/* Right Auth / Onboarding Form */}
        <div className="md:col-span-7 p-8">
          {!firebaseUser ? (
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-2xl font-bold text-[#111111] dark:text-white">
                  Sign in or create your account
                </h2>
                <p className="text-sm text-neutral-600 dark:text-neutral-300 mt-1">
                  Choose your primary marketplace role and authenticate securely with Google.
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {([
                  { id: 'freelancer', label: 'Freelancer' },
                  { id: 'client', label: 'Client' },
                  { id: 'company', label: 'Company' },
                ] as const).map((role) => (
                  <button
                    key={role.id}
                    type="button"
                    onClick={() => setAccountType(role.id)}
                    className={`py-2.5 px-3 text-xs font-semibold rounded-xl border transition-colors ${
                      accountType === role.id
                        ? 'bg-[#111111] dark:bg-white text-white dark:text-[#111111] border-[#111111] dark:border-white'
                        : 'bg-white dark:bg-neutral-950 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700 hover:border-neutral-400'
                    }`}
                  >
                    {role.label}
                  </button>
                ))}
              </div>

              {error && (
                <p className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">{error}</p>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={handleGoogleLogin}
                className="w-full py-3.5 px-5 bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-white text-sm font-semibold rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Lock className="w-4 h-4" />
                <span>{busy ? 'Connecting...' : 'Continue with Google'}</span>
              </button>

              <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                New accounts complete a quick 1-step registration profile immediately after Google sign-in. Returning users go directly to their dashboard.
              </p>
            </div>
          ) : (
            <form onSubmit={handleOnboardingSubmit} className="space-y-4">
              <div>
                <p className="text-xs font-semibold text-[var(--brand-accent)]">Step 2 of 2</p>
                <h2 className="font-display text-xl font-bold text-[#111111] dark:text-white">
                  Complete Your Afro-Lancers Registration
                </h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                  Signed in as {firebaseUser.email}
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {([
                  { id: 'freelancer', label: 'Freelancer' },
                  { id: 'client', label: 'Client' },
                  { id: 'company', label: 'Company' },
                ] as const).map((role) => (
                  <button
                    key={role.id}
                    type="button"
                    onClick={() => setAccountType(role.id)}
                    className={`py-2 px-3 text-xs font-semibold rounded-lg border ${
                      accountType === role.id
                        ? 'bg-[#111111] dark:bg-white text-white dark:text-[#111111] border-[#111111] dark:border-white'
                        : 'bg-white dark:bg-neutral-950 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700'
                    }`}
                  >
                    {role.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Full Name / Company *</label>
                  <input
                    type="text"
                    required
                    value={fullName || firebaseUser.displayName || ''}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Tendai Moyo"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:border-[var(--brand-accent)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Username *</label>
                  <input
                    type="text"
                    required
                    value={username || (firebaseUser.email?.split('@')[0] ?? '')}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="tendaimoyo"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:border-[var(--brand-accent)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Phone Number</label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+263 77 000 0000"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:border-[var(--brand-accent)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Country *</label>
                  <input
                    type="text"
                    required
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:border-[var(--brand-accent)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">City *</label>
                  <input
                    type="text"
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:border-[var(--brand-accent)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Professional Headline</label>
                  <input
                    type="text"
                    value={headline}
                    onChange={(e) => setHeadline(e.target.value)}
                    placeholder="e.g. Full-Stack Engineer"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:border-[var(--brand-accent)]"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2 text-xs text-neutral-600 dark:text-neutral-300 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={termsAccepted}
                  onChange={(e) => setTermsAccepted(e.target.checked)}
                  className="mt-0.5 accent-[var(--brand-accent)]"
                />
                <span>
                  I accept the Afro-Lancers.com Terms of Service and Privacy Policy and confirm my profile information is accurate.
                </span>
              </label>

              {error && (
                <p className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">{error}</p>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full py-3 px-5 bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-white text-sm font-semibold rounded-xl transition-colors disabled:opacity-50"
              >
                {busy ? 'Creating Account...' : 'Complete Registration & Open Dashboard'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
