// The portal's bright travel background (owner 2026-12-08: «بنفس الفكر والأنيميشن… السكرول بالماوس… تتحرك مع السحاب»):
// separate layers — sky, sun glow, far clouds, near clouds, airplane, mountains, sea — drawn in SVG / CSS (no image
// downloads), each moved by its own amount with the scroll and the mouse. Only transforms are animated; one rAF per
// scroll / mouse event writes two CSS variables. prefers-reduced-motion = a still picture; touch screens = scroll only,
// lighter. Always behind the content (fixed, z-index -1, pointer-events none).
import { useEffect, useRef } from "react";

export const PARALLAX_CSS = `
.vxpx{position:fixed;inset:0;z-index:0;overflow:hidden;pointer-events:none;--sy:0;--mx:0;--my:0;
  background:linear-gradient(180deg,#a9d8f5 0%,#cbe9fb 28%,#e9f6fe 55%,#f7fbff 100%)}
.vxpx .l{position:absolute;left:0;right:0;will-change:transform}
.vxpx .sun{top:-18vh;inset-inline-start:-10vw;width:70vw;height:70vh;left:auto;right:auto;
  background:radial-gradient(closest-side,rgba(255,246,214,.95),rgba(255,236,180,.45) 45%,rgba(255,255,255,0) 72%);
  transform:translate3d(calc(var(--mx)*-6px),calc(var(--sy)*-.02px),0)}
.vxpx .cl{top:0;height:62vh;width:200%;display:flex}
.vxpx .cl svg{width:50%;height:100%;flex:none}
.vxpx .far{opacity:.85;transform:translate3d(calc(var(--mx)*-8px),calc(var(--sy)*-.06px + var(--my)*-4px),0)}
.vxpx .far .drift{animation:vxpx-drift 160s linear infinite}
.vxpx .near{top:4vh;opacity:.95;transform:translate3d(calc(var(--mx)*-18px),calc(var(--sy)*-.14px + var(--my)*-8px),0)}
.vxpx .near .drift{animation:vxpx-drift 90s linear infinite}
.vxpx .drift{display:flex;width:100%;height:100%}
@keyframes vxpx-drift{from{transform:translate3d(0,0,0)}to{transform:translate3d(-50%,0,0)}}
.vxpx .plane{top:16vh;left:0;width:100%;height:20vh;transform:translate3d(calc(var(--mx)*-12px),calc(var(--sy)*-.1px),0)}
.vxpx .plane svg{position:absolute;width:clamp(70px,8vw,130px);animation:vxpx-fly 48s linear infinite}
@keyframes vxpx-fly{0%{transform:translate3d(-15vw,9vh,0) rotate(-7deg)}100%{transform:translate3d(115vw,-4vh,0) rotate(-7deg)}}
.vxpx .mnt{bottom:9vh;height:34vh;transform:translate3d(calc(var(--mx)*-10px),calc(var(--sy)*-.05px),0)}
.vxpx .mnt svg,.vxpx .sea svg{width:100%;height:100%}
.vxpx .sea{bottom:0;height:13vh;transform:translate3d(calc(var(--mx)*-4px),calc(var(--sy)*-.02px),0)}
.vxpx .sea .glint{animation:vxpx-glint 7s ease-in-out infinite alternate}
@keyframes vxpx-glint{from{opacity:.35;transform:translateX(-2%)}to{opacity:.8;transform:translateX(2%)}}
.vxpx .veil{inset:0;background:linear-gradient(180deg,rgba(255,255,255,0) 0%,rgba(247,251,255,.15) 50%,rgba(247,251,255,.35) 100%)}
@media (max-width:767px){
  .vxpx .far{transform:translate3d(0,calc(var(--sy)*-.03px),0)}
  .vxpx .near{transform:translate3d(0,calc(var(--sy)*-.07px),0)}
  .vxpx .near .drift{animation-duration:120s}
  .vxpx .mnt{height:22vh;bottom:7vh}.vxpx .sea{height:9vh}
  .vxpx .plane svg{animation-duration:36s}
}
@media (prefers-reduced-motion:reduce){
  .vxpx .l,.vxpx .drift,.vxpx .plane svg,.vxpx .sea .glint{animation:none!important;transform:none!important}
  .vxpx .plane svg{transform:translate3d(62vw,4vh,0) rotate(-7deg)!important}
}`;

/** one soft cloud = overlapping white circles, blurred; `seed` lays out a strip of them */
function CloudStrip({ seed, big }: { seed: number; big?: boolean }) {
  const clouds: { x: number; y: number; s: number }[] = [];
  let r = seed;
  const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  const n = big ? 5 : 8;
  for (let i = 0; i < n; i++) clouds.push({ x: (i + rnd() * 0.6) * (1000 / n), y: (big ? 90 : 70) + rnd() * (big ? 190 : 240), s: (big ? 1.5 : 0.8) + rnd() * 0.7 });
  return (
    <svg viewBox="0 0 1000 400" preserveAspectRatio="none" aria-hidden="true" style={{ overflow: "visible" }}>
      <defs>
        <filter id={`vxpx-b${seed}`} x="-10%" y="-60%" width="120%" height="220%">
          <feGaussianBlur stdDeviation={big ? 6 : 9} />
        </filter>
        <linearGradient id={`vxpx-c${seed}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#e4f1fb" />
        </linearGradient>
      </defs>
      <g filter={`url(#vxpx-b${seed})`} fill={`url(#vxpx-c${seed})`}>
        {clouds.map((c, i) => (
          <g key={i} transform={`translate(${c.x} ${c.y}) scale(${c.s})`}>
            <ellipse cx="0" cy="18" rx="62" ry="20" />
            <circle cx="-26" cy="6" r="24" />
            <circle cx="4" cy="-6" r="32" />
            <circle cx="34" cy="6" r="22" />
          </g>
        ))}
      </g>
    </svg>
  );
}

export function ParallaxBackground() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const fine = window.matchMedia("(pointer: fine)").matches;
    let raf = 0;
    let sy = window.scrollY;
    let mx = 0;
    let my = 0;
    const paint = () => {
      raf = 0;
      el.style.setProperty("--sy", String(Math.round(sy)));
      el.style.setProperty("--mx", mx.toFixed(3));
      el.style.setProperty("--my", my.toFixed(3));
    };
    const ask = () => {
      if (!raf) raf = requestAnimationFrame(paint);
    };
    const onScroll = () => {
      sy = window.scrollY;
      ask();
    };
    const onMove = (e: PointerEvent) => {
      mx = (e.clientX / window.innerWidth - 0.5) * 2;
      my = (e.clientY / window.innerHeight - 0.5) * 2;
      ask();
    };
    paint();
    window.addEventListener("scroll", onScroll, { passive: true });
    if (fine) window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pointermove", onMove);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div ref={ref} className="vxpx" aria-hidden="true" data-parallax>
      <style>{PARALLAX_CSS}</style>
      <div className="l sun" />
      <div className="l cl far">
        <div className="drift">
          <CloudStrip seed={11} />
          <CloudStrip seed={11} />
        </div>
      </div>
      <div className="l plane">
        <svg viewBox="0 0 120 40" fill="none">
          <path d="M2 30 C30 34 60 30 92 22" stroke="rgba(255,255,255,.9)" strokeWidth="1.6" strokeLinecap="round" strokeDasharray="3 4" />
          <g fill="#2a5a7a">
            <path d="M84 20 L116 13 Q120 12 118 15 L90 25 Z" />
            <path d="M98 17 L88 4 L94 4 L106 15 Z" opacity=".9" />
            <path d="M96 22 L92 32 L97 32 L103 20 Z" opacity=".85" />
            <path d="M84 20 L80 14 L84 14 L89 19 Z" />
          </g>
        </svg>
      </div>
      <div className="l cl near">
        <div className="drift">
          <CloudStrip seed={7} big />
          <CloudStrip seed={7} big />
        </div>
      </div>
      <div className="l mnt">
        <svg viewBox="0 0 1440 300" preserveAspectRatio="none">
          <defs>
            <linearGradient id="vxpx-m1" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#9fb9d3" />
              <stop offset="1" stopColor="#d7e6f2" />
            </linearGradient>
            <linearGradient id="vxpx-m2" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#5f84a8" />
              <stop offset=".45" stopColor="#8fb0c9" />
              <stop offset=".8" stopColor="#e9d7b8" />
              <stop offset="1" stopColor="#d6e6f0" />
            </linearGradient>
          </defs>
          <path
            fill="url(#vxpx-m1)"
            opacity=".75"
            d="M0 210 L90 160 L170 190 L260 120 L340 170 L430 110 L520 165 L600 130 L690 180 L780 100 L870 150 L960 120 L1050 175 L1150 115 L1240 160 L1340 125 L1440 170 L1440 300 L0 300Z"
          />
          <path
            fill="url(#vxpx-m2)"
            d="M0 250 L70 215 L140 238 L230 170 L300 205 L380 150 L470 222 L560 190 L650 236 L740 175 L830 214 L920 158 L1010 226 L1100 195 L1190 240 L1280 180 L1360 222 L1440 200 L1440 300 L0 300Z"
          />
        </svg>
      </div>
      <div className="l sea">
        <svg viewBox="0 0 1440 120" preserveAspectRatio="none">
          <defs>
            <linearGradient id="vxpx-s" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#7fd0d8" />
              <stop offset=".5" stopColor="#3aaab8" />
              <stop offset="1" stopColor="#1f8a9a" />
            </linearGradient>
          </defs>
          <rect width="1440" height="120" fill="url(#vxpx-s)" />
          <g className="glint" stroke="#ffffff" strokeLinecap="round" opacity=".6">
            <path d="M120 22h80M420 34h120M760 18h90M1080 40h140M260 60h70M640 70h110M980 78h80M1260 64h90" strokeWidth="2" />
            <path d="M60 92h50M520 100h60M880 96h70M1180 104h60" strokeWidth="1.4" />
          </g>
        </svg>
      </div>
      <div className="l veil" />
    </div>
  );
}
