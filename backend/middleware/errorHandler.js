export function notFoundHandler(
  req,
  res
) {
  return res.status(404).json({
    success: false,
    requestId:
      req.context?.requestId || null,
    error: `Route not found: ${req.method} ${req.originalUrl}`,
  });
}

export function errorHandler(
  error,
  req,
  res,
  next
) {
  console.error(
    `[${req.context?.requestId || "no-request-id"}]`,
    error
  );

  const statusCode =
    Number(error.statusCode) || 500;

  return res.status(statusCode).json({
    success: false,
    requestId:
      req.context?.requestId || null,
    error:
      statusCode >= 500
        ? "An unexpected backend error occurred."
        : error.message,
  });
}