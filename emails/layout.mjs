// The one design every Lakeview Stay email uses, from the brand guidelines (December 2026):
// charcoal, signature red, warm ivory and white; Montserrat Bold for headings, Regular for text;
// the full-colour symbol on ivory with clear space around it, never recoloured or stretched.

export const SITE = "https://lakeviewstay.space";
export const PHONE = "01572900848";
export const WHATSAPP = "https://wa.me/8801572900848";

const CHARCOAL = "#282827", RED = "#9E212B", IVORY = "#FCF7F1", WHITE = "#FFFFFF";
const FONT = "font-family:Montserrat,Arial,Helvetica,sans-serif";
const TEXT = `${FONT};font-size:15px;line-height:24px;color:${CHARCOAL}`;

const cell = (html, pad) => `<tr><td style="padding:${pad}">${html}</td></tr>`;

/** A paragraph. */
export const p = (html) => cell(`<p style="margin:0;${TEXT}">${html}</p>`, "0 0 16px");
/** A small section heading. */
export const h2 = (text) => cell(`<h2 style="margin:0;${FONT};font-size:16px;line-height:22px;font-weight:700;color:${CHARCOAL}">${text}</h2>`, "12px 0 8px");
/** Label and value lines: [["Check-in", "{{{CHECK_IN}}}"], ...] */
export const rows = (list) => cell(
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #E8E1D8">` +
  list.map(([k, v]) =>
    `<tr><td width="38%" valign="top" style="padding:10px 12px 10px 0;border-bottom:1px solid #E8E1D8;${FONT};font-size:14px;line-height:20px;color:${CHARCOAL}">${k}</td>` +
    `<td valign="top" style="padding:10px 0;border-bottom:1px solid #E8E1D8;${FONT};font-size:14px;line-height:20px;font-weight:700;color:${CHARCOAL};word-break:break-word">${v}</td></tr>`).join("") +
  `</table>`, "4px 0 20px");
/** The number or amount that matters most, on ivory. */
export const highlight = (label, value, note) => cell(
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="${IVORY}" style="background:${IVORY};border-radius:12px;padding:20px 16px">` +
  `<p style="margin:0;${FONT};font-size:14px;line-height:20px;color:${CHARCOAL}">${label}</p>` +
  `<p style="margin:4px 0 0;${FONT};font-size:28px;line-height:36px;font-weight:700;color:${RED};word-break:break-word">${value}</p>` +
  (note ? `<p style="margin:4px 0 0;${FONT};font-size:13px;line-height:20px;color:${CHARCOAL}">${note}</p>` : "") +
  `</td></tr></table>`, "4px 0 20px");
/** The main action. */
export const button = (label, link) => cell(
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="${RED}" style="background:${RED};border-radius:999px">` +
  `<a href="${link}" style="display:inline-block;padding:14px 28px;${FONT};font-size:15px;line-height:20px;font-weight:700;color:${WHITE};text-decoration:none">${label}</a></td></tr></table>`, "4px 0 20px");
/** A text link under or instead of the button. */
export const link = (label, url) => cell(`<p style="margin:0;${TEXT}"><a href="${url}" style="color:${RED};font-weight:700;text-decoration:underline">${label}</a></p>`, "0 0 16px");
/** Numbered or bulleted points. */
export const list = (items, tag = "ul") => cell(
  `<${tag} style="margin:0;padding:0 0 0 22px;${TEXT}">${items.map((x) => `<li style="margin:0 0 6px">${x}</li>`).join("")}</${tag}>`, "0 0 14px");
export const signoff = (words = "Warm regards,") => p(`${words}<br><strong>The Lakeview Stay team</strong>`);

/** A whole email. `preview` is the line shown after the subject in the inbox. */
export function page({ section, title, preview, body }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${title}</title>
<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;700&display=swap" rel="stylesheet">
<style>:root{color-scheme:light}@media (max-width:480px){.card{padding:28px 20px 12px!important}.edge{padding-left:8px!important;padding-right:8px!important}}</style>
</head>
<body style="margin:0;padding:0;background:${IVORY}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${preview}${"&#8199;&#847; ".repeat(40)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${IVORY}" style="background:${IVORY}">
<tr><td align="center" class="edge" style="padding:24px 16px 32px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px">
<tr><td style="border-bottom:2px solid ${RED}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td valign="middle"><a href="${SITE}" style="text-decoration:none;${FONT};font-size:16px;font-weight:700;color:${CHARCOAL}"><img src="${SITE}/brand/symbol-256.png" width="88" height="88" alt="Lakeview Stay" style="display:block;border:0;width:88px;height:88px"></a></td>
<td valign="middle" align="right" style="${FONT};font-size:13px;line-height:20px;font-weight:700;color:${CHARCOAL}">${section}</td>
</tr></table>
</td></tr>
<tr><td height="24" style="height:24px;font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td class="card" bgcolor="${WHITE}" style="background:${WHITE};border-radius:16px;padding:36px 36px 20px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${cell(`<h1 style="margin:0;${FONT};font-size:24px;line-height:32px;font-weight:700;color:${CHARCOAL}">${title}</h1>`, "0 0 16px")}
${body.join("\n")}
</table>
</td></tr>
<tr><td align="center" style="padding:24px 16px 0;${FONT};font-size:13px;line-height:22px;color:${CHARCOAL}">
<strong>Lakeview Stay</strong><br>Uttara, Dhaka, Bangladesh<br>
Call <a href="tel:+88${PHONE}" style="color:${CHARCOAL};text-decoration:underline">${PHONE}</a> or <a href="${WHATSAPP}" style="color:${CHARCOAL};text-decoration:underline">message us on WhatsApp</a><br>
<a href="${SITE}" style="color:${CHARCOAL};text-decoration:underline">lakeviewstay.space</a>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}
