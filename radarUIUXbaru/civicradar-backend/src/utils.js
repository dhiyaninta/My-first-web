class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Validasi input dengan zod; lempar 400 berisi detail per field
function parse(schema, data) {
  const r = schema.safeParse(data);
  if (!r.success) {
    throw new HttpError(
      400,
      'Validasi gagal',
      r.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }))
    );
  }
  return r.data;
}

module.exports = { HttpError, asyncHandler, parse };
