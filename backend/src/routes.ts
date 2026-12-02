import { Router } from "express";
import { requirePasswordChanged } from "./middleware/auth";
import { authRouter } from "./modules/auth/auth.routes";
import { usersRouter } from "./modules/users/users.routes";
import { rolesRouter } from "./modules/roles/roles.routes";
import { referenceRouter } from "./modules/reference/reference.routes";
import { assetsRouter } from "./modules/assets/assets.routes";
import { dashboardRouter } from "./modules/dashboard/dashboard.routes";
import { searchRouter } from "./modules/search/search.routes";
import { applicationsRouter } from "./modules/applications/applications.routes";
import { storageRouter } from "./modules/storage/storage.routes";
import { networkRouter } from "./modules/network/network.routes";
import { servicesRouter } from "./modules/services/services.routes";
import { portsRouter, webServicesRouter } from "./modules/services/ports.routes";
import { relationshipsRouter } from "./modules/relationships/relationships.routes";
import { documentsRouter } from "./modules/documents/documents.routes";
import { maintenanceRouter } from "./modules/maintenance/maintenance.routes";
import { reportsRouter } from "./modules/reports/reports.routes";
import { adminRouter } from "./modules/admin/admin.routes";
import { integrationsRouter } from "./modules/integrations/integrations.routes";
import { discoveryRouter } from "./modules/discovery/discovery.routes";
import { importExportRouter } from "./modules/importexport/import.routes";
import { vmwareRouter } from "./modules/vmware/vmware.routes";
import { kubernetesRouter } from "./modules/kubernetes/kubernetes.routes";
import { directoryRouter } from "./modules/directory/directory.routes";

/** Authenticated API surface. Auth routes are mounted separately in app.ts. */
export const protectedRouter = Router();

protectedRouter.use(requirePasswordChanged);

protectedRouter.use("/users", usersRouter);
protectedRouter.use("/roles", rolesRouter);
protectedRouter.use("/reference", referenceRouter);
protectedRouter.use("/assets", assetsRouter);
protectedRouter.use("/dashboard", dashboardRouter);
protectedRouter.use("/search", searchRouter);
protectedRouter.use("/applications", applicationsRouter);
protectedRouter.use("/storage", storageRouter);
protectedRouter.use("/vmware", vmwareRouter);
protectedRouter.use("/kubernetes", kubernetesRouter);
protectedRouter.use("/network", networkRouter);
protectedRouter.use("/services", servicesRouter);
protectedRouter.use("/ports", portsRouter);
protectedRouter.use("/web-services", webServicesRouter);
protectedRouter.use("/relationships", relationshipsRouter);
protectedRouter.use("/documents", documentsRouter);
protectedRouter.use("/maintenance", maintenanceRouter);
protectedRouter.use("/reports", reportsRouter);
protectedRouter.use("/", adminRouter);
protectedRouter.use("/integrations", integrationsRouter);
protectedRouter.use("/directory", directoryRouter);
protectedRouter.use("/discovery", discoveryRouter);
protectedRouter.use("/", importExportRouter);

export { authRouter };
