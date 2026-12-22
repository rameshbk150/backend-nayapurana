INSERT IGNORE INTO staff_role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM staff_roles r JOIN staff_permissions p ON p.permission_key = 'support.assign'
WHERE r.role_key = 'support_manager';

INSERT IGNORE INTO knowledge_articles (slug, language) VALUES ('track-your-order', 'en'), ('contact-support', 'en');

INSERT IGNORE INTO knowledge_article_versions (article_id, version, title, body)
SELECT id, 1, 'Track a delivery', 'Open My orders and select the purchase. Choose Track shipments to see the latest status for each delivery. Multi-seller orders can arrive separately. Estimates appear when a carrier supplies one. If a driver shares a position, the tracking page shows when it was last updated.'
FROM knowledge_articles WHERE slug = 'track-your-order' AND language = 'en';

INSERT IGNORE INTO knowledge_article_versions (article_id, version, title, body)
SELECT id, 1, 'Contact NayaPurana support', 'Open Help and support and select Open a support ticket. Add a subject and describe the problem. You can check the status and reply from My tickets. Use marketplace chat to contact a seller about their listing.'
FROM knowledge_articles WHERE slug = 'contact-support' AND language = 'en';

UPDATE knowledge_articles SET published_version = 1 WHERE slug IN ('track-your-order', 'contact-support')
  AND language = 'en' AND published_version IS NULL
  AND EXISTS (SELECT 1 FROM knowledge_article_versions WHERE article_id = knowledge_articles.id AND version = 1);
