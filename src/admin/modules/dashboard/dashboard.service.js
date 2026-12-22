const db = require('../../config/db');
const { hasPermission } = require('../../middleware/authorize');

const metrics = [
  { key: 'totalUsers', label: 'Total users', permission: 'users.read', sql: 'SELECT COUNT(*) FROM users' },
  { key: 'totalSellers', label: 'Total sellers', permission: 'sellers.read', sql: 'SELECT COUNT(*) FROM seller_profiles' },
  { key: 'totalProducts', label: 'Total products', permission: 'products.read', sql: 'SELECT COUNT(*) FROM products' },
  { key: 'totalOrders', label: 'Total orders', permission: 'orders.read', sql: 'SELECT COUNT(*) FROM orders' },
  {
    key: 'pendingSellerReviews', label: 'Sellers awaiting verification', permission: 'sellers.read',
    sql: "SELECT COUNT(*) FROM seller_profiles WHERE verification_status = 'pending'",
  },
  {
    key: 'pendingProductReviews', label: 'Products awaiting review', permission: 'products.read',
    sql: "SELECT COUNT(*) FROM products WHERE status = 'pending'",
  },
  {
    key: 'recordedRevenue', label: 'Recorded revenue (INR)', permission: 'finance.read',
    sql: "SELECT COALESCE(SUM(total_amount), 0) FROM orders WHERE payment_status = 'paid'",
  },
];

function visibleMetrics(staff) {
  return metrics.filter(({ permission }) => hasPermission(staff, permission));
}

async function readMetrics(definitions) {
  if (!definitions.length) return {};
  const columns = definitions.map(({ key, sql }) => `(${sql}) AS ${key}`).join(', ');
  const [[row]] = await db.query(`SELECT ${columns}`);
  return row;
}

async function readTrend(sql) {
  const [rows] = await db.query(sql);
  return rows.map(({ label, value }) => ({ label, value: Number(value) }));
}

exports.getOverview = async (staff) => {
  const [totals, userTrend, revenueTrend] = await Promise.all([
    readMetrics(visibleMetrics(staff)),
    hasPermission(staff, 'users.read') && readTrend(`
      SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS label, COUNT(*) AS value
      FROM users WHERE created_at >= CURRENT_DATE - INTERVAL 29 DAY
      GROUP BY label ORDER BY label`),
    hasPermission(staff, 'finance.read') && readTrend(`
      SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS label, SUM(total_amount) AS value
      FROM orders WHERE payment_status = 'paid' AND created_at >= CURRENT_DATE - INTERVAL 29 DAY
      GROUP BY label ORDER BY label`),
  ]);
  const { pendingSellerReviews, pendingProductReviews, ...overview } = totals;
  if (pendingSellerReviews !== undefined || pendingProductReviews !== undefined) {
    overview.pendingReviews = (pendingSellerReviews ?? 0) + (pendingProductReviews ?? 0);
  }
  if (userTrend) overview.userTrend = userTrend;
  if (revenueTrend) {
    overview.revenueTrend = revenueTrend;
    overview.currency = 'INR';
  }
  return overview;
};

exports.getAnalytics = async (staff, search, { limit, offset }) => {
  const period = 'All time';
  const query = search.toLowerCase();
  const definitions = visibleMetrics(staff).filter(({ label }) => (
    label.toLowerCase().includes(query) || period.toLowerCase().includes(query)
  ));
  const page = definitions.slice(offset, offset + limit);
  const values = await readMetrics(page);
  return {
    items: page.map(({ key, label }) => ({ metric: label, value: values[key], period })),
    total: definitions.length,
  };
};
