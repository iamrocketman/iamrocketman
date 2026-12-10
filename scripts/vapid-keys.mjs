// Print a new VAPID key pair for Web Push, to copy into the environment (e.g. Vercel project settings).
// Usage: npm run vapid-keys      (printed once, never stored)
import { createECDH } from "node:crypto";

const k = createECDH("prime256v1");
k.generateKeys();
console.log(`VAPID_PUBLIC_KEY=${k.getPublicKey().toString("base64url")}`);
console.log(`VAPID_PRIVATE_KEY=${k.getPrivateKey().toString("base64url").padStart(43, "A")}`);
console.log("VAPID_SUBJECT=mailto:you@example.com");
