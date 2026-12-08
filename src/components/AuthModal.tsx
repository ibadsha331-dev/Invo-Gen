import React, { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Lock, Mail, User, X } from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { InlineSpinner } from './ui/MotionPrimitives';
import { ModalPortal } from './ui/SharedUi';

export type AuthModalMode = 'login' | 'signup';
type InternalAuthView = 'login' | 'signup' | 'reset';

interface AuthModalProps {
  open: boolean;
  initialMode?: AuthModalMode;
  onClose: () => void;
  onSuccess?: () => void;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  initialMode = 'login',
  onClose,
  onSuccess,
}) => {
  const {
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    sendPasswordReset,
    enterSandboxMode,
  } = useAppData();

  const [view, setView] = useState<InternalAuthView>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    if (open) {
      setView(initialMode);
      setError('');
      setSuccessMsg('');
      setPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      setShowConfirmPassword(false);
    }
  }, [open, initialMode]);

  if (!open) return null;

  const switchView = (next: InternalAuthView) => {
    setView(next);
    setError('');
    setSuccessMsg('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    const cleanEmail = email.trim();
    if (!EMAIL_REGEX.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    if (view === 'reset') {
      setBusy(true);
      try {
        await sendPasswordReset(cleanEmail);
        setSuccessMsg(
          `Password reset link sent to ${cleanEmail}. Check your inbox and spam folder.`
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to send password reset email.');
      } finally {
        setBusy(false);
      }
      return;
    }

    if (password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }

    if (view === 'signup') {
      if (name.trim().length < 2) {
        setError('Please enter your name or studio name (at least 2 characters).');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setBusy(true);
    try {
      if (view === 'signup') {
        await signUpWithEmail(name, cleanEmail, password);
      } else {
        await signInWithEmail(cleanEmail, password);
      }
      onSuccess?.();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : view === 'signup'
            ? 'Unable to create account.'
            : 'Unable to sign in.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleGoogle = async () => {
    setError('');
    setSuccessMsg('');
    setBusy(true);
    try {
      await signInWithGoogle();
      onSuccess?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSandbox = async () => {
    setError('');
    setBusy(true);
    try {
      await enterSandboxMode();
      onSuccess?.();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const inputCls =
    'w-full pl-10 pr-10 py-2.5 text-sm rounded-[12px] bg-[var(--c2)] border border-[var(--line)] text-[var(--ink)] placeholder-[var(--mute)] focus:outline-none focus:border-[var(--pri)] transition-colors';
  const labelCls = 'block text-xs font-medium text-[var(--mute)] mb-1.5';

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center bg-black/55 backdrop-blur-xs p-3 sm:p-4 font-sans"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
      >
        <div className="my-auto w-full max-w-md bg-[var(--card)] border border-[var(--line)] rounded-[20px] p-5 sm:p-6 shadow-[var(--sh)] space-y-4 text-[var(--ink)]">
          {/* Header */}
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 font-display text-xs font-semibold tracking-[0.05em] text-[var(--ink)]">
                <span className="w-6 h-6 rounded-[7px] bg-[var(--pri)] text-[var(--on)] grid place-items-center shrink-0">
                  <span
                    role="img"
                    aria-label="INVO GEN logo"
                    className="brand-logo-mark w-3.5 h-3.5 !bg-current"
                  />
                </span>
                <span>INVO GEN</span>
              </div>
              <div>
                <h2
                  id="auth-modal-title"
                  className="font-display text-lg font-semibold tracking-[-0.015em] text-[var(--ink)]"
                >
                  {view === 'signup'
                    ? 'Create your workspace'
                    : view === 'reset'
                      ? 'Reset your password'
                      : 'Sign in to INVO GEN'}
                </h2>
                <p className="text-xs text-[var(--mute)] mt-0.5">
                  {view === 'signup'
                    ? 'Start with a clean, private cloud workspace synced to your account.'
                    : view === 'reset'
                      ? 'Enter your email address and we will send a password reset link.'
                      : 'Access your invoices, clients, and payment records across devices.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close sign in dialog"
              onClick={onClose}
              className="text-[var(--mute)] hover:text-[var(--ink)] p-2 sm:p-1.5 rounded-full hover:bg-[var(--c2)] transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Separate Sign In / Sign Up Switcher */}
          {view !== 'reset' ? (
            <div
              className="grid grid-cols-2 p-1 rounded-full bg-[var(--c2)] border border-[var(--line)]"
              role="tablist"
              aria-label="Authentication mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={view === 'login'}
                onClick={() => switchView('login')}
                className={`py-2 text-xs font-medium rounded-full transition-colors ${
                  view === 'login'
                    ? 'bg-[var(--ink)] text-[var(--bg)]'
                    : 'text-[var(--mute)] hover:text-[var(--ink)]'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={view === 'signup'}
                onClick={() => switchView('signup')}
                className={`py-2 text-xs font-medium rounded-full transition-colors ${
                  view === 'signup'
                    ? 'bg-[var(--ink)] text-[var(--bg)]'
                    : 'text-[var(--mute)] hover:text-[var(--ink)]'
                }`}
              >
                Create Account
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => switchView('login')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--pri)] hover:underline"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Sign In
            </button>
          )}

          {error && (
            <div
              role="alert"
              className="text-xs bg-[color-mix(in_srgb,var(--bad)_10%,transparent)] border border-[color-mix(in_srgb,var(--bad)_28%,transparent)] text-[var(--bad)] rounded-[12px] p-3 leading-relaxed"
            >
              {error}
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="text-xs bg-[color-mix(in_srgb,var(--ok)_10%,transparent)] border border-[color-mix(in_srgb,var(--ok)_28%,transparent)] text-[var(--ok)] rounded-[12px] p-3 leading-relaxed flex items-start gap-2"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Email / Password Form */}
          <form onSubmit={handleSubmit} className="space-y-3" noValidate>
            {view === 'signup' && (
              <div>
                <label htmlFor="auth-name" className={labelCls}>
                  Full Name or Studio Name
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-[var(--mute)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="auth-name"
                    type="text"
                    required
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Alex Morgan"
                    className={inputCls}
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className={labelCls}>
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[var(--mute)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@studio.com"
                  className={inputCls}
                />
              </div>
            </div>

            {view !== 'reset' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="auth-password" className="text-xs font-medium text-[var(--mute)]">
                    Password
                  </label>
                  {view === 'login' && (
                    <button
                      type="button"
                      onClick={() => switchView('reset')}
                      className="text-[11px] font-medium text-[var(--pri)] hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[var(--mute)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete={view === 'signup' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={view === 'signup' ? 'At least 6 characters' : 'Enter password'}
                    className={inputCls}
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--mute)] hover:text-[var(--ink)]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            {view === 'signup' && (
              <div>
                <label htmlFor="auth-confirm-password" className={labelCls}>
                  Confirm Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[var(--mute)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="auth-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className={inputCls}
                  />
                  <button
                    type="button"
                    aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--mute)] hover:text-[var(--ink)]"
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[44px] py-2.5 px-5 rounded-full bg-[var(--pri)] hover:bg-[var(--pri-h)] text-[var(--on)] font-medium text-sm transition-all duration-200 hover:-translate-y-0.5 flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {busy && <InlineSpinner className="w-4 h-4" />}
              {view === 'signup'
                ? busy
                  ? 'Creating account...'
                  : 'Create Free Account'
                : view === 'reset'
                  ? busy
                    ? 'Sending reset link...'
                    : 'Send Password Reset Email'
                  : busy
                    ? 'Signing in...'
                    : 'Sign In with Email'}
            </button>
          </form>

          {view !== 'reset' && (
            <>
              <div className="relative flex items-center">
                <div className="flex-grow border-t border-[var(--line)]" />
                <span className="shrink mx-3 text-[11px] text-[var(--mute)]">or</span>
                <div className="flex-grow border-t border-[var(--line)]" />
              </div>

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleGoogle}
                  className="w-full min-h-[42px] py-2.5 px-5 rounded-full border border-[var(--line)] bg-[var(--card)] hover:border-[var(--pri)] text-[var(--ink)] font-medium text-xs transition-colors flex items-center justify-center gap-2.5 disabled:opacity-60"
                >
                  <span className="w-4 h-4 rounded-full bg-white flex items-center justify-center shrink-0">
                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.08.72-2.46 1.15-4.22 1.15-3.24 0-5.99-2.19-6.97-5.14H1.03v3.14C3.04 21.14 7.21 24 12 24Z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.03 14a7.17 7.17 0 0 1 0-4V6.86H1.03a11.99 11.99 0 0 0 0 10.28L5.03 14Z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.86c1.79 0 3.4.62 4.66 1.83l3.5-3.5C18.07 1.19 15.29 0 12 0 7.21 0 3.04 2.86 1.03 6.86L5.03 10c.98-2.95 3.73-5.14 6.97-5.14Z"
                      />
                    </svg>
                  </span>
                  Continue with Google
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSandbox}
                  className="w-full min-h-[40px] py-2 px-5 rounded-full border border-[var(--line)] bg-[var(--c2)] hover:border-[var(--pri)] text-xs font-medium text-[var(--mute)] hover:text-[var(--ink)] transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  Explore Demo Account (Beyond Motion)
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </ModalPortal>
  );
};
