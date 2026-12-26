import { expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

export const E2E_PASSWORD = "e2e-password-2027";

export const uniqueEmail = (prefix: string): string => {
  return `${prefix}-${randomUUID()}@example.com`;
};

export interface RegisteredUser {
  name: string;
  email: string;
  password: string;
}

export const registerUser = async (
  page: Page,
  prefix: string,
): Promise<RegisteredUser> => {
  const user: RegisteredUser = {
    name: "E2E User",
    email: uniqueEmail(prefix),
    password: E2E_PASSWORD,
  };

  await page.goto("/register");
  await page.getByLabel("Name", { exact: true }).fill(user.name);
  await page.getByLabel("Email", { exact: true }).fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page
    .getByLabel("Confirm Password", { exact: true })
    .fill(user.password);
  await page.getByRole("button", { name: "Sign Up", exact: true }).click();
  await expect(page).toHaveURL(/\/sources(?:\?.*)?$/u);
  await expect(
    page.getByRole("heading", { name: "Sources", exact: true }),
  ).toBeVisible();
  return user;
};

export const loginUser = async (
  page: Page,
  email: string,
  password: string,
): Promise<void> => {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await expect(page).toHaveURL(/\/sources(?:\?.*)?$/u);
};

export const addPasteSource = async (
  page: Page,
  title: string,
  text: string,
): Promise<void> => {
  await page
    .getByRole("button", { name: "Add source", exact: true })
    .first()
    .click();
  const dialog = page.getByRole("dialog", { name: "Add source" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("tab", { name: "Paste", exact: true }).click();
  await dialog.getByLabel("Title", { exact: true }).fill(title);
  await dialog.getByLabel("Text", { exact: true }).fill(text);
  await dialog.getByRole("button", { name: "Add source", exact: true }).click();
  await expect(dialog).toBeHidden();
};

export const waitForSourceRowStatus = async (
  page: Page,
  title: string,
  status: string,
): Promise<void> => {
  const row = page.locator("tbody tr").filter({ hasText: title });
  await expect(row.first()).toBeVisible();
  await expect(row.first()).toContainText(status, { timeout: 20_000 });
};
