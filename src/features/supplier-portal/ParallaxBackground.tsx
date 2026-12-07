// The portal's bright travel background (owner 2026-12-08: «بنفس الفكر والأنيميشن… السكرول بالماوس… تتحرك مع السحاب»;
// pictures = the owner's ImagineArt set, keyed to transparent layers in `public/brand/supplier-portal`): sky, sun glow,
// far clouds, near clouds, airplane, mountains, sea — each moved by its own amount with the scroll and the mouse.
// Clouds drift in a seamless loop (background-position over one tile), the plane flies along a line; scroll / mouse
// = one rAF writing three CSS variables, transforms only. prefers-reduced-motion = a still picture; touch screens =
// scroll only, lighter. Always behind the content (fixed, pointer-events none).
import { useEffect, useRef } from "react";

const A = "/brand/supplier-portal";

export const PARALLAX_CSS = `
.vxpx{position:fixed;inset:0;z-index:0;overflow:hidden;pointer-events:none;--sy:0;--mx:0;--my:0;background:#cfe8f8}
.vxpx .l{position:absolute;will-change:transform}
.vxpx .sky{inset:-4vh -3vw;background:url(${A}/sky.webp) center top/cover no-repeat;
  transform:translate3d(calc(var(--mx)*-4px),calc(var(--sy)*-.015px),0)}
.vxpx .sun{top:-30vh;inset-inline-end:-6vw;width:min(70vw,900px);aspect-ratio:7/4;background:url(${A}/sun.webp) center/contain no-repeat;
  mix-blend-mode:screen;opacity:.85;transform:translate3d(calc(var(--mx)*-10px),calc(var(--sy)*-.03px + var(--my)*-6px),0)}
.vxpx .far{left:-5vw;right:-5vw;background:url(${A}/clouds-far.webp) 0 0/auto 100% repeat-x}
/* one tile = 2708×94 (the streak + open sky) → width 28.8 × the strip's height: the loop moves exactly one tile */
.vxpx .far.f1{top:10vh;height:8vh;opacity:.92;animation:vxpx-f1 150s linear infinite;
  transform:translate3d(calc(var(--mx)*-8px),calc(var(--sy)*-.06px + var(--my)*-4px),0)}
.vxpx .far.f2{top:26vh;height:5vh;opacity:.45;background-position-x:-60vh;animation:vxpx-f2 220s linear infinite reverse;
  transform:translate3d(calc(var(--mx)*-5px),calc(var(--sy)*-.04px + var(--my)*-3px),0)}
@keyframes vxpx-f1{from{background-position-x:0}to{background-position-x:-230.4vh}}
@keyframes vxpx-f2{from{background-position-x:-60vh}to{background-position-x:-204vh}}
/* the cumulus bank is one picture (not tileable): it sways slowly instead of looping */
.vxpx .near{left:-14vw;right:-14vw;bottom:20vh;height:42vh;opacity:.95;
  transform:translate3d(calc(var(--mx)*-16px),calc(var(--sy)*-.12px + var(--my)*-8px),0)}
.vxpx .near i{position:absolute;inset:0;background:url(${A}/clouds-near.webp) center bottom/100% 100% no-repeat;
  animation:vxpx-sway 70s ease-in-out infinite alternate}
@keyframes vxpx-sway{from{transform:translate3d(-6vw,0,0)}to{transform:translate3d(6vw,0,0)}}
.vxpx .plane{top:12vh;left:0;width:100%;height:24vh;transform:translate3d(calc(var(--mx)*-12px),calc(var(--sy)*-.1px),0)}
.vxpx .plane img{position:absolute;top:0;left:0;width:clamp(90px,11vw,190px);animation:vxpx-fly 46s linear infinite;
  filter:drop-shadow(0 6px 10px rgba(15,42,61,.18))}
@keyframes vxpx-fly{0%{transform:translate3d(-20vw,14vh,0) rotate(-6deg)}100%{transform:translate3d(118vw,-2vh,0) rotate(-6deg)}}
.vxpx .mnt{left:-4vw;right:-4vw;bottom:4vh;height:min(calc(108vw * .19),34vh);background:url(${A}/mountains.webp) center bottom/100% 100% no-repeat;
  transform:translate3d(calc(var(--mx)*-10px),calc(var(--sy)*-.05px),0)}
.vxpx .sea{left:-3vw;right:-3vw;bottom:-2vh;height:17vh;background:url(${A}/sea.webp) center 82%/cover no-repeat;
  -webkit-mask-image:linear-gradient(to bottom,transparent 0,#000 22%);mask-image:linear-gradient(to bottom,transparent 0,#000 22%);
  transform:translate3d(calc(var(--mx)*-4px),calc(var(--sy)*-.02px),0)}
.vxpx .veil{inset:0;background:linear-gradient(180deg,rgba(255,255,255,0) 0%,rgba(247,251,255,.10) 45%,rgba(247,251,255,.28) 100%)}
@media (max-width:767px){
  .vxpx .sky{background-image:url(${A}/sky-mobile.webp)}
  .vxpx .far.f1{transform:translate3d(0,calc(var(--sy)*-.03px),0)}.vxpx .far.f2{display:none}
  .vxpx .near{height:24vh;bottom:14vh;left:-40vw;right:-40vw;transform:translate3d(0,calc(var(--sy)*-.06px),0)}
  .vxpx .mnt{height:15vh;bottom:4vh;background-size:auto 100%;transform:translate3d(0,calc(var(--sy)*-.03px),0)}
  .vxpx .sea{height:11vh}
  .vxpx .sun{width:120vw;top:-22vh}
  .vxpx .plane img{animation-duration:34s}
}
@media (prefers-reduced-motion:reduce){
  .vxpx .l,.vxpx .l i,.vxpx .plane img{animation:none!important;transform:none!important}
  .vxpx .plane img{left:58vw;top:6vh}
}`;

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
      <div className="l sky" />
      <div className="l sun" />
      <div className="l far f2" />
      <div className="l far f1" />
      <div className="l plane">
        <img src={`${A}/airplane.webp`} alt="" decoding="async" />
      </div>
      <div className="l near">
        <i />
      </div>
      <div className="l mnt" />
      <div className="l sea" />
      <div className="l veil" />
    </div>
  );
}
