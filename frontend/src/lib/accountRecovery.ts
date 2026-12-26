import type { Profile } from '@/types';

/** Wie man ohne Passwort wieder hineinkommt: bestätigte E-Mail, Codes oder gar nicht. null = Profil noch nicht geladen. */
export function recoveryState(profile: Profile | null | undefined): 'verified' | 'unverified' | 'codes' | 'none' | null {
  if (!profile) return null;
  if (profile.email && profile.emailVerified) return 'verified';
  if (profile.recoveryCodesRemaining <= 0) return 'none';
  return profile.email ? 'unverified' : 'codes';
}
