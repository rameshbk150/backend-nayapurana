exports.utcDateTime = (column) => `DATE_FORMAT(${column}, '%Y-%m-%dT%H:%i:%sZ')`;

// TIMESTAMP values are converted to the SQL session zone on read. Convert
// through Unix time before formatting them alongside UTC DATETIME columns.
exports.utcTimestamp = (column) => exports.utcDateTime(
  `TIMESTAMPADD(SECOND, UNIX_TIMESTAMP(${column}), '1970-01-01 00:00:00')`,
);
