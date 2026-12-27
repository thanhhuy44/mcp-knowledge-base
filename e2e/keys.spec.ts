import { expect, test } from "@playwright/test";

import { registerUser } from "./helpers";

test("creates an API key, shows the MCP config once, and revokes the key", async ({
  page,
}) => {
  await registerUser(page, "e2e-keys");

  await page.getByRole("link", { name: "MCP Keys", exact: true }).click();
  await expect(page).toHaveURL(/\/keys\/?$/u);
  await expect(
    page.getByRole("heading", { name: "MCP Keys", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("No API keys yet")).toBeVisible();

  await page
    .getByRole("button", { name: "Create API key", exact: true })
    .first()
    .click();
  const createDialog = page.getByRole("dialog", { name: "Create API key" });
  await createDialog.getByLabel("Name", { exact: true }).fill("E2E MCP key");
  await createDialog
    .getByRole("button", { name: "Create key", exact: true })
    .click();

  const revealDialog = page.getByRole("dialog", { name: "API key created" });
  await expect(revealDialog).toBeVisible();
  const fullKey = (await page.getByLabel("Full API key").innerText()).trim();
  expect(fullKey).toMatch(/^mkb_[A-Za-z0-9_-]{43}$/u);

  const origin = new URL(page.url()).origin;
  const config = JSON.parse(
    (await page.getByLabel("MCP client config").innerText()).trim(),
  ) as {
    mcpServers: Record<
      string,
      { type: string; url: string; headers: { Authorization: string } }
    >;
  };
  expect(config.mcpServers["mcp-kb"]).toEqual({
    type: "http",
    url: `${origin}/mcp`,
    headers: { Authorization: `Bearer ${fullKey}` },
  });

  await revealDialog.getByRole("button", { name: "Done", exact: true }).click();
  await expect(revealDialog).toBeHidden();
  expect(await page.locator("body").innerText()).not.toContain(fullKey);

  const row = page.locator("tbody tr").filter({ hasText: "E2E MCP key" });
  await expect(row).toBeVisible();
  await expect(row).toContainText(fullKey.slice(0, 12));
  await expect(row).toContainText("Active");

  await page.reload();
  await expect(
    page.getByRole("heading", { name: "MCP Keys", exact: true }),
  ).toBeVisible();
  await expect(row).toBeVisible();
  expect(await page.locator("body").innerText()).not.toContain(fullKey);

  await row
    .getByRole("button", { name: "Revoke E2E MCP key", exact: true })
    .click();
  const revokeDialog = page.getByRole("dialog", { name: "Revoke API key?" });
  await expect(revokeDialog).toContainText("E2E MCP key");
  await expect(revokeDialog).toContainText("immediately receive 401");
  await revokeDialog
    .getByRole("button", { name: "Revoke key", exact: true })
    .click();
  await expect(revokeDialog).toBeHidden();

  await expect(row).toContainText("Revoked");
  await expect(row.getByRole("button", { name: /Copy config/ })).toHaveCount(0);
  await expect(
    row.getByRole("button", { name: "Revoke E2E MCP key", exact: true }),
  ).toHaveCount(0);
  expect(await page.locator("body").innerText()).not.toContain(fullKey);
});
