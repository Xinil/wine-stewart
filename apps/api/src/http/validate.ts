import type { Request, RequestHandler } from "express";
import { ZodError, type ZodTypeAny, type z } from "zod";
import { ApiError } from "./errors.js";

/**
 * Validates and normalizes `req.body` with a shared Zod schema.
 * Handlers re-read the typed value with `bodyOf()` below (Zod 3 does not narrow `req.body`).
 */
export function validateBody(schema: ZodTypeAny): RequestHandler {
  return (req, _res, next) => {
    try {
      req.body = schema.parse(req.body ?? {});
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        next(
          ApiError.validation(
            err.issues.map((issue) => ({
              path: issue.path.join("."),
              message: issue.message,
            }))
          )
        );
        return;
      }
      next(err);
    }
  };
}

export function bodyOf<S extends ZodTypeAny>(req: Request, schema: S): z.infer<S> {
  return schema.parse(req.body ?? {});
}
