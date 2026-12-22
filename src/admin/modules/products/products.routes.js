const { z } = require('zod');
const db = require('../../config/db');
const authenticate = require('../../middleware/authenticate');
const { authorize } = require('../../middleware/authorize');
const csrf = require('../../middleware/csrf');
const ApiError = require('../../utils/ApiError');
const { readResource } = require('../../utils/readResource');
const { withTransaction } = require('../../utils/transaction');
const audit = require('../audit/audit.service');

const products = {
  from: 'products AS p LEFT JOIN categories AS c ON c.id = p.category_id',
  fields: `p.id, p.name AS title, c.name AS category_name, p.price, p.status, p.created_at,
    CASE WHEN p.approved_at IS NOT NULL THEN 'approved' WHEN p.status = 'draft' THEN 'pending' END AS review_status`,
  search: ['p.name', 'c.name', 'p.status'],
  orderBy: 'p.id DESC',
  id: 'p.id',
};

const awaitingApproval = "p.status = 'draft' AND p.approved_at IS NULL";
const revision = `SHA2(JSON_ARRAY(
  p.id, p.seller_id, p.category_id, p.updated_at, p.name, p.description, p.price, p.original_price,
  p.product_condition, p.stock, p.brand, p.location, p.city, p.is_negotiable
), 256)`;
const productId = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().int().max(4294967295));
const approval = z.strictObject({ revision: z.string().regex(/^[a-f0-9]{64}$/) });

const router = readResource({
  ...products,
  path: '/verification',
  where: awaitingApproval,
  permission: 'products.moderate',
  detailFields: `${products.fields}, p.description, p.seller_id, p.original_price, p.product_condition,
    p.stock, p.brand, p.location, p.city, IF(p.is_negotiable, 'Yes', 'No') AS negotiable,
    ${revision} AS revision`,
});

router.patch('/verification/:id', csrf, authenticate, authorize('products.moderate'), async (req, res) => {
  const id = productId.safeParse(req.params.id);
  if (!id.success) throw new ApiError(404, 'Product not found');
  const input = approval.safeParse(req.body);
  if (!input.success) throw new ApiError(400, 'A product review revision is required');

  await withTransaction(db, async (connection) => {
    const [result] = await connection.execute(
      `UPDATE products AS p
       SET p.approved_at = UTC_TIMESTAMP(), p.status = 'available'
       WHERE p.id = ? AND (${awaitingApproval}) AND ${revision} = ?`,
      [id.data, input.data.revision],
    );
    if (result.affectedRows !== 1) {
      throw new ApiError(409, 'The product draft changed or was already reviewed');
    }
    await audit.create({
      adminId: req.admin.id,
      action: 'product.approved',
      resource: 'product',
      resourceId: String(id.data),
      ipAddress: req.ip,
      userAgent: req.get('user-agent')?.slice(0, 255),
    }, connection);
  });

  res.json({ success: true, review_status: 'approved' });
});

module.exports = readResource({ ...products, permission: 'products.read' }, router);
