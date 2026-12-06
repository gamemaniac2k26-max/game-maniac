-- Game Maniac: MySQL / MariaDB schema (replaces Cloud Firestore)
-- Each Firestore document becomes one row. The document body is kept as JSON,
-- so the React app keeps the same data shape (drinkLines, foodLines, etc.).

CREATE TABLE IF NOT EXISTS documents (
  collection  VARCHAR(64)  NOT NULL,
  id          VARCHAR(191) NOT NULL,
  data        LONGTEXT     NOT NULL,          -- JSON text of the document
  updated_at  BIGINT       NOT NULL,          -- ms since epoch, set by the server
  PRIMARY KEY (collection, id),
  KEY idx_collection_updated (collection, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One row per collection; bumped on every write or delete.
-- The app polls this cheaply to know when to refresh (replaces onSnapshot).
CREATE TABLE IF NOT EXISTS collection_versions (
  collection  VARCHAR(64) NOT NULL PRIMARY KEY,
  version     BIGINT      NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
