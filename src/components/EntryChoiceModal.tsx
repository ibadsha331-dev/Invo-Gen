import React, { useEffect } from 'react';
import { ArrowRight, LogIn, Play, UserPlus, X } from 'lucide-react';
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
        className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center bg-black/55 backdrop-blur-sm p-4 font-sans animate-[igModalFadeIn_200ms_ease-out]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="entry-choice-title"
        onClick={(e) => {
          if (e.target === e.currentTarget && !demoBusy) {
            onClose();
          }
        }}
      >
        <div className="my-auto w-full max-w-[380px] rounded-[22px] border border-[var(--line)] bg-[var(--card)] p-6 shadow-[var(--sh)] text-[var(--ink)] animate-[igModalPopIn_260ms_cubic-bezier(0.16,1,0.3,1)]">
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
              disabled={demoBusy}
              aria-label="Close"
              onClick={onClose}
              className="w-9 h-9 grid place-items-center rounded-full text-[var(--mute)] hover:text-[var(--ink)] hover:bg-[var(--c2)] transition-colors shrink-0 disabled:opacity-50"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <h2
            id="entry-choice-title"
            className="font-display text-[22px] font-semibold tracking-[-0.02em] text-[var(--ink)] mb-4"
          >
            Continue to workspace
          </h2>

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={demoBusy}
              onClick={onSelectSignIn}
              style={{ animationDelay: '30ms' }}
              className="group w-full min-h-[50px] px-4 py-3 rounded-[14px] border border-[var(--line)] bg-[var(--c2)]/65 hover:bg-[var(--card)] hover:border-[var(--pri)] hover:-translate-y-0.5 hover:shadow-[var(--sh-sm)] transition-all duration-200 flex items-center justify-between gap-3 disabled:opacity-60 animate-[igChoiceRise_280ms_cubic-bezier(0.16,1,0.3,1)_both]"
            >
              <span className="flex items-center gap-3">
                <LogIn className="w-[18px] h-[18px] text-[var(--pri)] shrink-0" />
                <span className="font-display text-[15px] font-medium text-[var(--ink)]">
                  Sign In
                </span>
              </span>
              <ArrowRight className="w-4 h-4 text-[var(--mute)] group-hover:text-[var(--pri)] group-hover:translate-x-0.5 transition-all shrink-0" />
            </button>

            <button
              type="button"
              disabled={demoBusy}
              onClick={onSelectCreateAccount}
              style={{ animationDelay: '70ms' }}
              className="group w-full min-h-[50px] px-4 py-3 rounded-[14px] border border-[var(--pri)] bg-[var(--pri)] hover:bg-[var(--pri-h)] hover:border-[var(--pri-h)] text-[var(--on)] hover:-translate-y-0.5 shadow-[0_8px_24px_-10px_rgba(var(--g),0.65)] transition-all duration-200 flex items-center justify-between gap-3 disabled:opacity-60 animate-[igChoiceRise_280ms_cubic-bezier(0.16,1,0.3,1)_both]"
            >
              <span className="flex items-center gap-3">
                <UserPlus className="w-[18px] h-[18px] shrink-0" />
                <span className="font-display text-[15px] font-medium">
                  Create Account
                </span>
              </span>
              <ArrowRight className="w-4 h-4 opacity-85 group-hover:translate-x-0.5 transition-transform shrink-0" />
            </button>

            <button
              type="button"
              disabled={demoBusy}
              onClick={onSelectDemo}
              style={{ animationDelay: '110ms' }}
              className="group w-full min-h-[50px] px-4 py-3 rounded-[14px] border border-[var(--line)] bg-transparent hover:bg-[var(--c2)]/70 hover:border-[var(--border-strong)] hover:-translate-y-0.5 transition-all duration-200 flex items-center justify-between gap-3 disabled:opacity-70 animate-[igChoiceRise_280ms_cubic-bezier(0.16,1,0.3,1)_both]"
            >
              <span className="flex items-center gap-3">
                {demoBusy ? (
                  <InlineSpinner className="w-[18px] h-[18px] text-[var(--pri)] shrink-0" />
                ) : (
                  <Play className="w-[18px] h-[18px] text-[var(--mute)] group-hover:text-[var(--ink)] transition-colors shrink-0" />
                )}
                <span className="font-display text-[15px] font-medium text-[var(--ink)]">
                  {demoBusy ? 'Opening Demo...' : 'Try Demo'}
                </span>
              </span>
              <ArrowRight className="w-4 h-4 text-[var(--mute)] group-hover:text-[var(--ink)] group-hover:translate-x-0.5 transition-all shrink-0" />
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};
