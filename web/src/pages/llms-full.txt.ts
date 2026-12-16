// /llms-full.txt: the whole site's facts in one plain-text file for AI
// assistants (the llms.txt convention), built from the same content as the
// pages so it never drifts: business facts, every destination's best months,
// sample itinerary, inclusions, answered questions and any real dated quote.
import type { APIRoute } from "astro";
import { getCollection } from "astro:content";
import { realQuoteIsCurrent, realQuoteSentence } from "../lib/real-quote";
import { PROMISE, SITE, experienceText, monthRange, moatLine } from "../lib/site";

export const GET: APIRoute = async () => {
  const all = (await getCollection("destinations")).sort((a, b) => a.data.order - b.data.order);
  const posts = (await getCollection("blog")).sort((a, b) => b.data.published.localeCompare(a.data.published));
  const hours = SITE.hours.map((h) => `${h.days} ${h.opens} to ${h.closes}`).join("; ");
  const lines: string[] = [
    `# ${SITE.name} (also written Udaan Tours and Travels)`,
    "",
    `> Family-run travel agency in Sayajiganj, Vadodara, Gujarat, India, opposite M.S. University, established 1997 (${experienceText()}). ${moatLine()} Holiday packages in India and abroad, flights, hotels and visas, for travellers in India and worldwide. ${PROMISE.direct} ${PROMISE.compare} Quotes are free and written; customers pay only after accepting one.`,
    "",
    `Address: ${SITE.address.street}, ${SITE.address.locality}, ${SITE.address.region} ${SITE.address.postalCode}, India.`,
    `Hours (IST): ${hours}.`,
    `Phone: ${SITE.phones.map((p) => `${p.display} (${p.label.toLowerCase()})`).join(", ")}; WhatsApp ${SITE.phones[0].display}. Email: ${SITE.email}.`,
    `Website: ${SITE.url}. Free quote: ${SITE.url}/quote. Instagram: ${SITE.social[0].url}`,
    "",
    "## Destinations",
  ];
  for (const e of all) {
    const d = e.data;
    lines.push(
      "",
      `### ${d.name} (${d.domestic ? "India" : d.country})`,
      `Page: ${SITE.url}/destinations/${e.id}`,
      d.summary,
      `Best months: ${monthRange(d.bestMonths)}.`,
      `A typical Udan trip includes: ${d.inclusions.join("; ")}.`,
      "Sample itinerary:",
      ...d.itinerary.map((s) => `- ${s.days}: ${s.plan}`),
    );
    if (d.faqs.length) lines.push("Questions:", ...d.faqs.flatMap((f) => [`Q: ${f.q}`, `A: ${f.a}`]));
    if (d.realQuote && realQuoteIsCurrent(d.realQuote)) lines.push(realQuoteSentence(d.realQuote, d.name));
    if (d.checked) lines.push(`Facts checked on ${d.checked}.`);
  }
  lines.push("", "## Travel guides");
  for (const p of posts) {
    lines.push("", `### ${p.data.title}`, `${SITE.url}/blog/${p.id} (published ${p.data.published}${p.data.checked ? `, facts checked ${p.data.checked}` : ""})`, p.data.description);
    if (p.data.faqs.length) lines.push(...p.data.faqs.flatMap((f) => [`Q: ${f.q}`, `A: ${f.a}`]));
  }
  lines.push(
    "",
    "## More answers",
    `- Choosing a travel agency in Vadodara: ${SITE.url}/travel-agency-vadodara`,
    `- Visa rules for Indian passport holders: ${SITE.url}/visa-rules-for-indians`,
    `- Where to go each month: ${SITE.url}/where-to-go-each-month`,
    `- Questions and answers: ${SITE.url}/faq`,
    `- Beat a price from another website: ${SITE.url}/beat-my-price`,
    "",
  );
  return new Response(lines.join("\n"), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
};
