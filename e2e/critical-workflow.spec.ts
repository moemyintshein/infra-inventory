import { expect, test } from "@playwright/test";

/**
 * End-to-end coverage of the critical workflow:
 * sign in → dashboard → asset creation → global search → cleanup.
 *
 * Requires a running stack and an administrator account:
 *   E2E_EMAIL=... E2E_PASSWORD=... npm run test:e2e
 */
const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;

test.skip(!email || !password, "Set E2E_EMAIL and E2E_PASSWORD to run end-to-end tests");

test("administrator signs in, creates an asset and finds it with global search", async ({ page, request }) => {
  const unique = Date.now();
  const hostname = `e2e-asset-${unique}.example.com`;

  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

  await page.getByLabel("Email address").fill(email!);
  await page.getByLabel("Password").fill(password!);
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page.getByText("Total Assets")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Storage Capacity Overview")).toBeVisible();

  await page.getByRole("link", { name: "Assets" }).first().click();
  await expect(page.getByRole("heading", { name: "Assets", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "New asset" }).first().click();
  await expect(page.getByRole("heading", { name: "Create asset" })).toBeVisible();

  await page.getByPlaceholder("srv-app-01.example.com").fill(hostname);
  await page.getByPlaceholder("AST-0001").fill(`E2E-${unique}`);

  await page.getByText("Select asset type").click();
  await page.getByRole("option", { name: "Physical Server" }).click();

  await page.getByRole("button", { name: "Create asset" }).click();

  // Successful creation navigates to the asset detail page.
  await expect(page).toHaveURL(/\/assets\/[0-9a-f-]{36}/, { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: hostname })).toBeVisible();
  await expect(page.getByText("Asset information")).toBeVisible();
  const assetId = page.url().split("/assets/")[1]!;

  // Global search (Ctrl+K) finds the new record.
  await page.keyboard.press("Control+k");
  await page.getByPlaceholder(/Search assets, IP addresses/).fill(hostname);
  await expect(page.getByRole("button", { name: new RegExp(hostname) })).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press("Escape");

  // Detail tabs are backed by real data.
  await page.getByRole("tab", { name: "Ports" }).click();
  await expect(page.getByText(/No ports recorded for this asset\./)).toBeVisible();
  await page.getByRole("tab", { name: "Audit History" }).click();
  await expect(page.getByRole("heading", { name: "Audit history" })).toBeVisible();

  // Cleanup through the API so repeated runs stay deterministic.
  const loginResponse = await request.post("/api/v1/auth/login", { data: { email, password } });
  expect(loginResponse.ok()).toBeTruthy();
  const token = (await loginResponse.json()).data.accessToken as string;
  const deleted = await request.delete(`/api/v1/assets/${assetId}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  expect(deleted.status()).toBe(204);
});

test("an anonymous visitor is redirected to the login page", async ({ page }) => {
  await page.context().clearCookies();
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
});
