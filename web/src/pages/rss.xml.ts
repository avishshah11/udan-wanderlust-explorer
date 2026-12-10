// /rss.xml: the travel guides as an RSS 2.0 feed (feed readers, search
// engines and AI assistants that follow feeds).
import type { APIRoute } from "astro";
import { getCollection } from "astro:content";
import { SITE } from "../lib/site";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const GET: APIRoute = async () => {
  const posts = (await getCollection("blog")).sort((a, b) => b.data.published.localeCompare(a.data.published));
  const items = posts
    .map((p) => {
      const url = `${SITE.url}/blog/${p.id}`;
      return `    <item>
      <title>${esc(p.data.title)}</title>
      <link>${url}</link>
      <guid isPermaLink="true">${url}</guid>
      <description>${esc(p.data.description)}</description>
      <pubDate>${new Date(`${p.data.published}T06:00:00Z`).toUTCString()}</pubDate>
    </item>`;
    })
    .join("\n");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Udan travel guides</title>
    <link>${SITE.url}/blog</link>
    <atom:link href="${SITE.url}/rss.xml" rel="self" type="application/rss+xml" />
    <description>Visa rules, seasons, new flights and day-by-day plans from Udan Tours and Travels, Vadodara.</description>
    <language>en-in</language>
${items}
  </channel>
</rss>
`;
  return new Response(xml, { headers: { "Content-Type": "application/rss+xml; charset=utf-8" } });
};
