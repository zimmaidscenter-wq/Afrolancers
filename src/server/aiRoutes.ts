import { Router, type Response } from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { requireVerifiedAuth, requireAdmin, rateLimit, type AuthRequest } from './authMiddleware.ts';

export const aiRouter = Router();

const ALLOWED_MODELS = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'] as const;
type AllowedModel = (typeof ALLOWED_MODELS)[number];

interface AiConfigState {
  enabled: boolean;
  model: AllowedModel;
  dailyLimitPerUser: number;
  dailyGlobalLimit: number;
  features: Record<string, boolean>;
}

const aiConfig: AiConfigState = {
  enabled: true,
  model: 'gemini-4-hydrogen',
  dailyLimitPerUser: 40,
  dailyGlobalLimit: 2000,
  features: {
    talentMatch: true,
    proposalGenerator: true,
    profileBuilder: true,
    jobDescription: true,
    budgetEstimator: true,
    interviewAssistant: true,
    skillAssessment: true,
    portfolioGenerator: true,
    projectManager: true,
    translator: true,
    marketplaceAssistant: true,
    fraudDetection: true,
    pricingAssistant: true,
    disputeAssistant: true,
    reviewSummaries: true,
    adminAssistant: true,
  },
};

interface AiUsageLog {
  id: string;
  userId: string;
  feature: string;
  model: string;
  status: 'success' | 'error';
  latencyMs: number;
  estimatedCostUsd: number;
  createdAt: string;
}

const usageLogs: AiUsageLog[] = [];
const userDailyCounts = new Map<string, { day: string; count: number }>();

function getTodayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function checkAndIncrementQuota(userId: string): boolean {
  const today = getTodayKey();
  if (userDailyCounts.size > 500) {
    for (const [k, v] of userDailyCounts.entries()) {
      if (v.day !== today) userDailyCounts.delete(k);
    }
  }
  const todayGlobal = usageLogs.filter((l) => l.createdAt.startsWith(today)).length;
  if (todayGlobal >= aiConfig.dailyGlobalLimit) {
    return false;
  }
  const entry = userDailyCounts.get(userId);
  if (!entry || entry.day !== today) {
    userDailyCounts.set(userId, { day: today, count: 1 });
    return true;
  }
  if (entry.count >= aiConfig.dailyLimitPerUser) {
    return false;
  }
  entry.count += 1;
  return true;
}

function getGenAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function runAiJsonOrText(
  req: AuthRequest,
  res: Response,
  featureKey: string,
  contents: string,
  systemInstruction: string,
  responseSchema?: Record<string, unknown>,
) {
  if (!aiConfig.enabled || aiConfig.features[featureKey] === false) {
    res.status(503).json({
      error: 'This AI capability is currently disabled by the platform administrator.',
      code: 'AI_FEATURE_DISABLED',
    });
    return null;
  }

  const ai = getGenAiClient();
  if (!ai) {
    res.status(503).json({
      error: 'AI service credentials are not configured yet. Standard marketplace workflows remain fully available.',
      code: 'AI_NOT_CONFIGURED',
    });
    return null;
  }

  const uid = req.user?.uid ?? `anon:${req.ip || 'unknown'}`;
  if (!checkAndIncrementQuota(uid)) {
    res.status(429).json({
      error: 'Daily AI usage limit reached. Please try again tomorrow or upgrade your plan.',
      code: 'AI_QUOTA_EXCEEDED',
    });
    return null;
  }

  const startedAt = Date.now();
  try {
    const config: Record<string, unknown> = {
      systemInstruction,
    };
    if (aiConfig.model === 'gemini-4-hydrogen') {
      config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
    }
    if (responseSchema) {
      config.responseMimeType = 'application/json';
      config.responseSchema = responseSchema;
    }

    const response = await ai.models.generateContent({
      model: aiConfig.model,
      contents,
      config,
    });

    const text = response.text ?? '';
    usageLogs.unshift({
      id: `ai_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      userId: uid,
      feature: featureKey,
      model: aiConfig.model,
      status: 'success',
      latencyMs: Date.now() - startedAt,
      estimatedCostUsd: 0.0008,
      createdAt: new Date().toISOString(),
    });
    if (usageLogs.length > 500) usageLogs.pop();
    return text;
  } catch (err) {
    console.error(`AI error [${featureKey}]:`, err);
    usageLogs.unshift({
      id: `ai_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      userId: uid,
      feature: featureKey,
      model: aiConfig.model,
      status: 'error',
      latencyMs: Date.now() - startedAt,
      estimatedCostUsd: 0,
      createdAt: new Date().toISOString(),
    });
    res.status(502).json({
      error: 'AI service temporarily unavailable. Please try again in a moment.',
      code: 'AI_UPSTREAM_ERROR',
    });
    return null;
  }
}

// Public AI feature availability
aiRouter.get('/status', (_req, res) => {
  const configured = Boolean(getGenAiClient());
  res.json({
    configured,
    enabled: aiConfig.enabled,
    model: aiConfig.model,
    features: aiConfig.features,
  });
});

// Admin AI Settings & Usage Analytics
aiRouter.get('/admin/config', requireAdmin, (_req, res) => {
  const configured = Boolean(getGenAiClient());
  const totalCalls = usageLogs.length;
  const successCalls = usageLogs.filter((l) => l.status === 'success').length;
  const totalCostUsd = usageLogs.reduce((acc, l) => acc + l.estimatedCostUsd, 0);
  res.json({
    configured,
    config: aiConfig,
    allowedModels: ALLOWED_MODELS,
    metrics: {
      totalCalls,
      successCalls,
      errorCalls: totalCalls - successCalls,
      totalCostUsd: Number(totalCostUsd.toFixed(4)),
    },
    recentLogs: usageLogs.slice(0, 40),
  });
});

aiRouter.post('/admin/config', requireAdmin, (req: AuthRequest, res) => {
  const { enabled, model, dailyLimitPerUser, dailyGlobalLimit, features } = req.body ?? {};
  if (typeof enabled === 'boolean') aiConfig.enabled = enabled;
  if (typeof model === 'string' && (ALLOWED_MODELS as readonly string[]).includes(model)) {
    aiConfig.model = model as AllowedModel;
  }
  if (typeof dailyLimitPerUser === 'number' && dailyLimitPerUser >= 1 && dailyLimitPerUser <= 10000) {
    aiConfig.dailyLimitPerUser = Math.floor(dailyLimitPerUser);
  }
  if (typeof dailyGlobalLimit === 'number' && dailyGlobalLimit >= 10 && dailyGlobalLimit <= 500000) {
    aiConfig.dailyGlobalLimit = Math.floor(dailyGlobalLimit);
  }
  if (features && typeof features === 'object') {
    for (const [k, v] of Object.entries(features)) {
      if (k in aiConfig.features && typeof v === 'boolean') {
        aiConfig.features[k] = v;
      }
    }
  }
  res.json({ ok: true, config: aiConfig });
});

// 1. AI Talent Marketplace Search & Matching (Available to public visitors with rate limiting)
aiRouter.post('/talent-match', rateLimit(20, 60_000), async (req: AuthRequest, res) => {
  const { query, candidates } = req.body ?? {};
  if (typeof query !== 'string' || query.trim().length < 5) {
    res.status(400).json({ error: 'Please describe the talent requirements in at least 5 characters.' });
    return;
  }
  const safeCandidates = Array.isArray(candidates) ? candidates.slice(0, 25) : [];
  const prompt = `Client request: "${query.slice(0, 1200)}"\n\nAvailable freelancer profiles (JSON):\n${JSON.stringify(safeCandidates)}\n\nRank the best matching candidates (up to 6) from the provided profiles ONLY. Do not invent profiles that are not in the list. Include matchScore (0-100 guidance), matchedCriteria, and clear explanation of why each candidate fits or any gaps (budget/location/skills). Remind clients to review profiles before hiring.`;

  const text = await runAiJsonOrText(
    req,
    res,
    'talentMatch',
    prompt,
    'You are the Afro-Lancers.com AI Talent Recruiter. Only match against provided real database profiles. Never fabricate candidates or guarantee hiring outcomes.',
    {
      type: Type.OBJECT,
      properties: {
        summary: { type: Type.STRING },
        disclaimer: { type: Type.STRING },
        recommendations: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              uid: { type: Type.STRING },
              matchScore: { type: Type.NUMBER },
              explanation: { type: Type.STRING },
              matchedSkills: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
          },
        },
      },
    },
  );
  if (text !== null) {
    try {
      res.json(JSON.parse(text));
    } catch {
      res.json({ summary: text, disclaimer: 'AI recommendations are guidance only.', recommendations: [] });
    }
  }
});

// 2. AI Proposal Generator
aiRouter.post('/proposal', requireVerifiedAuth, rateLimit(15, 60_000), async (req: AuthRequest, res) => {
  const { jobTitle, jobDescription, jobBudget, currency, freelancerProfile } = req.body ?? {};
  if (!jobDescription) {
    res.status(400).json({ error: 'Job description is required.' });
    return;
  }
  const prompt = `Job Title: ${String(jobTitle || '').slice(0, 160)}\nBudget: ${String(jobBudget || '')} ${String(currency || 'USD')}\nJob Description:\n${String(jobDescription).slice(0, 3000)}\n\nFreelancer Profile:\n${JSON.stringify(freelancerProfile || {})}\n\nWrite a concise, persuasive, tailored proposal highlighting relevant skills and portfolio experience, and suggest a competitive proposedAmount and deliveryDays. Never include placeholder brackets like [Your Name] if the name is known.`;

  const text = await runAiJsonOrText(
    req,
    res,
    'proposalGenerator',
    prompt,
    'You write high-converting, honest freelance proposals for Afro-Lancers.com. Return JSON only.',
    {
      type: Type.OBJECT,
      properties: {
        coverLetter: { type: Type.STRING },
        suggestedAmount: { type: Type.NUMBER },
        suggestedDeliveryDays: { type: Type.NUMBER },
        keyHighlights: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
    },
  );
  if (text !== null) {
    try {
      res.json(JSON.parse(text));
    } catch {
      res.json({ coverLetter: text, suggestedAmount: 0, suggestedDeliveryDays: 14, keyHighlights: [] });
    }
  }
});

// 3. AI Profile Builder
aiRouter.post('/profile-builder', requireVerifiedAuth, rateLimit(15, 60_000), async (req: AuthRequest, res) => {
  const { currentProfile, notes } = req.body ?? {};
  const prompt = `Current profile:\n${JSON.stringify(currentProfile || {})}\nUser notes/goals:\n${String(notes || '').slice(0, 1500)}\n\nGenerate an upgraded headline, executive bio, recommended skills, missing profile fields checklist, and search optimization tips.`;
  const text = await runAiJsonOrText(
    req,
    res,
    'profileBuilder',
    prompt,
    'You are an executive career strategist for African and international freelancers on Afro-Lancers.com.',
    {
      type: Type.OBJECT,
      properties: {
        headline: { type: Type.STRING },
        bio: { type: Type.STRING },
        suggestedSkills: { type: Type.ARRAY, items: { type: Type.STRING } },
        missingInformation: { type: Type.ARRAY, items: { type: Type.STRING } },
        seoTips: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
    },
  );
  if (text !== null) {
    try {
      res.json(JSON.parse(text));
    } catch {
      res.status(500).json({ error: 'Failed to parse AI profile optimization output.' });
    }
  }
});

// 4. AI Job Description Generator
aiRouter.post('/job-description', requireVerifiedAuth, rateLimit(15, 60_000), async (req: AuthRequest, res) => {
  const { brief, currency } = req.body ?? {};
  if (typeof brief !== 'string' || brief.trim().length < 6) {
    res.status(400).json({ error: 'Please provide a brief project description.' });
    return;
  }
  const prompt = `Client brief: "${brief.slice(0, 1500)}"\nPreferred currency: ${String(currency || 'USD')}\n\nGenerate a clear, professional job posting with title, detailed description, requiredSkills (up to 8), experienceLevel ('entry'|'intermediate'|'expert'), category, suggestedBudgetMin, suggestedBudgetMax, and suggestedDuration.`;
  const text = await runAiJsonOrText(
    req,
    res,
    'jobDescription',
    prompt,
    'You are a technical hiring advisor on Afro-Lancers.com. Produce structured, realistic job postings.',
    {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        description: { type: Type.STRING },
        requiredSkills: { type: Type.ARRAY, items: { type: Type.STRING } },
        experienceLevel: { type: Type.STRING },
        category: { type: Type.STRING },
        suggestedBudgetMin: { type: Type.NUMBER },
        suggestedBudgetMax: { type: Type.NUMBER },
        suggestedDuration: { type: Type.STRING },
      },
    },
  );
  if (text !== null) {
    try {
      res.json(JSON.parse(text));
    } catch {
      res.status(500).json({ error: 'Failed to parse AI job description output.' });
    }
  }
});

// 5. AI Budget Estimator
aiRouter.post('/budget-estimator', rateLimit(20, 60_000), async (req: AuthRequest, res) => {
  const { scope, skills, duration, currency } = req.body ?? {};
  const prompt = `Estimate realistic market budget in ${String(currency || 'USD')} for:\nScope: ${String(scope || '').slice(0, 1200)}\nSkills: ${JSON.stringify(skills || [])}\nDuration: ${String(duration || '2-4 weeks')}\nProvide minBudget, maxBudget, recommendedMilestones, and a clear guidance disclaimer.`;
  const text = await runAiJsonOrText(
    req,
    res,
    'budgetEstimator',
    prompt,
    'Provide market guidance budget estimates for international and African freelance projects. State clearly that figures are guidance, not guaranteed market prices.',
    {
      type: Type.OBJECT,
      properties: {
        minBudget: { type: Type.NUMBER },
        maxBudget: { type: Type.NUMBER },
        currency: { type: Type.STRING },
        rationale: { type: Type.STRING },
        disclaimer: { type: Type.STRING },
        suggestedMilestones: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
    },
  );
  if (text !== null) {
    try {
      res.json(JSON.parse(text));
    } catch {
      res.status(500).json({ error: 'Failed to parse budget estimate.' });
    }
  }
});

// 6. AI Interview Assistant
aiRouter.post('/interview-questions', requireVerifiedAuth, rateLimit(15, 60_000), async (req: AuthRequest, res) => {
  const { jobTitle, jobDescription, candidateHeadline, candidateSkills } = req.body ?? {};
  const prompt = `Job: ${String(jobTitle || '')}\nDescription: ${String(jobDescription || '').slice(0, 1500)}\nCandidate: ${String(candidateHeadline || '')} | Skills: ${JSON.stringify(candidateSkills || [])}\nGenerate 6 targeted interview questions with what to look for in strong answers.`;
  const text = await runAiJsonOrText(
    req,
    res,
    'interviewAssistant',
    prompt,
    'You help hiring managers run structured, fair freelance interviews.',
    {
      type: Type.OBJECT,
      properties: {
        questions: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              question: { type: Type.STRING },
              focusArea: { type: Type.STRING },
              strongAnswerSignals: { type: Type.STRING },
            },
          },
        },
      },
    },
  );
  if (text !== null) {
    try {
      res.json(JSON.parse(text));
    } catch {
      res.status(500).json({ error: 'Failed to parse interview questions.' });
    }
  }
});

// 7. AI Skill Assessments
aiRouter.post('/skill-assessment', requireVerifiedAuth, rateLimit(12, 60_000), async (req: AuthRequest, res) => {
  const { skill, level, mode, questions, answers } = req.body ?? {};
  if (mode === 'grade') {
    const prompt = `Skill: ${String(skill || '')} (${String(level || 'intermediate')})\nQuestions & Answers:\n${JSON.stringify({ questions, answers })}\nGrade objectively out of 100 and provide concise feedback. Clearly note this is an AI platform skill check, not a formal professional accreditation.`;
    const text = await runAiJsonOrText(
      req,
      res,
      'skillAssessment',
      prompt,
      'Grade the skill assessment fairly and return JSON.',
      {
        type: Type.OBJECT,
        properties: {
          scorePercent: { type: Type.NUMBER },
          passed: { type: Type.BOOLEAN },
          feedback: { type: Type.STRING },
          badgeLabel: { type: Type.STRING },
          disclaimer: { type: Type.STRING },
        },
      },
    );
    if (text !== null) {
      try {
        res.json(JSON.parse(text));
      } catch {
        res.status(500).json({ error: 'Failed to parse grading result.' });
      }
    }
    return;
  }

  const prompt = `Create a 5-question multiple choice skill assessment for "${String(skill || 'Web Development')}" at "${String(level || 'intermediate')}" level, plus 1 short practical scenario prompt.`;
  const text = await runAiJsonOrText(
    req,
    res,
    'skillAssessment',
    prompt,
    'Create accurate, practical technical and professional assessments.',
    {
      type: Type.OBJECT,
      properties: {
        skill: { type: Type.STRING },
        timeLimitMinutes: { type: Type.NUMBER },
        practicalPrompt: { type: Type.STRING },
        questions: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              question: { type: Type.STRING },
              options: { type: Type.ARRAY, items: { type: Type.STRING } },
              correctIndex: { type: Type.NUMBER },
            },
          },
        },
      },
    },
  );
  if (text !== null) {
    try {
      res.json(JSON.parse(text));
    } catch {
      res.status(500).json({ error: 'Failed to parse assessment.' });
    }
  }
});

// 8. AI Portfolio Generator
aiRouter.post('/portfolio', requireVerifiedAuth, rateLimit(15, 60_000), async (req: AuthRequest, res) => {
  const { rawNotes, role } = req.body ?? {};
  const prompt = `Freelancer role: ${String(role || 'Specialist')}\nRaw project notes: ${String(rawNotes || '').slice(0, 2000)}\nConvert into a crisp portfolio case study with title, challenge, solution, deliverables, and measurable outcome.`;
  const text = await runAiJsonOrText(
    req,
    res,
    'portfolioGenerator',
    prompt,
    'Turn raw project notes into concise, accurate portfolio case studies without inventing metrics.',
    {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        summary: { type: Type.STRING },
        challenge: { type: Type.STRING },
        solution: { type: Type.STRING },
        outcome: { type: Type.STRING },
        tags: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
    },
  );
  if (text !== null) {
    try {
      res.json(JSON.parse(text));
    } catch {
      res.status(500).json({ error: 'Failed to parse portfolio case study.' });
    }
  }
});

// 9. AI Project Manager
aiRouter.post('/project-manager', requireVerifiedAuth, rateLimit(15, 60_000), async (req: AuthRequest, res) => {
  const { projectTitle, projectDescription, budget, currency, existingTasks, existingMilestones } = req.body ?? {};
  const prompt = `Project: ${String(projectTitle || '')} (${String(budget || '')} ${String(currency || 'USD')})\nDescription: ${String(projectDescription || '').slice(0, 2000)}\nCurrent Tasks: ${JSON.stringify(existingTasks || [])}\nCurrent Milestones: ${JSON.stringify(existingMilestones || [])}\nSuggest concrete tasks, milestone breakdown, schedule risks, and a progress summary.`;
  const text = await runAiJsonOrText(
    req,
    res,
    'projectManager',
    prompt,
    'You are an experienced delivery project manager on Afro-Lancers.com.',
    {
      type: Type.OBJECT,
      properties: {
        progressSummary: { type: Type.STRING },
        suggestedTasks: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              priority: { type: Type.STRING },
            },
          },
        },
        suggestedMilestones: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              description: { type: Type.STRING },
              percentage: { type: Type.NUMBER },
            },
          },
        },
        risks: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
    },
  );
  if (text !== null) {
    try {
      res.json(JSON.parse(text));
    } catch {
      res.status(500).json({ error: 'Failed to parse project plan.' });
    }
  }
});

// 10. AI Translator
aiRouter.post('/translate', rateLimit(30, 60_000), async (req: AuthRequest, res) => {
  const { text: sourceText, targetLanguage } = req.body ?? {};
  if (typeof sourceText !== 'string' || !sourceText.trim()) {
    res.status(400).json({ error: 'Text to translate is required.' });
    return;
  }
  const prompt = `Translate the following text accurately into ${String(targetLanguage || 'French')} while preserving professional tone and business meaning:\n\n"""${sourceText.slice(0, 4000)}"""`;
  const text = await runAiJsonOrText(
    req,
    res,
    'translator',
    prompt,
    'You are a precise multilingual business translator. Return JSON with detectedLanguage and translatedText.',
    {
      type: Type.OBJECT,
      properties: {
        detectedLanguage: { type: Type.STRING },
        translatedText: { type: Type.STRING },
      },
    },
  );
  if (text !== null) {
    try {
      res.json(JSON.parse(text));
    } catch {
      res.json({ detectedLanguage: 'Auto', translatedText: text });
    }
  }
});

// 11. AI Marketplace Assistant Chatbot
aiRouter.post('/assistant', rateLimit(25, 60_000), async (req: AuthRequest, res) => {
  const { message, history, context } = req.body ?? {};
  if (typeof message !== 'string' || !message.trim()) {
    res.status(400).json({ error: 'Message is required.' });
    return;
  }
  const prompt = `Context: ${JSON.stringify(context || {})}\nRecent History: ${JSON.stringify(Array.isArray(history) ? history.slice(-6) : [])}\nUser: ${message.slice(0, 1500)}`;
  const text = await runAiJsonOrText(
    req,
    res,
    'marketplaceAssistant',
    prompt,
    'You are the Afro-Lancers.com Marketplace Assistant. Help users find jobs, discover freelancers, understand Paynow/PayPal/Stripe payments, AI credits, subscriptions, and project workspaces. Never pretend payments are processed when unconfigured. If the user needs human help, suggest opening a Support Ticket.',
  );
  if (text !== null) {
    res.json({ reply: text });
  }
});

// 12. AI Pricing Assistant
aiRouter.post('/pricing-assistant', requireVerifiedAuth, rateLimit(15, 60_000), async (req: AuthRequest, res) => {
  const { serviceTitle, category, skills, experienceYears, currency } = req.body ?? {};
  const prompt = `Service/Role: ${String(serviceTitle || '')} | Category: ${String(category || '')} | Experience: ${String(experienceYears || 2)} yrs | Skills: ${JSON.stringify(skills || [])} | Currency: ${String(currency || 'USD')}. Suggest Basic, Standard, and Premium package pricing and hourly rate guidance.`;
  const text = await runAiJsonOrText(
    req,
    res,
    'pricingAssistant',
    prompt,
    'Provide realistic competitive pricing tiers for freelance services.',
    {
      type: Type.OBJECT,
      properties: {
        recommendedHourlyRate: { type: Type.NUMBER },
        basicPrice: { type: Type.NUMBER },
        standardPrice: { type: Type.NUMBER },
        premiumPrice: { type: Type.NUMBER },
        rationale: { type: Type.STRING },
      },
    },
  );
  if (text !== null) {
    try {
      res.json(JSON.parse(text));
    } catch {
      res.status(500).json({ error: 'Failed to parse pricing suggestion.' });
    }
  }
});

// 13. AI Review Summary
aiRouter.post('/review-summary', rateLimit(15, 60_000), async (req: AuthRequest, res) => {
  const { reviews } = req.body ?? {};
  const safeReviews = Array.isArray(reviews) ? reviews.slice(0, 30) : [];
  if (safeReviews.length === 0) {
    res.status(400).json({ error: 'No reviews provided to summarize.' });
    return;
  }
  const prompt = `Summarize these verified client reviews into strengths, areas for improvement, and overall theme:\n${JSON.stringify(safeReviews)}`;
  const text = await runAiJsonOrText(
    req,
    res,
    'reviewSummaries',
    prompt,
    'Summarize verified client reviews fairly without inventing praise or criticism.',
    {
      type: Type.OBJECT,
      properties: {
        summary: { type: Type.STRING },
        strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
        improvementAreas: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
    },
  );
  if (text !== null) {
    try {
      res.json(JSON.parse(text));
    } catch {
      res.status(500).json({ error: 'Failed to parse review summary.' });
    }
  }
});

// 14. AI Dispute Assistant (Admin or dispute participant)
aiRouter.post('/dispute-summary', requireVerifiedAuth, rateLimit(10, 60_000), async (req: AuthRequest, res) => {
  const { dispute, milestones, messages } = req.body ?? {};
  const prompt = `Summarize this marketplace dispute objectively for human mediation:\nDispute: ${JSON.stringify(dispute || {})}\nMilestones: ${JSON.stringify(milestones || [])}\nMessages: ${JSON.stringify(Array.isArray(messages) ? messages.slice(-20) : [])}`;
  const text = await runAiJsonOrText(
    req,
    res,
    'disputeAssistant',
    prompt,
    'You are an impartial dispute mediation analyst. Present facts chronologically and suggest balanced resolution options for a human administrator.',
  );
  if (text !== null) {
    res.json({ summary: text });
  }
});

// 15. AI Fraud Detection (Admin only - flags for review, never auto-bans)
aiRouter.post('/fraud-check', requireAdmin, async (req: AuthRequest, res) => {
  const { targetType, payload } = req.body ?? {};
  const prompt = `Analyze this ${String(targetType || 'listing')} for fraud, scam patterns, off-platform payment solicitation, or spam:\n${JSON.stringify(payload || {})}\nReturn riskLevel ('low'|'medium'|'high'), flags, and recommended admin action. Never recommend automatic permanent bans without human review.`;
  const text = await runAiJsonOrText(
    req,
    res,
    'fraudDetection',
    prompt,
    'You assist human moderators in flagging marketplace risk signals.',
    {
      type: Type.OBJECT,
      properties: {
        riskLevel: { type: Type.STRING },
        flags: { type: Type.ARRAY, items: { type: Type.STRING } },
        recommendation: { type: Type.STRING },
      },
    },
  );
  if (text !== null) {
    try {
      res.json(JSON.parse(text));
    } catch {
      res.status(500).json({ error: 'Failed to parse fraud analysis.' });
    }
  }
});

// 16. AI Administrator Assistant
aiRouter.post('/admin-report', requireAdmin, async (req: AuthRequest, res) => {
  const { stats, question } = req.body ?? {};
  const prompt = `Platform Metrics Snapshot:\n${JSON.stringify(stats || {})}\nAdmin Question/Report Request: ${String(question || 'Generate executive weekly summary of growth, revenue, categories, and risk signals.')}`;
  const text = await runAiJsonOrText(
    req,
    res,
    'adminAssistant',
    prompt,
    'You are the private executive intelligence advisor for Afro-Lancers.com administrators. Base every figure strictly on the provided real database metrics.',
  );
  if (text !== null) {
    res.json({ report: text });
  }
});
