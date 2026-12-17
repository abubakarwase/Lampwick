PRAGMA foreign_keys = ON;

CREATE TABLE folders (
  id INTEGER PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,
  added_at INTEGER NOT NULL
);

CREATE TABLE books (
  id INTEGER PRIMARY KEY,
  folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL,
  path TEXT NOT NULL UNIQUE,
  file_size INTEGER NOT NULL,
  file_mtime INTEGER NOT NULL,
  hash TEXT NOT NULL,
  title TEXT NOT NULL,
  author TEXT,
  publisher TEXT,
  has_cover INTEGER NOT NULL DEFAULT 0,
  epub_version TEXT,
  word_count INTEGER NOT NULL,
  added_at INTEGER NOT NULL,
  imported_at INTEGER NOT NULL,
  opened_at INTEGER,
  finished_at INTEGER,
  missing_at INTEGER
);
CREATE INDEX books_hash ON books(hash);
CREATE INDEX books_folder ON books(folder_id);

CREATE TABLE chapters (
  book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  idx INTEGER NOT NULL,
  href TEXT NOT NULL,
  title TEXT,
  linear INTEGER NOT NULL DEFAULT 1,
  word_count INTEGER NOT NULL,
  block_count INTEGER NOT NULL,
  PRIMARY KEY (book_id, idx)
) WITHOUT ROWID;

CREATE TABLE toc (
  book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL,
  depth INTEGER NOT NULL,
  label TEXT NOT NULL,
  chapter_idx INTEGER,
  anchor TEXT,
  PRIMARY KEY (book_id, ord)
) WITHOUT ROWID;

CREATE TABLE headings (
  book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  chapter_idx INTEGER NOT NULL,
  ord INTEGER NOT NULL,
  level INTEGER NOT NULL,
  text TEXT NOT NULL,
  anchor TEXT NOT NULL,
  block INTEGER NOT NULL,
  words_before INTEGER NOT NULL,
  PRIMARY KEY (book_id, chapter_idx, ord)
) WITHOUT ROWID;

CREATE TABLE progress (
  book_id INTEGER PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
  chapter_idx INTEGER NOT NULL,
  block INTEGER NOT NULL,
  block_offset REAL NOT NULL DEFAULT 0,
  percent REAL NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE bookmarks (
  id INTEGER PRIMARY KEY,
  book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  chapter_idx INTEGER NOT NULL,
  block INTEGER NOT NULL,
  label TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX bookmarks_book ON bookmarks(book_id, chapter_idx, block);

CREATE TABLE highlights (
  id INTEGER PRIMARY KEY,
  book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  chapter_idx INTEGER NOT NULL,
  chapter_href TEXT,
  start_block INTEGER NOT NULL,
  start_offset INTEGER NOT NULL,
  end_block INTEGER NOT NULL,
  end_offset INTEGER NOT NULL,
  text TEXT NOT NULL,
  color TEXT NOT NULL CHECK (color IN ('yellow','blue','green','pink')),
  note TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX highlights_book ON highlights(book_id, chapter_idx);

CREATE VIRTUAL TABLE fts USING fts5(
  text, book_id, chapter_idx UNINDEXED, block UNINDEXED,
  tokenize = 'unicode61 remove_diacritics 2'
);
