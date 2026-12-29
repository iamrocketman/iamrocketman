import { SITE, button, h2, highlight, link, list, p, page, rows, signoff } from "./layout.mjs";

// Every Lakeview Stay email in Resend. {{{NAME}}} is filled in when an email is sent. A value
// without a fallback is required: Resend refuses to send the email if it is missing.
// Resend does NOT escape values: HTML-escape anything a guest typed (name, message, TrxID) before
// sending. A value can be at most 2,000 characters, and a template name at most 50.

const HELLO = "Lakeview Stay <hello@lakeviewstay.space>";
const BOOKING = "Lakeview Stay <booking@lakeviewstay.space>";
const ADMIN = "Lakeview Stay <admin@lakeviewstay.space>";

/** Example values: used for previews and tests, never sent to guests. */
const SAMPLE = {
  GUEST_NAME: "Rahim", REFERENCE: "LS-7K4M9QXZ", PROPERTY_NAME: "Floretta Apartments, Sector 10",
  CHECK_IN: "Fri 12 Feb 2027, from 1:00 PM", CHECK_OUT: "Mon 15 Feb 2027, by 11:00 AM", STAY: "3 nights, 2 guests", TOTAL: "৳16,000",
  AMOUNT_DUE: "৳16,000", PAY_AT_CHECK_IN: "Nothing", PAY_BEFORE: "9:00 PM, Sat 6 Feb", PAY_TO: "bKash, Nagad or Upay (Send Money): 01XXXXXXXXX",
  PAY_LINK: `${SITE}/booking/status`, BOOKING_LINK: `${SITE}/booking/status`, METHOD: "bKash", SENDER_NUMBER: "01XXXXXXXXX", TRX_ID: "ABC1234XYZ", AMOUNT_PAID: "৳16,000",
  ADDRESS: "House 1, Road 1A, Sector 10, Uttara, Dhaka", MAP_LINK: "https://www.google.com/maps/search/?api=1&query=23.879215,90.387773",
  HOUSE_RULES: "No smoking inside. No parties. Quiet hours 10 PM to 7 AM.", NOTE: "The apartment is closed for repairs that week.",
  FLAT: "Flat 4B, 4th floor", GETTING_IN: "Show this email to the security guard.", WIFI_NAME: "Example Wi-Fi", WIFI_PASSWORD: "example-password",
  REVIEW_LINK: `${SITE}/reviews`, REFUND: "৳16,000 (100%)", REFUND_AMOUNT: "৳16,000", NEW_CHECK_IN: "Fri 19 Feb 2027, from 1:00 PM", NEW_CHECK_OUT: "Mon 22 Feb 2027, by 11:00 AM",
  OLD_DATES: "12 to 15 Feb 2027", CURRENT_DATES: "12 to 15 Feb 2027", REQUESTED_DATES: "19 to 22 Feb 2027", PRICE_CHANGE: "The price stays the same.", DIFFERENCE: "৳5,000",
  ACTION_LINK: `${SITE}/account`, SUBJECT: "About your stay in February", TITLE: "About your stay", MESSAGE: "Your parking space is ready. Please give the guard your car number when you arrive.",
  BUTTON_LABEL: "View my booking", BUTTON_LINK: `${SITE}/booking/status`, DETAILS: "Rahim, Floretta Apartments, 12 to 15 Feb 2027, 2 guests.",
};

const FALLBACK = {
  GUEST_NAME: "guest",
  PAY_AT_CHECK_IN: "Nothing",
  HOUSE_RULES: "See the apartment page on our website.",
  NOTE: "Reply to this email if you have any questions.",
  FLAT: "We will tell you on WhatsApp",
  GETTING_IN: "Call or WhatsApp us when you arrive",
  WIFI_NAME: "Ask us when you arrive",
  WIFI_PASSWORD: "Ask us when you arrive",
  BOOKING_LINK: `${SITE}/booking/status`,
  PRICE_CHANGE: "You can see the new total on your booking page.",
  BUTTON_LABEL: "Visit our website",
  BUTTON_LINK: SITE,
};

const dear = (text) => p(`Dear {{{GUEST_NAME}}}, ${text}`);
const NUMBER = ["Booking number", "{{{REFERENCE}}}"], HOME = ["Apartment", "{{{PROPERTY_NAME}}}"];
const stay = [NUMBER, HOME, ["Check-in", "{{{CHECK_IN}}}"], ["Check-out", "{{{CHECK_OUT}}}"], ["Stay", "{{{STAY}}}"]];
const viewBooking = button("View my booking", "{{{BOOKING_LINK}}}");

const T = [
  // ------------------------------------------------------------ booking and payment
  { alias: "lakeview-booking-request-received", name: "Booking request received", from: BOOKING,
    subject: "Booking request received – {{{REFERENCE}}}", preview: "We will check your dates and email you a payment link.",
    title: "We received your booking request",
    body: [
      dear("thank you for choosing Lakeview Stay. We will check your request and, if the dates are free, email you a link to pay {{{AMOUNT_DUE}}} and secure them. The dates are not reserved until then."),
      rows([...stay, ["Total", "{{{TOTAL}}}"]]), button("Check my request", "{{{BOOKING_LINK}}}"),
      p("Keep your booking number. You need it, with your email address, to check your request."), signoff()] },
  { alias: "lakeview-payment-needed", name: "Payment needed", from: BOOKING,
    subject: "Payment needed to confirm {{{REFERENCE}}}", preview: "Your dates are available. Pay before {{{PAY_BEFORE}}} to confirm.",
    title: "Your dates are available. Please pay to confirm.",
    body: [
      dear("we have approved your request for {{{PROPERTY_NAME}}} and we are holding the dates for you."),
      highlight("Pay now", "{{{AMOUNT_DUE}}}", "Before {{{PAY_BEFORE}}}"), button("Pay now", "{{{PAY_LINK}}}"),
      list(["Open the payment page. If you have a coupon code, apply it there first.", "Send the money to {{{PAY_TO}}}.", "Enter your transaction ID (TrxID) on the same page."], "ol"),
      rows([...stay, ["Total", "{{{TOTAL}}}"], ["Pay at check-in", "{{{PAY_AT_CHECK_IN}}}"]]),
      p("If we don't receive your payment in time, the dates are released."), signoff()] },
  { alias: "lakeview-payment-reminder", name: "Payment reminder", from: BOOKING,
    subject: "Reminder: payment for {{{REFERENCE}}}", preview: "We are still holding your dates until {{{PAY_BEFORE}}}.",
    title: "Reminder: please pay to keep your dates",
    body: [
      dear("we are still holding {{{PROPERTY_NAME}}} for you, but we have not received your payment yet."),
      highlight("Amount due", "{{{AMOUNT_DUE}}}", "Before {{{PAY_BEFORE}}}"),
      p("Please pay and enter your TrxID using the link in our earlier email, or sign in to your account."), button("Open my account", `${SITE}/account`), rows(stay),
      p("If your payment does not arrive in time, the dates are released."), signoff()] },
  { alias: "lakeview-payment-details-received", name: "Payment details received", from: BOOKING,
    subject: "We received your payment details – {{{REFERENCE}}}", preview: "We are checking your payment. Your dates stay held.",
    title: "Thank you, we are checking your payment",
    body: [
      dear("we received your {{{METHOD}}} payment details for {{{PROPERTY_NAME}}}. We check every payment, usually within a few hours, and will email you as soon as your booking is confirmed. Your dates stay held while we check."),
      rows([["Amount sent", "{{{AMOUNT_PAID}}}"], ["Sent by", "{{{METHOD}}}"], ["From number", "{{{SENDER_NUMBER}}}"], ["Transaction ID", "{{{TRX_ID}}}"], NUMBER, ["Check-in", "{{{CHECK_IN}}}"], ["Check-out", "{{{CHECK_OUT}}}"]]),
      p("Keep this email as your record."), signoff()] },
  { alias: "lakeview-payment-not-verified", name: "Payment not verified", from: BOOKING,
    subject: "Payment not verified – {{{REFERENCE}}}", preview: "Please check your transaction ID and submit it again.",
    title: "We could not verify your payment",
    body: [
      dear("we could not find a payment matching the transaction ID you gave for {{{REFERENCE}}}. Please check the TrxID and the amount, then submit them again."),
      highlight("Amount due", "{{{AMOUNT_DUE}}}", "Your dates are held until {{{PAY_BEFORE}}}"), button("Submit payment again", "{{{PAY_LINK}}}"), rows(stay),
      p("Need help? Reply to this email, or call or WhatsApp us."), signoff()] },
  { alias: "lakeview-booking-confirmed", name: "Booking confirmed", from: BOOKING,
    subject: "Booking confirmed – your booking number is {{{REFERENCE}}}", preview: "Your stay at {{{PROPERTY_NAME}}} is confirmed.",
    title: "Your booking is confirmed",
    body: [
      dear("your stay at {{{PROPERTY_NAME}}} is confirmed. We can't wait to welcome you."),
      highlight("Your booking number", "{{{REFERENCE}}}", "You need it, with your email address, to check your booking."), viewBooking,
      h2("Your stay"), rows([HOME, ["Address", "{{{ADDRESS}}}"], ["Check-in", "{{{CHECK_IN}}}"], ["Check-out", "{{{CHECK_OUT}}}"], ["Stay", "{{{STAY}}}"], ["House rules", "{{{HOUSE_RULES}}}"]]),
      link("Open the address in Google Maps", "{{{MAP_LINK}}}"),
      h2("Payment"), rows([["Total for your stay", "{{{TOTAL}}}"], ["Paid", "{{{AMOUNT_PAID}}}"], ["To pay at check-in", "{{{PAY_AT_CHECK_IN}}}"]]),
      h2("What happens next"),
      list(["12 hours before check-in we email you how to get in and the Wi-Fi details.", "Bring the photo ID you shared when booking. We check it at the door.", "Need to change something? Reply to this email with your booking number."], "ol"),
      signoff("See you soon,")] },

  // ------------------------------------------------------------ requests that did not go ahead
  { alias: "lakeview-request-not-accepted", name: "Request not accepted", from: BOOKING,
    subject: "Booking request not accepted – {{{REFERENCE}}}", preview: "Nothing has been charged.",
    title: "We can't accept your request",
    body: [dear("we are sorry, but we can't accept your booking request for {{{PROPERTY_NAME}}} for these dates. Nothing has been charged."), p("{{{NOTE}}}"), rows(stay), button("Choose other dates", `${SITE}/properties`), signoff()] },
  { alias: "lakeview-request-expired", name: "Request expired", from: BOOKING,
    subject: "About your request {{{REFERENCE}}}", preview: "Your request has been closed. Nothing has been charged.",
    title: "We could not reply to your request in time",
    body: [dear("we are sorry. We were not able to reply to your request for {{{PROPERTY_NAME}}} in time, so it has been closed. Nothing has been charged."), rows(stay), p("If you still want to stay, please send a new request or call us."), button("Send a new request", `${SITE}/properties`), signoff()] },
  { alias: "lakeview-request-withdrawn", name: "Request withdrawn", from: BOOKING,
    subject: "Request withdrawn – {{{REFERENCE}}}", preview: "You don't need to do anything else.",
    title: "Your request has been withdrawn",
    body: [dear("you withdrew your booking request for {{{PROPERTY_NAME}}}. You don't need to do anything else."), rows(stay), p("We hope to host you another time."), signoff()] },
  { alias: "lakeview-booking-released", name: "Booking released, not paid", from: BOOKING,
    subject: "Booking released – {{{REFERENCE}}}", preview: "We did not receive your payment in time.",
    title: "Your booking was released",
    body: [dear("we did not receive your payment for {{{REFERENCE}}} in time, so the dates have been released."), rows(stay), p("If you already paid, please contact us right away with your TrxID."), button("Choose dates again", `${SITE}/properties`), signoff()] },

  // ------------------------------------------------------------ the stay
  { alias: "lakeview-check-in-details", name: "Check-in details", from: BOOKING,
    subject: "Check-in details for {{{PROPERTY_NAME}}}", preview: "The address, how to get in and the Wi-Fi details.",
    title: "Your address and check-in details",
    body: [
      dear("your stay at {{{PROPERTY_NAME}}} starts soon. Here is everything you need to find the apartment and get in. Please keep this email private."),
      rows([NUMBER, ["Address", "{{{ADDRESS}}}"], ["Flat", "{{{FLAT}}}"], ["Getting in", "{{{GETTING_IN}}}"], ["Wi-Fi name", "{{{WIFI_NAME}}}"], ["Wi-Fi password", "{{{WIFI_PASSWORD}}}"], ["Check-in", "{{{CHECK_IN}}}"], ["Check-out", "{{{CHECK_OUT}}}"], ["To pay at check-in", "{{{PAY_AT_CHECK_IN}}}"], ["House rules", "{{{HOUSE_RULES}}}"]]),
      button("Open in Google Maps", "{{{MAP_LINK}}}"), p("Can't find the apartment? Call or WhatsApp us and we will help. Have a comfortable stay!"), signoff()] },
  { alias: "lakeview-check-out-reminder", name: "Check-out reminder", from: BOOKING,
    subject: "Check-out reminder – {{{PROPERTY_NAME}}}", preview: "Your check-out is {{{CHECK_OUT}}}.",
    title: "A reminder about your check-out",
    body: [
      dear("we hope you are enjoying {{{PROPERTY_NAME}}}."), highlight("Your check-out", "{{{CHECK_OUT}}}"),
      h2("Before you leave"), list(["Switch off the lights, fans and air conditioning.", "Close the windows and the balcony door.", "Lock the door. If you were given keys, hand them back.", "Take a last look for chargers, passports and clothes."]),
      p("Want to stay longer or leave a little later? Message us on WhatsApp and we will check if the apartment is free."), p("Booking number: <strong>{{{REFERENCE}}}</strong>"), signoff("Safe travels,")] },
  { alias: "lakeview-review-request", name: "Review request", from: BOOKING,
    subject: "How was your stay at {{{PROPERTY_NAME}}}?", preview: "It takes a minute: a star rating and a few words.",
    title: "How was your stay?",
    body: [dear("thank you for staying at {{{PROPERTY_NAME}}}. Would you tell us how it went? It takes a minute: choose a star rating and write a few words. With your permission we may show it on our website."), button("Write a review", "{{{REVIEW_LINK}}}"), p("This link is just for your stay (booking {{{REFERENCE}}})."), signoff()] },

  // ------------------------------------------------------------ changes, cancellations, refunds
  { alias: "lakeview-booking-cancelled", name: "Booking cancelled by us", from: BOOKING,
    subject: "Booking cancelled – {{{REFERENCE}}}", preview: "Your booking at {{{PROPERTY_NAME}}} has been cancelled.",
    title: "Your booking has been cancelled",
    body: [dear("your booking at {{{PROPERTY_NAME}}} has been cancelled."), p("{{{NOTE}}}"), rows(stay), p("If you think this is a mistake, please contact us."), signoff()] },
  { alias: "lakeview-guest-cancellation", name: "Booking cancelled by the guest", from: BOOKING,
    subject: "Booking cancelled – {{{REFERENCE}}}", preview: "Your booking is cancelled, as you asked.",
    title: "Your booking is cancelled",
    body: [
      dear("as you asked, your booking at {{{PROPERTY_NAME}}} is cancelled."), rows([...stay, ["Refund", "{{{REFUND}}}"]]),
      p("If a refund is due, we send it by bKash, Nagad or Upay to the number you paid from, usually within 3 working days, and email you when it is sent."), viewBooking, p("We hope to host you another time."), signoff()] },
  { alias: "lakeview-refund-sent", name: "Refund sent", from: BOOKING,
    subject: "Refund sent – {{{REFERENCE}}}", preview: "We have sent {{{REFUND_AMOUNT}}} by {{{METHOD}}}.",
    title: "Your refund is on its way",
    body: [dear("we have sent your refund for {{{PROPERTY_NAME}}}."), highlight("Refund", "{{{REFUND_AMOUNT}}}", "Sent by {{{METHOD}}}"), p("{{{NOTE}}}"), p("If it has not arrived within a day, please contact us with your booking number, <strong>{{{REFERENCE}}}</strong>."), viewBooking, signoff()] },
  { alias: "lakeview-new-dates-held", name: "New dates held, payment needed", from: BOOKING,
    subject: "Pay {{{DIFFERENCE}}} to confirm your new dates – {{{REFERENCE}}}", preview: "We are holding your new dates until {{{PAY_BEFORE}}}.",
    title: "Your new dates are held",
    body: [
      dear("we are holding {{{REQUESTED_DATES}}} at {{{PROPERTY_NAME}}} for you. The new stay costs more, so please pay the difference by bKash, Nagad or Upay and enter the transaction ID on your booking page."),
      highlight("Difference to pay", "{{{DIFFERENCE}}}", "Before {{{PAY_BEFORE}}}"), button("Pay and confirm", "{{{PAY_LINK}}}"), rows([NUMBER, ["New dates", "{{{REQUESTED_DATES}}}"], ["Current dates", "{{{CURRENT_DATES}}}"]]),
      p("Until we confirm, your current dates stay as they are. If you change your mind, you can withdraw the change on your booking page."), signoff()] },
  { alias: "lakeview-new-dates-confirmed", name: "New dates confirmed", from: BOOKING,
    subject: "New dates confirmed – {{{REFERENCE}}}", preview: "Your stay has moved to your new dates.",
    title: "Your new dates are confirmed",
    body: [
      dear("your stay at {{{PROPERTY_NAME}}} has moved to your new dates. {{{PRICE_CHANGE}}}"),
      rows([NUMBER, HOME, ["Check-in", "{{{NEW_CHECK_IN}}}"], ["Check-out", "{{{NEW_CHECK_OUT}}}"], ["Before", "{{{OLD_DATES}}}"], ["New total", "{{{TOTAL}}}"], ["To pay at check-in", "{{{PAY_AT_CHECK_IN}}}"]]), viewBooking,
      p("We will email you the check-in details 12 hours before your new check-in."), signoff()] },
  { alias: "lakeview-date-change-not-made", name: "Date change not made", from: BOOKING,
    subject: "Date change not made – {{{REFERENCE}}}", preview: "Your booking stays on {{{CURRENT_DATES}}}.",
    title: "We could not change your dates",
    body: [dear("we could not move your stay at {{{PROPERTY_NAME}}} to {{{REQUESTED_DATES}}}. Your booking stays as it was."), rows([NUMBER, HOME, ["Your dates", "{{{CURRENT_DATES}}}"]]), p("If you sent money for the change, we will return it. Please contact us if you have questions."), viewBooking, signoff()] },

  // ------------------------------------------------------------ guest accounts
  { alias: "lakeview-confirm-email", name: "Confirm your email", from: HELLO,
    subject: "Confirm your Lakeview Stay account", preview: "One click to finish creating your account.",
    title: "Confirm your email",
    body: [dear("welcome to Lakeview Stay. Please confirm your email address to finish creating your account."), button("Confirm email", "{{{ACTION_LINK}}}"), p("This link expires in 24 hours. If you didn't create an account, you can ignore this email."), signoff()] },
  { alias: "lakeview-reset-password", name: "Reset your password", from: HELLO,
    subject: "Reset your Lakeview Stay password", preview: "This link works once and expires in 1 hour.",
    title: "Reset your password",
    body: [dear("we received a request to reset your Lakeview Stay password."), button("Choose a new password", "{{{ACTION_LINK}}}"), p("This link expires in 1 hour and can be used once. If you didn't ask for this, you can ignore this email. Your password won't change."), signoff()] },
  { alias: "lakeview-already-registered", name: "You already have an account", from: HELLO,
    subject: "Your Lakeview Stay account", preview: "You already have an account with this email.",
    title: "You already have an account",
    body: [dear("someone (probably you) tried to create a Lakeview Stay account with this email, but you already have one."), button("Sign in", `${SITE}/account/login`), link("Forgot your password? Reset it", `${SITE}/account/forgot`), signoff()] },
  { alias: "lakeview-welcome", name: "Welcome", from: HELLO,
    subject: "Welcome to Lakeview Stay", preview: "Your account is ready.",
    title: "Your account is ready",
    body: [dear("welcome to Lakeview Stay. Your email is confirmed. From your account you can see your bookings, pay for approved requests and leave a review after your stay."), button("Browse apartments", `${SITE}/properties`), p("Questions about a stay? Just reply to this email."), signoff()] },

  // ------------------------------------------------------------ anything else
  { alias: "lakeview-booking-message", name: "Message about a booking", from: BOOKING,
    subject: "{{{SUBJECT}}} – {{{REFERENCE}}}", preview: "A message about your booking.",
    title: "{{{TITLE}}}",
    body: [p("Dear {{{GUEST_NAME}}},"), p("{{{MESSAGE}}}"), rows(stay), viewBooking, p("Questions? Just reply to this email."), signoff()] },
  { alias: "lakeview-general-message", name: "General message", from: HELLO,
    subject: "{{{SUBJECT}}}", preview: "A message from Lakeview Stay.",
    title: "{{{TITLE}}}",
    body: [p("Dear {{{GUEST_NAME}}},"), p("{{{MESSAGE}}}"), button("{{{BUTTON_LABEL}}}", "{{{BUTTON_LINK}}}"), signoff()] },
  { alias: "lakeview-host-notice", name: "Host notice", from: ADMIN,
    subject: "{{{SUBJECT}}}", preview: "Open Admin to see the details.",
    title: "{{{TITLE}}}",
    body: [p("{{{DETAILS}}}"), button("Open in Admin", "{{{ACTION_LINK}}}")] },
];

const SECTION = { [BOOKING]: "Your booking", [HELLO]: "Lakeview Stay", [ADMIN]: "Host notice" };

/**
 * Ready for Resend: name, alias, sender, subject, HTML and the values each one needs.
 */
export const TEMPLATES = T.map((t) => {
  const html = page({ section: SECTION[t.from], title: t.title, preview: t.preview, body: t.body });
  const keys = [...new Set([...`${t.subject} ${html}`.matchAll(/\{\{\{(\w+)\}\}\}/g)].map((m) => m[1]))];
  const unknown = keys.filter((k) => !(k in SAMPLE));
  if (unknown.length) throw new Error(`${t.alias}: no example value for ${unknown.join(", ")}`);
  return {
    alias: t.alias, name: `Lakeview Stay - ${t.name}`, from: t.from, reply_to: "hello@lakeviewstay.space", subject: t.subject, html,
    variables: keys.map((key) => ({ key, type: "string", ...(key in FALLBACK ? { fallback_value: FALLBACK[key] } : {}) })),
    sample: Object.fromEntries(keys.map((k) => [k, SAMPLE[k]])),
  };
});

export const fill = (text, values) => text.replace(/\{\{\{(\w+)\}\}\}/g, (_, k) => values[k]);
