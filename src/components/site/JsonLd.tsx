/**
 * Structured data for search engines. `JSON.stringify` does not sanitise HTML, so `<`
 * is escaped: this is the approach the Next.js docs recommend for JSON-LD in a page.
 */
export function JsonLd({ data }: { data: unknown }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}
