import type { APIRoute } from "astro";

/**
 * Step 3: 全ソースからエンゲージメントを収集し人気度スコアを算出
 *
 * データソース:
 * 1. はてなブックマークAPI — 全記事の普遍的指標 (バッチ)
 * 2. Qiita API v2 — likes_count + stocks_count
 * 3. Zenn API — liked_count (デイリー/ウィークリートレンド)
 * 4. Dev.to API — positive_reactions_count
 * 5. HN Firebase API — score (ポイント数)
 * 6. Reddit JSON API — upvotes
 * 7. RSS取得時のengagement (Lobsters等)
 * 8. ソースの性質による重み付け
 */

interface ArticleRow {
  id: number;
  url: string;
  bookmark_count: number;
  published_at: string;
  source_slug: string;
}

// ソースごとのベースブースト
const SOURCE_BOOST: Record<string, number> = {
  "hatena-it": 8, "hatena-ai": 6,
  "hackernews": 5, "reddit-ai": 4, "reddit-prog": 4,
  "lobsters": 3, "publickey": 4, "techcrunch": 4,
  "verge-ai": 4, "ars-ai": 3, "itmedia-ai": 3,
  "itmedia-news": 3, "atit-coding": 3, "devio": 3,
  "corp-tech-blogs": 3, "gihyo": 3, "google-tech-jp": 3,
  "gigazine": 3, "techplus": 2, "codezine": 2,
  "thinkit": 2, "qiita": 2, "zenn": 2, "devto": 2, "bsky-tech": 2,
};

function normalizeUrlForMatch(url: string): string {
  return url.replace(/\/+$/, "").toLowerCase();
}

async function fetchJson<T>(url: string, opts?: RequestInit): Promise<T | null> {
  try {
    const res = await fetch(url, {
      ...opts,
      headers: { "User-Agent": "TechHub/1.0", ...(opts?.headers || {}) },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

// ── 1. はてなブックマーク (全記事、バッチ) ──
async function getHatenaBookmarks(urls: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  const batchSize = 50;
  for (let i = 0; i < urls.length; i += batchSize) {
    const batch = urls.slice(i, i + batchSize);
    const params = batch.map((u) => `url=${encodeURIComponent(u)}`).join("&");
    const data = await fetchJson<Record<string, number>>(
      `https://bookmark.hatenaapis.com/count/entries?${params}`
    );
    if (data) {
      for (const [url, count] of Object.entries(data)) {
        map.set(url, count);
      }
    }
  }
  return map;
}

// ── 2. Qiita (likes + stocks) ──
async function getQiitaEngagement(): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  // 直近7日でstocks>3の人気記事を取得
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
  const data = await fetchJson<Array<{ url: string; likes_count: number; stocks_count: number }>>(
    `https://qiita.com/api/v2/items?per_page=100&query=stocks:>2+created:>${weekAgo}`
  );
  if (data) {
    for (const item of data) {
      map.set(item.url, item.likes_count + item.stocks_count);
    }
  }
  return map;
}

// ── 3. Zenn (liked_count) ──
async function getZennEngagement(): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  for (const order of ["daily", "weekly"]) {
    const data = await fetchJson<{ articles: Array<{ path: string; liked_count: number }> }>(
      `https://zenn.dev/api/articles?order=${order}&count=48`
    );
    if (data?.articles) {
      for (const article of data.articles) {
        const url = `https://zenn.dev${article.path}`;
        const existing = map.get(url) || 0;
        map.set(url, Math.max(existing, article.liked_count));
      }
    }
  }
  return map;
}

// ── 4. Dev.to (reactions) ──
async function getDevtoEngagement(): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  const data = await fetchJson<Array<{ url: string; positive_reactions_count: number; comments_count: number }>>(
    `https://dev.to/api/articles?top=7&per_page=50`
  );
  if (data) {
    for (const item of data) {
      map.set(normalizeUrlForMatch(item.url), item.positive_reactions_count + item.comments_count);
    }
  }
  return map;
}

// ── 5. Hacker News (score via Firebase) ──
async function getHNEngagement(hnUrls: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (hnUrls.length === 0) return map;

  // HNのトップ200記事のスコアを取得
  const topIds = await fetchJson<number[]>(
    "https://hacker-news.firebaseio.com/v0/topstories.json"
  );
  if (!topIds) return map;

  // 上位50件のスコアを取得 (APIコスト抑制)
  const itemPromises = topIds.slice(0, 50).map(async (id) => {
    const item = await fetchJson<{ url?: string; score?: number }>(
      `https://hacker-news.firebaseio.com/v0/item/${id}.json`
    );
    if (item?.url && item.score) {
      map.set(item.url, item.score);
    }
  });
  await Promise.all(itemPromises);
  return map;
}

// ── 6. Reddit (upvotes via JSON) ──
async function getRedditEngagement(): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  for (const sub of ["artificial", "programming"]) {
    const data = await fetchJson<{
      data: { children: Array<{ data: { url: string; permalink: string; ups: number } }> };
    }>(`https://www.reddit.com/r/${sub}/top/.json?t=week&limit=25`);
    if (data?.data?.children) {
      for (const post of data.data.children) {
        // Reddit投稿のpermalink (我々が保存するURL形式) でマッチ
        const redditUrl = `https://www.reddit.com${post.data.permalink}`;
        map.set(normalizeUrlForMatch(redditUrl), post.data.ups);
        // 外部リンクURLでもマッチ
        if (post.data.url) {
          map.set(normalizeUrlForMatch(post.data.url), post.data.ups);
        }
      }
    }
  }
  return map;
}

export const POST: APIRoute = async ({ locals, request }) => {
  const runtime = locals.runtime;
  const db = runtime.env.DB;

  const authHeader = request.headers.get("x-api-key");
  if (!authHeader || authHeader !== runtime.env.GEMINI_API_KEY) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
  }

  try {
    // 直近7日の全記事
    const { results: articles } = await db
      .prepare(
        `SELECT a.id, a.url, a.bookmark_count, a.published_at, s.slug as source_slug
         FROM articles a JOIN sources s ON a.source_id = s.id
         WHERE a.published_at > datetime('now', '-7 days')
         LIMIT 300`
      )
      .all<ArticleRow>();

    if (articles.length === 0) {
      return new Response(
        JSON.stringify({ success: true, step: "scores", updated: 0 }),
        { headers: { "Content-Type": "application/json" } }
      );
    }

    const allUrls = articles.map((a) => a.url);
    const hnUrls = articles.filter((a) => a.source_slug === "hackernews").map((a) => a.url);

    // 全エンゲージメントソースを並列取得
    const [hatenaMap, qiitaMap, zennMap, devtoMap, hnMap, redditMap] = await Promise.all([
      getHatenaBookmarks(allUrls),
      getQiitaEngagement(),
      getZennEngagement(),
      getDevtoEngagement(),
      getHNEngagement(hnUrls),
      getRedditEngagement(),
    ]);

    const stats = {
      hatena: 0, qiita: 0, zenn: 0, devto: 0, hn: 0, reddit: 0,
    };

    // ── スコア計算 ──
    const now = Date.now();
    const stmts = [];

    for (const a of articles) {
      // 各ソースからエンゲージメント収集 (正規化URLでマッチ)
      const norm = normalizeUrlForMatch(a.url);
      const hatena = hatenaMap.get(a.url) || 0; // はてブAPIは正確なURL返却
      const qiita = qiitaMap.get(a.url) || 0;
      const zenn = zennMap.get(norm) || zennMap.get(a.url) || 0;
      const devto = devtoMap.get(norm) || devtoMap.get(a.url) || 0;
      const hn = hnMap.get(norm) || hnMap.get(a.url) || 0;
      const reddit = redditMap.get(norm) || redditMap.get(a.url) || 0;
      const rssEngagement = a.bookmark_count || 0; // RSS取得時に保存したもの

      // 統計
      if (hatena > 0) stats.hatena++;
      if (qiita > 0) stats.qiita++;
      if (zenn > 0) stats.zenn++;
      if (devto > 0) stats.devto++;
      if (hn > 0) stats.hn++;
      if (reddit > 0) stats.reddit++;

      // 正規化 (各プラットフォームのスケールを0-100に統一)
      const signals = [
        Math.min((hatena / 200) * 100, 100),         // 200 bookmarks = 100
        Math.min((qiita / 50) * 100, 100),            // 50 likes+stocks = 100
        Math.min((zenn / 100) * 100, 100),             // 100 likes = 100
        Math.min((devto / 50) * 100, 100),             // 50 reactions = 100
        Math.min((hn / 200) * 100, 100),               // 200 points = 100
        Math.min((reddit / 500) * 100, 100),           // 500 upvotes = 100
        Math.min((rssEngagement / 100) * 100, 100),    // RSS engagement fallback
      ].filter((s) => s > 0);

      const boost = SOURCE_BOOST[a.source_slug] || 1;
      const maxSignal = Math.max(...signals, 0);
      const avgSignal = signals.length > 0
        ? signals.reduce((sum, s) => sum + s, 0) / signals.length
        : 0;

      // 複数シグナルがあると加点 (クロスプラットフォームでバズってる証拠)
      const crossBonus = signals.length > 1 ? signals.length * 3 : 0;
      const combined = maxSignal + avgSignal * 0.4 + boost + crossBonus;

      // 時間減衰
      const ageHours = (now - new Date(a.published_at).getTime()) / 3600000;
      const score = Math.pow(Math.max(combined, 1), 0.8) / Math.pow(ageHours + 2, 1.2);

      // エンゲージメント最大値を保存
      const maxEngagement = Math.max(hatena, qiita, zenn, devto, hn, reddit, rssEngagement);

      stmts.push(
        db.prepare("UPDATE articles SET bookmark_count = ?, popularity_score = ? WHERE id = ?")
          .bind(maxEngagement, score, a.id)
      );
    }

    // バッチ更新
    for (let i = 0; i < stmts.length; i += 50) {
      await db.batch(stmts.slice(i, i + 50));
    }

    return new Response(
      JSON.stringify({
        success: true,
        step: "scores",
        articlesScored: articles.length,
        engagementSources: stats,
      }),
      { headers: { "Content-Type": "application/json" } }
    );
  } catch (error) {
    return new Response(JSON.stringify({ error: String(error) }), { status: 500 });
  }
};
