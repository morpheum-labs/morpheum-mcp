import { createHash } from "node:crypto";

/**
 * Dev / Phase-1 signature check.
 * Accepts `dev:${message}` or sha256 hex of the challenge message.
 * Replace with EIP-191 / Ed25519 verification before public launch.
 */
export function verifyChallengeSignature(input: {
  message: string;
  signature: string;
  public_key: string;
}): boolean {
  const sig = input.signature.trim();
  if (!sig) return false;

  if (sig === `dev:${input.message}`) return true;

  const digest = createHash("sha256").update(input.message).digest("hex");
  if (sig.toLowerCase() === digest) return true;

  // Reserved: public_key present for future real verify
  void input.public_key;
  return false;
}
