import type { AuthMode } from '../context/AppDataContext';

const IGNORED_NAMES = new Set([
  'freelancer',
  'guest workspace',
  'guest',
  'beyond motion demo',
  'user',
  'invo gen',
]);

export function extractFirstName(
  displayName?: string | null,
  email?: string | null
): string | null {
  const cleaned = (displayName || '').trim();
  if (cleaned && !IGNORED_NAMES.has(cleaned.toLowerCase())) {
    const first = cleaned.split(/\s+/)[0]?.replace(/[^a-zA-Z0-9'-]/g, '') || '';
    if (first.length >= 2) {
      return first.charAt(0).toUpperCase() + first.slice(1);
    }
  }

  const fullEmail = (email || '').trim().toLowerCase();
  const emailLocal = fullEmail.split('@')[0]?.trim() || '';
  if (emailLocal && !fullEmail.endsWith('.local')) {
    const token = emailLocal.split(/[._-]+/)[0]?.replace(/[^a-zA-Z0-9'-]/g, '') || '';
    if (token.length >= 2 && !/^\d+$/.test(token)) {
      return token.charAt(0).toUpperCase() + token.slice(1);
    }
  }

  return null;
}

export function getTimeBasedGreeting(
  now: Date = new Date()
): 'Good morning' | 'Good afternoon' | 'Good evening' {
  const hour = now.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function buildDashboardGreeting(params: {
  displayName?: string | null;
  email?: string | null;
  isNewUser?: boolean;
  authMode: AuthMode;
  now?: Date;
}): { headline: string; subline: string } {
  const { displayName, email, isNewUser = false, authMode, now } = params;
  const firstName = extractFirstName(displayName, email);

  if (authMode === 'sandbox') {
    return {
      headline: `${getTimeBasedGreeting(now)} — Demo workspace`,
      subline: 'Exploring Beyond Motion sample studio. Sign in anytime to save your own data.',
    };
  }

  if (isNewUser) {
    return {
      headline: firstName ? `Welcome to INVO GEN, ${firstName}!` : 'Welcome to INVO GEN!',
      subline: 'Your clean workspace is ready — add your first client or create an invoice.',
    };
  }

  const timeGreeting = getTimeBasedGreeting(now);
  return {
    headline: firstName ? `${timeGreeting}, ${firstName}!` : `${timeGreeting}!`,
    subline: "Welcome back — here's your invoicing at a glance.",
  };
}

export function buildLandingGreeting(params: {
  displayName?: string | null;
  email?: string | null;
  isNewUser?: boolean;
}): { title: string; subtitle: string } {
  const firstName = extractFirstName(params.displayName, params.email);
  const title = firstName ? `Welcome back, ${firstName}!` : 'Welcome back!';
  const subtitle = params.isNewUser
    ? 'Your workspace is set up and ready to start invoicing.'
    : 'Ready to pick up where you left off?';
  return { title, subtitle };
}
