import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { collection, doc, getDoc, getDocs, limit, query } from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  CURRENCY_SYMBOLS,
  DEFAULT_CATEGORIES,
  DEFAULT_CMS,
  DEFAULT_MONETISATION,
} from '../lib/defaultData';
import { mergeMonetisationConfig } from '../lib/monetisation';
import type { Category, CmsPageCopy, CmsPageKey, CurrencyCode, MonetisationConfig, PaymentProviderId, SiteCmsConfig } from '../types/marketplace';

interface ProviderPublicStatus {
  name: string;
  region?: string;
  coverage?: string;
  enabled: boolean;
  configured: boolean;
  mode: 'sandbox' | 'live';
  merchantApproved: boolean;
}

interface PlatformContextValue {
  categories: Category[];
  monetisation: MonetisationConfig;
  cms: SiteCmsConfig;
  selectedCurrency: CurrencyCode;
  setSelectedCurrency: (c: CurrencyCode) => void;
  supportedCurrencies: CurrencyCode[];
  exchangeRates: Record<string, number>;
  providers: Record<PaymentProviderId, ProviderPublicStatus> | null;
  convertAmount: (amount: number, fromCurrency?: string, toCurrency?: string) => number;
  formatMoney: (amount: number, sourceCurrency?: string) => string;
  reloadPlatformData: () => Promise<void>;
}

const PlatformContext = createContext<PlatformContextValue | null>(null);

const FALLBACK_RATES: Record<string, number> = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  ZAR: 18.15,
  NGN: 1580,
  KES: 129.5,
  GHS: 15.6,
  BWP: 13.65,
  ZMW: 26.8,
  EGP: 49.2,
  CAD: 1.39,
  BRL: 5.75,
  MXN: 20.1,
  AUD: 1.54,
  NZD: 1.69,
  INR: 84.5,
  SGD: 1.34,
  HKD: 7.78,
  JPY: 154.0,
  IDR: 15850,
  PHP: 58.6,
};

export const PlatformProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [categories, setCategories] = useState<Category[]>(
    DEFAULT_CATEGORIES.map((c, idx) => ({ id: c.slug, active: true, ...c, sortOrder: idx + 1 })),
  );
  const [monetisation, setMonetisation] = useState<MonetisationConfig>(DEFAULT_MONETISATION);
  const [cms, setCms] = useState<SiteCmsConfig>(DEFAULT_CMS);
  const [selectedCurrency, setSelectedCurrency] = useState<CurrencyCode>('USD');
  const [exchangeRates, setExchangeRates] = useState<Record<string, number>>(FALLBACK_RATES);
  const [providers, setProviders] = useState<Record<PaymentProviderId, ProviderPublicStatus> | null>(null);

  const reloadPlatformData = useCallback(async () => {
    try {
      const [catSnap, monSnap, cmsSnap] = await Promise.all([
        getDocs(query(collection(db, 'categories'), limit(100))),
        getDoc(doc(db, 'platformSettings', 'monetisation')),
        getDoc(doc(db, 'platformSettings', 'siteCms')),
      ]);

      const catBySlug = new Map<string, Category>();
      DEFAULT_CATEGORIES.forEach((c, idx) => {
        catBySlug.set(c.slug, { id: c.slug, active: true, ...c, sortOrder: idx + 1 });
      });
      if (!catSnap.empty) {
        catSnap.docs.forEach((d) => {
          const loaded = { id: d.id, ...d.data() } as Category;
          const key = loaded.slug || d.id;
          const fallback = catBySlug.get(key);
          const mergedSubs =
            loaded.subcategories && loaded.subcategories.length > (fallback?.subcategories?.length ?? 0)
              ? loaded.subcategories
              : Array.from(new Set([...(fallback?.subcategories || []), ...(loaded.subcategories || [])]));
          catBySlug.set(key, {
            ...(fallback || {}),
            ...loaded,
            subcategories: mergedSubs,
          });
        });
      }
      const mergedCategories = Array.from(catBySlug.values())
        .filter((c) => c.active !== false)
        .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999));
      if (mergedCategories.length > 0) setCategories(mergedCategories);

      if (monSnap.exists()) {
        const d = monSnap.data()?.data as Partial<MonetisationConfig> | undefined;
        if (d) setMonetisation(mergeMonetisationConfig(DEFAULT_MONETISATION, d));
      }

      if (cmsSnap.exists()) {
        const d = cmsSnap.data()?.data as Partial<SiteCmsConfig> | undefined;
        if (d) {
          const normalizedPhone =
            !d.supportPhone || d.supportPhone === '+263 242 000 100'
              ? DEFAULT_CMS.supportPhone
              : d.supportPhone;
          const normalizedAddress = d.officeAddress?.trim() ? d.officeAddress : DEFAULT_CMS.officeAddress;
          const normalizedHeroHeadline =
            !d.heroHeadline || d.heroHeadline.trim() === 'Find Top Talent. Get Quality Work. Grow Your Business.'
              ? DEFAULT_CMS.heroHeadline
              : d.heroHeadline;
          const normalizedHeroSubheadline =
            !d.heroSubheadline ||
            d.heroSubheadline.trim() ===
              "Connect with talented professionals, discover exciting opportunities and grow your business through Africa's premier AI-powered freelancing marketplace."
              ? DEFAULT_CMS.heroSubheadline
              : d.heroSubheadline;

          const mergedPages: Partial<Record<CmsPageKey, CmsPageCopy>> = {};
          const defaultPages = DEFAULT_CMS.pages || {};
          const incomingPages = d.pages || {};
          (Object.keys(defaultPages) as CmsPageKey[]).forEach((key) => {
            const defCopy = defaultPages[key];
            if (!defCopy) return;
            mergedPages[key] = {
              ...defCopy,
              ...(incomingPages[key] || {}),
            };
          });
          if (mergedPages.home) {
            mergedPages.home = {
              ...mergedPages.home,
              title: normalizedHeroHeadline,
              subtitle: normalizedHeroSubheadline,
            };
          }

          setCms({
            ...DEFAULT_CMS,
            ...d,
            heroHeadline: normalizedHeroHeadline,
            heroSubheadline: normalizedHeroSubheadline,
            supportPhone: normalizedPhone,
            officeAddress: normalizedAddress,
            footerTagline: d.footerTagline?.trim() ? d.footerTagline : DEFAULT_CMS.footerTagline,
            newsletterPrompt: d.newsletterPrompt?.trim() ? d.newsletterPrompt : DEFAULT_CMS.newsletterPrompt,
            legalPrivacy: d.legalPrivacy?.trim() ? d.legalPrivacy : DEFAULT_CMS.legalPrivacy,
            legalTerms: d.legalTerms?.trim() ? d.legalTerms : DEFAULT_CMS.legalTerms,
            legalEscrow: d.legalEscrow?.trim() ? d.legalEscrow : DEFAULT_CMS.legalEscrow,
            pages: mergedPages,
          });
        }
      }
    } catch (err) {
      console.warn('Using baseline platform defaults:', err);
    }

    try {
      const resp = await fetch('/api/payments/providers/public');
      if (resp.ok) {
        const json = await resp.json();
        if (json.exchangeRates?.rates) setExchangeRates(json.exchangeRates.rates);
        if (json.providers) setProviders(json.providers);
      }
    } catch {
      // Fallback rates remain active
    }
  }, []);

  useEffect(() => {
    reloadPlatformData();
  }, [reloadPlatformData]);

  const convertAmount = useCallback(
    (amount: number, fromCurrency = 'USD', toCurrency: string = selectedCurrency) => {
      const fromRate = exchangeRates[fromCurrency] || 1;
      const toRate = exchangeRates[toCurrency] || 1;
      const usdVal = amount / fromRate;
      return Number((usdVal * toRate).toFixed(2));
    },
    [exchangeRates, selectedCurrency],
  );

  const formatMoney = useCallback(
    (amount: number, sourceCurrency = 'USD') => {
      const converted = convertAmount(amount, sourceCurrency, selectedCurrency);
      const sym = CURRENCY_SYMBOLS[selectedCurrency] || `${selectedCurrency} `;
      return `${sym}${converted.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
    },
    [convertAmount, selectedCurrency],
  );

  return (
    <PlatformContext.Provider
      value={{
        categories,
        monetisation,
        cms,
        selectedCurrency,
        setSelectedCurrency,
        supportedCurrencies: [
          'USD', 'EUR', 'GBP', 'ZAR', 'NGN', 'KES', 'GHS', 'BWP', 'ZMW', 'EGP',
          'CAD', 'BRL', 'MXN', 'AUD', 'NZD', 'INR', 'SGD', 'HKD', 'JPY', 'IDR', 'PHP',
        ],
        exchangeRates,
        providers,
        convertAmount,
        formatMoney,
        reloadPlatformData,
      }}
    >
      {children}
    </PlatformContext.Provider>
  );
};

export function usePlatform() {
  const ctx = useContext(PlatformContext);
  if (!ctx) throw new Error('usePlatform must be used inside PlatformProvider');
  return ctx;
}
