import type { MiddlewareHandler } from "hono";
import {
  type X402Config,
  hasValidPayment,
  paymentRequiredResponse,
  recordPayment,
} from "./config.ts";

/**
 * Gates requests behind x402 when require_payment is enabled.
 * Clients present X-Payment-Session after paying at /x402/pay.
 */
export function x402Middleware(config: X402Config): MiddlewareHandler {
  return async (c, next) => {
    if (!config.require_payment) {
      await next();
      return;
    }

    // Payment endpoint itself must remain reachable
    if (c.req.path === config.payment_endpoint || c.req.path === "/x402/pay") {
      await next();
      return;
    }

    const sessionId = c.req.header("X-Payment-Session");
    if (!hasValidPayment(sessionId)) {
      return paymentRequiredResponse(config);
    }

    await next();
  };
}

export function createX402Routes(config: X402Config) {
  return {
    /**
     * POST /x402/pay — stub micropayment settlement (off-chain).
     * Body: { amount, token?, payer, session_id? }
     */
    async pay(request: Request): Promise<Response> {
      let body: {
        amount?: string;
        token?: string;
        payer?: string;
        session_id?: string;
      };
      try {
        body = (await request.json()) as typeof body;
      } catch {
        return Response.json(
          { error: { code: "INVALID_PARAMS", message: "JSON body required" } },
          { status: 400 },
        );
      }

      if (!body.amount || !body.payer) {
        return Response.json(
          {
            error: {
              code: "INVALID_PARAMS",
              message: "amount and payer are required",
            },
          },
          { status: 400 },
        );
      }

      const session_id = body.session_id ?? `pay_${crypto.randomUUID().slice(0, 12)}`;
      const now = Date.now();
      recordPayment({
        session_id,
        paid_at: new Date(now).toISOString(),
        amount: body.amount,
        token: body.token ?? config.default_token,
        payer: body.payer,
        expires_at: new Date(now + 60 * 60 * 1000).toISOString(),
      });

      return Response.json({
        ok: true,
        operation: "x402::settle_micropayment",
        session_id,
        amount: body.amount,
        token: body.token ?? config.default_token,
        header: "X-Payment-Session",
        note: "Include X-Payment-Session on subsequent gateway requests",
      });
    },
  };
}

export { type X402Config, defaultX402Config } from "./config.ts";
