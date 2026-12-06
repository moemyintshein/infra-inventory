import { APP_VERSION } from "@infravault/shared";

const errorResponse = {
  description: "Error response",
  content: {
    "application/json": {
      schema: { $ref: "#/components/schemas/ApiError" },
    },
  },
};

const unauthorized = { $ref: "#/components/responses/Unauthorized" };
const forbidden = { $ref: "#/components/responses/Forbidden" };
const notFound = { $ref: "#/components/responses/NotFound" };
const validation = { $ref: "#/components/responses/ValidationError" };

const idParameter = {
  name: "id",
  in: "path",
  required: true,
  schema: { type: "string", format: "uuid" },
};

const listParameters = [
  { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
  { name: "pageSize", in: "query", schema: { type: "integer", minimum: 1, maximum: 200, default: 25 } },
  { name: "sort", in: "query", schema: { type: "string", example: "updatedAt:desc" } },
  { name: "q", in: "query", schema: { type: "string" } },
];

function listResponse(ref: string) {
  return {
    description: "Paginated collection",
    content: {
      "application/json": {
        schema: {
          type: "object",
          properties: {
            data: { type: "array", items: { $ref: ref } },
            meta: { $ref: "#/components/schemas/PaginationMeta" },
          },
        },
      },
    },
  };
}

function singleResponse(ref: string, description = "Record") {
  return {
    description,
    content: {
      "application/json": {
        schema: {
          type: "object",
          properties: { data: { $ref: ref } },
        },
      },
    },
  };
}

export const openApiDocument = {
  openapi: "3.0.3",
  info: {
    title: "Infra Inventory System API",
    version: APP_VERSION,
    description: [
      "REST API for Infra Inventory System, an infrastructure inventory and CMDB.",
      "",
      "**Authentication** — obtain an access token from `POST /auth/login` and send it as `Authorization: Bearer <token>`.",
      "Refresh tokens are delivered as an HttpOnly cookie and rotated on every use.",
      "",
      "**Authorisation** — every endpoint requires a module permission (`asset:read`, `asset:write`, `storage:read`, …).",
      "Permissions are embedded in the access token and enforced server-side.",
      "",
      "**Errors** — failures return `{ error: { code, message, details?, requestId } }` with an appropriate HTTP status.",
    ].join("\n"),
  },
  servers: [{ url: "/api/v1", description: "Same-origin API" }],
  tags: [
    { name: "Authentication" },
    { name: "Dashboard" },
    { name: "Assets" },
    { name: "Applications" },
    { name: "VMware" },
    { name: "Storage" },
    { name: "Network" },
    { name: "Services & Ports" },
    { name: "Relationships" },
    { name: "Documentation" },
    { name: "Maintenance" },
    { name: "Tags" },
    { name: "Custom fields" },
    { name: "Saved views" },
    { name: "Data quality" },
    { name: "Discovery & Integrations" },
    { name: "Import / Export" },
    { name: "Reports" },
    { name: "Administration" },
  ],
  security: [{ bearerAuth: [] }],
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
    },
    responses: {
      Unauthorized: { ...errorResponse, description: "Authentication required or token expired" },
      Forbidden: { ...errorResponse, description: "Missing permission" },
      NotFound: { ...errorResponse, description: "Record not found" },
      ValidationError: { ...errorResponse, description: "Validation failed (HTTP 422)" },
    },
    schemas: {
      ApiError: {
        type: "object",
        properties: {
          error: {
            type: "object",
            properties: {
              code: { type: "string", example: "VALIDATION_ERROR" },
              message: { type: "string" },
              details: { type: "object", additionalProperties: true },
              requestId: { type: "string", format: "uuid" },
            },
          },
        },
      },
      PaginationMeta: {
        type: "object",
        properties: {
          page: { type: "integer" },
          pageSize: { type: "integer" },
          total: { type: "integer" },
          totalPages: { type: "integer" },
        },
      },
      LoginRequest: {
        type: "object",
        required: ["email", "password"],
        properties: {
          email: { type: "string", format: "email" },
          password: { type: "string", format: "password" },
        },
      },
      SessionUser: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          email: { type: "string", format: "email" },
          firstName: { type: "string" },
          lastName: { type: "string" },
          mustChangePassword: { type: "boolean" },
          roles: {
            type: "array",
            items: {
              type: "object",
              properties: { id: { type: "string" }, name: { type: "string" }, slug: { type: "string" } },
            },
          },
          permissions: { type: "array", items: { type: "string" } },
        },
      },
      Asset: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          assetTag: { type: "string", nullable: true },
          hostname: { type: "string" },
          displayName: { type: "string", nullable: true },
          assetTypeId: { type: "string", format: "uuid" },
          manufacturer: { type: "string", nullable: true },
          model: { type: "string", nullable: true },
          serialNumber: { type: "string", nullable: true },
          managementIp: { type: "string", nullable: true },
          primaryIp: { type: "string", nullable: true },
          environmentId: { type: "string", format: "uuid", nullable: true },
          locationId: { type: "string", format: "uuid", nullable: true },
          status: { type: "string", enum: ["active", "inactive", "maintenance", "provisioning", "retired", "archived", "unknown"] },
          source: { type: "string", enum: ["manual", "ansible", "vmware", "storage_api", "network_api", "import", "other"] },
          ownerName: { type: "string", nullable: true },
          ownerEmail: { type: "string", nullable: true },
          purchaseDate: { type: "string", format: "date", nullable: true },
          purchasePrice: { type: "string", nullable: true },
          currency: { type: "string", nullable: true },
          purchaseOrder: { type: "string", nullable: true },
          vendor: { type: "string", nullable: true },
          costCenter: { type: "string", nullable: true },
          warrantyStart: { type: "string", format: "date", nullable: true },
          warrantyEnd: { type: "string", format: "date", nullable: true },
          supportContract: { type: "string", nullable: true },
          supportExpiry: { type: "string", format: "date", nullable: true },
          licenseType: { type: "string", nullable: true },
          licenseExpiry: { type: "string", format: "date", nullable: true },
          endOfLife: { type: "string", format: "date", nullable: true },
          lastDiscoveredAt: { type: "string", format: "date-time", nullable: true },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
        },
      },
      AssetInput: {
        type: "object",
        required: ["hostname", "assetTypeId"],
        properties: {
          hostname: { type: "string", example: "srv-app-01.example.com" },
          displayName: { type: "string" },
          assetTag: { type: "string" },
          assetTypeId: { type: "string", format: "uuid" },
          manufacturer: { type: "string" },
          model: { type: "string" },
          serialNumber: { type: "string" },
          primaryIp: { type: "string" },
          managementIp: { type: "string" },
          cpuCores: { type: "integer" },
          memoryMb: { type: "integer" },
          diskBytes: { type: "integer", description: "Disk size in bytes" },
          environmentId: { type: "string", format: "uuid", nullable: true },
          locationId: { type: "string", format: "uuid", nullable: true },
          status: { type: "string" },
          ownerName: { type: "string" },
          ownerEmail: { type: "string", format: "email" },
          purchaseDate: { type: "string", format: "date", nullable: true },
          purchasePrice: { type: "number", nullable: true },
          currency: { type: "string", nullable: true },
          purchaseOrder: { type: "string", nullable: true },
          vendor: { type: "string", nullable: true },
          costCenter: { type: "string", nullable: true },
          warrantyStart: { type: "string", format: "date", nullable: true },
          warrantyEnd: { type: "string", format: "date", nullable: true },
          supportContract: { type: "string", nullable: true },
          supportExpiry: { type: "string", format: "date", nullable: true },
          licenseType: { type: "string", nullable: true },
          licenseExpiry: { type: "string", format: "date", nullable: true },
          endOfLife: { type: "string", format: "date", nullable: true },
          description: { type: "string" },
        },
      },
      Application: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          name: { type: "string" },
          code: { type: "string" },
          criticality: { type: "string", enum: ["low", "medium", "high", "critical"] },
          status: { type: "string" },
          businessOwner: { type: "string", nullable: true },
          technicalOwner: { type: "string", nullable: true },
          productionUrl: { type: "string", nullable: true },
        },
      },
      StorageSystem: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          name: { type: "string" },
          vendor: { type: "string" },
          model: { type: "string", nullable: true },
          adapter: { type: "string", enum: ["powerstore", "unity", "powerprotect", "generic_san", "nas", "other"] },
          totalBytes: { type: "string" },
          usedBytes: { type: "string" },
          usagePercent: { type: "number" },
          healthStatus: { type: "string" },
        },
      },
      NetworkDevice: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          hostname: { type: "string", nullable: true },
          managementIp: { type: "string", nullable: true },
          deviceRole: { type: "string", enum: ["switch", "router", "firewall", "load_balancer", "other"] },
          vendor: { type: "string", nullable: true },
          model: { type: "string", nullable: true },
        },
      },
      Service: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          name: { type: "string" },
          displayName: { type: "string", nullable: true },
          version: { type: "string", nullable: true },
        },
      },
      Port: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          portNumber: { type: "integer" },
          protocol: { type: "string", enum: ["tcp", "udp"] },
          listeningStatus: { type: "string" },
          serviceName: { type: "string", nullable: true },
          bindAddress: { type: "string" },
          isFirewallRule: { type: "boolean" },
        },
      },
      Relationship: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          sourceAssetId: { type: "string", format: "uuid" },
          targetAssetId: { type: "string", format: "uuid" },
          type: { type: "string" },
          verified: { type: "boolean" },
          source: { type: "string" },
        },
      },
      Document: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          title: { type: "string" },
          category: { type: "string" },
          tags: { type: "array", items: { type: "string" } },
          version: { type: "integer" },
          content: { type: "string" },
        },
      },
      MaintenanceRecord: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          assetId: { type: "string", format: "uuid" },
          title: { type: "string" },
          type: { type: "string" },
          startTime: { type: "string", format: "date-time" },
          endTime: { type: "string", format: "date-time", nullable: true },
          result: { type: "string" },
        },
      },
      DiscoveryJob: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          source: { type: "string" },
          status: { type: "string", enum: ["pending", "running", "completed", "partially_completed", "failed", "cancelled"] },
          mode: { type: "string", enum: ["full", "incremental", "dry_run"] },
          discoveredCount: { type: "integer" },
          createdCount: { type: "integer" },
          updatedCount: { type: "integer" },
          errorCount: { type: "integer" },
        },
      },
      User: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          email: { type: "string", format: "email" },
          firstName: { type: "string" },
          lastName: { type: "string" },
          isActive: { type: "boolean" },
          roles: { type: "array", items: { type: "object" } },
        },
      },
      Role: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          name: { type: "string" },
          slug: { type: "string" },
          isSystem: { type: "boolean" },
          permissions: { type: "array", items: { type: "string" } },
        },
      },
      VirtualizationManager: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          name: { type: "string" },
          endpoint: { type: "string", format: "uri" },
          version: { type: "string", nullable: true },
          managementIp: { type: "string", nullable: true },
          connectionStatus: { type: "string" },
          lastSyncAt: { type: "string", format: "date-time", nullable: true },
        },
      },
      VmwareDatacenter: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          managerId: { type: "string", format: "uuid" },
          name: { type: "string" },
          moRefId: { type: "string", nullable: true },
        },
      },
      VmwareCluster: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          datacenterId: { type: "string", format: "uuid" },
          name: { type: "string" },
          haEnabled: { type: "boolean" },
          drsEnabled: { type: "boolean" },
          cpuCores: { type: "integer", nullable: true },
          memoryMb: { type: "integer", nullable: true },
          hostCount: { type: "integer" },
        },
      },
      VmwareHypervisor: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          assetId: { type: "string", format: "uuid" },
          managerId: { type: "string", format: "uuid", nullable: true },
          clusterId: { type: "string", format: "uuid", nullable: true },
          version: { type: "string", nullable: true },
          buildNumber: { type: "string", nullable: true },
          connectionState: { type: "string" },
          cpuCores: { type: "integer", nullable: true },
          memoryMb: { type: "integer", nullable: true },
          vmCount: { type: "integer" },
          moRefId: { type: "string", nullable: true },
        },
      },
      VmwareVirtualMachine: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          assetId: { type: "string", format: "uuid" },
          hypervisorId: { type: "string", format: "uuid", nullable: true },
          clusterId: { type: "string", format: "uuid", nullable: true },
          guestOs: { type: "string", nullable: true },
          powerState: { type: "string", enum: ["powered_on", "powered_off", "suspended", "unknown"] },
          vcpu: { type: "integer", nullable: true },
          memoryMb: { type: "integer", nullable: true },
          provisionedDiskBytes: { type: "string", nullable: true },
          biosUuid: { type: "string", nullable: true },
          instanceUuid: { type: "string", nullable: true },
          moRefId: { type: "string", nullable: true },
        },
      },
      VmwareDatastore: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          name: { type: "string" },
          type: { type: "string", nullable: true },
          capacityBytes: { type: "string" },
          usedBytes: { type: "string" },
          freeBytes: { type: "string" },
          usagePercent: { type: "number" },
          clusterId: { type: "string", format: "uuid", nullable: true },
          moRefId: { type: "string", nullable: true },
        },
      },
      Tag: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          name: { type: "string" },
          slug: { type: "string" },
          color: { type: "string", nullable: true },
          description: { type: "string", nullable: true },
          usageCount: { type: "integer" },
        },
      },
      TagInput: {
        type: "object",
        required: ["name"],
        properties: {
          name: { type: "string", maxLength: 60 },
          color: { type: "string", nullable: true, example: "#2563eb" },
          description: { type: "string", maxLength: 250, nullable: true },
        },
      },
      CustomFieldDefinition: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          key: { type: "string" },
          label: { type: "string" },
          description: { type: "string", nullable: true },
          fieldType: { type: "string", enum: ["text", "textarea", "number", "date", "boolean", "select", "multi_select", "url", "email"] },
          assetTypeId: { type: "string", format: "uuid", nullable: true },
          options: { type: "array", items: { type: "string" }, nullable: true },
          isRequired: { type: "boolean" },
          isSearchable: { type: "boolean" },
          showInList: { type: "boolean" },
          sortOrder: { type: "integer" },
          isActive: { type: "boolean" },
        },
      },
      CustomFieldDefinitionInput: {
        type: "object",
        required: ["key", "label", "fieldType"],
        properties: {
          key: { type: "string", example: "service_tier" },
          label: { type: "string", example: "Service tier" },
          description: { type: "string", nullable: true },
          fieldType: { type: "string", enum: ["text", "textarea", "number", "date", "boolean", "select", "multi_select", "url", "email"] },
          assetTypeId: { type: "string", format: "uuid", nullable: true },
          options: { type: "array", items: { type: "string" }, nullable: true },
          isRequired: { type: "boolean" },
          isSearchable: { type: "boolean" },
          showInList: { type: "boolean" },
          sortOrder: { type: "integer" },
          isActive: { type: "boolean" },
        },
      },
      SavedView: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          userId: { type: "string", format: "uuid" },
          scope: { type: "string" },
          name: { type: "string" },
          filters: { type: "object", additionalProperties: true },
          sort: { type: "string", nullable: true },
          columns: { type: "array", items: { type: "string" }, nullable: true },
          isShared: { type: "boolean" },
          isDefault: { type: "boolean" },
          isOwner: { type: "boolean" },
        },
      },
      SavedViewInput: {
        type: "object",
        required: ["name"],
        properties: {
          name: { type: "string", maxLength: 100 },
          scope: { type: "string", default: "assets" },
          filters: { type: "object", additionalProperties: true },
          sort: { type: "string", nullable: true },
          columns: { type: "array", items: { type: "string" }, nullable: true },
          isShared: { type: "boolean" },
          isDefault: { type: "boolean" },
        },
      },
    },
  },
  paths: {
    "/health": {
      get: { tags: ["Authentication"], summary: "Liveness probe", security: [], responses: { "200": { description: "Service is alive" } } },
    },
    "/auth/login": {
      post: {
        tags: ["Authentication"],
        summary: "Sign in and start a session",
        security: [],
        requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/LoginRequest" } } } },
        responses: {
          "200": {
            description: "Signed in",
            headers: { "Set-Cookie": { schema: { type: "string" }, description: "Refresh token (HttpOnly)" } },
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    data: {
                      type: "object",
                      properties: {
                        user: { $ref: "#/components/schemas/SessionUser" },
                        accessToken: { type: "string" },
                        expiresIn: { type: "integer" },
                        idleTimeoutMinutes: { type: "integer" },
                      },
                    },
                  },
                },
              },
            },
          },
          "401": { ...errorResponse, description: "Invalid credentials" },
          "429": { ...errorResponse, description: "Too many attempts" },
        },
      },
    },
    "/auth/refresh": {
      post: {
        tags: ["Authentication"],
        summary: "Rotate the refresh token and issue a new access token",
        security: [],
        responses: { "200": { description: "New access token" }, "401": { ...errorResponse, description: "Session expired or reused" } },
      },
    },
    "/auth/logout": { post: { tags: ["Authentication"], summary: "Revoke the current refresh token", security: [], responses: { "204": { description: "Signed out" } } } },
    "/auth/logout-all": { post: { tags: ["Authentication"], summary: "Revoke every session for the current user", responses: { "204": { description: "All sessions revoked" } } } },
    "/auth/me": {
      get: { tags: ["Authentication"], summary: "Current user and effective permissions", responses: { "200": singleResponse("#/components/schemas/SessionUser"), "401": unauthorized } },
      patch: { tags: ["Authentication"], summary: "Update own first/last name", responses: { "200": singleResponse("#/components/schemas/SessionUser") } },
    },
    "/auth/change-password": {
      post: {
        tags: ["Authentication"],
        summary: "Change password and revoke all sessions",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["currentPassword", "newPassword", "confirmPassword"],
                properties: {
                  currentPassword: { type: "string" },
                  newPassword: { type: "string", minLength: 12 },
                  confirmPassword: { type: "string" },
                },
              },
            },
          },
        },
        responses: { "204": { description: "Password changed" }, "400": errorResponse },
      },
    },
    "/auth/mfa/verify": { post: { tags: ["Authentication"], summary: "Complete sign-in with an authenticator code", security: [], responses: { "200": { description: "Session started" }, "401": { ...errorResponse, description: "Invalid or expired challenge" }, "429": { ...errorResponse, description: "Too many attempts" } } } },
    "/auth/mfa/recovery": { post: { tags: ["Authentication"], summary: "Complete sign-in with a recovery code", security: [], responses: { "200": { description: "Session started" }, "401": { ...errorResponse, description: "Invalid or expired challenge" } } } },
    "/auth/mfa/setup": { post: { tags: ["Authentication"], summary: "Start MFA enrolment from a login challenge", security: [], responses: { "200": { description: "TOTP secret and otpauth URI" }, "401": { ...errorResponse, description: "Invalid or expired challenge" } } } },
    "/auth/mfa/activate": { post: { tags: ["Authentication"], summary: "Activate MFA and complete sign-in", security: [], responses: { "200": { description: "Session started with recovery codes" }, "401": { ...errorResponse, description: "Invalid code or challenge" } } } },
    "/auth/otp/setup": { post: { tags: ["Authentication"], summary: "Start MFA enrolment for the current user", responses: { "200": { description: "TOTP secret and otpauth URI" } } } },
    "/auth/otp/activate": { post: { tags: ["Authentication"], summary: "Activate MFA for the current user", responses: { "200": { description: "Recovery codes" }, "401": { ...errorResponse, description: "Invalid code" } } } },
    "/auth/otp/disable": { post: { tags: ["Authentication"], summary: "Disable MFA for the current user", responses: { "204": { description: "MFA disabled" }, "401": { ...errorResponse, description: "Invalid code" } } } },
    "/auth/otp/recovery-codes": { post: { tags: ["Authentication"], summary: "Regenerate MFA recovery codes", responses: { "200": { description: "New recovery codes" }, "401": { ...errorResponse, description: "Invalid code" } } } },
    "/directory/config": {
      get: { tags: ["Authentication"], summary: "Read Active Directory configuration", responses: { "200": { description: "Directory configuration and roles" } } },
      patch: { tags: ["Authentication"], summary: "Update Active Directory configuration and group mappings", responses: { "200": { description: "Updated configuration" } } },
    },
    "/directory/test": { post: { tags: ["Authentication"], summary: "Test the directory service bind and optional user bind", responses: { "200": { description: "Test result" } } } },
    "/dashboard": {
      get: {
        tags: ["Dashboard"],
        summary: "Summary cards, charts and recent activity",
        parameters: ["environmentId", "locationId", "assetTypeId", "status"].map((name) => ({ name, in: "query", schema: { type: "string" } })),
        responses: { "200": { description: "Dashboard payload" }, "401": unauthorized },
      },
    },
    "/dashboard/summary": { get: { tags: ["Dashboard"], summary: "Summary counts only", responses: { "200": { description: "Summary counts" } } } },
    "/dashboard/charts": { get: { tags: ["Dashboard"], summary: "Chart datasets only", responses: { "200": { description: "Chart datasets" } } } },
    "/dashboard/capacity-history": {
      get: {
        tags: ["Dashboard"],
        summary: "Capacity snapshots for an entity",
        parameters: [
          { name: "entityType", in: "query", required: true, schema: { type: "string", enum: ["storage_system", "storage_pool", "storage_volume", "datastore", "asset"] } },
          { name: "entityId", in: "query", required: true, schema: { type: "string", format: "uuid" } },
          { name: "days", in: "query", schema: { type: "integer", default: 30 } },
        ],
        responses: { "200": { description: "Capacity snapshots" } },
      },
    },
    "/search": {
      get: {
        tags: ["Dashboard"],
        summary: "Global grouped search across inventory modules",
        parameters: [
          { name: "q", in: "query", required: true, schema: { type: "string", minLength: 2 } },
          { name: "perGroup", in: "query", schema: { type: "integer", default: 5 } },
        ],
        responses: { "200": { description: "Grouped search results" } },
      },
    },
    "/assets": {
      get: {
        tags: ["Assets"],
        summary: "List assets with filtering, sorting and pagination",
        parameters: [
          ...listParameters,
          { name: "assetTypeId", in: "query", schema: { type: "string", format: "uuid" } },
          { name: "category", in: "query", schema: { type: "string" } },
          { name: "environmentId", in: "query", schema: { type: "string", format: "uuid" } },
          { name: "locationId", in: "query", schema: { type: "string", format: "uuid" } },
          { name: "status", in: "query", schema: { type: "string" } },
          { name: "source", in: "query", schema: { type: "string" } },
          { name: "archived", in: "query", schema: { type: "string", enum: ["true", "false", "all"] } },
          { name: "unowned", in: "query", schema: { type: "string", enum: ["true", "false"] } },
          { name: "staleDays", in: "query", schema: { type: "integer", minimum: 1, maximum: 3650 } },
          { name: "tags", in: "query", schema: { type: "string" }, description: "Comma-separated tag identifiers" },
          { name: "tagMode", in: "query", schema: { type: "string", enum: ["any", "all"], default: "any" } },
        ],
        responses: { "200": listResponse("#/components/schemas/Asset"), "401": unauthorized },
      },
      post: {
        tags: ["Assets"],
        summary: "Create an asset (duplicate identifiers are rejected)",
        requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/AssetInput" } } } },
        responses: { "201": singleResponse("#/components/schemas/Asset", "Created asset"), "409": { ...errorResponse, description: "Duplicate asset" }, "422": validation },
      },
    },
    "/assets/lookup": {
      get: {
        tags: ["Assets"],
        summary: "Lightweight asset typeahead for relationship and application forms",
        parameters: [
          { name: "q", in: "query", schema: { type: "string" } },
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 10_000, default: 10_000 } },
        ],
        responses: { "200": { description: "Asset options" } },
      },
    },
    "/assets/bulk": {
      post: {
        tags: ["Assets"],
        summary: "Bulk archive, restore, delete or update assets",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["ids", "action"],
                properties: {
                  ids: { type: "array", items: { type: "string", format: "uuid" } },
                  action: { type: "string", enum: ["archive", "restore", "delete", "setStatus", "setEnvironment", "setLocation", "setOwner", "clearOwner", "addTags", "removeTags"] },
                  value: { type: "string" },
                  tagIds: { type: "array", items: { type: "string", format: "uuid" } },
                },
              },
            },
          },
        },
        responses: { "200": { description: "Number of affected records" } },
      },
    },
    "/assets/{id}": {
      parameters: [idParameter],
      get: { tags: ["Assets"], summary: "Full asset detail including all related records", responses: { "200": { description: "Asset detail" }, "404": notFound } },
      patch: { tags: ["Assets"], summary: "Update an asset", responses: { "200": singleResponse("#/components/schemas/Asset"), "409": errorResponse } },
      delete: { tags: ["Assets"], summary: "Soft-delete an asset (requires asset:delete)", responses: { "204": { description: "Deleted" }, "403": forbidden } },
    },
    "/assets/{id}/archive": { parameters: [idParameter], post: { tags: ["Assets"], summary: "Archive an asset", responses: { "200": singleResponse("#/components/schemas/Asset") } } },
    "/assets/{id}/restore": { parameters: [idParameter], post: { tags: ["Assets"], summary: "Restore an archived asset", responses: { "200": singleResponse("#/components/schemas/Asset") } } },
    "/assets/{id}/audit": { parameters: [idParameter], get: { tags: ["Assets"], summary: "Audit history for an asset", responses: { "200": { description: "Audit entries" } } } },
    "/assets/{id}/custom-fields": {
      parameters: [idParameter],
      get: { tags: ["Custom fields"], summary: "Custom field definitions and values for an asset", responses: { "200": { description: "Custom field entries" }, "404": notFound } },
      put: {
        tags: ["Custom fields"],
        summary: "Replace the custom field values for an asset",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["values"],
                properties: {
                  values: {
                    type: "object",
                    additionalProperties: true,
                    description: "Map of custom field definition identifiers to typed values",
                  },
                },
              },
            },
          },
        },
        responses: { "200": { description: "Updated custom field entries" }, "400": errorResponse, "422": validation },
      },
    },
    "/assets/{id}/attachments": {
      parameters: [idParameter],
      get: { tags: ["Assets"], summary: "List asset attachments", responses: { "200": { description: "Attachment list" }, "404": notFound } },
      post: {
        tags: ["Assets"],
        summary: "Upload an asset attachment",
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: { type: "object", required: ["file"], properties: { file: { type: "string", format: "binary" } } },
            },
          },
        },
        responses: { "201": { description: "Created attachment" }, "400": errorResponse, "422": validation },
      },
    },
    "/assets/{id}/attachments/{attachmentId}/download": {
      parameters: [idParameter, { name: "attachmentId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
      get: { tags: ["Assets"], summary: "Download an asset attachment", responses: { "200": { description: "File content" }, "404": notFound } },
    },
    "/assets/{id}/attachments/{attachmentId}": {
      parameters: [idParameter, { name: "attachmentId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
      delete: { tags: ["Assets"], summary: "Delete an asset attachment", responses: { "204": { description: "Deleted" }, "404": notFound } },
    },
    "/tags": {
      get: {
        tags: ["Tags"],
        summary: "List tags",
        parameters: [{ name: "q", in: "query", schema: { type: "string" } }],
        responses: { "200": { description: "Tag list" } },
      },
      post: {
        tags: ["Tags"],
        summary: "Create a tag",
        requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/TagInput" } } } },
        responses: { "201": singleResponse("#/components/schemas/Tag", "Created tag"), "400": errorResponse, "422": validation },
      },
    },
    "/tags/{id}": {
      parameters: [idParameter],
      patch: { tags: ["Tags"], summary: "Update a tag", responses: { "200": singleResponse("#/components/schemas/Tag"), "404": notFound } },
      delete: { tags: ["Tags"], summary: "Delete a tag and all of its assignments", responses: { "204": { description: "Deleted" } } },
    },
    "/tags/{entityType}/{entityId}": {
      parameters: [
        { name: "entityType", in: "path", required: true, schema: { type: "string", enum: ["asset", "application", "document", "service"] } },
        { name: "entityId", in: "path", required: true, schema: { type: "string", format: "uuid" } },
      ],
      get: { tags: ["Tags"], summary: "List tags assigned to an entity", responses: { "200": { description: "Assigned tags" } } },
      put: {
        tags: ["Tags"],
        summary: "Replace the tags assigned to an entity",
        requestBody: {
          required: true,
          content: { "application/json": { schema: { type: "object", required: ["tagIds"], properties: { tagIds: { type: "array", maxItems: 20, items: { type: "string", format: "uuid" } } } } } },
        },
        responses: { "200": { description: "Assigned tags" }, "400": errorResponse },
      },
    },
    "/custom-fields": {
      get: {
        tags: ["Custom fields"],
        summary: "List custom field definitions",
        parameters: [
          { name: "assetTypeId", in: "query", schema: { type: "string", format: "uuid" } },
          { name: "includeInactive", in: "query", schema: { type: "string", enum: ["true", "false"] }, description: "Administrators only" },
        ],
        responses: { "200": { description: "Definition list" } },
      },
      post: {
        tags: ["Custom fields"],
        summary: "Create a custom field definition (requires setting:manage)",
        requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/CustomFieldDefinitionInput" } } } },
        responses: { "201": singleResponse("#/components/schemas/CustomFieldDefinition", "Created definition"), "403": forbidden, "422": validation },
      },
    },
    "/custom-fields/{id}": {
      parameters: [idParameter],
      patch: { tags: ["Custom fields"], summary: "Update a custom field definition (requires setting:manage)", responses: { "200": singleResponse("#/components/schemas/CustomFieldDefinition"), "400": errorResponse } },
      delete: { tags: ["Custom fields"], summary: "Delete a custom field and its values (requires setting:manage)", responses: { "204": { description: "Deleted" } } },
    },
    "/saved-views": {
      get: {
        tags: ["Saved views"],
        summary: "List personal and shared saved views",
        parameters: [{ name: "scope", in: "query", schema: { type: "string", default: "assets" } }],
        responses: { "200": { description: "Saved view list" } },
      },
      post: {
        tags: ["Saved views"],
        summary: "Create a saved view for the current user",
        requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/SavedViewInput" } } } },
        responses: { "201": singleResponse("#/components/schemas/SavedView", "Created view"), "400": errorResponse, "422": validation },
      },
    },
    "/saved-views/{id}": {
      parameters: [idParameter],
      patch: { tags: ["Saved views"], summary: "Update an owned saved view", responses: { "200": singleResponse("#/components/schemas/SavedView"), "400": errorResponse } },
      delete: { tags: ["Saved views"], summary: "Delete an owned saved view", responses: { "204": { description: "Deleted" }, "400": errorResponse } },
    },
    "/applications": {
      get: { tags: ["Applications"], summary: "List applications", parameters: [...listParameters, { name: "environmentId", in: "query", schema: { type: "string", format: "uuid" } }], responses: { "200": listResponse("#/components/schemas/Application") } },
      post: { tags: ["Applications"], summary: "Create an application", responses: { "201": singleResponse("#/components/schemas/Application") } },
    },
    "/applications/{id}": {
      parameters: [idParameter],
      get: { tags: ["Applications"], summary: "Application detail with servers, URLs and dependencies", responses: { "200": { description: "Application detail" }, "404": notFound } },
      patch: { tags: ["Applications"], summary: "Update an application", responses: { "200": singleResponse("#/components/schemas/Application") } },
      delete: { tags: ["Applications"], summary: "Retire an application", responses: { "204": { description: "Retired" } } },
    },
    "/applications/{id}/servers": { parameters: [idParameter], post: { tags: ["Applications"], summary: "Link an asset to the application", responses: { "201": { description: "Link created" }, "409": errorResponse } } },
    "/applications/{id}/dependencies": { parameters: [idParameter], post: { tags: ["Applications"], summary: "Add an application dependency", responses: { "201": { description: "Dependency created" }, "409": errorResponse } } },
    "/vmware/managers": {
      get: { tags: ["VMware"], summary: "vCenter endpoints and connection state", responses: { "200": { description: "vCenter list" }, "403": forbidden } },
      post: {
        tags: ["VMware"],
        summary: "Register a vCenter endpoint (requires vmware:write)",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["name", "endpoint"],
                properties: {
                  name: { type: "string", example: "vcenter-prod" },
                  endpoint: { type: "string", format: "uri", example: "https://vcenter.example.com" },
                  version: { type: "string" },
                  managementIp: { type: "string" },
                  connectionStatus: { type: "string", enum: ["connected", "disconnected", "not_responding", "unknown"] },
                },
              },
            },
          },
        },
        responses: {
          "201": singleResponse("#/components/schemas/VirtualizationManager", "Created vCenter"),
          "409": { ...errorResponse, description: "Duplicate name" },
          "422": validation,
        },
      },
    },
    "/vmware/managers/{id}": {
      parameters: [idParameter],
      patch: { tags: ["VMware"], summary: "Update a vCenter endpoint", responses: { "200": singleResponse("#/components/schemas/VirtualizationManager"), "404": notFound } },
      delete: {
        tags: ["VMware"],
        summary: "Delete a vCenter (requires vmware:delete)",
        responses: { "204": { description: "Deleted" }, "409": { ...errorResponse, description: "Still contains inventory" } },
      },
    },
    "/vmware/datacenters": {
      get: { tags: ["VMware"], summary: "List datacenters with cluster counts", responses: { "200": { description: "Datacenter list" } } },
      post: { tags: ["VMware"], summary: "Create a datacenter", responses: { "201": singleResponse("#/components/schemas/VmwareDatacenter", "Created datacenter"), "422": validation } },
    },
    "/vmware/datacenters/{id}": {
      parameters: [idParameter],
      patch: { tags: ["VMware"], summary: "Update a datacenter", responses: { "200": singleResponse("#/components/schemas/VmwareDatacenter") } },
      delete: { tags: ["VMware"], summary: "Delete an empty datacenter", responses: { "204": { description: "Deleted" }, "409": { ...errorResponse, description: "Datacenter still has clusters" } } },
    },
    "/vmware/clusters": {
      get: { tags: ["VMware"], summary: "Clusters with host/VM/datastore counts", responses: { "200": { description: "Cluster list" } } },
      post: { tags: ["VMware"], summary: "Create a cluster", responses: { "201": singleResponse("#/components/schemas/VmwareCluster", "Created cluster"), "422": validation } },
    },
    "/vmware/clusters/{id}": {
      parameters: [idParameter],
      patch: { tags: ["VMware"], summary: "Update a cluster (HA/DRS, CPU, memory)", responses: { "200": singleResponse("#/components/schemas/VmwareCluster") } },
      delete: { tags: ["VMware"], summary: "Delete an empty cluster", responses: { "204": { description: "Deleted" }, "409": { ...errorResponse, description: "Cluster still has hosts, VMs or datastores" } } },
    },
    "/vmware/hosts": {
      get: { tags: ["VMware"], summary: "ESXi hosts with cluster and manager context", responses: { "200": { description: "Host list" } } },
      post: {
        tags: ["VMware"],
        summary: "Register an ESXi host, creating or linking its asset",
        description: "Provide `assetId` to link an existing hypervisor asset, or `hostname` to create one.",
        responses: {
          "201": singleResponse("#/components/schemas/VmwareHypervisor", "Created host"),
          "400": errorResponse,
          "409": { ...errorResponse, description: "Asset already linked or duplicate MoRef" },
          "422": validation,
        },
      },
    },
    "/vmware/hosts/{id}": {
      parameters: [idParameter],
      patch: { tags: ["VMware"], summary: "Update an ESXi host", responses: { "200": singleResponse("#/components/schemas/VmwareHypervisor") } },
      delete: {
        tags: ["VMware"],
        summary: "Delete an ESXi host (requires vmware:delete)",
        parameters: [{ name: "deleteAsset", in: "query", schema: { type: "boolean", default: false }, description: "Also soft-delete the linked asset" }],
        responses: { "204": { description: "Deleted" }, "409": { ...errorResponse, description: "Host still runs virtual machines" } },
      },
    },
    "/vmware/virtual-machines": {
      get: {
        tags: ["VMware"],
        summary: "Virtual machines with placement and datastores",
        parameters: [...listParameters, { name: "powerState", in: "query", schema: { type: "string" } }],
        responses: { "200": listResponse("#/components/schemas/Asset") },
      },
      post: {
        tags: ["VMware"],
        summary: "Register a virtual machine, creating or linking its asset",
        description: "Provide `assetId` to link an existing VM asset, or `hostname` to create one. `datastoreIds` attaches datastores.",
        responses: {
          "201": singleResponse("#/components/schemas/VmwareVirtualMachine", "Created virtual machine"),
          "400": errorResponse,
          "409": { ...errorResponse, description: "Duplicate BIOS/instance UUID, MoRef or asset link" },
          "422": validation,
        },
      },
    },
    "/vmware/virtual-machines/{id}": {
      parameters: [idParameter],
      patch: { tags: ["VMware"], summary: "Update a virtual machine", responses: { "200": singleResponse("#/components/schemas/VmwareVirtualMachine") } },
      delete: {
        tags: ["VMware"],
        summary: "Delete a virtual machine (requires vmware:delete)",
        parameters: [{ name: "deleteAsset", in: "query", schema: { type: "boolean", default: false }, description: "Also soft-delete the linked asset" }],
        responses: { "204": { description: "Deleted" } },
      },
    },
    "/vmware/datastores": {
      get: { tags: ["VMware"], summary: "Datastores with capacity and utilisation", responses: { "200": { description: "Datastore list" } } },
      post: {
        tags: ["VMware"],
        summary: "Create a datastore (free space and utilisation are computed)",
        responses: { "201": singleResponse("#/components/schemas/VmwareDatastore", "Created datastore"), "422": validation },
      },
    },
    "/vmware/datastores/{id}": {
      parameters: [idParameter],
      get: { tags: ["VMware"], summary: "Datastore detail with attached VMs", responses: { "200": singleResponse("#/components/schemas/VmwareDatastore"), "404": notFound } },
      patch: { tags: ["VMware"], summary: "Update a datastore", responses: { "200": singleResponse("#/components/schemas/VmwareDatastore") } },
      delete: { tags: ["VMware"], summary: "Delete a datastore with no attached VMs", responses: { "204": { description: "Deleted" }, "409": { ...errorResponse, description: "Datastore still has VMs" } } },
    },
    "/vmware/unlinked-assets": {
      get: {
        tags: ["VMware"],
        summary: "Hypervisor and VM assets without VMware detail (migration path for manual assets)",
        responses: { "200": { description: "Unlinked asset list" } },
      },
    },
    "/storage/systems": {
      get: { tags: ["Storage"], summary: "List storage systems", parameters: listParameters, responses: { "200": listResponse("#/components/schemas/StorageSystem") } },
      post: { tags: ["Storage"], summary: "Create a storage system (auto-creates its asset)", responses: { "201": singleResponse("#/components/schemas/StorageSystem") } },
    },
    "/storage/systems/{id}": {
      parameters: [idParameter],
      get: { tags: ["Storage"], summary: "Storage system with pools, volumes and mappings", responses: { "200": { description: "Storage detail" } } },
      patch: { tags: ["Storage"], summary: "Update capacity and metadata", responses: { "200": singleResponse("#/components/schemas/StorageSystem") } },
      delete: {
        tags: ["Storage"],
        summary: "Remove a storage system and archive its asset",
        parameters: [
          {
            name: "deleteAsset",
            in: "query",
            schema: { type: "boolean", default: true },
            description: "Archive the linked asset (default true); set false to keep a independently managed asset",
          },
        ],
        responses: { "204": { description: "Removed" }, "404": notFound },
      },
    },
    "/storage/pools": {
      get: { tags: ["Storage"], summary: "List storage pools", responses: { "200": { description: "Pool list" } } },
      post: { tags: ["Storage"], summary: "Create a pool", responses: { "201": { description: "Pool created" } } },
    },
    "/storage/volumes": {
      get: { tags: ["Storage"], summary: "List volumes and LUNs", responses: { "200": { description: "Volume list" } } },
      post: { tags: ["Storage"], summary: "Create a volume", responses: { "201": { description: "Volume created" } } },
    },
    "/storage/mappings": { post: { tags: ["Storage"], summary: "Map a volume to a host", responses: { "201": { description: "Mapping created" } } } },
    "/network/devices": {
      get: { tags: ["Network"], summary: "List network devices", parameters: listParameters, responses: { "200": listResponse("#/components/schemas/NetworkDevice") } },
      post: { tags: ["Network"], summary: "Create a network device (auto-creates its asset)", responses: { "201": singleResponse("#/components/schemas/NetworkDevice") } },
    },
    "/network/devices/{id}": {
      parameters: [idParameter],
      patch: { tags: ["Network"], summary: "Update a network device", responses: { "200": singleResponse("#/components/schemas/NetworkDevice") } },
      delete: {
        tags: ["Network"],
        summary: "Remove a network device and archive its asset",
        parameters: [
          {
            name: "deleteAsset",
            in: "query",
            schema: { type: "boolean", default: true },
            description: "Archive the linked asset (default true); set false to keep an independently managed asset",
          },
        ],
        responses: { "204": { description: "Removed" }, "404": notFound },
      },
    },
    "/network/vlans": {
      get: { tags: ["Network"], summary: "List VLANs", responses: { "200": { description: "VLAN list" } } },
      post: { tags: ["Network"], summary: "Create a VLAN", responses: { "201": { description: "VLAN created" }, "409": errorResponse } },
    },
    "/network/subnets": {
      get: { tags: ["Network"], summary: "List subnets", responses: { "200": { description: "Subnet list" } } },
      post: { tags: ["Network"], summary: "Create a subnet (CIDR validated, network/broadcast computed)", responses: { "201": { description: "Subnet created" } } },
    },
    "/network/ip-addresses": {
      get: {
        tags: ["Network"],
        summary: "List IP addresses",
        parameters: [...listParameters, { name: "subnetId", in: "query", schema: { type: "string", format: "uuid" } }, { name: "assignmentStatus", in: "query", schema: { type: "string" } }],
        responses: { "200": { description: "IP address list" } },
      },
      post: { tags: ["Network"], summary: "Create an IP address (subnet and duplicate validation)", responses: { "201": { description: "IP created" }, "409": errorResponse } },
    },
    "/network/ip-addresses/{id}/assign": { parameters: [idParameter], post: { tags: ["Network"], summary: "Assign an IP address to an asset", responses: { "200": { description: "Assigned" }, "409": errorResponse } } },
    "/network/ip-addresses/{id}/release": { parameters: [idParameter], post: { tags: ["Network"], summary: "Release an assigned IP address", responses: { "200": { description: "Released" } } } },
    "/services": {
      get: { tags: ["Services & Ports"], summary: "Service catalogue", responses: { "200": { description: "Service list" } } },
      post: { tags: ["Services & Ports"], summary: "Create a catalogue service", responses: { "201": singleResponse("#/components/schemas/Service") } },
    },
    "/services/assignments": {
      get: { tags: ["Services & Ports"], summary: "Services installed on assets", parameters: listParameters, responses: { "200": { description: "Assignment list" } } },
      post: { tags: ["Services & Ports"], summary: "Assign a service to an asset", responses: { "201": { description: "Assigned" } } },
    },
    "/ports": {
      get: {
        tags: ["Services & Ports"],
        summary: "Search TCP/UDP ports (for example every host listening on 443)",
        parameters: [...listParameters, { name: "portNumber", in: "query", schema: { type: "integer" } }, { name: "protocol", in: "query", schema: { type: "string", enum: ["tcp", "udp"] } }, { name: "isFirewallRule", in: "query", schema: { type: "string", enum: ["true", "false"] } }],
        responses: { "200": listResponse("#/components/schemas/Port") },
      },
      post: { tags: ["Services & Ports"], summary: "Create a port or documented firewall rule", responses: { "201": singleResponse("#/components/schemas/Port"), "409": errorResponse } },
    },
    "/web-services": {
      get: { tags: ["Services & Ports"], summary: "Published web endpoints", responses: { "200": { description: "Web service list" } } },
      post: { tags: ["Services & Ports"], summary: "Create a web service", responses: { "201": { description: "Created" } } },
    },
    "/relationships": {
      get: {
        tags: ["Relationships"],
        summary: "List CMDB relationships",
        parameters: [{ name: "assetId", in: "query", schema: { type: "string", format: "uuid" } }, { name: "type", in: "query", schema: { type: "string" } }],
        responses: { "200": { description: "Relationship list" } },
      },
      post: { tags: ["Relationships"], summary: "Create a relationship", responses: { "201": singleResponse("#/components/schemas/Relationship"), "409": errorResponse } },
    },
    "/relationships/topology": {
      get: {
        tags: ["Relationships"],
        summary: "React Flow topology graph (nodes and edges)",
        parameters: [
          { name: "rootAssetId", in: "query", schema: { type: "string", format: "uuid" } },
          { name: "depth", in: "query", schema: { type: "integer", minimum: 1, maximum: 5, default: 4 } },
        ],
        responses: { "200": { description: "Topology graph" } },
      },
    },
    "/relationships/impact/{assetId}": {
      get: {
        tags: ["Relationships"],
        summary: "Upstream/downstream impact analysis with affected applications",
        parameters: [
          { name: "assetId", in: "path", required: true, schema: { type: "string", format: "uuid" } },
          { name: "direction", in: "query", schema: { type: "string", enum: ["upstream", "downstream", "both"], default: "both" } },
          { name: "depth", in: "query", schema: { type: "integer", minimum: 1, maximum: 5, default: 3 } },
        ],
        responses: { "200": { description: "Impact analysis" } },
      },
    },
    "/documents": {
      get: { tags: ["Documentation"], summary: "List documents", parameters: listParameters, responses: { "200": listResponse("#/components/schemas/Document") } },
      post: { tags: ["Documentation"], summary: "Create a document (version 1)", responses: { "201": singleResponse("#/components/schemas/Document") } },
    },
    "/documents/{id}": {
      parameters: [idParameter],
      get: { tags: ["Documentation"], summary: "Document with version history and attachments", responses: { "200": singleResponse("#/components/schemas/Document") } },
      patch: { tags: ["Documentation"], summary: "Save a new document version", responses: { "200": singleResponse("#/components/schemas/Document") } },
      delete: { tags: ["Documentation"], summary: "Archive a document", responses: { "204": { description: "Archived" } } },
    },
    "/documents/{id}/attachments": {
      parameters: [idParameter],
      post: {
        tags: ["Documentation"],
        summary: "Upload an attachment (multipart/form-data, field 'file')",
        requestBody: { content: { "multipart/form-data": { schema: { type: "object", properties: { file: { type: "string", format: "binary" } } } } } },
        responses: { "201": { description: "Attachment stored" }, "422": validation },
      },
    },
    "/maintenance": {
      get: { tags: ["Maintenance"], summary: "List maintenance records", parameters: [...listParameters, { name: "upcoming", in: "query", schema: { type: "string", enum: ["true", "false"] } }], responses: { "200": listResponse("#/components/schemas/MaintenanceRecord") } },
      post: { tags: ["Maintenance"], summary: "Create a maintenance record", responses: { "201": singleResponse("#/components/schemas/MaintenanceRecord") } },
    },
    "/maintenance/{id}": {
      parameters: [idParameter],
      get: { tags: ["Maintenance"], summary: "Maintenance record detail", responses: { "200": singleResponse("#/components/schemas/MaintenanceRecord") } },
      patch: { tags: ["Maintenance"], summary: "Update a maintenance record", responses: { "200": singleResponse("#/components/schemas/MaintenanceRecord") } },
      delete: { tags: ["Maintenance"], summary: "Delete a maintenance record", responses: { "204": { description: "Deleted" } } },
    },
    "/integrations": {
      get: { tags: ["Discovery & Integrations"], summary: "List integrations (secrets are never returned)", responses: { "200": { description: "Integration list" } } },
      post: { tags: ["Discovery & Integrations"], summary: "Create an integration", responses: { "201": { description: "Integration created" } } },
    },
    "/integrations/{id}/test": { parameters: [idParameter], post: { tags: ["Discovery & Integrations"], summary: "Test endpoint connectivity and credentials", responses: { "200": { description: "Connection test result" } } } },
    "/integrations/{id}/inventory-summary": {
      parameters: [idParameter],
      get: { tags: ["Discovery & Integrations"], summary: "Integration configuration plus discovered inventory counts", responses: { "200": { description: "Inventory summary" }, "404": errorResponse } },
    },
    "/integrations/credentials": {
      get: { tags: ["Discovery & Integrations"], summary: "List credential references", responses: { "200": { description: "Credential list" } } },
      post: { tags: ["Discovery & Integrations"], summary: "Store an encrypted credential", responses: { "201": { description: "Credential stored" } } },
    },
    "/discovery/jobs": {
      get: { tags: ["Discovery & Integrations"], summary: "Discovery job history", parameters: listParameters, responses: { "200": listResponse("#/components/schemas/DiscoveryJob") } },
      post: {
        tags: ["Discovery & Integrations"],
        summary: "Queue a full, incremental or dry-run discovery job",
        responses: {
          "202": { description: "Job queued" },
          "409": errorResponse,
          "422": validation,
          "503": errorResponse,
        },
      },
    },
    "/discovery/jobs/{id}": { parameters: [idParameter], get: { tags: ["Discovery & Integrations"], summary: "Job detail with per-record results", responses: { "200": { description: "Job detail" } } } },
    "/discovery/jobs/{id}/cancel": {
      parameters: [idParameter],
      post: { tags: ["Discovery & Integrations"], summary: "Cancel a pending or running discovery job", responses: { "200": { description: "Cancellation requested" }, "409": errorResponse } },
    },
    "/discovery/providers": {
      get: { tags: ["Discovery & Integrations"], summary: "Registered discovery provider types", responses: { "200": { description: "Provider list" } } },
    },
    "/discovery/schedules": {
      get: { tags: ["Discovery & Integrations"], summary: "List discovery schedules", responses: { "200": { description: "Schedule list" } } },
      post: { tags: ["Discovery & Integrations"], summary: "Create a cron discovery schedule", responses: { "201": { description: "Schedule created" }, "422": validation, "503": errorResponse } },
    },
    "/discovery/schedules/{id}": {
      parameters: [idParameter],
      patch: { tags: ["Discovery & Integrations"], summary: "Update or enable/disable a discovery schedule", responses: { "200": { description: "Schedule updated" }, "422": validation, "503": errorResponse } },
      delete: { tags: ["Discovery & Integrations"], summary: "Delete a discovery schedule", responses: { "204": { description: "Deleted" } } },
    },
    "/import/templates/{type}": {
      get: {
        tags: ["Import / Export"],
        summary: "Download a CSV import template",
        parameters: [{ name: "type", in: "path", required: true, schema: { type: "string", enum: ["server", "storage", "network", "application", "ip"] } }],
        responses: { "200": { description: "CSV template", content: { "text/csv": { schema: { type: "string" } } } } },
      },
    },
    "/import/preview": {
      post: {
        tags: ["Import / Export"],
        summary: "Validate an uploaded CSV/XLSX file and return a preview",
        requestBody: {
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                properties: {
                  type: { type: "string", enum: ["server", "storage", "network", "application", "ip"] },
                  file: { type: "string", format: "binary" },
                },
              },
            },
          },
        },
        responses: { "201": { description: "Validation preview with row-level errors" } },
      },
    },
    "/import/{id}/commit": {
      parameters: [idParameter],
      post: {
        tags: ["Import / Export"],
        summary: "Commit a validated import transactionally",
        requestBody: { content: { "application/json": { schema: { type: "object", properties: { mode: { type: "string", enum: ["upsert", "skip"] } } } } } },
        responses: { "200": { description: "Import counts" }, "422": validation },
      },
    },
    "/import/jobs": { get: { tags: ["Import / Export"], summary: "Import history", responses: { "200": { description: "Import jobs" } } } },
    "/export/assets": {
      get: {
        tags: ["Import / Export"],
        summary: "Export filtered assets as CSV or XLSX",
        parameters: [{ name: "format", in: "query", schema: { type: "string", enum: ["csv", "xlsx"], default: "csv" } }],
        responses: { "200": { description: "File download" } },
      },
    },
    "/export/storage-systems": {
      get: {
        tags: ["Import / Export"],
        summary: "Export filtered storage systems as CSV or XLSX",
        parameters: [{ name: "format", in: "query", schema: { type: "string", enum: ["csv", "xlsx"], default: "csv" } }],
        responses: { "200": { description: "File download" } },
      },
    },
    "/export/network-devices": {
      get: {
        tags: ["Import / Export"],
        summary: "Export filtered network devices as CSV or XLSX",
        parameters: [{ name: "format", in: "query", schema: { type: "string", enum: ["csv", "xlsx"], default: "csv" } }],
        responses: { "200": { description: "File download" } },
      },
    },
    "/export/vlans": {
      get: {
        tags: ["Import / Export"],
        summary: "Export VLANs as CSV or XLSX",
        parameters: [{ name: "format", in: "query", schema: { type: "string", enum: ["csv", "xlsx"], default: "csv" } }],
        responses: { "200": { description: "File download" } },
      },
    },
    "/export/subnets": {
      get: {
        tags: ["Import / Export"],
        summary: "Export subnets as CSV or XLSX",
        parameters: [{ name: "format", in: "query", schema: { type: "string", enum: ["csv", "xlsx"], default: "csv" } }],
        responses: { "200": { description: "File download" } },
      },
    },
    "/export/ip-addresses": {
      get: {
        tags: ["Import / Export"],
        summary: "Export filtered IP addresses as CSV or XLSX",
        parameters: [{ name: "format", in: "query", schema: { type: "string", enum: ["csv", "xlsx"], default: "csv" } }],
        responses: { "200": { description: "File download" } },
      },
    },
    "/export/applications": {
      get: {
        tags: ["Import / Export"],
        summary: "Export filtered applications as CSV or XLSX",
        parameters: [{ name: "format", in: "query", schema: { type: "string", enum: ["csv", "xlsx"], default: "csv" } }],
        responses: { "200": { description: "File download" } },
      },
    },
    "/export/services": {
      get: {
        tags: ["Import / Export"],
        summary: "Export the service catalogue as CSV or XLSX",
        parameters: [{ name: "format", in: "query", schema: { type: "string", enum: ["csv", "xlsx"], default: "csv" } }],
        responses: { "200": { description: "File download" } },
      },
    },
    "/export/service-assignments": {
      get: {
        tags: ["Import / Export"],
        summary: "Export installed services as CSV or XLSX",
        parameters: [{ name: "format", in: "query", schema: { type: "string", enum: ["csv", "xlsx"], default: "csv" } }],
        responses: { "200": { description: "File download" } },
      },
    },
    "/export/ports": {
      get: {
        tags: ["Import / Export"],
        summary: "Export ports and firewall rules as CSV or XLSX",
        parameters: [{ name: "format", in: "query", schema: { type: "string", enum: ["csv", "xlsx"], default: "csv" } }],
        responses: { "200": { description: "File download" } },
      },
    },
    "/export/web-services": {
      get: {
        tags: ["Import / Export"],
        summary: "Export published web services as CSV or XLSX",
        parameters: [{ name: "format", in: "query", schema: { type: "string", enum: ["csv", "xlsx"], default: "csv" } }],
        responses: { "200": { description: "File download" } },
      },
    },
    "/export/vmware/hosts": {
      get: {
        tags: ["Import / Export"],
        summary: "Export ESXi hosts as CSV or XLSX",
        parameters: [{ name: "format", in: "query", schema: { type: "string", enum: ["csv", "xlsx"], default: "csv" } }],
        responses: { "200": { description: "File download" } },
      },
    },
    "/export/vmware/virtual-machines": {
      get: {
        tags: ["Import / Export"],
        summary: "Export filtered VMware virtual machines as CSV or XLSX",
        parameters: [{ name: "format", in: "query", schema: { type: "string", enum: ["csv", "xlsx"], default: "csv" } }],
        responses: { "200": { description: "File download" } },
      },
    },
    "/export/vmware/clusters": {
      get: {
        tags: ["Import / Export"],
        summary: "Export VMware clusters as CSV or XLSX",
        parameters: [{ name: "format", in: "query", schema: { type: "string", enum: ["csv", "xlsx"], default: "csv" } }],
        responses: { "200": { description: "File download" } },
      },
    },
    "/export/vmware/datacenters": {
      get: {
        tags: ["Import / Export"],
        summary: "Export VMware datacenters as CSV or XLSX",
        parameters: [{ name: "format", in: "query", schema: { type: "string", enum: ["csv", "xlsx"], default: "csv" } }],
        responses: { "200": { description: "File download" } },
      },
    },
    "/export/vmware/datastores": {
      get: {
        tags: ["Import / Export"],
        summary: "Export VMware datastores as CSV or XLSX",
        parameters: [{ name: "format", in: "query", schema: { type: "string", enum: ["csv", "xlsx"], default: "csv" } }],
        responses: { "200": { description: "File download" } },
      },
    },
    "/export/vmware/managers": {
      get: {
        tags: ["Import / Export"],
        summary: "Export vCenter endpoints as CSV or XLSX",
        parameters: [{ name: "format", in: "query", schema: { type: "string", enum: ["csv", "xlsx"], default: "csv" } }],
        responses: { "200": { description: "File download" } },
      },
    },
    "/reports": { get: { tags: ["Reports"], summary: "Available report definitions", responses: { "200": { description: "Report catalogue" } } } },
    "/reports/{key}": {
      get: { tags: ["Reports"], summary: "Run a report", parameters: [{ name: "key", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "Report rows" } } },
    },
    "/reports/{key}/export": {
      get: {
        tags: ["Reports"],
        summary: "Export a report as CSV or XLSX",
        parameters: [
          { name: "key", in: "path", required: true, schema: { type: "string" } },
          { name: "format", in: "query", schema: { type: "string", enum: ["csv", "xlsx"], default: "csv" } },
        ],
        responses: { "200": { description: "File download" } },
      },
    },
    "/users": {
      get: { tags: ["Administration"], summary: "List users", parameters: listParameters, responses: { "200": listResponse("#/components/schemas/User"), "403": forbidden } },
      post: { tags: ["Administration"], summary: "Create a user", responses: { "201": singleResponse("#/components/schemas/User") } },
    },
    "/users/{id}": {
      parameters: [idParameter],
      patch: { tags: ["Administration"], summary: "Update user details, roles or status", responses: { "200": singleResponse("#/components/schemas/User") } },
      delete: { tags: ["Administration"], summary: "Soft-delete a user", responses: { "204": { description: "Deleted" } } },
    },
    "/users/{id}/reset-password": { parameters: [idParameter], post: { tags: ["Administration"], summary: "Reset a user password and revoke sessions", responses: { "204": { description: "Password reset" } } } },
    "/users/{id}/mfa/reset": { parameters: [idParameter], post: { tags: ["Administration"], summary: "Reset a user's MFA secret and recovery codes", responses: { "204": { description: "MFA reset" } } } },
    "/roles": {
      get: { tags: ["Administration"], summary: "List roles with permissions", responses: { "200": { description: "Role list" } } },
      post: { tags: ["Administration"], summary: "Create a custom role", responses: { "201": singleResponse("#/components/schemas/Role") } },
    },
    "/roles/permissions": { get: { tags: ["Administration"], summary: "Permission catalogue", responses: { "200": { description: "Permission list" } } } },
    "/roles/{id}": {
      parameters: [idParameter],
      patch: { tags: ["Administration"], summary: "Update a custom role", responses: { "200": singleResponse("#/components/schemas/Role") } },
      delete: { tags: ["Administration"], summary: "Delete an unused custom role", responses: { "204": { description: "Deleted" } } },
    },
    "/audit-logs": {
      get: {
        tags: ["Administration"],
        summary: "Search the audit trail",
        parameters: [...listParameters, { name: "action", in: "query", schema: { type: "string" } }, { name: "entityType", in: "query", schema: { type: "string" } }, { name: "from", in: "query", schema: { type: "string", format: "date-time" } }, { name: "to", in: "query", schema: { type: "string", format: "date-time" } }],
        responses: { "200": { description: "Audit entries" }, "403": forbidden },
      },
    },
    "/data-quality/summary": {
      get: { tags: ["Data quality"], summary: "Counts for every data quality check", responses: { "200": { description: "Data quality summary" } } },
    },
    "/data-quality/issues/{key}": {
      parameters: [{ name: "key", in: "path", required: true, schema: { type: "string" } }],
      get: {
        tags: ["Data quality"],
        summary: "Assets affected by a data quality check",
        parameters: [...listParameters],
        responses: { "200": listResponse("#/components/schemas/Asset"), "422": validation },
      },
    },
    "/data-quality/duplicates": {
      get: {
        tags: ["Data quality"],
        summary: "Groups of assets sharing a serial number or asset tag",
        parameters: [...listParameters],
        responses: { "200": { description: "Duplicate groups" } },
      },
    },
    "/settings": {
      get: { tags: ["Administration"], summary: "System settings with defaults", responses: { "200": { description: "Setting list" } } },
    },
    "/settings/{key}": {
      parameters: [{ name: "key", in: "path", required: true, schema: { type: "string" } }],
      patch: { tags: ["Administration"], summary: "Update a system setting", responses: { "200": { description: "Updated setting" }, "422": validation } },
    },
    "/notifications": { get: { tags: ["Administration"], summary: "Current user notifications", responses: { "200": { description: "Notification list" } } } },
  },
};

export const openApiJson = openApiDocument;
