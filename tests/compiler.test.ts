import { describe, expect, test } from "bun:test";
import { MorpheumIntentService } from "../src/adapter/index.ts";
import { MorpheumError } from "../src/types/errors.ts";

describe("MorpheumIntentService → @morpheum/intentcompiler", () => {
  test("compiles short ETH and previews a real Execution Contract", () => {
    const svc = new MorpheumIntentService();
    const compiled = svc.compile("short ETH 5x stop 3400 with 10%");
    expect(compiled.session_id).toStartWith("cmp_");
    expect(compiled.breakdown.slots.direction.value).toBe("short");
    expect(compiled.breakdown.resolution.asset.value?.baseAsset).toBe("ETH");
    expect(compiled.can_deploy).toBe(true);
    expect(compiled.deploy_state).not.toBe("resolve");

    const preview = svc.preview(compiled.session_id);
    expect(preview.contract_id).toStartWith("ctr_");
    expect(preview.execution_contract.youSaid).toContain("ETH");
    expect(preview.execution_contract.lines.length).toBeGreaterThan(0);
    expect(preview.source_map.some((l) => l.field === "action")).toBe(true);

    const execution = svc.submit({
      contract_id: preview.contract_id,
      contract_hash: preview.contract_hash,
      approval: { approved: true, approver: "test-user" },
      idempotency_key: `idem-${crypto.randomUUID()}`,
    });
    expect(execution.status).toBe("filled");
    expect(execution.audit_ref).toStartWith("audit://");
  });

  test("rejects non-intent and blocks submit", () => {
    const svc = new MorpheumIntentService();
    const compiled = svc.compile("hello");
    expect(compiled.breakdown.qualification).toBe("non-intent");
    expect(compiled.can_deploy).toBe(false);

    const preview = svc.preview(compiled.session_id);
    expect(() =>
      svc.submit({
        contract_id: preview.contract_id,
        approval: { approved: true, approver: "test-user" },
        idempotency_key: `idem-${crypto.randomUUID()}`,
      }),
    ).toThrow(MorpheumError);
  });

  test("resolve_ambiguity applies ClarifyOption and recompiles", () => {
    const svc = new MorpheumIntentService();
    // Mission without subject → underspecified with asset clarify options
    const compiled = svc.compile("long");
    expect(compiled.deploy_state).toBe("resolve");
    expect(compiled.ambiguities.length).toBeGreaterThan(0);

    const choice = compiled.ambiguities[0]?.choices.find(
      (c) => c.id !== "rewrite",
    );
    expect(choice).toBeDefined();

    const resolved = svc.resolveAmbiguity(compiled.session_id, choice!.id);
    expect(resolved.applied_text.toLowerCase()).toContain("long");
    expect(resolved.session_id).toBe(compiled.session_id);
  });

  test("idempotent submit returns same execution", () => {
    const svc = new MorpheumIntentService();
    const compiled = svc.compile("long BTC with 10%");
    const preview = svc.preview(compiled.session_id);
    const key = `idem-${crypto.randomUUID()}`;
    const a = svc.submit({
      contract_id: preview.contract_id,
      approval: { approved: true, approver: "test-user" },
      idempotency_key: key,
    });
    const b = svc.submit({
      contract_id: preview.contract_id,
      approval: { approved: true, approver: "test-user" },
      idempotency_key: key,
    });
    expect(a.execution_id).toBe(b.execution_id);
  });

  test("capabilities point at real compiler", () => {
    const svc = new MorpheumIntentService();
    const caps = svc.getCapabilities();
    expect(caps.compiler).toBe("@morpheum/intentcompiler");
    expect(caps.supported_assets.length).toBeGreaterThan(0);
  });
});
