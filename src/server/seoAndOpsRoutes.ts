import { Router } from 'express';
import { rateLimit, requireAdmin, type AuthRequest } from './authMiddleware.ts';

export const opsRouter = Router();

interface IntegrationSettings {
  email: {
    provider: 'smtp' | 'resend' | 'disabled';
    fromEmail: string;
    configured: boolean;
    lastTestedAt: string | null;
  };
  sms: {
    provider: 'twilio' | 'africastalking' | 'disabled';
    configured: boolean;
  };
  whatsapp: {
    enabled: boolean;
    configured: boolean;
  };
  videoMeetings: {
    provider: 'jitsi' | 'daily' | 'zoom' | 'disabled';
    domain: string;
  };
  analytics: {
    gaMeasurementId: string;
    gscVerificationCode: string;
  };
}

const integrationSettings: IntegrationSettings = {
  email: {
    provider: process.env.RESEND_API_KEY ? 'resend' : process.env.SMTP_HOST ? 'smtp' : 'disabled',
    fromEmail: 'noreply@afro-lancers.com',
    configured: Boolean(process.env.RESEND_API_KEY || process.env.SMTP_HOST),
    lastTestedAt: null,
  },
  sms: {
    provider: 'disabled',
    configured: false,
  },
  whatsapp: {
    enabled: false,
    configured: false,
  },
  videoMeetings: {
    provider: 'jitsi',
    domain: 'meet.jit.si',
  },
  analytics: {
    gaMeasurementId: '',
    gscVerificationCode: '',
  },
};

opsRouter.get('/health', (_req, res) => {
  const aiConfigured = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
  res.json({
    status: 'healthy',
    service: 'Afro-Lancers.com',
    timestamp: new Date().toISOString(),
    checks: {
      api: 'ok',
      ai: aiConfigured ? 'configured' : 'unconfigured',
      email: integrationSettings.email.configured ? 'configured' : 'unconfigured',
    },
  });
});

opsRouter.get('/integrations/public', (_req, res) => {
  res.json({
    videoMeetings: integrationSettings.videoMeetings,
    analytics: integrationSettings.analytics,
  });
});

opsRouter.get('/admin/integrations', requireAdmin, (_req, res) => {
  res.json(integrationSettings);
});

opsRouter.post('/admin/integrations', requireAdmin, rateLimit(20, 60_000), (req: AuthRequest, res) => {
  const body = req.body ?? {};
  if (body.email) {
    if (['smtp', 'resend', 'disabled'].includes(body.email.provider)) {
      integrationSettings.email.provider = body.email.provider;
    }
    if (typeof body.email.fromEmail === 'string') {
      const candidateEmail = body.email.fromEmail.trim().slice(0, 120);
      if (candidateEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidateEmail)) {
        res.status(400).json({ error: 'Invalid sender email address.' });
        return;
      }
      if (candidateEmail) integrationSettings.email.fromEmail = candidateEmail;
    }
  }
  if (body.videoMeetings) {
    if (['jitsi', 'daily', 'zoom', 'disabled'].includes(body.videoMeetings.provider)) {
      integrationSettings.videoMeetings.provider = body.videoMeetings.provider;
    }
    if (typeof body.videoMeetings.domain === 'string') {
      const domain = body.videoMeetings.domain.trim().toLowerCase().slice(0, 120);
      if (domain && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) {
        res.status(400).json({ error: 'Invalid video meeting hostname.' });
        return;
      }
      if (domain) integrationSettings.videoMeetings.domain = domain;
    }
  }
  if (body.analytics) {
    if (typeof body.analytics.gaMeasurementId === 'string') {
      const ga = body.analytics.gaMeasurementId.trim().slice(0, 40);
      if (ga && !/^(G|AW|UA)-[A-Z0-9-]+$/i.test(ga)) {
        res.status(400).json({ error: 'Invalid analytics measurement ID format.' });
        return;
      }
      integrationSettings.analytics.gaMeasurementId = ga;
    }
    if (typeof body.analytics.gscVerificationCode === 'string') {
      integrationSettings.analytics.gscVerificationCode = body.analytics.gscVerificationCode.trim().slice(0, 120);
    }
  }
  res.json({ ok: true, settings: integrationSettings });
});
