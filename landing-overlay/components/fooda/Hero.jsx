import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, useScroll, useTransform } from 'framer-motion';
import { ArrowRight, Menu, X, ShieldCheck, Star, Clock3, Check } from 'lucide-react';
import RiderMap, { useLoop, tripProgress, stageFor } from './RiderMap';
import { LOGO, LINKS, STATS, FOODS } from './brand';

const EASE = [0.22, 1, 0.36, 1];

export function Nav() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  const links = [['How it works', '#how'], ['Live tracking', '#tracking'], ['Restaurants', '#restaurants'], ['Partner with us', '#partners']];
  return (
    <header className={`fixed top-0 inset-x-0 z-50 transition-all duration-300 ${scrolled ? 'bg-white/85 backdrop-blur-xl shadow-[0_1px_0_rgba(0,0,0,0.06)]' : 'bg-transparent'}`}>
      <div className="max-w-6xl mx-auto px-5 lg:px-8 h-16 flex items-center justify-between">
        <a href="#top" className="flex items-center" aria-label="Fooda Naija home">
          <img src={LOGO} alt="Fooda Naija" className="h-9 w-auto" />
        </a>
        <nav className="hidden lg:flex items-center gap-8">
          {links.map(([l, h]) => (
            <a key={h} href={h} className="text-[14px] font-medium text-[#3D3A33] hover:text-[#111] transition-colors">{l}</a>
          ))}
        </nav>
        <div className="hidden lg:flex items-center gap-3">
          <a href={LINKS.login} className="text-[14px] font-semibold text-[#111] px-3 py-2">Log in</a>
          <a href={LINKS.order} className="fl-btn-gold h-10 px-5 rounded-full text-[14px] font-semibold inline-flex items-center gap-1.5">
            Order now <ArrowRight className="w-4 h-4" />
          </a>
        </div>
        <button className="lg:hidden w-10 h-10 -mr-2 flex items-center justify-center" onClick={() => setOpen(v => !v)} aria-label="Menu">
          {open ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
        </button>
      </div>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
            className="lg:hidden mx-4 mb-3 rounded-2xl bg-white shadow-xl border border-black/5 p-3"
          >
            {links.map(([l, h]) => (
              <a key={h} href={h} onClick={() => setOpen(false)} className="block px-3 py-3 rounded-xl text-[15px] font-medium text-[#111] active:bg-black/5">{l}</a>
            ))}
            <div className="grid grid-cols-2 gap-2 pt-2">
              <a href={LINKS.login} className="h-11 rounded-xl border border-black/10 text-[14px] font-semibold flex items-center justify-center">Log in</a>
              <a href={LINKS.order} className="fl-btn-gold h-11 rounded-xl text-[14px] font-semibold flex items-center justify-center">Order now</a>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}

function Counter({ value, prefix = '', suffix = '' }) {
  const ref = useRef(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      const start = performance.now();
      const dur = 1300;
      const step = (now) => {
        const k = Math.min(1, (now - start) / dur);
        setN(Math.round(value * (1 - Math.pow(1 - k, 3))));
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    io.observe(el);
    return () => io.disconnect();
  }, [value]);
  return <span ref={ref} className="tabular-nums">{prefix}{n}{suffix}</span>;
}

export default function Hero() {
  const headline = ["Sokoto's", 'favourite', 'meals,'];
  return (
    <section id="top" className="relative overflow-hidden bg-[#FFFBF0] pt-24 lg:pt-28">
      {/* soft brand shapes */}
      <motion.div
        aria-hidden className="absolute -top-32 -right-32 w-[520px] h-[520px] rounded-full bg-[#F5B700]/25 blur-3xl"
        animate={{ scale: [1, 1.08, 1] }} transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut' }}
      />
      <div aria-hidden className="absolute top-1/2 -left-40 w-[380px] h-[380px] rounded-full bg-[#0B4D33]/10 blur-3xl" />

      <div className="relative max-w-6xl mx-auto px-5 lg:px-8 grid lg:grid-cols-[1.05fr_0.95fr] gap-12 lg:gap-6 items-center pb-16 lg:pb-24">
        <div>
          <motion.span
            initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: EASE }}
            className="inline-flex items-center gap-2 h-8 pl-2.5 pr-3.5 rounded-full bg-white shadow-[0_2px_10px_rgba(0,0,0,0.06)] text-[13px] font-semibold text-[#0B4D33]"
          >
            <span className="relative flex w-2.5 h-2.5"><span className="absolute inset-0 rounded-full bg-[#22C55E] fl-live" /><span className="relative w-2.5 h-2.5 rounded-full bg-[#22C55E]" /></span>
            Now delivering across Sokoto
          </motion.span>

          <h1 className="mt-5 text-[42px] leading-[1.04] sm:text-[56px] lg:text-[68px] font-extrabold tracking-[-0.03em] text-[#111]">
            {headline.map((w, i) => (
              <motion.span key={w} className="inline-block mr-[0.22em]" initial={{ opacity: 0, y: 28 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.08 + i * 0.08, ease: EASE }}>{w}</motion.span>
            ))}
            <br />
            <motion.span className="relative inline-block" initial={{ opacity: 0, y: 28 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.34, ease: EASE }}>
              delivered hot.
              <svg viewBox="0 0 300 20" className="absolute left-0 -bottom-2 w-full h-4" preserveAspectRatio="none" aria-hidden>
                <motion.path
                  d="M4 14 C 80 4, 200 4, 296 12" fill="none" stroke="#F5B700" strokeWidth="7" strokeLinecap="round"
                  initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9, delay: 0.75, ease: EASE }}
                />
              </svg>
            </motion.span>
          </h1>

          <motion.p
            initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.45, ease: EASE }}
            className="mt-6 text-[17px] lg:text-[19px] leading-relaxed text-[#55514A] max-w-[520px]"
          >
            Order from the best kitchens in Sokoto and follow every step on the map — from the moment the restaurant accepts to the knock on your door.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.55, ease: EASE }}
            className="mt-8 flex flex-col sm:flex-row gap-3"
          >
            <a href={LINKS.order} className="fl-btn-gold h-[52px] px-7 rounded-2xl text-[16px] font-semibold inline-flex items-center justify-center gap-2 group">
              Order food now <ArrowRight className="w-5 h-5 transition-transform group-hover:translate-x-1" />
            </a>
            <a href={LINKS.googlePlay} target="_blank" rel="noopener noreferrer" className="h-[52px] px-6 rounded-2xl bg-[#111] text-white text-[15px] font-semibold inline-flex items-center justify-center gap-2.5 hover:bg-black transition-colors">
              <PlayIcon /> Get it on Google Play
            </a>
          </motion.div>

          <motion.dl
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.6, delay: 0.7 }}
            className="mt-10 grid grid-cols-2 sm:grid-cols-4 gap-y-5 gap-x-5 max-w-[600px]"
          >
            {STATS.map(s => (
              <div key={s.label}>
                <dt className="sr-only">{s.label}</dt>
                <dd className="text-[24px] lg:text-[26px] font-extrabold text-[#111] tracking-tight leading-none whitespace-nowrap"><Counter {...s} /></dd>
                <p className="text-[13px] text-[#7A756B] mt-1.5">{s.label}</p>
              </div>
            ))}
          </motion.dl>
        </div>

        <PhoneDemo />
      </div>
    </section>
  );
}

function PhoneDemo() {
  const ref = useRef(null);
  const t = useLoop(ref, 10000);
  const p = tripProgress(t);
  const minutes = Math.max(1, Math.round(28 * (1 - p)));
  const delivered = t >= 0.82;
  const stage = stageFor(t);
  const steps = ['Confirmed', 'Preparing', 'On the way', 'Delivered'];
  const stepIdx = t < 0.1 ? 0 : t < 0.26 ? 1 : t < 0.82 ? 2 : 3;

  const { scrollY } = useScroll();
  const floatY = useTransform(scrollY, [0, 600], [0, -40]);

  return (
    <motion.div
      ref={ref}
      initial={{ opacity: 0, y: 40, rotate: 2 }} animate={{ opacity: 1, y: 0, rotate: 0 }} transition={{ duration: 0.9, delay: 0.25, ease: EASE }}
      className="relative mx-auto w-full max-w-[340px] lg:max-w-[360px]"
    >
      {/* floating cards (larger screens) */}
      <motion.div style={{ y: floatY }} className="hidden xl:block absolute -left-56 top-[7%] z-20">
        <div className="fl-float-a flex items-center gap-3 bg-white rounded-2xl p-2.5 pr-4 shadow-[0_18px_40px_rgba(17,17,17,0.14)]">
          <img src={FOODS[0].img} alt="" className="w-12 h-12 rounded-xl object-cover" />
          <div>
            <p className="text-[13px] font-semibold text-[#111]">Jollof rice & chicken</p>
            <p className="text-[12px] text-[#7A756B] flex items-center gap-1"><Star className="w-3 h-3 fill-[#F5B700] text-[#F5B700]" /> De Favourite</p>
          </div>
        </div>
      </motion.div>
      <motion.div style={{ y: floatY }} className="hidden lg:block absolute -right-36 top-[24%] z-20">
        <div className="fl-float-b flex items-center gap-2.5 bg-white rounded-2xl px-3.5 py-3 shadow-[0_18px_40px_rgba(17,17,17,0.14)]">
          <span className="w-9 h-9 rounded-full bg-[#0B4D33] flex items-center justify-center"><ShieldCheck className="w-[18px] h-[18px] text-white" /></span>
          <div>
            <p className="text-[13px] font-semibold text-[#111]">Secure payment</p>
            <p className="text-[12px] text-[#7A756B]">Card, transfer or USSD</p>
          </div>
        </div>
      </motion.div>

      {/* phone */}
      <div className="relative rounded-[46px] bg-[#111] p-[10px] shadow-[0_40px_80px_rgba(17,17,17,0.28)]">
        <div className="absolute left-1/2 -translate-x-1/2 top-[18px] w-24 h-6 rounded-full bg-[#111] z-20" />
        <div className="relative rounded-[37px] overflow-hidden bg-white h-[640px]">
          {/* status bar */}
          <div className="absolute top-0 inset-x-0 z-10 h-11 bg-white flex items-center justify-between px-7 text-[12px] font-semibold text-[#111]">
            <span>9:41</span>
            <span className="flex items-center gap-1"><span className="w-4 h-2.5 rounded-sm border border-[#111] relative"><span className="absolute inset-[1.5px] right-[3px] bg-[#111] rounded-[1px]" /></span></span>
          </div>
          <div className="absolute top-11 inset-x-0 z-10 bg-white px-5 pb-3 flex items-center justify-between">
            <p className="text-[16px] font-semibold text-[#111]">Track order</p>
            <span className="text-[11px] font-semibold text-[#0B4D33] bg-[#0B4D33]/10 rounded-full px-2 py-1">#FN-2048</span>
          </div>
          <RiderMap t={t} className="absolute inset-x-0 top-[88px] w-full h-[330px]" />

          {/* bottom sheet */}
          <div className="absolute inset-x-0 bottom-0 bg-white rounded-t-[26px] shadow-[0_-10px_30px_rgba(0,0,0,0.08)] px-5 pt-3 pb-6">
            <div className="w-10 h-1 rounded-full bg-black/10 mx-auto mb-4" />
            <AnimatePresence mode="wait">
              {delivered ? (
                <motion.div key="done" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="flex items-center gap-3">
                  <span className="w-11 h-11 rounded-full bg-[#F5B700] flex items-center justify-center"><Check className="w-6 h-6 text-[#111]" strokeWidth={3} /></span>
                  <div>
                    <p className="text-[20px] font-bold text-[#111] leading-tight">Delivered</p>
                    <p className="text-[13px] text-[#7A756B]">Enjoy your meal!</p>
                  </div>
                </motion.div>
              ) : (
                <motion.div key="eta" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex items-end justify-between">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[#7A756B]">Arriving in</p>
                    <p className="text-[30px] font-extrabold text-[#111] leading-none mt-1 tabular-nums">{minutes}<span className="text-[15px] font-semibold ml-1">min</span></p>
                  </div>
                  <span className="flex items-center gap-1.5 text-[12px] font-semibold text-[#111] bg-[#F6F4EE] rounded-full px-2.5 py-1.5">
                    <Clock3 className="w-3.5 h-3.5" /> 30–45 min
                  </span>
                </motion.div>
              )}
            </AnimatePresence>

            {/* progress steps */}
            <div className="mt-5 grid grid-cols-4 gap-1.5">
              {steps.map((s, i) => (
                <div key={s} className="h-1.5 rounded-full bg-[#EFEBE2] overflow-hidden">
                  <motion.div className="h-full bg-[#F5B700]" animate={{ width: i <= stepIdx ? '100%' : '0%' }} transition={{ duration: 0.5, ease: EASE }} />
                </div>
              ))}
            </div>
            <p className="mt-3 text-[13px] font-medium text-[#111] flex items-center gap-2">
              {!delivered && <span className="w-2 h-2 rounded-full bg-[#22C55E] fl-live" />}
              {stage}
            </p>

            <div className="mt-4 flex items-center gap-3 rounded-2xl bg-[#FFFBF0] p-3">
              <span className="w-10 h-10 rounded-full bg-[#E5383B] text-white text-[14px] font-bold flex items-center justify-center">MA</span>
              <div className="flex-1 min-w-0">
                <p className="text-[14px] font-semibold text-[#111]">Musa A.</p>
                <p className="text-[12px] text-[#7A756B]">Your Fooda rider</p>
              </div>
              <span className="w-9 h-9 rounded-full bg-[#F5B700] flex items-center justify-center">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="#111" aria-hidden><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1l-2.3 2.2Z" /></svg>
              </span>
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

export function PlayIcon({ className = 'w-5 h-5' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path fill="#34A853" d="M3.6 2.3 13.8 12 3.6 21.7c-.4-.2-.6-.7-.6-1.2V3.5c0-.5.2-1 .6-1.2Z" />
      <path fill="#FBBC04" d="m17.1 8.8-3.3 3.2 3.3 3.2 3.8-2.2c.9-.5.9-1.6 0-2.1l-3.8-2.1Z" />
      <path fill="#4285F4" d="M3.6 2.3c.3-.2.8-.2 1.2 0l12.3 6.5-3.3 3.2L3.6 2.3Z" />
      <path fill="#EA4335" d="M13.8 12l3.3 3.2-12.3 6.5c-.4.2-.9.2-1.2 0L13.8 12Z" />
    </svg>
  );
}
