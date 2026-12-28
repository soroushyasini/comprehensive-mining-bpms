-- Requires 001, 002. Personal settings for active USERS only, no module grants.
CREATE TABLE emcore_bale_pairs (
    usr_uid CHAR(32) PRIMARY KEY,
    ticket CHAR(32) NOT NULL UNIQUE,
    token_hash CHAR(64) NULL UNIQUE,
    expires_at DATETIME NOT NULL,
    bale_id BIGINT NULL,
    chat_id BIGINT NULL,
    display_name VARCHAR(160) NULL,
    accepted_at DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE emcore_bale_links (
    usr_uid CHAR(32) PRIMARY KEY,
    bale_id BIGINT NOT NULL UNIQUE,
    chat_id BIGINT NOT NULL UNIQUE,
    display_name VARCHAR(160) NOT NULL,
    version_id CHAR(32) NOT NULL UNIQUE,
    verified_at DATETIME NOT NULL,
    test_state VARCHAR(16) NOT NULL DEFAULT 'pending',
    test_at DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE emcore_bale_updates (
    bot_name VARCHAR(64) NOT NULL,
    update_id BIGINT NOT NULL,
    result_json TEXT NOT NULL,
    recorded_at DATETIME NOT NULL,
    PRIMARY KEY (bot_name,update_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
