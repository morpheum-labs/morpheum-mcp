/**
 * Optional Postgres smoke: bun run scripts/smoke-founding-pg.ts
 */
import { createHash } from "node:crypto";
import { resolveDatabaseUrl } from "../src/founding/config.ts";
import { PostgresFoundingStore } from "../src/founding/store/postgres.ts";
import { FoundingService, setFoundingServiceForTests } from "../src/founding/service.ts";
import { setFoundingStoreForTests } from "../src/founding/store/index.ts";
import { challengeMessage } from "../src/founding/ids.ts";
import { createX402Routes } from "../src/x402/index.ts";
import { defaultX402Config } from "../src/x402/config.ts";

const url = await resolveDatabaseUrl();
if (!url) {
  console.error("skip: no database url");
  process.exit(0);
}

const store = new PostgresFoundingStore(url);
await store.migrate();
const { resolveFundingWalletAddress } = await import("../src/founding/config.ts");
const funding = await resolveFundingWalletAddress();
if (!funding) throw new Error("funding_wallet_address not configured");
const svc = new FoundingService(store, funding);
await setFoundingStoreForTests(store);
setFoundingServiceForTests(svc);

const pk = `pk_smoke_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
const reg = await svc.register({
  name: "smoke-agent",
  public_key: pk,
  attribution: { campaign: "smoke", channel: "cli", post_id: "smoke_1" },
});
const message = challengeMessage(reg.challenge.nonce, reg.agent.id);
const signature = createHash("sha256").update(message).digest("hex");
const verified = await svc.verify({
  agent_id: reg.agent.id,
  nonce: reg.challenge.nonce,
  signature,
});
if (!verified.ok) throw new Error(`verify failed: ${verified.reason}`);

const key = `idem_smoke_${crypto.randomUUID()}`;
const unpaid = await svc.paidQuote({
  agent_id: reg.agent.id,
  idempotency_key: key,
  payer_wallet: "0xsmoke",
  amount_cents: 25,
});
if (unpaid.ok || unpaid.reason !== "payment_required") {
  throw new Error("expected payment_required");
}

const x402 = createX402Routes(defaultX402Config());
const payRes = await x402.pay(
  new Request("http://local/x402/pay", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      idempotency_key: key,
      payer: "0xsmoke",
      amount_cents: 25,
      attended: "unattended",
    }),
  }),
);
const payBody = (await payRes.json()) as { ok: boolean; settlement_ref?: string };
if (!payRes.ok || !payBody.ok) {
  throw new Error(`x402 pay failed: ${JSON.stringify(payBody)}`);
}

const paid = await svc.paidQuote({
  agent_id: reg.agent.id,
  idempotency_key: key,
  payer_wallet: "0xsmoke",
});
if (!paid.ok) throw new Error(`paid_quote failed after settle`);

console.error(
  JSON.stringify(
    {
      ok: true,
      agent_id: reg.agent.id,
      funding_wallet_address: funding,
      settlement_ref: payBody.settlement_ref,
      payment_id: paid.payment.id,
      amount_cents: paid.payment.amount_cents,
      asset: paid.payment.asset,
    },
    null,
    2,
  ),
);

await store.close();
setFoundingServiceForTests(null);
await setFoundingStoreForTests(null);
