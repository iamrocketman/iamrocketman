import "server-only";

/** Read an env var; empty strings count as unset. */
function env(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() ? v.trim() : undefined;
}

const siteUrl = env("SITE_URL") ?? env("NEXT_PUBLIC_SITE_URL") ?? "http://localhost:3000";
const rawOrigin = siteUrl.replace(/\/+$/, "");
// The bare domain is the main address and www only redirects to it: links in emails use the bare one.
const siteOrigin = rawOrigin.replace("://www.lakeviewstay.space", "://lakeviewstay.space");
const allowed = (env("ALLOWED_ORIGINS") ?? "")
  .split(",")
  .map((o) => o.trim().replace(/\/+$/, ""))
  .filter(Boolean);
for (const o of [siteOrigin, rawOrigin]) if (!allowed.includes(o)) allowed.push(o);
// Vercel preview/production URLs of this deployment are first-party too.
for (const host of [env("VERCEL_URL"), env("VERCEL_BRANCH_URL"), env("VERCEL_PROJECT_PRODUCTION_URL")]) {
  if (host && !allowed.includes(`https://${host}`)) allowed.push(`https://${host}`);
}

/** Server configuration, read once per instance. */
export const config = {
  databaseUrl: env("DATABASE_URL"),
  siteUrl: siteOrigin,
  /** Base URL for links to this API (iCal export): the site itself serves /api. */
  publicApiUrl: siteOrigin.replace(/\/+$/, ""),
  allowedOrigins: allowed,
  cookieSecure: (() => {
    const v = env("COOKIE_SECURE");
    return v === undefined ? siteOrigin.startsWith("https://") : v !== "false" && v !== "0";
  })(),
  sessionTtlSecs: Math.max(1, Number(env("SESSION_TTL_HOURS") ?? 8) || 8) * 3600,
  /** Header carrying the visitor IP (leftmost entry). Vercel sets x-forwarded-for. */
  clientIpHeader: (env("CLIENT_IP_HEADER") ?? (env("VERCEL") ? "x-forwarded-for" : undefined))?.toLowerCase(),
  resendApiKey: env("RESEND_API_KEY"),
  emailFrom: env("EMAIL_FROM"),
  /** Optional per-group senders; unset ones use EMAIL_FROM's name and domain (see senderFor). */
  emailSenders: {
    booking: env("EMAIL_FROM_BOOKING"),
    admin: env("EMAIL_FROM_ADMIN"),
  } as Record<string, string | undefined>,
  cronSecret: env("CRON_SECRET"),
  vapid: {
    publicKey: env("VAPID_PUBLIC_KEY"),
    privateKey: env("VAPID_PRIVATE_KEY"),
    subject: env("VAPID_SUBJECT"),
  },
} as const;
