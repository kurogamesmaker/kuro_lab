-- KURO SNS core schema for TiDB Cloud (MySQL-compatible).
-- Apply this file to a new database before enabling the Worker API.
-- IDs for Supabase-authenticated users are their Supabase Auth UUIDs.

CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) NOT NULL PRIMARY KEY,
  auth_email VARCHAR(320) NULL,
  handle VARCHAR(30) NOT NULL,
  display_name VARCHAR(80) NOT NULL DEFAULT '',
  bio VARCHAR(300) NOT NULL DEFAULT '',
  avatar_url VARCHAR(2048) NULL,
  profile_url VARCHAR(2048) NULL,
  is_private BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_users_handle (handle),
  KEY idx_users_display_name (display_name)
);

CREATE TABLE IF NOT EXISTS posts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  author_id CHAR(36) NOT NULL,
  parent_id BIGINT UNSIGNED NULL,
  body TEXT NOT NULL,
  image_url VARCHAR(2048) NULL,
  visibility ENUM('public','followers','private') NOT NULL DEFAULT 'public',
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at TIMESTAMP(3) NULL,
  KEY idx_posts_author_created (author_id, created_at),
  KEY idx_posts_parent_created (parent_id, created_at),
  KEY idx_posts_feed_created (visibility, created_at),
  CONSTRAINT fk_posts_author FOREIGN KEY (author_id) REFERENCES users(id),
  CONSTRAINT fk_posts_parent FOREIGN KEY (parent_id) REFERENCES posts(id)
);

CREATE TABLE IF NOT EXISTS post_history (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  post_id BIGINT UNSIGNED NOT NULL,
  editor_id CHAR(36) NOT NULL,
  body TEXT NOT NULL,
  edited_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_post_history_post (post_id, edited_at),
  CONSTRAINT fk_post_history_post FOREIGN KEY (post_id) REFERENCES posts(id),
  CONSTRAINT fk_post_history_editor FOREIGN KEY (editor_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS media_assets (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  owner_id CHAR(36) NOT NULL,
  provider VARCHAR(24) NOT NULL DEFAULT 'cloudinary',
  public_id VARCHAR(255) NOT NULL,
  secure_url VARCHAR(2048) NOT NULL,
  resource_type ENUM('image','video','raw') NOT NULL DEFAULT 'image',
  format VARCHAR(32) NULL,
  width INT UNSIGNED NULL,
  height INT UNSIGNED NULL,
  bytes BIGINT UNSIGNED NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_media_public_id (provider, public_id),
  KEY idx_media_owner_created (owner_id, created_at),
  CONSTRAINT fk_media_owner FOREIGN KEY (owner_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS post_media (
  post_id BIGINT UNSIGNED NOT NULL,
  media_id BIGINT UNSIGNED NOT NULL,
  sort_order SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (post_id, media_id),
  CONSTRAINT fk_post_media_post FOREIGN KEY (post_id) REFERENCES posts(id),
  CONSTRAINT fk_post_media_asset FOREIGN KEY (media_id) REFERENCES media_assets(id)
);

CREATE TABLE IF NOT EXISTS follows (
  follower_id CHAR(36) NOT NULL,
  followed_id CHAR(36) NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (follower_id, followed_id),
  KEY idx_follows_followed (followed_id, created_at),
  CONSTRAINT fk_follows_follower FOREIGN KEY (follower_id) REFERENCES users(id),
  CONSTRAINT fk_follows_followed FOREIGN KEY (followed_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS post_reactions (
  user_id CHAR(36) NOT NULL,
  post_id BIGINT UNSIGNED NOT NULL,
  reaction VARCHAR(24) NOT NULL DEFAULT 'like',
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, post_id, reaction),
  KEY idx_post_reactions_post (post_id, created_at),
  CONSTRAINT fk_post_reactions_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_post_reactions_post FOREIGN KEY (post_id) REFERENCES posts(id)
);

CREATE TABLE IF NOT EXISTS bookmarks (
  user_id CHAR(36) NOT NULL,
  post_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, post_id),
  KEY idx_bookmarks_created (user_id, created_at),
  CONSTRAINT fk_bookmarks_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_bookmarks_post FOREIGN KEY (post_id) REFERENCES posts(id)
);

CREATE TABLE IF NOT EXISTS stories (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  author_id CHAR(36) NOT NULL,
  body VARCHAR(2000) NOT NULL DEFAULT '',
  image_url VARCHAR(2048) NULL,
  media_id BIGINT UNSIGNED NULL,
  expires_at TIMESTAMP(3) NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_stories_author_created (author_id, created_at),
  KEY idx_stories_expiry (expires_at),
  CONSTRAINT fk_stories_author FOREIGN KEY (author_id) REFERENCES users(id),
  CONSTRAINT fk_stories_media FOREIGN KEY (media_id) REFERENCES media_assets(id)
);

CREATE TABLE IF NOT EXISTS conversations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  is_group BOOLEAN NOT NULL DEFAULT FALSE,
  title VARCHAR(100) NULL,
  created_by CHAR(36) NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_conversations_created (created_by, created_at),
  CONSTRAINT fk_conversations_creator FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id BIGINT UNSIGNED NOT NULL,
  user_id CHAR(36) NOT NULL,
  last_read_at TIMESTAMP(3) NULL,
  muted BOOLEAN NOT NULL DEFAULT FALSE,
  joined_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (conversation_id, user_id),
  KEY idx_conversation_members_user (user_id, joined_at),
  CONSTRAINT fk_conversation_members_conversation FOREIGN KEY (conversation_id) REFERENCES conversations(id),
  CONSTRAINT fk_conversation_members_user FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS messages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  conversation_id BIGINT UNSIGNED NOT NULL,
  sender_id CHAR(36) NOT NULL,
  body TEXT NOT NULL,
  image_url VARCHAR(2048) NULL,
  media_id BIGINT UNSIGNED NULL,
  reply_to_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  edited_at TIMESTAMP(3) NULL,
  deleted_at TIMESTAMP(3) NULL,
  KEY idx_messages_conversation_created (conversation_id, created_at),
  KEY idx_messages_sender_created (sender_id, created_at),
  CONSTRAINT fk_messages_conversation FOREIGN KEY (conversation_id) REFERENCES conversations(id),
  CONSTRAINT fk_messages_sender FOREIGN KEY (sender_id) REFERENCES users(id),
  CONSTRAINT fk_messages_media FOREIGN KEY (media_id) REFERENCES media_assets(id),
  CONSTRAINT fk_messages_reply FOREIGN KEY (reply_to_id) REFERENCES messages(id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  recipient_id CHAR(36) NOT NULL,
  actor_id CHAR(36) NULL,
  kind VARCHAR(32) NOT NULL,
  entity_type VARCHAR(32) NULL,
  entity_id VARCHAR(64) NULL,
  body VARCHAR(500) NOT NULL DEFAULT '',
  read_at TIMESTAMP(3) NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_notifications_recipient_created (recipient_id, created_at),
  KEY idx_notifications_unread (recipient_id, read_at, created_at),
  CONSTRAINT fk_notifications_recipient FOREIGN KEY (recipient_id) REFERENCES users(id),
  CONSTRAINT fk_notifications_actor FOREIGN KEY (actor_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS communities (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  owner_id CHAR(36) NOT NULL,
  name VARCHAR(80) NOT NULL,
  description VARCHAR(500) NOT NULL DEFAULT '',
  invite_code VARCHAR(64) NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_communities_invite (invite_code),
  KEY idx_communities_owner (owner_id, created_at),
  CONSTRAINT fk_communities_owner FOREIGN KEY (owner_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS community_members (
  community_id BIGINT UNSIGNED NOT NULL,
  user_id CHAR(36) NOT NULL,
  role ENUM('owner','admin','moderator','member') NOT NULL DEFAULT 'member',
  banned BOOLEAN NOT NULL DEFAULT FALSE,
  joined_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (community_id, user_id),
  KEY idx_community_members_user (user_id, joined_at),
  CONSTRAINT fk_community_members_community FOREIGN KEY (community_id) REFERENCES communities(id),
  CONSTRAINT fk_community_members_user FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS channels (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  community_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(80) NOT NULL,
  topic VARCHAR(200) NOT NULL DEFAULT '',
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_channels_community (community_id, created_at),
  CONSTRAINT fk_channels_community FOREIGN KEY (community_id) REFERENCES communities(id)
);

CREATE TABLE IF NOT EXISTS channel_messages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  channel_id BIGINT UNSIGNED NOT NULL,
  sender_id CHAR(36) NOT NULL,
  body TEXT NOT NULL,
  image_url VARCHAR(2048) NULL,
  media_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  edited_at TIMESTAMP(3) NULL,
  deleted_at TIMESTAMP(3) NULL,
  KEY idx_channel_messages_created (channel_id, created_at),
  CONSTRAINT fk_channel_messages_channel FOREIGN KEY (channel_id) REFERENCES channels(id),
  CONSTRAINT fk_channel_messages_sender FOREIGN KEY (sender_id) REFERENCES users(id),
  CONSTRAINT fk_channel_messages_media FOREIGN KEY (media_id) REFERENCES media_assets(id)
);

CREATE TABLE IF NOT EXISTS message_reactions (
  message_id BIGINT UNSIGNED NOT NULL,
  user_id CHAR(36) NOT NULL,
  reaction VARCHAR(24) NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (message_id, user_id),
  KEY idx_message_reactions_user (user_id, created_at),
  CONSTRAINT fk_message_reactions_message FOREIGN KEY (message_id) REFERENCES messages(id),
  CONSTRAINT fk_message_reactions_user FOREIGN KEY (user_id) REFERENCES users(id)
);
