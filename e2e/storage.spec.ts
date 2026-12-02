import { expect, test } from "@playwright/test";

/**
 * Removing a storage system must also remove its asset from inventory,
 * otherwise the asset register keeps a phantom storage record.
 */
const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;

test.skip(!email || !password, "Set E2E_EMAIL and E2E_PASSWORD to run end-to-end tests");

async function signIn(page: import("@playwright/test").Page) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email!);
  await page.getByLabel("Password").fill(password!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Total Assets")).toBeVisible({ timeout: 15_000 });
}

async function apiToken(request: import("@playwright/test").APIRequestContext): Promise<string> {
  const response = await request.post("/api/v1/auth/login", { data: { email, password } });
  expect(response.ok()).toBeTruthy();
  return (await response.json()).data.accessToken as string;
}

test("removing a storage system removes its asset from inventory", async ({ page, request }) => {
  const token = await apiToken(request);
  const name = `e2e-storage-${Date.now()}`;

  const created = await request.post("/api/v1/storage/systems", {
    headers: { authorization: `Bearer ${token}` },
    data: { name, vendor: "Dell", totalBytes: 1024 ** 3, usedBytes: 512 * 1024 ** 2 },
  });
  expect(created.status()).toBe(201);

  await signIn(page);
  await page.getByRole("link", { name: "Storage" }).first().click();
  await expect(page.getByRole("heading", { name: "Storage" })).toBeVisible();

  await page.getByPlaceholder("Search name, vendor, serial, IP…").fill(name);
  const row = page.getByRole("row", { name: new RegExp(name) });
  await expect(row).toBeVisible({ timeout: 10_000 });

  await row.getByRole("button", { name: "Storage actions" }).click();
  await page.getByRole("menuitem", { name: "Remove" }).click();

  // The dialog defaults to also removing the linked asset.
  await expect(page.getByRole("heading", { name: "Remove this storage system?" })).toBeVisible();
  await page.getByRole("button", { name: "Remove", exact: true }).click();

  await expect(page.getByRole("row", { name: new RegExp(name) })).toHaveCount(0, { timeout: 10_000 });

  // The asset is gone from inventory as well.
  const assets = await request.get(`/api/v1/assets?q=${encodeURIComponent(name)}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  expect((await assets.json()).data).toHaveLength(0);
});
