import type { APIRoute } from "astro";
import { getArticlesV2 } from "../../lib/db";

/**
 * 記事一覧API (offset/limit ベースのページング)
 * Query params:
 *   - region: 'jp' | 'news' (必須)
 *   - category: slug (オプション)
 *   - offset: number (default 0)
 *   - limit: number (default 10, max 30)
 *
 * Response:
 *   { articles: [...], hasMore: boolean, offset, limit }
 */
export const GET: APIRoute = async ({ locals, url }) => {
  const runtime = locals.runtime;
  const db = runtime.env.DB;

  const region = url.searchParams.get("region") === "news" ? "news" : "jp";
  const categorySlug = url.searchParams.get("category") || undefined;
  const offset = Math.max(0, Number(url.searchParams.get("offset") || "0"));
  const limit = Math.min(Math.max(1, Number(url.searchParams.get("limit") || "10")), 30);

  const { articles, hasMore } = await getArticlesV2(db, {
    region,
    categorySlug,
    limit,
    offset,
  });

  return new Response(
    JSON.stringify({ articles, hasMore, offset, limit }),
    {
      headers: {
        "Content-Type": "application/json",
        // 5分間のエッジキャッシュ (cron 後のデータ更新を考慮)
        "Cache-Control": "public, max-age=300",
      },
    }
  );
};
