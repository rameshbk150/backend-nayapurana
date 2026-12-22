CREATE TABLE IF NOT EXISTS support_conversations (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  mode ENUM('ai','queued','human','resolved') NOT NULL DEFAULT 'ai',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (user_id, id),
  FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS support_messages (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  conversation_id INT UNSIGNED NOT NULL,
  author ENUM('customer','ai','staff') NOT NULL,
  body TEXT NOT NULL,
  sources JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (conversation_id, id),
  FOREIGN KEY (conversation_id) REFERENCES support_conversations (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS support_tickets (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  conversation_id INT UNSIGNED NOT NULL UNIQUE,
  order_id INT UNSIGNED NULL,
  subject VARCHAR(160) NOT NULL,
  status ENUM('open','in_progress','resolved') NOT NULL DEFAULT 'open',
  assigned_to BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (status, id),
  FOREIGN KEY (conversation_id) REFERENCES support_conversations (id),
  FOREIGN KEY (order_id) REFERENCES orders (id),
  FOREIGN KEY (assigned_to) REFERENCES staff_accounts (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS support_ticket_events (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ticket_id INT UNSIGNED NOT NULL,
  staff_id BIGINT UNSIGNED NULL,
  action VARCHAR(32) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (ticket_id, id),
  FOREIGN KEY (ticket_id) REFERENCES support_tickets (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS knowledge_articles (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(100) NOT NULL UNIQUE,
  language VARCHAR(10) NOT NULL,
  published_version INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS knowledge_article_versions (
  article_id INT UNSIGNED NOT NULL,
  version INT UNSIGNED NOT NULL,
  title VARCHAR(150) NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (article_id, version),
  FOREIGN KEY (article_id) REFERENCES knowledge_articles (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS ai_support_runs (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  conversation_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  model VARCHAR(100) NOT NULL,
  status ENUM('running','completed','failed','superseded') NOT NULL,
  input_tokens INT UNSIGNED NOT NULL DEFAULT 0,
  output_tokens INT UNSIGNED NOT NULL DEFAULT 0,
  duration_ms INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (user_id, created_at),
  FOREIGN KEY (conversation_id) REFERENCES support_conversations (id),
  FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS ai_tool_audit (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  run_id INT UNSIGNED NOT NULL,
  tool_name VARCHAR(60) NOT NULL,
  status ENUM('ok','rejected') NOT NULL,
  FOREIGN KEY (run_id) REFERENCES ai_support_runs (id)
) ENGINE=InnoDB;

INSERT IGNORE INTO staff_permissions (permission_key, module, description) VALUES
  ('support.assign', 'support', 'Assign support tickets to eligible staff'),
  ('support.knowledge', 'support', 'Edit and publish customer help articles'),
  ('support.ai_usage', 'support', 'View customer-support AI usage');
