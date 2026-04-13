import type { ArticleWithMeta, Category, Source } from "./types";

type D1Database = import("@cloudflare/workers-types").D1Database;

export async function getCategories(db: D1Database): Promise<Category[]> {
  const { results } = await db
    .prepare("SELECT * FROM categories ORDER BY display_order ASC")
    .all<Category>();
  return results;
}

/**
 * 直近30日内に記事が存在するカテゴリのみを返す (タブ表示用)
 * @param region 'jp' | 'news'
 * @param onlyRelevant true なら news 用の RELEVANT_CATS フィルタ
 */
export async function getActiveCategoriesForRegion(
  db: D1Database,
  region: "jp" | "news"
): Promise<Category[]> {
  const { results } = await db
    .prepare(
      `SELECT DISTINCT c.*
       FROM categories c
       JOIN article_categories ac ON c.id = ac.category_id
       JOIN articles a ON ac.article_id = a.id
       JOIN sources s ON a.source_id = s.id
       WHERE s.region = ?
         AND a.published_at > datetime('now', '-30 days')
       ORDER BY c.display_order ASC`
    )
    .bind(region)
    .all<Category>();
  return results;
}

export async function getArticles(
  db: D1Database,
  options: {
    categorySlug?: string;
    limit?: number;
    offset?: number;
  } = {}
): Promise<ArticleWithMeta[]> {
  const { categorySlug, limit = 30, offset = 0 } = options;

  let query: string;
  let params: unknown[];

  if (categorySlug) {
    query = `
      SELECT a.*, s.name as source_name, s.slug as source_slug
      FROM articles a
      JOIN sources s ON a.source_id = s.id
      JOIN article_categories ac ON a.id = ac.article_id
      JOIN categories c ON ac.category_id = c.id
      WHERE c.slug = ?
      ORDER BY a.published_at DESC
      LIMIT ? OFFSET ?
    `;
    params = [categorySlug, limit, offset];
  } else {
    query = `
      SELECT a.*, s.name as source_name, s.slug as source_slug
      FROM articles a
      JOIN sources s ON a.source_id = s.id
      ORDER BY a.published_at DESC
      LIMIT ? OFFSET ?
    `;
    params = [limit, offset];
  }

  const { results } = await db
    .prepare(query)
    .bind(...params)
    .all<ArticleWithMeta>();

  // Fetch categories for each article
  const articleIds = results.map((a) => a.id);
  if (articleIds.length > 0) {
    const placeholders = articleIds.map(() => "?").join(",");
    const { results: catResults } = await db
      .prepare(
        `SELECT ac.article_id, c.name, c.slug, c.icon
         FROM article_categories ac
         JOIN categories c ON ac.category_id = c.id
         WHERE ac.article_id IN (${placeholders})`
      )
      .bind(...articleIds)
      .all<{ article_id: number; name: string; slug: string; icon: string }>();

    const catMap = new Map<
      number,
      { name: string; slug: string; icon: string | null }[]
    >();
    for (const row of catResults) {
      if (!catMap.has(row.article_id)) catMap.set(row.article_id, []);
      catMap.get(row.article_id)!.push({
        name: row.name,
        slug: row.slug,
        icon: row.icon,
      });
    }

    for (const article of results) {
      article.categories = catMap.get(article.id) ?? [];
    }
  } else {
    for (const article of results) {
      article.categories = [];
    }
  }

  return results;
}

export async function getArticleCount(
  db: D1Database,
  categorySlug?: string
): Promise<number> {
  let query: string;
  let params: unknown[];

  if (categorySlug) {
    query = `
      SELECT COUNT(DISTINCT a.id) as count
      FROM articles a
      JOIN article_categories ac ON a.id = ac.article_id
      JOIN categories c ON ac.category_id = c.id
      WHERE c.slug = ?
    `;
    params = [categorySlug];
  } else {
    query = "SELECT COUNT(*) as count FROM articles";
    params = [];
  }

  const result = await db
    .prepare(query)
    .bind(...params)
    .first<{ count: number }>();
  return result?.count ?? 0;
}

export async function getSources(db: D1Database): Promise<Source[]> {
  const { results } = await db
    .prepare("SELECT * FROM sources WHERE is_active = 1 ORDER BY name ASC")
    .all<Source>();
  return results;
}

/**
 * region (jp/news) + カテゴリ + offset でページング取得
 * - region='news' で category 未指定時は RELEVANT_CATS のいずれかに該当する記事のみ
 * - 並び順: published_at DESC
 * - hasMore は limit+1 トリックで判定 (COUNT クエリを節約)
 */
const PICKUP_RELEVANT_CATS = [
  "ai", "ml", "javascript", "typescript", "react", "vuejs", "nextjs", "nodejs",
  "php", "laravel", "python", "go", "rust", "aws", "docker", "kubernetes",
  "devops", "security", "database", "mobile", "web", "cloud", "oss",
  "career", "hotel", "travel",
];

export async function getArticlesV2(
  db: D1Database,
  options: {
    region: "jp" | "news";
    categorySlug?: string;
    limit?: number;
    offset?: number;
  }
): Promise<{ articles: ArticleWithMeta[]; hasMore: boolean }> {
  const { region, categorySlug, limit = 10, offset = 0 } = options;
  const fetchLimit = limit + 1; // hasMore 判定用に+1件

  let query: string;
  let params: unknown[];

  if (categorySlug) {
    // カテゴリ指定あり: そのカテゴリに属する記事のみ
    query = `
      SELECT DISTINCT a.*, s.name as source_name, s.slug as source_slug
      FROM articles a
      JOIN sources s ON a.source_id = s.id
      JOIN article_categories ac ON a.id = ac.article_id
      JOIN categories c ON ac.category_id = c.id
      WHERE s.region = ? AND c.slug = ?
      ORDER BY a.published_at DESC
      LIMIT ? OFFSET ?
    `;
    params = [region, categorySlug, fetchLimit, offset];
  } else if (region === "news") {
    // 海外ニュース: RELEVANT_CATS に1つでも該当する記事のみ
    const placeholders = PICKUP_RELEVANT_CATS.map(() => "?").join(",");
    query = `
      SELECT DISTINCT a.*, s.name as source_name, s.slug as source_slug
      FROM articles a
      JOIN sources s ON a.source_id = s.id
      JOIN article_categories ac ON a.id = ac.article_id
      JOIN categories c ON ac.category_id = c.id
      WHERE s.region = 'news' AND c.slug IN (${placeholders})
      ORDER BY a.published_at DESC
      LIMIT ? OFFSET ?
    `;
    params = [...PICKUP_RELEVANT_CATS, fetchLimit, offset];
  } else {
    // jp + カテゴリ指定なし: 全 jp 記事
    query = `
      SELECT a.*, s.name as source_name, s.slug as source_slug
      FROM articles a
      JOIN sources s ON a.source_id = s.id
      WHERE s.region = 'jp'
      ORDER BY a.published_at DESC
      LIMIT ? OFFSET ?
    `;
    params = [fetchLimit, offset];
  }

  const { results } = await db
    .prepare(query)
    .bind(...params)
    .all<ArticleWithMeta>();

  // hasMore 判定 + limit 件に絞る
  const hasMore = results.length > limit;
  const articles = hasMore ? results.slice(0, limit) : results;

  // カテゴリ情報を付与
  const articleIds = articles.map((a) => a.id);
  if (articleIds.length > 0) {
    const catPlaceholders = articleIds.map(() => "?").join(",");
    const { results: catResults } = await db
      .prepare(
        `SELECT ac.article_id, c.name, c.slug, c.icon
         FROM article_categories ac
         JOIN categories c ON ac.category_id = c.id
         WHERE ac.article_id IN (${catPlaceholders})`
      )
      .bind(...articleIds)
      .all<{ article_id: number; name: string; slug: string; icon: string }>();

    const catMap = new Map<number, { name: string; slug: string; icon: string | null }[]>();
    for (const row of catResults) {
      if (!catMap.has(row.article_id)) catMap.set(row.article_id, []);
      catMap.get(row.article_id)!.push({
        name: row.name,
        slug: row.slug,
        icon: row.icon,
      });
    }
    for (const a of articles) {
      a.categories = catMap.get(a.id) ?? [];
    }
  } else {
    for (const a of articles) a.categories = [];
  }

  return { articles, hasMore };
}
