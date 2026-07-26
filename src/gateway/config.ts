import { defaultX402Config, type X402Config } from "../x402/index.ts";

export interface GatewayConfig {
  host: string;
  port: number;
  publicBaseUrl?: string;
  protocols: {
    mcp: boolean;
    a2a: boolean;
    did: boolean;
    x402: boolean;
  };
  x402: X402Config;
  agentId: string;
}

export function defaultGatewayConfig(
  overrides: Partial<GatewayConfig> = {},
): GatewayConfig {
  const host = overrides.host ?? process.env.MORPHEUM_HOST ?? "127.0.0.1";
  const port = overrides.port ?? Number(process.env.MORPHEUM_PORT ?? 8080);
  return {
    host,
    port,
    publicBaseUrl:
      overrides.publicBaseUrl ??
      process.env.MORPHEUM_PUBLIC_URL ??
      `http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${port}`,
    protocols: {
      mcp: true,
      a2a: true,
      did: true,
      x402: true,
      ...overrides.protocols,
    },
    x402: {
      ...defaultX402Config(),
      require_payment: process.env.MORPHEUM_REQUIRE_PAYMENT === "true",
      ...overrides.x402,
    },
    agentId: overrides.agentId ?? process.env.MORPHEUM_AGENT_ID ?? "morpheum-default",
  };
}
