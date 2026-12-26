/**
 * The one check for JWT_SECRET. auth.ts signs with it and the request proxy verifies with it, so the proxy never
 * accepts a secret the app refuses. Free of Node-only imports of its own.
 */
import { encodeJwtSecret } from "./auth-core";

// Obvious development or placeholder values.
const KNOWN_WEAK = ["changeme", "change-me", "placeholder", "your-secret", "min_32_chars", "example-secret", "generate_64_char"];

/** The HS256 key. Throws when the secret is missing, shorter than 32 characters or a known placeholder. */
export function jwtSecretKey(secret: string | undefined = process.env.JWT_SECRET): Uint8Array {
  if (secret && KNOWN_WEAK.some((w) => secret.toLowerCase().includes(w))) {
    throw new Error("JWT_SECRET is a known weak/placeholder value — set a strong random secret (openssl rand -hex 32)");
  }
  return encodeJwtSecret(secret, { minLength: 32 });
}
