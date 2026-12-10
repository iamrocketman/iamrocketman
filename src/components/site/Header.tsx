import Image from "next/image";
import Link from "next/link";
import { UserRound } from "lucide-react";
import { MobileNav } from "./MobileNav";

// Kept short on purpose: phone, booking status and FAQ details also live in the footer.
const NAV = [
  { href: "/properties", label: "Apartments" },
  { href: "/#location", label: "Location" },
  { href: "/reviews", label: "Reviews" },
  { href: "/#faq", label: "FAQ" },
];

export function Header({ phone, signedIn = false }: { phone?: string; signedIn?: boolean }) {
  const account = signedIn ? { href: "/account", label: "My account" } : { href: "/account/login", label: "Sign in" };
  // Solid background, no backdrop-blur: a blurred sticky bar is repainted on every scroll frame and stutters on phones.
  return (
    <header className="sticky top-0 z-40 border-b border-line/60 bg-ivory">
      <div className="container-page flex h-[72px] items-center justify-between gap-6 lg:grid lg:grid-cols-[1fr_auto_1fr]">
        <Link href="/" className="flex shrink-0 items-center" aria-label="Lakeview Stay home">
          <Image src="/brand/logo.svg" alt="Lakeview Stay" width={1276} height={334} priority className="h-10 w-auto" />
        </Link>
        <nav aria-label="Main" className="hidden items-center gap-9 text-[0.95rem] font-medium lg:flex">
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
            className="grid size-10 place-items-center rounded-full text-charcoal/70 transition-colors hover:bg-white hover:text-charcoal"
          >
            <UserRound className="size-5" aria-hidden />
          </Link>
          <Link href="/properties" className="btn btn-primary btn-sm">
            Book a stay
          </Link>
        </div>
        <MobileNav items={[...NAV, { href: "/booking/status", label: "My booking" }, account]} phone={phone} />
      </div>
    </header>
  );
}
