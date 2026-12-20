"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Menu, Phone, X } from "lucide-react";

export function MobileNav({ items, phone }: { items: { href: string; label: string }[]; phone?: string }) {
  const pathname = usePathname();
  // Remember which page the menu was opened on, so navigating closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const setOpen = (v: boolean | ((o: boolean) => boolean)) => setOpenOn((typeof v === "function" ? v(open) : v) ? pathname : null);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  // The page stays visible and scrollable behind the menu; tapping outside it or pressing Escape closes it.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpenOn(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpenOn(null);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={root} className="lg:hidden">
      <button
        ref={button}
        type="button"
        className="grid size-11 place-items-center rounded-full border border-white/70 bg-white/55 shadow-[inset_0_1px_0_rgb(255_255_255/0.9)]"
        aria-label={open ? "Close menu" : "Open menu"}
        aria-expanded={open}
        aria-controls="mobile-menu"
        onClick={() => setOpen((v) => !v)}
      >
        {open ? <X className="size-5" /> : <Menu className="size-5" />}
      </button>
      {open && (
        <div id="mobile-menu" className="absolute right-0 top-full z-40 mt-2 max-h-[calc(100dvh-6.5rem)] w-64 animate-menu-in overflow-y-auto overscroll-contain rounded-2xl border border-line bg-ivory p-3 shadow-float">
          <nav aria-label="Mobile" className="flex flex-col">
            {items.map((n) => (
              <Link key={n.href} href={n.href} onClick={() => setOpen(false)} className="rounded-xl px-3 py-2.5 font-display text-base font-bold hover:bg-white">
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="mt-2 flex flex-col gap-2 border-t border-line pt-3">
            <Link href="/properties" onClick={() => setOpen(false)} className="btn btn-primary">
              Book a stay
            </Link>
            {phone && (
              <a href={`tel:${phone.replace(/\s/g, "")}`} className="btn btn-ghost">
                <Phone className="size-4" /> {phone}
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
