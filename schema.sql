-- Cloudflare D1 schema for article comments (database: ai-workflow-comments)
CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL,
  parent_id INTEGER DEFAULT NULL,
  author_name TEXT NOT NULL,
  author_email TEXT DEFAULT '',
  body TEXT NOT NULL,
  is_author INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'approved',
  ip_hash TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_comments_slug_status_created
  ON comments (slug, status, created_at);
