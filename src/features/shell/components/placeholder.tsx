import { type ShellSection, useShellContext } from "../context";

interface SectionCopy {
  title: string;
  description: string;
}

const SECTION_COPY: Record<ShellSection, SectionCopy> = {
  sources: {
    title: "Sources",
    description:
      "Documents added to this workspace will be extracted, chunked and embedded here. Source management is not available yet.",
  },
  chat: {
    title: "Chat",
    description:
      "Cited answers grounded in your workspace sources will appear here. Chat is not available yet.",
  },
  keys: {
    title: "MCP Keys",
    description:
      "Workspace API keys for connecting external MCP clients will be managed here. Key management is not available yet.",
  },
};

export const ShellPlaceholder = (): React.ReactNode => {
  const { activeSection } = useShellContext();
  const content = SECTION_COPY[activeSection];

  return (
    <section
      aria-labelledby="shell-placeholder-title"
      className="mx-auto flex max-w-2xl flex-col gap-2"
    >
      <h1
        id="shell-placeholder-title"
        className="text-2xl font-semibold tracking-tight"
      >
        {content.title}
      </h1>
      <p className="text-sm leading-6 text-muted-foreground">
        {content.description}
      </p>
    </section>
  );
};
