"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, BookOpen, Building2, CalendarCheck, CircleHelp, Compass, MapPin, Menu, Phone, Star, UserRound, X, type LucideIcon } from "lucide-react";

type Item = { href: string; label: string };

// Looked up here because icon components can't be passed from the server-rendered Header.
const ICONS: Record<string, LucideIcon> = {
  "/properties": Building2,
  "/uttara": Compass,
  "/blog": BookOpen,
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
  const panel = useRef<HTMLDivElement>(null);
  // The menu renders into the <header>, beside the glass bar rather than inside it: glass nested in
  // glass can't blur the page behind it.
  const [header, setHeader] = useState<HTMLElement | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  // The page stays visible and scrollable behind the menu; tapping outside it or pressing Escape closes it.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!panel.current?.contains(target) && !button.current?.contains(target)) setOpenOn(null);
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
    <div className="lg:hidden">
      <button
        ref={button}
        type="button"
        className="grid size-11 place-items-center rounded-full border border-white/70 bg-white/55 shadow-[inset_0_1px_0_rgb(255_255_255/0.9)]"
        aria-label={open ? "Close menu" : "Open menu"}
        aria-expanded={open}
        aria-controls="mobile-menu"
        onClick={(e) => {
          setHeader(e.currentTarget.closest("header"));
          setOpen((v) => !v);
        }}
      >
        {open ? <X className="size-5" /> : <Menu className="size-5" />}
      </button>
      {open && header && createPortal(
        <div
          ref={panel}
          id="mobile-menu"
          className="menu-glass absolute right-3 top-full mt-2 max-h-[calc(100dvh-6.5rem)] w-72 animate-menu-in overflow-y-auto overscroll-contain rounded-[1.75rem] p-3 sm:right-5 lg:hidden"
        >
          <nav aria-label="Mobile">
            {items.map(({ href, label }, i) => {
              const Icon = ICONS[href];
              const current = pathname === href || pathname.startsWith(`${href}/`);
              return (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setOpen(false)}
                  aria-current={current ? "page" : undefined}
                  style={{ animationDelay: `${40 + i * 30}ms` }}
                  className="group flex min-h-12 items-center gap-3.5 rounded-full pl-1.5 pr-4 transition-colors hover:bg-white/60 active:bg-white/80 motion-safe:animate-menu-in"
                >
                  {Icon && (
                    <span className={`grid size-9 shrink-0 place-items-center rounded-full border ${current ? "border-brand bg-brand text-white" : "border-white/80 bg-white/70 text-brand shadow-[inset_0_1px_0_rgb(255_255_255/0.9)]"}`}>
                      <Icon className="size-4" strokeWidth={1.75} aria-hidden />
                    </span>
                  )}
                  <span className={current ? "accent text-xl text-brand" : "font-display text-base font-bold tracking-tight"}>{label}</span>
                </Link>
              );
            })}
            <div className="mx-1.5 mt-2 grid grid-cols-2 divide-x divide-charcoal/10 border-t border-charcoal/10 pt-1">
              {accountItems.map(({ href, label }) => {
                const Icon = ICONS[href];
                const current = pathname === href;
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={() => setOpen(false)}
                    aria-current={current ? "page" : undefined}
                    className={`flex min-h-11 items-center justify-center gap-2 whitespace-nowrap text-sm font-medium transition-colors hover:text-charcoal ${current ? "text-brand" : "text-charcoal/80"}`}
                  >
                    {Icon && <Icon className="size-4" strokeWidth={1.75} aria-hidden />}
                    {label}
                  </Link>
                );
              })}
            </div>
          </nav>
          <Link href="/properties" onClick={() => setOpen(false)} className="btn btn-primary mt-2 w-full rounded-full shadow-[inset_0_1px_0_rgb(255_255_255/0.35)]">
            Book a stay <ArrowRight className="size-4" aria-hidden />
          </Link>
          {phone && (
            <a href={`tel:${phone.replace(/\s/g, "")}`} className="mt-1 flex min-h-11 items-center justify-center gap-2 text-sm font-medium text-charcoal/80 hover:text-charcoal">
              <Phone className="size-4 text-brand" strokeWidth={1.75} aria-hidden /> {phone}
            </a>
          )}
        </div>,
        header,
      )}
    </div>
  );
}
