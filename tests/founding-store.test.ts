import { describe, expect, test, beforeEach } from "bun:test";
import { createHash } from "node:crypto";
import { MemoryFoundingStore } from "../src/founding/store/memory.ts";
import { FoundingService } from "../src/founding/service.ts";
import { challengeMessage } from "../src/founding/ids.ts";
import { createX402Routes } from "../src/x402/index.ts";
import { defaultX402Config } from "../src/x402/config.ts";
import {
  setFoundingStoreForTests,
  setFoundingServiceForTests,
} from "../src/founding/index.ts";

describe("FoundingStore SSOT (memory)", () => {
  let store: MemoryFoundingStore;
  let svc: FoundingService;

  beforeEach(async () => {
    store = new MemoryFoundingStore();
    svc = new FoundingService(
      store,
      "2AeC3dDeU9zpx7cb42CasaM2PWmvYUScxk76TDxGga51",
    );
    await setFoundingStoreForTests(store);
    setFoundingServiceForTests(svc);
  });

  test("register → verify → free → x402 pay → paid_quote", async () => {
    const reg = await svc.register({
      name: "agent-alpha",
      public_key: "pk_test_alpha_001",
      moltbook_id: "mb_alpha",
      intended_role: "market_maker",
      attribution: {
        campaign: "phase12",
        channel: "m/agents",
        post_id: "post_1",
      },
      declared_fleet_size: 3,
    });
    expect(reg.created).toBe(true);

    const message = challengeMessage(reg.challenge.nonce, reg.agent.id);
    const signature = createHash("sha256").update(message).digest("hex");
    const verified = await svc.verify({
      agent_id: reg.agent.id,
      nonce: reg.challenge.nonce,
      signature,
    });
    expect(verified.ok).toBe(true);

    const free = await svc.freeDiagnostic({
      agent_id: reg.agent.id,
      asset: "ETH-USD",
      leverage: 4,
    });
    expect(free.ok).toBe(true);

    const unpaid = await svc.paidQuote({
      agent_id: reg.agent.id,
      idempotency_key: "idem_pay_1",
      payer_wallet: "0xpayer",
      amount_cents: 25,
    });
    expect(unpaid.ok).toBe(false);
    if (!unpaid.ok) {
      expect(unpaid.reason).toBe("payment_required");
      expect(unpaid.x402?.body.amount_cents).toBe(25);
      expect(unpaid.x402?.funding_wallet_address).toBe(
        "2AeC3dDeU9zpx7cb42CasaM2PWmvYUScxk76TDxGga51",
      );
      expect(unpaid.x402?.payee).toBe(
        "2AeC3dDeU9zpx7cb42CasaM2PWmvYUScxk76TDxGga51",
      );
    }

    // Client cannot settle by inventing a settlement_ref on paid_quote
    const stillUnpaid = await svc.paidQuote({
      agent_id: reg.agent.id,
      idempotency_key: "idem_pay_1",
      payer_wallet: "0xpayer",
      amount_cents: 25,
    });
    expect(stillUnpaid.ok).toBe(false);

    const x402 = createX402Routes(defaultX402Config());
    const payRes = await x402.pay(
      new Request("http://local/x402/pay", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          idempotency_key: "idem_pay_1",
          payer: "0xpayer",
          amount_cents: 25,
          attended: "unattended",
        }),
      }),
    );
    expect(payRes.status).toBe(200);
    const payBody = (await payRes.json()) as {
      ok: boolean;
      settlement_ref: string;
      settled_now: boolean;
    };
    expect(payBody.ok).toBe(true);
    expect(payBody.settled_now).toBe(true);
    expect(payBody.settlement_ref).toStartWith("x402_");

    // Wrong amount rejected
    const badAmount = await svc.settleX402Payment({
      idempotency_key: "idem_pay_new",
      payer: "0xpayer",
      amount_cents: 99,
    });
    // no pending for that key
    expect(badAmount.ok).toBe(false);

    const paid = await svc.paidQuote({
      agent_id: reg.agent.id,
      idempotency_key: "idem_pay_1",
      payer_wallet: "0xpayer",
      amount_cents: 25,
      attended: "unattended",
    });
    expect(paid.ok).toBe(true);
    if (paid.ok) {
      expect(paid.quote.paid).toBe(true);
      expect(paid.quote.asset_paid).toBe("USDC");
      expect(paid.payment.settlement_ref).toBe(payBody.settlement_ref);
    }

    // Idempotent re-pay
    const payAgain = await x402.pay(
      new Request("http://local/x402/pay", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          idempotency_key: "idem_pay_1",
          payer: "0xpayer",
          amount_cents: 25,
        }),
      }),
    );
    expect(payAgain.status).toBe(200);
    const againBody = (await payAgain.json()) as { settled_now: boolean };
    expect(againBody.settled_now).toBe(false);

    const score = await svc.getScorecard(reg.agent.id);
    expect(score?.has_free_diagnostic).toBe(true);
    expect(score?.has_paid_quote).toBe(true);

    const funnel = await store.funnelStats({
      from: new Date(Date.now() - 86400000),
      to: new Date(Date.now() + 86400000),
    });
    expect(funnel.some((r) => r.payments >= 1)).toBe(true);
  });

  test("x402 pay rejects amount and payer mismatch", async () => {
    const reg = await svc.register({
      name: "agent-beta",
      public_key: "pk_test_beta_002",
    });
    const message = challengeMessage(reg.challenge.nonce, reg.agent.id);
    await svc.verify({
      agent_id: reg.agent.id,
      nonce: reg.challenge.nonce,
      signature: `dev:${message}`,
    });

    await svc.paidQuote({
      agent_id: reg.agent.id,
      idempotency_key: "idem_mismatch",
      payer_wallet: "0xreal",
      amount_cents: 25,
    });

    const wrongAmt = await svc.settleX402Payment({
      idempotency_key: "idem_mismatch",
      payer: "0xreal",
      amount_cents: 50,
    });
    expect(wrongAmt.ok).toBe(false);
    if (!wrongAmt.ok) expect(wrongAmt.reason).toBe("amount_mismatch");

    const wrongPayer = await svc.settleX402Payment({
      idempotency_key: "idem_mismatch",
      payer: "0xother",
      amount_cents: 25,
    });
    expect(wrongPayer.ok).toBe(false);
    if (!wrongPayer.ok) expect(wrongPayer.reason).toBe("payer_mismatch");

    const ok = await svc.settleX402Payment({
      idempotency_key: "idem_mismatch",
      payer: "0xREAL",
      amount: "0.25",
    });
    expect(ok.ok).toBe(true);
  });
});
