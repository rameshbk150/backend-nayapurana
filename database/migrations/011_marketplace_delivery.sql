CREATE TABLE IF NOT EXISTS shipments (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id INT UNSIGNED NOT NULL UNIQUE,
  provider ENUM('manual', 'shiprocket') NOT NULL DEFAULT 'manual',
  status ENUM('created', 'booked', 'picked_up', 'in_transit', 'out_for_delivery', 'delivered', 'cancelled', 'exception') NOT NULL DEFAULT 'created',
  carrier VARCHAR(80) NULL,
  tracking_number VARCHAR(100) NULL,
  provider_shipment_id VARCHAR(100) NULL,
  eta DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY (provider, tracking_number),
  UNIQUE KEY (provider, provider_shipment_id),
  INDEX (status, id),
  FOREIGN KEY (order_id) REFERENCES orders (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS shipment_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  shipment_id INT UNSIGNED NOT NULL,
  status VARCHAR(32) NOT NULL,
  description VARCHAR(500) NULL,
  locality VARCHAR(200) NULL,
  occurred_at DATETIME NOT NULL,
  INDEX (shipment_id, occurred_at, id),
  FOREIGN KEY (shipment_id) REFERENCES shipments (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS delivery_agents (
  user_id INT UNSIGNED PRIMARY KEY,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS delivery_assignments (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  shipment_id INT UNSIGNED NOT NULL,
  driver_id INT UNSIGNED NOT NULL,
  status ENUM('assigned', 'accepted', 'revoked', 'completed') NOT NULL DEFAULT 'assigned',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  active_shipment_id INT UNSIGNED GENERATED ALWAYS AS (IF(status IN ('assigned','accepted'), shipment_id, NULL)) STORED,
  UNIQUE KEY (active_shipment_id),
  INDEX (driver_id, status, id),
  FOREIGN KEY (shipment_id) REFERENCES shipments (id),
  FOREIGN KEY (driver_id) REFERENCES delivery_agents (user_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS tracking_sessions (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  assignment_id INT UNSIGNED NOT NULL,
  last_sequence INT UNSIGNED NOT NULL DEFAULT 0,
  started_at DATETIME NOT NULL,
  stopped_at DATETIME NULL,
  active_assignment_id INT UNSIGNED GENERATED ALWAYS AS (IF(stopped_at IS NULL, assignment_id, NULL)) STORED,
  UNIQUE KEY (active_assignment_id),
  FOREIGN KEY (assignment_id) REFERENCES delivery_assignments (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS delivery_location_latest (
  session_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  latitude DECIMAL(9,6) NOT NULL,
  longitude DECIMAL(9,6) NOT NULL,
  accuracy_m DECIMAL(8,2) NOT NULL,
  captured_at DATETIME(3) NOT NULL,
  received_at DATETIME(3) NOT NULL,
  FOREIGN KEY (session_id) REFERENCES tracking_sessions (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS cod_collections (
  order_id INT UNSIGNED PRIMARY KEY,
  assignment_id INT UNSIGNED NOT NULL,
  amount_paise BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (order_id) REFERENCES orders (id),
  FOREIGN KEY (assignment_id) REFERENCES delivery_assignments (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS delivery_proofs (
  shipment_id INT UNSIGNED PRIMARY KEY,
  assignment_id INT UNSIGNED NOT NULL,
  recipient_name VARCHAR(100) NOT NULL,
  note VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (shipment_id) REFERENCES shipments (id),
  FOREIGN KEY (assignment_id) REFERENCES delivery_assignments (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS carrier_webhook_receipts (
  event_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  event JSON NOT NULL,
  received_at DATETIME NOT NULL,
  processed_at DATETIME NULL,
  outcome VARCHAR(80) NULL,
  INDEX (processed_at, received_at)
) ENGINE=InnoDB;

INSERT IGNORE INTO staff_permissions (permission_key, module, description) VALUES
  ('delivery.read', 'delivery', 'View shipments and active delivery health'),
  ('delivery.manage', 'delivery', 'Manage shipments, status and driver assignments');
