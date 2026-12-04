import jwt from "jsonwebtoken";
import { jwtExpiresIn, jwtSecret } from "../config.js";
import { ApiError } from "../http/errors.js";

export const TOKEN_ISSUER = "wine-stewart";
export const TOKEN_AUDIENCE = "wine-stewart-app";

export interface AuthTokenPayload {
  sub: string;
  email: string;
  isInstanceAdmin: boolean;
}

export function signAuthToken(payload: AuthTokenPayload): string {
  const options: jwt.SignOptions = {
    algorithm: "HS256",
    issuer: TOKEN_ISSUER,
    audience: TOKEN_AUDIENCE,
    expiresIn: jwtExpiresIn() as jwt.SignOptions["expiresIn"],
  };
  return jwt.sign(payload, jwtSecret(), options);
}

export function verifyAuthToken(rawToken: string): AuthTokenPayload {
  let decoded: string | jwt.JwtPayload;
  try {
    decoded = jwt.verify(rawToken, jwtSecret(), {
      algorithms: ["HS256"],
      issuer: TOKEN_ISSUER,
      audience: TOKEN_AUDIENCE,
    });
  } catch {
    throw ApiError.unauthorized("Session token is invalid or has expired", "INVALID_TOKEN");
  }

  if (typeof decoded === "string" || typeof decoded.sub !== "string" || !decoded.sub) {
    throw ApiError.unauthorized("Session token is malformed", "INVALID_TOKEN");
  }

  return {
    sub: decoded.sub,
    email: typeof decoded.email === "string" ? decoded.email : "",
    isInstanceAdmin: decoded.isInstanceAdmin === true,
  };
}
