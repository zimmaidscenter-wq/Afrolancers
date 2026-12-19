import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db } from './firebase';
import type { PublicProfile } from '../types/marketplace';

interface JobAlertPayload {
  id: string;
  title: string;
  category: string;
  requiredSkills: string[];
  budgetMin: number;
  budgetMax: number;
  currency: string;
  clientId: string;
  clientName: string;
}

export async function notifyFreelancersForJob(
  job: JobAlertPayload,
): Promise<{ notifiedCount: number; matchedCount: number }> {
  try {
    const snap = await getDocs(
      query(collection(db, 'publicProfiles'), where('status', '==', 'published'), limit(60)),
    );
    const freelancers = snap.docs
      .map((d) => d.data() as PublicProfile)
      .filter((p) => p.accountType === 'freelancer' && p.uid !== job.clientId);

    if (freelancers.length === 0) {
      return { notifiedCount: 0, matchedCount: 0 };
    }

    const keywords = [
      job.category.toLowerCase(),
      ...job.requiredSkills.map((s) => s.toLowerCase()),
      ...job.title
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length >= 4),
    ];

    const matched = freelancers.filter((p) => {
      const hay = [p.headline || '', p.bio || '', ...(p.skills || [])].join(' ').toLowerCase();
      return keywords.some((kw) => hay.includes(kw));
    });

    // Notify matched specialists first; if fewer than 5 exact matches, broaden to active published freelancers
    const targets = (matched.length >= 3 ? matched : freelancers).slice(0, 25);
    const ts = Date.now();

    await Promise.all(
      targets.map(async (prof, idx) => {
        const notifId = `jobalert_${job.id.slice(0, 12)}_${prof.uid.slice(0, 10)}_${ts}_${idx}`;
        const title = `New Job Posted: ${job.title}`.slice(0, 155);
        const body = `${job.clientName} posted a ${job.category} role (${job.currency} ${job.budgetMin}-${job.budgetMax}). Click to submit your proposal.`.slice(0, 480);
        await setDoc(doc(db, 'notifications', notifId), {
          userId: prof.uid,
          title,
          body,
          type: 'job_alert',
          link: `/jobs/${job.id}`,
          read: false,
          createdAt: serverTimestamp(),
        });
      }),
    );

    return {
      notifiedCount: targets.length,
      matchedCount: matched.length,
    };
  } catch (err) {
    console.warn('Freelancer job notification dispatch note:', err);
    return { notifiedCount: 0, matchedCount: 0 };
  }
}
