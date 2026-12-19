import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { PlatformProvider, usePlatform } from './context/PlatformContext';
import { ThemeLanguageProvider } from './context/ThemeLanguageContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navbar } from './components/Navbar';
import { UtilityBar } from './components/UtilityBar';
import { Footer } from './components/Footer';
import { AiAssistantWidget } from './components/AiAssistantWidget';
import { HomePage } from './pages/HomePage';

const AuthPage = lazy(() => import('./pages/AuthPage').then((m) => ({ default: m.AuthPage })));
const FreelancersPage = lazy(() => import('./pages/FreelancersPage').then((m) => ({ default: m.FreelancersPage })));
const ProfileViewPage = lazy(() => import('./pages/ProfileViewPage').then((m) => ({ default: m.ProfileViewPage })));
const JobsMarketplacePage = lazy(() => import('./pages/JobsMarketplacePage').then((m) => ({ default: m.JobsMarketplacePage })));
const ServicesMarketplacePage = lazy(() => import('./pages/ServicesMarketplacePage').then((m) => ({ default: m.ServicesMarketplacePage })));
const AiTalentPage = lazy(() => import('./pages/AiTalentPage').then((m) => ({ default: m.AiTalentPage })));
const ProjectWorkspacePage = lazy(() => import('./pages/ProjectWorkspacePage').then((m) => ({ default: m.ProjectWorkspacePage })));
const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const AdminDashboardPage = lazy(() => import('./pages/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage })));
const AboutPage = lazy(() => import('./pages/PublicInfoPages').then((m) => ({ default: m.AboutPage })));
const BlogPage = lazy(() => import('./pages/PublicInfoPages').then((m) => ({ default: m.BlogPage })));
const CategoriesPage = lazy(() => import('./pages/PublicInfoPages').then((m) => ({ default: m.CategoriesPage })));
const ContactPage = lazy(() => import('./pages/PublicInfoPages').then((m) => ({ default: m.ContactPage })));
const HowItWorksPage = lazy(() => import('./pages/PublicInfoPages').then((m) => ({ default: m.HowItWorksPage })));
const PricingPage = lazy(() => import('./pages/PublicInfoPages').then((m) => ({ default: m.PricingPage })));
const SupportPage = lazy(() => import('./pages/PublicInfoPages').then((m) => ({ default: m.SupportPage })));

const RouteFallback: React.FC = () => (
  <div className="min-h-[60vh] flex items-center justify-center p-8">
    <div className="flex flex-col items-center gap-3 text-center">
      <div className="w-8 h-8 border-2 border-[var(--brand-accent)] border-t-transparent rounded-full animate-spin" />
      <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Loading workspace...</p>
    </div>
  </div>
);

const NotFoundPage: React.FC = () => (
  <div className="min-h-[65vh] bg-[#F5F5F5] dark:bg-neutral-950 flex items-center justify-center p-6">
    <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-10 max-w-md w-full text-center space-y-4">
      <p className="text-xs font-semibold text-[var(--brand-accent)]">404</p>
      <h1 className="font-display text-2xl font-bold text-[#111111] dark:text-white">Page not found</h1>
      <p className="text-sm text-neutral-600 dark:text-neutral-300">
        The marketplace page you requested could not be located.
      </p>
      <div className="flex justify-center gap-3 pt-2">
        <Link to="/" className="px-5 py-2.5 bg-[#111111] dark:bg-white text-white dark:text-[#111111] text-xs font-semibold rounded-xl">
          Go Home
        </Link>
        <Link to="/freelancers" className="px-5 py-2.5 border border-neutral-300 dark:border-neutral-700 text-[#111111] dark:text-white text-xs font-semibold rounded-xl">
          Find Talent
        </Link>
      </div>
    </div>
  </div>
);

const AppShell: React.FC = () => {
  const { cms } = usePlatform();
  const { isAdmin } = useAuth();

  if (cms.maintenanceMode && !isAdmin) {
    return (
      <div className="min-h-screen bg-[#111111] text-white flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-[#202020] border border-white/10 rounded-2xl p-10 text-center space-y-4">
          <p className="text-xs font-semibold text-[var(--brand-accent)]">Scheduled Maintenance</p>
          <h1 className="font-display text-2xl font-bold">Afro-Lancers.com is updating</h1>
          <p className="text-sm text-neutral-300">
            We are performing brief system maintenance and will be back shortly. For urgent help, email {cms.contactEmail}.
          </p>
          <Link to="/auth" className="inline-flex px-4 py-2 text-xs font-semibold border border-white/20 rounded-xl">
            Administrator Sign In
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-neutral-950 text-[#111111] dark:text-neutral-100 transition-colors">
      {cms.announcementEnabled && cms.announcementText && (
        <div className="bg-[#111111] dark:bg-neutral-900 text-white text-xs py-2 px-4 text-center border-b border-white/10">
          {cms.announcementText}
        </div>
      )}
      <Navbar />
      <UtilityBar />
      <main className="flex-1">
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/auth" element={<AuthPage />} />
            <Route path="/freelancers" element={<FreelancersPage />} />
            <Route path="/freelancers/:filter" element={<FreelancersPage />} />
            <Route path="/profile/:uid" element={<ProfileViewPage />} />
            <Route path="/jobs" element={<JobsMarketplacePage />} />
            <Route path="/jobs/:idOrSlug" element={<JobsMarketplacePage />} />
            <Route path="/services" element={<ServicesMarketplacePage />} />
            <Route path="/services/:idOrSlug" element={<ServicesMarketplacePage />} />
            <Route path="/ai-talent" element={<AiTalentPage />} />
            <Route path="/projects/:projectId" element={<ProjectWorkspacePage />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/admin" element={<AdminDashboardPage />} />
            <Route path="/categories" element={<CategoriesPage />} />
            <Route path="/pricing" element={<PricingPage />} />
            <Route path="/how-it-works" element={<HowItWorksPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/contact" element={<ContactPage />} />
            <Route path="/blog" element={<BlogPage />} />
            <Route path="/blog/:slug" element={<BlogPage />} />
            <Route path="/support" element={<SupportPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
      </main>
      <Footer />
      <AiAssistantWidget />
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeLanguageProvider>
        <PlatformProvider>
          <AuthProvider>
            <BrowserRouter>
              <AppShell />
            </BrowserRouter>
          </AuthProvider>
        </PlatformProvider>
      </ThemeLanguageProvider>
    </ErrorBoundary>
  );
}
