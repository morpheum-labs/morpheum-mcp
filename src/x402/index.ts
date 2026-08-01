import type { X402Config } from "./config.ts";
import { getFoundingService } from "../founding/service.ts";

export type X402PayBody = {
  /** Required — ties pay to the pending founding payment row. */
  idempotency_key?: string;
  /** Payer wallet (must match paid_quote payer_wallet). */
  payer?: string;
  /** Amount in USDC cents (preferred). */
  amount_cents?: number;
  /** Dollar string alternative, e.g. "0.25" → 25 cents. */
  amount?: string;
  attended?: "human" | "unattended" | "unknown";
  request_id?: string;
};

/**
 * POST /x402/pay — settles a pending founding payment in the SSOT store.
 * Pilot: this endpoint is the settlement authority (no chain yet).
 * Clients must call paid_quote again after a successful pay.
 */
export function createX402Routes(_config: X402Config) {
  return {
    async pay(request: Request): Promise<Response> {
      let body: X402PayBody;
      try {
        body = (await request.json()) as X402PayBody;
      } catch {
        return Response.json(
          { error: { code: "INVALID_PARAMS", message: "JSON body required" } },
          { status: 400 },
        );
      }

      const svc = await getFoundingService();
      const result = await svc.settleX402Payment({
        idempotency_key: body.idempotency_key ?? "",
        payer: body.payer ?? "",
        amount_cents: body.amount_cents,
        amount: body.amount,
        attended: body.attended,
        request_id: body.request_id,
      });

      if (!result.ok) {
        const status =
          result.reason === "payment_not_found"
            ? 404
            : result.reason === "invalid_params"
              ? 400
              : 402;
        return Response.json(
          {
            ok: false,
            error: {
              code: result.reason.toUpperCase(),
              message: result.message,
            },
          },
          { status },
        );
      }

      const payee = svc.getFundingWalletAddress() ?? null;
      return Response.json({
        ok: true,
        operation: "x402::settle_micropayment",
        asset: "USDC",
        network: result.payment.network,
        funding_wallet_address: payee,
        payee,
        idempotency_key: result.payment.idempotency_key,
        amount_cents: result.payment.amount_cents,
        settlement_ref: result.payment.settlement_ref,
        settled_now: result.settled_now,
        note: result.settled_now
          ? "Payment settled in SSOT. Call paid_quote again with the same idempotency_key."
          : "Already settled — retry paid_quote with the same idempotency_key",
      });
    },
  };
}

export { type X402Config, defaultX402Config } from "./config.ts";
