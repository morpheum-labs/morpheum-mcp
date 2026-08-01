export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "")}`;
}

export function challengeMessage(nonce: string, agentId: string): string {
  return `morpheum-founding-verify:${agentId}:${nonce}`;
}
