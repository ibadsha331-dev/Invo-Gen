import React, { useEffect, useMemo, useRef, useState } from 'react';
import Lenis from 'lenis';
import { Menu, Moon, Sun, X } from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { AuthModal } from './AuthModal';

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
  cutoutFill = 'var(--c2)',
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
  style?: React.CSSProperties;
}> = ({ data, gradientId, className, style }) => {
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
      style={style}
      viewBox="0 0 600 200"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--pri)" stopOpacity="0.22" />
          <stop offset="1" stopColor="var(--pri)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path className="ar" d={areaPath} fill={`url(#${gradientId})`} />
      <path
        className="ln2"
        d={linePath}
        fill="none"
        stroke="var(--pri)"
        strokeWidth="2"
        pathLength={1}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
};

interface HeadingSegment {
  text?: string;
  accent?: boolean;
  muted?: boolean;
  br?: boolean;
}

const SplitHeading: React.FC<{
  as: 'h1' | 'h2';
  segments: HeadingSegment[];
  className?: string;
  scrub?: boolean;
}> = ({ as: Tag, segments, className, scrub = false }) => {
  let wordIdx = 0;

  return (
    <Tag
      className={`sh ${scrub ? 'sc' : ''} ${className || ''}`.trim()}
      data-scrub-heading={scrub ? '1' : undefined}
    >
      {segments.map((seg, sIdx) => {
        if (seg.br) {
          return <br key={`br-${sIdx}`} />;
        }
        const parts = (seg.text || '').split(/(\s+)/);
        const content = parts.map((part, pIdx) => {
          if (!part) return null;
          if (/^\s+$/.test(part)) {
            return <React.Fragment key={`sp-${sIdx}-${pIdx}`}> </React.Fragment>;
          }
          const delay = wordIdx++ * 70;
          return (
            <span key={`wd-${sIdx}-${pIdx}`} className="wd">
              <i style={scrub ? undefined : ({ '--wd-d': `${delay}ms` } as React.CSSProperties)}>
                {part}
              </i>
            </span>
          );
        });
        if (seg.accent) {
          return (
            <span key={`seg-${sIdx}`} className="a">
              {content}
            </span>
          );
        }
        if (seg.muted) {
          return (
            <span key={`seg-${sIdx}`} className="dm">
              {content}
            </span>
          );
        }
        return <React.Fragment key={`seg-${sIdx}`}>{content}</React.Fragment>;
      })}
    </Tag>
  );
};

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

const SCENE_ITEMS = [
  { label: 'Logo animation', amount: 2500, formatted: '₹2,500' },
  { label: 'Reel edit · 3 videos', amount: 1800, formatted: '₹1,800' },
  { label: 'Motion graphics pack', amount: 1700, formatted: '₹1,700' },
  { label: 'GST · 18%', amount: 1080, formatted: '₹1,080' },
];

const SCENE_WINDOWS: ReadonlyArray<[number, number]> = [
  [0.22, 0.3],
  [0.31, 0.39],
  [0.4, 0.48],
  [0.5, 0.58],
];

const TESTIMONIALS = [
  {
    quote:
      'I used to rebuild last month’s invoice in a doc. Now I pick the client and it is done.',
    initials: 'AK',
    name: 'Aarav K.',
    role: 'Video editor',
  },
  {
    quote:
      'The QR makes paying effortless for my clients, and I see every status at a glance.',
    initials: 'MS',
    name: 'Meera S.',
    role: 'Motion designer',
  },
  {
    quote: 'Billing a client abroad used to be a mess. Now it is one dropdown.',
    initials: 'DP',
    name: 'Dev P.',
    role: 'Developer',
  },
];

const FAQ_ITEMS = [
  {
    question: 'Do I have to charge GST?',
    answer: 'No. GST is optional. Turn it on only for the invoices that need it.',
  },
  {
    question: 'Can my clients pay by UPI?',
    answer: 'Yes. Each invoice can carry a UPI QR code, so clients scan it and pay.',
  },
  {
    question: 'Can I bill in other currencies?',
    answer: 'Yes. Bill in ₹, $, € and more.',
  },
  {
    question: 'How do I know who has paid?',
    answer:
      'Every invoice has a status: draft, sent, pending, paid, overdue or ghosted. Your dashboard shows them all in one place.',
  },
  {
    question: 'Can I change how an invoice looks?',
    answer:
      'Yes. Switch templates in one click and preview the invoice live before you send it.',
  },
];

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

const getInitialLandingTheme = (): 'dark' | 'light' => {
  if (typeof window === 'undefined') return 'dark';
  try {
    const saved = window.localStorage.getItem('ig-theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore storage restriction
  }
  return 'dark';
};

export const LandingPage: React.FC = () => {
  const { enterSandboxMode, settings } = useAppData();
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'signup'>('login');
  const [busy, setBusy] = useState(false);

  const [landingTheme, setLandingTheme] = useState<'dark' | 'light'>(getInitialLandingTheme);
  const [activeNavSection, setActiveNavSection] = useState<string>('');
  const [navHidden, setNavHidden] = useState(false);
  const [stickyBarVisible, setStickyBarVisible] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(null);

  // Cost-of-waiting calculator state
  const [calcInvoices, setCalcInvoices] = useState(8);
  const [calcAvgValue, setCalcAvgValue] = useState(15000);
  const [calcDays, setCalcDays] = useState(30);
  const [displayWaiting, setDisplayWaiting] = useState(() => (8 * 15000 * 30) / 30);

  const rootRef = useRef<HTMLDivElement>(null);
  const progRef = useRef<HTMLDivElement>(null);
  const heroTextRef = useRef<HTMLDivElement>(null);
  const arc1Ref = useRef<HTMLDivElement>(null);
  const arc2Ref = useRef<HTMLDivElement>(null);
  const dwRef = useRef<HTMLDivElement>(null);
  const dashRef = useRef<HTMLDivElement>(null);
  const flRef = useRef<HTMLDivElement>(null);
  const mrRef = useRef<HTMLDivElement>(null);
  const painGridRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<HTMLElement>(null);
  const stepsRef = useRef<HTMLOListElement>(null);
  const pgRef = useRef<HTMLDivElement>(null);
  const invRef = useRef<HTMLDivElement>(null);
  const istRef = useRef<HTMLSpanElement>(null);
  const typedClientRef = useRef<HTMLSpanElement>(null);
  const demoTotalRef = useRef<HTMLElement>(null);
  const qqRef = useRef<HTMLDivElement>(null);
  const tsRef = useRef<HTMLDivElement>(null);
  const finRef = useRef<HTMLElement>(null);
  const footRef = useRef<HTMLElement>(null);
  const bigWordmarkRef = useRef<HTMLDivElement>(null);

  const navHiddenRef = useRef(false);
  const stickyVisibleRef = useRef(false);
  const activeNavRef = useRef('');
  const shownWaitingRef = useRef((8 * 15000 * 30) / 30);
  const workspaceThemeRef = useRef(settings.theme);

  useEffect(() => {
    workspaceThemeRef.current = settings.theme;
  }, [settings.theme]);

  // Keep html.dark synced with landingTheme while on LandingPage, and restore workspace theme on unmount
  useEffect(() => {
    const html = document.documentElement;
    html.classList.toggle('dark', landingTheme === 'dark');
    try {
      window.localStorage.setItem('ig-theme', landingTheme);
    } catch {
      // Ignore storage restriction
    }
  }, [landingTheme]);

  useEffect(() => {
    return () => {
      document.documentElement.classList.toggle('dark', workspaceThemeRef.current !== 'light');
    };
  }, []);

  // Smoothly lerp calculator total
  useEffect(() => {
    const target = (calcInvoices * calcAvgValue * calcDays) / 30;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      shownWaitingRef.current = target;
      setDisplayWaiting(target);
      return;
    }

    let rafId = 0;
    const step = () => {
      const next = shownWaitingRef.current + (target - shownWaitingRef.current) * 0.18;
      if (Math.abs(target - next) < 1) {
        shownWaitingRef.current = target;
        setDisplayWaiting(target);
        return;
      }
      shownWaitingRef.current = next;
      setDisplayWaiting(next);
      rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [calcInvoices, calcAvgValue, calcDays]);

  const handleOpenWorkspace = async () => {
    if (busy) return;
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

  const handleToggleTheme = () => {
    setLandingTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const handleSpotlightMove = (e: React.PointerEvent<HTMLElement>) => {
    const el = e.currentTarget;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${e.clientX - r.left}px`);
    el.style.setProperty('--my', `${e.clientY - r.top}px`);
  };

  // Unified Lenis smooth scroll + scroll-scrubbed animation engine
  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof window === 'undefined') return;

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const fullClientText = 'Riya Sharma · Studio North';

    const heroEls = Array.from(root.querySelectorAll<HTMLElement>('.hero .sh, .hero .rv'));
    const heroTimer = window.setTimeout(() => {
      heroEls.forEach((el, i) => {
        if (el.classList.contains('rv')) {
          el.style.transitionDelay = `${i * 90 + 300}ms`;
        }
        el.classList.add('in');
      });
    }, 60);

    // Active nav highlight
    const sections = ['how', 'features', 'faq']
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
      { rootMargin: '-45% 0px -50% 0px' }
    );
    sections.forEach((sec) => ioNav.observe(sec));

    const heads = Array.from(root.querySelectorAll<HTMLElement>('.sh.sc')).map((h) => ({
      el: h,
      words: Array.from(h.querySelectorAll<HTMLElement>('.wd i')),
    }));

    const scrubItems = Array.from(root.querySelectorAll<HTMLElement>('[data-scrub]')).map((el) => {
      const parent = el.parentElement;
      const siblings = parent
        ? Array.from(parent.children).filter((c) => c.hasAttribute('data-scrub'))
        : [];
      const idx = Math.max(0, siblings.indexOf(el));
      return {
        el,
        i: idx,
        tr: 0,
        k: 0,
      };
    });

    const invRows = invRef.current ? Array.from(invRef.current.querySelectorAll<HTMLElement>('.ir')) : [];
    const stepEls = stepsRef.current ? Array.from(stepsRef.current.querySelectorAll<HTMLElement>('li')) : [];
    const kpiNodes = Array.from(root.querySelectorAll<HTMLElement>('[data-n]'));
    const scrubCharts = Array.from(root.querySelectorAll<SVGPathElement>('.bc .ln2')).map((p) => ({
      p,
      a: p.previousElementSibling as SVGElement | null,
      host: p.closest<HTMLElement>('[data-scrub]'),
    }));

    const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
    const seg = (p: number, a: number, b: number) => clamp01((p - a) / (b - a));
    const ez = (k: number) => 1 - Math.pow(1 - clamp01(k), 3);

    const renderScene = (p: number) => {
      if (typedClientRef.current) {
        typedClientRef.current.textContent = fullClientText.slice(
          0,
          Math.round(fullClientText.length * seg(p, 0.02, 0.18))
        );
      }

      let sub = 0;
      invRows.forEach((row, idx) => {
        const k = ez(seg(p, SCENE_WINDOWS[idx][0], SCENE_WINDOWS[idx][1]));
        row.style.opacity = String(k);
        row.style.transform = `translateX(${(1 - k) * -22}px)`;
        sub += SCENE_ITEMS[idx].amount * k;
      });

      if (demoTotalRef.current) {
        demoTotalRef.current.textContent = inr(sub);
      }

      const sent = p >= 0.66;
      const paid = p >= 0.84;
      if (istRef.current) {
        istRef.current.textContent = paid ? 'Paid' : sent ? 'Sent' : 'Draft';
        istRef.current.className = `pill ${paid ? 'paid' : sent ? '' : 'dr'}`;
      }

      if (qqRef.current) {
        const q = ez(seg(p, 0.64, 0.74));
        qqRef.current.style.opacity = String(q);
        qqRef.current.style.transform = `scale(${0.8 + 0.2 * q})`;
      }

      if (tsRef.current) {
        tsRef.current.textContent = paid
          ? 'Payment received · UPI ₹7,080'
          : 'Sent to riya@studionorth.in';
        tsRef.current.style.opacity = String(
          p < 0.66 ? 0 : paid ? ez(seg(p, 0.84, 0.9)) : ez(seg(p, 0.66, 0.72))
        );
      }

      const activeStep = p < 0.2 ? 0 : p < 0.6 ? 1 : p < 0.8 ? 2 : 3;
      stepEls.forEach((li, idx) => {
        li.classList.toggle('on', idx === activeStep);
      });

      if (pgRef.current && stepsRef.current) {
        const trackHeight = Math.max(0, stepsRef.current.offsetHeight - 44);
        pgRef.current.style.height = `${seg(p, 0.02, 0.92) * trackHeight}px`;
      }
    };

    if (reduced) {
      heroEls.forEach((el) => el.classList.add('in'));
      heads.forEach((h) => {
        h.words.forEach((w) => {
          w.style.transform = 'none';
        });
      });
      scrubItems.forEach((o) => {
        o.el.style.opacity = '1';
        o.el.style.translate = 'none';
        o.el.style.setProperty('--k', '1');
      });
      kpiNodes.forEach((node) => {
        const target = Number(node.dataset.n || 0);
        node.textContent = inr(target);
      });
      renderScene(1);
      return () => {
        window.clearTimeout(heroTimer);
        ioNav.disconnect();
      };
    }

    let lastY = window.scrollY;
    let lastTickY = -1;
    let lastTickVh = -1;
    let lastTickMaxScroll = -1;

    const tick = () => {
      const y = window.scrollY;
      const vh = window.innerHeight || 800;
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - vh);
      if (y === lastTickY && vh === lastTickVh && maxScroll === lastTickMaxScroll) {
        return;
      }
      lastTickY = y;
      lastTickVh = vh;
      lastTickMaxScroll = maxScroll;

      const pct = maxScroll > 0 ? clamp01(y / maxScroll) : 0;
      if (progRef.current) {
        progRef.current.style.transform = `scaleX(${pct})`;
      }
      root.style.setProperty('--gy', pct.toFixed(4));

      if (y <= 120) {
        if (navHiddenRef.current) {
          navHiddenRef.current = false;
          setNavHidden(false);
        }
        lastY = y;
      } else if (Math.abs(y - lastY) > 6) {
        const hide = y > lastY && y > 200;
        if (navHiddenRef.current !== hide) {
          navHiddenRef.current = hide;
          setNavHidden(hide);
          if (hide) setMobileMenuOpen(false);
        }
        lastY = y;
      }

      if (y < 400 && activeNavRef.current !== '') {
        activeNavRef.current = '';
        setActiveNavSection('');
      }

      if (finRef.current) {
        const showStk = y > vh * 0.9 && finRef.current.getBoundingClientRect().top > vh * 0.6;
        if (stickyVisibleRef.current !== showStk) {
          stickyVisibleRef.current = showStk;
          setStickyBarVisible(showStk);
        }
      }

      // Pain thread scroll progress
      if (painGridRef.current) {
        const pTop = painGridRef.current.getBoundingClientRect().top;
        painGridRef.current.style.setProperty(
          '--sp',
          clamp01((vh * 0.9 - pTop) / (vh * 0.7)).toFixed(4)
        );
      }

      // Hero parallax & 3D dashboard scrub
      if (heroTextRef.current) {
        heroTextRef.current.style.translate = `0 ${y * 0.14}px`;
        heroTextRef.current.style.opacity = String(Math.max(0, 1 - y / 760));
      }
      if (arc1Ref.current) {
        arc1Ref.current.style.translate = `0 ${y * 0.12}px`;
      }

      if (dwRef.current && dashRef.current) {
        const r = dwRef.current.getBoundingClientRect();
        const k = clamp01(1 - (r.top - vh * 0.15) / (vh * 0.7));
        const kk = ez(clamp01((vh * 0.92 - r.top) / (vh * 0.55)));
        dashRef.current.style.setProperty('--rx', `${16 * (1 - k)}deg`);
        dashRef.current.style.setProperty('--sc', String(0.93 + 0.07 * k));
        if (flRef.current) {
          flRef.current.style.translate = `0 ${-k * 50}px`;
        }
        kpiNodes.forEach((node) => {
          const target = Number(node.dataset.n || 0);
          node.textContent = inr(target * kk);
        });
      }

      // Marquee moves smoothly with scroll and reverses when scrolling up
      if (mrRef.current) {
        const half = mrRef.current.scrollWidth / 2;
        if (half > 0) {
          mrRef.current.style.transform = `translateX(${-((y * 0.5) % half)}px)`;
        }
      }

      // Sticky scroll-scrubbed invoice scene
      if (sceneRef.current) {
        const sr = sceneRef.current.getBoundingClientRect();
        const span = Math.max(1, sr.height - vh);
        renderScene(clamp01(-sr.top / span));
      }

      // Headings, word by word
      heads.forEach((o) => {
        const b = (vh * 0.92 - o.el.getBoundingClientRect().top) / (vh * 0.28);
        const n = o.words.length;
        o.words.forEach((w, idx) => {
          const v = ez(clamp01(b * (1 + n * 0.15) - idx * 0.15));
          w.style.transform = `translateY(${(1 - v) * 112}%) rotate(${(1 - v) * 4}deg)`;
        });
      });

      // Cards & blocks rise into place
      const itemMap = new Map<HTMLElement, number>();
      scrubItems.forEach((o) => {
        const naturalTop = o.el.getBoundingClientRect().top - o.tr;
        const remaining = Math.max(0, maxScroll - y);
        const start = vh * 0.97;
        const maxReachableTop = naturalTop - remaining;
        const baseEnd = start - vh * 0.34;
        const effectiveEnd = Math.min(start - 80, Math.max(baseEnd, maxReachableTop + 8));
        const raw = clamp01((start - naturalTop) / Math.max(80, start - effectiveEnd) - o.i * 0.14);
        const v = ez(raw);
        o.tr = (1 - v) * 40;
        o.k = v;
        itemMap.set(o.el, v);
        o.el.style.opacity = v.toFixed(4);
        o.el.style.translate = `0 ${o.tr.toFixed(2)}px`;
        o.el.style.setProperty('--k', v.toFixed(4));
      });

      // Charts draw & erase with their card
      scrubCharts.forEach((c) => {
        const hostK = c.host ? itemMap.get(c.host) || 0 : 0;
        const d = 1 - clamp01(hostK * 1.25);
        c.p.style.strokeDashoffset = d.toFixed(4);
        if (c.a) c.a.style.opacity = (1 - d).toFixed(4);
      });

      // Closing arc rises smoothly & footer wordmark lifts
      if (finRef.current && arc2Ref.current) {
        const fr = finRef.current.getBoundingClientRect();
        arc2Ref.current.style.translate = `0 ${-clamp01(1 - fr.top / vh) * 120}px`;
      }
      if (footRef.current && bigWordmarkRef.current) {
        const ft = footRef.current.getBoundingClientRect();
        const kf = ez(clamp01((vh - ft.top - 40) / Math.max(1, ft.height * 0.8)));
        bigWordmarkRef.current.style.opacity = (0.2 + 0.8 * kf).toFixed(4);
        bigWordmarkRef.current.style.transform = `translateY(${((1 - kf) * 50).toFixed(2)}px)`;
      }
    };

    const lenis = new Lenis({ lerp: 0.085 });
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
      window.clearTimeout(heroTimer);
      ioNav.disconnect();
      anchors.forEach((a) => a.removeEventListener('click', onAnchorClick));
      window.removeEventListener('scroll', onNativeOrResize);
      window.removeEventListener('resize', onNativeOrResize);
      if (nativeRaf) window.cancelAnimationFrame(nativeRaf);
      window.cancelAnimationFrame(rafId);
      lenis.off('scroll', tick);
      lenis.destroy();
    };
  }, []);

  const isDark = landingTheme === 'dark';
  const dailyOutOfAccount = (calcInvoices * calcAvgValue) / 30;
  const meterPct = Math.min(100, Math.max(0, (calcDays / 90) * 100));

  return (
    <div ref={rootRef} className="ig-landing">
      <div className="amb" aria-hidden="true" />
      <div className="prog" ref={progRef} aria-hidden="true" />

      <nav className={`ig-nav ${navHidden ? 'hd' : ''}`} aria-label="Main navigation">
        <a className="logo" href="#top">
          <span
            role="img"
            aria-label="INVO GEN logo"
            className="brand-logo-mark w-5 h-5"
          />
          <span>INVO GEN</span>
        </a>

        <div className="nl">
          <a href="#how" className={activeNavSection === 'how' ? 'act' : undefined}>
            How it works
          </a>
          <a href="#features" className={activeNavSection === 'features' ? 'act' : undefined}>
            Features
          </a>
          <a href="#faq" className={activeNavSection === 'faq' ? 'act' : undefined}>
            FAQ
          </a>
        </div>

        <div className="ctl">
          <button
            type="button"
            className="theme-btn"
            onClick={handleToggleTheme}
            aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleOpenWorkspace}
            className="btn p sm nav-cta"
          >
            {busy ? 'Opening...' : 'Create Your Invoice'}
          </button>
          <button
            type="button"
            className="theme-btn mobile-menu-btn"
            onClick={() => setMobileMenuOpen((o) => !o)}
            aria-expanded={mobileMenuOpen}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>

        {mobileMenuOpen && (
          <div className="mobile-drawer" role="menu" aria-label="Mobile sections">
            <a
              href="#how"
              className={activeNavSection === 'how' ? 'act' : undefined}
              onClick={() => setMobileMenuOpen(false)}
            >
              How it works
            </a>
            <a
              href="#features"
              className={activeNavSection === 'features' ? 'act' : undefined}
              onClick={() => setMobileMenuOpen(false)}
            >
              Features
            </a>
            <a
              href="#faq"
              className={activeNavSection === 'faq' ? 'act' : undefined}
              onClick={() => setMobileMenuOpen(false)}
            >
              FAQ
            </a>
            <div className="mobile-drawer-actions">
              <button
                type="button"
                className="btn sm"
                onClick={() => {
                  setMobileMenuOpen(false);
                  openAuth('login');
                }}
              >
                Sign In
              </button>
              <button
                type="button"
                disabled={busy}
                className="btn p sm"
                onClick={() => {
                  setMobileMenuOpen(false);
                  void handleOpenWorkspace();
                }}
              >
                {busy ? 'Opening...' : 'Create Invoice'}
              </button>
            </div>
          </div>
        )}
      </nav>

      <main id="top">
        <header className="hero">
          <div className="arc" ref={arc1Ref} aria-hidden="true" />
          <div ref={heroTextRef} className="w" style={{ position: 'relative' }}>
            <i className="gd" aria-hidden="true" />
            <div className="badge rv">
              <i aria-hidden="true" />
              Invoicing, simplified
            </div>
            <SplitHeading
              as="h1"
              segments={[
                { text: 'Invoices that ' },
                { text: 'fill themselves in,', accent: true },
                { br: true },
                { text: 'so you get ' },
                { text: 'paid faster', accent: true },
              ]}
            />
            <p className="lead rv">
              Create, send and track invoices in minutes. Made for freelancers.
            </p>
            <div className="cta rv">
              <button
                type="button"
                disabled={busy}
                onClick={handleOpenWorkspace}
                className="btn p"
              >
                {busy ? 'Opening...' : 'Create Your Invoice'}
              </button>
              <a className="btn" href="#features">
                Explore Features
              </a>
            </div>
            <p className="signin-row rv">
              <button
                type="button"
                onClick={() => openAuth('login')}
                className="signin-link"
              >
                Sign in to existing workspace →
              </button>
            </p>
          </div>

          <div className="dw rv" ref={dwRef}>
            <div className="dash" ref={dashRef}>
              <div className="side">
                <b>
                  <span aria-hidden="true" className="brand-logo-mark w-3.5 h-3.5" />
                  INVO GEN
                </b>
                <span className="on">Overview</span>
                <span>Invoices</span>
                <span>Clients</span>
                <span>Projects</span>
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
                  <div className="pn">
                    Revenue overview
                    <AreaLineChart
                      data={[20, 34, 28, 46, 40, 62, 54, 78, 70, 92]}
                      gradientId="g0"
                      className="ch"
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
                      <i className="pill pend">Pending</i>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="fl" ref={flRef}>
              <span>Payment received · UPI</span>
              <b data-n="2000">₹2,000</b>
            </div>
          </div>
        </header>

        <section className="mq" aria-label="Who Invo Gen is for">
          <p>Built for people who bill by the project</p>
          <div className="mt">
            <div className="mr" ref={mrRef}>
              {[...MARQUEE_ROLES, ...MARQUEE_ROLES].map((role, idx) => (
                <span key={`${role}-${idx}`}>{role}</span>
              ))}
            </div>
          </div>
        </section>

        <section className="blk" id="pain">
          <div className="w pg" ref={painGridRef}>
            <div data-scrub="1">
              <SplitHeading
                as="h2"
                scrub
                segments={[
                  { text: 'Every freelancer knows ' },
                  { text: 'this thread', accent: true },
                ]}
              />
              <p className="lead" style={{ marginTop: 16 }}>
                You did the work. Now you are writing the follow-up nobody likes to send.
              </p>
              <div className="fix">
                <b>Invo Gen ends the thread.</b> Every invoice carries its own status and a UPI QR,
                so there is nothing to explain and nothing to resend.
              </div>
            </div>

            <div className="chat" aria-label="Example of a client conversation about an unpaid invoice">
              <div className="bub me" style={{ '--i': 0 } as React.CSSProperties}>
                Hi Riya, the invoice for the reel edit is attached.
              </div>
              <div className="bub cl" style={{ '--i': 1 } as React.CSSProperties}>
                Thanks! Will check.
              </div>
              <div className="gp" style={{ '--i': 2 } as React.CSSProperties}>
                3 days later
              </div>
              <div className="bub me" style={{ '--i': 3 } as React.CSSProperties}>
                Just checking you got it?
              </div>
              <div className="bub cl" style={{ '--i': 4 } as React.CSSProperties}>
                Which one? Can you resend?
              </div>
              <div className="gp" style={{ '--i': 5 } as React.CSSProperties}>
                A week later
              </div>
              <div className="bub me" style={{ '--i': 6 } as React.CSSProperties}>
                Following up on the payment, whenever you can.
              </div>
              <div className="seen" style={{ '--i': 7 } as React.CSSProperties}>
                Seen
              </div>
            </div>
          </div>
        </section>

        <section
          className="scene"
          id="how"
          ref={sceneRef}
          aria-label="How an invoice goes from blank to paid"
        >
          <div className="stick">
            <div className="w scene-grid">
              <div>
                <SplitHeading
                  as="h2"
                  scrub
                  segments={[
                    { text: 'From blank page to ', muted: true },
                    { text: 'paid', accent: true },
                  ]}
                />
                <p className="lead" style={{ marginTop: 16 }}>
                  Scroll to follow one invoice from the first keystroke to the final payment.
                </p>
                <ol className="stp" ref={stepsRef}>
                  <div className="pl" ref={pgRef} aria-hidden="true" />
                  <li>
                    <div className="n">1</div>
                    <div>
                      <h3>Create</h3>
                      <p>Pick a client and the details fall into place.</p>
                    </div>
                  </li>
                  <li>
                    <div className="n">2</div>
                    <div>
                      <h3>Add the work</h3>
                      <p>Items add up on their own. Turn GST on only when you need it.</p>
                    </div>
                  </li>
                  <li>
                    <div className="n">3</div>
                    <div>
                      <h3>Send</h3>
                      <p>Share it with a UPI QR clients can scan.</p>
                    </div>
                  </li>
                  <li>
                    <div className="n">4</div>
                    <div>
                      <h3>Get paid</h3>
                      <p>The status updates the moment money lands.</p>
                    </div>
                  </li>
                </ol>
              </div>

              <div className="inv" id="inv" ref={invRef}>
                <div className="ih">
                  <b>INVOICE</b>
                  <span className="pill dr" ref={istRef}>
                    Draft
                  </span>
                </div>
                <div className="ic">
                  <small>Billed to</small>
                  <span className="ty" ref={typedClientRef} />
                </div>
                {SCENE_ITEMS.map((item) => (
                  <div className="ir" key={item.label}>
                    <span>{item.label}</span>
                    <b>{item.formatted}</b>
                  </div>
                ))}
                <div className="it">
                  <span>Total</span>
                  <b ref={demoTotalRef}>₹0</b>
                </div>
                <div className="ft">
                  <div className="qq-sm" ref={qqRef}>
                    <QrCodeGraphic />
                  </div>
                  <div className="ts" ref={tsRef} />
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="blk" id="cost" style={{ paddingTop: 20 }}>
          <div className="w">
            <SplitHeading
              as="h2"
              scrub
              segments={[
                { text: 'What does ' },
                { text: 'waiting', accent: true },
                { text: ' cost you?' },
              ]}
            />
            <p className="lead" style={{ marginTop: 16 }} data-scrub="1">
              Move the sliders to see how much of your income is sitting in other people’s inboxes.
            </p>
            <div className="calc">
              <div className="cc" data-scrub="1">
                <div className="fld">
                  <label htmlFor="cI">
                    Invoices per month <output htmlFor="cI">{calcInvoices}</output>
                  </label>
                  <input
                    id="cI"
                    type="range"
                    min={1}
                    max={30}
                    value={calcInvoices}
                    onChange={(e) => setCalcInvoices(Number(e.target.value))}
                  />
                </div>
                <div className="fld">
                  <label htmlFor="cV">
                    Average invoice <output htmlFor="cV">{inr(calcAvgValue)}</output>
                  </label>
                  <input
                    id="cV"
                    type="range"
                    min={1000}
                    max={100000}
                    step={1000}
                    value={calcAvgValue}
                    onChange={(e) => setCalcAvgValue(Number(e.target.value))}
                  />
                </div>
                <div className="fld">
                  <label htmlFor="cD">
                    Days clients take to pay <output htmlFor="cD">{calcDays} days</output>
                  </label>
                  <input
                    id="cD"
                    type="range"
                    min={7}
                    max={90}
                    value={calcDays}
                    onChange={(e) => setCalcDays(Number(e.target.value))}
                  />
                </div>
              </div>
              <div className="cc res" data-scrub="1">
                <small>Waiting on clients at any moment, on average</small>
                <div className="rn">{inr(displayWaiting)}</div>
                <div className="meter" aria-hidden="true">
                  <i style={{ width: `${meterPct}%` }} />
                </div>
                <p>
                  Every extra day a client takes keeps <b>{inr(dailyOutOfAccount)}</b> out of your
                  account. Clear invoices with a QR make paying the easy thing to do.
                </p>
                <div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleOpenWorkspace}
                    className="btn p"
                  >
                    {busy ? 'Opening...' : 'Create Your Invoice'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="blk" id="features">
          <div className="w">
            <SplitHeading
              as="h2"
              scrub
              segments={[
                { text: 'Everything after the ', muted: true },
                { text: 'send button', accent: true },
              ]}
            />
            <div className="bento">
              <div className="bc" data-scrub="1" onPointerMove={handleSpotlightMove}>
                <h3>Payment tracking</h3>
                <p>Six statuses, so you always know where each invoice stands.</p>
                <div className="flow">
                  <i className="pill dr" style={{ '--i': 0 } as React.CSSProperties}>
                    Draft
                  </i>
                  <i className="pill" style={{ '--i': 1 } as React.CSSProperties}>
                    Sent
                  </i>
                  <i className="pill pend" style={{ '--i': 2 } as React.CSSProperties}>
                    Pending
                  </i>
                  <i className="pill paid" style={{ '--i': 3 } as React.CSSProperties}>
                    Paid
                  </i>
                  <i className="pill od" style={{ '--i': 4 } as React.CSSProperties}>
                    Overdue
                  </i>
                  <i className="pill gh" style={{ '--i': 5 } as React.CSSProperties}>
                    Ghosted
                  </i>
                </div>
              </div>

              <div className="bc" data-scrub="1" onPointerMove={handleSpotlightMove}>
                <h3>Revenue reports</h3>
                <p>See what you earned, month by month.</p>
                <AreaLineChart
                  data={[30, 26, 44, 38, 58, 50, 72, 66, 88, 80]}
                  gradientId="g1"
                  className="ch"
                  style={{ marginTop: 'auto', height: 160 }}
                />
              </div>

              <div className="bc" data-scrub="1" onPointerMove={handleSpotlightMove}>
                <h3>Multi-currency</h3>
                <p>Bill international clients in their own currency.</p>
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

              <div className="bc" data-scrub="1" onPointerMove={handleSpotlightMove}>
                <h3>Templates</h3>
                <p>Switch the look of any invoice in one click.</p>
                <div className="tp" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="blk" id="voices">
          <div className="w">
            <SplitHeading
              as="h2"
              scrub
              segments={[
                { text: 'Billing that gets out of ' },
                { text: 'your way', accent: true },
              ]}
            />
            <div className="tm">
              {TESTIMONIALS.map((item) => (
                <figure key={item.name} data-scrub="1">
                  <blockquote>{item.quote}</blockquote>
                  <figcaption>
                    <i className="av" aria-hidden="true">
                      {item.initials}
                    </i>
                    <span>
                      {item.name}
                      <small>{item.role}</small>
                    </span>
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>

        <section className="blk" id="faq" style={{ paddingTop: 20 }}>
          <div className="w faq">
            <div data-scrub="1">
              <SplitHeading
                as="h2"
                scrub
                segments={[
                  { text: 'Questions, ' },
                  { text: 'answered', accent: true },
                ]}
              />
            </div>
            <div className="fq" data-scrub="1">
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openFaqIdx === idx;
                return (
                  <div key={item.question} className={`q ${isOpen ? 'open' : ''}`}>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                    >
                      <span>{item.question}</span>
                      <i aria-hidden="true" />
                    </button>
                    <div className="ans">
                      <div>
                        <p>{item.answer}</p>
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
              segments={[
                { text: 'Start your next invoice, ', muted: true },
                { text: 'in two minutes', accent: true },
              ]}
            />
            <div className="cta" data-scrub="1">
              <button
                type="button"
                disabled={busy}
                onClick={handleOpenWorkspace}
                className="btn p"
              >
                {busy ? 'Opening...' : 'Create Your Invoice'}
              </button>
              <button
                type="button"
                onClick={() => openAuth('login')}
                className="btn"
              >
                Sign In
              </button>
            </div>
            <p className="hint" data-scrub="1" style={{ position: 'relative' }}>
              Made for freelancers. Takes about two minutes.
            </p>
          </div>
        </section>
      </main>

      <footer className="ig-footer" ref={footRef}>
        <div className="w">
          <a className="logo" href="#top">
            <span aria-hidden="true" className="brand-logo-mark w-4 h-4" />
            <span>INVO GEN</span>
          </a>
          <div className="fk">
            <a href="#how">How it works</a>
            <a href="#features">Features</a>
            <a href="#faq">FAQ</a>
            <button type="button" onClick={() => openAuth('login')}>
              Sign In
            </button>
            <button type="button" onClick={handleOpenWorkspace}>
              Create
            </button>
          </div>
          <span>© 2026 Invo Gen</span>
        </div>
        <div className="big" ref={bigWordmarkRef} aria-hidden="true">
          INVO GEN
        </div>
      </footer>

      <div className={`stk ${stickyBarVisible ? 'on' : ''}`}>
        <span>Ready to send your next invoice?</span>
        <button
          type="button"
          disabled={busy}
          onClick={handleOpenWorkspace}
          className="btn p sm"
        >
          {busy ? 'Opening...' : 'Create Your Invoice'}
        </button>
      </div>

      <AuthModal
        open={authModalOpen}
        initialMode={authInitialMode}
        onClose={() => setAuthModalOpen(false)}
      />
    </div>
  );
};
