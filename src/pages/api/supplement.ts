import type { APIRoute } from "astro";
import { hashUrl } from "../../lib/fetcher";

/**
 * Step 4: カテゴリ補完
 * 言語・フレームワーク系カテゴリで記事が少ないものを
 * Qiita APIから品質の高い記事で補充する。
 *
 * 毎日fetch-feedsの後に実行。
 * 30日間で5件未満のカテゴリのみ対象。
 * 1カテゴリあたり最大2件、stocks>5の良記事のみ。
 */

// 補完対象: 言語・フレームワーク系のみ
const TECH_CATEGORIES: Record<string, string[]> = {
  php: ["php"],
  laravel: ["laravel"],
  vuejs: ["vue.js", "vuejs"],
  nextjs: ["next.js", "nextjs"],
  nodejs: ["node.js", "nodejs"],
  typescript: ["typescript"],
  react: ["react"],
  python: ["python"],
  go: ["go", "golang"],
  rust: ["rust"],
  docker: ["docker"],
  kubernetes: ["kubernetes", "k8s"],
};

const MAX_SUPPLEMENT_PER_CAT = 2;
const MIN_STOCKS = 5;
const THRESHOLD = 5; // 30日間でこの件数未満なら補完

interface QiitaItem {
  id: string;
  title: string;
  url: string;
  likes_count: number;
  stocks_count: number;
  created_at: string;
  user: { id: string };
  tags: { name: string }[];
}

export const POST: APIRoute = async ({ locals, request }) => {
  const runtime = locals.runtime;
  const db = runtime.env.DB;

  const authHeader = request.headers.get("x-api-key");
  if (!authHeader || authHeader !== runtime.env.GEMINI_API_KEY) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
  }

  try {
    // 30日間のカテゴリ別記事数を取得
    const { results: catCounts } = await db
      .prepare(
        `SELECT c.slug, COUNT(ac.article_id) as cnt
         FROM categories c
         LEFT JOIN article_categories ac ON c.id = ac.category_id
         LEFT JOIN articles a ON ac.article_id = a.id AND a.published_at > datetime('now', '-30 days')
         GROUP BY c.id`
      )
      .all<{ slug: string; cnt: number }>();

    const countMap = new Map(catCounts.map((c) => [c.slug, c.cnt]));

    // Qiitaソースのidを取得（なければ作成）
    let qiitaSource = await db
      .prepare("SELECT id FROM sources WHERE slug = 'qiita-supplement'")
      .first<{ id: number }>();

    if (!qiitaSource) {
      await db
        .prepare(
          "INSERT OR IGNORE INTO sources (name, slug, feed_url, site_url, feed_type, is_active) VALUES (?, ?, ?, ?, ?, ?)"
        )
        .bind("Qiita (補完)", "qiita-supplement", "https://qiita.com/api/v2", "https://qiita.com", "api", 0)
        .run();
      qiitaSource = await db
        .prepare("SELECT id FROM sources WHERE slug = 'qiita-supplement'")
        .first<{ id: number }>();
    }

    const sourceId = qiitaSource!.id;
    let totalAdded = 0;
    const supplemented: Record<string, number> = {};

    for (const [catSlug, qiitaTags] of Object.entries(TECH_CATEGORIES)) {
      const currentCount = countMap.get(catSlug) || 0;
      if (currentCount >= THRESHOLD) continue;

      // Qiita APIで人気記事を検索
      const tagQuery = qiitaTags[0];
      const apiUrl = `https://qiita.com/api/v2/items?per_page=10&query=tag:${encodeURIComponent(tagQuery)}+stocks:>${MIN_STOCKS}`;

      try {
        const res = await fetch(apiUrl, {
          headers: { "User-Agent": "TechHub/1.0" },
          signal: AbortSignal.timeout(8000),
        });

        if (!res.ok) continue;
        const items = (await res.json()) as QiitaItem[];

        let added = 0;
        for (const item of items) {
          if (added >= MAX_SUPPLEMENT_PER_CAT) break;

          const urlHash = hashUrl(item.url);
          const existing = await db
            .prepare("SELECT id FROM articles WHERE url_hash = ?")
            .bind(urlHash)
            .first();

          if (existing) continue;

          const engagement = item.likes_count + item.stocks_count;

          await db
            .prepare(
              `INSERT OR IGNORE INTO articles (source_id, title, url, description, author, published_at, url_hash, bookmark_count)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(
              sourceId,
              item.title,
              item.url,
              `Qiita - ${item.likes_count} likes, ${item.stocks_count} stocks`,
              item.user.id,
              item.created_at,
              urlHash,
              engagement
            )
            .run();

          // カテゴリ紐付け
          const catId = await db
            .prepare("SELECT id FROM categories WHERE slug = ?")
            .bind(catSlug)
            .first<{ id: number }>();

          if (catId) {
            const insertedArticle = await db
              .prepare("SELECT id FROM articles WHERE url_hash = ?")
              .bind(urlHash)
              .first<{ id: number }>();

            if (insertedArticle) {
              await db
                .prepare("INSERT OR IGNORE INTO article_categories (article_id, category_id) VALUES (?, ?)")
                .bind(insertedArticle.id, catId.id)
                .run();
            }
          }

          added++;
          totalAdded++;
        }

        if (added > 0) supplemented[catSlug] = added;
      } catch {
        // API失敗は無視して次へ
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        step: "supplement",
        totalAdded,
        supplemented,
      }),
      { headers: { "Content-Type": "application/json" } }
    );
  } catch (error) {
    return new Response(JSON.stringify({ error: String(error) }), { status: 500 });
  }
};
