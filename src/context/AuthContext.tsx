import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  logOut,
  OperationType,
  signInWithGoogle,
} from '../lib/firebase';
import { getMonthlyProposalTokenAllowance, logTokenTransaction } from '../lib/monetisation';
import { usePlatform } from './PlatformContext';
import type { AccountType, NotificationItem, PublicProfile, UserAccount } from '../types/marketplace';

interface OnboardingInput {
  fullName: string;
  username: string;
  phone: string;
  country: string;
  city: string;
  accountType: 'freelancer' | 'client' | 'company';
  headline?: string;
  termsAccepted: boolean;
}

interface AuthContextValue {
  firebaseUser: FirebaseUser | null;
  authReady: boolean;
  userAccount: UserAccount | null;
  publicProfile: PublicProfile | null;
  isAdmin: boolean;
  needsOnboarding: boolean;
  notifications: NotificationItem[];
  unreadCount: number;
  loginWithGoogle: (preferredAccountType?: AccountType) => Promise<void>;
  completeOnboarding: (input: OnboardingInput) => Promise<void>;
  refreshAccount: () => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { monetisation } = usePlatform();
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [userAccount, setUserAccount] = useState<UserAccount | null>(null);
  const [publicProfile, setPublicProfile] = useState<PublicProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  const loadUserRecords = useCallback(async (user: FirebaseUser) => {
    try {
      const userSnap = await getDoc(doc(db, 'users', user.uid));
      if (userSnap.exists()) {
        let data = userSnap.data() as UserAccount;

        // Monthly Proposal Token allocation for freelancers (once per 28+ days)
        if (data.accountType === 'freelancer' && user.emailVerified) {
          const tsObj = data.lastMonthlyTokenGrantAt as { seconds?: number; toMillis?: () => number } | undefined;
          const lastMs = tsObj?.toMillis ? tsObj.toMillis() : tsObj?.seconds ? tsObj.seconds * 1000 : 0;
          const elapsedDays = lastMs ? (Date.now() - lastMs) / (1000 * 60 * 60 * 24) : 999;
          const monthlyGrant = getMonthlyProposalTokenAllowance(
            monetisation,
            data.subscriptionPlanId,
            data.accountType,
          );
          if (monthlyGrant > 0 && elapsedDays >= 28) {
            const currentProposalTokens = Number(data.proposalTokens ?? 0);
            const nextTokens = currentProposalTokens + monthlyGrant;
            try {
              await updateDoc(doc(db, 'users', user.uid), {
                proposalTokens: nextTokens,
                lastMonthlyTokenGrantAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
              data = { ...data, proposalTokens: nextTokens };
              await logTokenTransaction({
                userId: user.uid,
                creditType: 'proposal_tokens',
                action: 'monthly_allocation',
                delta: monthlyGrant,
                balanceAfter: nextTokens,
                referenceId: data.subscriptionPlanId || 'freelancer-free',
                note: `Monthly Proposal Token allocation (+${monthlyGrant} for ${data.subscriptionPlanId || 'Free'} plan).`,
              });
              try {
                const notifId = `monthly_pt_${user.uid.slice(0, 10)}_${Date.now()}`;
                await setDoc(doc(db, 'notifications', notifId), {
                  userId: user.uid,
                  title: `+${monthlyGrant} Monthly Proposal Tokens Added`,
                  body: `Your monthly ${monthlyGrant} Proposal Tokens have been credited (balance: ${nextTokens}).`,
                  type: 'tokens',
                  link: '/dashboard',
                  read: false,
                  createdAt: serverTimestamp(),
                });
              } catch {
                // Non-blocking notification
              }
            } catch {
              // Skip silently if rule/network blocks concurrent update
            }
          }
        }

        setUserAccount({
          ...data,
          proposalTokens: data.proposalTokens ?? 0,
        });
        setNeedsOnboarding(false);
        const pubSnap = await getDoc(doc(db, 'publicProfiles', user.uid));
        setPublicProfile(pubSnap.exists() ? (pubSnap.data() as PublicProfile) : null);
      } else {
        setUserAccount(null);
        setPublicProfile(null);
        setNeedsOnboarding(true);
      }

      // Admin verification check (bootstrapped owner email or /admins registry)
      let adminFlag =
        user.emailVerified === true &&
        user.email?.toLowerCase() === 'zimmaidscentre@gmail.com';
      if (!adminFlag) {
        try {
          const adminSnap = await getDoc(doc(db, 'admins', user.uid));
          if (adminSnap.exists()) adminFlag = true;
        } catch {
          // Non-admin read is denied cleanly
        }
      }
      setIsAdmin(adminFlag);
    } catch (err) {
      console.error('Error loading account:', err);
    }
  }, [monetisation]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        await loadUserRecords(user);
      } else {
        setUserAccount(null);
        setPublicProfile(null);
        setIsAdmin(false);
        setNeedsOnboarding(false);
        setNotifications([]);
      }
      setAuthReady(true);
    });
    return unsub;
  }, [loadUserRecords]);

  // Live notifications listener when authenticated
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    const q = query(
      collection(db, 'notifications'),
      where('userId', '==', firebaseUser.uid),
      limit(25),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items = snap.docs.map((d) => ({ id: d.id, ...d.data() } as NotificationItem));
        setNotifications(items);
      },
      (err) => {
        console.warn('Notifications listener error:', err);
      },
    );
    return unsub;
  }, [authReady, firebaseUser]);

  const loginWithGoogle = async (preferredAccountType?: AccountType) => {
    if (preferredAccountType) {
      sessionStorage.setItem('afrolancers_preferred_type', preferredAccountType);
    }
    const cred = await signInWithGoogle();
    if (cred.user) {
      await loadUserRecords(cred.user);
      // Record security login event
      try {
        const eventId = `evt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        await setDoc(doc(db, 'securityEvents', eventId), {
          userId: cred.user.uid,
          eventType: 'USER_LOGIN',
          severity: 'info',
          detail: `Google Sign-In completed from ${navigator.platform || 'browser'}.`,
          createdAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking audit log
      }
    }
  };

  const completeOnboarding = async (input: OnboardingInput) => {
    if (!firebaseUser) throw new Error('Sign in required to create your account.');
    if (!input.termsAccepted) throw new Error('Please accept the Terms of Service and Privacy Policy.');

    const cleanUsername = input.username
      .toLowerCase()
      .replace(/[^a-z0-9_.-]/g, '')
      .slice(0, 40) || `user_${firebaseUser.uid.slice(0, 8)}`;

    const registrationProposalTokens =
      input.accountType === 'freelancer'
        ? Math.min(50, Math.max(0, monetisation.proposalTokenConfig?.registrationBonus ?? 20))
        : 0;
    const starterAiCredits = 25;

    const userDoc: Record<string, unknown> = {
      uid: firebaseUser.uid,
      email: firebaseUser.email || '',
      fullName: input.fullName.trim().slice(0, 120),
      username: cleanUsername,
      phone: input.phone.trim().slice(0, 40),
      country: input.country.trim().slice(0, 80) || 'Zimbabwe',
      city: input.city.trim().slice(0, 80) || 'Harare',
      accountType: input.accountType,
      role: 'user',
      avatarUrl: firebaseUser.photoURL || '',
      verified: false,
      suspended: false,
      twoFactorEnabled: false,
      aiCredits: starterAiCredits,
      proposalTokens: registrationProposalTokens,
      lastMonthlyTokenGrantAt: serverTimestamp(),
      subscriptionPlanId: input.accountType === 'freelancer' ? 'freelancer-free' : 'client-free',
      subscriptionStatus: 'active',
      termsAccepted: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(doc(db, 'users', firebaseUser.uid), userDoc);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${firebaseUser.uid}`);
    }

    if (registrationProposalTokens > 0) {
      await logTokenTransaction({
        userId: firebaseUser.uid,
        creditType: 'proposal_tokens',
        action: 'registration_bonus',
        delta: registrationProposalTokens,
        balanceAfter: registrationProposalTokens,
        note: `Welcome bonus: +${registrationProposalTokens} free Proposal Tokens upon registration.`,
      });
    }
    await logTokenTransaction({
      userId: firebaseUser.uid,
      creditType: 'ai_credits',
      action: 'registration_bonus',
      delta: starterAiCredits,
      balanceAfter: starterAiCredits,
      note: `Starter AI Credits (+${starterAiCredits}) for AI Profile Builder, Proposals & Translations.`,
    });

    const publicDoc: Record<string, unknown> = {
      uid: firebaseUser.uid,
      accountType: input.accountType,
      displayName: input.fullName.trim().slice(0, 120),
      username: cleanUsername,
      headline:
        input.headline?.trim() ||
        (input.accountType === 'freelancer'
          ? 'Digital Specialist on Afro-Lancers.com'
          : input.accountType === 'company'
          ? 'Hiring Organization'
          : 'Client'),
      bio: '',
      avatarUrl: firebaseUser.photoURL || '',
      country: input.country.trim().slice(0, 80) || 'Zimbabwe',
      city: input.city.trim().slice(0, 80) || 'Harare',
      languages: ['English'],
      skills: [],
      experienceYears: 1,
      hourlyRate: 25,
      currency: 'USD',
      availabilityStatus: 'available',
      verified: false,
      achievementTier: 'Standard',
      featured: false,
      portfolioPromoted: false,
      ratingAvg: 0,
      reviewCount: 0,
      completedProjects: 0,
      responseTimeHours: 4,
      profileCompletion: 45,
      status: 'published',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(doc(db, 'publicProfiles', firebaseUser.uid), publicDoc);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `publicProfiles/${firebaseUser.uid}`);
    }

    try {
      const notifId = `welcome_${firebaseUser.uid.slice(0, 12)}_${Date.now()}`;
      await setDoc(doc(db, 'notifications', notifId), {
        userId: firebaseUser.uid,
        title: 'Welcome to Afro-Lancers.com',
        body:
          input.accountType === 'freelancer'
            ? `Your freelancer account is live with ${registrationProposalTokens} free Proposal Tokens & ${starterAiCredits} AI Credits.`
            : `Your account is active with ${starterAiCredits} starter AI Credits.`,
        type: 'welcome',
        link: '/dashboard',
        read: false,
        createdAt: serverTimestamp(),
      });
    } catch {
      // Non-blocking welcome notification
    }

    await loadUserRecords(firebaseUser);
  };

  const refreshAccount = async () => {
    if (firebaseUser) {
      await loadUserRecords(firebaseUser);
    }
  };

  const markNotificationRead = async (id: string) => {
    try {
      await updateDoc(doc(db, 'notifications', id), { read: true });
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `notifications/${id}`);
    }
  };

  const logout = async () => {
    await logOut();
  };

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        authReady,
        userAccount,
        publicProfile,
        isAdmin,
        needsOnboarding,
        notifications,
        unreadCount,
        loginWithGoogle,
        completeOnboarding,
        refreshAccount,
        markNotificationRead,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
