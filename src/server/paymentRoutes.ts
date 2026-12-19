import crypto from 'crypto';
import { Router, type Request, type Response } from 'express';
import { requireVerifiedAuth, requireAdmin, rateLimit, type AuthRequest } from './authMiddleware.ts';
import { calculateEscrowFees, fromCents, toCents } from '../lib/financialMath.ts';

export const paymentRouter = Router();

// Supported currencies & baseline reference exchange rates relative to USD
const SUPPORTED_CURRENCIES = [
  'USD', 'EUR', 'GBP', 'ZAR', 'NGN', 'KES', 'GHS', 'BWP', 'ZMW', 'EGP',
  'CAD', 'BRL', 'MXN', 'AUD', 'NZD', 'INR', 'SGD', 'HKD', 'JPY', 'IDR', 'PHP',
] as const;
type CurrencyCode = (typeof SUPPORTED_CURRENCIES)[number];
const ZERO_DECIMAL_CURRENCIES = new Set(['JPY', 'KRW', 'VND', 'CLP', 'UGX', 'RWF', 'XOF', 'XAF']);

let fxRatesCache: {
  base: 'USD';
  rates: Record<string, number>;
  updatedAt: string;
  source: 'live' | 'fallback';
} = {
  base: 'USD',
  rates: {
    USD: 1.0,
    EUR: 0.92,
    GBP: 0.79,
    ZAR: 18.15,
    NGN: 1580.0,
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
    IDR: 15850.0,
    PHP: 58.6,
  },
  updatedAt: new Date().toISOString(),
  source: 'fallback',
};

async function refreshExchangeRatesIfStale() {
  const ageMs = Date.now() - new Date(fxRatesCache.updatedAt).getTime();
  if (fxRatesCache.source === 'live' && ageMs < 6 * 60 * 60 * 1000) {
    return fxRatesCache;
  }
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    const resp = await fetch('https://open.er-api.com/v6/latest/USD', { signal: controller.signal });
    clearTimeout(timeout);
    if (resp.ok) {
      const json = (await resp.json()) as { rates?: Record<string, number> };
      if (json.rates) {
        const nextRates: Record<string, number> = { USD: 1.0 };
        for (const code of SUPPORTED_CURRENCIES) {
          if (typeof json.rates[code] === 'number') {
            nextRates[code] = json.rates[code];
          } else {
            nextRates[code] = fxRatesCache.rates[code];
          }
        }
        fxRatesCache = {
          base: 'USD',
          rates: nextRates,
          updatedAt: new Date().toISOString(),
          source: 'live',
        };
      }
    }
  } catch {
    // Keep existing rates on transient network error
  }
  return fxRatesCache;
}

// Server-side encrypted credential vault (AES-256-GCM)
const vaultKey = crypto.randomBytes(32);

function sealSecret(plaintext: string): string {
  if (!plaintext) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', vaultKey, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

function unsealSecret(sealed: string): string {
  if (!sealed) return '';
  const parts = sealed.split(':');
  if (parts.length !== 3) return '';
  const [ivHex, tagHex, encHex] = parts;
  const decipher = crypto.createDecipheriv('aes-256-gcm', vaultKey, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const dec = Buffer.concat([decipher.update(Buffer.from(encHex, 'hex')), decipher.final()]);
  return dec.toString('utf8');
}

type ProviderId =
  | 'paynow'
  | 'paypal'
  | 'stripe'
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

const VALID_PROVIDERS: ProviderId[] = [
  'stripe',
  'paypal',
  'paynow',
  'paystack',
  'flutterwave',
  'dpo',
  'adyen',
  'dlocal',
  'razorpay',
  'xendit',
  'airwallex',
  'pesapal',
  'pesepay',
];

const PROVIDER_META: Record<ProviderId, { name: string; region: string; coverage: string }> = {
  stripe: {
    name: 'Stripe',
    region: 'Global',
    coverage: 'Europe, North America, Australia/NZ, Asia (Cards, SEPA, iDEAL, ACH, Alipay, WeChat)',
  },
  paypal: {
    name: 'PayPal',
    region: 'Global',
    coverage: '200+ markets (Americas, Europe, Australia, Asia, Africa)',
  },
  paynow: {
    name: 'Paynow',
    region: 'Africa',
    coverage: 'Zimbabwe (EcoCash, OneMoney, InnBucks, Zimswitch, USD Cards)',
  },
  paystack: {
    name: 'Paystack',
    region: 'Africa',
    coverage: 'Nigeria, Ghana, South Africa, Kenya, Côte d’Ivoire',
  },
  flutterwave: {
    name: 'Flutterwave',
    region: 'Africa',
    coverage: '30+ African countries (Mobile Money, Bank Transfers, Cards)',
  },
  dpo: {
    name: 'DPO Pay',
    region: 'Africa',
    coverage: 'Southern, East & Central Africa (ZW, ZM, BW, NA, MW, TZ, KE, UG, RW)',
  },
  adyen: {
    name: 'Adyen',
    region: 'Europe & Global',
    coverage: 'All EU/EEA, UK, North America, Australia/NZ, APAC & LATAM',
  },
  dlocal: {
    name: 'dLocal',
    region: 'Americas & Emerging',
    coverage: 'Brazil (Pix), Mexico (OXXO), Colombia, Argentina, Chile, Africa & Emerging Asia',
  },
  razorpay: {
    name: 'Razorpay',
    region: 'Asia',
    coverage: 'India & South Asia (UPI, NetBanking, RuPay, Cards, Wallets)',
  },
  xendit: {
    name: 'Xendit',
    region: 'Asia',
    coverage: 'Southeast Asia (Indonesia, Philippines, Thailand, Malaysia, Vietnam)',
  },
  airwallex: {
    name: 'Airwallex',
    region: 'Australia & Global',
    coverage: 'Australia, NZ, Singapore, HK, Japan, UK, EU & North America',
  },
  pesapal: {
    name: 'Pesapal',
    region: 'Africa',
    coverage: 'East & Southern Africa (KE, UG, TZ, RW, MW, ZM, ZW — Cards & Mobile Money)',
  },
  pesepay: {
    name: 'Pesepay',
    region: 'Africa',
    coverage: 'Zimbabwe (EcoCash, OneMoney, InnBucks, Zimswitch, USD Cards)',
  },
};

interface ProviderConfig {
  enabled: boolean;
  mode: 'sandbox' | 'live';
  merchantApproved: boolean;
  lastTestedAt: string | null;
  connectionStatus: 'unconfigured' | 'configured' | 'verified' | 'error';
  lastError: string | null;
  // Encrypted or non-secret fields
  paynowIntegrationId?: string;
  paynowIntegrationKeyEnc?: string;
  paynowResultUrl?: string;
  paynowReturnUrl?: string;
  paynowMerchantEmail?: string;
  paypalClientId?: string;
  paypalClientSecretEnc?: string;
  paypalWebhookId?: string;
  stripePublishableKey?: string;
  stripeSecretKeyEnc?: string;
  stripeWebhookSecretEnc?: string;
  paystackPublicKey?: string;
  paystackSecretKeyEnc?: string;
  flutterwavePublicKey?: string;
  flutterwaveSecretKeyEnc?: string;
  flutterwaveSecretHashEnc?: string;
  dpoCompanyTokenEnc?: string;
  dpoServiceType?: string;
  dpoWebhookSecretEnc?: string;
  adyenApiKeyEnc?: string;
  adyenMerchantAccount?: string;
  adyenHmacKeyEnc?: string;
  adyenLiveUrlPrefix?: string;
  dlocalXLogin?: string;
  dlocalXTransKeyEnc?: string;
  dlocalSecretKeyEnc?: string;
  razorpayKeyId?: string;
  razorpayKeySecretEnc?: string;
  razorpayWebhookSecretEnc?: string;
  xenditSecretKeyEnc?: string;
  xenditCallbackTokenEnc?: string;
  airwallexClientId?: string;
  airwallexApiKeyEnc?: string;
  airwallexWebhookSecretEnc?: string;
  pesapalConsumerKey?: string;
  pesapalConsumerSecretEnc?: string;
  pesapalIpnId?: string;
  pesapalWebhookSecretEnc?: string;
  pesepayIntegrationKeyEnc?: string;
  pesepayEncryptionKeyEnc?: string;
  pesepayWebhookSecretEnc?: string;
}

const providerConfigs: Record<ProviderId, ProviderConfig> = {
  paynow: {
    enabled: Boolean(process.env.PAYNOW_INTEGRATION_ID && process.env.PAYNOW_INTEGRATION_KEY),
    mode: 'sandbox',
    merchantApproved: false,
    lastTestedAt: null,
    connectionStatus:
      process.env.PAYNOW_INTEGRATION_ID && process.env.PAYNOW_INTEGRATION_KEY
        ? 'configured'
        : 'unconfigured',
    lastError: null,
    paynowIntegrationId: process.env.PAYNOW_INTEGRATION_ID || '',
    paynowIntegrationKeyEnc: process.env.PAYNOW_INTEGRATION_KEY
      ? sealSecret(process.env.PAYNOW_INTEGRATION_KEY)
      : '',
    paynowResultUrl: `${process.env.APP_URL || ''}/api/payments/webhooks/paynow`,
    paynowReturnUrl: `${process.env.APP_URL || ''}/dashboard?payment=return`,
    paynowMerchantEmail: (process.env.PAYNOW_MERCHANT_EMAIL || '').trim(),
  },
  paypal: {
    enabled: Boolean(process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_CLIENT_SECRET),
    mode: 'sandbox',
    merchantApproved: false,
    lastTestedAt: null,
    connectionStatus:
      process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_CLIENT_SECRET
        ? 'configured'
        : 'unconfigured',
    lastError: null,
    paypalClientId: process.env.PAYPAL_CLIENT_ID || '',
    paypalClientSecretEnc: process.env.PAYPAL_CLIENT_SECRET
      ? sealSecret(process.env.PAYPAL_CLIENT_SECRET)
      : '',
    paypalWebhookId: process.env.PAYPAL_WEBHOOK_ID || '',
  },
  stripe: {
    enabled: Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_PUBLISHABLE_KEY),
    mode: 'sandbox',
    merchantApproved: false,
    lastTestedAt: null,
    connectionStatus:
      process.env.STRIPE_SECRET_KEY && process.env.STRIPE_PUBLISHABLE_KEY
        ? 'configured'
        : 'unconfigured',
    lastError: null,
    stripePublishableKey: process.env.STRIPE_PUBLISHABLE_KEY || '',
    stripeSecretKeyEnc: process.env.STRIPE_SECRET_KEY
      ? sealSecret(process.env.STRIPE_SECRET_KEY)
      : '',
    stripeWebhookSecretEnc: process.env.STRIPE_WEBHOOK_SECRET
      ? sealSecret(process.env.STRIPE_WEBHOOK_SECRET)
      : '',
  },
  paystack: {
    enabled: Boolean(process.env.PAYSTACK_SECRET_KEY && process.env.PAYSTACK_PUBLIC_KEY),
    mode: 'sandbox',
    merchantApproved: false,
    lastTestedAt: null,
    connectionStatus:
      process.env.PAYSTACK_SECRET_KEY && process.env.PAYSTACK_PUBLIC_KEY
        ? 'configured'
        : 'unconfigured',
    lastError: null,
    paystackPublicKey: process.env.PAYSTACK_PUBLIC_KEY || '',
    paystackSecretKeyEnc: process.env.PAYSTACK_SECRET_KEY
      ? sealSecret(process.env.PAYSTACK_SECRET_KEY)
      : '',
  },
  flutterwave: {
    enabled: Boolean(process.env.FLUTTERWAVE_SECRET_KEY && process.env.FLUTTERWAVE_PUBLIC_KEY),
    mode: 'sandbox',
    merchantApproved: false,
    lastTestedAt: null,
    connectionStatus:
      process.env.FLUTTERWAVE_SECRET_KEY && process.env.FLUTTERWAVE_PUBLIC_KEY
        ? 'configured'
        : 'unconfigured',
    lastError: null,
    flutterwavePublicKey: process.env.FLUTTERWAVE_PUBLIC_KEY || '',
    flutterwaveSecretKeyEnc: process.env.FLUTTERWAVE_SECRET_KEY
      ? sealSecret(process.env.FLUTTERWAVE_SECRET_KEY)
      : '',
    flutterwaveSecretHashEnc: process.env.FLUTTERWAVE_SECRET_HASH
      ? sealSecret(process.env.FLUTTERWAVE_SECRET_HASH)
      : '',
  },
  dpo: {
    enabled: Boolean(process.env.DPO_COMPANY_TOKEN && process.env.DPO_SERVICE_TYPE),
    mode: 'sandbox',
    merchantApproved: false,
    lastTestedAt: null,
    connectionStatus:
      process.env.DPO_COMPANY_TOKEN && process.env.DPO_SERVICE_TYPE
        ? 'configured'
        : 'unconfigured',
    lastError: null,
    dpoCompanyTokenEnc: process.env.DPO_COMPANY_TOKEN ? sealSecret(process.env.DPO_COMPANY_TOKEN) : '',
    dpoServiceType: process.env.DPO_SERVICE_TYPE || '',
    dpoWebhookSecretEnc: process.env.DPO_WEBHOOK_SECRET ? sealSecret(process.env.DPO_WEBHOOK_SECRET) : '',
  },
  adyen: {
    enabled: Boolean(process.env.ADYEN_API_KEY && process.env.ADYEN_MERCHANT_ACCOUNT),
    mode: 'sandbox',
    merchantApproved: false,
    lastTestedAt: null,
    connectionStatus:
      process.env.ADYEN_API_KEY && process.env.ADYEN_MERCHANT_ACCOUNT
        ? 'configured'
        : 'unconfigured',
    lastError: null,
    adyenApiKeyEnc: process.env.ADYEN_API_KEY ? sealSecret(process.env.ADYEN_API_KEY) : '',
    adyenMerchantAccount: process.env.ADYEN_MERCHANT_ACCOUNT || '',
    adyenHmacKeyEnc: process.env.ADYEN_HMAC_KEY ? sealSecret(process.env.ADYEN_HMAC_KEY) : '',
    adyenLiveUrlPrefix: (process.env.ADYEN_LIVE_URL_PREFIX || '').trim(),
  },
  dlocal: {
    enabled: Boolean(process.env.DLOCAL_X_LOGIN && process.env.DLOCAL_X_TRANS_KEY && process.env.DLOCAL_SECRET_KEY),
    mode: 'sandbox',
    merchantApproved: false,
    lastTestedAt: null,
    connectionStatus:
      process.env.DLOCAL_X_LOGIN && process.env.DLOCAL_X_TRANS_KEY && process.env.DLOCAL_SECRET_KEY
        ? 'configured'
        : 'unconfigured',
    lastError: null,
    dlocalXLogin: process.env.DLOCAL_X_LOGIN || '',
    dlocalXTransKeyEnc: process.env.DLOCAL_X_TRANS_KEY ? sealSecret(process.env.DLOCAL_X_TRANS_KEY) : '',
    dlocalSecretKeyEnc: process.env.DLOCAL_SECRET_KEY ? sealSecret(process.env.DLOCAL_SECRET_KEY) : '',
  },
  razorpay: {
    enabled: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
    mode: 'sandbox',
    merchantApproved: false,
    lastTestedAt: null,
    connectionStatus:
      process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET
        ? 'configured'
        : 'unconfigured',
    lastError: null,
    razorpayKeyId: process.env.RAZORPAY_KEY_ID || '',
    razorpayKeySecretEnc: process.env.RAZORPAY_KEY_SECRET ? sealSecret(process.env.RAZORPAY_KEY_SECRET) : '',
    razorpayWebhookSecretEnc: process.env.RAZORPAY_WEBHOOK_SECRET
      ? sealSecret(process.env.RAZORPAY_WEBHOOK_SECRET)
      : '',
  },
  xendit: {
    enabled: Boolean(process.env.XENDIT_SECRET_KEY),
    mode: 'sandbox',
    merchantApproved: false,
    lastTestedAt: null,
    connectionStatus: process.env.XENDIT_SECRET_KEY ? 'configured' : 'unconfigured',
    lastError: null,
    xenditSecretKeyEnc: process.env.XENDIT_SECRET_KEY ? sealSecret(process.env.XENDIT_SECRET_KEY) : '',
    xenditCallbackTokenEnc: process.env.XENDIT_CALLBACK_TOKEN
      ? sealSecret(process.env.XENDIT_CALLBACK_TOKEN)
      : '',
  },
  airwallex: {
    enabled: Boolean(process.env.AIRWALLEX_CLIENT_ID && process.env.AIRWALLEX_API_KEY),
    mode: 'sandbox',
    merchantApproved: false,
    lastTestedAt: null,
    connectionStatus:
      process.env.AIRWALLEX_CLIENT_ID && process.env.AIRWALLEX_API_KEY
        ? 'configured'
        : 'unconfigured',
    lastError: null,
    airwallexClientId: process.env.AIRWALLEX_CLIENT_ID || '',
    airwallexApiKeyEnc: process.env.AIRWALLEX_API_KEY ? sealSecret(process.env.AIRWALLEX_API_KEY) : '',
    airwallexWebhookSecretEnc: process.env.AIRWALLEX_WEBHOOK_SECRET
      ? sealSecret(process.env.AIRWALLEX_WEBHOOK_SECRET)
      : '',
  },
  pesapal: {
    enabled: Boolean(process.env.PESAPAL_CONSUMER_KEY && process.env.PESAPAL_CONSUMER_SECRET),
    mode: 'sandbox',
    merchantApproved: false,
    lastTestedAt: null,
    connectionStatus:
      process.env.PESAPAL_CONSUMER_KEY && process.env.PESAPAL_CONSUMER_SECRET
        ? 'configured'
        : 'unconfigured',
    lastError: null,
    pesapalConsumerKey: (process.env.PESAPAL_CONSUMER_KEY || '').trim(),
    pesapalConsumerSecretEnc: process.env.PESAPAL_CONSUMER_SECRET
      ? sealSecret(process.env.PESAPAL_CONSUMER_SECRET.trim())
      : '',
    pesapalIpnId: (process.env.PESAPAL_IPN_ID || '').trim(),
    pesapalWebhookSecretEnc: process.env.PESAPAL_WEBHOOK_SECRET
      ? sealSecret(process.env.PESAPAL_WEBHOOK_SECRET.trim())
      : '',
  },
  pesepay: {
    enabled: Boolean(process.env.PESEPAY_INTEGRATION_KEY && process.env.PESEPAY_ENCRYPTION_KEY),
    mode: 'sandbox',
    merchantApproved: false,
    lastTestedAt: null,
    connectionStatus:
      process.env.PESEPAY_INTEGRATION_KEY && process.env.PESEPAY_ENCRYPTION_KEY
        ? 'configured'
        : 'unconfigured',
    lastError: null,
    pesepayIntegrationKeyEnc: process.env.PESEPAY_INTEGRATION_KEY
      ? sealSecret(process.env.PESEPAY_INTEGRATION_KEY.trim())
      : '',
    pesepayEncryptionKeyEnc: process.env.PESEPAY_ENCRYPTION_KEY
      ? sealSecret(process.env.PESEPAY_ENCRYPTION_KEY.trim())
      : '',
    pesepayWebhookSecretEnc: process.env.PESEPAY_WEBHOOK_SECRET
      ? sealSecret(process.env.PESEPAY_WEBHOOK_SECRET.trim())
      : '',
  },
};

// Idempotency and transaction audit trail
const idempotencyStore = new Map<
  string,
  {
    status: string;
    provider: string;
    amount: number;
    currency: string;
    checkoutUrl?: string;
    pollUrl?: string;
    reference: string;
    createdAt: string;
  }
>();
const seenWebhookEvents = new Set<string>();
const webhookReconciliationLogs: Array<{
  id: string;
  provider: string;
  eventId: string;
  status: string;
  receivedAt: string;
}> = [];

function recordIdempotency(
  key: string,
  value: {
    status: string;
    provider: string;
    amount: number;
    currency: string;
    checkoutUrl?: string;
    pollUrl?: string;
    reference: string;
    createdAt: string;
  },
) {
  if (idempotencyStore.size >= 5000) {
    const oldestKey = idempotencyStore.keys().next().value;
    if (oldestKey) idempotencyStore.delete(oldestKey);
  }
  idempotencyStore.set(key, value);
}

function resolveRequestOrigin(req: Request): string {
  const configured = (process.env.APP_URL || '').trim();
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      // Fall back to request host
    }
  }
  const host = req.get('host') || 'localhost:3000';
  return `${req.protocol}://${host}`;
}

function maskVal(val?: string): string {
  if (!val) return '';
  if (val.length <= 6) return '••••••';
  return `${val.slice(0, 4)}••••${val.slice(-4)}`;
}

function isSameOriginHttpUrl(candidate: unknown, allowedOrigin: string): candidate is string {
  if (typeof candidate !== 'string' || !candidate.trim()) return false;
  try {
    const parsedCandidate = new URL(candidate);
    const parsedOrigin = new URL(allowedOrigin);
    return (
      (parsedCandidate.protocol === 'http:' || parsedCandidate.protocol === 'https:') &&
      parsedCandidate.origin === parsedOrigin.origin
    );
  } catch {
    return false;
  }
}

function isTrustedPaynowPollUrl(candidate: unknown): candidate is string {
  if (typeof candidate !== 'string' || !candidate.trim()) return false;
  try {
    const parsed = new URL(candidate);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'www.paynow.co.zw' || parsed.hostname === 'paynow.co.zw')
    );
  } catch {
    return false;
  }
}

function verifyStripeSignature(rawBody: Buffer, sigHeader: string, webhookSecret: string): boolean {
  const parts = sigHeader.split(',').map((s) => s.trim());
  const timestampPart = parts.find((p) => p.startsWith('t='));
  const v1Parts = parts.filter((p) => p.startsWith('v1='));
  if (!timestampPart || v1Parts.length === 0) return false;
  const timestamp = timestampPart.slice(2);
  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum) || Math.abs(Date.now() / 1000 - tsNum) > 300) {
    return false;
  }
  const signedPayload = `${timestamp}.${rawBody.toString('utf8')}`;
  const expected = crypto.createHmac('sha256', webhookSecret).update(signedPayload, 'utf8').digest('hex');
  const expectedBuf = Buffer.from(expected, 'hex');
  return v1Parts.some((v1) => {
    const sigHex = v1.slice(3);
    if (sigHex.length !== expected.length) return false;
    try {
      return crypto.timingSafeEqual(Buffer.from(sigHex, 'hex'), expectedBuf);
    } catch {
      return false;
    }
  });
}

function verifyPaynowHash(body: Record<string, unknown>, integrationKey: string): boolean {
  const providedHash = typeof body.hash === 'string' ? body.hash.trim().toUpperCase() : '';
  if (!providedHash) return false;
  let concat = '';
  for (const [k, v] of Object.entries(body)) {
    if (k.toLowerCase() === 'hash') continue;
    concat += String(v ?? '');
  }
  const expected = crypto.createHash('sha512').update(concat + integrationKey).digest('hex').toUpperCase();
  if (providedHash.length !== expected.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(providedHash, 'utf8'), Buffer.from(expected, 'utf8'));
  } catch {
    return false;
  }
}

function verifyPaystackSignature(rawBody: Buffer, sigHeader: string, secretKey: string): boolean {
  const sigHex = sigHeader.trim().toLowerCase();
  if (!sigHex) return false;
  const expected = crypto.createHmac('sha512', secretKey).update(rawBody).digest('hex').toLowerCase();
  if (sigHex.length !== expected.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(sigHex, 'hex'), Buffer.from(expected, 'hex'));
  } catch {
    return false;
  }
}

function escapeXml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function timingSafeEqualUtf8(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
  } catch {
    return false;
  }
}

function timingSafeEqualHex(aHex: string, bHex: string): boolean {
  const a = aHex.trim().toLowerCase();
  const b = bHex.trim().toLowerCase();
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

function toMinorUnits(amount: number, currency: string): number {
  const cur = currency.toUpperCase();
  if (ZERO_DECIMAL_CURRENCIES.has(cur)) return Math.round(amount);
  return Math.round(amount * 100);
}

function resolveAdyenBaseUrl(mode: 'sandbox' | 'live', livePrefix?: string): string | null {
  if (mode !== 'live') return 'https://checkout-test.adyen.com/v71';
  const cleanPrefix = (livePrefix || '').trim();
  if (!/^[a-zA-Z0-9-]+$/.test(cleanPrefix)) return null;
  return `https://${cleanPrefix}-checkout-live.adyenpayments.com/checkout/v71`;
}

function escapeAdyenHmacField(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/:/g, '\\:');
}

function verifyAdyenHmacSignature(item: Record<string, unknown>, hmacKeyHex: string): boolean {
  const additionalData = (item.additionalData || {}) as Record<string, unknown>;
  const providedSig = typeof additionalData.hmacSignature === 'string' ? additionalData.hmacSignature.trim() : '';
  if (!providedSig || !/^[0-9a-fA-F]+$/.test(hmacKeyHex) || hmacKeyHex.length % 2 !== 0) return false;
  const amount = (item.amount || {}) as Record<string, unknown>;
  const parts = [
    String(item.pspReference ?? ''),
    String(item.originalReference ?? ''),
    String(item.merchantAccountCode ?? ''),
    String(item.merchantReference ?? ''),
    String(amount.value ?? ''),
    String(amount.currency ?? ''),
    String(item.eventCode ?? ''),
    String(item.success ?? ''),
  ].map(escapeAdyenHmacField);
  const signingString = parts.join(':');
  try {
    const keyBuf = Buffer.from(hmacKeyHex, 'hex');
    const expectedB64 = crypto.createHmac('sha256', keyBuf).update(signingString, 'utf8').digest('base64');
    return timingSafeEqualUtf8(providedSig, expectedB64);
  } catch {
    return false;
  }
}

function computeDlocalSignature(xLogin: string, xDate: string, bodyStr: string, secretKey: string): string {
  return crypto
    .createHmac('sha256', secretKey)
    .update(`${xLogin}${xDate}${bodyStr}`, 'utf8')
    .digest('hex');
}

function verifyDlocalWebhookAuth(
  authHeader: string,
  xDate: string,
  rawBody: Buffer,
  xLogin: string,
  secretKey: string,
): boolean {
  const match = authHeader.match(/Signature:\s*([a-fA-F0-9]{64})/);
  if (!match || !xDate || !xLogin) return false;
  const expected = computeDlocalSignature(xLogin, xDate, rawBody.toString('utf8'), secretKey);
  return timingSafeEqualHex(match[1], expected);
}

function verifyAirwallexSignature(
  timestamp: string,
  rawBody: Buffer,
  sigHeader: string,
  webhookSecret: string,
): boolean {
  const tsMs = Number(timestamp);
  if (!Number.isFinite(tsMs)) return false;
  const nowSec = Date.now() / 1000;
  const tsSec = tsMs > 1e12 ? tsMs / 1000 : tsMs;
  if (Math.abs(nowSec - tsSec) > 300) return false;
  const expected = crypto
    .createHmac('sha256', webhookSecret)
    .update(`${timestamp}${rawBody.toString('utf8')}`, 'utf8')
    .digest('hex');
  return timingSafeEqualHex(sigHeader, expected);
}

async function getAirwallexBearerToken(cfg: ProviderConfig): Promise<string | null> {
  const clientId = cfg.airwallexClientId || '';
  const apiKey = unsealSecret(cfg.airwallexApiKeyEnc || '');
  if (!clientId || !apiKey) return null;
  const baseUrl = cfg.mode === 'live' ? 'https://api.airwallex.com' : 'https://api-demo.airwallex.com';
  const resp = await fetch(`${baseUrl}/api/v1/authentication/login`, {
    method: 'POST',
    headers: {
      'x-client-id': clientId,
      'x-api-key': apiKey,
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!resp.ok) return null;
  const json = (await resp.json()) as { token?: string };
  return json.token || null;
}

function getPesapalBaseUrl(mode: 'sandbox' | 'live'): string {
  return mode === 'live' ? 'https://pay.pesapal.com/v3' : 'https://cybqa.pesapal.com/pesapalv3';
}

async function getPesapalBearerToken(cfg: ProviderConfig): Promise<string | null> {
  const consumerKey = (cfg.pesapalConsumerKey || '').trim();
  const consumerSecret = unsealSecret(cfg.pesapalConsumerSecretEnc || '');
  if (!consumerKey || !consumerSecret) return null;
  const resp = await fetch(`${getPesapalBaseUrl(cfg.mode)}/api/Auth/RequestToken`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      consumer_key: consumerKey,
      consumer_secret: consumerSecret,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!resp.ok) return null;
  const json = (await resp.json()) as { token?: string };
  return json.token || null;
}

async function fetchPesapalTransactionStatus(
  cfg: ProviderConfig,
  token: string,
  orderTrackingId: string,
): Promise<{ ok: boolean; verified: boolean; status: string; confirmationCode?: string }> {
  const resp = await fetch(
    `${getPesapalBaseUrl(cfg.mode)}/api/Transactions/GetTransactionStatus?orderTrackingId=${encodeURIComponent(orderTrackingId)}`,
    {
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!resp.ok) return { ok: false, verified: false, status: 'unknown' };
  const json = (await resp.json()) as {
    payment_status_description?: string;
    status_code?: number;
    confirmation_code?: string;
  };
  const desc = (json.payment_status_description || 'unknown').trim();
  const verified = json.status_code === 1 || desc.toUpperCase() === 'COMPLETED';
  return { ok: true, verified, status: desc, confirmationCode: json.confirmation_code };
}

const PESEPAY_BASE_URL = 'https://api.pesepay.com/api/payments-engine/v1';

function encryptPesepayPayload(data: Record<string, unknown>, encryptionKey: string): string {
  const trimmed = encryptionKey.trim();
  if (trimmed.length !== 32) {
    throw new Error('Pesepay Encryption Key must be exactly 32 characters.');
  }
  const key = Buffer.from(trimmed.slice(0, 32), 'utf8');
  const iv = Buffer.from(trimmed.slice(0, 16), 'utf8');
  const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(data), 'utf8'), cipher.final()]);
  return encrypted.toString('base64');
}

function decryptPesepayPayload<T = Record<string, unknown>>(payloadBase64: string, encryptionKey: string): T {
  const trimmed = encryptionKey.trim();
  if (trimmed.length !== 32) {
    throw new Error('Pesepay Encryption Key must be exactly 32 characters.');
  }
  const key = Buffer.from(trimmed.slice(0, 32), 'utf8');
  const iv = Buffer.from(trimmed.slice(0, 16), 'utf8');
  const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(payloadBase64.trim(), 'base64')),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString('utf8')) as T;
}

async function fetchPesepayTransactionStatus(
  integrationKey: string,
  encryptionKey: string,
  referenceNumber: string,
): Promise<{ ok: boolean; verified: boolean; status: string; referenceNumber?: string }> {
  const resp = await fetch(
    `${PESEPAY_BASE_URL}/payments/check-payment?referenceNumber=${encodeURIComponent(referenceNumber)}`,
    {
      headers: {
        Accept: 'application/json',
        Authorization: integrationKey,
      },
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!resp.ok) return { ok: false, verified: false, status: 'unknown' };
  const json = (await resp.json()) as { payload?: string };
  if (!json.payload || typeof json.payload !== 'string') {
    return { ok: false, verified: false, status: 'unknown' };
  }
  const decoded = decryptPesepayPayload<{ transactionStatus?: string; referenceNumber?: string }>(
    json.payload,
    encryptionKey,
  );
  const status = String(decoded.transactionStatus || 'unknown').trim().toUpperCase();
  return {
    ok: true,
    verified: status === 'SUCCESS',
    status,
    referenceNumber: decoded.referenceNumber,
  };
}

function verifyFlutterwaveHash(verifHashHeader: string, secretHash: string): boolean {
  return timingSafeEqualUtf8(verifHashHeader.trim(), secretHash.trim());
}

// Public provider capabilities (never exposes secrets)
paymentRouter.get('/providers/public', async (_req, res) => {
  const rates = await refreshExchangeRatesIfStale();
  res.json({
    currencies: SUPPORTED_CURRENCIES,
    exchangeRates: rates,
    providers: {
      stripe: {
        ...PROVIDER_META.stripe,
        enabled: providerConfigs.stripe.enabled,
        configured: Boolean(providerConfigs.stripe.stripePublishableKey && providerConfigs.stripe.stripeSecretKeyEnc),
        mode: providerConfigs.stripe.mode,
        merchantApproved: providerConfigs.stripe.merchantApproved,
      },
      paypal: {
        ...PROVIDER_META.paypal,
        enabled: providerConfigs.paypal.enabled,
        configured: Boolean(providerConfigs.paypal.paypalClientId && providerConfigs.paypal.paypalClientSecretEnc),
        mode: providerConfigs.paypal.mode,
        merchantApproved: providerConfigs.paypal.merchantApproved,
      },
      paynow: {
        ...PROVIDER_META.paynow,
        enabled: providerConfigs.paynow.enabled,
        configured: Boolean(providerConfigs.paynow.paynowIntegrationId && providerConfigs.paynow.paynowIntegrationKeyEnc),
        mode: providerConfigs.paynow.mode,
        merchantApproved: providerConfigs.paynow.merchantApproved,
      },
      paystack: {
        ...PROVIDER_META.paystack,
        enabled: providerConfigs.paystack.enabled,
        configured: Boolean(providerConfigs.paystack.paystackPublicKey && providerConfigs.paystack.paystackSecretKeyEnc),
        mode: providerConfigs.paystack.mode,
        merchantApproved: providerConfigs.paystack.merchantApproved,
      },
      flutterwave: {
        ...PROVIDER_META.flutterwave,
        enabled: providerConfigs.flutterwave.enabled,
        configured: Boolean(providerConfigs.flutterwave.flutterwavePublicKey && providerConfigs.flutterwave.flutterwaveSecretKeyEnc),
        mode: providerConfigs.flutterwave.mode,
        merchantApproved: providerConfigs.flutterwave.merchantApproved,
      },
      dpo: {
        ...PROVIDER_META.dpo,
        enabled: providerConfigs.dpo.enabled,
        configured: Boolean(providerConfigs.dpo.dpoCompanyTokenEnc && providerConfigs.dpo.dpoServiceType),
        mode: providerConfigs.dpo.mode,
        merchantApproved: providerConfigs.dpo.merchantApproved,
      },
      adyen: {
        ...PROVIDER_META.adyen,
        enabled: providerConfigs.adyen.enabled,
        configured: Boolean(providerConfigs.adyen.adyenApiKeyEnc && providerConfigs.adyen.adyenMerchantAccount),
        mode: providerConfigs.adyen.mode,
        merchantApproved: providerConfigs.adyen.merchantApproved,
      },
      dlocal: {
        ...PROVIDER_META.dlocal,
        enabled: providerConfigs.dlocal.enabled,
        configured: Boolean(
          providerConfigs.dlocal.dlocalXLogin &&
            providerConfigs.dlocal.dlocalXTransKeyEnc &&
            providerConfigs.dlocal.dlocalSecretKeyEnc,
        ),
        mode: providerConfigs.dlocal.mode,
        merchantApproved: providerConfigs.dlocal.merchantApproved,
      },
      razorpay: {
        ...PROVIDER_META.razorpay,
        enabled: providerConfigs.razorpay.enabled,
        configured: Boolean(providerConfigs.razorpay.razorpayKeyId && providerConfigs.razorpay.razorpayKeySecretEnc),
        mode: providerConfigs.razorpay.mode,
        merchantApproved: providerConfigs.razorpay.merchantApproved,
      },
      xendit: {
        ...PROVIDER_META.xendit,
        enabled: providerConfigs.xendit.enabled,
        configured: Boolean(providerConfigs.xendit.xenditSecretKeyEnc),
        mode: providerConfigs.xendit.mode,
        merchantApproved: providerConfigs.xendit.merchantApproved,
      },
      airwallex: {
        ...PROVIDER_META.airwallex,
        enabled: providerConfigs.airwallex.enabled,
        configured: Boolean(providerConfigs.airwallex.airwallexClientId && providerConfigs.airwallex.airwallexApiKeyEnc),
        mode: providerConfigs.airwallex.mode,
        merchantApproved: providerConfigs.airwallex.merchantApproved,
      },
      pesapal: {
        ...PROVIDER_META.pesapal,
        enabled: providerConfigs.pesapal.enabled,
        configured: Boolean(
          providerConfigs.pesapal.pesapalConsumerKey && providerConfigs.pesapal.pesapalConsumerSecretEnc,
        ),
        mode: providerConfigs.pesapal.mode,
        merchantApproved: providerConfigs.pesapal.merchantApproved,
      },
      pesepay: {
        ...PROVIDER_META.pesepay,
        enabled: providerConfigs.pesepay.enabled,
        configured: Boolean(
          providerConfigs.pesepay.pesepayIntegrationKeyEnc && providerConfigs.pesepay.pesepayEncryptionKeyEnc,
        ),
        mode: providerConfigs.pesepay.mode,
        merchantApproved: providerConfigs.pesepay.merchantApproved,
      },
    },
  });
});

paymentRouter.get('/exchange-rates', async (_req, res) => {
  const rates = await refreshExchangeRatesIfStale();
  res.json(rates);
});

// Admin payment config view (masked secrets only)
paymentRouter.get('/admin/config', requireAdmin, (_req, res) => {
  res.json({
    paynow: {
      enabled: providerConfigs.paynow.enabled,
      mode: providerConfigs.paynow.mode,
      merchantApproved: providerConfigs.paynow.merchantApproved,
      connectionStatus: providerConfigs.paynow.connectionStatus,
      lastTestedAt: providerConfigs.paynow.lastTestedAt,
      lastError: providerConfigs.paynow.lastError,
      integrationIdMasked: maskVal(providerConfigs.paynow.paynowIntegrationId),
      hasIntegrationKey: Boolean(providerConfigs.paynow.paynowIntegrationKeyEnc),
      resultUrl: providerConfigs.paynow.paynowResultUrl,
      returnUrl: providerConfigs.paynow.paynowReturnUrl,
      merchantEmail: providerConfigs.paynow.paynowMerchantEmail,
    },
    paypal: {
      enabled: providerConfigs.paypal.enabled,
      mode: providerConfigs.paypal.mode,
      merchantApproved: providerConfigs.paypal.merchantApproved,
      connectionStatus: providerConfigs.paypal.connectionStatus,
      lastTestedAt: providerConfigs.paypal.lastTestedAt,
      lastError: providerConfigs.paypal.lastError,
      clientIdMasked: maskVal(providerConfigs.paypal.paypalClientId),
      hasClientSecret: Boolean(providerConfigs.paypal.paypalClientSecretEnc),
      webhookId: providerConfigs.paypal.paypalWebhookId,
    },
    stripe: {
      enabled: providerConfigs.stripe.enabled,
      mode: providerConfigs.stripe.mode,
      merchantApproved: providerConfigs.stripe.merchantApproved,
      connectionStatus: providerConfigs.stripe.connectionStatus,
      lastTestedAt: providerConfigs.stripe.lastTestedAt,
      lastError: providerConfigs.stripe.lastError,
      publishableKeyMasked: maskVal(providerConfigs.stripe.stripePublishableKey),
      hasSecretKey: Boolean(providerConfigs.stripe.stripeSecretKeyEnc),
      hasWebhookSecret: Boolean(providerConfigs.stripe.stripeWebhookSecretEnc),
    },
    paystack: {
      enabled: providerConfigs.paystack.enabled,
      mode: providerConfigs.paystack.mode,
      merchantApproved: providerConfigs.paystack.merchantApproved,
      connectionStatus: providerConfigs.paystack.connectionStatus,
      lastTestedAt: providerConfigs.paystack.lastTestedAt,
      lastError: providerConfigs.paystack.lastError,
      publicKeyMasked: maskVal(providerConfigs.paystack.paystackPublicKey),
      hasSecretKey: Boolean(providerConfigs.paystack.paystackSecretKeyEnc),
    },
    flutterwave: {
      enabled: providerConfigs.flutterwave.enabled,
      mode: providerConfigs.flutterwave.mode,
      merchantApproved: providerConfigs.flutterwave.merchantApproved,
      connectionStatus: providerConfigs.flutterwave.connectionStatus,
      lastTestedAt: providerConfigs.flutterwave.lastTestedAt,
      lastError: providerConfigs.flutterwave.lastError,
      publicKeyMasked: maskVal(providerConfigs.flutterwave.flutterwavePublicKey),
      hasSecretKey: Boolean(providerConfigs.flutterwave.flutterwaveSecretKeyEnc),
      hasSecretHash: Boolean(providerConfigs.flutterwave.flutterwaveSecretHashEnc),
    },
    dpo: {
      enabled: providerConfigs.dpo.enabled,
      mode: providerConfigs.dpo.mode,
      merchantApproved: providerConfigs.dpo.merchantApproved,
      connectionStatus: providerConfigs.dpo.connectionStatus,
      lastTestedAt: providerConfigs.dpo.lastTestedAt,
      lastError: providerConfigs.dpo.lastError,
      hasCompanyToken: Boolean(providerConfigs.dpo.dpoCompanyTokenEnc),
      serviceType: providerConfigs.dpo.dpoServiceType,
      hasWebhookSecret: Boolean(providerConfigs.dpo.dpoWebhookSecretEnc),
    },
    adyen: {
      enabled: providerConfigs.adyen.enabled,
      mode: providerConfigs.adyen.mode,
      merchantApproved: providerConfigs.adyen.merchantApproved,
      connectionStatus: providerConfigs.adyen.connectionStatus,
      lastTestedAt: providerConfigs.adyen.lastTestedAt,
      lastError: providerConfigs.adyen.lastError,
      hasApiKey: Boolean(providerConfigs.adyen.adyenApiKeyEnc),
      merchantAccount: providerConfigs.adyen.adyenMerchantAccount,
      hasHmacKey: Boolean(providerConfigs.adyen.adyenHmacKeyEnc),
      liveUrlPrefix: providerConfigs.adyen.adyenLiveUrlPrefix,
    },
    dlocal: {
      enabled: providerConfigs.dlocal.enabled,
      mode: providerConfigs.dlocal.mode,
      merchantApproved: providerConfigs.dlocal.merchantApproved,
      connectionStatus: providerConfigs.dlocal.connectionStatus,
      lastTestedAt: providerConfigs.dlocal.lastTestedAt,
      lastError: providerConfigs.dlocal.lastError,
      xLoginMasked: maskVal(providerConfigs.dlocal.dlocalXLogin),
      hasXTransKey: Boolean(providerConfigs.dlocal.dlocalXTransKeyEnc),
      hasSecretKey: Boolean(providerConfigs.dlocal.dlocalSecretKeyEnc),
    },
    razorpay: {
      enabled: providerConfigs.razorpay.enabled,
      mode: providerConfigs.razorpay.mode,
      merchantApproved: providerConfigs.razorpay.merchantApproved,
      connectionStatus: providerConfigs.razorpay.connectionStatus,
      lastTestedAt: providerConfigs.razorpay.lastTestedAt,
      lastError: providerConfigs.razorpay.lastError,
      keyIdMasked: maskVal(providerConfigs.razorpay.razorpayKeyId),
      hasKeySecret: Boolean(providerConfigs.razorpay.razorpayKeySecretEnc),
      hasWebhookSecret: Boolean(providerConfigs.razorpay.razorpayWebhookSecretEnc),
    },
    xendit: {
      enabled: providerConfigs.xendit.enabled,
      mode: providerConfigs.xendit.mode,
      merchantApproved: providerConfigs.xendit.merchantApproved,
      connectionStatus: providerConfigs.xendit.connectionStatus,
      lastTestedAt: providerConfigs.xendit.lastTestedAt,
      lastError: providerConfigs.xendit.lastError,
      hasSecretKey: Boolean(providerConfigs.xendit.xenditSecretKeyEnc),
      hasCallbackToken: Boolean(providerConfigs.xendit.xenditCallbackTokenEnc),
    },
    airwallex: {
      enabled: providerConfigs.airwallex.enabled,
      mode: providerConfigs.airwallex.mode,
      merchantApproved: providerConfigs.airwallex.merchantApproved,
      connectionStatus: providerConfigs.airwallex.connectionStatus,
      lastTestedAt: providerConfigs.airwallex.lastTestedAt,
      lastError: providerConfigs.airwallex.lastError,
      clientIdMasked: maskVal(providerConfigs.airwallex.airwallexClientId),
      hasApiKey: Boolean(providerConfigs.airwallex.airwallexApiKeyEnc),
      hasWebhookSecret: Boolean(providerConfigs.airwallex.airwallexWebhookSecretEnc),
    },
    pesapal: {
      enabled: providerConfigs.pesapal.enabled,
      mode: providerConfigs.pesapal.mode,
      merchantApproved: providerConfigs.pesapal.merchantApproved,
      connectionStatus: providerConfigs.pesapal.connectionStatus,
      lastTestedAt: providerConfigs.pesapal.lastTestedAt,
      lastError: providerConfigs.pesapal.lastError,
      consumerKeyMasked: maskVal(providerConfigs.pesapal.pesapalConsumerKey),
      hasConsumerSecret: Boolean(providerConfigs.pesapal.pesapalConsumerSecretEnc),
      ipnId: providerConfigs.pesapal.pesapalIpnId,
      hasWebhookSecret: Boolean(providerConfigs.pesapal.pesapalWebhookSecretEnc),
    },
    pesepay: {
      enabled: providerConfigs.pesepay.enabled,
      mode: providerConfigs.pesepay.mode,
      merchantApproved: providerConfigs.pesepay.merchantApproved,
      connectionStatus: providerConfigs.pesepay.connectionStatus,
      lastTestedAt: providerConfigs.pesepay.lastTestedAt,
      lastError: providerConfigs.pesepay.lastError,
      hasIntegrationKey: Boolean(providerConfigs.pesepay.pesepayIntegrationKeyEnc),
      hasEncryptionKey: Boolean(providerConfigs.pesepay.pesepayEncryptionKeyEnc),
      hasWebhookSecret: Boolean(providerConfigs.pesepay.pesepayWebhookSecretEnc),
    },
    webhookLogs: webhookReconciliationLogs.slice(0, 30),
  });
});

// Admin save payment config (encrypted at rest in server memory)
paymentRouter.post('/admin/config', requireAdmin, (req: AuthRequest, res) => {
  const { provider, payload } = req.body ?? {};
  if (!provider || !VALID_PROVIDERS.includes(provider)) {
    res.status(400).json({ error: 'Invalid payment provider.' });
    return;
  }
  const cfg = providerConfigs[provider as ProviderId];
  if (typeof payload?.enabled === 'boolean') cfg.enabled = payload.enabled;
  if (payload?.mode === 'sandbox' || payload?.mode === 'live') cfg.mode = payload.mode;
  if (typeof payload?.merchantApproved === 'boolean') cfg.merchantApproved = payload.merchantApproved;

  if (provider === 'paynow') {
    if (typeof payload?.integrationId === 'string' && payload.integrationId.trim()) {
      cfg.paynowIntegrationId = payload.integrationId.trim();
    }
    if (typeof payload?.integrationKey === 'string' && payload.integrationKey.trim()) {
      cfg.paynowIntegrationKeyEnc = sealSecret(payload.integrationKey.trim());
    }
    if (typeof payload?.resultUrl === 'string') cfg.paynowResultUrl = payload.resultUrl.trim();
    if (typeof payload?.returnUrl === 'string') cfg.paynowReturnUrl = payload.returnUrl.trim();
    if (typeof payload?.merchantEmail === 'string') cfg.paynowMerchantEmail = payload.merchantEmail.trim();
    cfg.connectionStatus = cfg.paynowIntegrationId && cfg.paynowIntegrationKeyEnc ? 'configured' : 'unconfigured';
  }

  if (provider === 'paypal') {
    if (typeof payload?.clientId === 'string' && payload.clientId.trim()) {
      cfg.paypalClientId = payload.clientId.trim();
    }
    if (typeof payload?.clientSecret === 'string' && payload.clientSecret.trim()) {
      cfg.paypalClientSecretEnc = sealSecret(payload.clientSecret.trim());
    }
    if (typeof payload?.webhookId === 'string') cfg.paypalWebhookId = payload.webhookId.trim();
    cfg.connectionStatus = cfg.paypalClientId && cfg.paypalClientSecretEnc ? 'configured' : 'unconfigured';
  }

  if (provider === 'stripe') {
    if (typeof payload?.publishableKey === 'string' && payload.publishableKey.trim()) {
      cfg.stripePublishableKey = payload.publishableKey.trim();
    }
    if (typeof payload?.secretKey === 'string' && payload.secretKey.trim()) {
      cfg.stripeSecretKeyEnc = sealSecret(payload.secretKey.trim());
    }
    if (typeof payload?.webhookSecret === 'string' && payload.webhookSecret.trim()) {
      cfg.stripeWebhookSecretEnc = sealSecret(payload.webhookSecret.trim());
    }
    cfg.connectionStatus = cfg.stripePublishableKey && cfg.stripeSecretKeyEnc ? 'configured' : 'unconfigured';
  }

  if (provider === 'paystack') {
    if (typeof payload?.publicKey === 'string' && payload.publicKey.trim()) {
      cfg.paystackPublicKey = payload.publicKey.trim();
    }
    if (typeof payload?.secretKey === 'string' && payload.secretKey.trim()) {
      cfg.paystackSecretKeyEnc = sealSecret(payload.secretKey.trim());
    }
    cfg.connectionStatus = cfg.paystackPublicKey && cfg.paystackSecretKeyEnc ? 'configured' : 'unconfigured';
  }

  if (provider === 'flutterwave') {
    if (typeof payload?.publicKey === 'string' && payload.publicKey.trim()) {
      cfg.flutterwavePublicKey = payload.publicKey.trim();
    }
    if (typeof payload?.secretKey === 'string' && payload.secretKey.trim()) {
      cfg.flutterwaveSecretKeyEnc = sealSecret(payload.secretKey.trim());
    }
    if (typeof payload?.secretHash === 'string' && payload.secretHash.trim()) {
      cfg.flutterwaveSecretHashEnc = sealSecret(payload.secretHash.trim());
    }
    cfg.connectionStatus = cfg.flutterwavePublicKey && cfg.flutterwaveSecretKeyEnc ? 'configured' : 'unconfigured';
  }

  if (provider === 'dpo') {
    if (typeof payload?.companyToken === 'string' && payload.companyToken.trim()) {
      cfg.dpoCompanyTokenEnc = sealSecret(payload.companyToken.trim());
    }
    if (typeof payload?.serviceType === 'string' && payload.serviceType.trim()) {
      cfg.dpoServiceType = payload.serviceType.trim();
    }
    if (typeof payload?.webhookSecret === 'string' && payload.webhookSecret.trim()) {
      cfg.dpoWebhookSecretEnc = sealSecret(payload.webhookSecret.trim());
    }
    cfg.connectionStatus = cfg.dpoCompanyTokenEnc && cfg.dpoServiceType ? 'configured' : 'unconfigured';
  }

  if (provider === 'adyen') {
    if (typeof payload?.apiKey === 'string' && payload.apiKey.trim()) {
      cfg.adyenApiKeyEnc = sealSecret(payload.apiKey.trim());
    }
    if (typeof payload?.merchantAccount === 'string' && payload.merchantAccount.trim()) {
      cfg.adyenMerchantAccount = payload.merchantAccount.trim();
    }
    if (typeof payload?.hmacKey === 'string' && payload.hmacKey.trim()) {
      cfg.adyenHmacKeyEnc = sealSecret(payload.hmacKey.trim());
    }
    if (typeof payload?.liveUrlPrefix === 'string') {
      const cleanPrefix = payload.liveUrlPrefix.trim();
      if (cleanPrefix && !/^[a-zA-Z0-9-]+$/.test(cleanPrefix)) {
        res.status(400).json({ error: 'Adyen live URL prefix may only contain letters, numbers, and hyphens.' });
        return;
      }
      cfg.adyenLiveUrlPrefix = cleanPrefix;
    }
    cfg.connectionStatus = cfg.adyenApiKeyEnc && cfg.adyenMerchantAccount ? 'configured' : 'unconfigured';
  }

  if (provider === 'dlocal') {
    if (typeof payload?.xLogin === 'string' && payload.xLogin.trim()) {
      cfg.dlocalXLogin = payload.xLogin.trim();
    }
    if (typeof payload?.xTransKey === 'string' && payload.xTransKey.trim()) {
      cfg.dlocalXTransKeyEnc = sealSecret(payload.xTransKey.trim());
    }
    if (typeof payload?.secretKey === 'string' && payload.secretKey.trim()) {
      cfg.dlocalSecretKeyEnc = sealSecret(payload.secretKey.trim());
    }
    cfg.connectionStatus =
      cfg.dlocalXLogin && cfg.dlocalXTransKeyEnc && cfg.dlocalSecretKeyEnc ? 'configured' : 'unconfigured';
  }

  if (provider === 'razorpay') {
    if (typeof payload?.keyId === 'string' && payload.keyId.trim()) {
      cfg.razorpayKeyId = payload.keyId.trim();
    }
    if (typeof payload?.keySecret === 'string' && payload.keySecret.trim()) {
      cfg.razorpayKeySecretEnc = sealSecret(payload.keySecret.trim());
    }
    if (typeof payload?.webhookSecret === 'string' && payload.webhookSecret.trim()) {
      cfg.razorpayWebhookSecretEnc = sealSecret(payload.webhookSecret.trim());
    }
    cfg.connectionStatus = cfg.razorpayKeyId && cfg.razorpayKeySecretEnc ? 'configured' : 'unconfigured';
  }

  if (provider === 'xendit') {
    if (typeof payload?.secretKey === 'string' && payload.secretKey.trim()) {
      cfg.xenditSecretKeyEnc = sealSecret(payload.secretKey.trim());
    }
    if (typeof payload?.callbackToken === 'string' && payload.callbackToken.trim()) {
      cfg.xenditCallbackTokenEnc = sealSecret(payload.callbackToken.trim());
    }
    cfg.connectionStatus = cfg.xenditSecretKeyEnc ? 'configured' : 'unconfigured';
  }

  if (provider === 'airwallex') {
    if (typeof payload?.clientId === 'string' && payload.clientId.trim()) {
      cfg.airwallexClientId = payload.clientId.trim();
    }
    if (typeof payload?.apiKey === 'string' && payload.apiKey.trim()) {
      cfg.airwallexApiKeyEnc = sealSecret(payload.apiKey.trim());
    }
    if (typeof payload?.webhookSecret === 'string' && payload.webhookSecret.trim()) {
      cfg.airwallexWebhookSecretEnc = sealSecret(payload.webhookSecret.trim());
    }
    cfg.connectionStatus = cfg.airwallexClientId && cfg.airwallexApiKeyEnc ? 'configured' : 'unconfigured';
  }

  if (provider === 'pesapal') {
    if (typeof payload?.consumerKey === 'string' && payload.consumerKey.trim()) {
      cfg.pesapalConsumerKey = payload.consumerKey.trim();
    }
    if (typeof payload?.consumerSecret === 'string' && payload.consumerSecret.trim()) {
      cfg.pesapalConsumerSecretEnc = sealSecret(payload.consumerSecret.trim());
    }
    if (typeof payload?.ipnId === 'string') {
      cfg.pesapalIpnId = payload.ipnId.trim();
    }
    if (typeof payload?.webhookSecret === 'string' && payload.webhookSecret.trim()) {
      cfg.pesapalWebhookSecretEnc = sealSecret(payload.webhookSecret.trim());
    }
    cfg.connectionStatus = cfg.pesapalConsumerKey && cfg.pesapalConsumerSecretEnc ? 'configured' : 'unconfigured';
  }

  if (provider === 'pesepay') {
    if (typeof payload?.integrationKey === 'string' && payload.integrationKey.trim()) {
      cfg.pesepayIntegrationKeyEnc = sealSecret(payload.integrationKey.trim());
    }
    if (typeof payload?.encryptionKey === 'string' && payload.encryptionKey.trim()) {
      const encKey = payload.encryptionKey.trim();
      if (encKey.length !== 32) {
        res.status(400).json({ error: 'Pesepay Encryption Key must be exactly 32 characters.' });
        return;
      }
      cfg.pesepayEncryptionKeyEnc = sealSecret(encKey);
    }
    if (typeof payload?.webhookSecret === 'string' && payload.webhookSecret.trim()) {
      cfg.pesepayWebhookSecretEnc = sealSecret(payload.webhookSecret.trim());
    }
    cfg.connectionStatus =
      cfg.pesepayIntegrationKeyEnc && cfg.pesepayEncryptionKeyEnc ? 'configured' : 'unconfigured';
  }

  cfg.lastError = null;
  res.json({ ok: true, connectionStatus: cfg.connectionStatus });
});

// Admin test payment provider connectivity
paymentRouter.post('/admin/test/:provider', requireAdmin, async (req: AuthRequest, res) => {
  const provider = req.params.provider as ProviderId;
  if (!VALID_PROVIDERS.includes(provider)) {
    res.status(400).json({ error: 'Unknown provider.' });
    return;
  }
  const cfg = providerConfigs[provider];
  cfg.lastTestedAt = new Date().toISOString();

  if (provider === 'stripe') {
    const secret = unsealSecret(cfg.stripeSecretKeyEnc || '');
    if (!secret) {
      cfg.connectionStatus = 'unconfigured';
      cfg.lastError = 'Stripe secret key is not configured.';
      res.status(400).json({ ok: false, error: cfg.lastError });
      return;
    }
    try {
      const resp = await fetch('https://api.stripe.com/v1/balance', {
        headers: { Authorization: `Bearer ${secret}` },
      });
      if (resp.ok) {
        cfg.connectionStatus = 'verified';
        cfg.lastError = null;
        res.json({ ok: true, status: 'verified', mode: cfg.mode });
        return;
      }
      const errBody = await resp.text();
      cfg.connectionStatus = 'error';
      cfg.lastError = `Stripe rejected credentials (${resp.status}).`;
      res.status(400).json({ ok: false, error: cfg.lastError, details: errBody.slice(0, 200) });
      return;
    } catch (e) {
      cfg.connectionStatus = 'error';
      cfg.lastError = e instanceof Error ? e.message : 'Stripe connectivity failed.';
      res.status(502).json({ ok: false, error: cfg.lastError });
      return;
    }
  }

  if (provider === 'paypal') {
    const clientId = cfg.paypalClientId || '';
    const secret = unsealSecret(cfg.paypalClientSecretEnc || '');
    if (!clientId || !secret) {
      cfg.connectionStatus = 'unconfigured';
      cfg.lastError = 'PayPal Client ID and Client Secret are required.';
      res.status(400).json({ ok: false, error: cfg.lastError });
      return;
    }
    const baseUrl = cfg.mode === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
    try {
      const authHeader = Buffer.from(`${clientId}:${secret}`).toString('base64');
      const resp = await fetch(`${baseUrl}/v1/oauth2/token`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'grant_type=client_credentials',
      });
      if (resp.ok) {
        cfg.connectionStatus = 'verified';
        cfg.lastError = null;
        res.json({ ok: true, status: 'verified', mode: cfg.mode });
        return;
      }
      cfg.connectionStatus = 'error';
      cfg.lastError = `PayPal OAuth failed (${resp.status}).`;
      res.status(400).json({ ok: false, error: cfg.lastError });
      return;
    } catch (e) {
      cfg.connectionStatus = 'error';
      cfg.lastError = e instanceof Error ? e.message : 'PayPal connectivity failed.';
      res.status(502).json({ ok: false, error: cfg.lastError });
      return;
    }
  }

  if (provider === 'paynow') {
    const intId = cfg.paynowIntegrationId || '';
    const intKey = unsealSecret(cfg.paynowIntegrationKeyEnc || '');
    if (!intId || !intKey) {
      cfg.connectionStatus = 'unconfigured';
      cfg.lastError = 'Paynow Integration ID and Integration Key are required.';
      res.status(400).json({ ok: false, error: cfg.lastError });
      return;
    }
    cfg.connectionStatus = 'configured';
    cfg.lastError = null;
    res.json({
      ok: true,
      status: 'configured',
      mode: cfg.mode,
      note: 'Paynow credentials format validated. Initiate a sandbox transaction to confirm merchant routing.',
    });
    return;
  }

  if (provider === 'paystack') {
    const secret = unsealSecret(cfg.paystackSecretKeyEnc || '');
    if (!secret) {
      cfg.connectionStatus = 'unconfigured';
      cfg.lastError = 'Paystack Secret Key is not configured.';
      res.status(400).json({ ok: false, error: cfg.lastError });
      return;
    }
    try {
      const resp = await fetch('https://api.paystack.co/transaction?perPage=1', {
        headers: { Authorization: `Bearer ${secret}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (resp.ok) {
        cfg.connectionStatus = 'verified';
        cfg.lastError = null;
        res.json({ ok: true, status: 'verified', mode: cfg.mode });
        return;
      }
      cfg.connectionStatus = 'error';
      cfg.lastError = `Paystack rejected credentials (${resp.status}).`;
      res.status(400).json({ ok: false, error: cfg.lastError });
      return;
    } catch (e) {
      cfg.connectionStatus = 'error';
      cfg.lastError = e instanceof Error ? e.message : 'Paystack connectivity failed.';
      res.status(502).json({ ok: false, error: cfg.lastError });
      return;
    }
  }

  if (provider === 'flutterwave') {
    const secret = unsealSecret(cfg.flutterwaveSecretKeyEnc || '');
    if (!secret) {
      cfg.connectionStatus = 'unconfigured';
      cfg.lastError = 'Flutterwave Secret Key is not configured.';
      res.status(400).json({ ok: false, error: cfg.lastError });
      return;
    }
    try {
      const resp = await fetch('https://api.flutterwave.com/v3/balances', {
        headers: { Authorization: `Bearer ${secret}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (resp.ok) {
        cfg.connectionStatus = 'verified';
        cfg.lastError = null;
        res.json({ ok: true, status: 'verified', mode: cfg.mode });
        return;
      }
      cfg.connectionStatus = 'error';
      cfg.lastError = `Flutterwave rejected credentials (${resp.status}).`;
      res.status(400).json({ ok: false, error: cfg.lastError });
      return;
    } catch (e) {
      cfg.connectionStatus = 'error';
      cfg.lastError = e instanceof Error ? e.message : 'Flutterwave connectivity failed.';
      res.status(502).json({ ok: false, error: cfg.lastError });
      return;
    }
  }

  if (provider === 'dpo') {
    const companyToken = unsealSecret(cfg.dpoCompanyTokenEnc || '');
    if (!companyToken || !cfg.dpoServiceType) {
      cfg.connectionStatus = 'unconfigured';
      cfg.lastError = 'DPO Pay Company Token and Service Type are required.';
      res.status(400).json({ ok: false, error: cfg.lastError });
      return;
    }
    cfg.connectionStatus = 'configured';
    cfg.lastError = null;
    res.json({
      ok: true,
      status: 'configured',
      mode: cfg.mode,
      note: 'DPO Pay credentials validated. Run a sandbox checkout to verify merchant routing.',
    });
    return;
  }

  if (provider === 'adyen') {
    const apiKey = unsealSecret(cfg.adyenApiKeyEnc || '');
    const merchant = cfg.adyenMerchantAccount || '';
    const baseUrl = resolveAdyenBaseUrl(cfg.mode, cfg.adyenLiveUrlPrefix);
    if (!apiKey || !merchant) {
      cfg.connectionStatus = 'unconfigured';
      cfg.lastError = 'Adyen API Key and Merchant Account are required.';
      res.status(400).json({ ok: false, error: cfg.lastError });
      return;
    }
    if (!baseUrl) {
      cfg.connectionStatus = 'error';
      cfg.lastError = 'Valid Adyen live URL prefix is required for live mode.';
      res.status(400).json({ ok: false, error: cfg.lastError });
      return;
    }
    try {
      const resp = await fetch(`${baseUrl}/paymentMethods`, {
        method: 'POST',
        headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ merchantAccount: merchant }),
        signal: AbortSignal.timeout(10_000),
      });
      if (resp.ok) {
        cfg.connectionStatus = 'verified';
        cfg.lastError = null;
        res.json({ ok: true, status: 'verified', mode: cfg.mode });
        return;
      }
      cfg.connectionStatus = 'error';
      cfg.lastError = `Adyen rejected credentials (${resp.status}).`;
      res.status(400).json({ ok: false, error: cfg.lastError });
      return;
    } catch (e) {
      cfg.connectionStatus = 'error';
      cfg.lastError = e instanceof Error ? e.message : 'Adyen connectivity failed.';
      res.status(502).json({ ok: false, error: cfg.lastError });
      return;
    }
  }

  if (provider === 'dlocal') {
    const xLogin = cfg.dlocalXLogin || '';
    const xTransKey = unsealSecret(cfg.dlocalXTransKeyEnc || '');
    const secretKey = unsealSecret(cfg.dlocalSecretKeyEnc || '');
    if (!xLogin || !xTransKey || !secretKey) {
      cfg.connectionStatus = 'unconfigured';
      cfg.lastError = 'dLocal X-Login, X-Trans-Key, and Secret Key are required.';
      res.status(400).json({ ok: false, error: cfg.lastError });
      return;
    }
    const baseUrl = cfg.mode === 'live' ? 'https://api.dlocal.com' : 'https://sandbox.dlocal.com';
    const xDate = new Date().toISOString();
    const signature = computeDlocalSignature(xLogin, xDate, '', secretKey);
    try {
      const resp = await fetch(`${baseUrl}/payments-methods?country=BR`, {
        headers: {
          'X-Date': xDate,
          'X-Login': xLogin,
          'X-Trans-Key': xTransKey,
          Authorization: `V2-HMAC-SHA256, Signature: ${signature}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(10_000),
      });
      if (resp.ok) {
        cfg.connectionStatus = 'verified';
        cfg.lastError = null;
        res.json({ ok: true, status: 'verified', mode: cfg.mode });
        return;
      }
      cfg.connectionStatus = 'error';
      cfg.lastError = `dLocal rejected credentials (${resp.status}).`;
      res.status(400).json({ ok: false, error: cfg.lastError });
      return;
    } catch (e) {
      cfg.connectionStatus = 'error';
      cfg.lastError = e instanceof Error ? e.message : 'dLocal connectivity failed.';
      res.status(502).json({ ok: false, error: cfg.lastError });
      return;
    }
  }

  if (provider === 'razorpay') {
    const keyId = cfg.razorpayKeyId || '';
    const keySecret = unsealSecret(cfg.razorpayKeySecretEnc || '');
    if (!keyId || !keySecret) {
      cfg.connectionStatus = 'unconfigured';
      cfg.lastError = 'Razorpay Key ID and Key Secret are required.';
      res.status(400).json({ ok: false, error: cfg.lastError });
      return;
    }
    try {
      const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
      const resp = await fetch('https://api.razorpay.com/v1/payments?count=1', {
        headers: { Authorization: `Basic ${auth}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (resp.ok) {
        cfg.connectionStatus = 'verified';
        cfg.lastError = null;
        res.json({ ok: true, status: 'verified', mode: cfg.mode });
        return;
      }
      cfg.connectionStatus = 'error';
      cfg.lastError = `Razorpay rejected credentials (${resp.status}).`;
      res.status(400).json({ ok: false, error: cfg.lastError });
      return;
    } catch (e) {
      cfg.connectionStatus = 'error';
      cfg.lastError = e instanceof Error ? e.message : 'Razorpay connectivity failed.';
      res.status(502).json({ ok: false, error: cfg.lastError });
      return;
    }
  }

  if (provider === 'xendit') {
    const secretKey = unsealSecret(cfg.xenditSecretKeyEnc || '');
    if (!secretKey) {
      cfg.connectionStatus = 'unconfigured';
      cfg.lastError = 'Xendit Secret Key is required.';
      res.status(400).json({ ok: false, error: cfg.lastError });
      return;
    }
    try {
      const auth = Buffer.from(`${secretKey}:`).toString('base64');
      const resp = await fetch('https://api.xendit.co/v2/invoices?limit=1', {
        headers: { Authorization: `Basic ${auth}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (resp.ok) {
        cfg.connectionStatus = 'verified';
        cfg.lastError = null;
        res.json({ ok: true, status: 'verified', mode: cfg.mode });
        return;
      }
      cfg.connectionStatus = 'error';
      cfg.lastError = `Xendit rejected credentials (${resp.status}).`;
      res.status(400).json({ ok: false, error: cfg.lastError });
      return;
    } catch (e) {
      cfg.connectionStatus = 'error';
      cfg.lastError = e instanceof Error ? e.message : 'Xendit connectivity failed.';
      res.status(502).json({ ok: false, error: cfg.lastError });
      return;
    }
  }

  if (provider === 'airwallex') {
    try {
      const token = await getAirwallexBearerToken(cfg);
      if (token) {
        cfg.connectionStatus = 'verified';
        cfg.lastError = null;
        res.json({ ok: true, status: 'verified', mode: cfg.mode });
        return;
      }
      cfg.connectionStatus = 'error';
      cfg.lastError = 'Airwallex rejected Client ID / API Key.';
      res.status(400).json({ ok: false, error: cfg.lastError });
      return;
    } catch (e) {
      cfg.connectionStatus = 'error';
      cfg.lastError = e instanceof Error ? e.message : 'Airwallex connectivity failed.';
      res.status(502).json({ ok: false, error: cfg.lastError });
      return;
    }
  }

  if (provider === 'pesapal') {
    try {
      const token = await getPesapalBearerToken(cfg);
      if (token) {
        cfg.connectionStatus = 'verified';
        cfg.lastError = null;
        res.json({ ok: true, status: 'verified', mode: cfg.mode });
        return;
      }
      cfg.connectionStatus = 'error';
      cfg.lastError = 'Pesapal rejected Consumer Key / Consumer Secret.';
      res.status(400).json({ ok: false, error: cfg.lastError });
      return;
    } catch (e) {
      cfg.connectionStatus = 'error';
      cfg.lastError = e instanceof Error ? e.message : 'Pesapal connectivity failed.';
      res.status(502).json({ ok: false, error: cfg.lastError });
      return;
    }
  }

  if (provider === 'pesepay') {
    const intKey = unsealSecret(cfg.pesepayIntegrationKeyEnc || '');
    const encKey = unsealSecret(cfg.pesepayEncryptionKeyEnc || '');
    if (!intKey || !encKey) {
      cfg.connectionStatus = 'error';
      cfg.lastError = 'Pesepay Integration Key and 32-character Encryption Key are required.';
      res.status(400).json({ ok: false, error: cfg.lastError });
      return;
    }
    if (encKey.length !== 32) {
      cfg.connectionStatus = 'error';
      cfg.lastError = 'Pesepay Encryption Key must be exactly 32 characters.';
      res.status(400).json({ ok: false, error: cfg.lastError });
      return;
    }
    try {
      const resp = await fetch(`${PESEPAY_BASE_URL}/currencies/active`, {
        headers: {
          Accept: 'application/json',
          Authorization: intKey,
        },
        signal: AbortSignal.timeout(10_000),
      });
      if (resp.ok) {
        cfg.connectionStatus = 'verified';
        cfg.lastError = null;
        res.json({ ok: true, status: 'verified', mode: cfg.mode });
        return;
      }
      cfg.connectionStatus = 'error';
      cfg.lastError = `Pesepay returned HTTP ${resp.status}.`;
      res.status(400).json({ ok: false, error: cfg.lastError });
      return;
    } catch (e) {
      cfg.connectionStatus = 'error';
      cfg.lastError = e instanceof Error ? e.message : 'Pesepay connectivity failed.';
      res.status(502).json({ ok: false, error: cfg.lastError });
      return;
    }
  }
});

// Fee calculation helper (transparent integer-cent breakdown before payment)
paymentRouter.post('/calculate', (req, res) => {
  const {
    subtotal,
    freelancerCommissionPct = 10,
    clientFeePct = 3,
    minCommission = 1,
    maxCommission = 2500,
    couponDiscountPct = 0,
  } = req.body ?? {};

  const rawSubtotal = Number(subtotal);
  if (!Number.isFinite(rawSubtotal) || rawSubtotal < 0 || rawSubtotal > 10_000_000) {
    res.status(400).json({ error: 'Subtotal must be a non-negative finite number.' });
    return;
  }

  const checkPct = (val: unknown, label: string) => {
    const n = Number(val);
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      res.status(400).json({ error: `${label} must be between 0 and 100.` });
      return false;
    }
    return true;
  };
  if (
    !checkPct(freelancerCommissionPct, 'freelancerCommissionPct') ||
    !checkPct(clientFeePct, 'clientFeePct') ||
    !checkPct(couponDiscountPct, 'couponDiscountPct')
  ) {
    return;
  }

  const rawMin = Number(minCommission);
  const rawMax = Number(maxCommission);
  if (!Number.isFinite(rawMin) || rawMin < 0 || !Number.isFinite(rawMax) || rawMax < 0) {
    res.status(400).json({ error: 'Commission bounds must be non-negative finite numbers.' });
    return;
  }

  try {
    const breakdown = calculateEscrowFees({
      subtotal: rawSubtotal,
      freelancerCommissionPct: Number(freelancerCommissionPct),
      clientFeePct: Number(clientFeePct),
      minCommission: rawMin,
      maxCommission: rawMax,
      couponDiscountPct: Number(couponDiscountPct),
    });
    res.json(breakdown);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid fee calculation input.' });
  }
});

// Initiate Payment (Strict server-side validation, idempotency, real provider call)
paymentRouter.post('/initiate', requireVerifiedAuth, rateLimit(15, 60_000), async (req: AuthRequest, res) => {
  const { provider, amount, currency = 'USD', description, idempotencyKey, returnUrl, cancelUrl } = req.body ?? {};
  if (!provider || !VALID_PROVIDERS.includes(provider)) {
    res.status(400).json({ error: 'Please select a valid supported payment provider.' });
    return;
  }
  if (!idempotencyKey || typeof idempotencyKey !== 'string' || idempotencyKey.trim().length > 128) {
    res.status(400).json({ error: 'Valid idempotencyKey is required.' });
    return;
  }
  const rawAmount = Number(amount);
  const amountCents = toCents(rawAmount);
  const numericAmount = fromCents(amountCents);
  if (!Number.isFinite(rawAmount) || amountCents < 1 || amountCents > 100_000_000) {
    res.status(400).json({ error: 'Payment amount must be between 0.01 and 1,000,000.00.' });
    return;
  }

  const scopedIdemKey = `${req.user?.uid || 'anon'}:${idempotencyKey.trim()}`;
  const existing = idempotencyStore.get(scopedIdemKey);
  if (existing) {
    if (
      existing.provider !== provider ||
      toCents(existing.amount) !== amountCents ||
      existing.currency !== String(currency).toUpperCase()
    ) {
      res.status(409).json({ error: 'Idempotency key already used with different payment parameters.' });
      return;
    }
    res.json({ deduplicated: true, ...existing });
    return;
  }

  const cfg = providerConfigs[provider as ProviderId];
  if (!cfg.enabled) {
    res.status(400).json({
      error: `${provider.toUpperCase()} is currently disabled. Please choose another enabled payment method or contact the administrator.`,
      code: 'PROVIDER_DISABLED',
    });
    return;
  }

  const origin = resolveRequestOrigin(req);
  const safeReturn = isSameOriginHttpUrl(returnUrl, origin) ? returnUrl : `${origin}/dashboard?payment=success`;
  const safeCancel = isSameOriginHttpUrl(cancelUrl, origin) ? cancelUrl : `${origin}/dashboard?payment=cancelled`;
  const reference = `AFL-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;

  if (provider === 'stripe') {
    const secret = unsealSecret(cfg.stripeSecretKeyEnc || '');
    if (!secret) {
      res.status(400).json({
        error: 'Stripe payment credentials are not configured yet by the platform administrator. Live and sandbox checkouts require valid Stripe keys.',
        code: 'PROVIDER_NOT_CONFIGURED',
      });
      return;
    }
    try {
      const params = new URLSearchParams({
        mode: 'payment',
        success_url: `${safeReturn}&provider=stripe&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: safeCancel,
        'line_items[0][price_data][currency]': String(currency).toLowerCase(),
        'line_items[0][price_data][product_data][name]': String(description || 'Afro-Lancers.com Payment').slice(0, 120),
        'line_items[0][price_data][unit_amount]': String(Math.round(numericAmount * 100)),
        'line_items[0][quantity]': '1',
        client_reference_id: reference,
      });
      const resp = await fetch('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secret}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          'Idempotency-Key': idempotencyKey,
        },
        body: params.toString(),
      });
      const json = (await resp.json()) as { id?: string; url?: string; error?: { message?: string } };
      if (!resp.ok || !json.url) {
        res.status(400).json({ error: json.error?.message || 'Failed to create Stripe checkout session.' });
        return;
      }
      const record = {
        status: 'pending',
        provider: 'stripe',
        amount: numericAmount,
        currency: String(currency).toUpperCase(),
        checkoutUrl: json.url,
        reference: json.id || reference,
        createdAt: new Date().toISOString(),
      };
      recordIdempotency(scopedIdemKey, record);
      res.json(record);
      return;
    } catch (e) {
      res.status(502).json({ error: e instanceof Error ? e.message : 'Stripe request failed.' });
      return;
    }
  }

  if (provider === 'paypal') {
    const clientId = cfg.paypalClientId || '';
    const secret = unsealSecret(cfg.paypalClientSecretEnc || '');
    if (!clientId || !secret) {
      res.status(400).json({
        error: 'PayPal credentials are not configured yet by the platform administrator.',
        code: 'PROVIDER_NOT_CONFIGURED',
      });
      return;
    }
    const baseUrl = cfg.mode === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
    try {
      const authHeader = Buffer.from(`${clientId}:${secret}`).toString('base64');
      const tokenResp = await fetch(`${baseUrl}/v1/oauth2/token`, {
        method: 'POST',
        headers: { Authorization: `Basic ${authHeader}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'grant_type=client_credentials',
      });
      const tokenJson = (await tokenResp.json()) as { access_token?: string };
      if (!tokenResp.ok || !tokenJson.access_token) {
        res.status(400).json({ error: 'PayPal authentication failed. Verify sandbox/live credentials.' });
        return;
      }
      const orderResp = await fetch(`${baseUrl}/v2/checkout/orders`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenJson.access_token}`,
          'Content-Type': 'application/json',
          'PayPal-Request-Id': idempotencyKey,
        },
        body: JSON.stringify({
          intent: 'CAPTURE',
          purchase_units: [{ reference_id: reference, description: String(description || 'Afro-Lancers.com').slice(0, 120), amount: { currency_code: String(currency).toUpperCase(), value: numericAmount.toFixed(2) } }],
          application_context: { return_url: `${safeReturn}&provider=paypal`, cancel_url: safeCancel },
        }),
      });
      const orderJson = (await orderResp.json()) as { id?: string; links?: Array<{ rel: string; href: string }> };
      const approveUrl = orderJson.links?.find((l) => l.rel === 'approve')?.href;
      if (!orderResp.ok || !approveUrl) {
        res.status(400).json({ error: 'Failed to create PayPal order.' });
        return;
      }
      const record = {
        status: 'pending',
        provider: 'paypal',
        amount: numericAmount,
        currency: String(currency).toUpperCase(),
        checkoutUrl: approveUrl,
        reference: orderJson.id || reference,
        createdAt: new Date().toISOString(),
      };
      recordIdempotency(scopedIdemKey, record);
      res.json(record);
      return;
    } catch (e) {
      res.status(502).json({ error: e instanceof Error ? e.message : 'PayPal request failed.' });
      return;
    }
  }

  if (provider === 'paynow') {
    const intId = cfg.paynowIntegrationId || '';
    const intKey = unsealSecret(cfg.paynowIntegrationKeyEnc || '');
    if (!intId || !intKey) {
      res.status(400).json({
        error: 'Paynow Integration ID & Key are not configured yet by the platform administrator.',
        code: 'PROVIDER_NOT_CONFIGURED',
      });
      return;
    }
    const merchantEmail = (cfg.paynowMerchantEmail || process.env.PAYNOW_MERCHANT_EMAIL || '').trim();
    const resolveAuthEmail = () => {
      // Paynow test-mode integration IDs reject any authemail that does not match the merchant's registered email.
      if (cfg.mode !== 'live') return merchantEmail;
      return (req.user?.email || merchantEmail).trim();
    };

    const sendPaynowInitiate = async (authEmail: string) => {
      const fields: Record<string, string> = {
        id: intId,
        reference,
        amount: numericAmount.toFixed(2),
        additionalinfo: String(description || 'Afro-Lancers.com').slice(0, 120),
        returnurl: cfg.paynowReturnUrl || safeReturn,
        resulturl: cfg.paynowResultUrl || `${origin}/api/payments/webhooks/paynow`,
      };
      if (authEmail) {
        fields.authemail = authEmail;
      }
      fields.status = 'Message';
      const concatStr = Object.values(fields).join('') + intKey;
      const hash = crypto.createHash('sha512').update(concatStr).digest('hex').toUpperCase();
      fields.hash = hash;

      const resp = await fetch('https://www.paynow.co.zw/interface/initiatetransaction', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(fields).toString(),
        signal: AbortSignal.timeout(10_000),
      });
      const bodyText = await resp.text();
      return new URLSearchParams(bodyText);
    };

    try {
      const initialAuthEmail = resolveAuthEmail();
      let parsed = await sendPaynowInitiate(initialAuthEmail);
      let browserUrl = parsed.get('browserurl');
      const errText = parsed.get('error') || '';

      // If a test-mode Integration ID was used while mode was set to live, retry once without authemail.
      if (
        (parsed.get('status')?.toLowerCase() !== 'ok' || !browserUrl) &&
        initialAuthEmail &&
        /test mode/i.test(errText) &&
        /authemail/i.test(errText)
      ) {
        parsed = await sendPaynowInitiate('');
        browserUrl = parsed.get('browserurl');
      }

      if (parsed.get('status')?.toLowerCase() !== 'ok' || !browserUrl) {
        res.status(400).json({ error: parsed.get('error') || 'Paynow transaction initiation failed.' });
        return;
      }
      const record = {
        status: 'pending',
        provider: 'paynow',
        amount: numericAmount,
        currency: String(currency).toUpperCase(),
        checkoutUrl: browserUrl,
        pollUrl: parsed.get('pollurl') || undefined,
        reference,
        createdAt: new Date().toISOString(),
      };
      recordIdempotency(scopedIdemKey, record);
      res.json(record);
      return;
    } catch (e) {
      res.status(502).json({ error: e instanceof Error ? e.message : 'Paynow request failed.' });
      return;
    }
  }

  if (provider === 'paystack') {
    const secret = unsealSecret(cfg.paystackSecretKeyEnc || '');
    if (!secret) {
      res.status(400).json({
        error: 'Paystack credentials are not configured yet by the platform administrator.',
        code: 'PROVIDER_NOT_CONFIGURED',
      });
      return;
    }
    try {
      const resp = await fetch('https://api.paystack.co/transaction/initialize', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secret}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: req.user?.email || 'customer@afro-lancers.com',
          amount: Math.round(numericAmount * 100),
          currency: String(currency).toUpperCase(),
          reference,
          callback_url: `${safeReturn}${safeReturn.includes('?') ? '&' : '?'}provider=paystack`,
          metadata: {
            description: String(description || 'Afro-Lancers.com Payment').slice(0, 120),
            idempotencyKey,
          },
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await resp.json()) as {
        status?: boolean;
        message?: string;
        data?: { authorization_url?: string; reference?: string };
      };
      if (!resp.ok || !json.status || !json.data?.authorization_url) {
        res.status(400).json({ error: json.message || 'Failed to initialize Paystack transaction.' });
        return;
      }
      const record = {
        status: 'pending',
        provider: 'paystack',
        amount: numericAmount,
        currency: String(currency).toUpperCase(),
        checkoutUrl: json.data.authorization_url,
        reference: json.data.reference || reference,
        createdAt: new Date().toISOString(),
      };
      recordIdempotency(scopedIdemKey, record);
      res.json(record);
      return;
    } catch (e) {
      res.status(502).json({ error: e instanceof Error ? e.message : 'Paystack request failed.' });
      return;
    }
  }

  if (provider === 'flutterwave') {
    const secret = unsealSecret(cfg.flutterwaveSecretKeyEnc || '');
    if (!secret) {
      res.status(400).json({
        error: 'Flutterwave credentials are not configured yet by the platform administrator.',
        code: 'PROVIDER_NOT_CONFIGURED',
      });
      return;
    }
    try {
      const resp = await fetch('https://api.flutterwave.com/v3/payments', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secret}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          tx_ref: reference,
          amount: Number(numericAmount.toFixed(2)),
          currency: String(currency).toUpperCase(),
          redirect_url: `${safeReturn}${safeReturn.includes('?') ? '&' : '?'}provider=flutterwave`,
          customer: {
            email: req.user?.email || 'customer@afro-lancers.com',
            name: req.user?.name || 'Afro-Lancers Member',
          },
          customizations: {
            title: 'Afro-Lancers.com',
            description: String(description || 'Marketplace Payment').slice(0, 120),
          },
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await resp.json()) as {
        status?: string;
        message?: string;
        data?: { link?: string };
      };
      if (!resp.ok || json.status !== 'success' || !json.data?.link) {
        res.status(400).json({ error: json.message || 'Failed to initiate Flutterwave checkout.' });
        return;
      }
      const record = {
        status: 'pending',
        provider: 'flutterwave',
        amount: numericAmount,
        currency: String(currency).toUpperCase(),
        checkoutUrl: json.data.link,
        reference,
        createdAt: new Date().toISOString(),
      };
      recordIdempotency(scopedIdemKey, record);
      res.json(record);
      return;
    } catch (e) {
      res.status(502).json({ error: e instanceof Error ? e.message : 'Flutterwave request failed.' });
      return;
    }
  }

  if (provider === 'dpo') {
    const companyToken = unsealSecret(cfg.dpoCompanyTokenEnc || '');
    const serviceType = (cfg.dpoServiceType || '').trim();
    if (!companyToken || !serviceType) {
      res.status(400).json({
        error: 'DPO Pay credentials are not configured yet by the platform administrator.',
        code: 'PROVIDER_NOT_CONFIGURED',
      });
      return;
    }
    const serviceDate = new Date().toISOString().slice(0, 16).replace('T', ' ').replace(/-/g, '/');
    const xmlBody = `<?xml version="1.0" encoding="utf-8"?>
<API3G>
  <CompanyToken>${escapeXml(companyToken)}</CompanyToken>
  <Request>createToken</Request>
  <Transaction>
    <PaymentAmount>${escapeXml(numericAmount.toFixed(2))}</PaymentAmount>
    <PaymentCurrency>${escapeXml(String(currency).toUpperCase())}</PaymentCurrency>
    <CompanyRef>${escapeXml(reference)}</CompanyRef>
    <RedirectURL>${escapeXml(`${safeReturn}${safeReturn.includes('?') ? '&' : '?'}provider=dpo`)}</RedirectURL>
    <BackURL>${escapeXml(safeCancel)}</BackURL>
    <CompanyRefUnique>1</CompanyRefUnique>
    <PTL>5</PTL>
  </Transaction>
  <Services>
    <Service>
      <ServiceType>${escapeXml(serviceType)}</ServiceType>
      <ServiceDescription>${escapeXml(String(description || 'Afro-Lancers.com Payment').slice(0, 120))}</ServiceDescription>
      <ServiceDate>${escapeXml(serviceDate)}</ServiceDate>
    </Service>
  </Services>
</API3G>`;
    try {
      const resp = await fetch('https://secure.3gdirectpay.com/API/v6/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/xml' },
        body: xmlBody,
        signal: AbortSignal.timeout(10_000),
      });
      const text = await resp.text();
      const resultMatch = text.match(/<Result>([^<]+)<\/Result>/);
      const tokenMatch = text.match(/<TransToken>([^<]+)<\/TransToken>/);
      const explainMatch = text.match(/<ResultExplanation>([^<]+)<\/ResultExplanation>/);
      if (!resp.ok || resultMatch?.[1] !== '000' || !tokenMatch?.[1]) {
        res.status(400).json({ error: explainMatch?.[1] || 'Failed to initiate DPO Pay transaction.' });
        return;
      }
      const transToken = tokenMatch[1].trim();
      const record = {
        status: 'pending',
        provider: 'dpo',
        amount: numericAmount,
        currency: String(currency).toUpperCase(),
        checkoutUrl: `https://secure.3gdirectpay.com/payv2.php?ID=${encodeURIComponent(transToken)}`,
        reference: transToken,
        createdAt: new Date().toISOString(),
      };
      recordIdempotency(scopedIdemKey, record);
      res.json(record);
      return;
    } catch (e) {
      res.status(502).json({ error: e instanceof Error ? e.message : 'DPO Pay request failed.' });
      return;
    }
  }

  if (provider === 'adyen') {
    const apiKey = unsealSecret(cfg.adyenApiKeyEnc || '');
    const merchant = cfg.adyenMerchantAccount || '';
    const baseUrl = resolveAdyenBaseUrl(cfg.mode, cfg.adyenLiveUrlPrefix);
    if (!apiKey || !merchant || !baseUrl) {
      res.status(400).json({
        error: 'Adyen credentials (and live prefix for live mode) are not configured yet.',
        code: 'PROVIDER_NOT_CONFIGURED',
      });
      return;
    }
    try {
      const cur = String(currency).toUpperCase();
      const resp = await fetch(`${baseUrl}/paymentLinks`, {
        method: 'POST',
        headers: {
          'x-api-key': apiKey,
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          merchantAccount: merchant,
          reference,
          amount: { value: toMinorUnits(numericAmount, cur), currency: cur },
          description: String(description || 'Afro-Lancers.com Payment').slice(0, 120),
          returnUrl: `${safeReturn}${safeReturn.includes('?') ? '&' : '?'}provider=adyen`,
          shopperEmail: req.user?.email || undefined,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await resp.json()) as { id?: string; url?: string; message?: string };
      if (!resp.ok || !json.url) {
        res.status(400).json({ error: json.message || 'Failed to create Adyen payment link.' });
        return;
      }
      const record = {
        status: 'pending',
        provider: 'adyen',
        amount: numericAmount,
        currency: cur,
        checkoutUrl: json.url,
        reference: json.id || reference,
        createdAt: new Date().toISOString(),
      };
      recordIdempotency(scopedIdemKey, record);
      res.json(record);
      return;
    } catch (e) {
      res.status(502).json({ error: e instanceof Error ? e.message : 'Adyen request failed.' });
      return;
    }
  }

  if (provider === 'dlocal') {
    const xLogin = cfg.dlocalXLogin || '';
    const xTransKey = unsealSecret(cfg.dlocalXTransKeyEnc || '');
    const secretKey = unsealSecret(cfg.dlocalSecretKeyEnc || '');
    if (!xLogin || !xTransKey || !secretKey) {
      res.status(400).json({
        error: 'dLocal credentials are not configured yet by the platform administrator.',
        code: 'PROVIDER_NOT_CONFIGURED',
      });
      return;
    }
    const baseUrl = cfg.mode === 'live' ? 'https://api.dlocal.com' : 'https://sandbox.dlocal.com';
    const xDate = new Date().toISOString();
    const bodyObj = {
      amount: Number(numericAmount.toFixed(2)),
      currency: String(currency).toUpperCase(),
      country: 'BR',
      payment_method_flow: 'REDIRECT',
      order_id: reference,
      description: String(description || 'Afro-Lancers.com Payment').slice(0, 100),
      notification_url: `${origin}/api/payments/webhooks/dlocal`,
      callback_url: `${safeReturn}${safeReturn.includes('?') ? '&' : '?'}provider=dlocal`,
      payer: {
        name: req.user?.name || 'Afro-Lancers Member',
        email: req.user?.email || 'customer@afro-lancers.com',
      },
    };
    const bodyStr = JSON.stringify(bodyObj);
    const sig = computeDlocalSignature(xLogin, xDate, bodyStr, secretKey);
    try {
      const resp = await fetch(`${baseUrl}/payments`, {
        method: 'POST',
        headers: {
          'X-Date': xDate,
          'X-Login': xLogin,
          'X-Trans-Key': xTransKey,
          Authorization: `V2-HMAC-SHA256, Signature: ${sig}`,
          'Content-Type': 'application/json',
        },
        body: bodyStr,
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await resp.json()) as { id?: string; redirect_url?: string; message?: string };
      if (!resp.ok || !json.redirect_url) {
        res.status(400).json({ error: json.message || 'Failed to initiate dLocal checkout.' });
        return;
      }
      const record = {
        status: 'pending',
        provider: 'dlocal',
        amount: numericAmount,
        currency: String(currency).toUpperCase(),
        checkoutUrl: json.redirect_url,
        reference: json.id || reference,
        createdAt: new Date().toISOString(),
      };
      recordIdempotency(scopedIdemKey, record);
      res.json(record);
      return;
    } catch (e) {
      res.status(502).json({ error: e instanceof Error ? e.message : 'dLocal request failed.' });
      return;
    }
  }

  if (provider === 'razorpay') {
    const keyId = cfg.razorpayKeyId || '';
    const keySecret = unsealSecret(cfg.razorpayKeySecretEnc || '');
    if (!keyId || !keySecret) {
      res.status(400).json({
        error: 'Razorpay credentials are not configured yet by the platform administrator.',
        code: 'PROVIDER_NOT_CONFIGURED',
      });
      return;
    }
    try {
      const cur = String(currency).toUpperCase();
      const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
      const resp = await fetch('https://api.razorpay.com/v1/payment_links', {
        method: 'POST',
        headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: toMinorUnits(numericAmount, cur),
          currency: cur,
          reference_id: reference,
          description: String(description || 'Afro-Lancers.com Payment').slice(0, 120),
          customer: {
            name: req.user?.name || 'Afro-Lancers Member',
            email: req.user?.email || 'customer@afro-lancers.com',
          },
          callback_url: `${safeReturn}${safeReturn.includes('?') ? '&' : '?'}provider=razorpay`,
          callback_method: 'get',
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await resp.json()) as { id?: string; short_url?: string; error?: { description?: string } };
      if (!resp.ok || !json.short_url) {
        res.status(400).json({ error: json.error?.description || 'Failed to create Razorpay payment link.' });
        return;
      }
      const record = {
        status: 'pending',
        provider: 'razorpay',
        amount: numericAmount,
        currency: cur,
        checkoutUrl: json.short_url,
        reference: json.id || reference,
        createdAt: new Date().toISOString(),
      };
      recordIdempotency(scopedIdemKey, record);
      res.json(record);
      return;
    } catch (e) {
      res.status(502).json({ error: e instanceof Error ? e.message : 'Razorpay request failed.' });
      return;
    }
  }

  if (provider === 'xendit') {
    const secretKey = unsealSecret(cfg.xenditSecretKeyEnc || '');
    if (!secretKey) {
      res.status(400).json({
        error: 'Xendit credentials are not configured yet by the platform administrator.',
        code: 'PROVIDER_NOT_CONFIGURED',
      });
      return;
    }
    try {
      const cur = String(currency).toUpperCase();
      const auth = Buffer.from(`${secretKey}:`).toString('base64');
      const resp = await fetch('https://api.xendit.co/v2/invoices', {
        method: 'POST',
        headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          external_id: reference,
          amount: Number(numericAmount.toFixed(2)),
          currency: cur,
          description: String(description || 'Afro-Lancers.com Payment').slice(0, 120),
          payer_email: req.user?.email || 'customer@afro-lancers.com',
          success_redirect_url: `${safeReturn}${safeReturn.includes('?') ? '&' : '?'}provider=xendit`,
          failure_redirect_url: safeCancel,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await resp.json()) as { id?: string; invoice_url?: string; message?: string };
      if (!resp.ok || !json.invoice_url) {
        res.status(400).json({ error: json.message || 'Failed to create Xendit invoice.' });
        return;
      }
      const record = {
        status: 'pending',
        provider: 'xendit',
        amount: numericAmount,
        currency: cur,
        checkoutUrl: json.invoice_url,
        reference: json.id || reference,
        createdAt: new Date().toISOString(),
      };
      recordIdempotency(scopedIdemKey, record);
      res.json(record);
      return;
    } catch (e) {
      res.status(502).json({ error: e instanceof Error ? e.message : 'Xendit request failed.' });
      return;
    }
  }

  if (provider === 'airwallex') {
    const token = await getAirwallexBearerToken(cfg);
    if (!token) {
      res.status(400).json({
        error: 'Airwallex credentials are not configured or could not authenticate.',
        code: 'PROVIDER_NOT_CONFIGURED',
      });
      return;
    }
    const baseUrl = cfg.mode === 'live' ? 'https://api.airwallex.com' : 'https://api-demo.airwallex.com';
    const cur = String(currency).toUpperCase();
    try {
      const resp = await fetch(`${baseUrl}/api/v1/pa/payment_links/create`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          request_id: idempotencyKey,
          amount: Number(numericAmount.toFixed(2)),
          currency: cur,
          reusable: false,
          title: String(description || 'Afro-Lancers.com Payment').slice(0, 120),
          reference,
          default_currency: cur,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await resp.json()) as { id?: string; url?: string; message?: string };
      if (!resp.ok || !json.url) {
        res.status(400).json({ error: json.message || 'Failed to create Airwallex payment link.' });
        return;
      }
      const record = {
        status: 'pending',
        provider: 'airwallex',
        amount: numericAmount,
        currency: cur,
        checkoutUrl: json.url,
        reference: json.id || reference,
        createdAt: new Date().toISOString(),
      };
      recordIdempotency(scopedIdemKey, record);
      res.json(record);
      return;
    } catch (e) {
      res.status(502).json({ error: e instanceof Error ? e.message : 'Airwallex request failed.' });
      return;
    }
  }

  if (provider === 'pesapal') {
    const token = await getPesapalBearerToken(cfg);
    if (!token) {
      res.status(400).json({
        error: 'Pesapal credentials are not configured or could not authenticate.',
        code: 'PROVIDER_NOT_CONFIGURED',
      });
      return;
    }
    const baseUrl = getPesapalBaseUrl(cfg.mode);
    const cur = String(currency).toUpperCase();
    try {
      let ipnId = (cfg.pesapalIpnId || '').trim();
      if (!ipnId) {
        const regResp = await fetch(`${baseUrl}/api/URLSetup/RegisterIPN`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            url: `${origin}/api/payments/webhooks/pesapal`,
            ipn_notification_type: 'POST',
          }),
          signal: AbortSignal.timeout(10_000),
        });
        const regJson = (await regResp.json()) as { ipn_id?: string };
        if (regResp.ok && regJson.ipn_id) {
          ipnId = regJson.ipn_id.trim();
          cfg.pesapalIpnId = ipnId;
        }
      }
      if (!ipnId) {
        res.status(400).json({
          error: 'Pesapal IPN ID is required. Configure it in Admin → Payments → Pesapal or ensure APP_URL is reachable.',
        });
        return;
      }

      const [firstName, ...restName] = String(req.user?.name || 'Afro-Lancers Member').trim().split(/\s+/);
      const resp = await fetch(`${baseUrl}/api/Transactions/SubmitOrderRequest`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          id: reference,
          currency: cur,
          amount: Number(numericAmount.toFixed(2)),
          description: String(description || 'Afro-Lancers.com Payment').slice(0, 100),
          callback_url: `${safeReturn}${safeReturn.includes('?') ? '&' : '?'}provider=pesapal`,
          notification_id: ipnId,
          billing_address: {
            email_address: req.user?.email || 'customer@afro-lancers.com',
            first_name: firstName || 'Afro-Lancers',
            last_name: restName.join(' ') || 'Member',
          },
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await resp.json()) as {
        order_tracking_id?: string;
        redirect_url?: string;
        error?: { message?: string };
      };
      if (!resp.ok || !json.redirect_url) {
        res.status(400).json({ error: json.error?.message || 'Failed to initiate Pesapal checkout.' });
        return;
      }
      const record = {
        status: 'pending',
        provider: 'pesapal',
        amount: numericAmount,
        currency: cur,
        checkoutUrl: json.redirect_url,
        reference: json.order_tracking_id || reference,
        createdAt: new Date().toISOString(),
      };
      recordIdempotency(scopedIdemKey, record);
      res.json(record);
      return;
    } catch (e) {
      res.status(502).json({ error: e instanceof Error ? e.message : 'Pesapal request failed.' });
      return;
    }
  }

  if (provider === 'pesepay') {
    const intKey = unsealSecret(cfg.pesepayIntegrationKeyEnc || '');
    const encKey = unsealSecret(cfg.pesepayEncryptionKeyEnc || '');
    if (!intKey || !encKey || encKey.length !== 32) {
      res.status(400).json({
        error: 'Pesepay Integration Key and 32-character Encryption Key are not configured.',
        code: 'PROVIDER_NOT_CONFIGURED',
      });
      return;
    }
    const cur = String(currency).toUpperCase();
    try {
      const payload = encryptPesepayPayload(
        {
          amountDetails: {
            amount: Number(numericAmount.toFixed(2)),
            currencyCode: cur,
          },
          reasonForPayment: String(description || 'Afro-Lancers.com Payment').slice(0, 100),
          resultUrl: `${origin}/api/payments/webhooks/pesepay`,
          returnUrl: `${safeReturn}${safeReturn.includes('?') ? '&' : '?'}provider=pesepay`,
          merchantReference: reference,
        },
        encKey,
      );
      const resp = await fetch(`${PESEPAY_BASE_URL}/payments/initiate`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: intKey,
        },
        body: JSON.stringify({ payload }),
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await resp.json()) as { payload?: string; message?: string };
      if (!resp.ok || !json.payload) {
        res.status(400).json({ error: json.message || 'Failed to initiate Pesepay checkout.' });
        return;
      }
      const decoded = decryptPesepayPayload<{
        referenceNumber?: string;
        pollUrl?: string;
        redirectUrl?: string;
      }>(json.payload, encKey);
      if (!decoded.redirectUrl) {
        res.status(400).json({ error: 'Pesepay did not return a checkout redirect URL.' });
        return;
      }
      const record = {
        status: 'pending',
        provider: 'pesepay',
        amount: numericAmount,
        currency: cur,
        checkoutUrl: decoded.redirectUrl,
        pollUrl: decoded.pollUrl,
        reference: decoded.referenceNumber || reference,
        createdAt: new Date().toISOString(),
      };
      recordIdempotency(scopedIdemKey, record);
      res.json(record);
      return;
    } catch (e) {
      res.status(502).json({ error: e instanceof Error ? e.message : 'Pesepay request failed.' });
      return;
    }
  }
});

// Server-side Payment Verification (Never trusts browser redirect alone)
paymentRouter.post('/verify', requireVerifiedAuth, async (req: AuthRequest, res) => {
  const { provider, reference, pollUrl } = req.body ?? {};
  if (!provider || !reference || typeof reference !== 'string') {
    res.status(400).json({ error: 'Provider and payment reference are required.' });
    return;
  }

  if (provider === 'stripe') {
    const secret = unsealSecret(providerConfigs.stripe.stripeSecretKeyEnc || '');
    if (!secret) {
      res.status(400).json({ verified: false, error: 'Stripe not configured.' });
      return;
    }
    try {
      const resp = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(reference)}`, {
        headers: { Authorization: `Bearer ${secret}` },
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await resp.json()) as { payment_status?: string; id?: string };
      const verified = resp.ok && json.payment_status === 'paid';
      res.json({ verified, status: json.payment_status || 'unknown', providerTxId: json.id });
    } catch {
      res.status(502).json({ verified: false, error: 'Could not reach Stripe verification service.' });
    }
    return;
  }

  if (provider === 'paypal') {
    const clientId = providerConfigs.paypal.paypalClientId || '';
    const secret = unsealSecret(providerConfigs.paypal.paypalClientSecretEnc || '');
    if (!clientId || !secret) {
      res.status(400).json({ verified: false, error: 'PayPal not configured.' });
      return;
    }
    const baseUrl = providerConfigs.paypal.mode === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
    try {
      const authHeader = Buffer.from(`${clientId}:${secret}`).toString('base64');
      const tokenResp = await fetch(`${baseUrl}/v1/oauth2/token`, {
        method: 'POST',
        headers: { Authorization: `Basic ${authHeader}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'grant_type=client_credentials',
        signal: AbortSignal.timeout(10_000),
      });
      const tokenJson = (await tokenResp.json()) as { access_token?: string };
      if (!tokenResp.ok || !tokenJson.access_token) {
        res.status(400).json({ verified: false, error: 'PayPal auth failed.' });
        return;
      }
      const checkResp = await fetch(`${baseUrl}/v2/checkout/orders/${encodeURIComponent(reference)}`, {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
        signal: AbortSignal.timeout(10_000),
      });
      const orderJson = (await checkResp.json()) as { status?: string; id?: string };
      const verified = checkResp.ok && orderJson.status === 'COMPLETED';
      res.json({ verified, status: orderJson.status || 'unknown', providerTxId: orderJson.id });
    } catch {
      res.status(502).json({ verified: false, error: 'Could not reach PayPal verification service.' });
    }
    return;
  }

  if (provider === 'paynow') {
    if (!isTrustedPaynowPollUrl(pollUrl)) {
      res.status(400).json({ verified: false, error: 'Valid HTTPS Paynow poll URL required.' });
      return;
    }
    try {
      const resp = await fetch(pollUrl, { method: 'POST', signal: AbortSignal.timeout(10_000) });
      const text = await resp.text();
      const parsed = new URLSearchParams(text);
      const status = parsed.get('status')?.toLowerCase() || 'unknown';
      res.json({ verified: status === 'paid', status, providerTxId: parsed.get('paynowreference') || reference });
    } catch {
      res.status(502).json({ verified: false, error: 'Could not reach Paynow poll service.' });
    }
    return;
  }

  if (provider === 'paystack') {
    const secret = unsealSecret(providerConfigs.paystack.paystackSecretKeyEnc || '');
    if (!secret) {
      res.status(400).json({ verified: false, error: 'Paystack not configured.' });
      return;
    }
    try {
      const resp = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
        headers: { Authorization: `Bearer ${secret}` },
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await resp.json()) as {
        status?: boolean;
        data?: { status?: string; id?: number | string; reference?: string };
      };
      const verified = Boolean(resp.ok && json.status && json.data?.status === 'success');
      res.json({
        verified,
        status: json.data?.status || 'unknown',
        providerTxId: json.data?.id ? String(json.data.id) : json.data?.reference || reference,
      });
    } catch {
      res.status(502).json({ verified: false, error: 'Could not reach Paystack verification service.' });
    }
    return;
  }

  if (provider === 'flutterwave') {
    const secret = unsealSecret(providerConfigs.flutterwave.flutterwaveSecretKeyEnc || '');
    if (!secret) {
      res.status(400).json({ verified: false, error: 'Flutterwave not configured.' });
      return;
    }
    try {
      const resp = await fetch(
        `https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(reference)}`,
        {
          headers: { Authorization: `Bearer ${secret}` },
          signal: AbortSignal.timeout(10_000),
        },
      );
      const json = (await resp.json()) as {
        status?: string;
        data?: { status?: string; id?: number | string; tx_ref?: string };
      };
      const verified = Boolean(resp.ok && json.status === 'success' && json.data?.status === 'successful');
      res.json({
        verified,
        status: json.data?.status || 'unknown',
        providerTxId: json.data?.id ? String(json.data.id) : json.data?.tx_ref || reference,
      });
    } catch {
      res.status(502).json({ verified: false, error: 'Could not reach Flutterwave verification service.' });
    }
    return;
  }

  if (provider === 'dpo') {
    const companyToken = unsealSecret(providerConfigs.dpo.dpoCompanyTokenEnc || '');
    if (!companyToken) {
      res.status(400).json({ verified: false, error: 'DPO Pay not configured.' });
      return;
    }
    try {
      const xml = `<?xml version="1.0" encoding="utf-8"?><API3G><CompanyToken>${escapeXml(companyToken)}</CompanyToken><Request>verifyToken</Request><TransactionToken>${escapeXml(reference)}</TransactionToken></API3G>`;
      const resp = await fetch('https://secure.3gdirectpay.com/API/v6/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/xml' },
        body: xml,
        signal: AbortSignal.timeout(10_000),
      });
      const text = await resp.text();
      const resultMatch = text.match(/<Result>([^<]+)<\/Result>/);
      const transRefMatch = text.match(/<TransactionRef>([^<]+)<\/TransactionRef>/);
      const verified = resp.ok && resultMatch?.[1] === '000';
      res.json({ verified, status: resultMatch?.[1] || 'unknown', providerTxId: transRefMatch?.[1] || reference });
    } catch {
      res.status(502).json({ verified: false, error: 'Could not reach DPO Pay verification service.' });
    }
    return;
  }

  if (provider === 'adyen') {
    const apiKey = unsealSecret(providerConfigs.adyen.adyenApiKeyEnc || '');
    const baseUrl = resolveAdyenBaseUrl(providerConfigs.adyen.mode, providerConfigs.adyen.adyenLiveUrlPrefix);
    if (!apiKey || !baseUrl) {
      res.status(400).json({ verified: false, error: 'Adyen not configured.' });
      return;
    }
    try {
      const resp = await fetch(`${baseUrl}/paymentLinks/${encodeURIComponent(reference)}`, {
        headers: { 'x-api-key': apiKey },
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await resp.json()) as { status?: string; id?: string };
      const verified = resp.ok && json.status === 'completed';
      res.json({ verified, status: json.status || 'unknown', providerTxId: json.id || reference });
    } catch {
      res.status(502).json({ verified: false, error: 'Could not reach Adyen verification service.' });
    }
    return;
  }

  if (provider === 'dlocal') {
    const xLogin = providerConfigs.dlocal.dlocalXLogin || '';
    const xTransKey = unsealSecret(providerConfigs.dlocal.dlocalXTransKeyEnc || '');
    const secretKey = unsealSecret(providerConfigs.dlocal.dlocalSecretKeyEnc || '');
    if (!xLogin || !xTransKey || !secretKey) {
      res.status(400).json({ verified: false, error: 'dLocal not configured.' });
      return;
    }
    const baseUrl = providerConfigs.dlocal.mode === 'live' ? 'https://api.dlocal.com' : 'https://sandbox.dlocal.com';
    const xDate = new Date().toISOString();
    const sig = computeDlocalSignature(xLogin, xDate, '', secretKey);
    try {
      const resp = await fetch(`${baseUrl}/payments/${encodeURIComponent(reference)}`, {
        headers: {
          'X-Date': xDate,
          'X-Login': xLogin,
          'X-Trans-Key': xTransKey,
          Authorization: `V2-HMAC-SHA256, Signature: ${sig}`,
        },
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await resp.json()) as { status?: string; id?: string };
      const verified = resp.ok && json.status === 'PAID';
      res.json({ verified, status: json.status || 'unknown', providerTxId: json.id || reference });
    } catch {
      res.status(502).json({ verified: false, error: 'Could not reach dLocal verification service.' });
    }
    return;
  }

  if (provider === 'razorpay') {
    const keyId = providerConfigs.razorpay.razorpayKeyId || '';
    const keySecret = unsealSecret(providerConfigs.razorpay.razorpayKeySecretEnc || '');
    if (!keyId || !keySecret) {
      res.status(400).json({ verified: false, error: 'Razorpay not configured.' });
      return;
    }
    try {
      const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
      const resp = await fetch(`https://api.razorpay.com/v1/payment_links/${encodeURIComponent(reference)}`, {
        headers: { Authorization: `Basic ${auth}` },
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await resp.json()) as { status?: string; id?: string };
      const verified = resp.ok && json.status === 'paid';
      res.json({ verified, status: json.status || 'unknown', providerTxId: json.id || reference });
    } catch {
      res.status(502).json({ verified: false, error: 'Could not reach Razorpay verification service.' });
    }
    return;
  }

  if (provider === 'xendit') {
    const secretKey = unsealSecret(providerConfigs.xendit.xenditSecretKeyEnc || '');
    if (!secretKey) {
      res.status(400).json({ verified: false, error: 'Xendit not configured.' });
      return;
    }
    try {
      const auth = Buffer.from(`${secretKey}:`).toString('base64');
      const resp = await fetch(`https://api.xendit.co/v2/invoices/${encodeURIComponent(reference)}`, {
        headers: { Authorization: `Basic ${auth}` },
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await resp.json()) as { status?: string; id?: string };
      const verified = resp.ok && (json.status === 'PAID' || json.status === 'SETTLED');
      res.json({ verified, status: json.status || 'unknown', providerTxId: json.id || reference });
    } catch {
      res.status(502).json({ verified: false, error: 'Could not reach Xendit verification service.' });
    }
    return;
  }

  if (provider === 'airwallex') {
    const token = await getAirwallexBearerToken(providerConfigs.airwallex);
    if (!token) {
      res.status(400).json({ verified: false, error: 'Airwallex not configured.' });
      return;
    }
    const baseUrl =
      providerConfigs.airwallex.mode === 'live' ? 'https://api.airwallex.com' : 'https://api-demo.airwallex.com';
    try {
      const resp = await fetch(`${baseUrl}/api/v1/pa/payment_links/${encodeURIComponent(reference)}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await resp.json()) as { status?: string; id?: string };
      const verified = resp.ok && json.status === 'PAID';
      res.json({ verified, status: json.status || 'unknown', providerTxId: json.id || reference });
    } catch {
      res.status(502).json({ verified: false, error: 'Could not reach Airwallex verification service.' });
    }
    return;
  }

  if (provider === 'pesapal') {
    const token = await getPesapalBearerToken(providerConfigs.pesapal);
    if (!token) {
      res.status(400).json({ verified: false, error: 'Pesapal not configured.' });
      return;
    }
    try {
      const result = await fetchPesapalTransactionStatus(providerConfigs.pesapal, token, reference);
      res.json({
        verified: result.verified,
        status: result.status,
        providerTxId: result.confirmationCode || reference,
      });
    } catch {
      res.status(502).json({ verified: false, error: 'Could not reach Pesapal verification service.' });
    }
    return;
  }

  if (provider === 'pesepay') {
    const intKey = unsealSecret(providerConfigs.pesepay.pesepayIntegrationKeyEnc || '');
    const encKey = unsealSecret(providerConfigs.pesepay.pesepayEncryptionKeyEnc || '');
    if (!intKey || !encKey || encKey.length !== 32) {
      res.status(400).json({ verified: false, error: 'Pesepay not configured.' });
      return;
    }
    try {
      const result = await fetchPesepayTransactionStatus(intKey, encKey, reference);
      res.json({
        verified: result.verified,
        status: result.status,
        providerTxId: result.referenceNumber || reference,
      });
    } catch {
      res.status(502).json({ verified: false, error: 'Could not reach Pesepay verification service.' });
    }
    return;
  }

  res.status(400).json({ verified: false, error: 'Unsupported payment provider.' });
});

// Webhook signature verification & deduplication
paymentRouter.post('/webhooks/:provider', async (req: Request, res: Response) => {
  const provider = req.params.provider as ProviderId;
  if (!VALID_PROVIDERS.includes(provider)) {
    res.status(400).json({ error: 'Unsupported webhook provider.' });
    return;
  }

  const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
  let pesepayEventRef = '';

  if (provider === 'stripe') {
    const whSecret = unsealSecret(providerConfigs.stripe.stripeWebhookSecretEnc || '');
    const sigHeader = String(req.headers['stripe-signature'] || '');
    if (!whSecret) {
      res.status(503).json({ error: 'Stripe webhook signing secret is not configured.' });
      return;
    }
    if (!rawBody || !sigHeader || !verifyStripeSignature(rawBody, sigHeader, whSecret)) {
      res.status(401).json({ error: 'Invalid Stripe webhook signature.' });
      return;
    }
  }

  if (provider === 'paynow') {
    const intKey = unsealSecret(providerConfigs.paynow.paynowIntegrationKeyEnc || '');
    const bodyObj = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    if (!intKey) {
      res.status(503).json({ error: 'Paynow integration key is not configured.' });
      return;
    }
    if (!verifyPaynowHash(bodyObj, intKey)) {
      res.status(401).json({ error: 'Invalid Paynow webhook hash.' });
      return;
    }
  }

  if (provider === 'paypal') {
    const transmissionId = String(req.headers['paypal-transmission-id'] || '');
    const transmissionSig = String(req.headers['paypal-transmission-sig'] || '');
    const transmissionTime = String(req.headers['paypal-transmission-time'] || '');
    const certUrl = String(req.headers['paypal-cert-url'] || '');
    const authAlgo = String(req.headers['paypal-auth-algo'] || '');
    const webhookId = providerConfigs.paypal.paypalWebhookId || '';
    const clientId = providerConfigs.paypal.paypalClientId || '';
    const secret = unsealSecret(providerConfigs.paypal.paypalClientSecretEnc || '');

    if (!webhookId || !clientId || !secret) {
      res.status(503).json({ error: 'PayPal webhook ID and API credentials are not configured.' });
      return;
    }
    if (!transmissionId || !transmissionSig || !transmissionTime) {
      res.status(401).json({ error: 'Missing PayPal webhook verification headers.' });
      return;
    }
    try {
      const baseUrl = providerConfigs.paypal.mode === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
      const authHeader = Buffer.from(`${clientId}:${secret}`).toString('base64');
      const tokenResp = await fetch(`${baseUrl}/v1/oauth2/token`, {
        method: 'POST',
        headers: { Authorization: `Basic ${authHeader}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'grant_type=client_credentials',
        signal: AbortSignal.timeout(10_000),
      });
      const tokenJson = (await tokenResp.json()) as { access_token?: string };
      if (!tokenResp.ok || !tokenJson.access_token) {
        res.status(401).json({ error: 'PayPal webhook verification auth failed.' });
        return;
      }
      const verifyResp = await fetch(`${baseUrl}/v1/notifications/verify-webhook-signature`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenJson.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          auth_algo: authAlgo,
          cert_url: certUrl,
          transmission_id: transmissionId,
          transmission_sig: transmissionSig,
          transmission_time: transmissionTime,
          webhook_id: webhookId,
          webhook_event: req.body,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const verifyJson = (await verifyResp.json()) as { verification_status?: string };
      if (!verifyResp.ok || verifyJson.verification_status !== 'SUCCESS') {
        res.status(401).json({ error: 'PayPal webhook signature verification failed.' });
        return;
      }
    } catch {
      res.status(502).json({ error: 'PayPal webhook verification service unavailable.' });
      return;
    }
  }

  if (provider === 'paystack') {
    const secret = unsealSecret(providerConfigs.paystack.paystackSecretKeyEnc || '');
    const sigHeader = String(req.headers['x-paystack-signature'] || '');
    if (!secret) {
      res.status(503).json({ error: 'Paystack secret key is not configured.' });
      return;
    }
    if (!rawBody || !sigHeader || !verifyPaystackSignature(rawBody, sigHeader, secret)) {
      res.status(401).json({ error: 'Invalid Paystack webhook signature.' });
      return;
    }
  }

  if (provider === 'flutterwave') {
    const secHash = unsealSecret(providerConfigs.flutterwave.flutterwaveSecretHashEnc || '');
    const verifHash = String(req.headers['verif-hash'] || '');
    if (!secHash) {
      res.status(503).json({ error: 'Flutterwave webhook secret hash is not configured.' });
      return;
    }
    if (!verifHash || !verifyFlutterwaveHash(verifHash, secHash)) {
      res.status(401).json({ error: 'Invalid Flutterwave webhook hash.' });
      return;
    }
  }

  if (provider === 'dpo') {
    const whSecret = unsealSecret(providerConfigs.dpo.dpoWebhookSecretEnc || '');
    const provided = String(req.headers['x-dpo-webhook-secret'] || '');
    if (!whSecret) {
      res.status(503).json({ error: 'DPO Pay webhook secret is not configured.' });
      return;
    }
    if (!provided || !timingSafeEqualUtf8(provided, whSecret)) {
      res.status(401).json({ error: 'Invalid DPO Pay webhook secret.' });
      return;
    }
  }

  if (provider === 'adyen') {
    const hmacKey = unsealSecret(providerConfigs.adyen.adyenHmacKeyEnc || '');
    if (!hmacKey) {
      res.status(503).json({ error: 'Adyen HMAC key is not configured.' });
      return;
    }
    const items = Array.isArray(req.body?.notificationItems) ? req.body.notificationItems : [];
    const firstItem = items[0]?.NotificationRequestItem as Record<string, unknown> | undefined;
    if (!firstItem || !verifyAdyenHmacSignature(firstItem, hmacKey)) {
      res.status(401).json({ error: 'Invalid Adyen webhook HMAC signature.' });
      return;
    }
  }

  if (provider === 'dlocal') {
    const secretKey = unsealSecret(providerConfigs.dlocal.dlocalSecretKeyEnc || '');
    const xLogin = providerConfigs.dlocal.dlocalXLogin || '';
    const authHeader = String(req.headers['authorization'] || '');
    const xDate = String(req.headers['x-date'] || '');
    if (!secretKey || !xLogin) {
      res.status(503).json({ error: 'dLocal webhook credentials are not configured.' });
      return;
    }
    if (!rawBody || !verifyDlocalWebhookAuth(authHeader, xDate, rawBody, xLogin, secretKey)) {
      res.status(401).json({ error: 'Invalid dLocal webhook signature.' });
      return;
    }
  }

  if (provider === 'razorpay') {
    const whSecret = unsealSecret(providerConfigs.razorpay.razorpayWebhookSecretEnc || '');
    const sigHeader = String(req.headers['x-razorpay-signature'] || '');
    if (!whSecret) {
      res.status(503).json({ error: 'Razorpay webhook secret is not configured.' });
      return;
    }
    const expected = rawBody
      ? crypto.createHmac('sha256', whSecret).update(rawBody).digest('hex')
      : '';
    if (!rawBody || !sigHeader || !timingSafeEqualHex(sigHeader, expected)) {
      res.status(401).json({ error: 'Invalid Razorpay webhook signature.' });
      return;
    }
  }

  if (provider === 'xendit') {
    const cbToken = unsealSecret(providerConfigs.xendit.xenditCallbackTokenEnc || '');
    const provided = String(req.headers['x-callback-token'] || '');
    if (!cbToken) {
      res.status(503).json({ error: 'Xendit callback token is not configured.' });
      return;
    }
    if (!provided || !timingSafeEqualUtf8(provided, cbToken)) {
      res.status(401).json({ error: 'Invalid Xendit callback token.' });
      return;
    }
  }

  if (provider === 'airwallex') {
    const whSecret = unsealSecret(providerConfigs.airwallex.airwallexWebhookSecretEnc || '');
    const sigHeader = String(req.headers['x-signature'] || '');
    const timestamp = String(req.headers['x-timestamp'] || '');
    if (!whSecret) {
      res.status(503).json({ error: 'Airwallex webhook secret is not configured.' });
      return;
    }
    if (!rawBody || !sigHeader || !timestamp || !verifyAirwallexSignature(timestamp, rawBody, sigHeader, whSecret)) {
      res.status(401).json({ error: 'Invalid Airwallex webhook signature.' });
      return;
    }
  }

  if (provider === 'pesapal') {
    const whSecret = unsealSecret(providerConfigs.pesapal.pesapalWebhookSecretEnc || '');
    const provided = String(req.headers['x-pesapal-webhook-secret'] || '');
    const orderTrackingId =
      typeof req.body?.OrderTrackingId === 'string'
        ? req.body.OrderTrackingId.trim()
        : typeof req.query?.OrderTrackingId === 'string'
        ? req.query.OrderTrackingId.trim()
        : '';

    if (whSecret) {
      if (!provided || !timingSafeEqualUtf8(provided, whSecret)) {
        res.status(401).json({ error: 'Invalid Pesapal webhook secret.' });
        return;
      }
    } else if (providerConfigs.pesapal.pesapalConsumerKey && providerConfigs.pesapal.pesapalConsumerSecretEnc) {
      if (!orderTrackingId) {
        res.status(401).json({ error: 'Missing Pesapal OrderTrackingId for IPN verification.' });
        return;
      }
      try {
        const token = await getPesapalBearerToken(providerConfigs.pesapal);
        if (!token) {
          res.status(401).json({ error: 'Pesapal IPN authentication failed.' });
          return;
        }
        const statusCheck = await fetchPesapalTransactionStatus(providerConfigs.pesapal, token, orderTrackingId);
        if (!statusCheck.ok || !statusCheck.verified) {
          res.status(401).json({ error: 'Pesapal IPN could not be verified as completed.' });
          return;
        }
      } catch {
        res.status(502).json({ error: 'Pesapal IPN verification service unavailable.' });
        return;
      }
    } else {
      res.status(503).json({ error: 'Pesapal webhook credentials are not configured.' });
      return;
    }
  }

  if (provider === 'pesepay') {
    const whSecret = unsealSecret(providerConfigs.pesepay.pesepayWebhookSecretEnc || '');
    const provided = String(req.headers['x-pesepay-webhook-secret'] || '');
    const encKey = unsealSecret(providerConfigs.pesepay.pesepayEncryptionKeyEnc || '');
    const intKey = unsealSecret(providerConfigs.pesepay.pesepayIntegrationKeyEnc || '');

    if (whSecret) {
      if (!provided || !timingSafeEqualUtf8(provided, whSecret)) {
        res.status(401).json({ error: 'Invalid Pesepay webhook secret.' });
        return;
      }
      if (typeof req.body?.referenceNumber === 'string') {
        pesepayEventRef = req.body.referenceNumber.trim();
      }
    } else if (encKey && encKey.length === 32) {
      const encPayload = typeof req.body?.payload === 'string' ? req.body.payload.trim() : '';
      if (!encPayload) {
        res.status(401).json({ error: 'Missing encrypted Pesepay webhook payload.' });
        return;
      }
      try {
        const decoded = decryptPesepayPayload<{ referenceNumber?: string; transactionStatus?: string }>(
          encPayload,
          encKey,
        );
        pesepayEventRef = String(decoded.referenceNumber || '').trim();
        if (!pesepayEventRef) {
          res.status(401).json({ error: 'Missing referenceNumber in Pesepay webhook payload.' });
          return;
        }
        if (intKey) {
          const statusCheck = await fetchPesepayTransactionStatus(intKey, encKey, pesepayEventRef);
          if (!statusCheck.ok || !statusCheck.verified) {
            res.status(401).json({ error: 'Pesepay transaction could not be verified as completed.' });
            return;
          }
        }
      } catch (e) {
        if (e instanceof SyntaxError || e instanceof Error && /decrypt|bad|wrong|length|invalid/i.test(e.message)) {
          res.status(401).json({ error: 'Invalid encrypted Pesepay webhook payload.' });
          return;
        }
        res.status(502).json({ error: 'Pesepay webhook verification service unavailable.' });
        return;
      }
    } else {
      res.status(503).json({ error: 'Pesepay webhook credentials are not configured.' });
      return;
    }
  }

  const rawEventId =
    (typeof req.body?.id === 'string' && req.body.id) ||
    (typeof req.body?.id === 'number' && String(req.body.id)) ||
    (typeof req.body?.data?.reference === 'string' && req.body.data.reference) ||
    (typeof req.body?.data?.tx_ref === 'string' && req.body.data.tx_ref) ||
    (typeof req.body?.reference === 'string' && req.body.reference) ||
    (typeof req.body?.paynowreference === 'string' && req.body.paynowreference) ||
    (typeof req.body?.notificationItems?.[0]?.NotificationRequestItem?.pspReference === 'string' &&
      req.body.notificationItems[0].NotificationRequestItem.pspReference) ||
    (typeof req.body?.TransactionToken === 'string' && req.body.TransactionToken) ||
    (typeof req.body?.OrderTrackingId === 'string' && req.body.OrderTrackingId) ||
    pesepayEventRef ||
    (typeof req.body?.referenceNumber === 'string' && req.body.referenceNumber) ||
    (typeof req.body?.payload?.payment?.entity?.id === 'string' && req.body.payload.payment.entity.id) ||
    String(req.headers['paypal-transmission-id'] || '') ||
    crypto.createHash('sha256').update(rawBody || JSON.stringify(req.body || {})).digest('hex').slice(0, 32);

  const eventId = String(rawEventId).slice(0, 64);
  const dedupKey = `${provider}:${eventId}`;
  if (seenWebhookEvents.has(dedupKey)) {
    res.status(200).json({ deduplicated: true });
    return;
  }
  if (seenWebhookEvents.size >= 5000) {
    const oldest = seenWebhookEvents.values().next().value;
    if (oldest) seenWebhookEvents.delete(oldest);
  }
  seenWebhookEvents.add(dedupKey);
  webhookReconciliationLogs.unshift({
    id: `wh_${Date.now()}`,
    provider,
    eventId,
    status: 'verified',
    receivedAt: new Date().toISOString(),
  });
  if (webhookReconciliationLogs.length > 100) webhookReconciliationLogs.pop();
  res.status(200).json({ received: true });
});
