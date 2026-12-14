// next/image loader: the site resizes photos itself (/api/images/{id}?w=...) instead of using
// Vercel Image Optimization, whose free quota ran out (every new size answered 402).
// Static files (/brand/...) ignore the width; it only keeps each size's URL distinct.
export default function imageLoader({ src, width }: { src: string; width: number; quality?: number }): string {
  if (!src.startsWith("/") || src.startsWith("//")) return src; // data:, blob: and remote URLs as they are
  return `${src}${src.includes("?") ? "&" : "?"}w=${width}`;
}
