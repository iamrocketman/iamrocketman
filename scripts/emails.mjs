// The branded email templates in Resend (emails/templates.mjs).
//
//   node scripts/emails.mjs preview FOLDER            write them as web pages, with example values
//   node scripts/emails.mjs publish                   create and publish the ones not in Resend yet
//   node scripts/emails.mjs publish --replace [ALIAS] overwrite all or one, including edits made in Resend
//   node scripts/emails.mjs check                     are they all there and published?
//   node scripts/emails.mjs test ADDRESS [ALIAS]      send all or one, with example values
//
// publish, check and test need RESEND_API_KEY (full access).
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { TEMPLATES, fill } from "../emails/templates.mjs";

const [command, ...args] = process.argv.slice(2);
const only = (alias) => {
  const found = alias ? TEMPLATES.filter((t) => t.alias === alias) : TEMPLATES;
  if (!found.length) throw new Error(`no template called ${alias}`);
  return found;
};

async function resend(method, url, body) {
  if (!process.env.RESEND_API_KEY) throw new Error("RESEND_API_KEY is not set");
  await new Promise((r) => setTimeout(r, 250)); // stay under Resend's rate limit
  const r = await fetch(`https://api.resend.com${url}`, {
    method, headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" }, body: body && JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Resend refused (${r.status}): ${data.message ?? "no reason given"}`);
  return data;
}

async function existing() {
  const all = new Map();
  for (let after = ""; ; ) {
    const page = await resend("GET", `/templates?limit=100${after && `&after=${after}`}`);
    for (const t of page.data) all.set(t.alias, t);
    if (!page.has_more || !page.data.length) return all;
    after = page.data.at(-1).id;
  }
}

try {
  if (command === "preview" && args.length === 1) {
    mkdirSync(args[0], { recursive: true });
    for (const t of TEMPLATES) writeFileSync(path.join(args[0], `${t.alias}.html`), fill(t.html, t.sample));
    console.log(`${TEMPLATES.length} previews in ${args[0]}`);
  } else if (command === "publish" && (!args.length || (args[0] === "--replace" && args.length <= 2))) {
    const there = await existing();
    for (const t of only(args[1])) {
      const data = { ...t, sample: undefined }; // example values stay here
      const old = there.get(t.alias);
      if (old && !args.length) {
        console.log(`kept      ${t.alias} (${old.status})`);
        continue;
      }
      const { id } = old ? await resend("PATCH", `/templates/${old.id}`, data) : await resend("POST", "/templates", data);
      await resend("POST", `/templates/${id}/publish`);
      console.log(`${old ? "replaced " : "published"} ${t.alias}`);
    }
  } else if (command === "check" && !args.length) {
    const there = await existing();
    const bad = TEMPLATES.filter((t) => there.get(t.alias)?.status !== "published");
    for (const t of bad) console.log(`${t.alias}: ${there.get(t.alias)?.status ?? "missing"}`);
    console.log(`${TEMPLATES.length - bad.length} of ${TEMPLATES.length} published`);
    if (bad.length) process.exitCode = 1;
  } else if (command === "test" && args[0]?.includes("@") && args.length <= 2) {
    for (const t of only(args[1])) {
      const { id } = await resend("POST", "/emails", { to: [args[0]], template: { id: t.alias, variables: t.sample } });
      console.log(`${id} ${t.alias}`);
    }
  } else {
    console.log("Usage: node scripts/emails.mjs preview FOLDER | publish [--replace [ALIAS]] | check | test ADDRESS [ALIAS]");
    process.exitCode = 2;
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
