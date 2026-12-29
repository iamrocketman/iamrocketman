// next/image loader: the site resizes photos itself instead of using Vercel Image Optimization,
// whose free quota ran out (every new size answered 402).
//   /photos/{id}-1920.webp  exported photos: plain files in three widths, no database, no function
//   /api/images/{id}?w=...  photos uploaded since the last export: resized on demand, then cached
// Static files (/brand/...) ignore the width; it only keeps each size's URL distinct.
export const PHOTO_WIDTHS = [384, 828, 1920];

export default function imageLoader({ src, width }: { src: string; width: number; quality?: number }): string {
  if (!src.startsWith("/") || src.startsWith("//")) return src; // data:, blob: and remote URLs as they are
  const photo = /^(\/photos\/[0-9a-f-]{36})-\d+\.webp$/.exec(src);
  if (photo) return `${photo[1]}-${PHOTO_WIDTHS.find((w) => w >= width) ?? PHOTO_WIDTHS[PHOTO_WIDTHS.length - 1]}.webp`;
  return `${src}${src.includes("?") ? "&" : "?"}w=${width}`;
}
