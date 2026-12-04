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

const QrCodeGraphic: React.FC<{ className?: string }> = ({ className }) => (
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
          fill="var(--card)"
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
  showGrid?: boolean;
}> = ({ data, gradientId, className, showGrid = false }) => {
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
          <stop offset="0" stopColor="var(--pri)" stopOpacity="0.42" />
          <stop offset="1" stopColor="var(--pri)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {showGrid && (
        <g stroke="var(--line)" strokeWidth="1" strokeDasharray="4 4" opacity="0.75">
          <line x1="0" y1="55" x2="600" y2="55" vectorEffect="non-scaling-stroke" />
          <line x1="0" y1="115" x2="600" y2="115" vectorEffect="non-scaling-stroke" />
          <line x1="0" y1="175" x2="600" y2="175" vectorEffect="non-scaling-stroke" />
        </g>
      )}
      <path d={areaPath} fill={`url(#${gradientId})`} />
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

interface HeadingSegment {
  text?: string;
  accent?: boolean;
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
      className={`sh ${className || ''}`}
      data-scrub={scrub ? '1' : undefined}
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
              <i style={scrub ? undefined : ({ '--wd-d': `${delay}ms` } as React.CSSProperties)}>{part}</i>
            </span>
          );
        });
        return seg.accent ? (
          <span key={`seg-${sIdx}`} className="a">
            {content}
          </span>
        ) : (
          <React.Fragment key={`seg-${sIdx}`}>{content}</React.Fragment>
        );
      })}
    </Tag>
  );
};

const CountUp: React.FC<{
  target: number;
  prefix?: string;
  suffix?: string;
  delay?: number;
}> = ({ target, prefix = '', suffix = '', delay = 0 }) => {
  const ref = useRef<HTMLSpanElement>(null);
  const [display, setDisplay] = useState<string>(() => {
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return `${prefix}${target.toLocaleString('en-IN')}${suffix}`;
    }
    return `${prefix}0${suffix}`;
  });

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof window === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setDisplay(`${prefix}${target.toLocaleString('en-IN')}${suffix}`);
      return;
    }

    let rafId = 0;
    let timerId = 0;
    let hasRun = false;
    const run = () => {
      const t0 = performance.now();
      const step = (now: number) => {
        const k = Math.min(1, (now - t0) / 1600);
        const eased = 1 - Math.pow(1 - k, 4);
        const val = Math.round(target * eased).toLocaleString('en-IN');
        setDisplay(`${prefix}${val}${suffix}`);
        if (k < 1) {
          rafId = window.requestAnimationFrame(step);
        }
      };
      rafId = window.requestAnimationFrame(step);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting && !hasRun) {
            hasRun = true;
            observer.disconnect();
            if (delay > 0) {
              timerId = window.setTimeout(run, delay);
            } else {
              run();
            }
          }
        });
      },
      { threshold: 0.2 }
    );

    observer.observe(el);
    return () => {
      observer.disconnect();
      if (timerId) window.clearTimeout(timerId);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [target, prefix, suffix, delay]);

  return (
    <span ref={ref} style={{ fontVariantNumeric: 'tabular-nums' }}>
      {display}
    </span>
  );
};

const PRODUCT_FEATURES: ReadonlyArray<[string, string]> = [
  ['Simple creation', 'Add items and the total adds itself.'],
  ['Templates', 'Switch the look of any invoice in one click.'],
  ['Payment status', 'Draft, sent, pending, paid, overdue or ghosted.'],
  ['Multi-currency', 'Bill in ₹, $, € and more.'],
  ['Optional tax', 'Turn GST on only when you need it.'],
  ['UPI QR code', 'Clients scan the QR and pay.'],
  ['Dashboard', 'Invoices, clients and projects in one place.'],
];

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

export const LandingPage: React.FC = () => {
  const { enterSandboxMode, settings, updateSettings } = useAppData();
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'signup'>('login');
  const [busy, setBusy] = useState(false);

  const [activeTag, setActiveTag] = useState(0);
  const [panelHovered, setPanelHovered] = useState(false);
  const [activeNavSection, setActiveNavSection] = useState<string>('');
  const [navHidden, setNavHidden] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const progRef = useRef<HTMLDivElement>(null);
  const heroTextRef = useRef<HTMLDivElement>(null);
  const dwRef = useRef<HTMLDivElement>(null);
  const dashRef = useRef<HTMLDivElement>(null);
  const stepsRef = useRef<HTMLDivElement>(null);
  const pgRef = useRef<HTMLDivElement>(null);
  const invRef = useRef<HTMLDivElement>(null);
  const donutPctRef = useRef<HTMLSpanElement>(null);
  const typedClientRef = useRef<HTMLSpanElement>(null);
  const demoTotalRef = useRef<HTMLElement>(null);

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
    void updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' });
  };

  // Auto-cycle product feature tags when not hovered
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    const id = window.setInterval(() => {
      if (panelHovered || document.hidden) return;
      setActiveTag((prev) => (prev + 1) % PRODUCT_FEATURES.length);
    }, 3400);

    return () => window.clearInterval(id);
  }, [panelHovered]);

  // Lenis smooth scroll + anchor navigation
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    const lenis = new Lenis({ lerp: 0.085 });
    let rafId = 0;
    const raf = (time: number) => {
      lenis.raf(time);
      rafId = window.requestAnimationFrame(raf);
    };
    rafId = window.requestAnimationFrame(raf);

    const root = rootRef.current;
    const anchors = root ? Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')) : [];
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

    return () => {
      anchors.forEach((a) => a.removeEventListener('click', onAnchorClick));
      window.cancelAnimationFrame(rafId);
      lenis.destroy();
    };
  }, []);

  // Continuous reversible scroll-scrubbed animations + hero initial reveal + active nav
  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof window === 'undefined') return;

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const fullClientText = 'Riya Sharma · Studio North';

    const heroEls = Array.from(root.querySelectorAll<HTMLElement>('.hero .rv, .hero .sh'));
    heroEls.forEach((el, i) => {
      if (el.classList.contains('rv')) {
        el.style.setProperty('--rv-d', `${(i % 3) * 90}ms`);
      }
    });

    const ioHero = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('in');
            ioHero.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08 }
    );
    heroEls.forEach((el) => ioHero.observe(el));

    // Active nav highlight
    const sections = ['product', 'features', 'how']
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => Boolean(el));

    const ioNav = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setActiveNavSection(entry.target.id);
          }
        });
      },
      { rootMargin: '-45% 0px -50% 0px' }
    );
    sections.forEach((sec) => ioNav.observe(sec));

    const scrubEls = Array.from(root.querySelectorAll<HTMLElement>('[data-scrub]'));
    const oldCardEl = root.querySelector<HTMLElement>('.bx.old');
    const oldListItems = oldCardEl ? Array.from(oldCardEl.querySelectorAll<HTMLLIElement>('li')) : [];
    const donutCardEl = donutPctRef.current?.closest<HTMLElement>('[data-scrub]') || null;
    const invRows = invRef.current ? Array.from(invRef.current.querySelectorAll<HTMLElement>('.ir')) : [];
    const stepEls = Array.from(root.querySelectorAll<HTMLElement>('.st'));

    if (reduced) {
      heroEls.forEach((el) => el.classList.add('in'));
      scrubEls.forEach((el) => {
        el.style.setProperty('--p', '1');
        if (el.classList.contains('sh')) {
          el.querySelectorAll<HTMLElement>('.wd i').forEach((wordEl) => {
            wordEl.style.setProperty('--wp', '1');
          });
        }
      });
      oldListItems.forEach((li) => li.style.setProperty('--li-p', '1'));
      invRows.forEach((row) => row.style.setProperty('--rp', '1'));
      stepEls.forEach((el) => el.classList.add('on'));
      if (pgRef.current) pgRef.current.style.width = '100%';
      if (donutPctRef.current) donutPctRef.current.textContent = '67%';
      if (typedClientRef.current) typedClientRef.current.textContent = fullClientText;
      if (demoTotalRef.current) demoTotalRef.current.textContent = '₹6,000';
      return () => {
        ioHero.disconnect();
        ioNav.disconnect();
      };
    }

    const floatEls = Array.from(root.querySelectorAll<HTMLElement>('.fl'));
    const parallaxEls = Array.from(root.querySelectorAll<HTMLElement>('[data-p]'));
    let lastY = 0;
    let scrollRaf = 0;

    const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
    const calcScrubProgress = (el: HTMLElement, y: number, vh: number, maxScroll: number) => {
      const r = el.getBoundingClientRect();
      const start = vh * 0.96;
      const end = Math.min(vh * 0.52, Math.max(vh * 0.24, vh - r.height - 80));
      const raw = clamp01((start - r.top) / Math.max(120, start - end));
      const bottomBoost = maxScroll > 0 && r.top < vh * 0.96 ? clamp01(1 - (maxScroll - y) / 180) : 0;
      return Math.max(raw, bottomBoost);
    };

    const tick = () => {
      scrollRaf = 0;
      const y = window.scrollY;
      const vh = window.innerHeight || 800;
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - vh);

      if (progRef.current) {
        progRef.current.style.transform = `scaleX(${maxScroll > 0 ? clamp01(y / maxScroll) : 0})`;
      }

      if (Math.abs(y - lastY) > 6) {
        const hide = y > lastY && y > 200;
        setNavHidden(hide);
        if (hide) setMobileMenuOpen(false);
        lastY = y;
      }

      if (y < 400) {
        setActiveNavSection('');
      }

      if (heroTextRef.current) {
        heroTextRef.current.style.translate = `0 ${y * 0.14}px`;
        heroTextRef.current.style.opacity = String(Math.max(0, 1 - y / 760));
      }

      parallaxEls.forEach((el) => {
        const parent = el.parentElement;
        if (!parent) return;
        const r = parent.getBoundingClientRect();
        const factor = Number(el.dataset.p || 0);
        el.style.translate = `0 ${(r.top + r.height / 2 - vh / 2) * factor}px`;
      });

      if (dwRef.current && dashRef.current) {
        const r = dwRef.current.getBoundingClientRect();
        const k = clamp01(1 - (r.top - vh * 0.15) / (vh * 0.7));
        dashRef.current.style.setProperty('--rx', `${14 * (1 - k)}deg`);
        dashRef.current.style.setProperty('--sc', String(0.94 + 0.06 * k));
        floatEls.forEach((o) => {
          const s = Number(o.dataset.s || 0);
          o.style.translate = `0 ${-k * 60 * s * 10}px`;
        });
      }

      scrubEls.forEach((el) => {
        const p = calcScrubProgress(el, y, vh, maxScroll);
        el.style.setProperty('--p', p.toFixed(4));

        if (el.classList.contains('sh')) {
          const words = el.querySelectorAll<HTMLElement>('.wd i');
          const totalWords = Math.max(1, words.length);
          words.forEach((wordEl, idx) => {
            const startOff = (idx / totalWords) * 0.42;
            const wp = clamp01((p - startOff) / 0.58);
            wordEl.style.setProperty('--wp', wp.toFixed(4));
          });
        }

        if (el === donutCardEl && donutPctRef.current) {
          donutPctRef.current.textContent = `${Math.round(67 * p)}%`;
        }

        if (el === oldCardEl) {
          oldListItems.forEach((li, idx) => {
            const lip = clamp01((p - idx * 0.14) / 0.52);
            li.style.setProperty('--li-p', lip.toFixed(4));
          });
        }
      });

      if (invRef.current) {
        const invP = calcScrubProgress(invRef.current, y, vh, maxScroll);

        if (typedClientRef.current) {
          const chars = Math.round(fullClientText.length * clamp01((invP - 0.05) / 0.4));
          typedClientRef.current.textContent = fullClientText.slice(0, chars);
        }

        invRows.forEach((row, idx) => {
          const rp = clamp01((invP - (0.28 + idx * 0.16)) / 0.28);
          row.style.setProperty('--rp', rp.toFixed(4));
        });

        if (demoTotalRef.current) {
          const tp = clamp01((invP - 0.55) / 0.45);
          demoTotalRef.current.textContent = `₹${Math.round(6000 * tp).toLocaleString('en-IN')}`;
        }
      }

      if (stepsRef.current && pgRef.current) {
        const b = stepsRef.current.getBoundingClientRect();
        const q = clamp01((vh * 0.75 - b.top) / (b.height + 100));
        pgRef.current.style.width = `${q * 100}%`;
        stepEls.forEach((el, i) => {
          el.classList.toggle('on', q >= i / 4 + 0.04);
        });
      }
    };

    const onScroll = () => {
      if (!scrollRaf) {
        scrollRaf = window.requestAnimationFrame(tick);
      }
    };

    tick();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });

    return () => {
      ioHero.disconnect();
      ioNav.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (scrollRaf) window.cancelAnimationFrame(scrollRaf);
    };
  }, []);

  const isDark = settings.theme === 'dark';

  return (
    <div ref={rootRef} className="ig-landing">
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
          <a href="#product" className={activeNavSection === 'product' ? 'act' : undefined}>
            Product
          </a>
          <a href="#features" className={activeNavSection === 'features' ? 'act' : undefined}>
            Features
          </a>
          <a href="#how" className={activeNavSection === 'how' ? 'act' : undefined}>
            How it works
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
          <div className="arc" data-p="-.06" aria-hidden="true" />
          <div ref={heroTextRef} className="w" style={{ position: 'relative' }}>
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
            <div className="rv">
              <button
                type="button"
                onClick={() => openAuth('login')}
                className="signin-link"
              >
                Sign in to existing workspace →
              </button>
            </div>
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
                <span>Transactions</span>
                <span>Reports</span>
                <span>Settings</span>
              </div>
              <div className="main">
                <h4>Overview</h4>
                <div className="kp">
                  <div>
                    Total revenue
                    <b>
                      <CountUp target={6000} prefix="₹" />
                    </b>
                  </div>
                  <div>
                    Paid
                    <b>
                      <CountUp target={4000} prefix="₹" />
                    </b>
                  </div>
                  <div>
                    Pending
                    <b>
                      <CountUp target={1200} prefix="₹" />
                    </b>
                  </div>
                  <div>
                    Overdue
                    <b>
                      <CountUp target={800} prefix="₹" />
                    </b>
                  </div>
                </div>
                <div className="row2">
                  <div className="pn cs">
                    Revenue overview
                    <span className="tip">₹2,000 · Nov</span>
                    <AreaLineChart
                      data={[20, 34, 28, 46, 40, 62, 54, 78, 70, 92]}
                      gradientId="g1"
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

            <div className="fl f1" data-s=".1">
              <span>Payment received · UPI</span>
              <b>
                <CountUp target={2000} prefix="₹" />
              </b>
            </div>
            <div className="fl f2" data-s=".07">
              <QrCodeGraphic className="qr" />
              <span>Scan to pay</span>
            </div>
          </div>
        </header>

        <section className="mq" aria-label="Who Invo Gen is for">
          <p>Built for people who bill by the project</p>
          <div className="mt">
            <div className="mr">
              {[...MARQUEE_ROLES, ...MARQUEE_ROLES].map((role, idx) => (
                <span key={`${role}-${idx}`}>{role}</span>
              ))}
            </div>
          </div>
        </section>

        <section className="blk" id="product">
          <div className="w sp">
            <div data-scrub="1">
              <SplitHeading
                as="h2"
                scrub
                segments={[
                  { text: 'Clarity', accent: true },
                  { text: ' and ' },
                  { text: 'control', accent: true },
                  { text: ' in every click' },
                ]}
              />
              <p className="lead" style={{ marginTop: 18 }}>
                Create, track and get paid from one calm workspace.
              </p>
              <div className="prod-list">
                <div className="prod-item">
                  <span>01</span>
                  <div>
                    <strong>Instant totals</strong> — quantities, discounts and optional GST update live.
                  </div>
                </div>
                <div className="prod-item">
                  <span>02</span>
                  <div>
                    <strong>Saved clients</strong> — auto-fill billing details and tax IDs in one click.
                  </div>
                </div>
                <div className="prod-item">
                  <span>03</span>
                  <div>
                    <strong>Payment ledger</strong> — partial payments, UPI QR and receipts stay in sync.
                  </div>
                </div>
              </div>
            </div>

            <div data-scrub="1">
              <div
                className="panel"
                onPointerEnter={() => setPanelHovered(true)}
                onPointerLeave={() => setPanelHovered(false)}
              >
                <div className="tags" role="tablist" aria-label="Workspace capabilities">
                  {PRODUCT_FEATURES.map(([label], idx) => (
                    <button
                      key={label}
                      type="button"
                      className="tag"
                      aria-pressed={activeTag === idx}
                      onClick={() => setActiveTag(idx)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="show" aria-live="polite">
                  <div className="show-top" key={`top-${activeTag}`}>
                    <span>{PRODUCT_FEATURES[activeTag][0]}</span>
                  </div>
                  <b key={`desc-${activeTag}`}>{PRODUCT_FEATURES[activeTag][1]}</b>
                  <div className="show-preview" key={`prev-${activeTag}`}>
                    {activeTag === 0 && (
                      <>
                        <span>Brand identity ₹4,500 + Retouch ₹1,500</span>
                        <span className="show-val">Total ₹6,000</span>
                      </>
                    )}
                    {activeTag === 1 && (
                      <div className="show-chip-row">
                        <span className="show-chip on">Minimal Editorial</span>
                        <span className="show-chip">Modern Card</span>
                        <span className="show-chip">Bold Statement</span>
                      </div>
                    )}
                    {activeTag === 2 && (
                      <div className="show-chip-row">
                        <span className="pill">Sent</span>
                        <span className="pill pend">Pending</span>
                        <span className="pill paid">Paid</span>
                        <span className="pill od">Overdue</span>
                      </div>
                    )}
                    {activeTag === 3 && (
                      <div className="show-chip-row">
                        <span className="show-chip on">INR ₹</span>
                        <span className="show-chip">USD $</span>
                        <span className="show-chip">EUR €</span>
                        <span className="show-chip">GBP £</span>
                      </div>
                    )}
                    {activeTag === 4 && (
                      <>
                        <span>Subtotal ₹10,000 · GST 18% (₹1,800)</span>
                        <span className="show-val">₹11,800</span>
                      </>
                    )}
                    {activeTag === 5 && (
                      <>
                        <span>Dynamic UPI QR embedded on PDF &amp; link</span>
                        <span className="show-chip on">Scan to pay · ₹6,000</span>
                      </>
                    )}
                    {activeTag === 6 && (
                      <div className="show-chip-row">
                        <span className="show-chip on">12 Invoices</span>
                        <span className="show-chip">8 Clients</span>
                        <span className="show-chip">5 Projects</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <div className="mini">
                <div className="mini-card">
                  <div className="mini-head">
                    <div>
                      <b>PAYMENTS</b>
                      Log every payment.
                    </div>
                  </div>
                  <div className="mini-meta">
                    <span>UPI · INV-0042</span>
                    <span className="show-val">+₹2,000</span>
                  </div>
                </div>
                <div className="mini-card">
                  <div className="mini-head">
                    <div>
                      <b>REPORTS</b>
                      Revenue by month.
                    </div>
                    <div className="mini-bars" aria-hidden="true">
                      <i style={{ height: '42%' }} />
                      <i style={{ height: '65%' }} />
                      <i style={{ height: '54%' }} />
                      <i style={{ height: '95%' }} />
                    </div>
                  </div>
                  <div className="mini-meta">
                    <span>This quarter</span>
                    <span className="show-val">₹14,000</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="blk" id="features" style={{ paddingTop: 28 }}>
          <div className="w">
            <SplitHeading
              as="h2"
              scrub
              className="ctr"
              segments={[
                { text: 'Your billing, backed by ' },
                { text: 'clarity', accent: true },
              ]}
            />
            <div className="bento">
              <div className="bc ac" data-scrub="1">
                <h3>Payment tracking</h3>
                <p>Draft, sent, pending, paid, overdue. Always clear.</p>
                <div className="bars" aria-hidden="true">
                  <i style={{ '--h2': '45%' } as React.CSSProperties} />
                  <i style={{ '--h2': '75%' } as React.CSSProperties} />
                  <i style={{ '--h2': '35%' } as React.CSSProperties} />
                  <i style={{ '--h2': '62%' } as React.CSSProperties} />
                  <i style={{ '--h2': '92%' } as React.CSSProperties} />
                  <i style={{ '--h2': '68%' } as React.CSSProperties} />
                </div>
              </div>

              <div className="bc" data-scrub="1">
                <h3>Revenue reports</h3>
                <p>See what you earned, month by month.</p>
                <AreaLineChart
                  data={[30, 26, 44, 38, 58, 50, 72, 66, 88, 80]}
                  gradientId="g2"
                  className="lc"
                  showGrid
                />
              </div>

              <div className="bc" data-scrub="1">
                <h3>Paid vs pending</h3>
                <p>Know what’s collected and what’s due.</p>
                <div className="dn">
                  <svg viewBox="0 0 100 100" width="144" height="144" aria-hidden="true">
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

              <div className="bc s" data-scrub="1">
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

              <div className="bc s" data-scrub="1">
                <h3>Templates</h3>
                <p>Switch the look in one click.</p>
                <div className="tp" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </div>
              </div>

              <div className="bc s" data-scrub="1">
                <h3>UPI QR code</h3>
                <p>Clients scan the QR and pay.</p>
                <div className="qq" aria-hidden="true">
                  <QrCodeGraphic />
                  <i className="scan" />
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="blk ba" id="why">
          <div className="w">
            <SplitHeading
              as="h2"
              scrub
              className="ctr"
              segments={[
                { text: 'From ' },
                { text: 'chasing', accent: true },
                { text: ' to ' },
                { text: 'getting paid', accent: true },
              ]}
            />
            <div className="bg2">
              <div className="bx old l" data-scrub="1">
                <small>Before</small>
                <h3>Spreadsheets, DMs and guesswork</h3>
                <ul>
                  <li>Copy-pasting last month’s invoice</li>
                  <li>“Did they get it?” messages</li>
                  <li>No idea who paid what</li>
                  <li>Totals worked out by hand</li>
                </ul>
              </div>
              <div className="bx new r" data-scrub="1">
                <small>With Invo Gen</small>
                <h3>One calm workspace</h3>
                <ul>
                  <li>Items add up on their own</li>
                  <li>Every status, at a glance</li>
                  <li>A UPI QR on every invoice</li>
                  <li>Revenue reports by month</li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        <section className="blk" id="demo">
          <div className="w sp">
            <div className="l" data-scrub="1">
              <SplitHeading
                as="h2"
                scrub
                segments={[
                  { text: 'Watch it ' },
                  { text: 'fill itself in', accent: true },
                ]}
              />
              <p className="lead" style={{ marginTop: 18 }}>
                Pick a client and the details, line items and total fall into place, ready to send.
              </p>
            </div>

            <div className="r" data-scrub="1">
              <div className="inv" id="inv" ref={invRef}>
                <div className="ih">
                  <b>INVOICE</b>
                  <span>INV-0044</span>
                </div>
                <div className="ic">
                  <small>Billed to</small>
                  <span className="ty" ref={typedClientRef} />
                </div>
                <div className="ir">
                  <span>Logo animation</span>
                  <b>₹2,500</b>
                </div>
                <div className="ir">
                  <span>Reel edit · 3 videos</span>
                  <b>₹1,800</b>
                </div>
                <div className="ir">
                  <span>Motion graphics pack</span>
                  <b>₹1,700</b>
                </div>
                <div className="it">
                  <span>Total</span>
                  <b ref={demoTotalRef} style={{ fontVariantNumeric: 'tabular-nums' }}>
                    ₹0
                  </b>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="blk" id="how">
          <div className="w">
            <SplitHeading
              as="h2"
              scrub
              segments={[
                { text: 'Four steps. ' },
                { text: 'Done.', accent: true },
              ]}
            />
            <div className="steps" ref={stepsRef}>
              <div className="pg" ref={pgRef} aria-hidden="true" />
              <div className="st" data-scrub="1">
                <div className="n">1</div>
                <h3>Create</h3>
                <p>Pick a client, add items.</p>
              </div>
              <div className="st" data-scrub="1">
                <div className="n">2</div>
                <h3>Customize</h3>
                <p>Preview it live.</p>
              </div>
              <div className="st" data-scrub="1">
                <div className="n">3</div>
                <h3>Send</h3>
                <p>Share it with your client.</p>
              </div>
              <div className="st" data-scrub="1">
                <div className="n">4</div>
                <h3>Get paid</h3>
                <p>Track every payment.</p>
              </div>
            </div>
          </div>
        </section>

        <section className="fin">
          <div className="arc" data-p="-.06" aria-hidden="true" />
          <div className="w">
            <SplitHeading
              as="h2"
              scrub
              segments={[
                { text: 'Start your next invoice, ' },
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
          </div>
        </section>
      </main>

      <footer className="ig-footer">
        <div className="w">
          <a className="logo" href="#top">
            <span aria-hidden="true" className="brand-logo-mark w-4 h-4" />
            <span>INVO GEN</span>
          </a>
          <div className="fk">
            <a href="#features">Features</a>
            <a href="#how">How it works</a>
            <button type="button" onClick={() => openAuth('login')}>
              Sign In
            </button>
            <button type="button" onClick={handleOpenWorkspace}>
              Create
            </button>
          </div>
          <span>© 2026 Invo Gen</span>
        </div>
        <div className="big" aria-hidden="true">
          INVO GEN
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
