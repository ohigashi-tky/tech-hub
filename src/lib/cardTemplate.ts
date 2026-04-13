import { ICONS } from "./icons";

/**
 * クライアント側でArticleCardをレンダリングするためのテンプレート関数
 * Astroコンポーネント `ArticleCard.astro` と同じHTML構造を生成する
 */

export interface ArticleData {
  id: number;
  title: string;
  url: string;
  source_name: string;
  ai_summary: string | null;
  description?: string | null;
  published_at: string;
  categories: { name: string; slug: string }[];
}

function timeAgo(dateStr: string): string {
  const now = new Date();
  const date = new Date(dateStr);
  const diff = Math.floor((now.getTime() - date.getTime()) / 1000);
  if (diff < 3600) return `${Math.floor(diff / 60)}分前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}時間前`;
  if (diff < 604800) return `${Math.floor(diff / 86400)}日前`;
  return date.toLocaleDateString("ja-JP", { month: "short", day: "numeric" });
}

function escapeHtml(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderIcon(slug: string, size: number): string {
  const icon = ICONS[slug];
  if (!icon) return "";
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="${icon.color}" role="img" style="flex-shrink:0;"><path d="${icon.path}"/></svg>`;
}

export function renderArticleCard(article: ArticleData): string {
  const summary = article.ai_summary || article.description || "";
  const isBullet = summary.includes("\n");

  let summaryHtml = "";
  if (isBullet) {
    const items = summary
      .split("\n")
      .filter((l) => l.trim())
      .map(
        (line) =>
          `<li class="flex gap-1.5"><span class="text-primary shrink-0 mt-[6px]"><svg class="w-2.5 h-2.5" viewBox="0 0 10 10" fill="currentColor"><circle cx="5" cy="5" r="3"/></svg></span><span>${escapeHtml(line.replace(/^・\s?/, ""))}</span></li>`
      )
      .join("");
    summaryHtml = `<ul class="text-[13px] text-on-surface-muted leading-relaxed mb-3 space-y-1">${items}</ul>`;
  } else if (summary) {
    summaryHtml = `<p class="text-[13px] text-on-surface-muted leading-relaxed line-clamp-3 mb-3">${escapeHtml(summary)}</p>`;
  }

  const categoriesHtml =
    article.categories && article.categories.length > 0
      ? `<div class="flex flex-wrap gap-1.5">${article.categories
          .slice(0, 4)
          .map(
            (cat) =>
              `<span class="text-[11px] text-on-surface-muted bg-surface-container px-2 py-0.5 rounded-md inline-flex items-center gap-1">${renderIcon(cat.slug, 12)}${escapeHtml(cat.name)}</span>`
          )
          .join("")}</div>`
      : "";

  const bookmarkData = JSON.stringify({
    id: article.id,
    title: article.title,
    url: article.url,
    source_name: article.source_name,
    summary: summary,
    published_at: article.published_at,
    categories: (article.categories || []).slice(0, 4),
  })
    .replace(/&/g, "&amp;")
    .replace(/'/g, "&#39;");

  return `<div class="relative bg-white rounded-lg border border-border/60 overflow-hidden">
    <button class="share-btn absolute right-11 top-2 z-10 p-1.5 rounded-full bg-white/90 border border-border/40 hover:border-primary/40 transition-all" data-share-title="${escapeHtml(article.title)}" data-share-url="${escapeHtml(article.url)}" aria-label="共有">
      <svg class="w-4 h-4 text-on-surface-muted" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z"/></svg>
    </button>
    <button class="bookmark-btn absolute right-2 top-2 z-10 p-1.5 rounded-full bg-white/90 border border-border/40 hover:border-primary/40 transition-all" data-bookmark='${bookmarkData}' aria-label="ブックマーク">
      <svg class="bookmark-icon w-4 h-4 text-on-surface-muted" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z"/></svg>
    </button>
    <a href="${escapeHtml(article.url)}" target="_blank" rel="noopener noreferrer" class="block">
      <div class="p-4">
        <div class="flex items-center gap-2 mb-2 pr-16">
          <span class="text-xs font-medium text-primary bg-primary/8 px-2 py-0.5 rounded-full">${escapeHtml(article.source_name)}</span>
          <span class="text-xs text-on-surface-muted">${timeAgo(article.published_at)}</span>
        </div>
        <h3 class="text-[15px] font-semibold leading-snug text-on-surface line-clamp-3 mb-2">${escapeHtml(article.title)}</h3>
        ${summaryHtml}
        ${categoriesHtml}
      </div>
    </a>
  </div>`;
}
