"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { track } from "@/lib/analytics";

/** Page views and WhatsApp taps on the guest pages (not the admin panel). */
export function SiteAnalytics() {
  const pathname = usePathname();
  useEffect(() => {
    track("$pageview");
  }, [pathname]);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest('a[href*="wa.me/"]')) track("whatsapp_clicked");
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  return null;
}
