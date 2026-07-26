export interface X402Config {
  /** x402 payment gateway endpoint (required when require_payment=true) */
  payment_endpoint: string;
  /** Default ERC20 token contract for payments */
  default_token: string;
  /** Maximum credit per agent session (smallest unit, e.g. wei) */
  max_credit_per_session: bigint;
  /** Require payment for all AI operations */
  require_payment: boolean;
}

export const defaultX402Config = (): X402Config => ({
  payment_endpoint: "/x402/pay",
  default_token: "0x0000000000000000000000000000000000000000",
  max_credit_per_session: 1_000_000_000_000_000_000n, // 1 ETH in wei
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

/** In-memory payment receipts — replace with durable settle_micropayment gateway. */
const paidSessions = new Map<string, PaymentSession>();

export function recordPayment(session: PaymentSession): void {
  paidSessions.set(session.session_id, session);
}

export function hasValidPayment(sessionId: string | undefined): boolean {
  if (!sessionId) return false;
  const s = paidSessions.get(sessionId);
  if (!s) return false;
  return new Date(s.expires_at).getTime() > Date.now();
}

export function paymentRequiredResponse(config: X402Config): Response {
  return new Response(
    JSON.stringify({
      error: {
        code: "PAYMENT_REQUIRED",
        message: "x402 payment required before this operation can proceed",
        payment_endpoint: config.payment_endpoint,
        default_token: config.default_token,
      },
    }),
    {
      status: 402,
      headers: {
        "Content-Type": "application/json",
        "X-Payment-Required": "x402",
        "X-Payment-Endpoint": config.payment_endpoint,
      },
    },
  );
}
