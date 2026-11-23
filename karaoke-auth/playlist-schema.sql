USE homyai_karaoke_accounts;
CREATE TABLE IF NOT EXISTS karaoke_playlists (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  owner_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(80) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id), KEY idx_karaoke_playlist_owner (owner_id),
  CONSTRAINT fk_karaoke_playlist_owner FOREIGN KEY (owner_id) REFERENCES members(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS karaoke_playlist_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  playlist_id BIGINT UNSIGNED NOT NULL,
  source ENUM('server','youtube') NOT NULL,
  track_key VARCHAR(2048) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  title VARCHAR(200) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id), KEY idx_karaoke_playlist_items (playlist_id,id),
  CONSTRAINT fk_karaoke_playlist_items FOREIGN KEY (playlist_id) REFERENCES karaoke_playlists(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
