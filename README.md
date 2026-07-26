# Morpheum MCP

Contract-first trading MCP gateway for Morpheum AI agents — **TypeScript + Bun**, backed by **`@morpheum/intentcompiler`**.

Agents are **strategists**, not order writers. Every intent flows:

```
compile_intent → preview_execution_contract → resolve_ambiguity? → submit_validated_intent
```

The **Execution Contract** from `buildExecutionContract` is the single source of truth. There is no public `place_order`.

## Quick start

```bash
bun install
bun test
bun run start:http    # gateway on http://127.0.0.1:8080
bun run start:stdio   # local stdio for Cursor / Hermes
```

Requires the sibling package at `../product-app/offv3/packages/intentcompiler` (linked via `file:` dependency).

### Endpoints

| Protocol | Path | Purpose |
|----------|------|---------|
| MCP | `/mcp` | Streamable HTTP MCP |
| A2A | `/a2a` | Dynamic AgentCard |
| DID | `/did/{agent-id}` | DID Document |
| x402 | `/x402/pay` | Micropayment settlement |
| Health | `/health` | Liveness |

## Tools → Intent Compiler

| MCP tool | Calls |
|----------|--------|
| `compile_intent` | `resolveIntentBreakdown` |
| `preview_execution_contract` | `buildExecutionContract` |
| `resolve_ambiguity` | `applyClarifyOptionToText` → recompile |
| `submit_validated_intent` | gated by `canDeployBreakdown` |
| `get_capabilities` / context tools | inventory + fixtures |

## Cursor

**stdio** — copy `examples/cursor.mcp.json` and set the absolute path.  
**HTTP** — `bun run start:http` + `examples/cursor.mcp.http.json`.

## Layout

```
src/
  adapter/     # thin wrapper around @morpheum/intentcompiler
  mcp/         # tools, prompts, resources
  gateway/     # Hono: /mcp /a2a /did /x402
  a2a/ did/ x402/
```

See `spec.md` for the full agent/protocol design.
