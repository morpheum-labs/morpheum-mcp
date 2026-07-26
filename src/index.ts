import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createMorpheumServer } from "./mcp/create-server.ts";
import { createGateway } from "./gateway/index.ts";

function printHelp(): void {
  console.error(`Morpheum MCP gateway

Usage:
  bun run src/index.ts [--http]     Start HTTP gateway (default)
  bun run src/index.ts --stdio      Start stdio MCP transport (Cursor / Hermes local)
  bun run src/index.ts --help

Environment:
  MORPHEUM_HOST              Bind host (default 127.0.0.1)
  MORPHEUM_PORT              Bind port (default 8080)
  MORPHEUM_PUBLIC_URL        Public base URL for AgentCard / DID
  MORPHEUM_AGENT_ID          Default agent id for DID
  MORPHEUM_REQUIRE_PAYMENT   Set "true" to gate all routes behind x402
`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);

  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }

  if (args.includes("--stdio")) {
    console.error("[morpheum] starting stdio MCP transport");
    serveStdio(() => createMorpheumServer(), {
      onerror: (err) => console.error("[morpheum:stdio]", err),
    });
    return;
  }

  // Default: HTTP gateway with MCP + A2A + DID + x402
  const gateway = createGateway();
  const server = await gateway.listen();

  const shutdown = async () => {
    console.error("[morpheum] shutting down");
    await gateway.close();
    server.stop();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
