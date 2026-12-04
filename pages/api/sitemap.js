// GET /sitemap.xml (rewritten here in next.config.js).
//
// Lists only the pages meant for search: DigitBox's own writing and the main
// hubs. Video, game-player, profile and utility screens are noindex and are
// left out on purpose.
import { GUIDES } from "../../lib/guides";

export const config = { runtime: "edge" };

const SITE = "https://digitbox.dev";

const PAGES = [
  { path: "/", priority: "1.0" },
  { path: "/guides", priority: "0.9" },
  { path: "/games", priority: "0.8" },
  { path: "/about", priority: "0.6" },
  { path: "/misc", priority: "0.5" },
  { path: "/ai", priority: "0.5" },
  { path: "/changelog", priority: "0.4" },
  { path: "/privacy", priority: "0.2" },
  { path: "/terms", priority: "0.2" },
];

function isoDate(text) {
  const time = Date.parse(text || "");
  return Number.isFinite(time) ? new Date(time).toISOString().slice(0, 10) : "";
}

function entry(path, priority, lastmod) {
  return (
    "  <url><loc>" + SITE + path + "</loc>" +
    (lastmod ? "<lastmod>" + lastmod + "</lastmod>" : "") +
    "<priority>" + priority + "</priority></url>"
  );
}

export function sitemapXml() {
  const guides = GUIDES.map((guide) => entry("/guides/" + guide.slug, "0.8", isoDate(guide.updated)));
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...PAGES.map((page) => entry(page.path, page.priority, "")),
    ...guides,
    "</urlset>",
    "",
  ].join("\n");
}

export default function handler() {
  return new Response(sitemapXml(), {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=86400",
    },
  });
}
