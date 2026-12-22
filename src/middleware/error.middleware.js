export const notFound = (req, res) => {
  return res.status(404).json({
    success: false,
    message: "API route not found.",
  });
};

export const errorHandler = (err, req, res, next) => {
  const statusCode = err.statusCode || err.status || 500;

  if (statusCode >= 500) {
    console.error(err.name, err.code || "");
  }

  return res.status(statusCode).json({
    success: false,
    ...(err.publicCode && { code: err.publicCode }),

    message:
      statusCode >= 500
        ? "Internal server error."
        : err.message,
  });
};