"use client";

import { useEffect, useState, type ReactNode } from "react";

// A floating "liquid glass" bar (in the spirit of iOS 26): a rounded pill that lets the page show
// through, blurred and brightened, with a light sheen and a bright rim (see .liquid-glass in
// globals.css). Once the page scrolls it turns a little frostier so the menu stays easy to read.
// State flips only when crossing the threshold, so scrolling doesn't re-render.
export function HeaderShell({ children }: { children: ReactNode }) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return (
    <header className="sticky top-0 z-40 px-3 pt-3 sm:px-5">
      <div className={`liquid-glass mx-auto max-w-7xl rounded-full ${scrolled ? "is-scrolled" : ""}`}>{children}</div>
    </header>
  );
}
