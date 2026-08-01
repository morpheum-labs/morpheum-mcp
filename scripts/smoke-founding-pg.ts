/**
 * Optional Postgres smoke: bun run scripts/smoke-founding-pg.ts
 * Skips when no DATABASE_URL / cf.yaml.
 */
import { createHash } from "node:crypto";
import { resolveDatabaseUrl } from "../src/founding/config.ts";
import { PostgresFoundingStore } from "../src/founding/store/postgres.ts";
import { FoundingService } from "../src/founding/service.ts";
import { challengeMessage } from "../src/founding/ids.ts";

const url = await resolveDatabaseUrl();
if (!url) {
  console.error("skip: no database url");
  process.exit(0);
}

const store = new PostgresFoundingStore(url);
await store.migrate();
const svc = new FoundingService(store);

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

const free = await svc.freeDiagnostic({ agent_id: reg.agent.id });
if (!free.ok) throw new Error(`free failed: ${free.reason}`);

const key = `idem_smoke_${crypto.randomUUID()}`;
const paid = await svc.paidQuote({
  agent_id: reg.agent.id,
  idempotency_key: key,
  payer_wallet: "0xsmoke",
  settle: true,
  settlement_ref: `ref_${key}`,
  attended: "unattended",
});
if (!paid.ok) throw new Error(`paid failed: ${"reason" in paid ? paid.reason : "?"}`);

const funnel = await store.funnelStats({
  from: new Date(Date.now() - 86400000),
  to: new Date(Date.now() + 3600000),
});

console.error(
  JSON.stringify(
    {
      ok: true,
      agent_id: reg.agent.id,
      cluster_id: reg.cluster.id,
      funnel_days: funnel.length,
    },
    null,
    2,
  ),
);

await store.close();
