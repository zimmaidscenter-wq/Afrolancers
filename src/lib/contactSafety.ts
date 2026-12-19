import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db } from './firebase';

export interface ContactSafetyInspection {
  flagged: boolean;
  reasons: Array<'phone' | 'email' | 'off_platform'>;
  matches: string[];
  warningMessage: string;
}

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi;
const OBFUSCATED_EMAIL_REGEX =
  /[a-zA-Z0-9._%+-]+\s*(?:\[|\(|\{)?\s*(?:at|AT)\s*(?:\]|\)|\})?\s*[a-zA-Z0-9.-]+\s*(?:\[|\(|\{)?\s*(?:dot|DOT)\s*(?:\]|\)|\})?\s*[a-zA-Z]{2,}/g;
const PHONE_CANDIDATE_REGEX = /(?:\+?\d[\d\s().-]{6,18}\d)/g;
const DATE_PATTERN = /^(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})$/;
const OFF_PLATFORM_TERMS_REGEX =
  /\b(?:whatsapp|what['’]?s\s*app|wa\.me|telegram|t\.me|viber|ecocash\s+me|innbucks\s+me|pay\s+outside|outside\s+(?:the\s+)?(?:site|platform|afro-?lancers)|off[- ]?platform|direct\s+(?:transfer|payment|bank)|bypass\s+(?:fee|escrow|platform)|call\s+me\s+(?:on|at)|text\s+me\s+(?:on|at))\b/gi;

function maskSnippet(raw: string): string {
  const s = raw.trim();
  if (s.length <= 4) return '***';
  return `${s.slice(0, 3)}***${s.slice(-2)}`;
}

export function inspectContactSharing(text: string): ContactSafetyInspection {
  if (!text || !text.trim()) {
    return { flagged: false, reasons: [], matches: [], warningMessage: '' };
  }

  const reasons = new Set<'phone' | 'email' | 'off_platform'>();
  const matches: string[] = [];

  const stdEmails = text.match(EMAIL_REGEX) || [];
  const obfEmails = text.match(OBFUSCATED_EMAIL_REGEX) || [];
  for (const em of [...stdEmails, ...obfEmails]) {
    reasons.add('email');
    matches.push(`email (${maskSnippet(em)})`);
  }

  let match: RegExpExecArray | null;
  PHONE_CANDIDATE_REGEX.lastIndex = 0;
  while ((match = PHONE_CANDIDATE_REGEX.exec(text)) !== null) {
    const candidate = match[0].trim();
    if (DATE_PATTERN.test(candidate)) continue;
    const prefixStart = Math.max(0, match.index - 4);
    const prefix = text.slice(prefixStart, match.index);
    if (/[$£€₦₵]\s*$/.test(prefix)) continue;

    const digits = candidate.replace(/\D/g, '');
    const hasSeparatorOrPlus = /[+\s().-]/.test(candidate) || candidate.startsWith('0');
    if (digits.length >= 8 && digits.length <= 15 && hasSeparatorOrPlus) {
      reasons.add('phone');
      matches.push(`phone (${maskSnippet(candidate)})`);
    }
  }

  const terms = text.match(OFF_PLATFORM_TERMS_REGEX) || [];
  for (const term of terms) {
    reasons.add('off_platform');
    matches.push(`off-site cue ("${term.trim()}")`);
  }

  if (reasons.size === 0) {
    return { flagged: false, reasons: [], matches: [], warningMessage: '' };
  }

  const warningParts: string[] = [];
  if (reasons.has('phone')) warningParts.push('phone numbers');
  if (reasons.has('email')) warningParts.push('email addresses');
  if (reasons.has('off_platform')) warningParts.push('off-platform contact/payment cues');

  return {
    flagged: true,
    reasons: Array.from(reasons),
    matches: Array.from(new Set(matches)).slice(0, 6),
    warningMessage: `Trust & Safety Warning: Sharing ${warningParts.join(', ')} or taking business outside Afro-Lancers.com violates marketplace terms and voids escrow & dispute protection. Remove contact details to proceed.`,
  };
}

export async function flagContactViolation(params: {
  userId?: string | null;
  source: string;
  inspection: ContactSafetyInspection;
  conversationId?: string;
}): Promise<void> {
  if (!params.userId || !params.inspection.flagged) return;

  const eventId = `sec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const detail = `Blocked ${params.source}: ${params.inspection.matches.join('; ') || 'contact sharing attempt'}`.slice(
    0,
    980,
  );

  try {
    await setDoc(doc(db, 'securityEvents', eventId), {
      userId: params.userId,
      eventType: 'OFF_PLATFORM_CONTACT_FLAG',
      severity: 'high',
      detail,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking audit log fallback
  }

  if (params.conversationId) {
    try {
      await updateDoc(doc(db, 'conversations', params.conversationId), {
        reported: true,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Conversation update non-blocking
    }
  }
}
