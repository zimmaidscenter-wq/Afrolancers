import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { collection, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore';
import { Check, ChevronLeft, ChevronRight, Plus, Search, ShieldAlert, Sparkles, Star, X } from 'lucide-react';
import { authFetch, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { flagContactViolation, inspectContactSharing } from '../lib/contactSafety';
import { resolveCommissionRate } from '../lib/monetisation';
import { calculateEscrowFees } from '../lib/financialMath';
import { safeHttpUrl } from '../lib/urlSafety';
import { useAuth } from '../context/AuthContext';
import { usePlatform } from '../context/PlatformContext';
import { SeoHead } from '../components/SeoHead';
import { ResilientImage } from '../components/ResilientImage';
import { FileUploadButton } from '../components/FileUploadButton';
import { CheckoutModal, type CheckoutPayload } from '../components/CheckoutModal';
import type { ServiceListing, ServicePackage } from '../types/marketplace';

const PAGE_SIZE = 9;

export const ServicesMarketplacePage: React.FC = () => {
  const { idOrSlug } = useParams<{ idOrSlug?: string }>();
  const [searchParams] = useSearchParams();
  const { firebaseUser, userAccount, isAdmin } = useAuth();
  const { categories, monetisation, cms, formatMoney } = usePlatform();
  const navigate = useNavigate();

  const [services, setServices] = useState<ServiceListing[]>([]);
  const [selectedService, setSelectedService] = useState<ServiceListing | null>(null);
  const [selectedTier, setSelectedTier] = useState<'Basic' | 'Standard' | 'Premium'>('Standard');
  const [requirements, setRequirements] = useState('');
  const [checkoutPayload, setCheckoutPayload] = useState<CheckoutPayload | null>(null);
  const [serviceNotice, setServiceNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [creatingService, setCreatingService] = useState(false);
  const [orderingService, setOrderingService] = useState(false);
  const [aiPricingBusy, setAiPricingBusy] = useState(false);

  const [search, setSearch] = useState(searchParams.get('q') || '');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [page, setPage] = useState(1);
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Create Service Form
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState(categories[0]?.name || 'Graphic Design & Branding');
  const [subcategory, setSubcategory] = useState('');
  const [description, setDescription] = useState('');
  const [basicPrice, setBasicPrice] = useState(60);
  const [stdPrice, setStdPrice] = useState(140);
  const [premPrice, setPremPrice] = useState(280);
  const [aiPricingNote, setAiPricingNote] = useState('');
  const [serviceImageUrl, setServiceImageUrl] = useState('');
  const [safetyMsg, setSafetyMsg] = useState('');

  const selectedServiceCatObj = categories.find((c) => c.name === category);
  const serviceSubcategoryOptions = selectedServiceCatObj?.subcategories || [];

  useEffect(() => {
    if (serviceSubcategoryOptions.length > 0 && !serviceSubcategoryOptions.includes(subcategory)) {
      setSubcategory(serviceSubcategoryOptions[0]);
    } else if (serviceSubcategoryOptions.length === 0) {
      setSubcategory('');
    }
  }, [category, serviceSubcategoryOptions, subcategory]);

  const loadServices = async () => {
    setLoading(true);
    try {
      const snap = await getDocs(query(collection(db, 'services'), where('status', '==', 'published'), limit(60)));
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as ServiceListing));
      setServices(list);
      if (idOrSlug) {
        const match = list.find((s) => s.id === idOrSlug || s.slug === idOrSlug);
        if (match) setSelectedService(match);
        else {
          const single = await getDoc(doc(db, 'services', idOrSlug));
          if (single.exists()) setSelectedService({ id: single.id, ...single.data() } as ServiceListing);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadServices();
  }, [idOrSlug]);

  const filtered = useMemo(() => {
    return services
      .filter((s) => {
        if (categoryFilter && s.category !== categoryFilter) return false;
        if (search.trim()) {
          const q = search.toLowerCase();
          const hay = [s.title, s.description, s.category, ...(s.tags || [])].join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          (Number(Boolean(b.sponsored)) * 2 + Number(Boolean(b.featured))) -
          (Number(Boolean(a.sponsored)) * 2 + Number(Boolean(a.featured))),
      );
  }, [services, categoryFilter, search]);

  useEffect(() => {
    setPage(1);
  }, [categoryFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pagedServices = useMemo(
    () => filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filtered, page],
  );

  const handleAiPricing = async () => {
    setAiPricingBusy(true);
    setAiPricingNote('');
    try {
      const resp = await authFetch('/api/ai/pricing-assistant', {
        method: 'POST',
        body: JSON.stringify({ serviceTitle: title || 'Digital Service', category, currency: 'USD' }),
      });
      const json = await resp.json();
      if (resp.ok) {
        if (json.basicPrice) setBasicPrice(json.basicPrice);
        if (json.standardPrice) setStdPrice(json.standardPrice);
        if (json.premiumPrice) setPremPrice(json.premiumPrice);
        setAiPricingNote(json.rationale || '');
      } else {
        setAiPricingNote(json.error || 'AI pricing assistant unavailable.');
      }
    } catch {
      setAiPricingNote('Could not reach AI pricing assistant.');
    } finally {
      setAiPricingBusy(false);
    }
  };

  const handleCreateService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingService) return;
    if (!firebaseUser) {
      navigate('/auth');
      return;
    }
    if (userAccount && userAccount.accountType !== 'freelancer' && !isAdmin) {
      setSafetyMsg('Creating Service Gigs is reserved for Freelancer accounts.');
      return;
    }
    if (title.trim().length < 4 || description.trim().length < 10) {
      setSafetyMsg('Please provide a title (min 4 chars) and description (min 10 chars).');
      return;
    }
    const safety = inspectContactSharing(`${title}\n${description}`);
    if (safety.flagged) {
      setSafetyMsg(safety.warningMessage);
      await flagContactViolation({
        userId: firebaseUser.uid,
        source: 'service listing form',
        inspection: safety,
      });
      return;
    }
    setSafetyMsg('');
    setCreatingService(true);
    const id = `svc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const packages: ServicePackage[] = [
      { tier: 'Basic', price: Number(basicPrice), description: 'Starter deliverable package', deliveryDays: 5, revisions: 2, features: ['Core deliverable', 'Source files'] },
      { tier: 'Standard', price: Number(stdPrice), description: 'Complete production package', deliveryDays: 7, revisions: 4, features: ['Core deliverable', 'Source files', 'Commercial usage rights'] },
      { tier: 'Premium', price: Number(premPrice), description: 'Priority end-to-end suite', deliveryDays: 10, revisions: 6, features: ['Full scope delivery', 'Priority turnaround', '30-day post-delivery support'] },
    ];
    try {
      await setDoc(doc(db, 'services', id), {
        sellerId: firebaseUser.uid,
        sellerName: userAccount?.fullName || firebaseUser.displayName || 'Freelancer',
        title: title.trim(),
        slug: title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 80) || id,
        category,
        description: description.trim(),
        imageUrl:
          safeHttpUrl(serviceImageUrl) ||
          (category.includes('Design')
            ? '/src/assets/images/service_brand_design_1797289272302.jpg'
            : '/src/assets/images/service_web_engineering_1797289272296.jpg'),
        skills: subcategory ? [category, subcategory] : [category],
        tags: subcategory ? [category, subcategory] : [category],
        startingPrice: Number(basicPrice),
        currency: 'USD',
        deliveryDays: 5,
        revisions: 2,
        packages,
        faqs: [],
        featured: false,
        ratingAvg: 0,
        orderCount: 0,
        status: 'published',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setShowCreateModal(false);
      setTitle('');
      setDescription('');
      setServiceImageUrl('');
      setServiceNotice('Service package published!');
      await loadServices();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `services/${id}`);
    } finally {
      setCreatingService(false);
    }
  };

  const handleOrderService = async () => {
    if (orderingService) return;
    if (!firebaseUser || !selectedService) {
      navigate('/auth');
      return;
    }
    if (selectedService.sellerId === firebaseUser.uid) {
      setSafetyMsg('You cannot purchase your own service package.');
      return;
    }
    const safety = inspectContactSharing(requirements);
    if (safety.flagged) {
      setSafetyMsg(safety.warningMessage);
      await flagContactViolation({
        userId: firebaseUser.uid,
        source: `service order brief (${selectedService.title})`,
        inspection: safety,
      });
      return;
    }
    setSafetyMsg('');
    setOrderingService(true);
    const pkg =
      selectedService.packages?.find((p) => p.tier === selectedTier) ||
      ({ tier: selectedTier, price: selectedService.startingPrice, deliveryDays: selectedService.deliveryDays } as ServicePackage);

    const orderId = `ord_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    // Resolve seller's country from publicProfiles rather than substituting the buyer's country
    let sellerCountry: string | undefined;
    try {
      const sellerSnap = await getDoc(doc(db, 'publicProfiles', selectedService.sellerId));
      if (sellerSnap.exists()) {
        sellerCountry = (sellerSnap.data() as { country?: string }).country || undefined;
      }
    } catch {
      sellerCountry = undefined;
    }
    const rate = resolveCommissionRate({
      monetisation,
      category: selectedService.category,
      country: sellerCountry,
    });
    const feeBreakdown = calculateEscrowFees({
      subtotal: pkg.price,
      freelancerCommissionPct: rate.pct,
      clientFeePct: monetisation.clientServiceFeePct,
      minCommission: monetisation.minCommission,
      maxCommission: monetisation.maxCommission,
    });
    try {
      await setDoc(doc(db, 'serviceOrders', orderId), {
        serviceId: selectedService.id,
        serviceTitle: selectedService.title,
        packageTier: selectedTier,
        sellerId: selectedService.sellerId,
        sellerName: selectedService.sellerName,
        buyerId: firebaseUser.uid,
        buyerName: userAccount?.fullName || firebaseUser.displayName || 'Buyer',
        amount: feeBreakdown.totalPayable,
        platformFee: feeBreakdown.totalPlatformFee,
        netSellerAmount: feeBreakdown.netFreelancerPayout,
        currency: selectedService.currency || 'USD',
        requirements: requirements.trim().slice(0, 2500),
        paymentStatus: 'pending_payment',
        status: 'awaiting_payment',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setCheckoutPayload({
        type: 'service_order',
        referenceId: orderId,
        title: `${selectedService.title} (${selectedTier})`,
        subtotal: pkg.price,
        currency: selectedService.currency || 'USD',
        counterpartyId: selectedService.sellerId,
        category: selectedService.category,
        country: sellerCountry,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `serviceOrders/${orderId}`);
    } finally {
      setOrderingService(false);
    }
  };

  const pageCms = cms.pages?.services;

  return (
    <div className="bg-[#F5F5F5] dark:bg-neutral-950 min-h-screen py-10 transition-colors">
      <SeoHead
        title={pageCms?.seoTitle || 'Explore Freelance Services & Packages'}
        description={
          pageCms?.seoDescription ||
          'Compare Basic, Standard, and Premium digital service packages from African and global specialists on Afro-Lancers.com.'
        }
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-[var(--brand-accent)]">{pageCms?.kicker || 'Services Marketplace'}</p>
            <h1 className="font-display text-3xl font-bold text-[#111111] dark:text-white">
              {pageCms?.title || 'Ready-Made Digital Services'}
            </h1>
            {pageCms?.subtitle && (
              <p className="text-sm text-neutral-600 dark:text-neutral-300 max-w-2xl">{pageCms.subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              if (!firebaseUser) {
                navigate('/auth');
                return;
              }
              if (userAccount && userAccount.accountType !== 'freelancer' && !isAdmin) {
                setServiceNotice('Creating Service Gigs is reserved for Freelancer accounts.');
                return;
              }
              setServiceNotice('');
              setShowCreateModal(true);
            }}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#111111] dark:bg-white hover:bg-[#202020] dark:hover:bg-neutral-200 text-white dark:text-[#111111] text-sm font-semibold rounded-xl self-start shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{pageCms?.ctaLabel || 'Create Service Gig'}</span>
          </button>
        </div>

        {serviceNotice && (
          <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs font-medium text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-3">
            <span>{serviceNotice}</span>
            <button type="button" onClick={() => setServiceNotice('')} className="underline shrink-0">
              Dismiss
            </button>
          </div>
        )}

        {/* Search & Filter */}
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2 relative">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search logo design, React MVP, accounting, video..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white"
          >
            <option value="">All Categories</option>
            {categories.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
          </select>
        </div>

        {selectedService ? (
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 sm:p-8 space-y-6">
            <button type="button" onClick={() => setSelectedService(null)} className="text-xs font-semibold text-[var(--brand-accent)] hover:underline">
              &larr; Back to all services
            </button>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              <div className="lg:col-span-7 space-y-4">
                <div className="aspect-[16/9] rounded-xl overflow-hidden bg-[#F5F5F5] dark:bg-neutral-800">
                  <ResilientImage src={selectedService.imageUrl || '/src/assets/images/service_brand_design_1797289272302.jpg'} alt={selectedService.title} />
                </div>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  {selectedService.category} &middot; Offered by {selectedService.sellerName}
                  {(selectedService.sponsored || selectedService.featured) && (
                    <span className="ml-2 text-[var(--brand-accent)] font-bold">Sponsored Listing</span>
                  )}
                </p>
                <h2 className="font-display text-2xl font-bold text-[#111111] dark:text-white">{selectedService.title}</h2>
                <p className="text-sm text-neutral-700 dark:text-neutral-300 leading-relaxed whitespace-pre-line">{selectedService.description}</p>
                {firebaseUser && selectedService.sellerId === firebaseUser.uid && !selectedService.sponsored && (
                  <button
                    type="button"
                    onClick={() =>
                      setCheckoutPayload({
                        type: 'featured_listing',
                        referenceId: selectedService.id,
                        title: `Sponsor Service: ${selectedService.title}`,
                        subtotal: monetisation.sponsoredServicePrice,
                        currency: 'USD',
                        metaNote: 'Promotes your service gig to the top of Services Marketplace.',
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#111111] dark:bg-white text-white dark:text-[#111111] text-xs font-semibold rounded-xl"
                  >
                    <Star className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                    <span>Sponsor This Listing ({formatMoney(monetisation.sponsoredServicePrice, 'USD')})</span>
                  </button>
                )}
              </div>

              <div className="lg:col-span-5 space-y-4 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 bg-[#F5F5F5] dark:bg-neutral-950">
                <div className="grid grid-cols-3 gap-1 p-1 bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-800">
                  {(['Basic', 'Standard', 'Premium'] as const).map((tier) => (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => setSelectedTier(tier)}
                      className={`py-2 text-xs font-semibold rounded-lg transition-colors ${
                        selectedTier === tier ? 'bg-[#111111] dark:bg-white text-white dark:text-[#111111]' : 'text-neutral-600 dark:text-neutral-300'
                      }`}
                    >
                      {tier}
                    </button>
                  ))}
                </div>

                {(() => {
                  const pkg = selectedService.packages?.find((p) => p.tier === selectedTier) || {
                    tier: selectedTier,
                    price: selectedService.startingPrice,
                    description: 'Standard package deliverable',
                    deliveryDays: selectedService.deliveryDays,
                    revisions: selectedService.revisions || 2,
                    features: ['Complete deliverable', 'Direct messaging'],
                  };
                  return (
                    <div className="space-y-3 bg-white dark:bg-neutral-900 p-4 rounded-xl border border-neutral-200 dark:border-neutral-800">
                      <div className="flex items-baseline justify-between">
                        <span className="font-bold text-sm text-[#111111] dark:text-white">{pkg.tier} Package</span>
                        <span className="font-mono text-2xl font-bold text-[#111111] dark:text-white tabular-nums">
                          {formatMoney(pkg.price, selectedService.currency)}
                        </span>
                      </div>
                      <p className="text-xs text-neutral-600 dark:text-neutral-300">{pkg.description}</p>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400 font-mono">
                        {pkg.deliveryDays} days delivery &middot; {pkg.revisions} revisions
                      </p>
                      <ul className="space-y-1.5 pt-2">
                        {pkg.features.map((f) => (
                          <li key={f} className="text-xs text-neutral-700 dark:text-neutral-200 flex items-center gap-1.5">
                            <Check className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
                            <span>{f}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })()}

                <textarea
                  rows={3}
                  value={requirements}
                  onChange={(e) => setRequirements(e.target.value)}
                  placeholder="Share brief project requirements for the seller..."
                  className="w-full p-3 text-xs bg-white dark:bg-neutral-900 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-xl"
                />

                {(() => {
                  const reqWarn = inspectContactSharing(requirements);
                  const msg = reqWarn.flagged ? reqWarn.warningMessage : safetyMsg;
                  if (!msg) return null;
                  return (
                    <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[var(--brand-accent)]" />
                      <span>{msg}</span>
                    </div>
                  );
                })()}

                <button
                  type="button"
                  disabled={orderingService}
                  onClick={handleOrderService}
                  className="w-full py-3 bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-white text-sm font-semibold rounded-xl transition-colors disabled:opacity-50"
                >
                  {orderingService ? 'Preparing Order...' : `Order ${selectedTier} Package`}
                </button>
              </div>
            </div>
          </div>
        ) : loading ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[1, 2, 3].map((i) => <div key={i} className="h-64 bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-200 dark:border-neutral-800 animate-pulse" />)}
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-12 text-center space-y-3">
            <h2 className="font-display text-lg font-bold text-[#111111] dark:text-white">No service listings found</h2>
            <p className="text-sm text-neutral-600 dark:text-neutral-300">Create a service gig with Basic, Standard, and Premium packages to start receiving orders.</p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {pagedServices.map((svc) => (
                <button
                  key={svc.id}
                  type="button"
                  onClick={() => setSelectedService(svc)}
                  className="text-left bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 hover:border-[#111111] dark:hover:border-white rounded-2xl overflow-hidden transition-colors flex flex-col"
                >
                  <div className="aspect-[4/3] w-full bg-[#F5F5F5] dark:bg-neutral-800">
                    <ResilientImage src={svc.imageUrl || '/src/assets/images/service_web_engineering_1797289272296.jpg'} alt={svc.title} />
                  </div>
                  <div className="p-5 flex-1 flex flex-col justify-between w-full">
                    <div>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400 flex items-center justify-between gap-2">
                        <span>{svc.category} &middot; {svc.sellerName}</span>
                        {(svc.sponsored || svc.featured) && (
                          <span className="text-[10px] font-bold text-[var(--brand-accent)]">Sponsored</span>
                        )}
                      </p>
                      <h2 className="font-display text-base font-bold text-[#111111] dark:text-white mt-1">{svc.title}</h2>
                    </div>
                    <div className="mt-4 pt-3 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between text-xs w-full">
                      <span className="font-mono font-bold text-[#111111] dark:text-white tabular-nums">
                        From {formatMoney(svc.startingPrice, svc.currency)}
                      </span>
                      <span className="text-neutral-500 dark:text-neutral-400">{svc.deliveryDays}d delivery</span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
            {totalPages > 1 && (
              <div className="flex items-center justify-between pt-2 text-xs">
                <span className="text-neutral-500 dark:text-neutral-400 font-mono">
                  Page {page} of {totalPages} ({filtered.length} services)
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

      {/* Create Service Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={handleCreateService} className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl max-w-xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800 pb-3">
              <h2 className="font-display text-xl font-bold text-[#111111] dark:text-white">Publish a Service Package</h2>
              <button type="button" onClick={() => setShowCreateModal(false)} className="text-[#111111] dark:text-white"><X className="w-5 h-5" /></button>
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Service Title *</label>
              <input type="text" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="I will design a modern brand identity and logo suite" className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Category</label>
                <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full px-3 py-2 text-sm border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white">
                  {categories.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Subcategory / Specialty</label>
                <select value={subcategory} onChange={(e) => setSubcategory(e.target.value)} className="w-full px-3 py-2 text-sm border border-neutral-200 dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-950 text-[#111111] dark:text-white">
                  {serviceSubcategoryOptions.length === 0 ? (
                    <option value="">General</option>
                  ) : (
                    serviceSubcategoryOptions.map((sub) => <option key={sub} value={sub}>{sub}</option>)
                  )}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Description *</label>
              <textarea rows={4} required value={description} onChange={(e) => setDescription(e.target.value)} className="w-full p-3 text-sm bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg" />
            </div>
            <div className="p-3 rounded-xl bg-[#F5F5F5] dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <label className="block text-xs font-semibold text-[#111111] dark:text-white">
                    Cover Image (Optional)
                  </label>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    Upload a custom gig banner (JPG, PNG, WEBP up to 5 MB).
                  </p>
                </div>
                <FileUploadButton
                  kind="service"
                  label="Upload Cover"
                  onUploaded={(res) => {
                    setServiceImageUrl(res.downloadUrl);
                    setSafetyMsg('');
                  }}
                  onError={(msg) => setSafetyMsg(msg)}
                />
              </div>
              {safeHttpUrl(serviceImageUrl) && (
                <div className="flex items-center gap-3 pt-1">
                  <ResilientImage
                    src={serviceImageUrl}
                    alt="Service cover preview"
                    className="w-20 h-14 rounded-lg object-cover border border-neutral-200 dark:border-neutral-700"
                  />
                  <button
                    type="button"
                    onClick={() => setServiceImageUrl('')}
                    className="text-xs font-semibold text-neutral-500 hover:text-[var(--brand-accent)]"
                  >
                    Remove image
                  </button>
                </div>
              )}
            </div>
            <div className="flex items-center justify-between pt-2">
              <span className="text-xs font-semibold text-[#111111] dark:text-white">3-Tier Package Pricing (USD)</span>
              <button type="button" disabled={aiPricingBusy} onClick={handleAiPricing} className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-accent)] disabled:opacity-50">
                <Sparkles className="w-3.5 h-3.5" />
                <span>{aiPricingBusy ? 'Estimating...' : 'AI Pricing Assistant'}</span>
              </button>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-neutral-600 dark:text-neutral-400 mb-1">Basic</label>
                <input type="number" min="5" value={basicPrice} onChange={(e) => setBasicPrice(Number(e.target.value))} className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs text-neutral-600 dark:text-neutral-400 mb-1">Standard</label>
                <input type="number" min="10" value={stdPrice} onChange={(e) => setStdPrice(Number(e.target.value))} className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs text-neutral-600 dark:text-neutral-400 mb-1">Premium</label>
                <input type="number" min="15" value={premPrice} onChange={(e) => setPremPrice(Number(e.target.value))} className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-neutral-950 text-[#111111] dark:text-white border border-neutral-200 dark:border-neutral-700 rounded-lg" />
              </div>
            </div>
            {aiPricingNote && <p className="text-xs text-neutral-600 dark:text-neutral-400">{aiPricingNote}</p>}
            {(() => {
              const svcWarn = inspectContactSharing(`${title}\n${description}`);
              const msg = svcWarn.flagged ? svcWarn.warningMessage : safetyMsg;
              if (!msg) return null;
              return (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[var(--brand-accent)]" />
                  <span>{msg}</span>
                </div>
              );
            })()}
            <button type="submit" disabled={creatingService} className="w-full py-3 bg-[var(--brand-accent)] hover:bg-[var(--brand-accent-hover)] text-white text-sm font-semibold rounded-xl disabled:opacity-50">
              {creatingService ? 'Publishing Service...' : 'Publish Service'}
            </button>
          </form>
        </div>
      )}

      <CheckoutModal
        open={Boolean(checkoutPayload)}
        payload={checkoutPayload}
        onClose={() => setCheckoutPayload(null)}
        onVerified={async (res) => {
          if (checkoutPayload?.type === 'service_order' && checkoutPayload.referenceId) {
            await updateDoc(doc(db, 'serviceOrders', checkoutPayload.referenceId), {
              paymentStatus: 'paid',
              status: 'in_progress',
              paymentProvider: res.provider,
              paymentReference: res.providerTxId || res.reference,
              updatedAt: serverTimestamp(),
            });
            if (selectedService?.sellerId) {
              try {
                await setDoc(doc(db, 'notifications', `notif_svc_${Date.now()}`), {
                  userId: selectedService.sellerId,
                  title: 'New Paid Service Order',
                  body: `${userAccount?.fullName || 'A buyer'} paid for "${checkoutPayload.title}". Start work in Service Orders.`,
                  type: 'order',
                  link: '/dashboard?tab=orders',
                  read: false,
                  createdAt: serverTimestamp(),
                });
              } catch {
                // Non-blocking notification
              }
            }
            setServiceNotice('Service order payment verified and moved to In Progress! Track delivery in Dashboard → Service Orders.');
            setCheckoutPayload(null);
          } else if (checkoutPayload?.type === 'featured_listing' && checkoutPayload.referenceId) {
            if (isAdmin) {
              await updateDoc(doc(db, 'services', checkoutPayload.referenceId), {
                sponsored: true,
                featured: true,
                updatedAt: serverTimestamp(),
              });
              await loadServices();
              setServiceNotice('Sponsored listing activated.');
            } else {
              setServiceNotice('Sponsored listing payment verified and queued for activation.');
            }
            setCheckoutPayload(null);
          }
        }}
      />
    </div>
  );
};
