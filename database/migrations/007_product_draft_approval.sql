ALTER TABLE products ADD COLUMN approved_at DATETIME NULL DEFAULT NULL;

INSERT INTO staff_role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM staff_roles AS r
JOIN staff_permissions AS p ON p.permission_key = 'products.moderate'
LEFT JOIN staff_role_permissions AS g
  ON g.role_id = r.id AND g.permission_id = p.id
WHERE r.role_key = 'admin' AND g.role_id IS NULL;
