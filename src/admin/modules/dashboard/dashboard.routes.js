const express = require('express');
const authenticate = require('../../middleware/authenticate');
const { authorize } = require('../../middleware/authorize');
const { getOverview } = require('./dashboard.service');
const router = express.Router();

router.get(['/', '/overview'], authenticate, authorize('dashboard.read'), async (req, res) => {
  const overview = await getOverview(req.admin);
  res.json({ success: true, overview });
});

module.exports = router;
