import React, { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, X } from 'lucide-react';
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

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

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
        setSuccessMsg(`Password reset link sent to ${cleanEmail}.`);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to send password reset email.');
      } finally {
        setBusy(false);
      }
      return;
    }

    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    if (view === 'signup') {
      if (name.trim().length < 2) {
        setError('Please enter your name (at least 2 characters).');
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

  const inputCls =
    'w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-[12px] bg-[var(--c2)]/70 border border-[var(--line)] text-[var(--ink)] placeholder-[var(--mute)] focus:outline-none focus:bg-[var(--card)] focus:border-[var(--pri)] transition-colors';
  const passwordInputCls =
    'w-full pl-3.5 pr-10 py-2.5 min-h-[44px] text-sm rounded-[12px] bg-[var(--c2)]/70 border border-[var(--line)] text-[var(--ink)] placeholder-[var(--mute)] focus:outline-none focus:bg-[var(--card)] focus:border-[var(--pri)] transition-colors';
  const labelCls = 'block text-xs font-medium text-[var(--mute)] mb-1.5';

  const headingTitle =
    view === 'signup'
      ? 'Create Account'
      : view === 'reset'
        ? 'Reset Password'
        : 'Sign In';

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center bg-black/55 backdrop-blur-sm p-4 font-sans animate-[igModalFadeIn_200ms_ease-out]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        onClick={(e) => {
          if (e.target === e.currentTarget && !busy) {
            onClose();
          }
        }}
      >
        <div className="my-auto w-full max-w-[390px] rounded-[22px] border border-[var(--line)] bg-[var(--card)] p-6 shadow-[var(--sh)] text-[var(--ink)] animate-[igModalPopIn_260ms_cubic-bezier(0.16,1,0.3,1)]">
          {/* Top Bar */}
          <div className="flex items-center justify-between gap-3 mb-5">
            <div className="inline-flex items-center gap-2 font-display text-[13px] font-semibold tracking-[0.06em] text-[var(--ink)]">
              <span className="w-[26px] h-[26px] rounded-[8px] bg-[var(--pri)] text-[var(--on)] grid place-items-center shrink-0">
                <span
                  role="img"
                  aria-label="INVO GEN logo"
                  className="brand-logo-mark w-3.5 h-3.5 !bg-current"
                />
              </span>
              <span>INVO GEN</span>
            </div>

            <button
              type="button"
              disabled={busy}
              aria-label="Close"
              onClick={onClose}
              className="w-9 h-9 grid place-items-center rounded-full text-[var(--mute)] hover:text-[var(--ink)] hover:bg-[var(--c2)] transition-colors shrink-0 disabled:opacity-50"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div key={view} className="space-y-4 animate-view-enter">
            <div className="space-y-2">
              {view === 'reset' && (
                <button
                  type="button"
                  onClick={() => switchView('login')}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--pri)] hover:underline"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Back to Sign In
                </button>
              )}
              <h2
                id="auth-modal-title"
                className="font-display text-[22px] font-semibold tracking-[-0.02em] text-[var(--ink)]"
              >
                {headingTitle}
              </h2>
            </div>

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

            <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
              {view === 'signup' && (
                <div>
                  <label htmlFor="auth-name" className={labelCls}>
                    Name
                  </label>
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
              )}

              <div>
                <label htmlFor="auth-email" className={labelCls}>
                  Email
                </label>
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
                        className="text-xs font-medium text-[var(--pri)] hover:underline"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete={view === 'signup' ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={view === 'signup' ? 'Min. 6 characters' : 'Enter your password'}
                      className={passwordInputCls}
                    />
                    <button
                      type="button"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[var(--mute)] hover:text-[var(--ink)] transition-colors"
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
                    <input
                      id="auth-confirm-password"
                      type={showConfirmPassword ? 'text' : 'password'}
                      required
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter your password"
                      className={passwordInputCls}
                    />
                    <button
                      type="button"
                      aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                      onClick={() => setShowConfirmPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[var(--mute)] hover:text-[var(--ink)] transition-colors"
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
                className="w-full min-h-[44px] py-2.5 px-4 rounded-[12px] bg-[var(--pri)] hover:bg-[var(--pri-h)] text-[var(--on)] font-display font-medium text-sm transition-all duration-200 hover:-translate-y-0.5 flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {busy && <InlineSpinner className="w-4 h-4" />}
                {view === 'signup'
                  ? busy
                    ? 'Creating account...'
                    : 'Create Account'
                  : view === 'reset'
                    ? busy
                      ? 'Sending link...'
                      : 'Send Reset Link'
                    : busy
                      ? 'Signing in...'
                      : 'Sign In'}
              </button>
            </form>

            {view !== 'reset' && (
              <>
                <div className="relative flex items-center">
                  <div className="flex-grow border-t border-[var(--line)]" />
                  <span className="shrink mx-3 text-[11px] text-[var(--mute)]">or</span>
                  <div className="flex-grow border-t border-[var(--line)]" />
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={handleGoogle}
                  className="w-full min-h-[44px] py-2.5 px-4 rounded-[12px] border border-[var(--line)] bg-[var(--card)] hover:bg-[var(--c2)]/60 hover:border-[var(--pri)] text-[var(--ink)] font-display font-medium text-sm transition-colors flex items-center justify-center gap-2.5 disabled:opacity-60"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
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
                  Continue with Google
                </button>

                <p className="text-center text-xs text-[var(--mute)] pt-1">
                  {view === 'login' ? (
                    <>
                      New to INVO GEN?{' '}
                      <button
                        type="button"
                        onClick={() => switchView('signup')}
                        className="font-medium text-[var(--pri)] hover:underline"
                      >
                        Create Account
                      </button>
                    </>
                  ) : (
                    <>
                      Already have an account?{' '}
                      <button
                        type="button"
                        onClick={() => switchView('login')}
                        className="font-medium text-[var(--pri)] hover:underline"
                      >
                        Sign In
                      </button>
                    </>
                  )}
                </p>
              </>
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};
