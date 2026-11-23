-- Member levels: guest ( browse only ), member ( uses points ), admin ( full access ).
USE homyai_karaoke_accounts;
ALTER TABLE members MODIFY COLUMN role ENUM('guest','member','admin') NOT NULL DEFAULT 'guest';
ALTER TABLE members ADD COLUMN points INT NOT NULL DEFAULT 0;

-- Give existing members a starting balance so the new point rules do not lock them out.
UPDATE members SET points=100 WHERE role='member';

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
