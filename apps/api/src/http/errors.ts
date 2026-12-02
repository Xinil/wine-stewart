import type { ErrorRequestHandler, RequestHandler } from "express";

/**
 * Every failure leaves the API in the same shape:
 *   { "error": { "code": "SOME_CODE", "message": "...", "details": ... } }
 * The Expo app switches on `code`, never on the message text.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }

  static badRequest(message = "Bad request", code = "BAD_REQUEST", details?: unknown): ApiError {
    return new ApiError(400, code, message, details);
  }

  static validation(details: unknown, message = "Request validation failed"): ApiError {
    return new ApiError(400, "VALIDATION_ERROR", message, details);
  }

  static unauthorized(message = "Authentication required", code = "UNAUTHENTICATED"): ApiError {
    return new ApiError(401, code, message);
  }

  static forbidden(message = "You do not have access to this resource", code = "FORBIDDEN"): ApiError {
    return new ApiError(403, code, message);
  }

  static notFound(message = "Not found", code = "NOT_FOUND"): ApiError {
    return new ApiError(404, code, message);
  }

  static conflict(message = "Request conflicts with the current state", code = "CONFLICT"): ApiError {
    return new ApiError(409, code, message);
  }

  toBody(): { error: { code: string; message: string; details?: unknown } } {
    const error: { code: string; message: string; details?: unknown } = {
      code: this.code,
      message: this.message,
    };
    if (this.details !== undefined) error.details = this.details;
    return { error };
  }
}

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({
    error: { code: "NOT_FOUND", message: `No route for ${req.method} ${req.originalUrl}` },
  });
};

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (res.headersSent) return;

  if (err instanceof ApiError) {
    res.status(err.status).json(err.toBody());
    return;
  }

  const pgCode = (err as { code?: string }).code;
  if (pgCode === "23505") {
    res.status(409).json({
      error: { code: "UNIQUE_VIOLATION", message: "That record already exists" },
    });
    return;
  }

  if ((err as { type?: string }).type === "entity.parse.failed") {
    res.status(400).json({
      error: { code: "INVALID_JSON", message: "Request body is not valid JSON" },
    });
    return;
  }

  console.error("[api] unhandled error", err);
  res.status(500).json({
    error: { code: "INTERNAL_ERROR", message: "Internal server error" },
  });
};
