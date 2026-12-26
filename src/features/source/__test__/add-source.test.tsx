import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as SourceContext from "../context";
import { AddSourceModal } from "../modals/add-source";
import { createMutationFixture, createSourceContextValue } from "./fixtures";

const mockAddSourceContext = (
  overrides: Parameters<typeof createSourceContextValue>[0] = {},
) => {
  const value = createSourceContextValue({
    action: "create",
    ...overrides,
  });
  vi.spyOn(SourceContext, "useSourceContext").mockReturnValue(value);
  return value;
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("AddSourceModal", () => {
  it("renders Upload, Paste, and URL tabs with Paste active and its form visible", () => {
    mockAddSourceContext();

    render(<AddSourceModal />);

    const dialog = screen.getByRole("dialog", { name: "Add source" });
    expect(dialog).toBeInTheDocument();
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      "Upload",
      "Paste",
      "URL",
    ]);
    expect(screen.getByRole("tab", { name: "Paste" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("tab", { name: "Upload" })).toHaveAttribute(
      "aria-selected",
      "false",
    );
    expect(screen.getByLabelText("Title")).toBeInTheDocument();
    expect(screen.getByLabelText("Text")).toBeInTheDocument();
    expect(screen.queryByLabelText("File")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("URL")).not.toBeInTheDocument();
  });

  it("switches between Upload and URL tab panels", async () => {
    const user = userEvent.setup();
    mockAddSourceContext();

    render(<AddSourceModal />);

    await user.click(screen.getByRole("tab", { name: "Upload" }));
    expect(screen.getByRole("tab", { name: "Upload" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const fileInput = screen.getByLabelText("File");
    expect(fileInput).toHaveAttribute("type", "file");
    expect(fileInput).toHaveAttribute(
      "accept",
      ".pdf,.md,.txt,application/pdf,text/plain,text/markdown",
    );
    expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Text")).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "URL" }));
    expect(screen.getByRole("tab", { name: "URL" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("textbox", { name: "URL" })).toBeInTheDocument();
    expect(
      screen.getByRole("textbox", { name: "Title (optional)" }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("File")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Text")).not.toBeInTheDocument();
  });

  it("validates upload files client-side and submits base64 content", async () => {
    const user = userEvent.setup({ applyAccept: false });
    const mutate = vi.fn();
    mockAddSourceContext({
      createUploadMutation: createMutationFixture({ mutate }),
    });

    render(<AddSourceModal />);
    await user.click(screen.getByRole("tab", { name: "Upload" }));

    await user.click(screen.getByRole("button", { name: "Add source" }));
    expect(
      await screen.findByText("Choose a file to upload."),
    ).toBeInTheDocument();
    expect(mutate).not.toHaveBeenCalled();

    const fileInput = screen.getByLabelText("File");
    await user.upload(
      fileInput,
      new File(["unsupported"], "notes.docx", {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Add source" }));
    expect(
      await screen.findByText("Only .pdf, .md, and .txt files are supported."),
    ).toBeInTheDocument();
    expect(mutate).not.toHaveBeenCalled();

    const largePdf = new File(["small budget"], "large.pdf", {
      type: "application/pdf",
      lastModified: 1,
    });
    Object.defineProperty(largePdf, "size", {
      value: 10 * 1024 * 1024 + 1,
    });
    await user.upload(fileInput, largePdf);
    await user.click(screen.getByRole("button", { name: "Add source" }));
    expect(
      await screen.findByText("File must be 10 MB or smaller."),
    ).toBeInTheDocument();
    expect(mutate).not.toHaveBeenCalled();

    const validFile = new File(["hello uploaded handbook"], "handbook.md", {
      type: "text/markdown",
    });
    await user.upload(fileInput, validFile);
    await user.click(screen.getByRole("button", { name: "Add source" }));

    await waitFor(() => {
      expect(mutate).toHaveBeenCalledTimes(1);
    });
    const uploadInput = mutate.mock.calls[0]?.[0] as {
      fileName: string;
      mimeType: string;
      fileBase64: string;
    };
    expect(uploadInput.fileName).toBe("handbook.md");
    expect(uploadInput.mimeType).toBe("text/markdown");
    expect(Buffer.from(uploadInput.fileBase64, "base64").toString("utf8")).toBe(
      "hello uploaded handbook",
    );
  });

  it("validates URL input client-side and submits trimmed URL with optional title", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    mockAddSourceContext({
      createUrlMutation: createMutationFixture({ mutate }),
    });

    render(<AddSourceModal />);
    await user.click(screen.getByRole("tab", { name: "URL" }));

    await user.click(screen.getByRole("button", { name: "Add source" }));
    expect(await screen.findByText("URL is required")).toBeInTheDocument();
    expect(mutate).not.toHaveBeenCalled();

    const urlInput = screen.getByRole("textbox", { name: "URL" });
    await user.type(urlInput, "ftp://example.com/file");
    await user.click(screen.getByRole("button", { name: "Add source" }));
    expect(
      await screen.findByText("Enter a valid http or https URL."),
    ).toBeInTheDocument();
    expect(mutate).not.toHaveBeenCalled();

    await user.clear(urlInput);
    fireEvent.change(urlInput, {
      target: { value: `https://example.com/${"a".repeat(2100)}` },
    });
    await user.click(screen.getByRole("button", { name: "Add source" }));
    expect(
      await screen.findByText("URL must be 2048 characters or fewer"),
    ).toBeInTheDocument();

    await user.clear(urlInput);
    await user.type(urlInput, "  https://example.com/handbook  ");
    await user.type(
      screen.getByRole("textbox", { name: "Title (optional)" }),
      "  Refund Handbook  ",
    );
    await user.click(screen.getByRole("button", { name: "Add source" }));

    await waitFor(() => {
      expect(mutate).toHaveBeenCalledWith({
        url: "https://example.com/handbook",
        title: "Refund Handbook",
      });
    });
  });

  it("submits URL without an optional title and disables tabs while pending", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    mockAddSourceContext({
      createUrlMutation: createMutationFixture({ mutate }),
    });

    const { unmount } = render(<AddSourceModal />);
    await user.click(screen.getByRole("tab", { name: "URL" }));
    await user.type(
      screen.getByRole("textbox", { name: "URL" }),
      "https://example.com/",
    );
    await user.click(screen.getByRole("button", { name: "Add source" }));
    await waitFor(() => {
      expect(mutate).toHaveBeenCalledTimes(1);
    });
    expect(mutate.mock.calls[0]?.[0]).toEqual({
      url: "https://example.com/",
    });

    unmount();
    vi.restoreAllMocks();
    mockAddSourceContext({
      createPasteMutation: createMutationFixture({ isPending: true }),
    });
    render(<AddSourceModal />);
    for (const tab of screen.getAllByRole("tab")) {
      expect(tab).toBeDisabled();
    }
  });

  it("renders nothing when action is not create", () => {
    mockAddSourceContext({ action: null });

    const { rerender } = render(<AddSourceModal />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    vi.spyOn(SourceContext, "useSourceContext").mockReturnValue(
      createSourceContextValue({ action: "delete" }),
    );
    rerender(<AddSourceModal />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows field errors on empty submit and does not call mutate", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    mockAddSourceContext({
      createPasteMutation: createMutationFixture({ mutate }),
    });

    render(<AddSourceModal />);

    await user.click(screen.getByRole("button", { name: "Add source" }));

    expect(await screen.findByText("Title is required")).toBeInTheDocument();
    expect(await screen.findByText("Text is required")).toBeInTheDocument();
    expect(mutate).not.toHaveBeenCalled();
  });

  it("rejects whitespace-only titles and over-limit title/text lengths", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    mockAddSourceContext({
      createPasteMutation: createMutationFixture({ mutate }),
    });

    render(<AddSourceModal />);

    const titleInput = screen.getByLabelText("Title");
    const textInput = screen.getByLabelText("Text");

    await user.type(titleInput, "   ");
    await user.type(textInput, "Some text");
    await user.click(screen.getByRole("button", { name: "Add source" }));
    expect(await screen.findByText("Title is required")).toBeInTheDocument();

    fireEvent.change(titleInput, { target: { value: "a".repeat(201) } });
    fireEvent.change(textInput, {
      target: { value: "x".repeat(1_000_001) },
    });
    await user.click(screen.getByRole("button", { name: "Add source" }));

    expect(
      await screen.findByText("Title must be 200 characters or fewer"),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Text must be 1,000,000 characters or fewer"),
    ).toBeInTheDocument();
    expect(mutate).not.toHaveBeenCalled();
  });

  it("submits trimmed values to the createPaste mutation", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    mockAddSourceContext({
      createPasteMutation: createMutationFixture({ mutate }),
    });

    render(<AddSourceModal />);

    await user.type(screen.getByLabelText("Title"), "  Refund Policy  ");
    await user.type(
      screen.getByLabelText("Text"),
      "Customers can request a refund within 30 days.",
    );
    await user.click(screen.getByRole("button", { name: "Add source" }));

    await waitFor(() => {
      expect(mutate).toHaveBeenCalledWith({
        title: "Refund Policy",
        text: "Customers can request a refund within 30 days.",
      });
    });
  });

  it("disables fields and actions while pending and blocks close", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    mockAddSourceContext({
      createPasteMutation: createMutationFixture({
        mutate,
        isPending: true,
      }),
    });

    render(<AddSourceModal />);

    expect(screen.getByLabelText("Title")).toBeDisabled();
    expect(screen.getByLabelText("Text")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Adding source..." }),
    ).toBeDisabled();

    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(mutate).not.toHaveBeenCalled();
  });

  it("closes via Cancel and clears selected source", async () => {
    const user = userEvent.setup();
    const close = mockAddSourceContext();

    render(<AddSourceModal />);

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(close.setAction).toHaveBeenCalledWith(null);
    expect(close.setSelectedSource).toHaveBeenCalledWith(null);
  });

  it("keeps entered fields visible when the mutation is in an error state", async () => {
    const user = userEvent.setup();
    mockAddSourceContext({
      createPasteMutation: createMutationFixture({
        isError: true,
        error: new Error("Failed to add source"),
      }),
    });

    render(<AddSourceModal />);

    await user.type(screen.getByLabelText("Title"), "Draft title");
    await user.type(screen.getByLabelText("Text"), "Draft text");

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByLabelText("Title")).toHaveValue("Draft title");
    expect(screen.getByLabelText("Text")).toHaveValue("Draft text");
  });

  it("resets form fields by unmounting the form when closed and reopened", async () => {
    const user = userEvent.setup();
    const spy = vi.spyOn(SourceContext, "useSourceContext");

    spy.mockReturnValue(createSourceContextValue({ action: "create" }));
    const { rerender } = render(<AddSourceModal />);

    await user.type(screen.getByLabelText("Title"), "Draft title");
    expect(screen.getByLabelText("Title")).toHaveValue("Draft title");

    spy.mockReturnValue(createSourceContextValue({ action: null }));
    rerender(<AddSourceModal />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    spy.mockReturnValue(createSourceContextValue({ action: "create" }));
    rerender(<AddSourceModal />);
    expect(screen.getByLabelText("Title")).toHaveValue("");
  });
});
