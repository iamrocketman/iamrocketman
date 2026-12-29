import Image from "next/image";
import Link from "next/link";
import { UserRound } from "lucide-react";
import { HeaderShell } from "./HeaderShell";
import { MobileNav } from "./MobileNav";

// Kept short on purpose: phone, booking status and FAQ details also live in the footer.
const NAV = [
  { href: "/properties", label: "Apartments" },
  { href: "/uttara", label: "Uttara guide" },
  { href: "/blog", label: "Blog" },
  { href: "/#location", label: "Location" },
  { href: "/reviews", label: "Reviews" },
  { href: "/#faq", label: "FAQ" },
];

export function Header({ phone, signedIn = false }: { phone?: string; signedIn?: boolean }) {
  const account = signedIn ? { href: "/account", label: "My account" } : { href: "/account/login", label: "Sign in" };
  return (
    <HeaderShell>
      <div className="flex h-16 items-center justify-between gap-6 pl-5 pr-2.5 sm:pl-6 lg:grid lg:grid-cols-[1fr_auto_1fr]">
        <Link href="/" className="flex shrink-0 items-center" aria-label="Lakeview Stay home">
          <Image src="/brand/logo.svg" alt="Lakeview Stay" width={1276} height={334} priority className="h-9 w-auto" />
        </Link>
        <nav aria-label="Main" className="hidden items-center gap-6 text-[0.95rem] font-medium lg:flex xl:gap-9">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className="text-charcoal/70 transition-colors hover:text-charcoal">
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="hidden items-center justify-end gap-2 lg:flex">
          <Link
            href={account.href}
            aria-label={account.label}
            title={account.label}
            className="grid size-10 place-items-center rounded-full text-charcoal/70 transition-colors hover:bg-white/60 hover:text-charcoal"
          >
            <UserRound className="size-5" aria-hidden />
          </Link>
          <Link href="/properties" className="btn btn-primary btn-sm rounded-full shadow-[inset_0_1px_0_rgb(255_255_255/0.35)]">
            Book a stay
          </Link>
        </div>
        <MobileNav items={NAV} accountItems={[{ href: "/booking/status", label: "My booking" }, account]} phone={phone} />
      </div>
    </HeaderShell>
  );
}
