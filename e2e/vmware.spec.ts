import { expect, test } from "@playwright/test";

/**
 * VMware manual entry. Verifies that an operator can register VMware objects
 * from the UI without waiting for a discovery provider.
 *
 * Requires a running stack and an administrator account:
 *   E2E_EMAIL=... E2E_PASSWORD=... npm run test:e2e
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

test("administrator registers a vCenter endpoint manually", async ({ page, request }) => {
  const name = `e2e-vcenter-${Date.now()}`;
  const endpoint = `https://${name}.example.com`;

  await signIn(page);
  await page.getByRole("link", { name: "VMware" }).first().click();
  await expect(page.getByRole("heading", { name: "VMware" })).toBeVisible();

  await page.getByRole("tab", { name: "vCenter" }).click();
  await page.getByRole("button", { name: "New vCenter" }).first().click();
  await expect(page.getByRole("heading", { name: "New vCenter" })).toBeVisible();

  await page.getByPlaceholder("vcenter-prod").fill(name);
  await page.getByPlaceholder("https://vcenter.example.com").fill(endpoint);
  await page.getByRole("button", { name: "Create vCenter" }).click();

  await expect(page.getByRole("heading", { name })).toBeVisible({ timeout: 10_000 });

  // Cleanup through the API so repeated runs stay deterministic.
  const token = await apiToken(request);
  const managersResponse = await request.get("/api/v1/vmware/managers", {
    headers: { authorization: `Bearer ${token}` },
  });
  const managers = (await managersResponse.json()).data as Array<{ id: string; name: string }>;
  const created = managers.find((manager) => manager.name === name);
  if (created) {
    const deleted = await request.delete(`/api/v1/vmware/managers/${created.id}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(deleted.status()).toBe(204);
  }
});

test("administrator adds an ESXi host and the linked asset is created", async ({ page, request }) => {
  const hostname = `e2e-esxi-${Date.now()}.example.com`;

  await signIn(page);
  await page.getByRole("link", { name: "VMware" }).first().click();
  await page.getByRole("tab", { name: "ESXi Hosts" }).click();
  await page.getByRole("button", { name: "New ESXi host" }).first().click();
  await expect(page.getByRole("heading", { name: "New ESXi host" })).toBeVisible();

  await page.getByPlaceholder("esxi-prod-01.example.com").fill(hostname);
  await page.getByPlaceholder("8.0.3").fill("8.0.3");
  await page.getByRole("button", { name: "Create host" }).click();

  await expect(page.getByRole("heading", { name: hostname })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("Hosted VMs").first()).toBeVisible();

  const token = await apiToken(request);
  const hostsResponse = await request.get("/api/v1/vmware/hosts", {
    headers: { authorization: `Bearer ${token}` },
  });
  const hosts = (await hostsResponse.json()).data as Array<{ id: string; asset: { hostname: string; id: string } }>;
  const created = hosts.find((host) => host.asset.hostname === hostname);
  expect(created).toBeTruthy();

  const deleted = await request.delete(`/api/v1/vmware/hosts/${created!.id}?deleteAsset=true`, {
    headers: { authorization: `Bearer ${token}` },
  });
  expect(deleted.status()).toBe(204);

  // The asset is archived rather than left behind in active inventory.
  const assets = await request.get("/api/v1/assets?q=" + encodeURIComponent(hostname), {
    headers: { authorization: `Bearer ${token}` },
  });
  expect((await assets.json()).data).toHaveLength(0);
});
