import { expect, test } from "@playwright/test";

import {
  addPasteSource,
  registerUser,
  waitForSourceRowStatus,
} from "./helpers";

test("shows source detail chunks, deletes a source, and retrieval excludes it", async ({
  page,
}) => {
  await registerUser(page, "e2e-lifecycle");

  const refundTitle = "Refund Policy";
  const refundText =
    "Acme Cloud refund policy: customers may request a refund within 30 days of purchase. Refunds return to the original payment method within five business days.";
  const supportTitle = "Support Hours";
  const supportText =
    "Support hours are Monday to Friday 08:00 to 18:00. Business workspaces have 24/7 emergency coverage for P1 incidents.";

  await addPasteSource(page, refundTitle, refundText);
  await waitForSourceRowStatus(page, refundTitle, "Ready");
  await addPasteSource(page, supportTitle, supportText);
  await waitForSourceRowStatus(page, supportTitle, "Ready");

  const refundRow = page.locator("tbody tr").filter({ hasText: refundTitle });
  await refundRow.getByRole("link", { name: refundTitle, exact: true }).click();
  await expect(page).toHaveURL(/\/sources\/[0-9a-f-]{36}$/u);
  const deletedSourceId = page.url().split("/").pop();
  expect(deletedSourceId).toBeTruthy();

  await expect(
    page.getByRole("heading", { name: refundTitle, level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Chunks", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Chunk 0", { exact: true })).toBeVisible();
  await expect(page.locator("main")).toContainText(
    "within 30 days of purchase",
  );

  await page
    .getByRole("link", { name: "Sources", exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/sources(?:\?.*)?$/u);

  await page
    .getByRole("button", { name: `Delete ${refundTitle}`, exact: true })
    .click();
  const confirmDialog = page.getByRole("dialog", { name: "Delete source?" });
  await expect(confirmDialog).toContainText(refundTitle);
  await confirmDialog
    .getByRole("button", { name: "Delete source", exact: true })
    .click();
  await expect(confirmDialog).toBeHidden();

  await expect(
    page.locator("tbody tr").filter({ hasText: refundTitle }),
  ).toHaveCount(0);
  await expect(
    page.locator("tbody tr").filter({ hasText: supportTitle }),
  ).toHaveCount(1);

  await page.goto(`/sources/${deletedSourceId}`);
  await expect(page.getByRole("alert")).toContainText("Source unavailable");

  await page.getByRole("link", { name: "Chat", exact: true }).click();
  await expect(page).toHaveURL(/\/chat\/?$/u);
  await page
    .getByLabel("Message", { exact: true })
    .fill("How long do customers have to request a refund?");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/u);

  const messages = page.getByRole("list", { name: "Messages" });
  await expect(messages).toContainText("Based on the sources:");
  await expect(messages).toContainText("Support Hours");
  await expect(messages).not.toContainText("Refund Policy");
  await expect(messages).not.toContainText("within 30 days");
  await expect(
    messages.locator(`a[href="/sources/${deletedSourceId}"]`),
  ).toHaveCount(0);
  const citation = messages
    .getByRole("link")
    .filter({ hasText: "Support Hours" });
  await expect(citation).toBeVisible();
});
