"use client";

import { useEffect, useState, type ReactNode } from "react";

// The bar is see-through at the top of the page so it melts into the hero, then fades to
// solid ivory with a soft shadow once the page scrolls. No backdrop-blur (it stutters on phones);
// state flips only when crossing the threshold, so scrolling doesn't re-render.
export function HeaderShell({ children }: { children: ReactNode }) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return (
    <header
      className={`sticky top-0 z-40 transition-[background-color,box-shadow] duration-300 ease-out ${
        scrolled ? "bg-ivory/95 shadow-[0_1px_0_rgb(32_32_32/0.06),0_8px_24px_-16px_rgb(32_32_32/0.25)]" : "bg-transparent shadow-none"
      }`}
    >
      {children}
    </header>
  );
}
