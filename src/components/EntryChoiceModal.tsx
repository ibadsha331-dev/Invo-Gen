import React, { useEffect } from 'react';
import { ArrowRight, LogIn, Sparkles, UserPlus, X } from 'lucide-react';
import { InlineSpinner } from './ui/MotionPrimitives';
import { ModalPortal } from './ui/SharedUi';

interface EntryChoiceModalProps {
  open: boolean;
  demoBusy?: boolean;
  onClose: () => void;
  onSelectSignIn: () => void;
  onSelectCreateAccount: () => void;
  onSelectDemo: () => void;
}

export const EntryChoiceModal: React.FC<EntryChoiceModalProps> = ({
  open,
  demoBusy = false,
  onClose,
  onSelectSignIn,
  onSelectCreateAccount,
  onSelectDemo,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !demoBusy) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, demoBusy, onClose]);

  if (!open) return null;

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center bg-black/55 backdrop-blur-xs p-3 sm:p-4 font-sans animate-[igModalFadeIn_200ms_ease-out]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="entry-choice-title"
        onClick={(e) => {
          if (e.target === e.currentTarget && !demoBusy) {
            onClose();
          }
        }}
      >
        <div className="my-auto w-full max-w-lg bg-[var(--card)] border border-[var(--line)] rounded-[22px] p-5 sm:p-6 shadow-[var(--sh)] space-y-5 text-[var(--ink)] animate-[igModalPopIn_260ms_cubic-bezier(0.22,1,0.36,1)]">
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
                  id="entry-choice-title"
                  className="font-display text-xl font-semibold tracking-[-0.02em] text-[var(--ink)]"
                >
                  Choose how to get started
                </h2>
                <p className="text-xs sm:text-[13px] text-[var(--mute)] mt-1 leading-relaxed">
                  Sign in to your cloud workspace, create a free account, or explore with isolated sample studio data.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={demoBusy}
              aria-label="Close workspace options"
              onClick={onClose}
              className="text-[var(--mute)] hover:text-[var(--ink)] p-2 sm:p-1.5 rounded-full hover:bg-[var(--c2)] transition-colors shrink-0 disabled:opacity-50"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Three Choice Cards */}
          <div className="space-y-2.5">
            {/* Option 1: Sign In */}
            <button
              type="button"
              disabled={demoBusy}
              onClick={onSelectSignIn}
              className="group w-full text-left p-4 rounded-[16px] border border-[var(--line)] bg-[var(--c2)] hover:bg-[var(--card)] hover:border-[var(--pri)] hover:-translate-y-0.5 hover:shadow-[var(--sh-sm)] transition-all duration-200 flex items-center gap-3.5 disabled:opacity-60"
            >
              <span className="w-10 h-10 rounded-[12px] bg-[color-mix(in_srgb,var(--pri)_13%,transparent)] text-[var(--pri)] grid place-items-center shrink-0 transition-transform duration-200 group-hover:scale-105">
                <LogIn className="w-4 h-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-sm font-semibold text-[var(--ink)]">
                    Sign In
                  </span>
                  <span className="text-[11px] font-medium text-[var(--mute)]">
                    Existing account
                  </span>
                </div>
                <p className="text-xs text-[var(--mute)] mt-0.5 leading-snug">
                  Access your saved invoices, clients, receipts, and business settings.
                </p>
              </div>
              <ArrowRight className="w-4 h-4 text-[var(--mute)] group-hover:text-[var(--pri)] group-hover:translate-x-0.5 transition-all shrink-0" />
            </button>

            {/* Option 2: Create Account */}
            <button
              type="button"
              disabled={demoBusy}
              onClick={onSelectCreateAccount}
              className="group w-full text-left p-4 rounded-[16px] border border-[color-mix(in_srgb,var(--pri)_35%,var(--line))] bg-[color-mix(in_srgb,var(--pri)_6%,var(--card))] hover:bg-[var(--card)] hover:border-[var(--pri)] hover:-translate-y-0.5 hover:shadow-[var(--sh-sm)] transition-all duration-200 flex items-center gap-3.5 disabled:opacity-60"
            >
              <span className="w-10 h-10 rounded-[12px] bg-[var(--pri)] text-[var(--on)] grid place-items-center shrink-0 transition-transform duration-200 group-hover:scale-105 shadow-[0_6px_16px_-6px_rgba(var(--g),0.55)]">
                <UserPlus className="w-4 h-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-sm font-semibold text-[var(--ink)]">
                    Create Account
                  </span>
                  <span className="text-[11px] font-medium text-[var(--pri)]">
                    Cloud sync
                  </span>
                </div>
                <p className="text-xs text-[var(--mute)] mt-0.5 leading-snug">
                  Start your own private workspace backed by real-time cloud storage.
                </p>
              </div>
              <ArrowRight className="w-4 h-4 text-[var(--pri)] group-hover:translate-x-0.5 transition-transform shrink-0" />
            </button>

            {/* Option 3: Try Demo Account */}
            <button
              type="button"
              disabled={demoBusy}
              onClick={onSelectDemo}
              className="group w-full text-left p-4 rounded-[16px] border border-[var(--line)] bg-[var(--c2)] hover:bg-[var(--card)] hover:border-[var(--ink)]/35 hover:-translate-y-0.5 hover:shadow-[var(--sh-sm)] transition-all duration-200 flex items-center gap-3.5 disabled:opacity-70"
            >
              <span className="w-10 h-10 rounded-[12px] bg-[var(--card)] border border-[var(--line)] text-[var(--ink)] grid place-items-center shrink-0 transition-transform duration-200 group-hover:scale-105">
                {demoBusy ? (
                  <InlineSpinner className="w-4 h-4" />
                ) : (
                  <Sparkles className="w-4 h-4 text-[var(--pri)]" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-sm font-semibold text-[var(--ink)]">
                    {demoBusy ? 'Opening Demo Studio...' : 'Try Demo Account'}
                  </span>
                  <span className="text-[11px] font-medium text-[var(--mute)]">
                    No signup needed
                  </span>
                </div>
                <p className="text-xs text-[var(--mute)] mt-0.5 leading-snug">
                  Explore preloaded sample invoices locally—kept separate from real accounts.
                </p>
              </div>
              <ArrowRight className="w-4 h-4 text-[var(--mute)] group-hover:text-[var(--ink)] group-hover:translate-x-0.5 transition-all shrink-0" />
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};
