import { z } from "zod";

export const CompileIntentInputSchema = z.object({
  raw_text: z
    .string()
    .min(1)
    .describe(
      "Natural-language trading intent. Prefer grammar-friendly phrases the Morpheum Intent Compiler already understands (e.g. 'short ETH 5x stop 3400', 'TWAP long BTC over 4 hours').",
    ),
});

export const PreviewInputSchema = z.object({
  session_id: z
    .string()
    .describe("Compile session ID returned by compile_intent"),
});

export const ResolveAmbiguityInputSchema = z.object({
  session_id: z.string().describe("Compiler-issued session ID"),
  choice_id: z
    .string()
    .describe(
      "Exact choice ID from the ambiguity / clarifyOptions object — never invent parameters",
    ),
});

export const SubmitInputSchema = z.object({
  contract_id: z.string().describe("Unexpired Execution Contract ID from preview"),
  contract_hash: z
    .string()
    .optional()
    .describe("Optional hash check — must match the previewed contract"),
  approval: z.object({
    approved: z.boolean(),
    approver: z.string().optional().describe("Required when deploy_state is review"),
    note: z.string().optional(),
  }),
  idempotency_key: z
    .string()
    .min(8)
    .describe(
      "Client-generated idempotency key — duplicate submits return the same execution",
    ),
});

export const StatusInputSchema = z.object({
  execution_id: z.string(),
});

export function jsonResult(data: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

export function errorResult(err: unknown) {
  if (err && typeof err === "object" && "toJSON" in err && typeof err.toJSON === "function") {
    return {
      isError: true as const,
      content: [
        {
          type: "text" as const,
          text: JSON.stringify((err as { toJSON: () => unknown }).toJSON(), null, 2),
        },
      ],
    };
  }
  const message = err instanceof Error ? err.message : String(err);
  return {
    isError: true as const,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({ error: { code: "INTERNAL", message } }, null, 2),
      },
    ],
  };
}
