const express = require('express');
const { z } = require('zod');
const db = require('../../config/db');
const authenticate = require('../../middleware/authenticate');
const { authorize } = require('../../middleware/authorize');
const csrf = require('../../middleware/csrf');
const audit = require('../audit/audit.service');

const router = express.Router();
const read = [authenticate, authorize('delivery.read')];
const write = [csrf, authenticate, authorize('delivery.manage')];
const idSchema = z.number().int().min(1).max(4294967295);
const shipmentStatus = z.enum(['created', 'booked', 'picked_up', 'in_transit', 'out_for_delivery', 'delivered', 'cancelled', 'exception']);

router.get('/shipments', read, async (req, res) => {
  const { listShipments } = await import('../../../modules/delivery/delivery.service.js');
  const { pageCursor, parse } = await import('../../../shared/operations.js');
  const status = req.query.status === undefined ? null : parse(shipmentStatus, req.query.status);
  res.json({ success: true, ...await listShipments(pageCursor(req.query.before), status) });
});
router.get('/shipments/:id', read, async (req, res) => {
  const { getShipment } = await import('../../../modules/delivery/delivery.service.js');
  const { listCarrierJobs } = await import('../../../modules/delivery/carrier-jobs.js');
  const { numericId, parse } = await import('../../../shared/operations.js');
  const id = parse(numericId, req.params.id);
  const [shipment, carrier] = await Promise.all([getShipment(id), listCarrierJobs(id)]);
  res.json({ success: true, shipment, carrier });
});

const carrierWeights = z.number().positive().max(100);
router.get('/shipments/:id/carrier-rates', authenticate, authorize('delivery.manage'), async (req, res) => {
  const { carrierRates } = await import('../../../modules/delivery/carrier-jobs.js');
  const { numericId, parse } = await import('../../../shared/operations.js');
  const id = parse(numericId, req.params.id);
  const input = parse(z.strictObject({ pickupPincode: z.string().regex(/^[1-9]\d{5}$/), weight: z.coerce.number().pipe(carrierWeights) }), req.query);
  res.json({ success: true, options: await carrierRates(id, input) });
});
router.post('/shipments/:id/carrier-actions/:kind', write, async (req, res) => {
  const { queueCarrierJob } = await import('../../../modules/delivery/carrier-jobs.js');
  const { numericId, parse } = await import('../../../shared/operations.js');
  const id = parse(numericId, req.params.id);
  const kind = parse(z.enum(['book', 'pickup', 'cancel']), req.params.kind);
  const schemas = {
    book: z.strictObject({ pickupLocation: z.string().trim().min(1).max(80),
      length: z.number().positive().max(300), breadth: z.number().positive().max(300), height: z.number().positive().max(300),
      weight: carrierWeights, courierId: idSchema.optional() }),
    pickup: z.strictObject({}),
    cancel: z.strictObject({ providerOrderId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional() }),
  };
  const input = parse(schemas[kind], req.body ?? {});
  await queueCarrierJob(id, kind, input, (connection) => audit.record(req, {
    action: `delivery.carrier_${kind}_queued`, resource: 'shipment', resourceId: String(id),
  }, connection));
  res.status(202).json({ success: true });
});
router.get('/delivery-agents', read, async (req, res) => {
  const { pageCursor } = await import('../../../shared/operations.js');
  const before = pageCursor(req.query.before);
  const [agents] = await db.execute(`SELECT a.user_id, u.name, a.active FROM delivery_agents a
    JOIN users u ON u.id = a.user_id WHERE (? IS NULL OR u.id < ?) ORDER BY u.id DESC LIMIT 26`, [before, before]);
  res.json({ success: true, agents: agents.slice(0, 25), nextCursor: agents.length > 25 ? agents[24].user_id : null });
});
router.put('/delivery-agents/:id', write, async (req, res) => {
  const { registerAgent } = await import('../../../modules/delivery/delivery.service.js');
  const { numericId, parse } = await import('../../../shared/operations.js');
  const id = parse(numericId, req.params.id);
  const { active } = parse(z.strictObject({ active: z.boolean() }), req.body);
  await registerAgent(id, active, (connection) => audit.record(req, {
    action: 'delivery.agent_updated', resource: 'delivery_agent', resourceId: String(id), details: { active },
  }, connection));
  res.json({ success: true });
});
router.post('/shipments/:id/assignments', write, async (req, res) => {
  const { assignDriver } = await import('../../../modules/delivery/delivery.service.js');
  const { numericId, parse } = await import('../../../shared/operations.js');
  const id = parse(numericId, req.params.id);
  const { driverId } = parse(z.strictObject({ driverId: idSchema.nullable() }), req.body);
  const assignmentId = await assignDriver(id, driverId, (connection) => audit.record(req, {
    action: driverId ? 'delivery.assigned' : 'delivery.revoked', resource: 'shipment', resourceId: String(id), details: { driverId },
  }, connection));
  res.json({ success: true, assignmentId });
});
router.put('/shipments/:id/carrier', write, async (req, res) => {
  const { linkCarrier } = await import('../../../modules/delivery/delivery.service.js');
  const { numericId, parse } = await import('../../../shared/operations.js');
  const id = parse(numericId, req.params.id);
  const input = parse(z.strictObject({
    carrier: z.string().trim().min(1).max(80), trackingNumber: z.string().trim().regex(/^[A-Za-z0-9-]{1,100}$/),
    providerShipmentId: z.string().trim().min(1).max(100).optional(), eta: z.iso.datetime().optional(),
  }), req.body);
  await linkCarrier(id, input, (connection) => audit.record(req, {
    action: 'delivery.carrier_linked', resource: 'shipment', resourceId: String(id),
  }, connection));
  res.json({ success: true });
});

module.exports = router;
