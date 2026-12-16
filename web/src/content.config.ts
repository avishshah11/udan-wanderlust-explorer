import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";
import { HOTEL_TIERS } from "@udan/core/domain";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// One real quote the owner chose to publish (src/lib/real-quote.ts). Optional:
// without it the page shows no single price. Only real quotes, never estimates.
const realQuote = z
  .object({
    /** The quote's total in rupees, exactly as sent. */
    total: z.number().int().positive(),
    adults: z.number().int().min(1),
    children: z.number().int().min(0).default(0),
    nights: z.number().int().min(1).max(60),
    /** Departure city, e.g. "Vadodara". */
    from: z.string().min(2),
    /** Month of travel, YYYY-MM. */
    travelMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    flights: z.boolean(),
    hotel: z.enum(HOTEL_TIERS),
    /** The day the quote was sent, YYYY-MM-DD. */
    quoted: isoDate,
    /** The last day its price held, from the quote itself, YYYY-MM-DD. */
    validUntil: isoDate,
    /** The desk reference it came from, for checking. Never shown. */
    reference: z.string().regex(/^UDN-[A-Z0-9-]+$/).optional(),
  })
  .refine((q) => q.quoted <= new Date(Date.now() + 86_400_000).toISOString().slice(0, 10), { message: "realQuote.quoted is in the future" })
  .refine((q) => q.validUntil >= q.quoted, { message: "realQuote.validUntil is before the day it was quoted" })
  .refine((q) => q.travelMonth >= q.quoted.slice(0, 7), { message: "realQuote.travelMonth is before the month it was quoted" });

// One file per destination page. The slug (file name) must match the
// destinations.slug used by the pricing desk, so markup groups and rate-card
// bands line up. No made-up prices: bands come from the rate card at build
// time (src/lib/rate-card.ts), and realQuote is one real quote, dated.
const destinations = defineCollection({
  loader: glob({ pattern: "*.md", base: "./src/content/destinations" }),
  schema: z.object({
    name: z.string(),
    country: z.string(),
    domestic: z.boolean(),
    order: z.number().default(100),
    summary: z.string().max(220),
    bestMonths: z.array(z.number().int().min(1).max(12)).min(1),
    image: z.url(),
    imageAlt: z.string(),
    inclusions: z.array(z.string()).min(1),
    itinerary: z.array(z.object({ days: z.string(), plan: z.string() })).min(1),
    /** Questions travellers ask search engines and AI assistants, answered plainly (rendered with FAQPage data). */
    faqs: z.array(z.object({ q: z.string(), a: z.string() })).default([]),
    /** The date the facts on this page (visas, flights, seasons) were last checked, YYYY-MM-DD. */
    checked: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    /** One real quote with the day it was quoted, shown as "A real Udan quote: ..." (optional; never an estimate). */
    realQuote: realQuote.optional(),
  }),
});

// Travel guides (/blog). Every fact checked on a named date; no prices, no
// timing promises (the build guards apply to blog pages too).
const blog = defineCollection({
  loader: glob({ pattern: "*.md", base: "./src/content/blog" }),
  schema: z.object({
    title: z.string().max(110),
    description: z.string().max(200),
    published: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    updated: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    checked: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    image: z.url(),
    imageAlt: z.string(),
    /** Destination slugs this guide is about: linked at the end of the post. */
    destinations: z.array(z.string()).default([]),
    faqs: z.array(z.object({ q: z.string(), a: z.string() })).default([]),
  }),
});

export const collections = { destinations, blog };
