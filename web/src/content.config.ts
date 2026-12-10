import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

// One file per destination page. The slug (file name) must match the
// destinations.slug used by the pricing desk, so markup groups and rate-card
// bands line up. No prices here: bands come from the rate card at build time
// (src/lib/rate-card.ts).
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
