import { expect, test } from "@playwright/test";

import {
  addPasteSource,
  loginUser,
  registerUser,
  waitForSourceRowStatus,
} from "./helpers";

test("login, paste a source, wait for ready, ask a question, and see a cited answer", async ({
  page,
}) => {
  const user = await registerUser(page, "e2e-chat");

  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/login\/?$/u);
  await loginUser(page, user.email, user.password);

  const title = "Refund Policy";
  const text =
    "Acme Cloud refund policy: customers may request a refund within 30 days of purchase. Refunds return to the original payment method within five business days.";
  await addPasteSource(page, title, text);
  await waitForSourceRowStatus(page, title, "Ready");

  await page.getByRole("link", { name: "Chat", exact: true }).click();
  await expect(page).toHaveURL(/\/chat\/?$/u);
  await expect(
    page.getByRole("heading", { name: "Ask your sources", exact: true }),
  ).toBeVisible();

  const question = "How long do customers have to request a refund?";
  await page.getByLabel("Message", { exact: true }).fill(question);
  await page.keyboard.press("Enter");

  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/u);
  const messages = page.getByRole("list", { name: "Messages" });
  await expect(messages).toContainText(question);
  await expect(messages).toContainText("Based on the sources:");
  await expect(messages).toContainText("30 days");

  const citation = messages
    .getByRole("link")
    .filter({ hasText: "Refund Policy" });
  await expect(citation).toBeVisible();
  await expect(citation).toContainText("[1]");
  await expect(citation).toHaveAttribute("href", /^\/sources\/[0-9a-f-]{36}$/u);

  await expect(
    page
      .getByRole("navigation", { name: "Conversation history" })
      .getByRole("link", {
        name: "How long do customers have to request a refund?",
      }),
  ).toHaveCount(1);
});
