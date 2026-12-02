import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Plus, ShieldCheck, ShieldOff, Trash2, UserCog } from "lucide-react";
import { toast } from "sonner";
import { api, type ListResponse } from "@/lib/api";
import { formatDate, humanize, relativeTime } from "@/lib/utils";
import { formToPayload } from "@/lib/forms";
import { DataTable, TableFooter, type Column } from "@/components/shared/table";
import { FilterBar, SearchInput, StatusBadge } from "@/components/shared/common";
import { Button, Field, Input } from "@/components/ui/primitives";
import { ConfirmDialog, Modal } from "@/components/ui/dialog";
import { FilterSelect } from "@/components/ui/select";

interface UserRow {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  isActive: boolean;
  mustChangePassword: boolean;
  authSource: "local" | "ad";
  otpEnabled: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  roles: Array<{ id: string; name: string; slug: string }>;
}

interface RoleRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  isSystem: boolean;
  permissions: string[];
  userCount: number;
}

export function UsersTab({ canManage }: { canManage: boolean }) {
  const queryClient = useQueryClient();
  const [q, setQ] = useState("");
  const [activeFilter, setActiveFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [resetTarget, setResetTarget] = useState<UserRow | null>(null);
  const [mfaTarget, setMfaTarget] = useState<UserRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UserRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState("");

  const users = useQuery({
    queryKey: ["admin-users", q, activeFilter, page],
    queryFn: () =>
      api.get<ListResponse<UserRow>>("/users", {
        page,
        pageSize: 25,
        q: q || undefined,
        isActive: activeFilter === "all" ? undefined : activeFilter,
      }),
  });

  const roles = useQuery({
    queryKey: ["admin-roles"],
    queryFn: () => api.get<{ data: RoleRow[] }>("/roles"),
    enabled: canManage,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["admin-users"] });

  const save = async (event: React.FormEvent<HTMLFormElement>, user: UserRow | null) => {
    event.preventDefault();
    setError(null);
    const form = event.currentTarget;
    const payload = formToPayload(form);
    const roleIds = Array.from(form.querySelectorAll<HTMLInputElement>('input[name="roleIds"]:checked')).map((input) => input.value);
    if (roleIds.length === 0) {
      setError("Assign at least one role");
      return;
    }
    payload.roleIds = roleIds;
    payload.isActive = (form.elements.namedItem("isActive") as HTMLInputElement | null)?.checked ?? true;
    payload.mustChangePassword = (form.elements.namedItem("mustChangePassword") as HTMLInputElement | null)?.checked ?? true;
    try {
      if (user) await api.patch(`/users/${user.id}`, payload);
      else await api.post("/users", payload);
      toast.success(user ? "User updated" : "User created");
      await invalidate();
      setFormOpen(false);
      setEditing(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to save the user");
    }
  };

  const resetPassword = useMutation({
    mutationFn: () => api.post(`/users/${resetTarget!.id}/reset-password`, { newPassword, mustChangePassword: true }),
    onSuccess: async () => {
      toast.success("Password reset. Existing sessions were revoked.");
      setResetTarget(null);
      setNewPassword("");
      await invalidate();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const deleteUser = useMutation({
    mutationFn: (id: string) => api.delete(`/users/${id}`),
    onSuccess: async () => {
      toast.success("User deleted");
      setDeleteTarget(null);
      await invalidate();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const resetMfa = useMutation({
    mutationFn: (id: string) => api.post(`/users/${id}/mfa/reset`),
    onSuccess: async () => {
      toast.success("Two-factor authentication reset");
      setMfaTarget(null);
      await invalidate();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const toggleActive = async (user: UserRow) => {
    try {
      await api.patch(`/users/${user.id}`, { isActive: !user.isActive });
      toast.success(user.isActive ? "User deactivated" : "User activated");
      await invalidate();
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  const columns: Array<Column<UserRow>> = [
    {
      key: "name",
      header: "User",
      render: (user) => (
        <div>
          <p className="font-medium text-slate-900">{user.firstName} {user.lastName}</p>
          <p className="text-[11px] text-slate-400">{user.email}</p>
        </div>
      ),
    },
    {
      key: "roles",
      header: "Roles",
      render: (user) => (
        <div className="flex flex-wrap gap-1">
          {user.roles.map((role) => (
            <span key={role.id} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">{role.name}</span>
          ))}
        </div>
      ),
    },
    { key: "status", header: "Status", render: (user) => <StatusBadge status={user.isActive ? "active" : "inactive"} /> },
    {
      key: "auth",
      header: "Source",
      render: (user) => (
        <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${user.authSource === "ad" ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-600"}`}>
          {user.authSource === "ad" ? "Active Directory" : "Local"}
        </span>
      ),
    },
    {
      key: "mfa",
      header: "MFA",
      render: (user) => user.otpEnabled ? (
        <span className="flex items-center gap-1 text-[11px] text-emerald-600"><ShieldCheck className="h-3 w-3" /> Enabled</span>
      ) : (
        <span className="text-[11px] text-slate-400">—</span>
      ),
    },
    { key: "lastLoginAt", header: "Last sign-in", render: (user) => <span className="text-xs text-slate-500">{user.lastLoginAt ? relativeTime(user.lastLoginAt) : "Never"}</span> },
    { key: "createdAt", header: "Created", render: (user) => <span className="text-xs text-slate-500">{formatDate(user.createdAt)}</span> },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (user) =>
        canManage ? (
          <div className="flex justify-end gap-1">
            <Button variant="ghost" size="xs" onClick={() => toggleActive(user)}>{user.isActive ? "Disable" : "Enable"}</Button>
            <Button variant="ghost" size="xs" onClick={() => { setEditing(user); setFormOpen(true); }}>
              <UserCog className="h-3 w-3" />
            </Button>
            {user.authSource !== "ad" ? (
              <Button variant="ghost" size="xs" onClick={() => { setResetTarget(user); setNewPassword(""); }}>
                <KeyRound className="h-3 w-3" />
              </Button>
            ) : null}
            {user.otpEnabled ? (
              <Button variant="ghost" size="xs" onClick={() => setMfaTarget(user)} aria-label="Reset MFA">
                <ShieldOff className="h-3 w-3" />
              </Button>
            ) : null}
            <Button variant="ghost" size="icon-sm" onClick={() => setDeleteTarget(user)} aria-label="Delete user">
              <Trash2 className="h-3.5 w-3.5 text-slate-400" />
            </Button>
          </div>
        ) : null,
    },
  ];

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <FilterBar>
          <SearchInput value={q} onChange={(value) => { setQ(value); setPage(1); }} placeholder="Search users…" className="w-full sm:w-64" />
          <FilterSelect value={activeFilter} onValueChange={(value) => { setActiveFilter(value); setPage(1); }} placeholder="All users" options={[{ value: "true", label: "Active" }, { value: "false", label: "Inactive" }]} />
        </FilterBar>
        {canManage ? (
          <Button variant="primary" size="sm" onClick={() => { setEditing(null); setFormOpen(true); }}>
            <Plus className="h-3.5 w-3.5" /> New user
          </Button>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        rows={users.data?.data ?? []}
        getRowId={(user) => user.id}
        loading={users.isLoading}
        error={users.error as Error | null}
        onRetry={() => void users.refetch()}
        emptyTitle="No users"
        emptyDescription="Create the first engineering or viewer account."
        footer={
          users.data?.meta ? (
            <TableFooter page={users.data.meta.page} pageSize={users.data.meta.pageSize} total={users.data.meta.total} totalPages={users.data.meta.totalPages} onPageChange={setPage} />
          ) : null
        }
      />

      <Modal
        open={formOpen}
        onOpenChange={(open) => { setFormOpen(open); if (!open) { setEditing(null); setError(null); } }}
        title={editing ? `Edit ${editing.firstName} ${editing.lastName}` : "New user"}
        description="Roles determine module-level permissions across the API."
        footer={<><Button variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button><Button variant="primary" type="submit" form="user-form">{editing ? "Save changes" : "Create user"}</Button></>}
      >
        <form id="user-form" onSubmit={(event) => void save(event, editing)} className="space-y-3">
          {error ? <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="First name" required><Input name="firstName" required defaultValue={editing?.firstName ?? ""} /></Field>
            <Field label="Last name" required><Input name="lastName" required defaultValue={editing?.lastName ?? ""} /></Field>
            <Field label="Email" required className="sm:col-span-2"><Input name="email" type="email" required defaultValue={editing?.email ?? ""} /></Field>
            {!editing ? (
              <Field label="Initial password" required hint="At least 12 characters with upper/lowercase, number and symbol." className="sm:col-span-2">
                <Input name="password" type="password" required minLength={12} autoComplete="new-password" />
              </Field>
            ) : null}
          </div>
          <Field label="Roles" required>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {(roles.data?.data ?? []).map((role) => (
                <label key={role.id} className="flex items-center gap-2 rounded border border-slate-200 px-2 py-1.5 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    name="roleIds"
                    value={role.id}
                    defaultChecked={editing ? editing.roles.some((entry) => entry.id === role.id) : role.slug === "viewer"}
                    className="h-3.5 w-3.5 rounded border-slate-300"
                  />
                  <span className="font-medium">{role.name}</span>
                  <span className="ml-auto text-[10px] text-slate-400">{role.userCount} users</span>
                </label>
              ))}
            </div>
          </Field>
          <div className="flex flex-wrap gap-4 text-xs text-slate-600">
            <label className="flex items-center gap-1.5">
              <input type="checkbox" name="isActive" defaultChecked={editing?.isActive ?? true} className="h-3.5 w-3.5 rounded border-slate-300" /> Active account
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" name="mustChangePassword" defaultChecked={editing?.mustChangePassword ?? true} className="h-3.5 w-3.5 rounded border-slate-300" /> Require password change
            </label>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(resetTarget)} onOpenChange={(open) => !open && setResetTarget(null)} title="Reset password" description={resetTarget ? `Set a new password for ${resetTarget.email}. All sessions will be revoked.` : ""} footer={<><Button variant="outline" onClick={() => setResetTarget(null)}>Cancel</Button><Button variant="primary" loading={resetPassword.isPending} disabled={newPassword.length < 12} onClick={() => resetPassword.mutate()}>Reset password</Button></>}>
        <Field label="New password" hint="At least 12 characters with upper/lowercase, number and symbol.">
          <Input type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} autoComplete="new-password" />
        </Field>
      </Modal>

      <ConfirmDialog
        open={Boolean(mfaTarget)}
        onOpenChange={(open) => !open && setMfaTarget(null)}
        title="Reset two-factor authentication?"
        description={mfaTarget ? `${mfaTarget.email} will need to enrol their authenticator again. Existing recovery codes will stop working.` : ""}
        confirmLabel="Reset MFA"
        destructive
        loading={resetMfa.isPending}
        onConfirm={() => mfaTarget && resetMfa.mutate(mfaTarget.id)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete this user?"
        description={deleteTarget ? `${deleteTarget.email} will be soft-deleted and can no longer sign in. Audit history is retained.` : ""}
        confirmLabel="Delete user"
        destructive
        loading={deleteUser.isPending}
        onConfirm={() => deleteTarget && deleteUser.mutate(deleteTarget.id)}
      />

      <p className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-400">
        <UserCog className="h-3 w-3" /> The last active administrator cannot be removed. {humanize("rbac")} changes are audited.
      </p>
    </div>
  );
}
