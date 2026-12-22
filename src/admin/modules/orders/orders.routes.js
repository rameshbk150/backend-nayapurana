const { readResource } = require('../../utils/readResource');
const authenticate = require('../../middleware/authenticate');
const { authorize } = require('../../middleware/authorize');
const csrf = require('../../middleware/csrf');
const audit = require('../audit/audit.service');
const { Router } = require('express');
const { z } = require('zod');

const router = Router();
router.get('/:id', authenticate, authorize('orders.read'), async (req, res) => {
  const { numericId, parse } = await import('../../../shared/operations.js');
  const { inspectSellerOrder } = await import('../../../modules/orders/orders.service.js');
  const item = await inspectSellerOrder(parse(numericId, req.params.id));
  res.json({ success: true, item: { ...item, status: item.order_status } });
});
router.post('/:id/cancel', csrf, authenticate, authorize('orders.manage'), async (req, res) => {
  const { numericId, parse } = await import('../../../shared/operations.js');
  const { changeSellerOrder } = await import('../../../modules/orders/orders.service.js');
  const id = parse(numericId, req.params.id);
  const { reason } = parse(z.strictObject({ reason: z.string().trim().min(3).max(500) }), req.body);
  await changeSellerOrder(id, {}, 'cancel', reason, (connection) => audit.record(req, {
    action: 'order.cancelled', resource: 'order', resourceId: String(id), details: { reason },
  }, connection));
  res.json({ success: true });
});

module.exports = readResource({
  from: 'orders AS o JOIN users AS u ON u.id = o.buyer_id',
  fields: 'o.id, o.order_number, u.name AS buyer_name, o.total_amount, o.order_status AS status, o.created_at',
  search: ['o.order_number', 'u.name', 'o.order_status'],
  orderBy: 'o.id DESC',
  permission: 'orders.read',
}, router);
