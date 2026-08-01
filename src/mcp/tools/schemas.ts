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
