import {
  AirVent, Bath, BedDouble, Car, Cctv, Check, CookingPot, Droplets, ShieldCheck, Sofa, Trees, Tv,
  UtensilsCrossed, WashingMachine, Wifi, type LucideIcon,
} from "lucide-react";

const BULLET = /^\s*(?:[•\-*–]|\d+[.)])\s+/;

/** Picks an icon from the words in a feature line; falls back to a tick. */
const ICONS: [RegExp, LucideIcon][] = [
  [/bed ?room|\bbeds?\b/i, BedDouble],
  [/bath|toilet|shower/i, Bath],
  [/kitchen|stove|cook|fridge|refrigerator|microwave/i, CookingPot],
  [/dining/i, UtensilsCrossed],
  [/living|sofa|lounge/i, Sofa],
  [/\btv\b|netflix|youtube/i, Tv],
  [/air ?condition|\bac\b/i, AirVent],
  [/water|purifier/i, Droplets],
  [/cctv|camera/i, Cctv],
  [/security|guard/i, ShieldCheck],
  [/wi-?fi|internet/i, Wifi],
  [/parking|garage|car\b/i, Car],
  [/wash|laundry/i, WashingMachine],
  [/park|garden|green|jog|walk|lake/i, Trees],
];
const iconFor = (s: string) => ICONS.find(([re]) => re.test(s))?.[1] ?? Check;

/** "3 bedrooms — master has a bathroom" → ["3 bedrooms", "master has a bathroom"]; "Airport: 5 minutes" → ["Airport", "5 minutes"]. */
function split(line: string): [string, string] {
  const cuts = [": ", " — ", " – ", " - ", " with ", " ("].map((sep) => [line.indexOf(sep), sep] as const).filter(([i]) => i > 2);
  if (cuts.length === 0) return [line, ""];
  const [i, sep] = cuts.reduce((a, b) => (b[0] < a[0] ? b : a));
  let rest = line.slice(i + sep.length).trim();
  if (sep === " (") rest = rest.replace(/\)\s*$/, "");
  if (sep === " with ") rest = `with ${rest}`;
  return [line.slice(0, i).trim(), rest];
}

/** A short line with no full stop, followed by bullets, is a heading ("Getting around"). */
const isHeading = (s: string) => s.length <= 40 && !/[.!?]$/.test(s);

/**
 * Renders an owner-written description so it can be read at a glance: blank lines separate
 * blocks, a short line above bullets becomes a small heading, and lines starting with •, -, *
 * or "1." become a compact two-column list (icon, bold label, short detail). Plain text only.
 * `summary` lets it drop an opening paragraph that just repeats the summary shown above it.
 */
export function RichDescription({ text, summary }: { text: string; summary?: string | null }) {
  const words = (s: string) => new Set(s.toLowerCase().match(/[a-z0-9]+/g) ?? []);
  const sum = words(summary ?? "");
  const blocks = text
    .replace(/\r\n/g, "\n")
    .split(/\n\s*\n/)
    .map((b) => b.split("\n").map((l) => l.trim()).filter(Boolean))
    .filter((b) => b.length > 0)
    .filter((b, i) => {
      // hide a short first paragraph whose words are almost all in the summary
      if (i !== 0 || b.some((l) => BULLET.test(l)) || sum.size === 0) return true;
      const w = [...words(b.join(" "))];
      return b.join(" ").length > 140 || w.filter((x) => sum.has(x)).length / w.length < 0.6;
    });

  return (
    <div className="mt-6 space-y-7">
      {blocks.map((lines, i) => {
        const items = lines.filter((l) => BULLET.test(l)).map((l) => l.replace(BULLET, ""));
        const prose = lines.filter((l) => !BULLET.test(l)).join(" ");
        if (items.length === 0) {
          const Icon = iconFor(prose);
          return prose.length < 160 && i > 0 ? (
            <p key={i} className="flex items-center gap-3 rounded-2xl bg-brand/5 px-4 py-3 text-sm text-charcoal/80">
              <Icon className="size-4 shrink-0 text-brand" aria-hidden /> {prose}
            </p>
          ) : (
            <p key={i} className="max-w-2xl leading-relaxed text-charcoal/75">{prose}</p>
          );
        }
        const heading = prose && isHeading(prose) ? prose : "";
        // "Getting around"-style lists (place: time) read best as label on the left, time on the right
        const distances = items.every((x) => x.includes(": "));
        return (
          <div key={i}>
            {heading ? (
              <h3 className="mb-3 text-xs font-bold uppercase tracking-[.16em] text-slate">{heading}</h3>
            ) : (
              prose && <p className="mb-4 max-w-2xl leading-relaxed text-charcoal/75">{prose}</p>
            )}
            <ul className={`grid gap-x-8 ${distances ? "" : "sm:grid-cols-2"}`}>
              {items.map((item, j) => {
                const [title, detail] = split(item);
                const Icon = iconFor(item);
                return distances ? (
                  <li key={j} className="flex items-baseline justify-between gap-4 border-b border-line py-2.5 text-sm last:border-0">
                    <span className="font-medium text-charcoal">{title}</span>
                    <span className="shrink-0 text-right text-slate">{detail}</span>
                  </li>
                ) : (
                  <li key={j} className="flex gap-3 border-b border-line py-2.5 text-sm">
                    <Icon className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
                    <span className="min-w-0">
                      <span className="font-semibold text-charcoal">{title}</span>
                      {detail && <span className="text-slate"> · {detail}</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
