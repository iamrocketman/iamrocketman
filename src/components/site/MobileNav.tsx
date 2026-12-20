"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Building2, CalendarCheck, CircleHelp, Compass, MapPin, Menu, Phone, Star, UserRound, X, type LucideIcon } from "lucide-react";

type Item = { href: string; label: string };

// Looked up here because icon components can't be passed from the server-rendered Header.
const ICONS: Record<string, LucideIcon> = {
  "/properties": Building2,
  "/uttara": Compass,
  "/#location": MapPin,
  "/reviews": Star,
  "/#faq": CircleHelp,
  "/booking/status": CalendarCheck,
  "/account": UserRound,
  "/account/login": UserRound,
};

export function MobileNav({ items, accountItems, phone }: { items: Item[]; accountItems: Item[]; phone?: string }) {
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
        <div
          id="mobile-menu"
          className="absolute right-0 top-full z-40 mt-2 max-h-[calc(100dvh-6.5rem)] w-72 animate-menu-in overflow-y-auto overscroll-contain rounded-3xl border border-line bg-white p-3 shadow-float"
        >
          <nav aria-label="Mobile">
            {items.map(({ href, label }) => {
              const Icon = ICONS[href];
              const current = pathname === href || pathname.startsWith(`${href}/`);
              return (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setOpen(false)}
                  aria-current={current ? "page" : undefined}
                  className={`flex min-h-11 items-center gap-3.5 rounded-xl px-3 text-[0.95rem] transition-colors ${
                    current ? "bg-brand/8 font-semibold text-brand" : "font-medium hover:bg-ivory active:bg-ivory"
                  }`}
                >
                  {Icon && <Icon className="size-[1.15rem] shrink-0 text-brand" strokeWidth={1.75} aria-hidden />}
                  {label}
                </Link>
              );
            })}
            <div className="mt-2 grid grid-cols-2 gap-2">
              {accountItems.map(({ href, label }) => {
                const Icon = ICONS[href];
                const current = pathname === href;
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={() => setOpen(false)}
                    aria-current={current ? "page" : undefined}
                    className={`flex flex-col gap-1.5 rounded-2xl bg-ivory px-3 py-2.5 text-sm font-semibold transition-colors active:bg-line ${current ? "text-brand" : ""}`}
                  >
                    {Icon && <Icon className="size-[1.15rem] text-brand" strokeWidth={1.75} aria-hidden />}
                    {label}
                  </Link>
                );
              })}
            </div>
          </nav>
          <Link href="/properties" onClick={() => setOpen(false)} className="btn btn-primary mt-3 w-full">
            Book a stay
          </Link>
          {phone && (
            <a href={`tel:${phone.replace(/\s/g, "")}`} className="mt-1 flex min-h-11 items-center justify-center gap-2 rounded-xl text-sm font-medium text-charcoal/70 hover:text-charcoal">
              <Phone className="size-4" aria-hidden /> Call {phone}
            </a>
          )}
        </div>
      )}
    </div>
  );
}
