CREATE TABLE IF NOT EXISTS carrier_jobs (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  shipment_id INT UNSIGNED NOT NULL,
  kind ENUM('book','pickup','cancel') NOT NULL,
  state ENUM('queued','running','done','failed','review') NOT NULL DEFAULT 'queued',
  input JSON NOT NULL,
  result JSON NULL,
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  available_at DATETIME NOT NULL DEFAULT (UTC_TIMESTAMP()),
  started_at DATETIME NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY (shipment_id, kind),
  INDEX (state, available_at, id),
  FOREIGN KEY (shipment_id) REFERENCES shipments (id)
) ENGINE=InnoDB;
