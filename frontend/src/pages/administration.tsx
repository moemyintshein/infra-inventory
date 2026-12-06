import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FileUp, KeyRound, ListChecks, ListPlus, ScrollText, Settings2, ShieldCheck, SlidersHorizontal, Tags, Trash2, Users } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { PageHeader } from "@/components/shared/common";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlays";
import { UsersTab } from "@/features/admin/users-tab";
import { RolesTab } from "@/features/admin/roles-tab";
import { ReferenceTab } from "@/features/admin/reference-tab";
import { TagsTab } from "@/features/admin/tags-tab";
import { CustomFieldsTab } from "@/features/admin/custom-fields-tab";
import { SettingsTab } from "@/features/admin/settings-tab";
import { RetentionTab } from "@/features/admin/retention-tab";
import { AuthenticationTab } from "@/features/admin/authentication-tab";
import { AuditTab } from "@/features/admin/audit-tab";
import { ImportTab } from "@/features/admin/import-tab";
import { EmptyState } from "@/components/shared/states";

export function AdministrationPage() {
  const { hasPermission } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const initial = searchParams.get("tab") ?? "users";
  const [tab, setTab] = useState(initial);

  const can = {
    users: hasPermission("user:manage"),
    roles: hasPermission("role:manage"),
    reference: hasPermission("setting:manage"),
    tags: hasPermission("setting:manage"),
    customFields: hasPermission("setting:manage"),
    authentication: hasPermission("setting:manage"),
    settings: hasPermission("setting:manage"),
    retention: hasPermission("setting:manage"),
    audit: hasPermission("audit:read"),
    import: hasPermission("import:run"),
  };

  const available = Object.entries(can).filter(([, allowed]) => allowed).map(([key]) => key);
  const activeTab = can[tab as keyof typeof can] ? tab : available[0] ?? "users";

  const onTabChange = (value: string) => {
    setTab(value);
    searchParams.set("tab", value);
    setSearchParams(searchParams, { replace: true });
  };

  if (available.length === 0) {
    return (
      <div>
        <PageHeader title="Administration" description="System configuration and access management." />
        <EmptyState title="No administrative access" description="Your role does not include administrative permissions." icon={KeyRound} />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Administration"
        description="Users, roles, reference data, system settings, audit trail and inventory import."
        breadcrumbs={[{ label: "System" }, { label: "Administration" }]}
        meta={
          <>
            <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">RBAC enforced</span>
            <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">Audited</span>
          </>
        }
      />

      <Tabs value={activeTab} onValueChange={onTabChange}>
        <TabsList>
          {can.users ? <TabsTrigger value="users"><Users className="h-3.5 w-3.5" /> Users</TabsTrigger> : null}
          {can.roles ? <TabsTrigger value="roles"><KeyRound className="h-3.5 w-3.5" /> Roles</TabsTrigger> : null}
          {can.reference ? <TabsTrigger value="reference"><ListChecks className="h-3.5 w-3.5" /> Reference data</TabsTrigger> : null}
          {can.tags ? <TabsTrigger value="tags"><Tags className="h-3.5 w-3.5" /> Tags</TabsTrigger> : null}
          {can.customFields ? <TabsTrigger value="customFields"><ListPlus className="h-3.5 w-3.5" /> Custom fields</TabsTrigger> : null}
          {can.authentication ? <TabsTrigger value="authentication"><ShieldCheck className="h-3.5 w-3.5" /> Authentication</TabsTrigger> : null}
          {can.settings ? <TabsTrigger value="settings"><SlidersHorizontal className="h-3.5 w-3.5" /> Settings</TabsTrigger> : null}
          {can.retention ? <TabsTrigger value="retention"><Trash2 className="h-3.5 w-3.5" /> Retention</TabsTrigger> : null}
          {can.audit ? <TabsTrigger value="audit"><ScrollText className="h-3.5 w-3.5" /> Audit log</TabsTrigger> : null}
          {can.import ? <TabsTrigger value="import"><FileUp className="h-3.5 w-3.5" /> Import</TabsTrigger> : null}
        </TabsList>

        {can.users ? <TabsContent value="users"><UsersTab canManage={can.users} /></TabsContent> : null}
        {can.roles ? <TabsContent value="roles"><RolesTab canManage={can.roles} /></TabsContent> : null}
        {can.reference ? <TabsContent value="reference"><ReferenceTab canManage={can.reference} /></TabsContent> : null}
        {can.tags ? <TabsContent value="tags"><TagsTab canManage={can.tags} /></TabsContent> : null}
        {can.customFields ? <TabsContent value="customFields"><CustomFieldsTab canManage={can.customFields} /></TabsContent> : null}
        {can.authentication ? <TabsContent value="authentication"><AuthenticationTab canManage={can.authentication} /></TabsContent> : null}
        {can.settings ? <TabsContent value="settings"><SettingsTab canManage={can.settings} /></TabsContent> : null}
        {can.retention ? <TabsContent value="retention"><RetentionTab /></TabsContent> : null}
        {can.audit ? <TabsContent value="audit"><AuditTab /></TabsContent> : null}
        {can.import ? <TabsContent value="import"><ImportTab /></TabsContent> : null}
      </Tabs>

      <p className="mt-4 flex items-center gap-1.5 text-[11px] text-slate-400">
        <Settings2 className="h-3 w-3" /> Changes to access control and configuration are recorded in the audit log.
      </p>
    </div>
  );
}
