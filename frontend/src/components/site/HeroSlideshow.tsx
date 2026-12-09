"use client";

import Image from "next/image";
import { useEffect, useState } from "react";

type Slide = { url: string; alt: string };

/**
 * Full-bleed photos behind the hero that cross-fade every few seconds with a slow zoom.
 * Stays on the first photo when the visitor prefers reduced motion.
 */
export function HeroSlideshow({ slides }: { slides: Slide[] }) {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (slides.length < 2 || paused) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = window.setInterval(() => setActive((n) => (n + 1) % slides.length), 6500);
    return () => window.clearInterval(t);
  }, [slides.length, paused]);

  if (!slides.length) return null;
  return (
    <>
      <div className="absolute inset-0 -z-20" aria-hidden={false}>
        {slides.map((s, n) => (
          // Taller than the frame on phones and anchored to the top, so a caption printed along the
          // bottom edge of a photo stays out of view.
          <div
            key={s.url}
            className={`absolute inset-x-0 top-0 h-[132%] transition-opacity duration-[1800ms] ease-out md:h-full ${n === active ? "opacity-100" : "opacity-0"}`}
            aria-hidden={n !== active}
          >
            <Image
              src={s.url}
              alt={n === 0 ? s.alt : ""}
              fill
              priority={n === 0}
              sizes="100vw"
              className={`object-cover object-top md:object-[center_40%] ${n === active ? "animate-kenburns" : ""}`}
            />
          </div>
        ))}
      </div>
      {slides.length > 1 && (
        <div className="absolute right-4 top-4 z-10 flex items-center gap-1.5 rounded-full bg-black/25 px-2.5 py-2 backdrop-blur-md md:bottom-8 md:right-8 md:top-auto">
          {slides.map((s, n) => (
            <button
              key={s.url}
              type="button"
              onClick={() => {
                setActive(n);
                setPaused(true);
              }}
              className={`h-1.5 rounded-full transition-all duration-500 ${n === active ? "w-7 bg-white" : "w-1.5 bg-white/50 hover:bg-white/80"}`}
              aria-label={`Show photo ${n + 1}: ${s.alt}`}
              aria-current={n === active}
            />
          ))}
        </div>
      )}
    </>
  );
}
