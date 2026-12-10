"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Expand, X } from "lucide-react";
import { PropertyPhoto } from "./PropertyPhoto";

type Img = { id: string; url: string; alt: string };

export function Gallery({ images, name }: { images: Img[]; name: string }) {
  const [open, setOpen] = useState<number | null>(null);
  const [current, setCurrent] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  const thumbs = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const n = images.length;

  /** Scroll the carousel to a photo (wraps around). */
  const show = useCallback(
    (i: number, smooth = true) => {
      const t = track.current;
      if (!t || !n) return;
      const idx = (i + n) % n;
      t.scrollTo({ left: idx * t.clientWidth, behavior: smooth ? "smooth" : "auto" });
    },
    [n],
  );

  // Keep the counter and thumbnails in step with swipes and arrow clicks.
  useEffect(() => {
    const t = track.current;
    if (!t) return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setCurrent(Math.round(t.scrollLeft / Math.max(t.clientWidth, 1))));
    };
    t.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      t.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);

  // Keep the active thumbnail visible without moving the page.
  useEffect(() => {
    const strip = thumbs.current;
    const el = strip?.children[current] as HTMLElement | undefined;
    if (strip && el) strip.scrollTo({ left: el.offsetLeft - strip.clientWidth / 2 + el.clientWidth / 2, behavior: "smooth" });
  }, [current]);
  /** Full-screen view: scroll its swipeable track to a photo (wraps around). */
  const go = useCallback(
    (d: number) => {
      const b = box.current;
      if (!b || !n) return;
      const idx = (Math.round(b.scrollLeft / Math.max(b.clientWidth, 1)) + d + n) % n;
      b.scrollTo({ left: idx * b.clientWidth, behavior: "smooth" });
    },
    [n],
  );
  const isOpen = open !== null;

  // Full screen opens on the tapped photo; after that, swipes and arrows set the counter.
  useEffect(() => {
    const b = box.current;
    if (!isOpen || !b) return;
    b.scrollTo({ left: (open ?? 0) * b.clientWidth, behavior: "auto" });
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setOpen(Math.round(b.scrollLeft / Math.max(b.clientWidth, 1))));
    };
    b.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      b.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
    // only when the view opens; `open` then follows the scroll position
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const close = useCallback(() => {
    setOpen((i) => {
      if (i !== null) show(i, false);
      return null;
    });
  }, [show]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [isOpen, go, close]);

  if (!n) {
    return (
      <div className="relative aspect-[16/9] overflow-hidden rounded-[2rem]">
        <PropertyPhoto alt={name} sizes="100vw" />
      </div>
    );
  }

  const arrow = "absolute top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-charcoal shadow-card backdrop-blur transition hover:bg-white hover:scale-105";

  return (
    <>
      <div className="space-y-3">
        <div className="group relative overflow-hidden rounded-[2rem] bg-charcoal/5">
          <div
            ref={track}
            className="flex h-[300px] snap-x snap-mandatory overflow-x-auto scroll-smooth [scrollbar-width:none] sm:h-[520px] [&::-webkit-scrollbar]:hidden"
            role="region"
            aria-roledescription="carousel"
            aria-label={`${name} photos`}
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") { e.preventDefault(); show(current + 1); }
              if (e.key === "ArrowLeft") { e.preventDefault(); show(current - 1); }
            }}
          >
            {images.map((img, i) => (
              <button
                key={img.id}
                type="button"
                onClick={() => setOpen(i)}
                className="relative h-full w-full shrink-0 snap-center cursor-zoom-in"
                aria-label={`Photo ${i + 1} of ${n}: open full screen`}
              >
                <PropertyPhoto src={img.url} alt={img.alt || `${name} photo ${i + 1}`} sizes="(min-width:1280px) 1216px, 100vw" priority={i === 0} />
              </button>
            ))}
          </div>

          {n > 1 && (
            <>
              <button type="button" onClick={() => show(current - 1)} className={`${arrow} left-4`} aria-label="Previous photo">
                <ChevronLeft className="size-5" />
              </button>
              <button type="button" onClick={() => show(current + 1)} className={`${arrow} right-4`} aria-label="Next photo">
                <ChevronRight className="size-5" />
              </button>
            </>
          )}
          <span className="pointer-events-none absolute bottom-4 left-4 rounded-full bg-charcoal/70 px-3 py-1 text-xs font-semibold text-white backdrop-blur" aria-live="polite">
            {current + 1} / {n}
            {n > 1 && <span className="sm:hidden"> · Swipe for more</span>}
          </span>
          <button type="button" onClick={() => setOpen(current)} className="btn btn-ghost btn-sm absolute bottom-4 right-4 shadow">
            <Expand className="size-4" aria-hidden /> Full screen
          </button>
        </div>

        {n > 1 && (
          <div ref={thumbs} className="flex gap-2 overflow-x-auto p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {images.map((img, i) => (
              <button
                key={img.id}
                type="button"
                onClick={() => show(i)}
                aria-label={`Show photo ${i + 1}`}
                aria-current={i === current}
                className={`relative h-16 w-24 shrink-0 overflow-hidden rounded-xl transition sm:h-20 sm:w-28 ${i === current ? "ring-2 ring-brand ring-offset-2 ring-offset-ivory" : "opacity-60 hover:opacity-100"}`}
              >
                <PropertyPhoto src={img.url} alt="" sizes="112px" />
              </button>
            ))}
          </div>
        )}
      </div>

      {open !== null && (
        <div role="dialog" aria-modal="true" aria-label={`${name} photos`} className="fixed inset-0 z-50 flex flex-col bg-charcoal/95 text-white">
          <div className="flex items-center justify-between p-4">
            <p className="text-sm">{open + 1} / {n}</p>
            <button type="button" onClick={close} className="grid size-12 place-items-center rounded-full bg-white/90 text-charcoal hover:bg-white" aria-label="Close">
              <X className="size-6" />
            </button>
          </div>
          <div className="relative min-h-0 flex-1">
            <div
              ref={box}
              className="flex h-full snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {images.map((img, i) => (
                <div key={img.id} className="relative h-full w-full shrink-0 snap-center">
                  <Image src={img.url} alt={img.alt || `${name} photo ${i + 1}`} fill sizes="100vw" className="object-contain" loading={Math.abs(i - open) <= 1 ? "eager" : "lazy"} />
                </div>
              ))}
            </div>
            {n > 1 && (
              <>
                <button type="button" onClick={() => go(-1)} className="absolute left-3 top-1/2 grid size-12 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-charcoal shadow-float transition hover:bg-white" aria-label="Previous photo">
                  <ChevronLeft className="size-7" />
                </button>
                <button type="button" onClick={() => go(1)} className="absolute right-3 top-1/2 grid size-12 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-charcoal shadow-float transition hover:bg-white" aria-label="Next photo">
                  <ChevronRight className="size-7" />
                </button>
              </>
            )}
          </div>
          {n > 1 && <p className="px-4 pt-3 text-center text-sm font-semibold text-white/80 sm:hidden">Swipe left or right to see more photos</p>}
          {images[open].alt && <p className="p-4 text-center text-sm text-white/70">{images[open].alt}</p>}
        </div>
      )}
    </>
  );
}
