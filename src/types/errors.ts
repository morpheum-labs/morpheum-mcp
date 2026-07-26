export type MorpheumErrorCode =
  | "MISSING_SIZE"
  | "MISSING_SLOT"
  | "UNSUPPORTED_TEMPLATE"
  | "STALE_CONTRACT"
  | "INVALID_CONTRACT"
  | "POLICY_DENIED"
  | "AMBIGUITY_REQUIRED"
  | "UNKNOWN_SESSION"
  | "UNKNOWN_CHOICE"
  | "DUPLICATE_SUBMISSION"
  | "PAYMENT_REQUIRED"
  | "INTERNAL";

export class MorpheumError extends Error {
  readonly code: MorpheumErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(
    code: MorpheumErrorCode,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "MorpheumError";
    this.code = code;
    this.details = details;
  }

  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        details: this.details ?? {},
      },
    };
  }
}
