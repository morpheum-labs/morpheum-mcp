import {
  type X402Config,
  recordPayment,
} from "./config.ts";

export function createX402Routes(config: X402Config) {
  return {
    /**
     * POST /x402/pay — stub micropayment settlement for paid_quote.
     * Body: { amount, token?, payer, session_id? }
     * Campaign mode: not a global gate — founding service settles via store.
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
        settlement_ref: session_id,
        note: "Pass settlement_ref to paid_quote with settle=true",
      });
    },
  };
}

export { type X402Config, defaultX402Config } from "./config.ts";
