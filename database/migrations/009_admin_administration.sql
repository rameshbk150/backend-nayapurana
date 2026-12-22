CREATE TABLE IF NOT EXISTS staff_invitations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(254) NOT NULL,
  role_id INT UNSIGNED NOT NULL,
  token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME NOT NULL,
  accepted_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY (email),
  UNIQUE KEY (token_hash),
  FOREIGN KEY (role_id) REFERENCES staff_roles (id),
  FOREIGN KEY (created_by) REFERENCES staff_accounts (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS staff_login_attempts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  staff_code VARCHAR(30) NOT NULL,
  stage ENUM('password', 'mfa') NOT NULL,
  outcome ENUM('success', 'failed') NOT NULL,
  ip_address VARCHAR(45) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS admin_settings (
  id TINYINT UNSIGNED NOT NULL,
  console_name VARCHAR(80) NOT NULL DEFAULT 'NayaPurana',
  session_hours TINYINT UNSIGNED NOT NULL DEFAULT 8,
  invitation_hours SMALLINT UNSIGNED NOT NULL DEFAULT 48,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
