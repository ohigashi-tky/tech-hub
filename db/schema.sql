-- Sources: RSS feed origins
CREATE TABLE IF NOT EXISTS sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  feed_url TEXT NOT NULL UNIQUE,
  site_url TEXT NOT NULL,
  feed_type TEXT NOT NULL DEFAULT 'rss',
  language TEXT NOT NULL DEFAULT 'ja',
  is_active INTEGER NOT NULL DEFAULT 1,
  last_fetched_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Categories for filtering
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  icon TEXT,
  display_order INTEGER NOT NULL DEFAULT 0
);

-- Articles
CREATE TABLE IF NOT EXISTS articles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id INTEGER NOT NULL REFERENCES sources(id),
  title TEXT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  description TEXT,
  ai_summary TEXT,
  author TEXT,
  thumbnail_url TEXT,
  published_at TEXT NOT NULL,
  fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
  url_hash TEXT NOT NULL UNIQUE
);

-- Article-Category junction
CREATE TABLE IF NOT EXISTS article_categories (
  article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  confidence REAL NOT NULL DEFAULT 1.0,
  PRIMARY KEY (article_id, category_id)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_articles_published ON articles(published_at DESC);
CREATE INDEX IF NOT EXISTS idx_articles_source ON articles(source_id);
CREATE INDEX IF NOT EXISTS idx_articles_fetched ON articles(fetched_at DESC);
CREATE INDEX IF NOT EXISTS idx_article_categories_cat ON article_categories(category_id);

-- AI Highlights: 厳選された解釈・実装事例ソースから AI 特化記事を Gemini Flash で長めの解釈付き要約を生成
CREATE TABLE IF NOT EXISTS ai_highlights (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_name TEXT NOT NULL,
  source_slug TEXT NOT NULL,
  source_url TEXT NOT NULL,           -- 元記事 URL
  url_hash TEXT NOT NULL UNIQUE,      -- URL 重複防止
  topic_key TEXT,                     -- トピック重複排除用 (Gemini が生成)
  ja_title TEXT NOT NULL,
  ja_summary TEXT NOT NULL,
  original_title TEXT,
  published_at TEXT NOT NULL,
  fetched_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_highlights_published ON ai_highlights(published_at DESC);
CREATE INDEX IF NOT EXISTS idx_highlights_topic ON ai_highlights(topic_key);
CREATE INDEX IF NOT EXISTS idx_highlights_fetched ON ai_highlights(fetched_at DESC);

-- Seed categories
INSERT OR IGNORE INTO categories (name, slug, icon, display_order) VALUES
  ('AI', 'ai', '🤖', 1),
  ('JavaScript', 'javascript', '⚡', 2),
  ('TypeScript', 'typescript', '🔷', 3),
  ('React', 'react', '⚛️', 4),
  ('Vue.js', 'vuejs', '💚', 5),
  ('Next.js', 'nextjs', '▲', 6),
  ('Node.js', 'nodejs', '🟢', 7),
  ('PHP', 'php', '🐘', 8),
  ('Laravel', 'laravel', '🔴', 9),
  ('Python', 'python', '🐍', 10),
  ('Go', 'go', '🐹', 11),
  ('Rust', 'rust', '🦀', 12),
  ('AWS', 'aws', '☁️', 13),
  ('Docker', 'docker', '🐳', 14),
  ('Kubernetes', 'kubernetes', '⎈', 15),
  ('DevOps', 'devops', '🔧', 16),
  ('セキュリティ', 'security', '🔒', 17),
  ('データベース', 'database', '🗄️', 18),
  ('モバイル', 'mobile', '📱', 19),
  ('Web開発', 'web', '🌐', 20),
  ('機械学習', 'ml', '🧠', 21),
  ('クラウド', 'cloud', '☁️', 22),
  ('OSS', 'oss', '📦', 23),
  ('キャリア', 'career', '💼', 24);

-- Seed sources
INSERT OR IGNORE INTO sources (name, slug, feed_url, site_url, feed_type) VALUES
  ('Zenn', 'zenn', 'https://zenn.dev/feed', 'https://zenn.dev', 'rss'),
  ('Zenn (AI)', 'zenn-ai', 'https://zenn.dev/topics/ai/feed', 'https://zenn.dev/topics/ai', 'rss'),
  ('Zenn (React)', 'zenn-react', 'https://zenn.dev/topics/react/feed', 'https://zenn.dev/topics/react', 'rss'),
  ('Zenn (Next.js)', 'zenn-nextjs', 'https://zenn.dev/topics/nextjs/feed', 'https://zenn.dev/topics/nextjs', 'rss'),
  ('Zenn (TypeScript)', 'zenn-typescript', 'https://zenn.dev/topics/typescript/feed', 'https://zenn.dev/topics/typescript', 'rss'),
  ('Zenn (Vue.js)', 'zenn-vuejs', 'https://zenn.dev/topics/vue/feed', 'https://zenn.dev/topics/vue', 'rss'),
  ('Zenn (Laravel)', 'zenn-laravel', 'https://zenn.dev/topics/laravel/feed', 'https://zenn.dev/topics/laravel', 'rss'),
  ('Zenn (PHP)', 'zenn-php', 'https://zenn.dev/topics/php/feed', 'https://zenn.dev/topics/php', 'rss'),
  ('Zenn (Python)', 'zenn-python', 'https://zenn.dev/topics/python/feed', 'https://zenn.dev/topics/python', 'rss'),
  ('Zenn (Go)', 'zenn-go', 'https://zenn.dev/topics/go/feed', 'https://zenn.dev/topics/go', 'rss'),
  ('Zenn (Rust)', 'zenn-rust', 'https://zenn.dev/topics/rust/feed', 'https://zenn.dev/topics/rust', 'rss'),
  ('Qiita (AI)', 'qiita-ai', 'https://qiita.com/tags/ai/feed', 'https://qiita.com/tags/ai', 'rss'),
  ('Qiita (React)', 'qiita-react', 'https://qiita.com/tags/react/feed', 'https://qiita.com/tags/react', 'rss'),
  ('Qiita (Vue.js)', 'qiita-vuejs', 'https://qiita.com/tags/vue.js/feed', 'https://qiita.com/tags/vue.js', 'rss'),
  ('Qiita (TypeScript)', 'qiita-ts', 'https://qiita.com/tags/typescript/feed', 'https://qiita.com/tags/typescript', 'rss'),
  ('Qiita (PHP)', 'qiita-php', 'https://qiita.com/tags/php/feed', 'https://qiita.com/tags/php', 'rss'),
  ('Qiita (Laravel)', 'qiita-laravel', 'https://qiita.com/tags/laravel/feed', 'https://qiita.com/tags/laravel', 'rss'),
  ('Qiita (Python)', 'qiita-python', 'https://qiita.com/tags/python/feed', 'https://qiita.com/tags/python', 'rss'),
  ('Qiita (Go)', 'qiita-go', 'https://qiita.com/tags/go/feed', 'https://qiita.com/tags/go', 'rss'),
  ('Qiita (Docker)', 'qiita-docker', 'https://qiita.com/tags/docker/feed', 'https://qiita.com/tags/docker', 'rss'),
  ('Qiita (AWS)', 'qiita-aws', 'https://qiita.com/tags/aws/feed', 'https://qiita.com/tags/aws', 'rss'),
  ('はてブ IT', 'hatena-it', 'https://b.hatena.ne.jp/hotentry/it.rss', 'https://b.hatena.ne.jp/hotentry/it', 'rss'),
  ('Publickey', 'publickey', 'https://www.publickey1.jp/atom.xml', 'https://www.publickey1.jp', 'atom'),
  ('ITmedia AI+', 'itmedia-ai', 'https://rss.itmedia.co.jp/rss/2.0/aiplus.xml', 'https://www.itmedia.co.jp/aiplus/', 'rss'),
  ('@IT Coding Edge', 'atit-coding', 'https://rss.itmedia.co.jp/rss/2.0/ait_coding.xml', 'https://atmarkit.itmedia.co.jp/ait/subtop/coding/', 'rss'),
  ('ITmedia News', 'itmedia-news', 'https://rss.itmedia.co.jp/rss/2.0/news_technology.xml', 'https://www.itmedia.co.jp/news/', 'rss'),
  ('Developers.IO', 'devio', 'https://dev.classmethod.jp/feed/', 'https://dev.classmethod.jp', 'rss'),
  ('gihyo.jp', 'gihyo', 'https://gihyo.jp/dev/feed/rss2', 'https://gihyo.jp/dev', 'rss'),
  ('TECH+ Technology', 'techplus', 'https://news.mynavi.jp/rss/techplus/technology', 'https://news.mynavi.jp/techplus/', 'rss'),
  ('CodeZine', 'codezine', 'https://codezine.jp/rss/new/20/index.xml', 'https://codezine.jp', 'rss'),
  ('GIGAZINE', 'gigazine', 'https://gigazine.net/news/rss_2.0/', 'https://gigazine.net', 'rss'),
  ('Google News Tech JP', 'google-tech-jp', 'https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?hl=ja&gl=JP&ceid=JP:ja', 'https://news.google.com', 'rss'),
  ('GitHub Trending', 'github-trending', 'https://mshibanami.github.io/GitHubTrendingRSS/daily/all.xml', 'https://github.com/trending', 'rss'),
  ('Corp Tech Blogs', 'corp-tech-blogs', 'https://yamadashy.github.io/tech-blog-rss-feed/feeds/rss.xml', 'https://yamadashy.github.io/tech-blog-rss-feed/', 'rss');
