import type { FeedItem, Source } from "./types";

/**
 * Lightweight RSS/Atom parser that works in Cloudflare Workers.
 * Uses fetch + DOMParser-style XML parsing without Node.js dependencies.
 */

function normalizeUrl(url: string): string {
  try {
    const u = new URL(url);
    const removeParams = [
      "utm_source", "utm_medium", "utm_campaign", "utm_term",
      "utm_content", "ref", "source",
    ];
    removeParams.forEach((p) => u.searchParams.delete(p));
    return u.toString().replace(/\/+$/, "");
  } catch {
    return url.replace(/\/+$/, "");
  }
}

export function hashUrl(url: string): string {
  const normalized = normalizeUrl(url);
  let hash = 0;
  for (let i = 0; i < normalized.length; i++) {
    const char = normalized.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
}

function getTagContent(xml: string, tagName: string): string {
  // Handle CDATA and regular content
  const patterns = [
    new RegExp(`<${tagName}[^>]*><!\\[CDATA\\[([\\s\\S]*?)\\]\\]></${tagName}>`, "i"),
    new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)</${tagName}>`, "i"),
  ];
  for (const pattern of patterns) {
    const match = xml.match(pattern);
    if (match) return match[1].trim();
  }
  return "";
}

function getAttrValue(xml: string, tagName: string, attrName: string): string {
  const pattern = new RegExp(`<${tagName}[^>]*${attrName}=["']([^"']*)["']`, "i");
  const match = xml.match(pattern);
  return match?.[1] || "";
}

function parseDate(dateStr: string): string {
  if (!dateStr) return new Date().toISOString();
  try {
    const d = new Date(dateStr);
    return isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
  } catch {
    return new Date().toISOString();
  }
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'");
}

function stripHtml(html: string): string {
  return decodeHtmlEntities(
    html.replace(/<[^>]*>/g, "")
  )
    .replace(/\s+/g, " ")
    .trim();
}

function extractImageFromContent(content: string): string | undefined {
  const match = content.match(/<img[^>]+src=["']([^"']+)["']/);
  return match?.[1];
}

function extractEngagement(itemXml: string, description: string): number {
  // HN: "X points" in description
  const hnPoints = description.match(/(\d+)\s*points?/i);
  if (hnPoints) return parseInt(hnPoints[1], 10);

  // Reddit: upvotes in score tag or description
  const score = getTagContent(itemXml, "score");
  if (score) return parseInt(score, 10) || 0;

  // Qiita/Zenn: LGTM, likes in hatena:bookmarkcount or similar
  const bookmarks = getTagContent(itemXml, "hatena:bookmarkcount");
  if (bookmarks) return parseInt(bookmarks, 10) || 0;

  // slash:comments or comments count
  const comments = getTagContent(itemXml, "slash:comments");
  if (comments) return parseInt(comments, 10) || 0;

  return 0;
}

function parseRssItems(xml: string): FeedItem[] {
  const items: FeedItem[] = [];
  const itemRegex = /<item[\s>]([\s\S]*?)<\/item>/gi;
  let match;

  while ((match = itemRegex.exec(xml)) !== null) {
    const itemXml = match[1];
    const title = stripHtml(getTagContent(itemXml, "title"));
    const link = decodeHtmlEntities(getTagContent(itemXml, "link") || getAttrValue(itemXml, "link", "href"));
    const description = getTagContent(itemXml, "description") ||
      getTagContent(itemXml, "content:encoded") ||
      getTagContent(itemXml, "summary");
    const author = getTagContent(itemXml, "dc:creator") ||
      getTagContent(itemXml, "author") ||
      getTagContent(itemXml, "creator");
    const pubDate = getTagContent(itemXml, "pubDate") ||
      getTagContent(itemXml, "dc:date") ||
      getTagContent(itemXml, "published") ||
      getTagContent(itemXml, "updated");
    const thumbnail = getAttrValue(itemXml, "media:thumbnail", "url") ||
      getAttrValue(itemXml, "media:content", "url") ||
      getAttrValue(itemXml, "enclosure", "url") ||
      extractImageFromContent(description);

    if (title && link) {
      const strippedDesc = stripHtml(description).slice(0, 500);
      items.push({
        title,
        link: normalizeUrl(link),
        description: strippedDesc,
        author: author || undefined,
        pubDate: parseDate(pubDate),
        thumbnail: thumbnail || undefined,
        engagement: extractEngagement(itemXml, strippedDesc),
      });
    }
  }

  return items;
}

function parseAtomEntries(xml: string): FeedItem[] {
  const items: FeedItem[] = [];
  const entryRegex = /<entry[\s>]([\s\S]*?)<\/entry>/gi;
  let match;

  while ((match = entryRegex.exec(xml)) !== null) {
    const entryXml = match[1];
    const title = stripHtml(getTagContent(entryXml, "title"));
    const link = getAttrValue(entryXml, 'link[^>]*rel="alternate"', "href") ||
      getAttrValue(entryXml, "link", "href");
    const description = getTagContent(entryXml, "summary") ||
      getTagContent(entryXml, "content");
    const author = getTagContent(entryXml, "name"); // Inside <author><name>
    const pubDate = getTagContent(entryXml, "published") ||
      getTagContent(entryXml, "updated");

    if (title && link) {
      const strippedDesc = stripHtml(description).slice(0, 500);
      items.push({
        title,
        link: normalizeUrl(link),
        description: strippedDesc,
        author: author || undefined,
        pubDate: parseDate(pubDate),
        engagement: extractEngagement(entryXml, strippedDesc),
      });
    }
  }

  return items;
}

export async function fetchFeed(source: Source): Promise<FeedItem[]> {
  try {
    const response = await fetch(source.feed_url, {
      headers: { "User-Agent": "TechHub/1.0" },
      signal: AbortSignal.timeout(15000),
    });

    if (!response.ok) {
      console.error(`HTTP ${response.status} for ${source.name}`);
      return [];
    }

    const xml = await response.text();

    // Detect feed type
    if (xml.includes("<feed") || source.feed_type === "atom") {
      return parseAtomEntries(xml);
    }
    return parseRssItems(xml);
  } catch (error) {
    console.error(`Failed to fetch ${source.name}: ${error}`);
    return [];
  }
}
