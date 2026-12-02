// Runtime configuration, read lazily so tests and the server can set env vars first.

const MIN_SECRET_LENGTH = 32;
const DEV_FALLBACK_SECRET = "wine-stewart-dev-only-secret-change-me";

let warnedAboutDevSecret = false;

export function jwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim();
  if (secret && secret.length >= MIN_SECRET_LENGTH) return secret;

  if (process.env.NODE_ENV === "production") {
    throw new Error(`JWT_SECRET must be set to at least ${MIN_SECRET_LENGTH} characters`);
  }
  if (!warnedAboutDevSecret) {
    warnedAboutDevSecret = true;
    console.warn("[config] JWT_SECRET missing or too short - falling back to an insecure dev secret");
  }
  return DEV_FALLBACK_SECRET;
}

/** Called at boot: refuses to start a production server with a weak JWT secret. */
export function assertAuthConfig(): void {
  jwtSecret();
}

export function jwtExpiresIn(): string {
  return process.env.JWT_EXPIRES_IN?.trim() || "7d";
}

/** Only an explicit "true" enables public signup; anything else keeps the instance invite-only. */
export function publicSignupAllowed(): boolean {
  return (process.env.ALLOW_PUBLIC_SIGNUP ?? "false").trim().toLowerCase() === "true";
}

export function corsOrigin(): string | string[] {
  const raw = process.env.CORS_ORIGIN?.trim();
  if (!raw || raw === "*") return "*";
  return raw
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}
