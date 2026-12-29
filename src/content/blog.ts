// The blog's articles. To add one, copy an entry to the top of POSTS and change it.
// Text may contain links: [words](/page). Photos are files in public/ (exported apartment photos
// are /photos/{id}-1920.webp). Prices, sizes and guest numbers belong in a `compare` block, which
// reads them live, not in the text. tests/blog.test.ts checks links, photos and dates.

export type Block =
  | { h: string }
  | { p: string }
  | { list: string[] }
  | { photo: string; alt: string; width: number; height: number }
  | { compare: true };

export type Post = {
  slug: string;
  title: string;
  description: string;
  topic: string;
  /** Publication day, YYYY-MM-DD. */
  date: string;
  /** Set when an article is changed in substance. */
  updated?: string;
  cover: { src: string; alt: string };
  body: Block[];
};

const photo = (id: string, alt: string, w: number, h: number): Block => ({ photo: `/photos/${id}-1920.webp`, alt, width: w, height: h });

export const POSTS: Post[] = [
  {
    slug: "dhaka-airport-to-uttara",
    title: "Dhaka airport to Uttara: how to get to your apartment",
    description: "How far Uttara is from Hazrat Shahjalal International Airport, which ride to take, and what to have ready before you land.",
    topic: "Arriving",
    date: "2026-12-29",
    cover: { src: "/guide/uttara-street.webp", alt: "Uttara's main road at dusk beside the BNS Center, with buses, a CNG and the footbridge" },
    body: [
      { p: "Uttara is the closest part of Dhaka to Hazrat Shahjalal International Airport, so the last leg of your trip is a short one. Here is what to expect, and what is worth sorting out before you fly." },
      { h: "How long it takes" },
      { p: "Allow 10 to 25 minutes by car or CNG to either of our apartments. Our Sector 3 apartment is about 3 km from the airport, and on a clear road that is a drive of around 5 minutes. Traffic decides the rest: mornings and early evenings are the slowest." },
      photo("9fa363c2-b623-455b-aeb8-85c6e53ce25e", "Map of the route from the airport to our Sector 3 apartment, about 3 km", 1536, 1024),
      { h: "Which ride to take" },
      { list: [
        "Ride-hailing app: you see the price before you get in, and the driver follows the map. You need mobile data or Wi-Fi to book.",
        "Taxi or CNG from the terminal: no phone needed. Agree the fare before you set off.",
        "Pickup arranged with us: message us your flight number and arrival time, and we can help arrange one. This is the easiest choice with children or several suitcases.",
      ] },
      { h: "Before you land" },
      { list: [
        "Look for our arrival email. We send it 12 hours before check-in, with the address, a map pin, entry instructions and the Wi-Fi details.",
        "Save the map pin or take a screenshot, in case you have no signal at the airport. Dhaka addresses can be confusing, and a pin is quicker to follow.",
        "Carry some taka in small notes. Rickshaws and small shops may not take cards.",
      ] },
      { h: "Arriving early or leaving late" },
      { p: "Check-in is from 1 PM and check-out is by 11 AM. If your flight lands in the early morning or leaves at night, tell us when you book. Whether we can be flexible depends on who is staying before and after you, so it is best to ask early." },
      { h: "Going on into the city" },
      { p: "Metro Line 6 runs from Uttara to Agargaon, Farmgate and Motijheel, above the traffic. The stations are 5 to 15 minutes from the apartments by rickshaw or ride-hailing. Our [Uttara guide](/uttara) has more on getting around." },
      { p: "Know your dates already? [See both apartments](/properties) and check which nights are free." },
    ],
  },
  {
    slug: "sector-3-uttara-on-foot",
    title: "Sector 3, Uttara on foot: the lake, food and groceries",
    description: "What is within an eight-minute walk of our lakeside apartment in Sector 3, Uttara: a lakeside path, restaurants, a bakery and three supermarkets.",
    topic: "Neighbourhood",
    date: "2026-12-29",
    cover: { src: "/photos/f9576514-0e58-4ac5-9c1d-0b6d5bc8b746-1920.webp", alt: "Tree-lined walking path by the lake in Sector 3, Uttara" },
    body: [
      { p: "You can get through a good few days in Sector 3 without a car. Our [Dollevera apartment](/properties/dollevera-sector-3) stands beside the lake, and everything below is eight minutes away or less on foot." },
      { h: "Start with the lake" },
      { p: "A paved, tree-lined path runs beside the water. It is a good place for a morning walk or a slow evening one." },
      photo("930d0676-7d49-426f-98d1-67969c7abc85", "The lake in front of the building, with trees along the bank", 1086, 1448),
      { h: "Eating out" },
      { list: [
        "La Mirchi Eatery & Cafe: about 30 seconds from the door.",
        "La Bamba Restaurant: 1 minute.",
        "Kavazo Bakery & Patisserie: 3 minutes, for cakes and pastries.",
      ] },
      photo("be462b35-4013-4f35-a2ee-a28227c150ad", "La Mirchi Eatery & Cafe in Sector 3, Uttara", 1536, 1024),
      { p: "Many restaurants in the area close by late evening. If you arrive late, food delivery apps cover Uttara too." },
      { h: "Groceries" },
      { list: [
        "Seoul Mart: 5 minutes, for Korean, Chinese and Japanese groceries.",
        "Meena Bazar and Agora: 8 minutes, for the weekly shop.",
      ] },
      photo("ed9a1676-eab6-42f0-82ad-68438aa82bdb", "Seoul Mart, a Korean, Chinese and Japanese supermarket in Sector 3", 1536, 1024),
      { p: "The apartment has a full kitchen with a gas stove, a microwave and a large refrigerator, so cooking for the family is easy." },
      { h: "Going further" },
      { p: "Rickshaws are handy for short hops, and the metro is a short ride away. Our [Uttara guide](/uttara) covers the other sectors and the way into central Dhaka." },
    ],
  },
  {
    slug: "sector-3-or-sector-10",
    title: "Sector 3 or Sector 10: which apartment suits you?",
    description: "Our two furnished apartments in Uttara compared: location, bathrooms, work space, extras, size and price, to help you choose.",
    topic: "Choosing",
    date: "2026-12-29",
    cover: { src: "/photos/ffdf9964-c64a-423d-995d-03435d75cef5-1920.webp", alt: "Living room with sofas and a smart TV in the Sector 3 apartment" },
    body: [
      { p: "We have two apartments in Uttara. Both have three bedrooms, three bathrooms, a full kitchen, air conditioning and parking, so the choice comes down to a few differences." },
      { h: "Side by side" },
      { compare: true },
      { h: "Choose Sector 3 if…" },
      { list: [
        "You want cafés, a bakery and supermarkets [a few minutes' walk away](/blog/sector-3-uttara-on-foot).",
        "You will be working. Two of the bedrooms have a desk, and one of the balconies has a desk chair and a bean bag for a change of view.",
        "You are travelling with teenagers. There is a PlayStation 4 with games as well as Netflix.",
        "You have an early or late flight: it is about 3 km from the airport.",
      ] },
      photo("4e8fee5e-4492-453b-90da-d89b0cbadeaa", "Balcony with a green view in the Sector 3 apartment", 1536, 1024),
      { h: "Choose Sector 10 if…" },
      { list: [
        "You are two couples, or a family with grandparents. Two of the bedrooms have their own attached bathroom.",
        "You would like a bathtub.",
        "You like a run or a walk in the morning. A green path passes right in front of the building.",
        "You like going out for breakfast. Shahi Bangla (শাহী বাংলা), a local spot for Bangladeshi food, is nearby at Sarkar Market on Road 1. It sometimes cooks a Chattogram-style mezban, and it delivers across Uttara.",
      ] },
      photo("e706b09e-95f2-4fb4-9904-1380e3a504b9", "Jogging and walking path in front of the Sector 10 apartment", 1086, 1448),
      { h: "The same at both" },
      { p: "Check-in is from 1 PM and check-out by 11 AM. Neither apartment allows smoking inside, parties or events, and quiet hours are 10 PM to 7 AM." },
      { p: "Still not sure? Look at the photos and free dates for [Sector 3](/properties/dollevera-sector-3) and [Sector 10](/properties/uttara-apartment-2), or send us a message and tell us who is coming." },
    ],
  },
];

/** Newest first; articles dated in the future wait until that day (Dhaka time). */
export function publishedPosts(today: string): Post[] {
  return POSTS.filter((p) => p.date <= today).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

/** Reading time in whole minutes, at 200 words a minute. */
export function readingMinutes(p: Post): number {
  const text = p.body.map((b) => ("h" in b ? b.h : "p" in b ? b.p : "list" in b ? b.list.join(" ") : "")).join(" ");
  return Math.max(1, Math.round(text.split(/\s+/).length / 200));
}
