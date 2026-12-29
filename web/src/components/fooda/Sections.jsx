import React, { useEffect, useRef, useState } from 'react';
import { motion, useScroll, useTransform } from 'framer-motion';
import {
  ArrowRight, Search, CreditCard, MapPin, Store, Bike, BarChart3, Wallet, Bell, Navigation, Mail, Phone,
  Facebook, Instagram, Check,
} from 'lucide-react';
import RiderMap, { useLoop, tripProgress, stageFor } from './RiderMap';
import { PlayIcon } from './Hero';
import { request } from '@/api/client';
import { LOGO, LINKS, FOODS, CITIES } from './brand';

const EASE = [0.22, 1, 0.36, 1];
const reveal = (delay = 0) => ({
  initial: { opacity: 0, y: 28 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: '-60px' },
  transition: { duration: 0.65, delay, ease: EASE },
});

function Eyebrow({ children, tone = 'gold' }) {
  const cls = tone === 'green' ? 'bg-[#0B4D33]/10 text-[#0B4D33]' : tone === 'light' ? 'bg-white/15 text-white' : 'bg-[#F5B700]/20 text-[#7A5B00]';
  return <span className={`inline-flex items-center h-7 px-3 rounded-full text-[12px] font-bold uppercase tracking-[0.08em] ${cls}`}>{children}</span>;
}

/* ---------------- Food marquee ---------------- */
export function FoodMarquee() {
  const row = [...FOODS, ...FOODS];
  return (
    <section aria-label="Popular foods" className="bg-white py-10 border-y border-black/5 overflow-hidden">
      <div className="fl-marquee flex gap-4 w-max">
        {row.map((f, i) => (
          <a key={i} href={LINKS.order} className="group flex items-center gap-3 rounded-full bg-[#FFFBF0] pl-1.5 pr-5 py-1.5 border border-black/5 hover:border-[#F5B700] transition-colors">
            <img src={f.img} alt="" loading="lazy" className="w-12 h-12 rounded-full object-cover transition-transform duration-300 group-hover:rotate-12" />
            <span className="text-[15px] font-semibold text-[#111] whitespace-nowrap">{f.name}</span>
          </a>
        ))}
      </div>
    </section>
  );
}

/* ---------------- How it works ---------------- */
export function HowItWorks() {
  const ref = useRef(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 80%', 'end 60%'] });
  const line = useTransform(scrollYProgress, [0, 1], [0, 1]);
  const steps = [
    { icon: Search, title: 'Pick a kitchen', text: 'Browse Sokoto restaurants and home kitchens, from jollof and swallow to cakes and grills.' },
    { icon: CreditCard, title: 'Pay securely', text: 'Check out in seconds with card, bank transfer or USSD. Your order goes straight to the kitchen.' },
    { icon: Bike, title: 'Track it to your door', text: 'The moment the restaurant accepts, your rider appears on the map with a live arrival time.' },
  ];
  return (
    <section id="how" ref={ref} className="bg-white py-20 lg:py-28 scroll-mt-16">
      <div className="max-w-6xl mx-auto px-5 lg:px-8">
        <motion.div {...reveal()} className="max-w-xl">
          <Eyebrow>How it works</Eyebrow>
          <h2 className="mt-4 text-[34px] lg:text-[46px] font-extrabold tracking-[-0.025em] leading-[1.08] text-[#111]">Hungry to happy in three taps.</h2>
        </motion.div>

        <div className="relative mt-14 grid md:grid-cols-3 gap-6 md:gap-8">
          {/* connector line that draws as you scroll */}
          <svg className="hidden md:block absolute top-8 left-[8%] right-[8%] w-[84%] h-2" viewBox="0 0 100 2" preserveAspectRatio="none" aria-hidden>
            <line x1="0" y1="1" x2="100" y2="1" stroke="#EFEBE2" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeDasharray="4 6" />
            <motion.line x1="0" y1="1" x2="100" y2="1" stroke="#F5B700" strokeWidth="3" vectorEffect="non-scaling-stroke" style={{ pathLength: line }} />
          </svg>
          {steps.map((s, i) => (
            <motion.div key={s.title} {...reveal(i * 0.12)} className="relative">
              <motion.div
                whileHover={{ rotate: -6, scale: 1.05 }}
                className={`relative z-10 w-16 h-16 rounded-2xl flex items-center justify-center shadow-[0_10px_24px_rgba(17,17,17,0.10)] ${i === 0 ? 'bg-[#F5B700]' : i === 1 ? 'bg-[#E5383B]' : 'bg-[#0B4D33]'}`}
              >
                <s.icon className={`w-7 h-7 ${i === 0 ? 'text-[#111]' : 'text-white'}`} />
                <span className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-[#111] text-white text-[12px] font-bold flex items-center justify-center">{i + 1}</span>
              </motion.div>
              <h3 className="mt-6 text-[20px] font-bold text-[#111]">{s.title}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-[#55514A]">{s.text}</p>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------------- Live tracking feature ---------------- */
export function Tracking() {
  const ref = useRef(null);
  const t = useLoop(ref, 11000);
  const p = tripProgress(t);
  const mins = Math.max(1, Math.round(28 * (1 - p)));
  const items = [
    { icon: Navigation, title: 'Rider on the map', text: 'Watch your rider move from the kitchen to your door.' },
    { icon: Bell, title: 'Every step, as it happens', text: 'Accepted, preparing, picked up, on the way — no guessing.' },
    { icon: MapPin, title: 'Your address, pinned', text: 'Your delivery spot is on the map so the rider finds you first time.' },
  ];
  return (
    <section id="tracking" className="relative bg-[#0B4D33] text-white py-20 lg:py-28 overflow-hidden scroll-mt-16">
      <div aria-hidden className="absolute -right-40 -bottom-40 w-[520px] h-[520px] rounded-full bg-[#F5B700]/15 blur-3xl" />
      <div className="relative max-w-6xl mx-auto px-5 lg:px-8 grid lg:grid-cols-2 gap-12 lg:gap-16 items-center">
        <div>
          <motion.div {...reveal()}>
            <Eyebrow tone="light">Live tracking</Eyebrow>
            <h2 className="mt-4 text-[34px] lg:text-[46px] font-extrabold tracking-[-0.025em] leading-[1.08]">See your food coming.</h2>
            <p className="mt-4 text-[17px] leading-relaxed text-white/75 max-w-md">
              No more "where is my food?" calls. From the moment your order is accepted, Fooda shows your rider on a map with the time they'll arrive.
            </p>
          </motion.div>
          <div className="mt-8 space-y-5">
            {items.map((it, i) => (
              <motion.div key={it.title} {...reveal(0.1 + i * 0.1)} className="flex gap-4">
                <span className="w-11 h-11 rounded-xl bg-white/10 flex items-center justify-center flex-shrink-0"><it.icon className="w-5 h-5 text-[#F5B700]" /></span>
                <div>
                  <p className="text-[16px] font-semibold">{it.title}</p>
                  <p className="text-[14px] text-white/65 mt-0.5">{it.text}</p>
                </div>
              </motion.div>
            ))}
          </div>
        </div>

        <motion.div ref={ref} {...reveal(0.15)} className="relative">
          <div className="rounded-[28px] overflow-hidden ring-1 ring-white/10 shadow-[0_30px_60px_rgba(0,0,0,0.35)]">
            <RiderMap t={t} dark className="w-full h-auto block" />
          </div>
          <div className="absolute left-4 top-4">
            <div className="bg-white text-[#111] rounded-2xl px-4 py-3 shadow-xl">
              {p >= 1 ? (
                <p className="text-[18px] font-bold flex items-center gap-2"><Check className="w-5 h-5 text-[#0B4D33]" strokeWidth={3} /> Delivered</p>
              ) : (
                <>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#7A756B]">Arriving in</p>
                  <p className="text-[26px] font-extrabold leading-none mt-0.5 tabular-nums">{mins}<span className="text-[14px] font-semibold ml-1">min</span></p>
                </>
              )}
            </div>
          </div>
          <div className="absolute right-4 bottom-4 max-w-[62%]">
            <div className="bg-white text-[#111] rounded-full px-3.5 py-2 text-[13px] font-semibold shadow-xl flex items-center gap-2">
              {p < 1 && <span className="w-2 h-2 rounded-full bg-[#22C55E] fl-live flex-shrink-0" />}
              <span className="truncate">{stageFor(t)}</span>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}

/* ---------------- Restaurants ---------------- */
export function Restaurants() {
  const [restaurants, setRestaurants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let active = true;
    request('/api/public/restaurants')
      .then((rows) => {
        if (active) setRestaurants(rows);
      })
      .catch((error) => {
        console.error('Unable to load landing page restaurants', error);
        if (active) setLoadError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <section id="restaurants" className="bg-[#FFFBF0] py-20 lg:py-28 scroll-mt-16">
      <div className="max-w-6xl mx-auto px-5 lg:px-8">
        <motion.div {...reveal()} className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
          <div>
            <Eyebrow>Kitchens on Fooda</Eyebrow>
            <h2 className="mt-4 text-[34px] lg:text-[46px] font-extrabold tracking-[-0.025em] leading-[1.08] text-[#111]">Sokoto's favourite kitchens.</h2>
          </div>
          <a href={LINKS.order} className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-[#111] group">
            See menus <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
          </a>
        </motion.div>

        {loading ? (
          <div className="mt-10 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4" aria-label="Loading restaurants">
            {[...Array(5)].map((_, i) => (
              <div key={i} className="aspect-[0.72] rounded-2xl bg-white/70 animate-pulse" />
            ))}
          </div>
        ) : loadError ? (
          <p className="mt-10 text-sm text-[#7A756B]" role="status">
            Restaurants are temporarily unavailable. Please try again later.
          </p>
        ) : restaurants.length === 0 ? (
          <p className="mt-10 text-sm text-[#7A756B]" role="status">
            No restaurants are available right now.
          </p>
        ) : (
          <div className="mt-10 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
          {restaurants.map((r, i) => (
            <motion.a
              key={r.id} href={LINKS.order}
              {...reveal((i % 5) * 0.06)}
              whileHover={{ y: -6 }}
              className="group bg-white rounded-2xl overflow-hidden border border-black/5 hover:shadow-[0_18px_40px_rgba(17,17,17,0.10)] transition-shadow"
            >
              <div className="aspect-square bg-white overflow-hidden border-b border-black/5 flex items-center justify-center p-6">
                {r.logo_url ? (
                  <img
                    src={r.logo_url}
                    alt={`${r.name} logo`}
                    loading="lazy"
                    className="max-w-full max-h-full object-contain transition-transform duration-500 group-hover:scale-105"
                    onError={(event) => {
                      event.currentTarget.style.display = 'none';
                      event.currentTarget.nextElementSibling?.classList.remove('hidden');
                    }}
                  />
                ) : null}
                <div className={`w-full h-full items-center justify-center rounded-full bg-[#FFFBF0] text-[#7A5B00] ${r.logo_url ? 'hidden' : 'flex'}`} aria-hidden="true">
                  <Store className="w-10 h-10" />
                </div>
              </div>
              <div className="p-3">
                <p className="text-[14px] font-semibold text-[#111] leading-snug line-clamp-2">{r.name}</p>
                {r.cuisine_types?.length > 0 && (
                  <p className="text-[12px] text-[#7A756B] mt-0.5 line-clamp-1">{r.cuisine_types.slice(0, 2).join(' · ')}</p>
                )}
              </div>
            </motion.a>
          ))}
          </div>
        )}
      </div>
    </section>
  );
}

/* ---------------- Partner ---------------- */
export function Partner() {
  const perks = [
    { icon: Store, title: 'Orders straight to your dashboard', text: 'Accept, prepare and mark ready from your phone or tablet.' },
    { icon: Bike, title: 'We handle delivery', text: 'Fooda riders pick up and deliver, with live tracking for your customers.' },
    { icon: Wallet, title: 'Paid for every order', text: 'Payments are collected online, so there is no chasing cash.' },
    { icon: BarChart3, title: 'See what sells', text: 'Simple sales and order insights to help you grow.' },
  ];
  return (
    <section id="partners" className="bg-white py-20 lg:py-28 scroll-mt-16">
      <div className="max-w-6xl mx-auto px-5 lg:px-8">
        <div className="relative rounded-[32px] bg-[#111] text-white overflow-hidden px-6 py-12 sm:px-12 lg:px-16 lg:py-16">
          <motion.div aria-hidden className="absolute -bottom-44 -left-36 w-72 h-72 rounded-full bg-[#F5B700]/90" animate={{ scale: [1, 1.06, 1] }} transition={{ duration: 7, repeat: Infinity, ease: 'easeInOut' }} />
          <div aria-hidden className="absolute -top-20 -right-20 w-48 h-48 rounded-full bg-[#E5383B]/70 blur-2xl" />
          <div className="relative grid lg:grid-cols-[1fr_1.1fr] gap-10 lg:gap-14 items-center">
            <motion.div {...reveal()}>
              <Eyebrow tone="light">For restaurants</Eyebrow>
              <h2 className="mt-4 text-[32px] lg:text-[44px] font-extrabold tracking-[-0.025em] leading-[1.08]">Bring your kitchen to more of Sokoto.</h2>
              <p className="mt-4 text-[16px] text-white/70 leading-relaxed max-w-md">Join the 10 kitchens already serving customers on Fooda. Sign up in minutes and we'll help get your menu live.</p>
              <div className="mt-8 flex flex-col sm:flex-row gap-3">
                <a href={LINKS.partnerSignup} className="fl-btn-gold h-12 px-6 rounded-2xl text-[15px] font-semibold inline-flex items-center justify-center gap-2">Become a partner <ArrowRight className="w-4 h-4" /></a>
                <a href={LINKS.partnerDashboard} className="h-12 px-6 rounded-2xl bg-white/10 hover:bg-white/15 text-[15px] font-semibold inline-flex items-center justify-center transition-colors">Partner log in</a>
              </div>
            </motion.div>
            <div className="grid sm:grid-cols-2 gap-3">
              {perks.map((pk, i) => (
                <motion.div key={pk.title} {...reveal(0.08 * i)} className="rounded-2xl bg-[#1E1E1E] ring-1 ring-white/10 p-5">
                  <pk.icon className="w-6 h-6 text-[#F5B700]" />
                  <p className="mt-3 text-[15px] font-semibold">{pk.title}</p>
                  <p className="mt-1 text-[13px] text-white/60 leading-relaxed">{pk.text}</p>
                </motion.div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------------- Cities ---------------- */
export function Cities() {
  return (
    <section className="bg-white pb-20 lg:pb-28">
      <div className="max-w-6xl mx-auto px-5 lg:px-8 text-center">
        <motion.div {...reveal()}>
          <Eyebrow tone="green">Where we deliver</Eyebrow>
          <h2 className="mt-4 text-[30px] lg:text-[40px] font-extrabold tracking-[-0.025em] text-[#111]">Proudly starting in Sokoto.</h2>
          <p className="mt-3 text-[16px] text-[#55514A]">More cities are on the way.</p>
        </motion.div>
        <div className="mt-8 flex flex-wrap justify-center gap-2.5">
          {CITIES.map((c, i) => (
            <motion.span
              key={c.name} {...reveal(i * 0.05)}
              className={`inline-flex items-center gap-2 h-11 px-4 rounded-full text-[14px] font-semibold ${c.live ? 'bg-[#0B4D33] text-white shadow-[0_10px_24px_rgba(11,77,51,0.25)]' : 'bg-[#F6F4EE] text-[#7A756B]'}`}
            >
              {c.live ? (
                <span className="relative flex w-2.5 h-2.5"><span className="absolute inset-0 rounded-full bg-[#F5B700] fl-live" /><span className="relative w-2.5 h-2.5 rounded-full bg-[#F5B700]" /></span>
              ) : <MapPin className="w-4 h-4" />}
              {c.name}
              <span className={`text-[12px] font-medium ${c.live ? 'text-[#F5B700]' : 'text-[#A8A296]'}`}>{c.live ? 'Live now' : 'Soon'}</span>
            </motion.span>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------------- App band ---------------- */
export function AppBand() {
  return (
    <section className="bg-white pb-20 lg:pb-28">
      <div className="max-w-6xl mx-auto px-5 lg:px-8">
        <motion.div {...reveal()} className="relative rounded-[32px] bg-[#F5B700] overflow-hidden px-6 py-12 sm:px-12 lg:px-16">
          <svg aria-hidden className="absolute inset-0 w-full h-full opacity-[0.12]" preserveAspectRatio="none" viewBox="0 0 800 300">
            <path d="M-20 240 Q 200 160 400 220 T 820 170" fill="none" stroke="#111" strokeWidth="26" />
            <path d="M-20 240 Q 200 160 400 220 T 820 170" fill="none" stroke="#fff" strokeWidth="2" strokeDasharray="14 14" className="fl-road" />
          </svg>
          <div className="relative grid md:grid-cols-[1fr_auto] gap-8 items-center">
            <div>
              <h2 className="text-[30px] lg:text-[42px] font-extrabold tracking-[-0.025em] leading-[1.08] text-[#111]">Your next meal is a tap away.</h2>
              <p className="mt-3 text-[16px] text-[#3D3A33] max-w-lg">Get the Fooda Naija app on Android, or order straight from your browser — no download needed.</p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <a href={LINKS.googlePlay} target="_blank" rel="noopener noreferrer" className="h-[52px] px-6 rounded-2xl bg-[#111] text-white text-[15px] font-semibold inline-flex items-center justify-center gap-2.5 hover:bg-black transition-colors">
                <PlayIcon /> Google Play
              </a>
              <a href={LINKS.order} className="h-[52px] px-6 rounded-2xl bg-white text-[#111] text-[15px] font-semibold inline-flex items-center justify-center gap-2 hover:bg-white/90 transition-colors">
                Order on the web <ArrowRight className="w-4 h-4" />
              </a>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}

/* ---------------- Footer ---------------- */
export function Footer() {
  const cols = [
    ['Order', [['Order food', LINKS.order], ['Log in', LINKS.login], ['Android app', LINKS.googlePlay]]],
    ['Partners', [['Become a partner', LINKS.partnerSignup], ['Partner log in', LINKS.partnerDashboard]]],
    ['Contact', [['foodanaija@gmail.com', LINKS.email], ['0707 870 0001', LINKS.phone], ['Sokoto, Nigeria', null]]],
  ];
  const socials = [[Facebook, LINKS.facebook, 'Facebook'], [Instagram, LINKS.instagram, 'Instagram'], [TikTok, LINKS.tiktok, 'TikTok']];
  return (
    <footer className="bg-[#111] text-white pt-16 pb-10">
      <div className="max-w-6xl mx-auto px-5 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-[1.4fr_2fr]">
          <div>
            <div className="inline-flex bg-white rounded-2xl px-3 py-2"><img src={LOGO} alt="Fooda Naija" className="h-9 w-auto" /></div>
            <p className="mt-4 text-[15px] text-white/60 max-w-xs leading-relaxed">Sokoto's favourite meals, delivered hot — and tracked all the way to your door.</p>
            <div className="mt-5 flex gap-2.5">
              {socials.map(([Icon, href, label]) => (
                <a key={label} href={href} target="_blank" rel="noopener noreferrer" aria-label={label} className="w-10 h-10 rounded-full bg-white/10 hover:bg-[#F5B700] hover:text-[#111] flex items-center justify-center transition-colors">
                  <Icon className="w-[18px] h-[18px]" />
                </a>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-8">
            {cols.map(([title, links]) => (
              <div key={title}>
                <p className="text-[13px] font-semibold uppercase tracking-[0.08em] text-white/40">{title}</p>
                <ul className="mt-4 space-y-2.5">
                  {links.map(([label, href]) => (
                    <li key={label}>
                      {href ? (
                        <a href={href} {...(href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className="text-[14px] text-white/75 hover:text-[#F5B700] transition-colors flex items-center gap-2">
                          {label === 'foodanaija@gmail.com' && <Mail className="w-4 h-4" />}
                          {label === '0707 870 0001' && <Phone className="w-4 h-4" />}
                          {label}
                        </a>
                      ) : <span className="text-[14px] text-white/50 flex items-center gap-2"><MapPin className="w-4 h-4" />{label}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
        <div className="mt-12 pt-6 border-t border-white/10 flex flex-col sm:flex-row gap-3 justify-between text-[13px] text-white/40">
          <p>© {new Date().getFullYear()} Fooda Naija. All rights reserved.</p>
          <p>Proudly sponsored by <span className="text-[#F5B700] font-semibold">Htech Hub Sokoto</span></p>
        </div>
      </div>
    </footer>
  );
}

function TikTok({ className }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d="M16.6 5.8A4.3 4.3 0 0 1 15.5 3h-3.1v12.4a2.6 2.6 0 1 1-2.6-2.6c.3 0 .5 0 .8.1V9.7a5.8 5.8 0 1 0 4.9 5.7V9.1a7.4 7.4 0 0 0 4.3 1.4V7.4a4.3 4.3 0 0 1-3.2-1.6Z" />
    </svg>
  );
}
