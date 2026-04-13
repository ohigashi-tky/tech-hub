type D1Database = import("@cloudflare/workers-types").D1Database;

/**
 * 人気度スコア算出 (外部API呼び出しなし、高速)
 *
 * スコア = (engagement + source_boost)^0.8 / (age_hours + 2)^1.2
 *
 * engagement: RSSから取得したエンゲージメント (HNスコア、はてブ数、Redditのupvote等)
 * source_boost: ソースの性質による底上げ
 *   - はてブhotentry: 既にキュレーション済み = 高スコア
 *   - HNフロントページ: 海外で注目 = 高スコア
 *   - Reddit: コミュニティ投票で上位 = 中スコア
 *   - 一般メディア: 通常
 * time_decay: 新しいほど高い、古いほど下がる
 */

// ソースの性質によるブースト値
const SOURCE_BOOST: Record<string, number> = {
  // キュレーション済みソース (既に人気でフィルタされている)
  "hatena-it": 15,
  "hatena-ai": 12,
  "hackernews": 10,
  "reddit-ai": 6,
  "reddit-prog": 6,
  "lobsters": 5,
  "github-trending": 8,

  // 質の高いメディア
  "publickey": 5,
  "techcrunch": 5,
  "verge-ai": 5,
  "ars-ai": 4,
  "itmedia-ai": 4,
  "itmedia-news": 3,
  "atit-coding": 3,

  // 企業・メディアブログ
  "devio": 3,
  "corp-tech-blogs": 3,
  "gihyo": 3,
  "techplus": 2,
  "codezine": 2,
  "gigazine": 3,
  "thinkit": 2,
  "google-tech-jp": 4,

  // UGCプラットフォーム (個人記事が多い)
  "qiita": 2,
  "zenn": 2,
  "devto": 2,
  "bsky-tech": 2,
};

interface ArticleRow {
  id: number;
  bookmark_count: number;
  published_at: string;
  source_slug: string;
}

export async function updatePopularityScores(db: D1Database): Promise<number> {
  const { results: articles } = await db
    .prepare(
      `SELECT a.id, a.bookmark_count, a.published_at, s.slug as source_slug
       FROM articles a
       JOIN sources s ON a.source_id = s.id
       WHERE a.published_at > datetime('now', '-7 days')
       ORDER BY a.published_at DESC
       LIMIT 300`
    )
    .all<ArticleRow>();

  if (articles.length === 0) return 0;

  const now = Date.now();
  const statements = [];

  for (const article of articles) {
    const engagement = article.bookmark_count || 0;
    const boost = SOURCE_BOOST[article.source_slug] || 1;
    const ageHours =
      (now - new Date(article.published_at).getTime()) / (1000 * 60 * 60);

    // score = (engagement + boost)^0.8 / (age_hours + 2)^1.2
    const rawSignal = engagement + boost;
    const score = Math.pow(Math.max(rawSignal, 1), 0.8) / Math.pow(ageHours + 2, 1.2);

    statements.push(
      db
        .prepare("UPDATE articles SET popularity_score = ? WHERE id = ?")
        .bind(score, article.id)
    );
  }

  // バッチ実行
  const batchSize = 50;
  for (let i = 0; i < statements.length; i += batchSize) {
    await db.batch(statements.slice(i, i + batchSize));
  }

  return articles.length;
}
