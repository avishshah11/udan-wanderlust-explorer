// One real quote Udan sent for a destination, shown on its page with the date
// it was quoted (competitors move 5, 16 Dec 2026). Every competitor shows a
// "from ₹X" price that AI answers repeat; Udan never invents one, so this is
// a real quote the owner chose to publish, or nothing at all. The numbers come
// from the owner; the page only formats them.

import { formatInr } from "@udan/core/currency";
import { HOTEL_TIER_LABELS, type HotelTier } from "@udan/core/domain";
import { longDate } from "./dates";
import { MONTHS } from "./site";

export interface RealQuote {
  /** The quote's total in rupees, exactly as sent. */
  total: number;
  adults: number;
  children: number;
  nights: number;
  /** Departure city, e.g. "Vadodara". */
  from: string;
  /** Month of travel, YYYY-MM. */
  travelMonth: string;
  flights: boolean;
  hotel: HotelTier;
  /** The day the quote was sent, YYYY-MM-DD. */
  quoted: string;
  /** The last day its price held, YYYY-MM-DD (the quote's own validity). */
  validUntil: string;
  /** The desk reference it came from, for checking. Never shown. */
  reference?: string;
}

/** A quote older than this stops showing: an old price helps nobody. */
export const REAL_QUOTE_MAX_AGE_MONTHS = 12;

/** Whether the quote is recent enough to show on `now`'s date. */
export function realQuoteIsCurrent(q: RealQuote, now = new Date()): boolean {
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - REAL_QUOTE_MAX_AGE_MONTHS);
  return Date.parse(`${q.quoted}T12:00:00Z`) >= cutoff.getTime();
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "2 adults and 1 child" */
export function partyText(q: Pick<RealQuote, "adults" | "children">): string {
  const adults = plural(q.adults, "adult", "adults");
  return q.children > 0 ? `${adults} and ${plural(q.children, "child", "children")}` : adults;
}

const monthText = (ym: string) => {
  const [year, month] = ym.split("-");
  return `${MONTHS[Number(month) - 1]} ${year}`;
};

/** "₹1,04,800 for 2 adults (₹52,400 per adult)": per adult only when there are no children to split it with. */
export function priceText(q: RealQuote): string {
  const each = q.children === 0 && q.adults > 1 ? ` (${formatInr(Math.round(q.total / q.adults))} per adult)` : "";
  return `${formatInr(q.total)} for ${partyText(q)}${each}`;
}

/** "4 nights in Dubai in February 2027, from Vadodara, with flights and 4-star hotels" */
export function tripText(q: RealQuote, destination: string): string {
  return `${plural(q.nights, "night", "nights")} in ${destination} in ${monthText(q.travelMonth)}, from ${q.from}, ${
    q.flights ? "with flights" : "without flights"
  } and ${HOTEL_TIER_LABELS[q.hotel]} hotels`;
}

/** The whole quote as one plain sentence, for llms-full.txt and structured data. */
export function realQuoteSentence(q: RealQuote, destination: string): string {
  return `A real Udan quote: ${priceText(q)}, ${tripText(q, destination)}. Quoted on ${longDate(q.quoted)}, valid until ${longDate(q.validUntil)} for those dates.`;
}

/** The quote as a schema.org Offer, with its real dates: when it was made and until when its price held. */
export function realQuoteOffer(q: RealQuote, destination: string, pageUrl: string, sellerId: string) {
  return {
    "@type": "Offer",
    name: `A real Udan quote for ${destination}`,
    description: realQuoteSentence(q, destination),
    price: q.total,
    priceCurrency: "INR",
    validFrom: q.quoted,
    priceValidUntil: q.validUntil,
    eligibleQuantity: { "@type": "QuantitativeValue", value: q.adults + q.children, unitText: "travellers" },
    url: pageUrl,
    seller: { "@id": sellerId },
  };
}
