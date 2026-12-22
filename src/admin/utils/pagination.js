exports.getPagination = (query) => {
  const page = Math.min(999999, Math.max(1, Number.parseInt(query.page, 10) || 1));
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 25));
  return { page, limit, offset: (page - 1) * limit };
};

exports.getSearch = (query) => typeof query.q === 'string' ? query.q.trim().slice(0, 100) : '';
