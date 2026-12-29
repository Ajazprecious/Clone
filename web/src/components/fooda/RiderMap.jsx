import React, { useEffect, useRef, useState } from 'react';

/**
 * Looping 0→1 clock that only runs while the element is on screen
 * (saves battery) and respects "reduce motion".
 */
export function useLoop(ref, duration = 9000) {
  const [t, setT] = useState(0.55);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setT(0.6); return; }
    let raf, start = null, offset = 0, visible = true;
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; }, { threshold: 0.05 });
    io.observe(el);
    let last = 0;
    const tick = (now) => {
      if (start === null) start = now;
      if (!visible) { offset += now - (last || now); }
      last = now;
      const p = (((now - start - offset) % duration) + duration) % duration / duration;
      if (visible) setT(p);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); io.disconnect(); };
  }, [ref, duration]);
  return t;
}

// The trip takes 82% of the loop, then the rider waits at the door.
export const tripProgress = (t) => Math.min(1, t / 0.82);

export const stageFor = (t) =>
  t < 0.1 ? 'Order confirmed' :
  t < 0.26 ? 'Kitchen is preparing your food' :
  t < 0.82 ? 'Rider is on the way' : 'Delivered — enjoy!';

const ROUTE = 'M48 300 L48 220 Q48 196 72 196 L176 196 Q200 196 200 172 L200 110 Q200 86 224 86 L300 86 Q324 86 324 62 L324 52';

/**
 * Stylised street map with a rider following the route.
 * `t` is the loop clock from useLoop (0..1).
 */
export default function RiderMap({ t, dark = false, className = '', showLabels = true }) {
  const pathRef = useRef(null);
  const [pt, setPt] = useState({ x: 48, y: 300, len: 1 });
  const p = tripProgress(t);

  useEffect(() => {
    const path = pathRef.current;
    if (!path) return;
    const L = path.getTotalLength();
    const q = path.getPointAtLength(L * p);
    setPt({ x: q.x, y: q.y, len: L });
  }, [p]);

  const c = dark
    ? { ground: '#0E3B29', block: '#145238', park: '#1C6B48', road: '#0A2F20', roadLine: 'rgba(255,255,255,0.08)', preview: 'rgba(255,255,255,0.25)' }
    : { ground: '#F6F4EE', block: '#ECE8DE', park: '#DDEFD9', road: '#FFFFFF', roadLine: '#EFEBE2', preview: '#CFC8B8' };

  const moving = p > 0 && p < 1;

  return (
    <svg viewBox="0 0 372 340" className={className} role="img" aria-label="Rider delivering food on a map">
      <rect width="372" height="340" fill={c.ground} />
      {/* blocks & parks */}
      {[[64, 98, 116, 76], [220, 108, 92, 72], [64, 214, 120, 70], [220, 214, 140, 70], [328, 108, 60, 72], [-20, 98, 52, 76], [-20, 214, 52, 70], [64, -10, 116, 72], [220, -10, 92, 72], [64, 316, 120, 40], [220, 316, 140, 40]].map(([x, y, w, h], i) => (
        <rect key={`b${i}`} x={x} y={y} width={w} height={h} rx="10" fill={i % 4 === 1 ? c.park : c.block} />
      ))}
      {/* roads */}
      {[86, 196, 300].map(y => <line key={`h${y}`} x1="-10" y1={y} x2="382" y2={y} stroke={c.road} strokeWidth="22" />)}
      {[48, 200, 324].map(x => <line key={`v${x}`} x1={x} y1="-10" x2={x} y2="350" stroke={c.road} strokeWidth="22" />)}
      {[86, 196, 300].map(y => <line key={`hl${y}`} x1="-10" y1={y} x2="382" y2={y} stroke={c.roadLine} strokeWidth="1.5" strokeDasharray="6 8" />)}

      {/* route preview + travelled trail */}
      <path d={ROUTE} fill="none" stroke={c.preview} strokeWidth="4" strokeDasharray="2 9" strokeLinecap="round" />
      <path ref={pathRef} d={ROUTE} fill="none" stroke="none" />
      <path
        d={ROUTE} fill="none" stroke="#F5B700" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round"
        strokeDasharray={pt.len} strokeDashoffset={pt.len * (1 - p)}
      />

      {/* kitchen pin */}
      <g transform="translate(48 300)">
        <circle r="16" fill="#E5383B" stroke="#fff" strokeWidth="3" />
        <path d="M-4.5 -7 v6 a2.6 2.6 0 0 0 5.2 0 v-6 M-1.9 -7 v14 M4.6 -7 c-2.6 2 -2.6 6 0 7 v7" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </g>
      {/* home pin with ping */}
      <g transform="translate(324 40)">
        {p < 1 && <circle r="16" fill="none" stroke={dark ? '#F5B700' : '#0B4D33'} strokeWidth="2" className="fl-ping" />}
        <circle r="16" fill={dark ? '#F5B700' : '#0B4D33'} stroke="#fff" strokeWidth="3" />
        <path d="M-7 1 L0 -6 L7 1 M-5 -0.5 V7 H5 V-0.5" stroke={dark ? '#111' : '#fff'} strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </g>
      {showLabels && (
        <g fontFamily="Inter, system-ui, sans-serif" fontSize="11" fontWeight="700">
          <rect x="70" y="288" width="64" height="24" rx="12" fill="#fff" />
          <text x="102" y="304" textAnchor="middle" fill="#111">Kitchen</text>
          <rect x="250" y="28" width="52" height="24" rx="12" fill="#fff" />
          <text x="276" y="44" textAnchor="middle" fill="#111">You</text>
        </g>
      )}

      {/* rider */}
      <g transform={`translate(${pt.x} ${pt.y})`}>
        <g className={moving ? 'fl-bob' : ''}>
          <ellipse cx="0" cy="24" rx="15" ry="3.5" fill="#000" opacity="0.15" />
          <circle r="22" fill="#fff" />
          <circle r="22" fill="none" stroke="#F5B700" strokeWidth="3" />
          <g transform="translate(-15.5 -16) scale(0.64)">
            <rect x="3" y="11" width="15" height="13" rx="3" fill="#F5B700" stroke="#111" strokeWidth="2" />
            <circle cx="12" cy="36" r="6" fill="none" stroke="#111" strokeWidth="3" />
            <circle cx="38" cy="36" r="6" fill="none" stroke="#111" strokeWidth="3" />
            <path d="M12 36 L19 27 H31 L38 36" fill="none" stroke="#111" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
            <path d="M31 27 L34 21 H38" fill="none" stroke="#111" strokeWidth="2.6" strokeLinecap="round" />
            <path d="M21 26 L25 16" stroke="#E5383B" strokeWidth="5" strokeLinecap="round" />
            <path d="M25 18 L33 21" stroke="#E5383B" strokeWidth="3.4" strokeLinecap="round" />
            <circle cx="26.5" cy="10" r="5.2" fill="#E5383B" />
          </g>
        </g>
      </g>
    </svg>
  );
}
