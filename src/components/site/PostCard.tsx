import Link from "next/link";
import { PropertyPhoto } from "./PropertyPhoto";
import { readingMinutes, type Post } from "@/content/blog";
import { formatDate } from "@/lib/dates";

export function PostMeta({ post, className = "" }: { post: Post; className?: string }) {
  return (
    <p className={`text-sm text-slate ${className}`}>
      <time dateTime={post.date}>{formatDate(post.date, { day: "numeric", month: "long", year: "numeric" })}</time> · {readingMinutes(post)} min read
    </p>
  );
}

/** An article in a list. `large`: photo beside the text on wide screens. */
export function PostCard({ post, large = false, priority = false, as: Title = "h2" }: { post: Post; large?: boolean; priority?: boolean; as?: "h2" | "h3" }) {
  return (
    <article className={`group relative grid content-start gap-6 ${large ? "lg:grid-cols-[1.35fr_1fr] lg:items-center lg:gap-12" : ""}`}>
      <div className="relative aspect-[3/2] overflow-hidden rounded-[1.75rem] bg-ivory-deep">
        <PropertyPhoto
          src={post.cover.src}
          alt={post.cover.alt}
          sizes={large ? "(min-width:1024px) 55vw, 100vw" : "(min-width:768px) 45vw, 100vw"}
          priority={priority}
          className="transition-transform duration-700 motion-safe:group-hover:scale-[1.03]"
        />
      </div>
      <div>
        <p className="text-sm font-semibold text-brand">{post.topic}</p>
        <Title className={`mt-2 font-extrabold leading-tight ${large ? "text-3xl md:text-[2.75rem]" : "text-2xl"}`}>
          <Link href={`/blog/${post.slug}`} className="decoration-brand decoration-2 underline-offset-4 after:absolute after:inset-0 group-hover:underline">{post.title}</Link>
        </Title>
        <p className="mt-3 max-w-prose leading-relaxed text-charcoal/70">{post.description}</p>
        <PostMeta post={post} className="mt-4" />
      </div>
    </article>
  );
}
