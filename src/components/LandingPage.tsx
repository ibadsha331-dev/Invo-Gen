import React, { useEffect, useRef, useState } from 'react';
import { useAppData } from '../context/AppDataContext';
import { AuthModal } from './AuthModal';

type HeroPillStatus = 'draft' | 'sent' | 'paid';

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

const QrCodeGraphic: React.FC<{ marginBottomZero?: boolean }> = ({ marginBottomZero }) => (
  <svg
    className="ig-qr"
    viewBox="0 0 11 11"
    shapeRendering="crispEdges"
    style={marginBottomZero ? { margin: 0 } : undefined}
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
          fill="var(--ig-card)"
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

const formatInr = (value: number): string => `₹${Math.round(value).toLocaleString('en-IN')}`;

export const LandingPage: React.FC = () => {
  const { enterSandboxMode, settings, updateSettings } = useAppData();
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'signup'>('login');
  const [busy, setBusy] = useState(false);

  const [taxEnabled, setTaxEnabled] = useState(false);
  const [heroTotal, setHeroTotal] = useState(0);
  const [heroStatus, setHeroStatus] = useState<HeroPillStatus>('draft');
  const [chipPaidVisible, setChipPaidVisible] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const hsRef = useRef<HTMLDivElement>(null);
  const sheetsRef = useRef<HTMLDivElement>(null);
  const winRef = useRef<HTMLDivElement>(null);
  const stepsRef = useRef<HTMLDivElement>(null);
  const pgRef = useRef<HTMLDivElement>(null);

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

  // Hero count-up + status transitions
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const targetTotal = 14000;

    if (reduced) {
      setHeroTotal(targetTotal);
      setHeroStatus('paid');
      setChipPaidVisible(true);
      return;
    }

    let rafId = 0;
    const countTimer = window.setTimeout(() => {
      const t0 = performance.now();
      const step = (now: number) => {
        const k = Math.min(1, (now - t0) / 1200);
        setHeroTotal(targetTotal * (1 - Math.pow(1 - k, 3)));
        if (k < 1) {
          rafId = window.requestAnimationFrame(step);
        }
      };
      rafId = window.requestAnimationFrame(step);
    }, 1500);

    const sentTimer = window.setTimeout(() => {
      setHeroStatus('sent');
    }, 3200);

    const paidTimer = window.setTimeout(() => {
      setHeroStatus('paid');
      setChipPaidVisible(true);
    }, 4800);

    return () => {
      window.clearTimeout(countTimer);
      window.clearTimeout(sentTimer);
      window.clearTimeout(paidTimer);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  // Scroll reveals, parallax, 3D desk tilt, and 4-step progress bar
  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof window === 'undefined') return;

    const reveals = Array.from(root.querySelectorAll<HTMLElement>('.ig-rv'));
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('in');
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.15 }
    );
    reveals.forEach((el, i) => {
      el.style.transitionDelay = `${(i % 3) * 80}ms`;
      io.observe(el);
    });

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      reveals.forEach((el) => el.classList.add('in'));
      const stepEls = Array.from(root.querySelectorAll<HTMLElement>('.ig-st'));
      stepEls.forEach((el) => el.classList.add('on'));
      if (pgRef.current) pgRef.current.style.width = '100%';
      return () => {
        io.disconnect();
      };
    }

    const obEls = Array.from(root.querySelectorAll<HTMLElement>('.ig-ob'));
    const stepEls = Array.from(root.querySelectorAll<HTMLElement>('.ig-st'));
    let scrollRaf = 0;

    const tick = () => {
      scrollRaf = 0;
      const y = window.scrollY;
      if (y < 1200) {
        obEls.forEach((o) => {
          const speed = Number(o.dataset.s || 0);
          o.style.translate = `0 ${-y * speed * 3}px`;
        });
      }

      const winEl = winRef.current;
      if (winEl && winEl.parentElement) {
        const r = winEl.parentElement.getBoundingClientRect();
        const p = Math.max(-1, Math.min(1, (r.top + r.height / 2 - window.innerHeight / 2) / window.innerHeight));
        winEl.style.transform = `rotateX(${6 + p * 8}deg) rotateY(${-9 + p * 6}deg)`;
      }

      const stepsEl = stepsRef.current;
      const pgEl = pgRef.current;
      if (stepsEl && pgEl) {
        const b = stepsEl.getBoundingClientRect();
        const k = Math.max(0, Math.min(1, (window.innerHeight * 0.75 - b.top) / (b.height + 100)));
        pgEl.style.width = `${k * 100}%`;
        stepEls.forEach((el, i) => {
          el.classList.toggle('on', k >= i / 4 + 0.04);
        });
      }
    };

    const onScroll = () => {
      if (!scrollRaf) {
        scrollRaf = window.requestAnimationFrame(tick);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (window.scrollY >= 600) return;
      const x = e.clientX / window.innerWidth - 0.5;
      const y = e.clientY / window.innerHeight - 0.5;
      obEls.forEach((o) => {
        const speed = Number(o.dataset.s || 0);
        o.style.marginLeft = `${x * speed * 160}px`;
        o.style.marginTop = `${y * speed * 160}px`;
      });
    };

    tick();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    return () => {
      io.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pointermove', onPointerMove);
      if (scrollRaf) window.cancelAnimationFrame(scrollRaf);
    };
  }, []);

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const hs = hsRef.current;
    const sheets = sheetsRef.current;
    if (!hs || !sheets) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const r = hs.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    sheets.style.setProperty('--ry', `${-16 + x * 14}deg`);
    sheets.style.setProperty('--rx', `${8 - y * 12}deg`);
  };

  const handleStagePointerLeave = () => {
    const sheets = sheetsRef.current;
    if (!sheets) return;
    sheets.style.removeProperty('--ry');
    sheets.style.removeProperty('--rx');
  };

  const pillClass =
    heroStatus === 'paid' ? 'ig-pill paid' : heroStatus === 'sent' ? 'ig-pill' : 'ig-pill dr';
  const pillLabel = heroStatus === 'paid' ? 'Paid' : heroStatus === 'sent' ? 'Sent' : 'Draft';

  return (
    <div ref={rootRef} className="ig-landing">
      <nav className="ig-nav" aria-label="Main navigation">
        <div className="ig-w">
          <a className="ig-logo" href="#top">
            <img
              src="/assets/aistudio/paper-note_a248144a.png"
              alt="INVO GEN logo"
              className="w-[22px] h-[22px] object-contain shrink-0 dark:invert"
            />
            INVO GEN
          </a>

          <div className="ig-nl">
            <a href="#product">Product</a>
            <a href="#features">Features</a>
            <a href="#how">How it works</a>
          </div>

          <div className="ig-ctl">
            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label="Toggle theme"
              title="Toggle light or dark theme"
            >
              ◐
            </button>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handleOpenWorkspace}
            className="ig-btn ig-p ig-sm"
          >
            {busy ? 'Opening...' : 'Create Your Invoice'}
          </button>
        </div>
      </nav>

      <main id="top">
        <header className="ig-hero">
          <div className="ig-w ig-hg">
            <div>
              <h1>
                Invoices that
                <br />
                <em>fill themselves in.</em>
              </h1>
              <p className="ig-lead">
                Create, send and track invoices in minutes. Made for freelancers.
              </p>
              <div className="ig-cta">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleOpenWorkspace}
                  className="ig-btn ig-p"
                >
                  {busy ? 'Opening...' : 'Create Your Invoice'}
                </button>
                <a className="ig-btn" href="#features">
                  Explore Features
                </a>
              </div>
              <div className="mt-4">
                <button
                  type="button"
                  onClick={() => openAuth('login')}
                  className="text-[13px] font-medium hover:underline"
                  style={{ color: 'var(--ig-mute)' }}
                >
                  Sign in to existing workspace →
                </button>
              </div>
            </div>

            <div
              ref={hsRef}
              className="ig-hs"
              onPointerMove={handleStagePointerMove}
              onPointerLeave={handleStagePointerLeave}
            >
              <div className="ig-ring" aria-hidden="true">
                <span>₹</span>
                <span>$</span>
                <span>€</span>
                <span>£</span>
              </div>

              <div ref={sheetsRef} className="ig-sheets">
                <div className="ig-sh-card ig-s1" />
                <div className="ig-sh-card ig-s2" />
                <div className="ig-sh-card ig-s3">
                  <div className="ig-hd">
                    <div>
                      <small style={{ color: 'var(--ig-mute)' }}>Invoice</small>
                      <b>INV-0044</b>
                    </div>
                    <i className={pillClass}>{pillLabel}</i>
                  </div>

                  <div className="ig-ln" style={{ animationDelay: '.5s' }}>
                    <span>Logo design</span>
                    <b style={{ font: '500 13px var(--ig-b)', fontVariantNumeric: 'tabular-nums' }}>
                      ₹4,000
                    </b>
                  </div>
                  <div className="ig-ln" style={{ animationDelay: '.8s' }}>
                    <span>Video edit</span>
                    <b style={{ font: '500 13px var(--ig-b)', fontVariantNumeric: 'tabular-nums' }}>
                      ₹6,500
                    </b>
                  </div>
                  <div className="ig-ln" style={{ animationDelay: '1.1s' }}>
                    <span>Motion pack</span>
                    <b style={{ font: '500 13px var(--ig-b)', fontVariantNumeric: 'tabular-nums' }}>
                      ₹3,500
                    </b>
                  </div>

                  <div className="ig-tt">
                    <small style={{ color: 'var(--ig-mute)' }}>Total</small>
                    <b>{formatInr(heroTotal)}</b>
                  </div>
                </div>
              </div>

              <div
                className="ig-ob ig-chip ig-c1 ig-card"
                data-s=".1"
                style={{
                  opacity: chipPaidVisible ? 1 : 0,
                  scale: chipPaidVisible ? '1' : '0.9',
                }}
              >
                <small>Payment received</small>
                <b>₹14,000</b>
              </div>

              <div className="ig-ob ig-chip ig-c2 ig-card" data-s=".08">
                <QrCodeGraphic />
                <small>Scan to pay · UPI</small>
              </div>

              <div className="ig-ob ig-chip ig-c3 ig-card" data-s=".05">
                <small>Due in 14 days</small>
              </div>
            </div>
          </div>
        </header>

        <section className="ig-blk" id="product">
          <div className="ig-w ig-show">
            <div className="ig-rv">
              <h2>
                Your whole billing desk, <em>one screen.</em>
              </h2>
              <p className="ig-lead" style={{ marginTop: 16 }}>
                Dashboard, editor and payments in one calm workspace.
              </p>
            </div>

            <div className="ig-stage ig-rv">
              <div ref={winRef} className="ig-win">
                <div className="ig-side-nav">
                  <b className="flex items-center gap-1.5">
                    <img
                      src="/assets/aistudio/paper-note_a248144a.png"
                      alt=""
                      className="w-3.5 h-3.5 object-contain shrink-0 dark:invert"
                    />
                    INVO GEN
                  </b>
                  <span className="on">Overview</span>
                  <span>Invoices</span>
                  <span>Clients</span>
                  <span>Projects</span>
                  <span>Payments</span>
                  <span>Reports</span>
                </div>

                <div className="ig-main">
                  <h4>Overview</h4>
                  <div className="ig-kp">
                    <div>
                      Revenue<b>₹6,000</b>
                    </div>
                    <div>
                      Paid<b>₹4,000</b>
                    </div>
                    <div>
                      Pending<b>₹1,200</b>
                    </div>
                    <div>
                      Overdue<b>₹800</b>
                    </div>
                  </div>
                  <div>
                    <div className="ig-tr">
                      <span>INV-0043</span>
                      <span>Client</span>
                      <span className="tabular-nums">₹2,600</span>
                      <span>
                        <i className="ig-pill">Sent</i>
                      </span>
                    </div>
                    <div className="ig-tr">
                      <span>INV-0042</span>
                      <span>Client</span>
                      <span className="tabular-nums">₹600</span>
                      <span>
                        <i className="ig-pill paid">Paid</i>
                      </span>
                    </div>
                    <div className="ig-tr">
                      <span>INV-0041</span>
                      <span>Client</span>
                      <span className="tabular-nums">₹800</span>
                      <span>
                        <i className="ig-pill od">Overdue</i>
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="ig-card ig-ed">
                <small>New invoice · INV-0044</small>
                <div className="ig-r">
                  <span>Video edit</span>
                  <b style={{ fontSize: 14, display: 'inline' }}>₹2,000</b>
                </div>
                <div className="ig-r">
                  <span>Motion pack</span>
                  <b style={{ fontSize: 14, display: 'inline' }}>₹600</b>
                </div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-end',
                    paddingTop: 10,
                  }}
                >
                  <small>Total</small>
                  <b>₹2,600</b>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="ig-blk" id="features" style={{ paddingTop: 20 }}>
          <div className="ig-w">
            <h2 className="ig-rv" style={{ maxWidth: 560 }}>
              Everything an invoice needs. <em>Nothing it doesn’t.</em>
            </h2>

            <div className="ig-bento">
              <div className="ig-f ig-t ig-rv">
                <div className="ig-vis">
                  <span className="ig-card" style={{ padding: '8px 12px', flex: 1 }}>
                    Video edit · <b style={{ display: 'inline', fontSize: 14 }}>₹2,000</b>
                  </span>
                  <span className="ig-card" style={{ padding: '8px 12px' }}>
                    + Add item
                  </span>
                </div>
                <div>
                  <h3>Simple creation</h3>
                  <p>Add items. The total adds itself.</p>
                </div>
              </div>

              <div className="ig-f ig-t ig-rv">
                <div className="ig-vis">
                  <i className="ig-pill dr">Draft</i>
                  <i className="ig-pill">Sent</i>
                  <i className="ig-pill pend">Pending</i>
                  <i className="ig-pill paid">Paid</i>
                  <i className="ig-pill od">Overdue</i>
                  <i className="ig-pill gh">Ghosted</i>
                </div>
                <div>
                  <h3>Payment status</h3>
                  <p>Know who has paid at a glance.</p>
                </div>
              </div>

              <div className="ig-f ig-rv">
                <div className="ig-vis">
                  <div className="ig-coins">
                    <span>₹</span>
                    <span>$</span>
                    <span>€</span>
                  </div>
                </div>
                <div>
                  <h3>Multi-currency</h3>
                  <p>Bill anyone, anywhere.</p>
                </div>
              </div>

              <div className="ig-f ig-rv">
                <div className="ig-vis">
                  <span style={{ color: 'var(--ig-mute)' }}>GST</span>
                  <button
                    type="button"
                    className="ig-tog"
                    aria-pressed={taxEnabled}
                    aria-label="Toggle tax"
                    onClick={() => setTaxEnabled((prev) => !prev)}
                  />
                  <b style={{ font: '600 18px var(--ig-h)', fontVariantNumeric: 'tabular-nums' }}>
                    {taxEnabled ? '₹3,068' : '₹2,600'}
                  </b>
                </div>
                <div>
                  <h3>Optional tax</h3>
                  <p>Switch GST on only when needed.</p>
                </div>
              </div>

              <div className="ig-f ig-rv">
                <div className="ig-vis">
                  <QrCodeGraphic marginBottomZero />
                </div>
                <div>
                  <h3>UPI QR code</h3>
                  <p>Clients scan and pay.</p>
                </div>
              </div>

              <div className="ig-f ig-t ig-rv">
                <div className="ig-vis">
                  <span className="ig-card" style={{ padding: '8px 12px' }}>
                    Templates
                  </span>
                  <span className="ig-card" style={{ padding: '8px 12px' }}>
                    Clients
                  </span>
                  <span className="ig-card" style={{ padding: '8px 12px' }}>
                    Reports
                  </span>
                </div>
                <div>
                  <h3>Dashboard and management</h3>
                  <p>Invoices, clients and projects in one place.</p>
                </div>
              </div>

              <div className="ig-f ig-t ig-rv">
                <div className="ig-vis">
                  <span className="ig-card" style={{ padding: '8px 12px' }}>
                    UPI · 28 Nov · <b style={{ display: 'inline', fontSize: 14 }}>₹2,000</b>
                  </span>
                </div>
                <div>
                  <h3>Record payments</h3>
                  <p>Log a payment and the balance updates.</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="ig-blk" id="how">
          <div className="ig-w">
            <h2 className="ig-rv">
              Four steps. <em>Done.</em>
            </h2>
            <div ref={stepsRef} className="ig-steps">
              <div ref={pgRef} className="ig-pg" />
              <div className="ig-st ig-rv">
                <div className="ig-n">1</div>
                <h3>Create</h3>
                <p>Pick a client, add items.</p>
              </div>
              <div className="ig-st ig-rv">
                <div className="ig-n">2</div>
                <h3>Customize</h3>
                <p>Preview it live.</p>
              </div>
              <div className="ig-st ig-rv">
                <div className="ig-n">3</div>
                <h3>Send</h3>
                <p>Share it with your client.</p>
              </div>
              <div className="ig-st ig-rv">
                <div className="ig-n">4</div>
                <h3>Get paid</h3>
                <p>Track every payment.</p>
              </div>
            </div>
          </div>
        </section>

        <section className="ig-fin">
          <div className="ig-w">
            <h2 className="ig-rv">
              Start the next one. <em>It takes two minutes.</em>
            </h2>
            <div className="ig-cta ig-rv">
              <button
                type="button"
                disabled={busy}
                onClick={handleOpenWorkspace}
                className="ig-btn ig-p"
              >
                {busy ? 'Opening...' : 'Create Your Invoice'}
              </button>
              <button
                type="button"
                onClick={() => openAuth('login')}
                className="ig-btn"
              >
                Sign In
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="ig-footer">
        <div className="ig-w">
          <a className="ig-logo" href="#top">
            <img
              src="/assets/aistudio/paper-note_a248144a.png"
              alt=""
              className="w-4 h-4 object-contain shrink-0 dark:invert"
            />
            INVO GEN
          </a>

          <div className="ig-fl">
            <a href="#features">Features</a>
            <a href="#how">How it works</a>
            <button
              type="button"
              onClick={() => openAuth('login')}
              className="hover:underline"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={handleOpenWorkspace}
              className="hover:underline"
            >
              Create
            </button>
          </div>

          <span>© 2026 Invo Gen</span>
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
