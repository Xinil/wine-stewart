import type { Request } from "express";
import { ApiError } from "./errors.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Validates a route id before it reaches Postgres, so a bad id is a 400 rather than a 500. */
export function uuidParam(req: Request, name: string): string {
  const raw = req.params[name];
  if (typeof raw !== "string" || !UUID_PATTERN.test(raw)) {
    throw ApiError.badRequest(`Route parameter "${name}" must be a UUID`, "INVALID_ID", { parameter: name });
  }
  return raw;
}
