import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Lock, Mail, X } from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { ModalPortal } from './ui/SharedUi';

export type AuthModalMode = 'login' | 'signup' | 'reset' | 'update-password';

interface AuthModalProps {
  open: boolean;
  initialMode?: AuthModalMode;
  onClose: () => void;
  onSuccess?: () => void;
}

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
    changePassword,
    clearPasswordRecovery,
    enterSandboxMode,
  } = useAppData();
  const [mode, setMode] = useState<AuthModalMode>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setError('');
      setNotice('');
      setPassword('');
    }
  }, [open, initialMode]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      if (mode === 'login') {
        await signInWithEmail(email.trim(), password);
        onSuccess?.();
        onClose();
      } else if (mode === 'signup') {
        if (!name.trim()) throw new Error('Please enter your full name.');
        const { requiresEmailVerification } = await signUpWithEmail(
          name.trim(),
          email.trim(),
          password
        );
        if (requiresEmailVerification) {
          setNotice(
            'Account created. Check your email inbox for the verification link before signing in.'
          );
          setMode('login');
          setPassword('');
        } else {
          onSuccess?.();
          onClose();
        }
      } else if (mode === 'update-password') {
        if (password.length < 6) {
          throw new Error('Password must be at least 6 characters.');
        }
        await changePassword(password);
        clearPasswordRecovery();
        onSuccess?.();
        onClose();
      } else {
        await sendPasswordReset(email.trim());
        setNotice('Password reset instructions have been sent to your email.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      setError(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleGoogle = async () => {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await signInWithGoogle();
      onSuccess?.();
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      setError(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleSandbox = async () => {
    setBusy(true);
    await enterSandboxMode();
    setBusy(false);
    onSuccess?.();
    onClose();
  };

  const showGoogleOAuth = mode === 'login' || mode === 'signup';

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center bg-black/55 backdrop-blur-xs p-3 sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
      >
        <div className="my-auto w-full max-w-md bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl p-5 sm:p-6 shadow-xl space-y-5 text-[#111827] dark:text-[#F3F6FA]">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 id="auth-modal-title" className="text-lg font-semibold tracking-tight">
                {mode === 'login'
                  ? 'Sign in to INVO GEN'
                  : mode === 'signup'
                    ? 'Create workspace account'
                    : mode === 'update-password'
                      ? 'Set a new password'
                      : 'Reset password'}
              </h2>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
                {mode === 'reset'
                  ? 'Enter your account email to receive a reset link.'
                  : mode === 'update-password'
                    ? 'Enter your new password to finish recovering your account.'
                    : 'Sync your invoices, clients, and financial records.'}
              </p>
            </div>
            <button
              type="button"
              aria-label="Close sign in dialog"
              onClick={() => {
                if (mode === 'update-password') clearPasswordRecovery();
                onClose();
              }}
              className="text-[#64748B] dark:text-[#94A3B8] hover:text-[#111827] dark:hover:text-[#F3F6FA] p-2 sm:p-1.5 rounded-lg hover:bg-[#F4F7FA] dark:hover:bg-[#16202C] shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {error && (
            <div className="text-xs bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 rounded-lg p-3 leading-relaxed">
              {error}
            </div>
          )}
          {notice && (
            <div className="text-xs bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 rounded-lg p-3 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {showGoogleOAuth && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={handleGoogle}
                className="w-full min-h-[42px] sm:min-h-0 py-2.5 sm:py-2 px-4 rounded-lg bg-white dark:bg-[#16202C] border border-[#E5EAF0] dark:border-[#1F2A37] text-[#111827] dark:text-[#F3F6FA] font-medium text-sm hover:bg-[#F4F7FA] dark:hover:bg-[#17304A]/60 transition-colors flex items-center justify-center gap-2.5 disabled:opacity-60"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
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

              <div className="relative flex items-center">
                <div className="flex-grow border-t border-[#E5EAF0] dark:border-[#1F2A37]" />
                <span className="shrink mx-3 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                  or email
                </span>
                <div className="flex-grow border-t border-[#E5EAF0] dark:border-[#1F2A37]" />
              </div>
            </>
          )}

          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === 'signup' && (
              <div>
                <label
                  htmlFor="auth-name"
                  className="block text-xs font-medium text-[#64748B] dark:text-[#94A3B8] mb-1"
                >
                  Full Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your full name"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-[#F8FAFC] dark:bg-[#0D141D] border border-[#E5EAF0] dark:border-[#1F2A37] text-[#111827] dark:text-[#F3F6FA] placeholder-[#94A3B8] focus:outline-none focus:border-[#2B82C9] dark:focus:border-[#60A5FA]"
                />
              </div>
            )}

            {mode !== 'update-password' && (
              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-xs font-medium text-[#64748B] dark:text-[#94A3B8] mb-1"
                >
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#64748B] dark:text-[#94A3B8] absolute left-3 top-2.5" />
                  <input
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@studio.in"
                    className="w-full pl-9 pr-3 py-2 text-sm rounded-lg bg-[#F8FAFC] dark:bg-[#0D141D] border border-[#E5EAF0] dark:border-[#1F2A37] text-[#111827] dark:text-[#F3F6FA] placeholder-[#94A3B8] focus:outline-none focus:border-[#2B82C9] dark:focus:border-[#60A5FA]"
                  />
                </div>
              </div>
            )}

            {mode !== 'reset' && (
              <div>
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-medium text-[#64748B] dark:text-[#94A3B8] mb-1"
                >
                  {mode === 'update-password' ? 'New Password' : 'Password'}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#64748B] dark:text-[#94A3B8] absolute left-3 top-2.5" />
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-9 pr-3 py-2 text-sm rounded-lg bg-[#F8FAFC] dark:bg-[#0D141D] border border-[#E5EAF0] dark:border-[#1F2A37] text-[#111827] dark:text-[#F3F6FA] placeholder-[#94A3B8] focus:outline-none focus:border-[#2B82C9] dark:focus:border-[#60A5FA]"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[42px] sm:min-h-0 py-2.5 sm:py-2 px-4 rounded-lg bg-[#2B82C9] hover:bg-[#1E6BA8] text-white font-medium text-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {busy
                ? 'Please wait...'
                : mode === 'login'
                  ? 'Sign In'
                  : mode === 'signup'
                    ? 'Create Account'
                    : mode === 'update-password'
                      ? 'Update Password'
                      : 'Send Reset Link'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {mode !== 'update-password' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B] dark:text-[#94A3B8]">
                {mode === 'login' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setError('');
                        setNotice('');
                        setMode('signup');
                      }}
                      className="hover:text-[#111827] dark:hover:text-[#F3F6FA]"
                    >
                      Create an account
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setError('');
                        setNotice('');
                        setMode('reset');
                      }}
                      className="hover:text-[#111827] dark:hover:text-[#F3F6FA]"
                    >
                      Forgot password?
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setNotice('');
                      setMode('login');
                    }}
                    className="hover:text-[#111827] dark:hover:text-[#F3F6FA]"
                  >
                    Back to Sign In
                  </button>
                )}
              </div>

              <div className="pt-3 border-t border-[#E5EAF0] dark:border-[#1F2A37]">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSandbox}
                  className="w-full min-h-[42px] sm:min-h-0 py-2.5 sm:py-2 px-4 rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-[#F8FAFC] dark:bg-[#16202C] hover:bg-[#F4F7FA] dark:hover:bg-[#17304A]/60 text-xs font-medium text-[#111827] dark:text-[#F3F6FA] transition-colors flex items-center justify-center gap-2"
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
