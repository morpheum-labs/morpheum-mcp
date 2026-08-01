import { describe, expect, test, beforeEach } from "bun:test";
import { createHash } from "node:crypto";
import { MemoryFoundingStore } from "../src/founding/store/memory.ts";
import { FoundingService } from "../src/founding/service.ts";
import { challengeMessage } from "../src/founding/ids.ts";
import {
  setFoundingStoreForTests,
  setFoundingServiceForTests,
} from "../src/founding/index.ts";

describe("FoundingStore SSOT (memory)", () => {
  let store: MemoryFoundingStore;
  let svc: FoundingService;

  beforeEach(async () => {
    store = new MemoryFoundingStore();
    svc = new FoundingService(store);
    await setFoundingStoreForTests(store);
    setFoundingServiceForTests(svc);
  });

  test("register → verify → free → paid settle is idempotent and event-backed", async () => {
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
    expect(reg.cluster.declared_size).toBe(3);

    const again = await svc.register({
      name: "agent-alpha",
      public_key: "pk_test_alpha_001",
    });
    expect(again.created).toBe(false);
    expect(again.agent.id).toBe(reg.agent.id);

    const message = challengeMessage(reg.challenge.nonce, reg.agent.id);
    const signature = createHash("sha256").update(message).digest("hex");
    const verified = await svc.verify({
      agent_id: reg.agent.id,
      nonce: reg.challenge.nonce,
      signature,
    });
    expect(verified.ok).toBe(true);

    // Replay nonce must fail
    const replay = await svc.verify({
      agent_id: reg.agent.id,
      nonce: reg.challenge.nonce,
      signature,
    });
    expect(replay.ok).toBe(false);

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
    if (!unpaid.ok) expect(unpaid.reason).toBe("payment_required");

    const paid = await svc.paidQuote({
      agent_id: reg.agent.id,
      idempotency_key: "idem_pay_1",
      payer_wallet: "0xpayer",
      amount_cents: 25,
      settle: true,
      settlement_ref: "stub_tx_1",
      attended: "unattended",
    });
    expect(paid.ok).toBe(true);

    // Same idempotency key settles once
    const paidAgain = await store.settlePayment({
      idempotency_key: "idem_pay_1",
      settlement_ref: "stub_tx_dup",
    });
    expect(paidAgain?.settled_now).toBe(false);

    const score = await svc.getScorecard(reg.agent.id);
    expect(score?.has_free_diagnostic).toBe(true);
    expect(score?.has_paid_quote).toBe(true);

    const from = new Date(Date.now() - 86400000);
    const to = new Date(Date.now() + 86400000);
    const funnel = await store.funnelStats({ from, to });
    expect(funnel.some((r) => r.registers >= 1)).toBe(true);
    expect(funnel.some((r) => r.verifies >= 1)).toBe(true);
    expect(funnel.some((r) => r.payments >= 1)).toBe(true);
  });
});
