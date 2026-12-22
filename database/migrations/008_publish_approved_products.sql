UPDATE products
SET status = 'available'
WHERE status = 'draft' AND approved_at IS NOT NULL;
