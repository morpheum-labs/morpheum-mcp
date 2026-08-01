export interface X402Config {
  payment_endpoint: string;
  default_token: string;
  max_credit_per_session: bigint;
  /** Kept for config shape; campaign mode never globally gates. */
  require_payment: boolean;
}

export const defaultX402Config = (): X402Config => ({
  payment_endpoint: "/x402/pay",
  default_token: "0x0000000000000000000000000000000000000000",
  max_credit_per_session: 1_000_000_000_000_000_000n,
  require_payment: false,
});

export interface PaymentSession {
  session_id: string;
  paid_at: string;
  amount: string;
  token: string;
  payer: string;
  expires_at: string;
}

/** In-memory stub receipts for /x402/pay — founding store is SSOT for paid_quote. */
const paidSessions = new Map<string, PaymentSession>();

export function recordPayment(session: PaymentSession): void {
  paidSessions.set(session.session_id, session);
}
