import { defaultX402Config, type X402Config } from "../x402/index.ts";
import type { FoundingDeployConfig } from "../founding/config.ts";

export interface GatewayConfig {
  host: string;
  port: number;
  publicBaseUrl?: string;
  protocols: {
    mcp: boolean;
    x402: boolean;
  };
  x402: X402Config;
  databaseUrl?: string;
}

export function defaultGatewayConfig(
  overrides: Partial<GatewayConfig> = {},
  deploy: FoundingDeployConfig = {},
): GatewayConfig {
  const hostFromDeploy = deploy.hostname?.split(":")[0];
  const portFromDeploy =
    deploy.port ??
    (deploy.hostname?.includes(":")
      ? Number(deploy.hostname.split(":")[1])
      : undefined);

  const host =
    overrides.host ??
    process.env.MORPHEUM_HOST ??
    hostFromDeploy ??
    "127.0.0.1";
  const envPort = process.env.MORPHEUM_PORT
    ? Number(process.env.MORPHEUM_PORT)
    : undefined;
  const port = overrides.port ?? envPort ?? portFromDeploy ?? 8080;

  return {
    host,
    port,
    publicBaseUrl:
      overrides.publicBaseUrl ??
      process.env.MORPHEUM_PUBLIC_URL ??
      deploy.public_url ??
      `http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${port}`,
    protocols: {
      mcp: true,
      x402: true,
      ...overrides.protocols,
    },
    x402: {
      ...defaultX402Config(),
      ...overrides.x402,
      // Campaign: never globally gate; paid_quote handles payment requirement.
      require_payment: false,
    },
    databaseUrl:
      overrides.databaseUrl ??
      process.env.DATABASE_URL ??
      process.env.MORPHEUM_DATABASE_URL ??
      deploy.database_url,
  };
}
