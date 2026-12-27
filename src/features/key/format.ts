export const PLACEHOLDER_API_KEY = "<api-key>";

const dateFormatter = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

export const formatDate = (value: string | Date | null | undefined): string => {
  if (!value) {
    return "—";
  }

  const date = value instanceof Date ? value : new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return dateFormatter.format(date);
};

export const formatLastUsed = (
  value: string | Date | null | undefined,
): string => {
  if (!value) {
    return "Never";
  }

  const formatted = formatDate(value);
  return formatted === "—" ? "Never" : formatted;
};

export const buildMcpConfigSnippet = (
  origin: string,
  apiKey: string,
): string => {
  const baseUrl = origin.replace(/\/+$/u, "");
  const config = {
    mcpServers: {
      "mcp-kb": {
        type: "http",
        url: `${baseUrl}/mcp`,
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
      },
    },
  };

  return JSON.stringify(config, null, 2);
};

export const copyTextToClipboard = async (text: string): Promise<boolean> => {
  const clipboard =
    typeof navigator === "undefined" ? undefined : navigator.clipboard;

  if (!clipboard || typeof clipboard.writeText !== "function") {
    return false;
  }

  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};
