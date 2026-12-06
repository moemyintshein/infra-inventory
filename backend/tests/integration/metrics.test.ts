import { afterAll, describe, expect, it } from "vitest";
import supertest from "supertest";
import { app, prisma } from "../helpers";
import { normalizeMetricPath } from "../../src/lib/metrics";

const request = supertest(app);

afterAll(async () => {
  await prisma.$disconnect();
});

describe("metrics endpoint", () => {
  it("returns 404 when no token is presented", async () => {
    const response = await request.get("/metrics");
    expect(response.status).toBe(404);
  });

  it("returns 404 for an incorrect token", async () => {
    const response = await request
      .get("/metrics")
      .set("authorization", "Bearer wrong-token");
    expect(response.status).toBe(404);
  });

  it("returns Prometheus text for an authenticated scrape", async () => {
    await request.get("/api/v1/health");
    const response = await request
      .get("/metrics")
      .set("authorization", "Bearer test-metrics-token");

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("text/plain");
    expect(response.text).toContain("# HELP http_requests_total");
    expect(response.text).toContain("http_requests_total");
    expect(response.text).toContain('dependency_up{dependency="database"} 1');
  });

  it("normalizes identifiers out of route labels", () => {
    expect(normalizeMetricPath("/api/v1/assets/018f0a7c-7f5e-7a3b-9c1d-123456789abc")).toBe(
      "/api/v1/assets/:id",
    );
    expect(normalizeMetricPath("/api/v1/assets/42?tab=overview")).toBe("/api/v1/assets/:id");
    expect(normalizeMetricPath("/api/v1/unknown/path/")).toBe("/api/v1/unknown/path");
  });
});
