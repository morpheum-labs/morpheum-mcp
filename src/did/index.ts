import { SERVER_INFO } from "../mcp/create-server.ts";

/**
 * DID Document resolver — serves agent identity at /did/{agent-id}.
 */
export function buildDidDocument(agentId: string, baseUrl: string) {
  const did = `did:web:${new URL(baseUrl).host}:agent:${agentId}`;
  return {
    "@context": ["https://www.w3.org/ns/did/v1"],
    id: did,
    controller: did,
    verificationMethod: [
      {
        id: `${did}#key-1`,
        type: "Ed25519VerificationKey2020",
        controller: did,
        publicKeyMultibase: "zMorpheumStubKeyReplaceInProduction",
      },
    ],
    authentication: [`${did}#key-1`],
    service: [
      {
        id: `${did}#mcp`,
        type: "MCP",
        serviceEndpoint: `${baseUrl}/mcp`,
      },
      {
        id: `${did}#a2a`,
        type: "A2A",
        serviceEndpoint: `${baseUrl}/a2a`,
      },
      {
        id: `${did}#x402`,
        type: "x402",
        serviceEndpoint: `${baseUrl}/x402/pay`,
      },
    ],
    morpheum: {
      agent_id: agentId,
      server: SERVER_INFO.name,
      version: SERVER_INFO.version,
      x402_payment_address: null as string | null,
      mcp_manifest_hash: null as string | null,
    },
  };
}
