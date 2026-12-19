export interface ShortlistedFreelancer {
  uid: string;
  displayName: string;
  headline?: string;
  country?: string;
  hourlyRate?: number;
  currency?: string;
  avatarUrl?: string;
  addedAt: string;
}

const PREFIX = 'afro_lancers_shortlist_';

export function getShortlistedFreelancers(ownerUid?: string | null): ShortlistedFreelancer[] {
  if (!ownerUid || typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${PREFIX}${ownerUid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ShortlistedFreelancer[]) : [];
  } catch {
    return [];
  }
}

export function isFreelancerShortlisted(ownerUid: string | undefined | null, freelancerUid: string): boolean {
  return getShortlistedFreelancers(ownerUid).some((f) => f.uid === freelancerUid);
}

export function toggleShortlistedFreelancer(
  ownerUid: string | undefined | null,
  item: Omit<ShortlistedFreelancer, 'addedAt'>,
): { list: ShortlistedFreelancer[]; added: boolean } {
  if (!ownerUid || typeof window === 'undefined') {
    return { list: [], added: false };
  }
  const current = getShortlistedFreelancers(ownerUid);
  const exists = current.some((f) => f.uid === item.uid);
  const next = exists
    ? current.filter((f) => f.uid !== item.uid)
    : [{ ...item, addedAt: new Date().toISOString() }, ...current].slice(0, 50);
  try {
    window.localStorage.setItem(`${PREFIX}${ownerUid}`, JSON.stringify(next));
  } catch {
    // Ignore storage quota issues cleanly
  }
  return { list: next, added: !exists };
}
