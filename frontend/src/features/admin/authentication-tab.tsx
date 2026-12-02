import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Save, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { SectionCard } from "@/components/shared/common";
import { Button, Field, Input, Switch, Textarea } from "@/components/ui/primitives";
import { NativeSelect } from "@/components/ui/select";

interface RoleRef {
  id: string;
  name: string;
  slug: string;
}

interface GroupMapping {
  groupDn: string;
  roleId: string;
  role?: RoleRef;
}

interface DirectoryConfig {
  enabled: boolean;
  url: string;
  baseDn: string;
  bindDn: string;
  bindPasswordConfigured: boolean;
  userFilter: string;
  startTls: boolean;
  tlsRejectUnauthorized: boolean;
  caCertificate: string | null;
  jitProvision: boolean;
  defaultRoleId: string | null;
  defaultRole: RoleRef | null;
  groupMappings: GroupMapping[];
  updatedAt: string | null;
}

interface DirectoryResponse {
  config: DirectoryConfig;
  roles: RoleRef[];
}

export function AuthenticationTab({ canManage }: { canManage: boolean }) {
  const directory = useQuery({
    queryKey: ["directory-config"],
    queryFn: () => api.get<{ data: DirectoryResponse }>("/directory/config"),
  });

  if (directory.isLoading) {
    return <SectionCard title="Active Directory authentication"><p className="py-6 text-center text-xs text-slate-500">Loading directory configuration…</p></SectionCard>;
  }
  if (!directory.data) {
    return <SectionCard title="Active Directory authentication"><p className="py-6 text-center text-xs text-red-600">Unable to load directory configuration.</p></SectionCard>;
  }

  return (
    <DirectoryForm
      key={directory.data.data.config.updatedAt ?? "new"}
      data={directory.data.data}
      canManage={canManage}
    />
  );
}

function DirectoryForm({ data, canManage }: { data: DirectoryResponse; canManage: boolean }) {
  const queryClient = useQueryClient();
  const [enabled, setEnabled] = useState(data.config.enabled);
  const [url, setUrl] = useState(data.config.url);
  const [baseDn, setBaseDn] = useState(data.config.baseDn);
  const [bindDn, setBindDn] = useState(data.config.bindDn);
  const [bindPassword, setBindPassword] = useState("");
  const [userFilter, setUserFilter] = useState(data.config.userFilter);
  const [startTls, setStartTls] = useState(data.config.startTls);
  const [tlsRejectUnauthorized, setTlsRejectUnauthorized] = useState(data.config.tlsRejectUnauthorized);
  const [caCertificate, setCaCertificate] = useState(data.config.caCertificate ?? "");
  const [jitProvision, setJitProvision] = useState(data.config.jitProvision);
  const [defaultRoleId, setDefaultRoleId] = useState(data.config.defaultRoleId ?? "");
  const [groupMappings, setGroupMappings] = useState<GroupMapping[]>(data.config.groupMappings);
  const [testLogin, setTestLogin] = useState("");
  const [testPassword, setTestPassword] = useState("");
  const [testResult, setTestResult] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: () =>
      api.patch("/directory/config", {
        enabled,
        url,
        baseDn,
        bindDn,
        ...(bindPassword ? { bindPassword } : {}),
        userFilter,
        startTls,
        tlsRejectUnauthorized,
        caCertificate: caCertificate.trim() ? caCertificate : null,
        jitProvision,
        defaultRoleId: defaultRoleId || null,
        groupMappings: groupMappings
          .filter((mapping) => mapping.groupDn.trim() && mapping.roleId)
          .map((mapping) => ({ groupDn: mapping.groupDn.trim(), roleId: mapping.roleId })),
      }),
    onSuccess: async () => {
      toast.success("Directory authentication settings saved");
      setBindPassword("");
      await queryClient.invalidateQueries({ queryKey: ["directory-config"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const test = useMutation({
    mutationFn: () =>
      api.post<{ data: Record<string, unknown> }>("/directory/test", {
        login: testLogin || undefined,
        password: testPassword || undefined,
      }),
    onSuccess: (response) => {
      setTestResult(JSON.stringify(response.data, null, 2));
      toast.success("Directory test succeeded");
    },
    onError: (error: Error) => {
      setTestResult(error.message);
      toast.error(error.message);
    },
  });

  return (
    <div className="space-y-4">
      <SectionCard
        title="Active Directory authentication"
        description="Authenticate domain users over LDAPS and provision them on first sign-in."
        actions={
          <span className={`flex items-center gap-1 text-[11px] font-medium ${enabled ? "text-emerald-600" : "text-slate-400"}`}>
            <ShieldCheck className="h-3.5 w-3.5" /> {enabled ? "Enabled" : "Disabled"}
          </span>
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap gap-6 rounded-lg border border-slate-200 px-3 py-2.5">
            <SwitchRow label="Enable Active Directory login" checked={enabled} onCheckedChange={setEnabled} disabled={!canManage} />
            <SwitchRow label="Create users on first login (JIT)" checked={jitProvision} onCheckedChange={setJitProvision} disabled={!canManage} />
            <SwitchRow label="Use StartTLS" checked={startTls} onCheckedChange={setStartTls} disabled={!canManage} />
            <SwitchRow label="Validate TLS certificate" checked={tlsRejectUnauthorized} onCheckedChange={setTlsRejectUnauthorized} disabled={!canManage} />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="LDAP server URL" hint="Example: ldaps://dc01.corp.local:636">
              <Input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="ldaps://dc01.corp.local:636" disabled={!canManage} />
            </Field>
            <Field label="Base DN">
              <Input value={baseDn} onChange={(event) => setBaseDn(event.target.value)} placeholder="DC=corp,DC=local" disabled={!canManage} />
            </Field>
            <Field label="Bind DN" hint="Read-only service account used to search the directory">
              <Input value={bindDn} onChange={(event) => setBindDn(event.target.value)} placeholder="CN=svc-cmdb,OU=Service Accounts,DC=corp,DC=local" disabled={!canManage} />
            </Field>
            <Field label="Bind password" hint={data.config.bindPasswordConfigured ? "Stored. Leave blank to keep the current password." : "Not configured"}>
              <Input type="password" value={bindPassword} onChange={(event) => setBindPassword(event.target.value)} placeholder="••••••••" autoComplete="new-password" disabled={!canManage} />
            </Field>
            <Field label="User search filter" className="sm:col-span-2" hint="Use {{login}} for the submitted username. Example: (&(objectClass=user)(sAMAccountName={{login}}))">
              <Input value={userFilter} onChange={(event) => setUserFilter(event.target.value)} disabled={!canManage} />
            </Field>
            <Field label="Default role for new AD users" hint="Mapped groups override this role.">
              <NativeSelect value={defaultRoleId} onChange={(event) => setDefaultRoleId(event.target.value)} disabled={!canManage}>
                <option value="">Viewer (fallback)</option>
                {data.roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="CA certificate" hint="Optional PEM for a private LDAPS certificate" className="sm:col-span-2">
              <Textarea value={caCertificate} onChange={(event) => setCaCertificate(event.target.value)} rows={3} placeholder="-----BEGIN CERTIFICATE-----" disabled={!canManage} />
            </Field>
          </div>
        </div>
      </SectionCard>

      <SectionCard title="AD group → role mappings" description="Users whose memberOf includes these group DNs receive the mapped local role.">
        <div className="space-y-2">
          {groupMappings.map((mapping, index) => (
            <div key={`${mapping.groupDn}-${index}`} className="flex flex-col gap-2 sm:flex-row">
              <Input
                value={mapping.groupDn}
                onChange={(event) => setGroupMappings((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, groupDn: event.target.value } : entry))}
                placeholder="CN=CMDB-Admins,OU=Groups,DC=corp,DC=local"
                disabled={!canManage}
              />
              <NativeSelect
                value={mapping.roleId}
                onChange={(event) => setGroupMappings((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, roleId: event.target.value } : entry))}
                disabled={!canManage}
                className="sm:w-56"
              >
                <option value="" disabled>Select role</option>
                {data.roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
              </NativeSelect>
              {canManage ? (
                <Button variant="ghost" size="icon-sm" aria-label="Remove mapping" onClick={() => setGroupMappings((current) => current.filter((_, entryIndex) => entryIndex !== index))}>
                  <Trash2 className="h-3.5 w-3.5 text-slate-400" />
                </Button>
              ) : null}
            </div>
          ))}
          {canManage ? (
            <Button variant="outline" size="sm" onClick={() => setGroupMappings((current) => [...current, { groupDn: "", roleId: "" }])}>
              <Plus className="h-3.5 w-3.5" /> Add mapping
            </Button>
          ) : null}
        </div>
      </SectionCard>

      <SectionCard title="Test directory" description="Optionally verify a real user bind in addition to the service account.">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Test username"><Input value={testLogin} onChange={(event) => setTestLogin(event.target.value)} placeholder="user@corp.local" /></Field>
          <Field label="Test password"><Input type="password" value={testPassword} onChange={(event) => setTestPassword(event.target.value)} autoComplete="new-password" /></Field>
        </div>
        {testResult ? <pre className="mt-3 max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-950 p-3 text-[11px] text-slate-200">{testResult}</pre> : null}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="outline" size="sm" loading={test.isPending} onClick={() => test.mutate()}>Test connection</Button>
          {canManage ? (
            <Button variant="primary" size="sm" loading={save.isPending} onClick={() => save.mutate()}>
              <Save className="h-3.5 w-3.5" /> Save authentication settings
            </Button>
          ) : null}
        </div>
      </SectionCard>
    </div>
  );
}

function SwitchRow({ label, checked, onCheckedChange, disabled }: { label: string; checked: boolean; onCheckedChange: (value: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex items-center gap-2 text-xs text-slate-600">
      <Switch checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} />
      {label}
    </label>
  );
}
