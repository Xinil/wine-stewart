import type { Request, RequestHandler } from "express";
import { ApiError } from "../http/errors.js";
import { inventoryForApiToken, type ApiTokenInventory } from "../services/api-tokens.js";

const BEARER_PATTERN = /^Bearer\s+(\S+)$/i;

export function apiInventory(req: Request): ApiTokenInventory {
  if (!req.apiInventory) throw ApiError.unauthorized("API token missing", "API_TOKEN_REQUIRED");
  return req.apiInventory;
}

/**
 * Long-lived cellar token auth for the external API. A token is bound to exactly one cellar, so an
 * agent can never reach data outside the cellar whose token it was given.
 */
export const requireApiToken: RequestHandler = async (req, _res, next) => {
  try {
    const match = BEARER_PATTERN.exec((req.header("authorization") ?? "").trim());
    if (!match) {
      throw ApiError.unauthorized("Send the cellar API token as a bearer token", "API_TOKEN_REQUIRED");
    }
    const inventory = await inventoryForApiToken(match[1]);
    if (!inventory) {
      throw ApiError.unauthorized("That API token is not valid for any cellar", "API_TOKEN_INVALID");
    }
    req.apiInventory = inventory;
    next();
  } catch (err) {
    next(err);
  }
};
