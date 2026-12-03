import { AppError } from '../utils/AppError.js';

/**
 * Validate and coerce req[source] with a zod schema. The parsed value is
 * stored on req.valid[source] (Express 5 makes req.query read-only).
 */
export const validate = (schema, source = 'query') => (req, _res, next) => {
  const result = schema.safeParse(req[source] ?? {});
  if (!result.success) {
    return next(
      AppError.badRequest(
        'Invalid request parameters',
        result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
      ),
    );
  }
  req.valid = { ...(req.valid ?? {}), [source]: result.data };
  next();
};
