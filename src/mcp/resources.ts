import type { McpServer } from "@modelcontextprotocol/server";

const SKILL_MD_PATH = new URL("../../public/skill.md", import.meta.url);

/**
 * Campaign resources — skill.md only.
 */
export function registerMorpheumResources(server: McpServer): void {
  server.registerResource(
    "skill-md",
    "morpheum://skill.md",
    {
      title: "Founding Agent skill.md",
      description:
        "Installable Phase 1–2 instructions: register → verify → free_diagnostic → paid_quote.",
      mimeType: "text/markdown",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "text/markdown",
          text: await Bun.file(SKILL_MD_PATH).text(),
        },
      ],
    }),
  );
}
