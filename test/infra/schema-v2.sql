-- KURO SNS extensible application records.
-- Apply after schema.sql. This supports feature data not yet normalized into dedicated tables.
-- All access is mediated by the Worker; never expose TiDB credentials to the browser.

CREATE TABLE IF NOT EXISTS sns_records (
  id CHAR(36) NOT NULL PRIMARY KEY,
  kind VARCHAR(40) NOT NULL,
  owner_id CHAR(36) NOT NULL,
  parent_id VARCHAR(64) NULL,
  data JSON NOT NULL,
  visibility ENUM('public','followers','private') NOT NULL DEFAULT 'private',
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at TIMESTAMP(3) NULL,
  KEY idx_sns_records_kind_created (kind, created_at),
  KEY idx_sns_records_owner_kind (owner_id, kind, created_at),
  KEY idx_sns_records_parent (kind, parent_id, created_at),
  KEY idx_sns_records_visibility (kind, visibility, created_at),
  CONSTRAINT fk_sns_records_owner FOREIGN KEY (owner_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS sns_edges (
  id CHAR(36) NOT NULL PRIMARY KEY,
  kind VARCHAR(40) NOT NULL,
  from_user_id CHAR(36) NOT NULL,
  to_user_id CHAR(36) NOT NULL,
  data JSON NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_sns_edges_kind_users (kind, from_user_id, to_user_id),
  KEY idx_sns_edges_to_kind (to_user_id, kind, created_at),
  KEY idx_sns_edges_from_kind (from_user_id, kind, created_at),
  CONSTRAINT fk_sns_edges_from FOREIGN KEY (from_user_id) REFERENCES users(id),
  CONSTRAINT fk_sns_edges_to FOREIGN KEY (to_user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS sns_user_settings (
  user_id CHAR(36) NOT NULL PRIMARY KEY,
  settings JSON NOT NULL,
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_sns_settings_user FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS sns_audit_log (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  actor_id CHAR(36) NULL,
  action VARCHAR(80) NOT NULL,
  resource_kind VARCHAR(40) NULL,
  resource_id VARCHAR(64) NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_sns_audit_actor_created (actor_id, created_at),
  KEY idx_sns_audit_resource (resource_kind, resource_id, created_at),
  CONSTRAINT fk_sns_audit_actor FOREIGN KEY (actor_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS sns_profile_metadata (
  user_id CHAR(36) NOT NULL PRIMARY KEY,
  socials JSON NULL,
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_sns_profile_metadata_user FOREIGN KEY (user_id) REFERENCES users(id)
);
