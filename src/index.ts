import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createMorpheumServer } from "./mcp/create-server.ts";
import { createGateway } from "./gateway/index.ts";
import { loadDeployYaml } from "./founding/config.ts";
import { getFoundingStore } from "./founding/store/index.ts";

function printHelp(): void {
  console.error(`Morpheum MCP gateway

Usage:
  bun run src/index.ts [--http]     Start HTTP gateway (default)
  bun run src/index.ts --stdio      Start stdio MCP transport (Cursor / Hermes local)
  bun run src/index.ts --help
  bun run scripts/migrate.ts        Apply founding SSOT migrations

Environment:
  MORPHEUM_HOST              Bind host (default 127.0.0.1 or cf.yaml)
  MORPHEUM_PORT              Bind port (default 8080 or cf.yaml)
  MORPHEUM_PUBLIC_URL        Public base URL for /agents and skill links
  DATABASE_URL               Postgres SSOT (overrides deployprivaate/cf.yaml)
  MORPHEUM_DATABASE_URL      Alias for DATABASE_URL

Campaign mode exposes founding + intentcompiler preview tools only.
`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);

  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }

  // Eagerly init founding store (Postgres if configured, else memory)
  await getFoundingStore();

  if (args.includes("--stdio")) {
    console.error("[morpheum] starting stdio MCP transport");
    serveStdio(() => createMorpheumServer(), {
      onerror: (err) => console.error("[morpheum:stdio]", err),
    });
    return;
  }

  const deploy = await loadDeployYaml();
  const gateway = createGateway(undefined, deploy);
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
