"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ArrowRight, ChevronLeft, ChevronRight, MapPin, Pause, Play } from "lucide-react";

export type CarouselApartment = {
  slug: string;
  name: string;
  location: string;
  price: string;
  facts: string;
  photos: { url: string; alt: string }[];
};

const INTERVAL_MS = 4500;

const REDUCE = "(prefers-reduced-motion: reduce)";
function subscribeReduced(cb: () => void) {
  const m = window.matchMedia(REDUCE);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
}

/**
 * Room photos grouped by apartment. Tabs on top say which apartment you are looking at; the
 * carousel plays through that apartment's rooms, then moves on to the next apartment.
 * The current photo is large and centred with its neighbours peeking in. Pauses on hover, focus
 * and touch; swipe, arrows, thumbnails and a pause button. With reduced motion the photos still
 * change, without the slide and zoom.
 */
export function RoomCarousel({ apartments }: { apartments: CarouselApartment[] }) {
  const apts = useMemo(() => apartments.filter((a) => a.photos.length > 0), [apartments]);
  const [pos, setPos] = useState({ apt: 0, photo: 0 });
  const [hovering, setHovering] = useState(false);
  const [stopped, setStopped] = useState(false);
  const reduced = useSyncExternalStore(subscribeReduced, () => window.matchMedia(REDUCE).matches, () => false);
  const touchX = useRef<number | null>(null);
  const thumbs = useRef<HTMLUListElement>(null);

  const total = apts.reduce((t, a) => t + a.photos.length, 0);
  const playing = !hovering && !stopped && total > 1;

  // step through photos; past the last photo of an apartment, continue with the next apartment
  const go = useCallback(
    (d: number) =>
      setPos(({ apt, photo }) => {
        const len = apts[apt]?.photos.length ?? 0;
        const next = photo + d;
        if (next >= 0 && next < len) return { apt, photo: next };
        const a = (apt + (d > 0 ? 1 : -1) + apts.length) % apts.length;
        return { apt: a, photo: d > 0 ? 0 : apts[a].photos.length - 1 };
      }),
    [apts],
  );

  useEffect(() => {
    if (!playing) return;
    const t = window.setTimeout(() => go(1), INTERVAL_MS);
    return () => window.clearTimeout(t);
  }, [playing, pos, go]);

  // keep the current thumbnail in view without moving the page
  useEffect(() => {
    const list = thumbs.current;
    const el = list?.children[pos.photo] as HTMLElement | undefined;
    if (list && el) list.scrollTo({ left: el.offsetLeft - list.clientWidth / 2 + el.clientWidth / 2, behavior: "smooth" });
  }, [pos]);

  if (!apts.length) return null;
  const apt = apts[pos.apt];
  const photos = apt.photos;
  const active = pos.photo;

  return (
    <div
      className="[--gap:12px] [--w:86%] md:[--gap:20px] md:[--w:68%]"
      role="region"
      aria-roledescription="carousel"
      aria-label="Room photos by apartment"
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
      onFocusCapture={() => setHovering(true)}
      onBlurCapture={() => setHovering(false)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") go(-1);
        if (e.key === "ArrowRight") go(1);
      }}
    >
      {/* apartment tabs */}
      {apts.length > 1 && (
        <div className="container-page">
          <div role="tablist" aria-label="Apartments" className={`grid gap-3 ${apts.length === 2 ? "grid-cols-2" : "grid-cols-2 md:grid-cols-3"}`}>
            {apts.map((a, i) => {
              const on = i === pos.apt;
              return (
                <button
                  key={a.slug}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  aria-controls="room-carousel-stage"
                  onClick={() => setPos({ apt: i, photo: 0 })}
                  className={`group relative flex items-center gap-3 overflow-hidden rounded-2xl border p-2.5 text-left transition-all md:gap-4 md:p-3 ${
                    on ? "border-charcoal bg-charcoal text-white shadow-float" : "border-line bg-white text-charcoal hover:border-charcoal/40"
                  }`}
                >
                  <span className="relative hidden size-14 shrink-0 overflow-hidden rounded-xl sm:block md:size-16">
                    <Image src={a.photos[0].url} alt="" fill sizes="64px" className="object-cover" />
                  </span>
                  <span className="min-w-0">
                    <span className={`block text-[10px] font-bold uppercase tracking-[0.18em] ${on ? "text-[#f5d9c8]" : "text-brand"}`}>Apartment {i + 1}</span>
                    <span className="block truncate font-display text-sm font-extrabold md:text-lg">{a.name}</span>
                    <span className={`block truncate text-xs ${on ? "text-white/70" : "text-charcoal/55"}`}>
                      {a.price} / night <span className="hidden md:inline">· {a.facts}</span>
                    </span>
                  </span>
                  {/* how far through this apartment's photos */}
                  {on && (
                    <span className="absolute inset-x-0 bottom-0 h-1 bg-white/15" aria-hidden>
                      <span className="block h-full bg-[#f5d9c8] transition-[width] duration-500" style={{ width: `${((active + 1) / photos.length) * 100}%` }} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* stage */}
      <div
        id="room-carousel-stage"
        role="tabpanel"
        aria-label={apt.name}
        className="relative mt-6 overflow-hidden"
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
          key={apt.slug}
          className="flex animate-fade-up gap-[var(--gap)] transition-transform duration-700 ease-[cubic-bezier(0.2,0.7,0.2,1)] motion-reduce:transition-none"
          style={{ transform: `translate3d(calc((100% - var(--w)) / 2 - ${active} * (var(--w) + var(--gap))), 0, 0)` }}
        >
          {photos.map((p, i) => {
            const on = i === active;
            return (
              <li
                key={p.url}
                className={`relative aspect-[4/5] shrink-0 basis-[var(--w)] overflow-hidden rounded-[1.75rem] transition-[opacity,transform] duration-700 sm:aspect-[16/10] ${on ? "opacity-100" : "scale-[0.92] opacity-45"}`}
                aria-roledescription="slide"
                aria-label={`${i + 1} of ${photos.length}: ${p.alt}`}
                aria-hidden={!on}
                onClick={() => !on && setPos({ apt: pos.apt, photo: i })}
              >
                <Image
                  src={p.url}
                  alt={p.alt}
                  fill
                  sizes="(min-width:768px) 68vw, 86vw"
                  priority={pos.apt === 0 && i === 0}
                  className={`object-cover transition-transform duration-[4500ms] ease-out ${on && playing && !reduced ? "scale-105" : "scale-100"}`}
                />
                <span className={`absolute inset-0 bg-gradient-to-t from-black/70 via-black/0 to-black/25 transition-opacity duration-700 ${on ? "opacity-100" : "opacity-0"}`} aria-hidden />
                {on && (
                  <>
                    <span className="absolute left-4 top-4 flex max-w-[calc(100%-2rem)] items-center gap-1.5 rounded-full bg-white/90 px-3 py-1.5 text-xs font-bold text-charcoal shadow-card backdrop-blur md:left-6 md:top-6 md:text-sm">
                      <span className="grid size-5 shrink-0 place-items-center rounded-full bg-brand text-[10px] text-white">{pos.apt + 1}</span>
                      <span className="truncate">{apt.name}</span>
                    </span>
                    <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 p-5 text-white md:p-8">
                      <p className="min-w-0 animate-fade-up font-display text-2xl font-extrabold leading-tight md:text-4xl">{p.alt}</p>
                      <span className="shrink-0 rounded-full bg-black/30 px-3 py-1.5 text-xs font-semibold tabular-nums backdrop-blur">
                        {i + 1} / {photos.length}
                      </span>
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>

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

      {/* this apartment: location, timer, pause, link */}
      <div className="container-page mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
        <p className="flex min-w-0 items-center gap-1.5 text-sm text-charcoal/65" aria-live={playing ? "off" : "polite"}>
          <MapPin className="size-4 shrink-0 text-brand" aria-hidden />
          <span className="truncate">
            <span className="font-semibold text-charcoal">{apt.name}</span> · {apt.location}
          </span>
          <span className="sr-only">, photo {active + 1} of {photos.length}: {photos[active].alt}</span>
        </p>
        <div className="order-last h-1 w-full overflow-hidden rounded-full bg-line md:order-none md:w-auto md:flex-1">
          <div
            key={`${pos.apt}-${active}-${playing}`}
            className="h-full origin-left rounded-full bg-brand"
            style={playing ? { animation: `carousel-progress ${INTERVAL_MS}ms linear both` } : { transform: "scaleX(1)" }}
          />
        </div>
        <div className="ml-auto flex items-center gap-2 md:ml-0">
          {total > 1 && (
            <button
              type="button"
              onClick={() => setStopped((s) => !s)}
              className="grid size-9 place-items-center rounded-full border border-line bg-white text-charcoal transition hover:border-charcoal"
              aria-label={stopped ? "Play slideshow" : "Pause slideshow"}
            >
              {stopped ? <Play className="size-4" aria-hidden /> : <Pause className="size-4" aria-hidden />}
            </button>
          )}
          <Link href={`/properties/${apt.slug}`} className="btn btn-dark btn-sm">
            View this apartment <ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>
      </div>

      {/* this apartment's thumbnails */}
      <ul ref={thumbs} className="bleed-x mt-4 flex gap-2 overflow-x-auto pb-2 [scrollbar-width:none]" aria-label={`${apt.name} photos`}>
        {photos.map((p, i) => (
          <li key={p.url} className="shrink-0">
            <button
              type="button"
              onClick={() => setPos({ apt: pos.apt, photo: i })}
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
