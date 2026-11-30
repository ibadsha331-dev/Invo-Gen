import React, { useState } from 'react';
import { ArrowRight, CheckCircle2, Lock, Mail, X } from 'lucide-react';
import { useAppData } from '../context/AppDataContext';

interface AuthModalProps {
  open: boolean;
  initialMode?: 'login' | 'signup' | 'reset';
  onClose: () => void;
  onSuccess?: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  initialMode = 'login',
  onClose,
  onSuccess,
}) => {
  const { signInWithGoogle, signInWithEmail, signUpWithEmail, sendPasswordReset, enterSandboxMode } = useAppData();
  const [mode, setMode] = useState<'login' | 'signup' | 'reset'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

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
        await signUpWithEmail(name.trim(), email.trim(), password);
        onSuccess?.();
        onClose();
      } else {
        await sendPasswordReset(email.trim());
        setNotice('Password reset instructions have been sent to your email.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      if (msg.includes('operation-not-allowed')) {
        setError(
          'Email/Password sign-in is not enabled in Firebase Console. Use Google Sign-In below or enable Email/Password in Firebase Console.'
        );
      } else {
        setError(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleGoogle = async () => {
    setError('');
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-lg p-6 shadow-xl space-y-5 text-[#202722] dark:text-[#F3F5F7]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="auth-modal-title" className="text-lg font-semibold tracking-tight">
              {mode === 'login' ? 'Sign in to INVO GEN' : mode === 'signup' ? 'Create workspace account' : 'Reset password'}
            </h2>
            <p className="text-xs text-[#515B54] dark:text-[#B7C0CA] mt-1">
              {mode === 'reset'
                ? 'Enter your account email to receive a reset link.'
                : 'Sync your invoices, clients, and financial records.'}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close sign in dialog"
            onClick={onClose}
            className="text-[#515B54] dark:text-[#B7C0CA] hover:text-[#202722] dark:hover:text-[#F3F5F7] p-1 rounded-md hover:bg-[#E8ECE8] dark:hover:bg-[#17212C]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="text-xs bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 rounded-md p-3 leading-relaxed">
            {error}
          </div>
        )}
        {notice && (
          <div className="text-xs bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 rounded-md p-3 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {mode !== 'reset' && (
          <button
            type="button"
            disabled={busy}
            onClick={handleGoogle}
            className="w-full py-2 px-4 rounded-md bg-white dark:bg-[#17212C] border border-[#C9D1CA] dark:border-[#293440] text-[#202722] dark:text-[#F3F5F7] font-medium text-sm hover:bg-[#E8ECE8] dark:hover:bg-[#203B50]/60 transition-colors flex items-center justify-center gap-2.5 disabled:opacity-60"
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
        )}

        <div className="relative flex items-center">
          <div className="flex-grow border-t border-[#C9D1CA] dark:border-[#293440]" />
          <span className="shrink mx-3 text-[11px] text-[#707B73] dark:text-[#8793A1]">or email</span>
          <div className="flex-grow border-t border-[#C9D1CA] dark:border-[#293440]" />
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === 'signup' && (
            <div>
              <label htmlFor="auth-name" className="block text-xs font-medium text-[#515B54] dark:text-[#B7C0CA] mb-1">
                Full Name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Aarav Mehta"
                className="w-full px-3 py-2 text-sm rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440] text-[#202722] dark:text-[#F3F5F7] placeholder-[#707B73] dark:placeholder-[#8793A1] focus:outline-none focus:border-[#5489AA] dark:focus:border-[#83B8D8]"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-medium text-[#515B54] dark:text-[#B7C0CA] mb-1">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-[#707B73] dark:text-[#8793A1] absolute left-3 top-2.5" />
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@studio.in"
                className="w-full pl-9 pr-3 py-2 text-sm rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440] text-[#202722] dark:text-[#F3F5F7] placeholder-[#707B73] dark:placeholder-[#8793A1] focus:outline-none focus:border-[#5489AA] dark:focus:border-[#83B8D8]"
              />
            </div>
          </div>

          {mode !== 'reset' && (
            <div>
              <label htmlFor="auth-password" className="block text-xs font-medium text-[#515B54] dark:text-[#B7C0CA] mb-1">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#707B73] dark:text-[#8793A1] absolute left-3 top-2.5" />
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440] text-[#202722] dark:text-[#F3F5F7] placeholder-[#707B73] dark:placeholder-[#8793A1] focus:outline-none focus:border-[#5489AA] dark:focus:border-[#83B8D8]"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full py-2 px-4 rounded-md bg-[#5489AA] hover:bg-[#416F8D] text-white font-medium text-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {busy
              ? 'Please wait...'
              : mode === 'login'
                ? 'Sign In'
                : mode === 'signup'
                  ? 'Create Account'
                  : 'Send Reset Link'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#515B54] dark:text-[#B7C0CA]">
          {mode === 'login' ? (
            <>
              <button type="button" onClick={() => setMode('signup')} className="hover:text-[#202722] dark:hover:text-[#F3F5F7]">
                Create an account
              </button>
              <button type="button" onClick={() => setMode('reset')} className="hover:text-[#202722] dark:hover:text-[#F3F5F7]">
                Forgot password?
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setMode('login')} className="hover:text-[#202722] dark:hover:text-[#F3F5F7]">
              Back to Sign In
            </button>
          )}
        </div>

        <div className="pt-3 border-t border-[#C9D1CA] dark:border-[#293440]">
          <button
            type="button"
            disabled={busy}
            onClick={handleSandbox}
            className="w-full py-2 px-4 rounded-md border border-[#C9D1CA] dark:border-[#293440] bg-[#F5F6F3] dark:bg-[#17212C] hover:bg-[#E8ECE8] dark:hover:bg-[#203B50]/60 text-xs font-medium text-[#202722] dark:text-[#F3F5F7] transition-colors flex items-center justify-center gap-2"
          >
            Open Local Workspace
          </button>
        </div>
      </div>
    </div>
  );
};
