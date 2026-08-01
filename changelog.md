# Changelog

## 2026-08-01 — funding_wallet_address as payment payee

- Load `funding_wallet_address` from `deployprivaate/cf.yaml` or `FUNDING_WALLET_ADDRESS`.
- Expose payee on `payment_required`, `/x402/pay`, `/health`, and `/agents`.

## 2026-08-01 — x402 pilot settlement wired to SSOT

- `/x402/pay` settles pending `paid_quote` rows in Postgres/memory (USDC cents).
- Validates `idempotency_key`, `payer`, and `amount_cents` against the pending payment.
- Removed client-trusted `settle` / invented `settlement_ref` on `paid_quote`.
- Flow: `paid_quote` → `POST /x402/pay` → retry `paid_quote`.

## 2026-08-01 — Campaign mode trim (Moltbook Phase 1–2)

- Documented campaign keep/defer surface in `README.md`.
- Removed A2A and DID gateway modules/routes from this stage.
- Removed MCP tools not needed for the founding campaign: submit/status, positions, balances, preferences, policy limits.
- Removed trading-agent prompt and trading example resources; kept `skill.md`.
- Removed Spend Mandate store API from the active surface (schema may remain unused).
- Dropped global x402 middleware; payment stays endpoint-oriented via `/x402/pay` + `paid_quote`.
- Kept `@morpheum/intentcompiler` tools: `get_capabilities`, `compile_intent`, `preview_execution_contract`, `resolve_ambiguity`.
