import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { humanize } from "@/lib/utils";
import { formToPayload } from "@/lib/forms";
import { Button, Field, Input } from "@/components/ui/primitives";
import { ConfirmDialog, Modal } from "@/components/ui/dialog";
import { StatusBadge } from "@/components/shared/common";

interface RoleRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  isSystem: boolean;
  permissions: string[];
  userCount: number;
}

interface PermissionRow {
  key: string;
  module: string;
  action: string;
  description: string | null;
}

export function RolesTab({ canManage }: { canManage: boolean }) {
  const queryClient = useQueryClient();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<RoleRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RoleRow | null>(null);
  const [error, setError] = useState<string | null>(null);

  const roles = useQuery({ queryKey: ["admin-roles"], queryFn: () => api.get<{ data: RoleRow[] }>("/roles") });
  const permissions = useQuery({
    queryKey: ["admin-permissions"],
    queryFn: () => api.get<{ data: PermissionRow[] }>("/roles/permissions"),
  });

  const grouped = useMemo(() => {
    const map = new Map<string, PermissionRow[]>();
    for (const permission of permissions.data?.data ?? []) {
      const bucket = map.get(permission.module) ?? [];
      bucket.push(permission);
      map.set(permission.module, bucket);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [permissions.data]);

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    const form = event.currentTarget;
    const payload = formToPayload(form);
    payload.permissionKeys = Array.from(form.querySelectorAll<HTMLInputElement>('input[name="permissionKeys"]:checked')).map((input) => input.value);
    try {
      if (editing) await api.patch(`/roles/${editing.id}`, payload);
      else await api.post("/roles", payload);
      toast.success(editing ? "Role updated" : "Role created");
      await queryClient.invalidateQueries({ queryKey: ["admin-roles"] });
      setFormOpen(false);
      setEditing(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to save the role");
    }
  };

  const deleteRole = useMutation({
    mutationFn: (id: string) => api.delete(`/roles/${id}`),
    onSuccess: async () => {
      toast.success("Role deleted");
      setDeleteTarget(null);
      await queryClient.invalidateQueries({ queryKey: ["admin-roles"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <p className="text-xs text-slate-500">
          {roles.data?.data.length ?? 0} roles · permissions are enforced by the API middleware on every request.
        </p>
        {canManage ? (
          <Button variant="primary" size="sm" onClick={() => { setEditing(null); setFormOpen(true); }}>
            <Plus className="h-3.5 w-3.5" /> New role
          </Button>
        ) : null}
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {(roles.data?.data ?? []).map((role) => (
          <div key={role.id} className="surface p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                  {role.name}
                  {role.isSystem ? <ShieldCheck className="h-3.5 w-3.5 text-brand-500" /> : null}
                </p>
                <p className="text-[11px] text-slate-500">{role.description}</p>
              </div>
              <StatusBadge status={role.isSystem ? "active" : "reserved"} label={role.isSystem ? "System" : "Custom"} />
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              {role.permissions.length === 0 ? <span className="text-[11px] text-slate-400">No permissions</span> : null}
              {role.permissions.slice(0, 10).map((permission) => (
                <span key={permission} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">{permission}</span>
              ))}
              {role.permissions.length > 10 ? <span className="text-[10px] text-slate-400">+{role.permissions.length - 10} more</span> : null}
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2 text-[11px] text-slate-400">
              <span>{role.userCount} user(s)</span>
              {canManage && !role.isSystem ? (
                <div className="flex gap-1">
                  <Button variant="ghost" size="xs" onClick={() => { setEditing(role); setFormOpen(true); }}>Edit</Button>
                  <Button variant="ghost" size="icon-sm" onClick={() => setDeleteTarget(role)} aria-label="Delete role">
                    <Trash2 className="h-3 w-3 text-slate-400" />
                  </Button>
                </div>
              ) : (
                <span>System roles are immutable</span>
              )}
            </div>
          </div>
        ))}
      </div>

      <Modal
        open={formOpen}
        onOpenChange={(open) => { setFormOpen(open); if (!open) { setEditing(null); setError(null); } }}
        title={editing ? `Edit ${editing.name}` : "New role"}
        description="Select the permissions granted to this role."
        size="lg"
        footer={<><Button variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button><Button variant="primary" type="submit" form="role-form">{editing ? "Save changes" : "Create role"}</Button></>}
      >
        <form id="role-form" onSubmit={(event) => void save(event)} className="space-y-3">
          {error ? <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Role name" required><Input name="name" required defaultValue={editing?.name ?? ""} /></Field>
            <Field label="Description"><Input name="description" defaultValue={editing?.description ?? ""} /></Field>
          </div>
          <div className="max-h-72 space-y-3 overflow-y-auto rounded-lg border border-slate-200 p-3">
            {grouped.map(([module, modulePermissions]) => (
              <div key={module}>
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">{humanize(module)}</p>
                <div className="grid gap-1 sm:grid-cols-2">
                  {modulePermissions.map((permission) => (
                    <label key={permission.key} className="flex items-center gap-2 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        name="permissionKeys"
                        value={permission.key}
                        defaultChecked={editing?.permissions.includes(permission.key) ?? false}
                        className="h-3.5 w-3.5 rounded border-slate-300"
                      />
                      <span className="font-mono text-[11px]">{permission.key}</span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete this role?"
        description={deleteTarget ? `${deleteTarget.name} will be deleted. Roles assigned to users cannot be removed.` : ""}
        confirmLabel="Delete role"
        destructive
        loading={deleteRole.isPending}
        onConfirm={() => deleteTarget && deleteRole.mutate(deleteTarget.id)}
      />
    </div>
  );
}
