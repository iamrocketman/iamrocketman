/** Split "text [words](/page) text" into plain strings and links. Only pages of this site are linked. */
export function splitLinks(s: string): (string | { text: string; href: string })[] {
  const out: (string | { text: string; href: string })[] = [];
  let at = 0;
  for (const m of s.matchAll(/\[([^\]]+)\]\((\/[^)\s]*)\)/g)) {
    if (m.index > at) out.push(s.slice(at, m.index));
    out.push({ text: m[1], href: m[2] });
    at = m.index + m[0].length;
  }
  if (at < s.length) out.push(s.slice(at));
  return out;
}
