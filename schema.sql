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

-- Employee accounts (the admin logs in with the shop PIN and is not stored here)
CREATE TABLE IF NOT EXISTS app_users (
  id             VARCHAR(36)  NOT NULL PRIMARY KEY,
  username       VARCHAR(64)  NOT NULL,
  display_name   VARCHAR(100) NOT NULL,
  password_hash  VARCHAR(255) NOT NULL,             -- scrypt, never the plain password
  role           VARCHAR(16)  NOT NULL DEFAULT 'employee',
  active         TINYINT(1)   NOT NULL DEFAULT 1,
  created_at     BIGINT       NOT NULL,
  updated_at     BIGINT       NOT NULL,
  last_login_at  BIGINT       NULL,
  UNIQUE KEY uq_app_users_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Logged-in devices. Only a SHA-256 hash of each login token is stored.
CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash    CHAR(64)    NOT NULL PRIMARY KEY,
  user_id       VARCHAR(36) NOT NULL,
  role          VARCHAR(16) NOT NULL,
  created_at    BIGINT      NOT NULL,
  last_seen_at  BIGINT      NOT NULL,
  expires_at    BIGINT      NOT NULL,
  KEY idx_auth_sessions_user (user_id),
  KEY idx_auth_sessions_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
