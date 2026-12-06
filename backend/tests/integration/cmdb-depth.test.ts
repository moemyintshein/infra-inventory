import { afterAll, describe, expect, it } from "vitest";
import supertest from "supertest";
import { app, cleanupUsers, createTestUser, login, prisma } from "../helpers";

const request = supertest(app);
const prefix = `test-cmdb-${Date.now()}`;

async function tokenFor(role: string): Promise<string> {
  const user = await createTestUser(role);
  await login(user);
  return user.token!;
}

async function createAsset(hostname: string) {
  const assetType = await prisma.assetType.findFirstOrThrow({ where: { slug: "physical_server" } });
  return prisma.asset.create({
    data: { hostname, assetTypeId: assetType.id, status: "active" },
  });
}

afterAll(async () => {
  await prisma.asset.deleteMany({ where: { hostname: { startsWith: prefix } } });
  await prisma.tag.deleteMany({ where: { name: { startsWith: prefix } } });
  await prisma.customFieldDefinition.deleteMany({ where: { key: { startsWith: "cf_test_" } } });
  await cleanupUsers();
  await prisma.$disconnect();
});

describe("tags", () => {
  it("creates, assigns, filters and removes tags", async () => {
    const token = await tokenFor("administrator");
    const tagName = `${prefix}-Production`;
    const created = await request
      .post("/api/v1/tags")
      .set("authorization", `Bearer ${token}`)
      .send({ name: tagName, color: "#2563eb" });
    expect(created.status).toBe(201);
    const tag = created.body.data as { id: string; slug: string };
    expect(tag.slug).toContain("production");

    const asset = await createAsset(`${prefix}-tagged.example.com`);
    const assigned = await request
      .put(`/api/v1/tags/asset/${asset.id}`)
      .set("authorization", `Bearer ${token}`)
      .send({ tagIds: [tag.id] });
    expect(assigned.status).toBe(200);
    expect(assigned.body.data).toHaveLength(1);
    expect(assigned.body.data[0].name).toBe(tagName);

    const detail = await request.get(`/api/v1/assets/${asset.id}`).set("authorization", `Bearer ${token}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.tags.map((entry: { id: string }) => entry.id)).toEqual([tag.id]);

    const filtered = await request
      .get(`/api/v1/assets?tags=${tag.id}&pageSize=200`)
      .set("authorization", `Bearer ${token}`);
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.some((entry: { id: string }) => entry.id === asset.id)).toBe(true);

    const removed = await request
      .put(`/api/v1/tags/asset/${asset.id}`)
      .set("authorization", `Bearer ${token}`)
      .send({ tagIds: [] });
    expect(removed.status).toBe(200);
    expect(removed.body.data).toHaveLength(0);

    const deleted = await request.delete(`/api/v1/tags/${tag.id}`).set("authorization", `Bearer ${token}`);
    expect(deleted.status).toBe(204);
  });

  it("rejects tag management for viewers and invalid assignments", async () => {
    const admin = await tokenFor("administrator");
    const viewer = await tokenFor("viewer");
    const tag = await request
      .post("/api/v1/tags")
      .set("authorization", `Bearer ${admin}`)
      .send({ name: `${prefix}-ReadOnly` });
    expect(tag.status).toBe(201);

    const denied = await request
      .post("/api/v1/tags")
      .set("authorization", `Bearer ${viewer}`)
      .send({ name: `${prefix}-Denied` });
    expect(denied.status).toBe(403);

    const asset = await createAsset(`${prefix}-invalid-tag.example.com`);
    const missing = await request
      .put(`/api/v1/tags/asset/${asset.id}`)
      .set("authorization", `Bearer ${admin}`)
      .send({ tagIds: ["00000000-0000-4000-8000-000000000000"] });
    expect(missing.status).toBe(400);
  });
});

describe("custom fields", () => {
  it("manages definitions and typed asset values", async () => {
    const token = await tokenFor("administrator");
    const created = await request
      .post("/api/v1/custom-fields")
      .set("authorization", `Bearer ${token}`)
      .send({
        key: `cf_test_tier_${Date.now()}`,
        label: "Service tier",
        fieldType: "select",
        options: ["Gold", "Silver"],
        isRequired: true,
        showInList: true,
        sortOrder: 1,
      });
    expect(created.status).toBe(201);
    const definition = created.body.data as { id: string; key: string };

    const asset = await createAsset(`${prefix}-custom.example.com`);
    const saved = await request
      .put(`/api/v1/assets/${asset.id}/custom-fields`)
      .set("authorization", `Bearer ${token}`)
      .send({ values: { [definition.id]: "Gold" } });
    expect(saved.status).toBe(200);
    expect(saved.body.data.find((entry: { key: string }) => entry.key === definition.key).value).toBe("Gold");

    const detail = await request.get(`/api/v1/assets/${asset.id}`).set("authorization", `Bearer ${token}`);
    expect(detail.status).toBe(200);
    const detailField = detail.body.data.customFields.find((entry: { key: string }) => entry.key === definition.key);
    expect(detailField.value).toBe("Gold");

    const list = await request
      .get(`/api/v1/assets?q=${encodeURIComponent(`${prefix}-custom`)}`)
      .set("authorization", `Bearer ${token}`);
    expect(list.status).toBe(200);
    const row = list.body.data.find((entry: { id: string }) => entry.id === asset.id);
    expect(row.customFields.find((entry: { key: string }) => entry.key === definition.key).value).toBe("Gold");

    const invalid = await request
      .put(`/api/v1/assets/${asset.id}/custom-fields`)
      .set("authorization", `Bearer ${token}`)
      .send({ values: { [definition.id]: "Bronze" } });
    expect(invalid.status).toBe(400);

    const required = await request
      .put(`/api/v1/assets/${asset.id}/custom-fields`)
      .set("authorization", `Bearer ${token}`)
      .send({ values: {} });
    expect(required.status).toBe(400);

    const remove = await request.delete(`/api/v1/custom-fields/${definition.id}`).set("authorization", `Bearer ${token}`);
    expect(remove.status).toBe(204);
  });

  it("only lets administrators manage definitions", async () => {
    const viewer = await tokenFor("viewer");
    const denied = await request
      .post("/api/v1/custom-fields")
      .set("authorization", `Bearer ${viewer}`)
      .send({ key: "cf_test_viewer", label: "Viewer field", fieldType: "text" });
    expect(denied.status).toBe(403);

    const list = await request.get("/api/v1/custom-fields").set("authorization", `Bearer ${viewer}`);
    expect(list.status).toBe(200);
  });
});

describe("saved views", () => {
  it("keeps personal views private, shares explicitly and enforces ownership", async () => {
    const owner = await tokenFor("administrator");
    const other = await tokenFor("viewer");

    const first = await request
      .post("/api/v1/saved-views")
      .set("authorization", `Bearer ${owner}`)
      .send({
        name: `${prefix} Default`,
        scope: "assets",
        filters: { status: "active" },
        columns: ["hostname", "status"],
        isDefault: true,
      });
    expect(first.status).toBe(201);
    const firstView = first.body.data as { id: string };

    const second = await request
      .post("/api/v1/saved-views")
      .set("authorization", `Bearer ${owner}`)
      .send({ name: `${prefix} Shared`, scope: "assets", filters: {}, isShared: true, isDefault: true });
    expect(second.status).toBe(201);
    const secondView = second.body.data as { id: string };

    const ownerList = await request.get("/api/v1/saved-views?scope=assets").set("authorization", `Bearer ${owner}`);
    expect(ownerList.status).toBe(200);
    const defaults = ownerList.body.data.filter((view: { isDefault: boolean }) => view.isDefault);
    expect(defaults.map((view: { id: string }) => view.id)).toEqual([secondView.id]);
    expect(ownerList.body.data.some((view: { id: string }) => view.id === firstView.id)).toBe(true);

    const otherList = await request.get("/api/v1/saved-views?scope=assets").set("authorization", `Bearer ${other}`);
    expect(otherList.status).toBe(200);
    expect(otherList.body.data.some((view: { id: string }) => view.id === secondView.id)).toBe(true);
    expect(otherList.body.data.some((view: { id: string }) => view.id === firstView.id)).toBe(false);

    const forbidden = await request
      .patch(`/api/v1/saved-views/${firstView.id}`)
      .set("authorization", `Bearer ${other}`)
      .send({ name: "Hijacked" });
    expect(forbidden.status).toBe(403);

    const own = await request
      .post("/api/v1/saved-views")
      .set("authorization", `Bearer ${other}`)
      .send({ name: `${prefix} Viewer`, scope: "assets", filters: { status: "archived" } });
    expect(own.status).toBe(201);
    expect(own.body.data.isOwner).toBe(true);

    const removed = await request.delete(`/api/v1/saved-views/${own.body.data.id}`).set("authorization", `Bearer ${other}`);
    expect(removed.status).toBe(204);
  });
});

describe("bulk edit", () => {
  it("adds and removes tags and sets an owner across assets", async () => {
    const token = await tokenFor("administrator");
    const tag = await request
      .post("/api/v1/tags")
      .set("authorization", `Bearer ${token}`)
      .send({ name: `${prefix}-Bulk` });
    expect(tag.status).toBe(201);
    const assetA = await createAsset(`${prefix}-bulk-a.example.com`);
    const assetB = await createAsset(`${prefix}-bulk-b.example.com`);

    const add = await request
      .post("/api/v1/assets/bulk")
      .set("authorization", `Bearer ${token}`)
      .send({ ids: [assetA.id, assetB.id], action: "addTags", tagIds: [tag.body.data.id] });
    expect(add.status).toBe(200);
    expect(add.body.data.affected).toBe(2);

    const owner = await request
      .post("/api/v1/assets/bulk")
      .set("authorization", `Bearer ${token}`)
      .send({ ids: [assetA.id, assetB.id], action: "setOwner", value: "Platform Team" });
    expect(owner.status).toBe(200);

    const detail = await request.get(`/api/v1/assets/${assetA.id}`).set("authorization", `Bearer ${token}`);
    expect(detail.body.data.ownerName).toBe("Platform Team");
    expect(detail.body.data.tags).toHaveLength(1);

    const remove = await request
      .post("/api/v1/assets/bulk")
      .set("authorization", `Bearer ${token}`)
      .send({ ids: [assetA.id, assetB.id], action: "removeTags", tagIds: [tag.body.data.id] });
    expect(remove.status).toBe(200);

    const cleared = await request
      .post("/api/v1/assets/bulk")
      .set("authorization", `Bearer ${token}`)
      .send({ ids: [assetA.id], action: "clearOwner" });
    expect(cleared.status).toBe(200);
    const after = await request.get(`/api/v1/assets/${assetA.id}`).set("authorization", `Bearer ${token}`);
    expect(after.body.data.ownerName).toBeNull();
    expect(after.body.data.tags).toHaveLength(0);
  });
});
