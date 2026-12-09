"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";

type Photo = { url: string; alt: string; slug: string; name: string };

const INTERVAL_MS = 4500;

const REDUCE = "(prefers-reduced-motion: reduce)";
function subscribeReduced(cb: () => void) {
  const m = window.matchMedia(REDUCE);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
}

/**
 * Auto-rotating photo carousel: the current room is large and centred, its neighbours peek in at
 * the sides. Pauses on hover, keyboard focus and touch; swipe or use the arrows and thumbnails.
 * Visitors who prefer reduced motion still get autoplay, but without the slide and zoom.
 */
export function RoomCarousel({ photos }: { photos: Photo[] }) {
  const n = photos.length;
  const [active, setActive] = useState(0);
  const [hovering, setHovering] = useState(false);
  const [stopped, setStopped] = useState(false);
  const reduced = useSyncExternalStore(subscribeReduced, () => window.matchMedia(REDUCE).matches, () => false);
  const touchX = useRef<number | null>(null);
  const thumbs = useRef<HTMLUListElement>(null);

  const go = useCallback((d: number) => setActive((i) => (i + d + n) % n), [n]);
  // Rotates for everyone (with a pause button). With reduced motion the photos change without
  // sliding or zooming.
  const playing = !hovering && !stopped && n > 1;

  useEffect(() => {
    if (!playing) return;
    const t = window.setTimeout(() => go(1), INTERVAL_MS);
    return () => window.clearTimeout(t);
  }, [playing, active, go]);

  // keep the current thumbnail in view without moving the page
  useEffect(() => {
    const list = thumbs.current;
    const el = list?.children[active] as HTMLElement | undefined;
    if (list && el) list.scrollTo({ left: el.offsetLeft - list.clientWidth / 2 + el.clientWidth / 2, behavior: "smooth" });
  }, [active]);

  if (!n) return null;
  const current = photos[active];

  return (
    <div
      className="[--gap:12px] [--w:86%] md:[--gap:20px] md:[--w:68%]"
      role="region"
      aria-roledescription="carousel"
      aria-label="Room photos"
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
      onFocusCapture={() => setHovering(true)}
      onBlurCapture={() => setHovering(false)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") go(-1);
        if (e.key === "ArrowRight") go(1);
      }}
    >
      <div
        className="relative overflow-hidden"
        onTouchStart={(e) => {
          touchX.current = e.touches[0].clientX;
          setHovering(true);
        }}
        onTouchEnd={(e) => {
          const start = touchX.current;
          touchX.current = null;
          setHovering(false);
          if (start == null) return;
          const dx = e.changedTouches[0].clientX - start;
          if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
        }}
      >
        <ul
          className="flex gap-[var(--gap)] transition-transform duration-700 ease-[cubic-bezier(0.2,0.7,0.2,1)] motion-reduce:transition-none"
          style={{ transform: `translate3d(calc((100% - var(--w)) / 2 - ${active} * (var(--w) + var(--gap))), 0, 0)` }}
        >
          {photos.map((p, i) => {
            const on = i === active;
            return (
              <li
                key={p.url}
                className={`relative aspect-[4/5] shrink-0 basis-[var(--w)] overflow-hidden rounded-[1.75rem] transition-[opacity,transform] duration-700 sm:aspect-[16/10] ${on ? "opacity-100" : "scale-[0.92] opacity-45"}`}
                aria-roledescription="slide"
                aria-label={`${i + 1} of ${n}: ${p.alt}`}
                aria-hidden={!on}
                onClick={() => !on && setActive(i)}
              >
                <Image
                  src={p.url}
                  alt={p.alt}
                  fill
                  sizes="(min-width:768px) 68vw, 86vw"
                  priority={i === 0}
                  className={`object-cover transition-transform duration-[4500ms] ease-out ${on && playing && !reduced ? "scale-105" : "scale-100"}`}
                />
                <span className={`absolute inset-0 bg-gradient-to-t from-black/70 via-black/0 to-black/0 transition-opacity duration-700 ${on ? "opacity-100" : "opacity-0"}`} aria-hidden />
                {on && (
                  <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 p-5 text-white md:p-8">
                    <div className="min-w-0 animate-fade-up">
                      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-white/70">{p.name}</p>
                      <p className="mt-1.5 font-display text-2xl font-extrabold leading-tight md:text-4xl">{p.alt}</p>
                    </div>
                    <Link
                      href={`/properties/${p.slug}`}
                      className="flex shrink-0 items-center gap-1.5 rounded-full bg-white px-4 py-2.5 text-sm font-semibold text-charcoal shadow-float transition-colors hover:bg-ivory"
                    >
                      <span className="hidden sm:inline">View apartment</span> <ArrowUpRight className="size-4" aria-hidden />
                      <span className="sr-only sm:hidden">View {p.name}</span>
                    </Link>
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        {/* arrows */}
        <button
          type="button"
          onClick={() => go(-1)}
          className="absolute left-3 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-charcoal shadow-float backdrop-blur transition hover:scale-105 md:left-[calc((100%-68%)/2-1.375rem)] md:size-14"
          aria-label="Previous photo"
        >
          <ChevronLeft className="size-5" aria-hidden />
        </button>
        <button
          type="button"
          onClick={() => go(1)}
          className="absolute right-3 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-charcoal shadow-float backdrop-blur transition hover:scale-105 md:right-[calc((100%-68%)/2-1.375rem)] md:size-14"
          aria-label="Next photo"
        >
          <ChevronRight className="size-5" aria-hidden />
        </button>
      </div>

      {/* counter, progress and play/pause */}
      <div className="container-page mt-6 flex items-center gap-4">
        <p className="font-display text-sm font-bold tabular-nums text-charcoal/70" aria-live={playing ? "off" : "polite"}>
          <span className="text-charcoal">{String(active + 1).padStart(2, "0")}</span> / {String(n).padStart(2, "0")}
          <span className="sr-only">: {current.alt}, {current.name}</span>
        </p>
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-line">
          <div
            key={`${active}-${playing}`}
            className="h-full origin-left rounded-full bg-brand"
            style={
              playing
                ? { animation: `carousel-progress ${INTERVAL_MS}ms linear both` }
                : { transform: `scaleX(${(active + 1) / n})`, transition: "transform .5s" }
            }
          />
        </div>
        {n > 1 && (
          <button
            type="button"
            onClick={() => setStopped((s) => !s)}
            className="grid size-9 place-items-center rounded-full border border-line bg-white text-charcoal transition hover:border-charcoal"
            aria-label={stopped ? "Play slideshow" : "Pause slideshow"}
          >
            {stopped ? <Play className="size-4" aria-hidden /> : <Pause className="size-4" aria-hidden />}
          </button>
        )}
      </div>

      {/* thumbnails */}
      <ul ref={thumbs} className="bleed-x mt-4 flex gap-2 overflow-x-auto pb-2 [scrollbar-width:none]" aria-label="Choose a photo">
        {photos.map((p, i) => (
          <li key={p.url} className="shrink-0">
            <button
              type="button"
              onClick={() => setActive(i)}
              className={`relative block h-14 w-20 overflow-hidden rounded-xl transition md:h-16 md:w-24 ${i === active ? "ring-2 ring-brand ring-offset-2 ring-offset-ivory" : "opacity-60 hover:opacity-100"}`}
              aria-label={`Show ${p.alt}`}
              aria-current={i === active}
            >
              <Image src={p.url} alt="" fill sizes="96px" className="object-cover" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
