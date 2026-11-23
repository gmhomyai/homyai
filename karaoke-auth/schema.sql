-- Independent database for Karaoke accounts. Does not touch PalPanel.
CREATE DATABASE IF NOT EXISTS homyai_karaoke_accounts CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE homyai_karaoke_accounts;
CREATE TABLE IF NOT EXISTS members (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  username VARCHAR(32) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL,
  display_name VARCHAR(80) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('guest','member','admin') NOT NULL DEFAULT 'guest',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  points INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id), UNIQUE KEY uq_members_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Song entries managed from /admin. Server songs override the scanned library by id;
-- YouTube songs are manual additions that do not need the search API.
CREATE TABLE IF NOT EXISTS karaoke_admin_songs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  source ENUM('server','youtube') NOT NULL,
  track_key VARCHAR(2048) NOT NULL,
  title VARCHAR(200) NOT NULL,
  meta VARCHAR(200) NOT NULL DEFAULT '',
  hidden TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_admin_song (source, track_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One row per visitor per day. Raw IP is never stored, only a SHA-256 hash of IP + user agent.
CREATE TABLE IF NOT EXISTS karaoke_visits (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  visit_date DATE NOT NULL,
  visitor_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_visit_day_key (visit_date, visitor_key),
  KEY idx_visit_date (visit_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
