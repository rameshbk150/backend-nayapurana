const { z } = require('zod');
const db = require('../../config/db');
const authenticate = require('../../middleware/authenticate');
const { authorize } = require('../../middleware/authorize');
const csrf = require('../../middleware/csrf');
const ApiError = require('../../utils/ApiError');
const { readResource } = require('../../utils/readResource');
const { withTransaction } = require('../../utils/transaction');
const audit = require('../audit/audit.service');

const sellers = {
  from: 'seller_profiles AS s JOIN users AS u ON u.id = s.user_id',
  fields: 's.id, s.shop_name AS store_name, u.name, s.verification_status, s.created_at',
  search: ['s.shop_name', 'u.name', 's.verification_status'],
  orderBy: 's.id DESC',
};

const pendingSeller = `
  s.verification_status = 'pending' AND s.seller_status = 'active'
  AND u.role = 'seller' AND u.status = 'active'
`;
const revision = `SHA2(JSON_ARRAY(
  s.id, s.updated_at, s.seller_type, u.name, u.email,
  s.shop_name, s.shop_description, s.business_email, s.business_phone,
  s.gst_number, s.location, s.address, s.city, s.state, s.pincode
), 256)`;
const sellerId = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().int().max(4294967295));
const approval = z.strictObject({ revision: z.string().regex(/^[a-f0-9]{64}$/) });

const router = readResource({
  ...sellers,
  path: '/verification',
  where: pendingSeller,
  id: 's.id',
  permission: 'sellers.verify',
  detailFields: `${sellers.fields}, u.email, s.seller_type, s.shop_description,
    s.business_email, s.business_phone, s.gst_number, s.location, s.address,
    s.city, s.state, s.pincode, ${revision} AS revision`,
});

router.patch('/verification/:id', csrf, authenticate, authorize('sellers.verify'), async (req, res) => {
  const id = sellerId.safeParse(req.params.id);
  if (!id.success) throw new ApiError(404, 'Seller not found');
  const input = approval.safeParse(req.body);
  if (!input.success) throw new ApiError(400, 'A seller review revision is required');

  await withTransaction(db, async (connection) => {
    const [result] = await connection.execute(
      `UPDATE ${sellers.from}
       SET s.verification_status = 'verified', s.verified_at = NOW()
       WHERE (${pendingSeller}) AND s.id = ? AND ${revision} = ?`,
      [id.data, input.data.revision],
    );
    if (result.affectedRows !== 1) {
      throw new ApiError(409, 'The seller profile changed or was already reviewed');
    }
    await audit.create({
      adminId: req.admin.id,
      action: 'seller.approved',
      resource: 'seller',
      resourceId: String(id.data),
      ipAddress: req.ip,
      userAgent: req.get('user-agent')?.slice(0, 255),
    }, connection);
  });

  res.json({ success: true, status: 'verified' });
});

module.exports = readResource({ ...sellers, id: 's.id', permission: 'sellers.read' }, router);
