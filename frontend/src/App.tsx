import { lazy, Suspense, useEffect } from "react";
import { Navigate, Outlet, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@/lib/auth";
import { AppShell } from "@/components/shared/app-shell";
import { LoginPage } from "@/pages/login";
import { ChangePasswordPage } from "@/pages/change-password";
import { Button } from "@/components/ui/primitives";

const DashboardPage = lazy(() => import("@/pages/dashboard").then((module) => ({ default: module.DashboardPage })));
const InfrastructurePage = lazy(() => import("@/pages/infrastructure").then((module) => ({ default: module.InfrastructurePage })));
const AssetsPage = lazy(() => import("@/pages/assets").then((module) => ({ default: module.AssetsPage })));
const AssetDetailPage = lazy(() => import("@/pages/asset-detail").then((module) => ({ default: module.AssetDetailPage })));
const ApplicationsPage = lazy(() => import("@/pages/applications").then((module) => ({ default: module.ApplicationsPage })));
const ApplicationDetailPage = lazy(() => import("@/pages/application-detail").then((module) => ({ default: module.ApplicationDetailPage })));
const StoragePage = lazy(() => import("@/pages/storage").then((module) => ({ default: module.StoragePage })));
const StorageDetailPage = lazy(() => import("@/pages/storage-detail").then((module) => ({ default: module.StorageDetailPage })));
const NetworkPage = lazy(() => import("@/pages/network").then((module) => ({ default: module.NetworkPage })));
const VmwarePage = lazy(() => import("@/pages/vmware").then((module) => ({ default: module.VmwarePage })));
const KubernetesPage = lazy(() => import("@/pages/kubernetes").then((module) => ({ default: module.KubernetesPage })));
const ServicesPage = lazy(() => import("@/pages/services").then((module) => ({ default: module.ServicesPage })));
const RelationshipsPage = lazy(() => import("@/pages/relationships").then((module) => ({ default: module.RelationshipsPage })));
const DiscoveryPage = lazy(() => import("@/pages/discovery").then((module) => ({ default: module.DiscoveryPage })));
const DocumentationPage = lazy(() => import("@/pages/documentation").then((module) => ({ default: module.DocumentationPage })));
const DocumentDetailPage = lazy(() => import("@/pages/document-detail").then((module) => ({ default: module.DocumentDetailPage })));
const MaintenancePage = lazy(() => import("@/pages/maintenance").then((module) => ({ default: module.MaintenancePage })));
const ReportsPage = lazy(() => import("@/pages/reports").then((module) => ({ default: module.ReportsPage })));
const DataQualityPage = lazy(() => import("@/pages/data-quality").then((module) => ({ default: module.DataQualityPage })));
const AdministrationPage = lazy(() => import("@/pages/administration").then((module) => ({ default: module.AdministrationPage })));
const ProfilePage = lazy(() => import("@/pages/profile").then((module) => ({ default: module.ProfilePage })));

function FullPageLoader() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-slate-50">
      <img src="/logo.png" alt="" className="h-10 w-10 shrink-0" />
      <p className="text-sm text-slate-500">Loading Infra Inventory System…</p>
    </div>
  );
}

function PageLoader() {
  return (
    <div className="flex items-center justify-center py-24 text-sm text-slate-500">
      <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-slate-600" />
      Loading…
    </div>
  );
}

function RequireAuth() {
  const { status, user } = useAuth();
  const location = useLocation();

  if (status === "loading") return <FullPageLoader />;
  if (status === "anonymous" || !user) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }
  if (user.mustChangePassword && location.pathname !== "/change-password") {
    return <Navigate to="/change-password" replace />;
  }
  return <Outlet />;
}

function NotFoundPage() {
  const navigate = useNavigate();
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-24 text-center">
      <p className="text-5xl font-semibold text-slate-300">404</p>
      <h1 className="text-lg font-semibold text-slate-900">Page not found</h1>
      <p className="max-w-sm text-sm text-slate-500">The page you requested does not exist or you no longer have access to it.</p>
      <Button variant="primary" size="sm" onClick={() => navigate("/dashboard")}>
        Back to dashboard
      </Button>
    </div>
  );
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [pathname]);
  return null;
}

export function App() {
  return (
    <>
      <ScrollToTop />
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/change-password" element={<ChangePasswordPage />} />

          <Route element={<RequireAuth />}>
            <Route element={<AppShell />}>
              <Route index element={<Navigate to="/dashboard" replace />} />
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/infrastructure" element={<InfrastructurePage />} />
              <Route path="/assets" element={<AssetsPage />} />
              <Route path="/servers" element={<AssetsPage category="physical_server" />} />
              <Route path="/virtual-machines" element={<AssetsPage category="virtual_machine" />} />
              <Route path="/assets/:id" element={<AssetDetailPage />} />
              <Route path="/applications" element={<ApplicationsPage />} />
              <Route path="/applications/:id" element={<ApplicationDetailPage />} />
              <Route path="/storage" element={<StoragePage />} />
              <Route path="/storage/:id" element={<StorageDetailPage />} />
              <Route path="/network" element={<NetworkPage />} />
              <Route path="/vmware" element={<VmwarePage />} />
              <Route path="/kubernetes" element={<KubernetesPage />} />
              <Route path="/services" element={<ServicesPage />} />
              <Route path="/relationships" element={<RelationshipsPage />} />
              <Route path="/discovery" element={<DiscoveryPage />} />
              <Route path="/documentation" element={<DocumentationPage />} />
              <Route path="/documentation/:id" element={<DocumentDetailPage />} />
              <Route path="/maintenance" element={<MaintenancePage />} />
              <Route path="/data-quality" element={<DataQualityPage />} />
              <Route path="/reports" element={<ReportsPage />} />
              <Route path="/administration" element={<AdministrationPage />} />
              <Route path="/profile" element={<ProfilePage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </Suspense>
    </>
  );
}
