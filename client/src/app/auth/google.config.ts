export const googleIdentityScript = 'https://accounts.google.com/gsi/client';

// The challenge supplies the public GOOGLE_CLIENT_ID from the API deployment.
export const googleChallenges = {
  'sign-in': '/api/auth/google/challenge',
  'account-deletion': '/api/account/delete/challenge',
} as const;
export type GooglePurpose = keyof typeof googleChallenges;
