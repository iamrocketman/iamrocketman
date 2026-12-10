import Image from "next/image";
import Link from "next/link";

export type MarqueePhoto = { url: string; alt: string; slug: string };

// Two endless rows of real room photos: a few large ones drifting left on top,
// a longer strip of smaller ones drifting right below. Pure CSS (see .marquee in globals.css),
// so it costs no JavaScript. It never pauses (a resting mouse pointer used to freeze it); it stands still only for reduced-motion users.
function Row({ photos, direction, size, seconds }: { photos: MarqueePhoto[]; direction: "left" | "right"; size: "lg" | "sm"; seconds: number }) {
  const box = size === "lg" ? "w-[78vw] sm:w-[52vw] lg:w-[38vw] aspect-[16/10]" : "w-[42vw] sm:w-[28vw] lg:w-[17vw] aspect-[4/3]";
  const sizes = size === "lg" ? "(min-width: 1024px) 38vw, (min-width: 640px) 52vw, 78vw" : "(min-width: 1024px) 17vw, (min-width: 640px) 28vw, 42vw";
  return (
    <div className="marquee-row overflow-hidden">
      {/* The list appears twice so the loop has no seam; the copy is hidden from screen readers. */}
      <div className={`marquee flex w-max ${direction === "right" ? "marquee-right" : ""}`} style={{ animationDuration: `${seconds}s` }}>
        {[0, 1].map((copy) =>
          photos.map((p, i) => (
            <Link
              key={`${copy}-${i}`}
              href={`/properties/${p.slug}`}
              aria-hidden={copy === 1 || undefined}
              tabIndex={copy === 1 ? -1 : undefined}
              className={`group relative mr-3 block shrink-0 overflow-hidden rounded-2xl bg-ivory-deep md:mr-4 md:rounded-3xl ${box}`}
            >
              <Image
                src={p.url}
                alt={copy === 1 ? "" : p.alt}
                fill
                sizes={sizes}
                className="object-cover transition-transform duration-700 ease-out group-hover:scale-105"
              />
            </Link>
          )),
        )}
      </div>
    </div>
  );
}

export function PhotoMarquee({ top, bottom }: { top: MarqueePhoto[]; bottom: MarqueePhoto[] }) {
  return (
    <div className="flex flex-col gap-3 md:gap-4">
      <Row photos={top} direction="left" size="lg" seconds={70} />
      <Row photos={bottom} direction="right" size="sm" seconds={90} />
    </div>
  );
}
