import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { CheckCircle2, KeyRound } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Button, Field, Input } from "@/components/ui/primitives";

export function ChangePasswordPage() {
  const { user, status, logout } = useAuth();
  const navigate = useNavigate();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (status === "loading") {
    return <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">Loading…</div>;
  }
  if (status === "anonymous" || !user) {
    return <Navigate to="/login" replace />;
  }

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (newPassword !== confirmPassword) {
      setError("The new passwords do not match");
      return;
    }
    setSubmitting(true);
    try {
      await api.post("/auth/change-password", { currentPassword, newPassword, confirmPassword });
      toast.success("Password updated. Please sign in with your new password.");
      await logout();
      navigate("/login", { replace: true });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to change the password");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center gap-2">
          <img src="/logo.png" alt="" className="h-9 w-9 shrink-0" />
          <div>
            <p className="text-sm font-semibold text-slate-900">Infra Inventory System</p>
            <p className="text-[11px] uppercase tracking-wide text-slate-400">Account security</p>
          </div>
        </div>

        <div className="surface p-6">
          <div className="mb-4 flex items-start gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-slate-900">Change your password</h1>
              <p className="mt-0.5 text-xs leading-5 text-slate-500">
                {user.mustChangePassword
                  ? "Your account requires a new password before you can continue."
                  : "Choose a new password for your account. All other sessions will be signed out."}
              </p>
            </div>
          </div>

          <form onSubmit={onSubmit} className="space-y-4">
            {error ? <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div> : null}

            <Field label="Current password" htmlFor="current">
              <Input
                id="current"
                type="password"
                autoComplete="current-password"
                required
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
              />
            </Field>

            <Field label="New password" htmlFor="new" hint="At least 12 characters with upper/lowercase, a number and a symbol.">
              <Input
                id="new"
                type="password"
                autoComplete="new-password"
                required
                minLength={12}
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
              />
            </Field>

            <Field label="Confirm new password" htmlFor="confirm">
              <Input
                id="confirm"
                type="password"
                autoComplete="new-password"
                required
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
              />
            </Field>

            <ul className="space-y-1 rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
              {[
                ["12 or more characters", newPassword.length >= 12],
                ["Upper and lowercase letters", /[a-z]/.test(newPassword) && /[A-Z]/.test(newPassword)],
                ["At least one number", /[0-9]/.test(newPassword)],
                ["At least one symbol", /[^A-Za-z0-9]/.test(newPassword)],
                ["Matches confirmation", newPassword.length > 0 && newPassword === confirmPassword],
              ].map(([label, met]) => (
                <li key={String(label)} className="flex items-center gap-1.5">
                  <CheckCircle2 className={met ? "h-3 w-3 text-emerald-500" : "h-3 w-3 text-slate-300"} />
                  <span className={met ? "text-slate-700" : undefined}>{String(label)}</span>
                </li>
              ))}
            </ul>

            <div className="flex justify-end gap-2">
              {!user.mustChangePassword ? (
                <Button type="button" variant="outline" onClick={() => navigate(-1)}>
                  Cancel
                </Button>
              ) : null}
              <Button type="submit" variant="primary" loading={submitting}>
                Update password
              </Button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
