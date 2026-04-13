import type { APIRoute } from "astro";
import { fetchFeed, hashUrl } from "../../lib/fetcher";
import type { Source } from "../../lib/types";

/**
 * Step 1: RSSフィード取得 + DB保存
 *
 * ブランド単位で記事数を均等化:
 * Zenn(5フィード)もPublickey(1フィード)も同じ記事数になる
 */

// ソースslug → ブランド名のマッピング
const BRAND_MAP: Record<string, string> = {
  // JP
  "zenn": "Zenn", "zenn-ai": "Zenn", "zenn-react": "Zenn",
  "zenn-laravel": "Zenn", "zenn-python": "Zenn",
  "qiita": "Qiita", "qiita-ai": "Qiita", "qiita-react": "Qiita",
  "qiita-laravel": "Qiita", "qiita-python": "Qiita",
  "hatena-it": "Hatena", "hatena-ai": "Hatena",
  "itmedia-ai": "ITmedia", "atit-coding": "ITmedia", "itmedia-news": "ITmedia",
  // EN: Reddit grouping
  "reddit-ai": "Reddit", "reddit-prog": "Reddit",
};

const MAX_PER_BRAND_JP = 5;
const MAX_PER_BRAND_NEWS = 1;
const MAX_TOTAL_NEWS = 15;

export const POST: APIRoute = async ({ locals, request }) => {
  const runtime = locals.runtime;
  const db = runtime.env.DB;

  const authHeader = request.headers.get("x-api-key");
  if (!authHeader || authHeader !== runtime.env.GEMINI_API_KEY) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
  }

  try {
    const { results: sources } = await db
      .prepare("SELECT * FROM sources WHERE is_active = 1")
      .all<Source>();

    let totalNew = 0;
    let totalSkipped = 0;
    let totalErrors = 0;
    let totalNewsAdded = 0;
    const brandCounts: Record<string, number> = {};

    // ソースをシャッフル (偏り防止: 同じブランドの先頭フィードだけ優遇されないように)
    const shuffled = [...sources].sort(() => Math.random() - 0.5);

    for (const source of shuffled) {
      const brand = BRAND_MAP[source.slug] || source.slug;
      const region = (source as any).region || "jp";
      // Yahoo ITは記事内容が薄く relevance フィルタで多く落ちるため、特例で多めに取得
      const isHighVolumeNews = source.slug === "yahoo-it";
      const maxPerBrand =
        isHighVolumeNews ? 3 :
        region === "news" ? MAX_PER_BRAND_NEWS :
        MAX_PER_BRAND_JP;

      // ニュースは総数制限
      if (region === "news" && totalNewsAdded >= MAX_TOTAL_NEWS) continue;

      // ブランド上限チェック
      if ((brandCounts[brand] || 0) >= maxPerBrand) continue;

      try {
        const items = await fetchFeed(source);

        for (const item of items) {
          if (!item.link) continue;
          if ((brandCounts[brand] || 0) >= maxPerBrand) break;

          const urlHash = hashUrl(item.link);
          const existing = await db
            .prepare("SELECT id FROM articles WHERE url_hash = ?")
            .bind(urlHash)
            .first();

          if (existing) {
            totalSkipped++;
            continue;
          }

          const engagement = item.engagement || 0;
          const result = await db
            .prepare(
              `INSERT OR IGNORE INTO articles (source_id, title, url, description, author, thumbnail_url, published_at, url_hash, bookmark_count)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(
              source.id, item.title, item.link,
              item.description || null, item.author || null,
              item.thumbnail || null,
              item.pubDate || new Date().toISOString(),
              urlHash, engagement
            )
            .run();

          if (result.meta.changes > 0) {
            totalNew++;
            brandCounts[brand] = (brandCounts[brand] || 0) + 1;
            if (region === "news") totalNewsAdded++;
          }
        }

        await db
          .prepare("UPDATE sources SET last_fetched_at = datetime('now') WHERE id = ?")
          .bind(source.id)
          .run();
      } catch (error) {
        console.error(`Error processing source ${source.name}:`, error);
        totalErrors++;
      }
    }

    // クリーンアップ: 日本語テック記事は30日、ニュース系は180日保持
    await db
      .prepare(
        `DELETE FROM articles WHERE id IN (
           SELECT a.id FROM articles a JOIN sources s ON a.source_id = s.id
           WHERE (s.region = 'jp' AND a.published_at < datetime('now', '-30 days'))
              OR (s.region = 'news' AND a.published_at < datetime('now', '-180 days'))
         )`
      )
      .run();

    return new Response(
      JSON.stringify({
        success: true, step: "fetch",
        sources: sources.length, new: totalNew,
        skipped: totalSkipped, errors: totalErrors,
        brandDistribution: brandCounts,
        timestamp: new Date().toISOString(),
      }),
      { headers: { "Content-Type": "application/json" } }
    );
  } catch (error) {
    return new Response(JSON.stringify({ error: String(error) }), { status: 500 });
  }
};
