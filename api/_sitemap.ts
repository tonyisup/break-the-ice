import { absoluteSiteUrl } from "../src/config/site.js";

/** The site's fixed public pages, with their sitemap priority. */
const STATIC_PAGES: [path: string, priority: string][] = [
  ["/", "1.0"],
  ["/occasions", "0.9"],
  ["/about", "0.6"],
  ["/contact", "0.6"],
  ["/privacy", "0.3"],
  ["/terms", "0.3"],
  ["/cookies", "0.3"],
  ["/data-retention", "0.3"],
];
const OCCASION_PRIORITY = "0.8";

const escapeXml = (value: string) =>
  value.replace(/[<>&'"]/g, (char) => `&#${char.charCodeAt(0)};`);

/** The sitemap: the fixed pages, with each published occasion's page after /occasions. */
export const renderSitemap = (occasionSlugs: readonly string[]) => {
  const pages: [string, string][] = [];
  for (const page of STATIC_PAGES) {
    pages.push(page);
    if (page[0] === "/occasions") {
      for (const slug of occasionSlugs) {
        pages.push([`/occasions/${encodeURIComponent(slug)}`, OCCASION_PRIORITY]);
      }
    }
  }
  const urls = pages
    .map(
      ([path, priority]) =>
        `  <url>\n    <loc>${escapeXml(absoluteSiteUrl(path))}</loc>\n    <priority>${priority}</priority>\n  </url>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
};
