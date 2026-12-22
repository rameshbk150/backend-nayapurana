const express = require('express');
const authenticate = require('../../middleware/authenticate');
const { authorize } = require('../../middleware/authorize');
const { getPagination, getSearch } = require('../../utils/pagination');
const { getAnalytics } = require('./dashboard.service');

const router = express.Router();

router.get('/', authenticate, authorize('reports.read'), async (req, res) => {
  const result = await getAnalytics(req.admin, getSearch(req.query), getPagination(req.query));
  res.json({ success: true, ...result });
});

module.exports = router;
