/**
 * 記事一覧のクライアントサイドキャッシュ
 *
 * 設計:
 * - localStorage に保存 (PWA でも永続)
 * - TTL = 次の朝6時 (cron 更新時刻に合わせる)
 * - キー: `${region}_${category||""}` (例: "jp_ai", "news_", "jp_")
 * - 各エントリは accumulate (スクロール時に追記、上書きしない)
 * - 重複防止: id ベースで dedupe
 */

import type { ArticleData } from "./cardTemplate";

const STORAGE_KEY = "techhub_articles_v1";

interface CacheEntry {
  articles: ArticleData[];
  hasMore: boolean;
  nextOffset: number; // 次に取得すべき offset
}

interface CacheStore {
  expires: number; // Unix ms timestamp
  data: Record<string, CacheEntry>;
}

/** 次の朝6時 (JST) のタイムスタンプ */
function nextRefreshTime(): number {
  const now = new Date();
  const six = new Date(now);
  six.setHours(6, 0, 0, 0);
  if (now.getTime() >= six.getTime()) {
    six.setDate(six.getDate() + 1);
  }
  return six.getTime();
}

function emptyStore(): CacheStore {
  return { expires: nextRefreshTime(), data: {} };
}

function load(): CacheStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw) as CacheStore;
    if (
      typeof parsed?.expires !== "number" ||
      typeof parsed?.data !== "object"
    ) {
      return emptyStore();
    }
    if (Date.now() >= parsed.expires) {
      // 期限切れ → 全クリア
      return emptyStore();
    }
    return parsed;
  } catch {
    return emptyStore();
  }
}

function save(store: CacheStore): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // quota 超過などは黙殺 (最悪キャッシュなしで動作)
  }
}

export function makeKey(region: "jp" | "news", category: string): string {
  return `${region}_${category}`;
}

/** キャッシュから取得 (なければ null) */
export function getCached(key: string): CacheEntry | null {
  const store = load();
  return store.data[key] ?? null;
}

/**
 * 取得した記事をキャッシュに追加
 * - 既存エントリがあれば dedupe して append
 * - hasMore と nextOffset は最新値で上書き
 */
export function appendCached(
  key: string,
  newArticles: ArticleData[],
  hasMore: boolean,
  nextOffset: number
): CacheEntry {
  const store = load();
  const existing = store.data[key];

  if (existing) {
    const seen = new Set(existing.articles.map((a) => a.id));
    const filtered = newArticles.filter((a) => !seen.has(a.id));
    existing.articles.push(...filtered);
    existing.hasMore = hasMore;
    existing.nextOffset = nextOffset;
  } else {
    store.data[key] = {
      articles: newArticles,
      hasMore,
      nextOffset,
    };
  }

  save(store);
  return store.data[key];
}

/** 全キャッシュクリア (デバッグ・強制更新用) */
export function clearAllCache(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {}
}
