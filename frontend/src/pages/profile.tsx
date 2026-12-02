import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { KeyRound, LogOut, ShieldCheck, UserCircle2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDateTime, humanize, initials } from "@/lib/utils";
import { PageHeader, SectionCard } from "@/components/shared/common";
import { Avatar, AvatarFallback, Button, Field, Input } from "@/components/ui/primitives";
import { OtpSettingsCard } from "@/features/auth/otp-settings";

export function ProfilePage() {
  const { user, refreshUser, logout } = useAuth();
  const navigate = useNavigate();
  const [firstName, setFirstName] = useState(user?.firstName ?? "");
  const [lastName, setLastName] = useState(user?.lastName ?? "");
  const [saving, setSaving] = useState(false);

  const notifications = useQuery({
    queryKey: ["notifications"],
    queryFn: () => api.get<{ data: { unread: number; items: unknown[] } }>("/notifications", { limit: 1 }),
  });

  const saveProfile = async () => {
    setSaving(true);
    try {
      await api.patch("/auth/me", { firstName, lastName });
      await refreshUser();
      toast.success("Profile updated");
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const logoutAll = async () => {
    try {
      await api.post("/auth/logout-all");
      toast.success("All sessions revoked");
      await logout();
      navigate("/login", { replace: true });
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  const groupedPermissions = (user?.permissions ?? []).reduce<Record<string, string[]>>((acc, permission) => {
    const [module] = permission.split(":");
    (acc[module!] ??= []).push(permission);
    return acc;
  }, {});

  if (!user) return null;

  return (
    <div>
      <PageHeader
        title="Profile & security"
        description="Your account details, role assignments and effective permissions."
        breadcrumbs={[{ label: "Account" }, { label: "Profile" }]}
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <SectionCard title="Account" className="lg:col-span-2">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <Avatar className="h-16 w-16">
              <AvatarFallback className="text-lg">{initials(user.firstName, user.lastName, user.email[0])}</AvatarFallback>
            </Avatar>
            <div>
              <p className="text-base font-semibold text-slate-900">{user.firstName} {user.lastName}</p>
              <p className="text-xs text-slate-500">{user.email}</p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {user.roles.map((role) => (
                  <span key={role.id} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">{role.name}</span>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <Field label="First name"><Input value={firstName} onChange={(event) => setFirstName(event.target.value)} /></Field>
            <Field label="Last name"><Input value={lastName} onChange={(event) => setLastName(event.target.value)} /></Field>
            <Field label="Email" hint="Contact an administrator to change your email address.">
              <Input value={user.email} disabled />
            </Field>
            <Field label="Last sign-in">
              <Input value={user.lastLoginAt ? formatDateTime(user.lastLoginAt) : "This is your first session"} disabled />
            </Field>
          </div>
          <div className="mt-4 flex justify-end">
            <Button variant="primary" size="sm" loading={saving} onClick={() => void saveProfile()} disabled={!firstName || !lastName}>
              Save profile
            </Button>
          </div>
        </SectionCard>

        <div className="space-y-4">
          <SectionCard title="Security">
            <div className="space-y-2">
              {user.authSource === "local" ? (
                <Button variant="outline" size="sm" className="w-full justify-start" onClick={() => navigate("/change-password")}>
                  <KeyRound className="h-3.5 w-3.5" /> Change password
                </Button>
              ) : (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
                  Your password is managed by Active Directory.
                </div>
              )}
              <Button variant="outline" size="sm" className="w-full justify-start text-red-600 hover:bg-red-50" onClick={() => void logoutAll()}>
                <LogOut className="h-3.5 w-3.5" /> Sign out all sessions
              </Button>
            </div>
            <ul className="mt-3 space-y-1 text-[11px] text-slate-500">
              <li>• Access tokens expire after 15 minutes and refresh automatically.</li>
              <li>• Changing your password revokes every other session.</li>
              <li>• Unread notifications: {notifications.data?.data.unread ?? 0}</li>
            </ul>
          </SectionCard>

          <SectionCard title="Role summary">
            <div className="space-y-2">
              {user.roles.map((role) => (
                <div key={role.id} className="rounded-lg border border-slate-200 px-3 py-2">
                  <p className="flex items-center gap-1.5 text-xs font-medium text-slate-800">
                    <ShieldCheck className="h-3.5 w-3.5 text-brand-500" /> {role.name}
                  </p>
                  <p className="text-[10px] uppercase tracking-wide text-slate-400">{role.slug}</p>
                </div>
              ))}
            </div>
          </SectionCard>
        </div>
      </div>

      <OtpSettingsCard user={user} />

      <SectionCard
        className="mt-4"
        title="Effective permissions"
        description={`${user.permissions.length} permissions granted by your roles`}
        actions={<UserCircle2 className="h-4 w-4 text-slate-300" />}
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Object.entries(groupedPermissions).sort(([a], [b]) => a.localeCompare(b)).map(([module, permissions]) => (
            <div key={module} className="rounded-lg border border-slate-200 px-3 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{humanize(module)}</p>
              <div className="mt-1 flex flex-wrap gap-1">
                {permissions.map((permission) => (
                  <span key={permission} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                    {permission.split(":")[1]}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
