import React, { useEffect, useMemo, useRef, useState } from 'react';
import Lenis from 'lenis';
import { ArrowRight, Menu, Plus, Sparkles, X } from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { buildLandingGreeting } from '../lib/greetings';
import {
  WORKSPACE_PAGE_PATHS,
  parseWorkspacePageFromPath,
  replaceBrowserPath,
} from '../lib/routing';
import { AuthModal } from './AuthModal';
import { EntryChoiceModal } from './EntryChoiceModal';

const QR_CELLS: Array<{ x: number; y: number }> = (() => {
  const cells: Array<{ x: number; y: number }> = [];
  let seed = 7;
  const rand = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  for (let i = 0; i < 11; i++) {
    for (let j = 0; j < 11; j++) {
      const inFinder = (i < 4 && j < 4) || (i > 6 && j < 4) || (i < 4 && j > 6);
      if (!inFinder && rand() > 0.5) {
        cells.push({ x: i, y: j });
      }
    }
  }
  return cells;
})();

const QR_FINDERS: Array<{ x: number; y: number }> = [
  { x: 0, y: 0 },
  { x: 8, y: 0 },
  { x: 0, y: 8 },
];

const QrCodeGraphic: React.FC<{ className?: string; cutoutFill?: string }> = ({
  className,
  cutoutFill = 'var(--card)',
}) => (
  <svg
    className={className}
    viewBox="0 0 11 11"
    shapeRendering="crispEdges"
    aria-hidden="true"
  >
    {QR_CELLS.map((cell) => (
      <rect
        key={`${cell.x}-${cell.y}`}
        x={cell.x}
        y={cell.y}
        width="1"
        height="1"
        fill="currentColor"
      />
    ))}
    {QR_FINDERS.map((finder) => (
      <g key={`f-${finder.x}-${finder.y}`}>
        <rect x={finder.x} y={finder.y} width="3" height="3" fill="currentColor" />
        <rect
          x={finder.x + 0.6}
          y={finder.y + 0.6}
          width="1.8"
          height="1.8"
          fill={cutoutFill}
        />
        <rect
          x={finder.x + 1}
          y={finder.y + 1}
          width="1"
          height="1"
          fill="currentColor"
        />
      </g>
    ))}
  </svg>
);

const AreaLineChart: React.FC<{
  data: number[];
  gradientId: string;
  className?: string;
}> = ({ data, gradientId, className }) => {
  const { linePath, areaPath } = useMemo(() => {
    const W = 600;
    const H = 200;
    const mx = Math.max(...data);
    const pts = data.map((v, i) => [
      (i * W) / (data.length - 1),
      H - 14 - (v / mx) * (H - 50),
    ]);
    const l = pts
      .map((q, i) => `${i ? 'L' : 'M'}${q[0].toFixed(1)} ${q[1].toFixed(1)}`)
      .join('');
    return {
      linePath: l,
      areaPath: `${l}L${W} ${H}L0 ${H}Z`,
    };
  }, [data]);

  return (
    <svg
      className={className}
      viewBox="0 0 600 200"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--pri)" stopOpacity="0.45" />
          <stop offset="1" stopColor="var(--pri)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path className="ar" d={areaPath} fill={`url(#${gradientId})`} />
      <path
        className="ln2"
        d={linePath}
        fill="none"
        stroke="var(--pri)"
        strokeWidth="2.5"
        pathLength={1}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
};

interface HeadingPart {
  text: string;
  accent?: boolean;
  breakBefore?: boolean;
}

const SplitHeading: React.FC<{
  as?: 'h1' | 'h2';
  className?: string;
  scrub?: boolean;
  heroIn?: boolean;
  parts: HeadingPart[];
}> = ({ as = 'h2', className = '', scrub = false, heroIn = false, parts }) => {
  const Tag = as;
  let wordCounter = 0;

  const renderedParts = parts.map((part, partIdx) => {
    const tokens = part.text.split(/(\s+)/);
    const content = tokens.map((token, tokenIdx) => {
      if (!token) return null;
      if (/^\s+$/.test(token)) {
        return <React.Fragment key={`sp-${partIdx}-${tokenIdx}`}> </React.Fragment>;
      }
      const idx = wordCounter++;
      return (
        <span className="wd" key={`wd-${partIdx}-${tokenIdx}`}>
          <i
            style={
              !scrub
                ? ({ '--wd-d': `${80 + idx * 45}ms` } as React.CSSProperties)
                : undefined
            }
          >
            {token}
          </i>
        </span>
      );
    });

    return (
      <React.Fragment key={`pt-${partIdx}`}>
        {part.breakBefore && <br />}
        {part.accent ? <span className="a">{content}</span> : content}
      </React.Fragment>
    );
  });

  const classes = ['sh', scrub ? 'sc' : '', heroIn ? 'in' : '', className]
    .filter(Boolean)
    .join(' ');

  return <Tag className={classes}>{renderedParts}</Tag>;
};

interface TrackRow {
  number: string;
  amount: string;
  status: 'Draft' | 'Sent' | 'Viewed' | 'Partially Paid' | 'Paid' | 'Overdue';
  pillClass: string;
}

const TRACK_ROWS: TrackRow[] = [
  { number: 'INV-0043', amount: '₹2,600', status: 'Sent', pillClass: 'pill' },
  { number: 'INV-0042', amount: '₹600', status: 'Paid', pillClass: 'pill paid' },
  { number: 'INV-0041', amount: '₹800', status: 'Overdue', pillClass: 'pill od' },
  { number: 'INV-0040', amount: '₹800', status: 'Partially Paid', pillClass: 'pill pend' },
  { number: 'INV-0039', amount: '₹1,200', status: 'Viewed', pillClass: 'pill gh' },
  { number: 'INV-0038', amount: '—', status: 'Draft', pillClass: 'pill dr' },
];

const TRACK_FILTERS: Array<'all' | TrackRow['status']> = [
  'all',
  'Draft',
  'Sent',
  'Viewed',
  'Partially Paid',
  'Paid',
  'Overdue',
];

const WORKSPACE_TABS = [
  {
    label: 'Create',
    caption: 'Add items, pick a client, watch the total build itself.',
  },
  {
    label: 'Track',
    caption: 'See every invoice and its status at a glance.',
  },
  {
    label: 'Get paid',
    caption: 'Record a payment and the balance updates.',
  },
  {
    label: 'Report',
    caption: 'Revenue and collections, month by month.',
  },
];

const REPORT_MONTHS = [
  { label: 'Jun', height: '35%' },
  { label: 'Jul', height: '55%' },
  { label: 'Aug', height: '42%' },
  { label: 'Sep', height: '70%' },
  { label: 'Oct', height: '60%' },
  { label: 'Nov', height: '92%' },
];

const BENTO_BARS = ['45%', '75%', '35%', '62%', '92%', '68%'];

const MARQUEE_ROLES = [
  'Video editors',
  'Motion designers',
  'Developers',
  'Illustrators',
  'Copywriters',
  'Photographers',
  'Consultants',
  'Tutors',
];

const FOUR_STEPS = [
  { n: 1, title: 'Create', desc: 'Pick a client, add items.' },
  { n: 2, title: 'Customize', desc: 'Preview it live.' },
  { n: 3, title: 'Send', desc: 'Share it with your client.' },
  { n: 4, title: 'Get paid', desc: 'Track every payment.' },
];

const FAQ_ITEMS = [
  {
    q: 'How fast can I create and send an invoice?',
    a: 'Pick a client, add your line items, and preview the formatted A4 invoice live. You can export a print-ready PDF or share a payment-ready copy in under two minutes.',
  },
  {
    q: 'Does Invo Gen support Indian Rupees (₹), GST, and other currencies?',
    a: 'Yes. You can bill in INR (₹) with optional GST or custom tax rates calculated automatically, or switch currencies per client for international projects.',
  },
  {
    q: 'Can clients pay directly using UPI or a QR code?',
    a: 'Yes. Add your UPI details in Settings to include a scannable payment QR code on your invoices, then record full or partial payments in one click.',
  },
  {
    q: 'How does invoice and payment tracking work?',
    a: 'Every invoice updates across Draft, Sent, Viewed, Partially Paid, Paid, and Overdue states so your revenue totals, collections, and monthly reports always stay accurate.',
  },
  {
    q: 'Can I try the workspace before creating an account?',
    a: 'Yes. Open the workspace right away to create and preview invoices immediately, and sign in anytime with Google to save your data across devices.',
  },
];

export const LandingPage: React.FC = () => {
  const {
    authMode,
    activeUserName,
    activeUserEmail,
    isNewUserSession,
    setShowLandingForSignedIn,
    enterSandboxMode,
  } = useAppData();
  const [entryChoiceOpen, setEntryChoiceOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'signup'>('login');
  const [busy, setBusy] = useState(false);

  const isSignedInCloud = authMode === 'cloud';
  const landingGreeting = useMemo(
    () =>
      isSignedInCloud
        ? buildLandingGreeting({
            displayName: activeUserName,
            email: activeUserEmail,
            isNewUser: isNewUserSession,
          })
        : null,
    [isSignedInCloud, activeUserName, activeUserEmail, isNewUserSession]
  );

  const handleContinueToDashboard = () => {
    if (!parseWorkspacePageFromPath(window.location.pathname)) {
      replaceBrowserPath(WORKSPACE_PAGE_PATHS.dashboard);
    }
    setShowLandingForSignedIn(false);
  };

  const [activeNavSection, setActiveNavSection] = useState<string>('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [heroMounted, setHeroMounted] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  // Interactive "Everything in one workspace" state
  const [workspaceTab, setWorkspaceTab] = useState(0);
  const [gstEnabled, setGstEnabled] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | TrackRow['status']>('all');
  const [paymentRecorded, setPaymentRecorded] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const progRef = useRef<HTMLDivElement>(null);
  const heroTextRef = useRef<HTMLDivElement>(null);
  const arc1Ref = useRef<HTMLDivElement>(null);
  const finRef = useRef<HTMLElement>(null);
  const arc2Ref = useRef<HTMLDivElement>(null);
  const dwRef = useRef<HTMLDivElement>(null);
  const dashRef = useRef<HTMLDivElement>(null);
  const f1Ref = useRef<HTMLDivElement>(null);
  const f2Ref = useRef<HTMLDivElement>(null);
  const stepsRef = useRef<HTMLDivElement>(null);
  const pgRef = useRef<HTMLDivElement>(null);
  const donutPctRef = useRef<HTMLSpanElement>(null);
  const mrRef = useRef<HTMLDivElement>(null);

  const activeNavRef = useRef('');

  const handleEnterDemo = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await enterSandboxMode();
      setEntryChoiceOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const openAuth = (mode: 'login' | 'signup' = 'login') => {
    setEntryChoiceOpen(false);
    setAuthInitialMode(mode);
    setAuthModalOpen(true);
  };

  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof window === 'undefined') return;

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const heroReveals = Array.from(root.querySelectorAll<HTMLElement>('.hero .rv'));
    const stepNodes = stepsRef.current
      ? Array.from(stepsRef.current.querySelectorAll<HTMLElement>('.st'))
      : [];

    if (reduced) {
      setHeroMounted(true);
      heroReveals.forEach((el) => el.classList.add('in'));
      root.querySelectorAll<HTMLElement>('.sh').forEach((el) => el.classList.add('in'));
      root.querySelectorAll<HTMLElement>('[data-scrub]').forEach((el) => {
        el.style.opacity = '1';
        el.style.translate = '0 0px';
        el.style.setProperty('--k', '1');
      });
      if (dwRef.current) dwRef.current.classList.add('in');
      if (dashRef.current) {
        dashRef.current.style.setProperty('--rx', '0deg');
        dashRef.current.style.setProperty('--sc', '1');
      }
      if (pgRef.current) pgRef.current.style.width = '100%';
      stepNodes.forEach((el) => el.classList.add('on'));
      if (donutPctRef.current) donutPctRef.current.textContent = '67%';
      return;
    }

    // Smooth initial hero reveal on mount
    const mountTimer = window.requestAnimationFrame(() => {
      setHeroMounted(true);
      heroReveals.forEach((el, i) => {
        el.style.transitionDelay = `${i * 75}ms`;
        el.classList.add('in');
      });
    });

    // Active nav highlight
    const sections = ['product', 'features', 'how', 'faq']
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => Boolean(el));

    const ioNav = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting && activeNavRef.current !== entry.target.id) {
            activeNavRef.current = entry.target.id;
            setActiveNavSection(entry.target.id);
          }
        });
      },
      { rootMargin: '-40% 0px -50% 0px' }
    );
    sections.forEach((sec) => ioNav.observe(sec));

    const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
    const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

    // Collect bidirectional scroll-scrubbed elements
    interface ScrubItem {
      el: HTMLElement;
      tr: number;
      delay: number;
      dist: number;
    }
    const scrubItems: ScrubItem[] = Array.from(
      root.querySelectorAll<HTMLElement>('[data-scrub]')
    ).map((el) => ({
      el,
      tr: 0,
      delay: Number(el.dataset.scrubDelay || 0),
      dist: Number(el.dataset.scrubDist || 28),
    }));

    // Collect scroll-scrubbed word-split section headings (.sh.sc)
    interface ScrubHeadingItem {
      el: HTMLElement;
      words: HTMLElement[];
    }
    const scrubHeadings: ScrubHeadingItem[] = Array.from(
      root.querySelectorAll<HTMLElement>('.sh.sc')
    ).map((el) => ({
      el,
      words: Array.from(el.querySelectorAll<HTMLElement>('.wd i')),
    }));

    // Collect bento SVG line & area fill paths for continuous draw/erase scrub
    interface BentoLineItem {
      host: HTMLElement;
      line: SVGPathElement;
      area: SVGPathElement | null;
    }
    const bentoLines: BentoLineItem[] = Array.from(
      root.querySelectorAll<SVGPathElement>('.bc .ln2')
    )
      .map((line) => {
        const host = line.closest<HTMLElement>('.bc');
        if (!host) return null;
        const prev = line.previousElementSibling;
        const area = prev instanceof SVGPathElement ? prev : null;
        return { host, line, area };
      })
      .filter((item): item is BentoLineItem => item !== null);

    // Collect hero KPI count-up targets for clean one-shot count-up animation
    const kpiNodes = Array.from(
      root.querySelectorAll<HTMLElement>('.dash .kp b[data-n], .fl.f1 b[data-n]')
    ).map((el, idx) => ({
      el,
      target: Number(el.dataset.n || 0),
      lastVal: -1,
      delayMs: idx * 55,
    }));

    const formatRupee = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
    kpiNodes.forEach((node) => {
      node.el.textContent = formatRupee(0);
    });

    let heroKpiPlayed = false;
    let heroKpiRafId = 0;

    const triggerHeroKpiCount = () => {
      if (heroKpiPlayed) return;
      heroKpiPlayed = true;
      const durationMs = 1150;
      const startTime = performance.now();

      const stepKpi = (now: number) => {
        const elapsed = now - startTime;
        let allComplete = true;

        kpiNodes.forEach((node) => {
          const localElapsed = Math.max(0, elapsed - node.delayMs);
          const progress = clamp01(localElapsed / durationMs);
          if (progress < 1) allComplete = false;
          const eased = 1 - Math.pow(1 - progress, 4);
          const nextVal = Math.round(node.target * eased);
          if (nextVal !== node.lastVal) {
            node.lastVal = nextVal;
            node.el.textContent = formatRupee(nextVal);
          }
        });

        if (!allComplete) {
          heroKpiRafId = window.requestAnimationFrame(stepKpi);
        } else {
          kpiNodes.forEach((node) => {
            node.lastVal = node.target;
            node.el.textContent = formatRupee(node.target);
          });
        }
      };

      heroKpiRafId = window.requestAnimationFrame(stepKpi);
    };

    let ioKpi: IntersectionObserver | null = null;
    if (dwRef.current) {
      const rect = dwRef.current.getBoundingClientRect();
      if (rect.top < (window.innerHeight || 800) * 0.96 && rect.bottom > 40) {
        triggerHeroKpiCount();
      } else {
        ioKpi = new IntersectionObserver(
          (entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
              triggerHeroKpiCount();
              ioKpi?.disconnect();
            }
          },
          { threshold: 0.12 }
        );
        ioKpi.observe(dwRef.current);
      }
    }

    let lastDonutPct = -1;

    const tick = () => {
      const y = window.scrollY;
      const vh = window.innerHeight || 800;
      const docHeight = document.documentElement.scrollHeight;
      const maxScroll = Math.max(1, docHeight - vh);
      const remaining = Math.max(0, maxScroll - y);
      const scrollFraction = clamp01(y / maxScroll);

      // Top scroll progress hairline & ambient gradient drift
      if (progRef.current) {
        progRef.current.style.transform = `scaleX(${scrollFraction.toFixed(4)})`;
      }
      root.style.setProperty('--gy', scrollFraction.toFixed(4));

      if (y < 240 && activeNavRef.current !== '') {
        activeNavRef.current = '';
        setActiveNavSection('');
      }

      // Hero text & top horizon arc bidirectional parallax
      if (heroTextRef.current) {
        const heroOpacity = clamp01(1 - y / Math.max(420, vh * 0.62));
        heroTextRef.current.style.translate = `0 ${(y * 0.22).toFixed(2)}px`;
        heroTextRef.current.style.opacity = heroOpacity.toFixed(4);
      }
      if (arc1Ref.current) {
        arc1Ref.current.style.translate = `0 ${(y * 0.1).toFixed(2)}px`;
      }

      // Hero 3D dashboard perspective tilt, floating UPI/QR cards & live chart
      if (dwRef.current && dashRef.current) {
        const r = dwRef.current.getBoundingClientRect();
        const k = clamp01(1 - (r.top - vh * 0.14) / (vh * 0.68));
        dashRef.current.style.setProperty('--rx', `${(14 * (1 - k)).toFixed(2)}deg`);
        dashRef.current.style.setProperty('--sc', (0.94 + 0.06 * k).toFixed(4));
        if (f1Ref.current) {
          f1Ref.current.style.translate = `0 ${(-k * 58).toFixed(2)}px`;
        }
        if (f2Ref.current) {
          f2Ref.current.style.translate = `0 ${(-k * 40).toFixed(2)}px`;
        }

        const dashVisible = r.top < vh * 0.94 && r.bottom > 60;
        dwRef.current.classList.toggle('in', dashVisible);
        if (dashVisible && !heroKpiPlayed) {
          triggerHeroKpiCount();
        }
      }

      // Bidirectional word-by-word heading scrub
      scrubHeadings.forEach((h) => {
        const r = h.el.getBoundingClientRect();
        const minTop = r.top - remaining;
        const rawEnd = vh * 0.56;
        const effEnd = Math.max(rawEnd, minTop + 14);
        const effStart = Math.max(vh * 0.95, effEnd + 110);
        const p = clamp01((effStart - r.top) / (effStart - effEnd));
        const len = Math.max(1, h.words.length);

        h.words.forEach((w, idx) => {
          const share = Math.min(0.45, 0.45 / len);
          const local = clamp01((p - idx * share) / (1 - share * (len - 1)));
          const eased = easeOut(local);
          w.style.transform = `translateY(${((1 - eased) * 112).toFixed(2)}%) rotate(${((1 - eased) * 4).toFixed(2)}deg)`;
        });
      });

      // Bidirectional scroll-scrubbed blocks, staggered cards, chips & charts
      scrubItems.forEach((item) => {
        const naturalTop = item.el.getBoundingClientRect().top - item.tr;
        const minTop = naturalTop - remaining;
        const rawEnd = vh * 0.62;
        const effEnd = Math.max(rawEnd, minTop + 14);
        const effStart = Math.max(vh * 0.96, effEnd + 110);

        const baseK = clamp01((effStart - naturalTop) / (effStart - effEnd));
        const k = item.delay > 0 ? clamp01((baseK - item.delay) / (1 - item.delay)) : baseK;
        const eased = easeOut(k);
        const tr = (1 - eased) * item.dist;

        item.tr = tr;
        item.el.style.opacity = clamp01(k * 1.45).toFixed(4);
        item.el.style.translate = `0 ${tr.toFixed(2)}px`;
        item.el.style.setProperty('--k', k.toFixed(4));
      });

      // Bento card 2 continuous SVG draw / erase
      bentoLines.forEach((c) => {
        const hostK = Number(c.host.style.getPropertyValue('--k')) || 0;
        const drawK = clamp01(hostK * 1.25);
        c.line.style.strokeDashoffset = (1 - drawK).toFixed(4);
        if (c.area) {
          c.area.style.opacity = drawK.toFixed(4);
        }
      });

      // Bento card 3 donut percentage bidirectional count
      if (donutPctRef.current) {
        const donutHost = donutPctRef.current.closest<HTMLElement>('.bc');
        const hostK = donutHost ? Number(donutHost.style.getPropertyValue('--k')) || 0 : 0;
        const pct = Math.round(67 * clamp01(hostK));
        if (pct !== lastDonutPct) {
          lastDonutPct = pct;
          donutPctRef.current.textContent = `${pct}%`;
        }
      }

      // Four steps horizontal progress flow bar (forward + reverse)
      if (stepsRef.current && pgRef.current) {
        const b = stepsRef.current.getBoundingClientRect();
        const minTop = b.top - remaining;
        const effEnd = Math.max(vh * 0.35, minTop + 8);
        const effStart = Math.max(vh * 0.85, effEnd + 120);
        const q = clamp01((effStart - b.top) / (effStart - effEnd));
        pgRef.current.style.width = `${(q * 100).toFixed(2)}%`;
        stepNodes.forEach((el, i) => {
          el.classList.toggle('on', q >= i / 4 + 0.04);
        });
      }

      // Closing horizon arc drift
      if (finRef.current && arc2Ref.current) {
        const fr = finRef.current.getBoundingClientRect();
        const fk = clamp01((vh - fr.top) / (vh * 0.9));
        arc2Ref.current.style.translate = `0 ${((1 - fk) * 64).toFixed(2)}px`;
      }

      // Project roles marquee follows scroll smoothly
      if (mrRef.current) {
        const half = mrRef.current.scrollWidth / 2;
        if (half > 0) {
          mrRef.current.style.transform = `translateX(${(-((y * 0.5) % half)).toFixed(2)}px)`;
        }
      }
    };

    const lenis = new Lenis({
      lerp: 0.085,
      smoothWheel: true,
    });
    lenis.on('scroll', tick);

    let rafId = 0;
    const raf = (time: number) => {
      lenis.raf(time);
      rafId = window.requestAnimationFrame(raf);
    };
    rafId = window.requestAnimationFrame(raf);

    const anchors = Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href^="#"]'));
    const onAnchorClick = (e: Event) => {
      const anchor = e.currentTarget as HTMLAnchorElement;
      const href = anchor.getAttribute('href');
      if (href && href.length > 1) {
        const target = document.querySelector(href);
        if (target) {
          e.preventDefault();
          setMobileMenuOpen(false);
          lenis.scrollTo(href, { offset: -80 });
        }
      }
    };
    anchors.forEach((a) => a.addEventListener('click', onAnchorClick));

    const spotlightCards = Array.from(root.querySelectorAll<HTMLElement>('.bc'));
    const onCardPointerMove = (e: PointerEvent) => {
      const card = e.currentTarget as HTMLElement;
      const rect = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${(e.clientX - rect.left).toFixed(1)}px`);
      card.style.setProperty('--my', `${(e.clientY - rect.top).toFixed(1)}px`);
    };
    spotlightCards.forEach((c) => c.addEventListener('pointermove', onCardPointerMove));

    let nativeRaf = 0;
    const onNativeOrResize = () => {
      if (!nativeRaf) {
        nativeRaf = window.requestAnimationFrame(() => {
          nativeRaf = 0;
          tick();
        });
      }
    };

    tick();
    window.addEventListener('scroll', onNativeOrResize, { passive: true });
    window.addEventListener('resize', onNativeOrResize, { passive: true });

    return () => {
      window.cancelAnimationFrame(mountTimer);
      if (heroKpiRafId) window.cancelAnimationFrame(heroKpiRafId);
      ioKpi?.disconnect();
      ioNav.disconnect();
      anchors.forEach((a) => a.removeEventListener('click', onAnchorClick));
      spotlightCards.forEach((c) => c.removeEventListener('pointermove', onCardPointerMove));
      window.removeEventListener('scroll', onNativeOrResize);
      window.removeEventListener('resize', onNativeOrResize);
      if (nativeRaf) window.cancelAnimationFrame(nativeRaf);
      window.cancelAnimationFrame(rafId);
      lenis.off('scroll', tick);
      lenis.destroy();
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      window.dispatchEvent(new Event('resize'));
    }, 340);
    return () => window.clearTimeout(timer);
  }, [openFaq]);

  const filteredTrackRows = useMemo(
    () =>
      statusFilter === 'all'
        ? TRACK_ROWS
        : TRACK_ROWS.filter((row) => row.status === statusFilter),
    [statusFilter]
  );

  return (
    <div ref={rootRef} className="ig-landing">
      <div className="amb" aria-hidden="true" />
      <div className="prog" ref={progRef} aria-hidden="true" />

      <nav className="ig-nav" aria-label="Main navigation">
        <a className="logo" href="#top">
          <span className="logo-badge" aria-hidden="true">
            <span className="brand-logo-mark w-3.5 h-3.5 !bg-current" />
          </span>
          <span>INVO GEN</span>
        </a>

        <div className="nl">
          <a href="#product" className={activeNavSection === 'product' ? 'act' : undefined}>
            Product
          </a>
          <a href="#features" className={activeNavSection === 'features' ? 'act' : undefined}>
            Features
          </a>
          <a href="#how" className={activeNavSection === 'how' ? 'act' : undefined}>
            How it works
          </a>
          <a href="#faq" className={activeNavSection === 'faq' ? 'act' : undefined}>
            FAQ
          </a>
          {isSignedInCloud && (
            <button
              type="button"
              onClick={handleContinueToDashboard}
              className="btn p sm ml-2"
            >
              Dashboard <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="ctl">
          <button
            type="button"
            className="mobile-menu-btn"
            onClick={() => setMobileMenuOpen((o) => !o)}
            aria-expanded={mobileMenuOpen}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>

        {mobileMenuOpen && (
          <div className="mobile-drawer" role="menu" aria-label="Mobile navigation">
            <a
              href="#product"
              className={activeNavSection === 'product' ? 'act' : undefined}
              onClick={() => setMobileMenuOpen(false)}
            >
              Product
            </a>
            <a
              href="#features"
              className={activeNavSection === 'features' ? 'act' : undefined}
              onClick={() => setMobileMenuOpen(false)}
            >
              Features
            </a>
            <a
              href="#how"
              className={activeNavSection === 'how' ? 'act' : undefined}
              onClick={() => setMobileMenuOpen(false)}
            >
              How it works
            </a>
            <a
              href="#faq"
              className={activeNavSection === 'faq' ? 'act' : undefined}
              onClick={() => setMobileMenuOpen(false)}
            >
              FAQ
            </a>
            {isSignedInCloud && (
              <div className="mobile-drawer-actions">
                <button
                  type="button"
                  className="btn p sm col-span-2"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    handleContinueToDashboard();
                  }}
                >
                  Continue to Dashboard <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </nav>

      <main id="top">
        <header className="hero">
          <div className="arc" ref={arc1Ref} aria-hidden="true" />
          <div className="w" ref={heroTextRef} style={{ position: 'relative' }}>
            <div className="badge rv">
              {isSignedInCloud && landingGreeting ? (
                <>
                  <Sparkles className="w-3.5 h-3.5 text-[var(--pri)]" aria-hidden="true" />
                  <span>{landingGreeting.title}</span>
                </>
              ) : (
                <>
                  <i aria-hidden="true" />
                  Invoicing, simplified
                </>
              )}
            </div>
            <SplitHeading
              as="h1"
              heroIn={heroMounted}
              parts={[
                { text: 'Invoices that ' },
                { text: 'fill themselves in,', accent: true },
                { text: '', breakBefore: true },
                { text: 'so you get ' },
                { text: 'paid faster', accent: true },
              ]}
            />
            <p className="lead rv">
              {isSignedInCloud && landingGreeting
                ? landingGreeting.subtitle
                : 'Create, send and track invoices in minutes. Made for freelancers.'}
            </p>
            <div className="cta rv">
              {isSignedInCloud ? (
                <button
                  type="button"
                  onClick={handleContinueToDashboard}
                  className="btn p"
                >
                  Continue to Overview <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setEntryChoiceOpen(true)}
                    className="btn p"
                  >
                    Get Started Free <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleEnterDemo()}
                    className="btn"
                  >
                    {busy ? 'Opening demo...' : 'Try Demo Account'}
                  </button>
                </>
              )}
            </div>
            {isSignedInCloud && (
              <p className="signin-row rv text-xs text-[var(--mute)]">
                Signed in as {activeUserName || activeUserEmail}
              </p>
            )}
          </div>

          <div className="dw rv" ref={dwRef}>
            <div className="dash" ref={dashRef}>
              <div className="side" style={{ background: 'linear-gradient(135deg, #292D35 0%, #20242C 55%, #303641 100%)', color: '#E2E8F0' }}>
                <b style={{ color: '#FFFFFF' }}>
                  <span className="brand-logo-mark w-3.5 h-3.5" aria-hidden="true" />
                  INVO GEN
                </b>
                <span
                  className="on"
                  style={{
                    backgroundColor: '#4869B2',
                    color: '#FFFFFF',
                    borderRadius: '8px',
                  }}
                >
                  Dashboard
                </span>
                <span>Invoices</span>
                <span>Clients</span>
                <span>Payments</span>
                <span>Reports</span>
                <span>Settings</span>
              </div>
              <div className="main">
                <h4>Overview</h4>
                <div className="kp">
                  <div>
                    Total revenue
                    <b data-n="6000">₹6,000</b>
                  </div>
                  <div>
                    Paid
                    <b data-n="4000">₹4,000</b>
                  </div>
                  <div>
                    Pending
                    <b data-n="1200">₹1,200</b>
                  </div>
                  <div>
                    Overdue
                    <b data-n="800">₹800</b>
                  </div>
                </div>
                <div className="row2">
                  <div className="pn cs">
                    Revenue overview
                    <span className="tip">₹2,000 · Nov</span>
                    <AreaLineChart
                      data={[20, 34, 28, 46, 40, 62, 54, 78, 70, 92]}
                      gradientId="hero-rev-grad"
                    />
                  </div>
                  <div className="pn">
                    Recent invoices
                    <div className="tr">
                      <span>INV-0043</span>
                      <i className="pill">Sent</i>
                    </div>
                    <div className="tr">
                      <span>INV-0042</span>
                      <i className="pill paid">Paid</i>
                    </div>
                    <div className="tr">
                      <span>INV-0041</span>
                      <i className="pill od">Overdue</i>
                    </div>
                    <div className="tr">
                      <span>INV-0040</span>
                      <i className="pill pend">Partially Paid</i>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="fl f1" ref={f1Ref}>
              <span>Payment received · UPI</span>
              <b data-n="2000">₹2,000</b>
            </div>
            <div className="fl f2" ref={f2Ref}>
              <QrCodeGraphic className="qr" cutoutFill="var(--card)" />
              <span>Scan to pay</span>
            </div>
          </div>
        </header>

        <section className="mq" aria-label="Built for freelancers who bill by the project">
          <p>Built for people who bill by the project</p>
          <div className="mt">
            <div className="mr" ref={mrRef}>
              {[...MARQUEE_ROLES, ...MARQUEE_ROLES].map((role, idx) => (
                <span key={`${role}-${idx}`}>{role}</span>
              ))}
            </div>
          </div>
        </section>

        <section className="blk ctr" id="product">
          <div className="w">
            <SplitHeading
              as="h2"
              scrub
              parts={[
                { text: 'Everything in ' },
                { text: 'one workspace', accent: true },
              ]}
            />
            <div
              className="seg"
              data-scrub="1"
              data-scrub-dist="22"
              role="tablist"
              aria-label="Workspace capabilities"
            >
              {WORKSPACE_TABS.map((t, idx) => (
                <button
                  key={t.label}
                  type="button"
                  role="tab"
                  aria-selected={workspaceTab === idx}
                  onClick={() => setWorkspaceTab(idx)}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <p className="cap">{WORKSPACE_TABS[workspaceTab].caption}</p>

            <div className="pw" data-scrub="1" data-scrub-dist="32">
              <div className="win">
                <div className="wt">
                  <i aria-hidden="true" />
                  <i aria-hidden="true" />
                  <i aria-hidden="true" />
                  <span>invo-gen / workspace</span>
                </div>

                {/* Tab 0: Create */}
                <div className={`scr g2 ${workspaceTab === 0 ? 'on' : ''}`}>
                  <div style={{ display: 'grid', gap: 10, alignContent: 'start' }}>
                    <div className="fld">
                      <span>Bill to</span>
                      <b>Client</b>
                    </div>
                    <div className="fld">
                      <span>Currency</span>
                      <b>INR (₹)</b>
                    </div>
                    <div className="pn">
                      <div className="tr" style={{ borderTop: 0, marginTop: 0 }}>
                        <span>Logo design</span>
                        <b>₹4,000</b>
                      </div>
                      <div className="tr">
                        <span>Video edit</span>
                        <b>₹6,500</b>
                      </div>
                      <div className="tr">
                        <span>Motion pack</span>
                        <b>₹3,500</b>
                      </div>
                    </div>
                    <div className="fld">
                      <span>Tax (GST 18%)</span>
                      <button
                        type="button"
                        className="tog"
                        aria-pressed={gstEnabled}
                        aria-label="Toggle GST"
                        onClick={() => setGstEnabled((v) => !v)}
                      />
                    </div>
                  </div>

                  <div className="paper">
                    <small style={{ letterSpacing: '0.14em', color: '#6b7280' }}>INVOICE</small>
                    <b
                      className="font-inter-num"
                      style={{
                        fontWeight: 500,
                        fontSize: 20,
                        margin: '4px 0 12px',
                        display: 'block',
                      }}
                    >
                      INV-0044
                    </b>
                    <div className="r">
                      <span>Logo design</span>
                      <span className="font-inter-num">₹4,000</span>
                    </div>
                    <div className="r">
                      <span>Video edit</span>
                      <span className="font-inter-num">₹6,500</span>
                    </div>
                    <div className="r">
                      <span>Motion pack</span>
                      <span className="font-inter-num">₹3,500</span>
                    </div>
                    {gstEnabled && (
                      <div className="r">
                        <span>
                          GST <span className="font-inter-num">18%</span>
                        </span>
                        <span className="font-inter-num">₹2,520</span>
                      </div>
                    )}
                    <div className="tt">
                      <span>Total</span>
                      <b>{gstEnabled ? '₹16,520' : '₹14,000'}</b>
                    </div>
                  </div>
                </div>

                {/* Tab 1: Track */}
                <div className={`scr ${workspaceTab === 1 ? 'on' : ''}`}>
                  <div className="fp2" role="group" aria-label="Filter invoice status">
                    {TRACK_FILTERS.map((f) => (
                      <button
                        key={f}
                        type="button"
                        aria-pressed={statusFilter === f}
                        onClick={() => setStatusFilter(f)}
                      >
                        {f === 'all' ? 'All' : f}
                      </button>
                    ))}
                  </div>
                  <div className="pn tb">
                    {filteredTrackRows.map((row, idx) => (
                      <div
                        key={row.number}
                        className="tr"
                        style={idx === 0 ? { borderTop: 0, marginTop: 0 } : undefined}
                      >
                        <span>{row.number}</span>
                        <span>{row.amount}</span>
                        <i className={row.pillClass}>{row.status}</i>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Tab 2: Get paid */}
                <div className={`scr g2 ${workspaceTab === 2 ? 'on' : ''}`}>
                  <div style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
                    <div className="pn">
                      Received this month
                      <b className="big">{paymentRecorded ? '₹4,800' : '₹3,400'}</b>
                      <small className="font-inter-num">
                        {paymentRecorded ? '4 payments' : '3 payments'}
                      </small>
                    </div>
                    <div className="pn tb">
                      {paymentRecorded && (
                        <div className="tr" style={{ borderTop: 0, marginTop: 0 }}>
                          <span>Today · UPI</span>
                          <span>₹1,400</span>
                          <i className="pill paid">Received</i>
                        </div>
                      )}
                      <div
                        className="tr"
                        style={!paymentRecorded ? { borderTop: 0, marginTop: 0 } : undefined}
                      >
                        <span>28 Nov · UPI</span>
                        <span>₹2,000</span>
                        <i className="pill paid">Received</i>
                      </div>
                      <div className="tr">
                        <span>12 Nov · UPI</span>
                        <span>₹600</span>
                        <i className="pill paid">Received</i>
                      </div>
                      <div className="tr">
                        <span>10 Nov · Bank</span>
                        <span>₹600</span>
                        <i className="pill pend">Partially Paid</i>
                      </div>
                    </div>
                  </div>
                  <div className="pn" style={{ display: 'grid', gap: 10, alignContent: 'start' }}>
                    <span
                      style={{
                        fontFamily: 'var(--h)',
                        fontWeight: 400,
                        fontSize: 18,
                        color: 'var(--ink)',
                      }}
                    >
                      Record payment
                    </span>
                    <div className="fld">
                      <span>Method</span>
                      <b>UPI</b>
                    </div>
                    <div className="fld">
                      <span>Amount</span>
                      <b>₹1,400</b>
                    </div>
                    <button
                      type="button"
                      className="btn p"
                      disabled={paymentRecorded}
                      onClick={() => setPaymentRecorded(true)}
                      style={{ justifyContent: 'center' }}
                    >
                      {paymentRecorded ? 'Recorded ✓' : 'Record payment'}
                    </button>
                  </div>
                </div>

                {/* Tab 3: Report */}
                <div className={`scr ${workspaceTab === 3 ? 'on' : ''}`}>
                  <div className="kp" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
                    <div>
                      Invoiced
                      <b>₹7,400</b>
                    </div>
                    <div>
                      Collected
                      <b>₹4,000</b>
                    </div>
                    <div>
                      Outstanding
                      <b>₹3,400</b>
                    </div>
                  </div>
                  <div className="pn">
                    Revenue by month
                    <div className="mb">
                      {REPORT_MONTHS.map((m) => (
                        <i
                          key={m.label}
                          style={{ '--v': m.height } as React.CSSProperties}
                        />
                      ))}
                    </div>
                    <div className="mbl">
                      {REPORT_MONTHS.map((m) => (
                        <span key={m.label}>{m.label}</span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="blk band-hairline" id="features">
          <div className="w">
            <SplitHeading
              as="h2"
              scrub
              className="ctr"
              parts={[
                { text: 'Your billing, backed by ' },
                { text: 'clarity', accent: true },
              ]}
            />
            <div className="bento">
              <div className="bc ac" data-scrub="1" data-scrub-delay="0" data-scrub-dist="26">
                <h3>Payment tracking</h3>
                <p>Draft, sent, viewed, paid, overdue. Always clear.</p>
                <div className="bars">
                  {BENTO_BARS.map((h, i) => (
                    <i
                      key={i}
                      style={{ '--h2': h, '--i': i } as React.CSSProperties}
                    />
                  ))}
                </div>
              </div>

              <div className="bc" data-scrub="1" data-scrub-delay="0.06" data-scrub-dist="26">
                <h3>Revenue reports</h3>
                <p>See what you earned, month by month.</p>
                <AreaLineChart
                  data={[30, 26, 44, 38, 58, 50, 72, 66, 88, 80]}
                  gradientId="bento-rev-grad"
                  className="lc"
                />
              </div>

              <div className="bc" data-scrub="1" data-scrub-delay="0.12" data-scrub-dist="26">
                <h3>Paid vs pending</h3>
                <p>Know what’s collected and what’s due.</p>
                <div className="dn">
                  <svg viewBox="0 0 100 100" width="140" height="140" aria-hidden="true">
                    <circle className="t" cx="50" cy="50" r="40" />
                    <circle className="v" cx="50" cy="50" r="40" />
                  </svg>
                  <span ref={donutPctRef}>0%</span>
                </div>
                <div className="lg">
                  <span>
                    <i aria-hidden="true" />
                    Paid
                  </span>
                  <span>
                    <i className="o" aria-hidden="true" />
                    Pending
                  </span>
                </div>
              </div>

              <div className="bc" data-scrub="1" data-scrub-delay="0.16" data-scrub-dist="26">
                <h3>Multi-currency</h3>
                <p>Bill in ₹, $, € and more.</p>
                <div className="cur" aria-hidden="true">
                  <div className="cr">
                    <span>₹</span>
                    <span>$</span>
                    <span>€</span>
                    <span>£</span>
                    <span>₹</span>
                  </div>
                </div>
              </div>

              <div className="bc" data-scrub="1" data-scrub-delay="0.22" data-scrub-dist="26">
                <h3>Templates</h3>
                <p>Switch the look in one click.</p>
                <div className="tp" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </div>
              </div>

              <div className="bc" data-scrub="1" data-scrub-delay="0.28" data-scrub-dist="26">
                <h3>UPI QR code</h3>
                <p>Clients scan the QR and pay.</p>
                <div className="qr-scan-box" aria-hidden="true">
                  <QrCodeGraphic className="qr-scan-svg" cutoutFill="var(--c2)" />
                  <span className="qr-scan-beam" />
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="blk band-hairline" id="how">
          <div className="w">
            <SplitHeading
              as="h2"
              scrub
              parts={[
                { text: 'Four steps. ' },
                { text: 'Done.', accent: true },
              ]}
            />
            <div className="steps" ref={stepsRef}>
              <div className="pg-bar" ref={pgRef} aria-hidden="true" />
              {FOUR_STEPS.map((s, idx) => (
                <div
                  key={s.n}
                  className="st"
                  data-scrub="1"
                  data-scrub-delay={(idx * 0.08).toFixed(2)}
                  data-scrub-dist="24"
                >
                  <div className="n">{s.n}</div>
                  <h3>{s.title}</h3>
                  <p>{s.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="blk band-hairline" id="faq">
          <div className="w">
            <div className="ctr">
              <SplitHeading
                as="h2"
                scrub
                className="ctr"
                parts={[
                  { text: 'Common ' },
                  { text: 'questions', accent: true },
                ]}
              />
              <p className="faq-lead" data-scrub="1" data-scrub-dist="18">
                Clear answers on creating invoices, taxes, UPI payments, and tracking.
              </p>
            </div>

            <div className="faq-list">
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openFaq === idx;
                const answerId = `faq-answer-${idx}`;
                return (
                  <div
                    key={item.q}
                    className={`faq-item ${isOpen ? 'open' : ''}`}
                    data-scrub="1"
                    data-scrub-delay={(idx * 0.05).toFixed(2)}
                    data-scrub-dist="22"
                  >
                    <button
                      type="button"
                      className="faq-q"
                      aria-expanded={isOpen}
                      aria-controls={answerId}
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                    >
                      <span>{item.q}</span>
                      <span className="faq-ic" aria-hidden="true">
                        <Plus className="w-4 h-4" />
                      </span>
                    </button>
                    <div id={answerId} className="faq-a">
                      <div className="faq-a-inner">
                        <p>{item.a}</p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section className="fin" ref={finRef}>
          <div className="arc" ref={arc2Ref} aria-hidden="true" />
          <div className="w">
            <SplitHeading
              as="h2"
              scrub
              parts={[
                { text: 'Start your next invoice, ' },
                { text: 'in two minutes', accent: true },
              ]}
            />
            <div className="cta" data-scrub="1" data-scrub-dist="26">
              {isSignedInCloud ? (
                <button
                  type="button"
                  onClick={handleContinueToDashboard}
                  className="btn p"
                >
                  Continue to Dashboard <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setEntryChoiceOpen(true)}
                  className="btn p"
                >
                  Create Your Invoice
                </button>
              )}
            </div>
          </div>
        </section>
      </main>

      <footer className="ig-footer">
        <div className="w">
          <a className="logo" href="#top">
            <span className="logo-badge" aria-hidden="true">
              <span className="brand-logo-mark w-3.5 h-3.5 !bg-current" />
            </span>
            <span>INVO GEN</span>
          </a>
          <div className="fk">
            <a href="#product">Product</a>
            <a href="#features">Features</a>
            <a href="#how">How it works</a>
            <a href="#faq">FAQ</a>
            {isSignedInCloud ? (
              <button type="button" onClick={handleContinueToDashboard}>
                Dashboard
              </button>
            ) : (
              <button type="button" onClick={() => setEntryChoiceOpen(true)}>
                Get Started
              </button>
            )}
          </div>
          <span>
            © <span className="font-inter-num">2026</span> Invo Gen
          </span>
        </div>
      </footer>

      <EntryChoiceModal
        open={entryChoiceOpen}
        demoBusy={busy}
        onClose={() => setEntryChoiceOpen(false)}
        onSelectSignIn={() => openAuth('login')}
        onSelectCreateAccount={() => openAuth('signup')}
        onSelectDemo={() => {
          void handleEnterDemo();
        }}
      />

      <AuthModal
        open={authModalOpen}
        initialMode={authInitialMode}
        onClose={() => setAuthModalOpen(false)}
      />
    </div>
  );
};
