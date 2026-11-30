import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, ArrowUpRight, Moon, Sun } from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { AuthModal } from './AuthModal';
import { InlineSpinner, Reveal } from './ui/MotionPrimitives';
import { INVOICE_THEME_PRESETS } from '../lib/invoiceColors';

const TEMPLATE_OPTIONS = [
  { id: 'minimal-editorial', name: 'Minimal / Editorial' },
  { id: 'bold-statement', name: 'Bold / Statement' },
  { id: 'modern-card', name: 'Modern / Card' },
  { id: 'creative-agency', name: 'Creative / Agency' },
] as const;

type ShowcaseTemplateId = (typeof TEMPLATE_OPTIONS)[number]['id'];

const FEATURES = [
  {
    id: 'invoicing',
    title: 'Invoicing',
    desc: 'Structured A4 documents with 12 currencies, optional tax toggles, and crisp PDF export.',
  },
  {
    id: 'payments',
    title: 'Payments & UPI',
    desc: 'Log partial or full settlements and generate dynamic UPI Scan to Pay QR codes for unpaid balances.',
  },
  {
    id: 'projects',
    title: 'Projects',
    desc: 'Track client deliverables across statuses and turn finished work into an invoice in one click.',
  },
  {
    id: 'overview',
    title: 'Business Overview',
    desc: 'Currency-isolated summaries for received, outstanding, overdue, and total invoiced amounts.',
  },
] as const;

/** Small, aligned SVG/CSS 3D miniature floating invoice sheet (top-left lighting) */
const Mini3DInvoiceArtifact: React.FC = () => (
  <div
    className="w-28 select-none"
    style={{ transform: 'perspective(600px) rotateY(12deg) rotateX(6deg)' }}
  >
    <svg
      viewBox="0 0 112 136"
      className="w-full h-auto drop-shadow-[0_14px_20px_rgba(15,23,42,0.16)] dark:drop-shadow-[0_16px_24px_rgba(0,0,0,0.65)]"
      fill="none"
    >
      {/* Back depth layer */}
      <rect x="10" y="10" width="96" height="120" rx="8" fill="#D5E5EF" className="dark:fill-[#1A2634]" />
      {/* Front paper sheet */}
      <rect
        x="4"
        y="4"
        width="96"
        height="120"
        rx="8"
        fill="#FFFFFF"
        stroke="#C9D1CA"
        strokeWidth="1.2"
        className="dark:stroke-[#3B4855]"
      />
      {/* Top-left subtle specular edge */}
      <path d="M12 5H92" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" opacity="0.8" />
      <rect x="14" y="16" width="28" height="5" rx="2" fill="#202722" />
      <rect x="66" y="16" width="24" height="5" rx="2" fill="#5489AA" />
      <line x1="14" y1="30" x2="90" y2="30" stroke="#E8ECE8" strokeWidth="1.2" />
      <rect x="14" y="39" width="46" height="4" rx="1.5" fill="#707B73" opacity="0.55" />
      <rect x="70" y="39" width="20" height="4" rx="1.5" fill="#202722" opacity="0.8" />
      <rect x="14" y="51" width="38" height="4" rx="1.5" fill="#707B73" opacity="0.45" />
      <rect x="70" y="51" width="20" height="4" rx="1.5" fill="#202722" opacity="0.8" />
      <rect x="14" y="63" width="42" height="4" rx="1.5" fill="#707B73" opacity="0.45" />
      <rect x="70" y="63" width="20" height="4" rx="1.5" fill="#202722" opacity="0.8" />
      <line x1="14" y1="82" x2="90" y2="82" stroke="#E8ECE8" strokeWidth="1.2" />
      <rect x="52" y="92" width="38" height="16" rx="4" fill="#E1EDF4" />
      <rect x="58" y="98" width="26" height="4.5" rx="1.5" fill="#416F8D" />
    </svg>
  </div>
);

/** Small, aligned SVG/CSS 3D dimensional currency disc & payment badge (top-left lighting) */
const Mini3DPaymentArtifact: React.FC = () => (
  <div
    className="w-28 flex flex-col items-end gap-2.5 select-none"
    style={{ transform: 'perspective(600px) rotateY(-12deg) rotateX(6deg)' }}
  >
    <svg
      viewBox="0 0 112 96"
      className="w-full h-auto drop-shadow-[0_14px_20px_rgba(15,23,42,0.16)] dark:drop-shadow-[0_16px_24px_rgba(0,0,0,0.65)]"
      fill="none"
    >
      {/* Dimensional Currency Disc */}
      <ellipse cx="44" cy="48" rx="22" ry="22" fill="#416F8D" />
      <ellipse cx="41" cy="44" rx="22" ry="22" fill="#5489AA" stroke="#83B8D8" strokeWidth="1.2" />
      <path
        d="M35 36H47M35 42H47M35 42C41 42 44 45 44 49C44 52 40 54 35 54L45 60"
        stroke="#FFFFFF"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Compact Payment Settled Badge */}
      <rect
        x="48"
        y="52"
        width="58"
        height="30"
        rx="6"
        fill="#FFFFFF"
        stroke="#C9D1CA"
        strokeWidth="1.2"
        className="dark:fill-[#111821] dark:stroke-[#293440]"
      />
      <circle cx="60" cy="67" r="5" fill="#10B981" fillOpacity="0.18" />
      <path
        d="M57.5 67L59.3 68.8L62.8 65.2"
        stroke="#10B981"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="70" y="62" width="26" height="4" rx="1.5" fill="#202722" className="dark:fill-[#F3F5F7]" />
      <rect x="70" y="69" width="18" height="3.5" rx="1.5" fill="#707B73" className="dark:fill-[#8793A1]" />
    </svg>
  </div>
);

/** Clean restrained layered SVG icon for each minimal feature item */
const LayeredFeatureIcon: React.FC<{ kind: (typeof FEATURES)[number]['id'] }> = ({ kind }) => {
  if (kind === 'invoicing') {
    return (
      <svg viewBox="0 0 28 28" className="w-6 h-6 shrink-0" fill="none" aria-hidden="true">
        <rect x="6" y="4" width="17" height="21" rx="3" fill="#5489AA" fillOpacity="0.18" />
        <rect
          x="4"
          y="2"
          width="17"
          height="21"
          rx="3"
          className="fill-white dark:fill-[#111821] stroke-[#5489AA] dark:stroke-[#83B8D8]"
          strokeWidth="1.4"
        />
        <path d="M8 8H17M8 12H15M8 16H13" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }
  if (kind === 'payments') {
    return (
      <svg viewBox="0 0 28 28" className="w-6 h-6 shrink-0" fill="none" aria-hidden="true">
        <circle cx="15" cy="15" r="9" fill="#5489AA" fillOpacity="0.18" />
        <circle
          cx="13"
          cy="13"
          r="9"
          className="fill-white dark:fill-[#111821] stroke-[#5489AA] dark:stroke-[#83B8D8]"
          strokeWidth="1.4"
        />
        <path d="M9.5 13L12 15.5L16.8 10.5" stroke="#10B981" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (kind === 'projects') {
    return (
      <svg viewBox="0 0 28 28" className="w-6 h-6 shrink-0" fill="none" aria-hidden="true">
        <rect x="5" y="7" width="19" height="16" rx="3" fill="#5489AA" fillOpacity="0.18" />
        <rect
          x="3"
          y="5"
          width="19"
          height="16"
          rx="3"
          className="fill-white dark:fill-[#111821] stroke-[#5489AA] dark:stroke-[#83B8D8]"
          strokeWidth="1.4"
        />
        <path d="M3 10H22" stroke="currentColor" strokeWidth="1.3" opacity="0.5" />
        <rect x="7" y="13.5" width="7" height="3.5" rx="1" fill="#5489AA" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 28 28" className="w-6 h-6 shrink-0" fill="none" aria-hidden="true">
      <rect x="5" y="5" width="19" height="19" rx="3" fill="#5489AA" fillOpacity="0.18" />
      <rect
        x="3"
        y="3"
        width="19"
        height="19"
        rx="3"
        className="fill-white dark:fill-[#111821] stroke-[#5489AA] dark:stroke-[#83B8D8]"
        strokeWidth="1.4"
      />
      <path d="M7.5 17V13M12.5 17V9M17.5 17V11" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
};

export const LandingPage: React.FC = () => {
  const { enterSandboxMode, settings, updateSettings } = useAppData();
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'signup'>('login');
  const [busy, setBusy] = useState(false);
  const [activeTemplate, setActiveTemplate] = useState<ShowcaseTemplateId>('minimal-editorial');
  const [previewThemeIdx, setPreviewThemeIdx] = useState(1);

  const visualWrapperRef = useRef<HTMLDivElement>(null);
  const [parallaxY, setParallaxY] = useState(0);

  const activeTheme = INVOICE_THEME_PRESETS[previewThemeIdx] ?? INVOICE_THEME_PRESETS[0];

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    let rafId = 0;
    const updateParallax = () => {
      rafId = 0;
      const el = visualWrapperRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const viewportMid = window.innerHeight * 0.5;
      const elMid = rect.top + rect.height * 0.5;
      const offset = Math.max(-14, Math.min(14, (viewportMid - elMid) * 0.035));
      setParallaxY(offset);
    };

    const onScroll = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(updateParallax);
      }
    };

    updateParallax();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  const handleOpenWorkspace = async () => {
    setBusy(true);
    try {
      await enterSandboxMode();
    } finally {
      setBusy(false);
    }
  };

  const openAuth = (mode: 'login' | 'signup' = 'login') => {
    setAuthInitialMode(mode);
    setAuthModalOpen(true);
  };

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="min-h-screen bg-[#F5F6F3] dark:bg-[#080B0F] text-[#202722] dark:text-[#F3F5F7] selection:bg-[#D5E5EF] dark:selection:bg-[#203B50] transition-colors">
      {/* 1. Minimal Navigation */}
      <header className="sticky top-0 z-40 bg-[#F5F6F3]/90 dark:bg-[#080B0F]/90 backdrop-blur-md border-b border-[#C9D1CA] dark:border-[#293440]">
        <div className="max-w-[1080px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
          <a
            href="#top"
            className="text-sm font-semibold tracking-tight text-[#202722] dark:text-[#F3F5F7] flex items-center gap-2.5"
          >
            <span className="w-2 h-2 rounded-xs bg-[#5489AA] dark:bg-[#83B8D8]" aria-hidden="true" />
            INVO GEN
          </a>

          <nav className="hidden md:flex items-center gap-7 text-[13px] font-medium text-[#515B54] dark:text-[#B7C0CA]" aria-label="Homepage navigation">
            <button
              type="button"
              onClick={() => scrollToSection('preview')}
              className="hover:text-[#202722] dark:hover:text-[#F3F5F7] transition-colors"
            >
              Preview
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('features')}
              className="hover:text-[#202722] dark:hover:text-[#F3F5F7] transition-colors"
            >
              Features
            </button>
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Toggle dark or light theme"
              onClick={() => void updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })}
              className="p-2 rounded-md border border-[#C9D1CA] dark:border-[#293440] bg-white dark:bg-[#111821] text-[#515B54] dark:text-[#B7C0CA] hover:text-[#202722] dark:hover:text-[#F3F5F7] transition-colors"
            >
              {settings.theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => openAuth('login')}
              className="px-3.5 py-2 text-[13px] font-medium text-[#515B54] dark:text-[#B7C0CA] hover:text-[#202722] dark:hover:text-[#F3F5F7] rounded-md transition-colors"
            >
              Sign In
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleOpenWorkspace}
              className="px-4 py-2 text-[13px] font-medium rounded-md bg-[#202722] hover:bg-black dark:bg-[#F3F5F7] dark:hover:bg-white text-white dark:text-[#080B0F] transition-colors inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              {busy && <InlineSpinner />}
              {busy ? 'Opening...' : 'Open Workspace'}
              {!busy && <ArrowRight className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </header>

      <main id="top">
        {/* 2 & 3. Main Headline + Short Caption + Open Workspace CTA */}
        <section className="max-w-[1080px] mx-auto px-5 sm:px-8 pt-16 sm:pt-24 pb-12 sm:pb-16 relative">
          <div className="flex items-center justify-between gap-6">
            <div className="hidden lg:flex items-center justify-start shrink-0" aria-hidden="true">
              <Mini3DInvoiceArtifact />
            </div>

            <div className="max-w-2xl mx-auto text-center space-y-5">
              <h1 className="text-[38px] sm:text-[52px] lg:text-[58px] font-semibold tracking-[-0.03em] leading-[1.08] text-[#202722] dark:text-[#F3F5F7]">
                Your business.{' '}
                <span className="block sm:inline">Your numbers.</span>
                <span className="block font-serif-display italic font-normal text-[#416F8D] dark:text-[#83B8D8] tracking-normal mt-1">
                  One workspace.
                </span>
              </h1>

              <p className="text-[15px] sm:text-base text-[#515B54] dark:text-[#B7C0CA] max-w-xl mx-auto leading-relaxed">
                Create invoices, manage projects, track payments and keep your business organized — all in one
                simple workspace.
              </p>

              <div className="pt-2 flex flex-col items-center gap-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleOpenWorkspace}
                  className="px-5 py-2.5 text-sm font-medium rounded-md bg-[#202722] hover:bg-black dark:bg-[#F3F5F7] dark:hover:bg-white text-white dark:text-[#080B0F] transition-colors inline-flex items-center gap-2 disabled:opacity-60"
                >
                  {busy && <InlineSpinner />}
                  {busy ? 'Opening Workspace...' : 'Open Workspace'}
                  {!busy && <ArrowRight className="w-4 h-4" />}
                </button>

                <button
                  type="button"
                  onClick={() => openAuth('login')}
                  className="text-xs text-[#707B73] dark:text-[#8793A1] hover:text-[#202722] dark:hover:text-[#F3F5F7] transition-colors inline-flex items-center gap-1"
                >
                  Sign in with Google or Email
                  <ArrowUpRight className="w-3 h-3" />
                </button>
              </div>
            </div>

            <div className="hidden lg:flex items-center justify-end shrink-0" aria-hidden="true">
              <Mini3DPaymentArtifact />
            </div>
          </div>
        </section>

        {/* 4. One Carefully Designed Interactive Product Visual */}
        <section id="preview" className="max-w-[960px] mx-auto px-5 sm:px-8 pb-20 sm:pb-24">
          <Reveal>
            <div
              ref={visualWrapperRef}
              style={{ transform: `translate3d(0, ${parallaxY}px, 0)` }}
              className="bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-xl p-4 sm:p-6 shadow-sm transition-transform duration-150 ease-out"
            >
              {/* Controls bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#C9D1CA] dark:border-[#293440]">
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Invoice preview template">
                  {TEMPLATE_OPTIONS.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => setActiveTemplate(tpl.id)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                        activeTemplate === tpl.id
                          ? 'bg-[#D5E5EF] dark:bg-[#203B50] text-[#416F8D] dark:text-[#83B8D8]'
                          : 'text-[#515B54] dark:text-[#B7C0CA] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C]'
                      }`}
                    >
                      {tpl.name}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5" role="group" aria-label="Invoice preview color theme">
                  {INVOICE_THEME_PRESETS.slice(0, 5).map((preset, idx) => (
                    <button
                      key={preset.presetId}
                      type="button"
                      aria-label={`Preview ${preset.name} invoice theme`}
                      onClick={() => setPreviewThemeIdx(idx)}
                      className={`w-4 h-4 rounded-full border transition-transform ${
                        previewThemeIdx === idx
                          ? 'ring-2 ring-offset-1 ring-[#5489AA] dark:ring-[#83B8D8] border-white scale-110'
                          : 'border-black/20 dark:border-white/20 opacity-80 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: preset.primary }}
                    />
                  ))}
                </div>
              </div>

              {/* Single Crisp A4 Invoice Sheet Preview */}
              <div className="mt-5 bg-[#F5F6F3] dark:bg-[#080B0F] border border-[#C9D1CA]/80 dark:border-[#293440] rounded-lg p-4 sm:p-8">
                <div className="max-w-[660px] mx-auto bg-white text-[#202722] border border-slate-200 rounded-md overflow-hidden shadow-sm">
                  {activeTemplate === 'bold-statement' && (
                    <div
                      className="px-6 py-4 text-white flex items-center justify-between border-b-4"
                      style={{
                        backgroundColor: activeTheme.darkPrimary,
                        borderBottomColor: activeTheme.primary,
                      }}
                    >
                      <div>
                        <p className="text-[11px] uppercase tracking-widest opacity-80">Aarav Mehta Studio</p>
                        <p className="text-lg font-bold tracking-tight mt-0.5">INVOICE</p>
                      </div>
                      <div className="text-right font-mono-num text-xs">
                        <p className="font-semibold">INV-1001</p>
                        <p className="opacity-80 text-[11px] mt-0.5">Due 14 Apr 2026</p>
                      </div>
                    </div>
                  )}

                  {activeTemplate === 'minimal-editorial' && (
                    <div
                      className="px-6 pt-6 pb-4 border-b flex items-baseline justify-between"
                      style={{ borderColor: activeTheme.border }}
                    >
                      <div>
                        <p
                          className="text-2xl font-semibold"
                          style={{ fontFamily: 'var(--font-editorial)', color: activeTheme.primary }}
                        >
                          Invoice
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">Aarav Mehta Studio · Bengaluru</p>
                      </div>
                      <div className="text-right font-mono-num text-xs">
                        <p className="font-semibold text-slate-900">INV-1001</p>
                        <p className="text-slate-500 text-[11px]">Issued 30 Mar 2026</p>
                      </div>
                    </div>
                  )}

                  {activeTemplate === 'modern-card' && (
                    <div>
                      <div className="h-1.5" style={{ backgroundColor: activeTheme.primary }} />
                      <div className="px-6 py-4 flex items-center justify-between border-b border-slate-200">
                        <div>
                          <p className="text-sm font-bold text-slate-900">Aarav Mehta Studio</p>
                          <p className="text-[11px] text-slate-500">Product Design & Advisory</p>
                        </div>
                        <span
                          className="px-2.5 py-1 rounded text-xs font-mono-num font-semibold border"
                          style={{
                            backgroundColor: activeTheme.lightBg,
                            borderColor: activeTheme.border,
                            color: activeTheme.primary,
                          }}
                        >
                          INV-1001
                        </span>
                      </div>
                    </div>
                  )}

                  {activeTemplate === 'creative-agency' && (
                    <div className="flex border-b border-slate-200">
                      <div className="w-2 shrink-0" style={{ backgroundColor: activeTheme.primary }} />
                      <div className="flex-1 px-5 py-4 flex items-center justify-between">
                        <div>
                          <p className="text-xs font-extrabold uppercase tracking-wider text-slate-900">
                            Aarav Mehta Studio
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5">Design Partner</p>
                        </div>
                        <p
                          className="text-base font-black tracking-tight"
                          style={{ color: activeTheme.primary }}
                        >
                          INV-1001
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="p-6 space-y-5 text-xs">
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                          Bill To
                        </p>
                        <p className="font-semibold text-slate-900 mt-1">Aurum Fintech Pvt Ltd</p>
                        <p className="text-slate-500">Indiranagar, Bengaluru</p>
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                          Payment Terms
                        </p>
                        <p className="font-medium text-slate-900 mt-1">Net 15 · INR</p>
                        <p className="text-slate-500">Tax: Off by default</p>
                      </div>
                    </div>

                    <div className="border border-slate-200 rounded overflow-hidden">
                      <div
                        className="px-3.5 py-2 flex items-center justify-between text-[11px] font-semibold"
                        style={{
                          backgroundColor:
                            activeTemplate === 'minimal-editorial'
                              ? activeTheme.lightBg
                              : activeTheme.tableHeader,
                          color:
                            activeTemplate === 'minimal-editorial'
                              ? activeTheme.primary
                              : '#FFFFFF',
                        }}
                      >
                        <span>Deliverable</span>
                        <span>Amount</span>
                      </div>
                      <div className="divide-y divide-slate-100">
                        <div className="px-3.5 py-2.5 flex items-center justify-between">
                          <span className="text-slate-700">Design System & Token Library</span>
                          <span className="font-mono-num font-medium text-slate-900">₹1,05,000.00</span>
                        </div>
                        <div className="px-3.5 py-2.5 flex items-center justify-between">
                          <span className="text-slate-700">Checkout Flow Prototype</span>
                          <span className="font-mono-num font-medium text-slate-900">₹40,000.00</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[11px] text-slate-500">
                        UPI Scan to Pay · Balance reconciled automatically
                      </span>
                      <div
                        className="px-3 py-1.5 rounded font-mono-num text-xs font-semibold text-white"
                        style={{ backgroundColor: activeTheme.totalHighlight }}
                      >
                        Total · ₹1,45,000.00
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </Reveal>
        </section>

        {/* 5. Small Minimal Features Section */}
        <section
          id="features"
          className="max-w-[960px] mx-auto px-5 sm:px-8 pb-20 sm:pb-24"
        >
          <Reveal>
            <div className="border-t border-[#C9D1CA] dark:border-[#293440] pt-12">
              <div className="flex flex-wrap items-baseline justify-between gap-4 mb-10">
                <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#202722] dark:text-[#F3F5F7]">
                  Focused daily{' '}
                  <span className="font-serif-display italic font-normal text-[#416F8D] dark:text-[#83B8D8]">
                    essentials.
                  </span>
                </h2>
                <p className="text-xs text-[#515B54] dark:text-[#B7C0CA]">
                  No enterprise clutter. Ready for everyday freelance work.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 border-t border-b border-[#C9D1CA] dark:border-[#293440] divide-y md:divide-y-0">
                {FEATURES.map((feat, idx) => (
                  <div
                    key={feat.id}
                    className={`py-6 flex items-start gap-4 ${
                      idx % 2 === 1 ? 'md:pl-8 md:border-l md:border-[#C9D1CA] dark:md:border-[#293440]' : 'md:pr-8'
                    } ${idx >= 2 ? 'md:border-t md:border-[#C9D1CA] dark:md:border-[#293440]' : ''}`}
                  >
                    <div className="mt-0.5 text-[#202722] dark:text-[#F3F5F7]">
                      <LayeredFeatureIcon kind={feat.id} />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-sm font-semibold text-[#202722] dark:text-[#F3F5F7]">
                        {feat.title}
                      </h3>
                      <p className="text-xs text-[#515B54] dark:text-[#B7C0CA] leading-relaxed">
                        {feat.desc}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </Reveal>
        </section>
      </main>

      {/* 6. Minimal Footer */}
      <footer className="border-t border-[#C9D1CA] dark:border-[#293440] py-7 px-5 sm:px-8">
        <div className="max-w-[1080px] mx-auto flex flex-wrap items-center justify-between gap-4 text-xs text-[#707B73] dark:text-[#8793A1]">
          <div className="flex items-center gap-2.5">
            <span className="font-semibold text-[#202722] dark:text-[#F3F5F7]">INVO GEN</span>
            <span>·</span>
            <span>Personal Freelance Business & Invoicing Workspace</span>
          </div>
          <div className="flex items-center gap-5 font-medium">
            <button
              type="button"
              onClick={() => openAuth('login')}
              className="hover:text-[#202722] dark:hover:text-[#F3F5F7] transition-colors"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={handleOpenWorkspace}
              className="hover:text-[#202722] dark:hover:text-[#F3F5F7] transition-colors"
            >
              Open Workspace
            </button>
          </div>
        </div>
      </footer>

      <AuthModal
        open={authModalOpen}
        initialMode={authInitialMode}
        onClose={() => setAuthModalOpen(false)}
      />
    </div>
  );
};
