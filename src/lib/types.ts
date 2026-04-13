export interface Source {
  id: number;
  name: string;
  slug: string;
  feed_url: string;
  site_url: string;
  feed_type: string;
  language: string;
  is_active: number;
  last_fetched_at: string | null;
}

export interface Category {
  id: number;
  name: string;
  slug: string;
  icon: string | null;
  display_order: number;
}

export interface Article {
  id: number;
  source_id: number;
  title: string;
  url: string;
  description: string | null;
  ai_summary: string | null;
  author: string | null;
  thumbnail_url: string | null;
  published_at: string;
  fetched_at: string;
  url_hash: string;
}

export interface ArticleWithMeta extends Article {
  source_name: string;
  source_slug: string;
  categories: { name: string; slug: string; icon: string | null }[];
}

export interface FeedItem {
  title: string;
  link: string;
  description?: string;
  author?: string;
  pubDate?: string;
  thumbnail?: string;
  engagement?: number; // likes, points, upvotes etc from RSS
}
