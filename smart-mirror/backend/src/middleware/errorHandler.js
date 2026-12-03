import { AppError } from '../utils/AppError.js';

export const notFoundHandler = (req, _res, next) => {
  next(AppError.notFound(`No route for ${req.method} ${req.path}`));
};

// eslint-disable-next-line no-unused-vars
export const errorHandler = (err, _req, res, _next) => {
  // Malformed JSON bodies from express.json()
  if (err?.type === 'entity.parse.failed') {
    err = AppError.badRequest('Malformed JSON body');
  }
  if (err?.type === 'entity.too.large') {
    err = new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body too large');
  }

  // http-errors from express internals (e.g. serve-static 404 / 403)
  // (serve-static sets expose:false on ENOENT 404s, so key off the status.)
  if (!(err instanceof AppError) && err?.status >= 400 && err.status < 500) {
    const known = { 403: ['FORBIDDEN', 'Forbidden'], 404: ['NOT_FOUND', 'Resource not found'] };
    const [code, message] = known[err.status] ?? ['BAD_REQUEST', 'Bad request'];
    err = new AppError(err.status, code, message);
  }

  if (err instanceof AppError) {
    return res.status(err.status).json({
      error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) },
    });
  }

  console.error('[error] unhandled:', err);
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Something went wrong' } });
};
