import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { ShieldCheck, ShieldOff } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { SessionUser } from "@/lib/types";
import { SectionCard } from "@/components/shared/common";
import { Button, Field, Input } from "@/components/ui/primitives";
import { Modal } from "@/components/ui/dialog";

interface SetupResponse {
  secret: string;
  uri: string;
}

type Action = "disable" | "regenerate" | null;

export function OtpSettingsCard({ user }: { user: SessionUser }) {
  const { refreshUser } = useAuth();
  const [setup, setSetup] = useState<SetupResponse | null>(null);
  const [code, setCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [action, setAction] = useState<Action>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const startSetup = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await api.post<{ data: SetupResponse }>("/auth/otp/setup");
      setSetup(response.data);
      setCode("");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Unable to start MFA setup");
    } finally {
      setBusy(false);
    }
  };

  const activate = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await api.post<{ data: { recoveryCodes: string[] } }>("/auth/otp/activate", { code });
      setRecoveryCodes(response.data.recoveryCodes);
      setSetup(null);
      setCode("");
      await refreshUser();
      toast.success("Two-factor authentication enabled");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to enable MFA");
    } finally {
      setBusy(false);
    }
  };

  const runAction = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!action) return;
    setBusy(true);
    setError(null);
    try {
      if (action === "disable") {
        await api.post("/auth/otp/disable", { code });
        await refreshUser();
        toast.success("Two-factor authentication disabled");
        setAction(null);
      } else {
        const response = await api.post<{ data: { recoveryCodes: string[] } }>("/auth/otp/recovery-codes", { code });
        setRecoveryCodes(response.data.recoveryCodes);
        setAction(null);
        toast.success("Recovery codes regenerated");
      }
      setCode("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to update MFA");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <SectionCard
        title="Two-factor authentication"
        description="Protect your account with an authenticator app."
        className="mt-4"
        actions={
          user.otpEnabled ? (
            <span className="flex items-center gap-1 text-[11px] font-medium text-emerald-600">
              <ShieldCheck className="h-3.5 w-3.5" /> Enabled
            </span>
          ) : (
            <span className="flex items-center gap-1 text-[11px] font-medium text-slate-400">
              <ShieldOff className="h-3.5 w-3.5" /> Not enabled
            </span>
          )
        }
      >
        {setup ? (
          <form onSubmit={activate} className="grid gap-4 sm:grid-cols-[180px_1fr]">
            <div className="flex justify-center rounded-xl border border-slate-200 bg-white p-3">
              <QRCodeSVG value={setup.uri} size={156} />
            </div>
            <div className="space-y-3">
              <p className="text-xs text-slate-500">Scan this code, or enter the secret manually in your authenticator app.</p>
              <p className="break-all rounded bg-slate-50 px-2 py-1.5 font-mono text-[11px] text-slate-600">{setup.secret}</p>
              <Field label="Authenticator code">
                <Input
                  autoFocus
                  required
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  placeholder="123456"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                />
              </Field>
              {error ? <p className="text-xs text-red-600">{error}</p> : null}
              <div className="flex gap-2">
                <Button type="submit" variant="primary" size="sm" loading={busy}>Enable MFA</Button>
                <Button type="button" variant="outline" size="sm" onClick={() => { setSetup(null); setError(null); }}>Cancel</Button>
              </div>
            </div>
          </form>
        ) : recoveryCodes ? (
          <div className="space-y-3">
            <p className="text-xs text-slate-600">Store these one-time recovery codes somewhere safe. They will not be shown again.</p>
            <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-700 sm:grid-cols-3">
              {recoveryCodes.map((recoveryCode) => <span key={recoveryCode}>{recoveryCode}</span>)}
            </div>
            <Button variant="outline" size="sm" onClick={() => setRecoveryCodes(null)}>Done</Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {!user.otpEnabled ? (
              <Button variant="primary" size="sm" loading={busy} onClick={() => void startSetup()}>Enable two-factor authentication</Button>
            ) : (
              <>
                <Button variant="outline" size="sm" onClick={() => { setError(null); setCode(""); setAction("regenerate"); }}>
                  Regenerate recovery codes
                </Button>
                <Button variant="outline" size="sm" className="text-red-600 hover:bg-red-50" onClick={() => { setError(null); setCode(""); setAction("disable"); }}>
                  Disable
                </Button>
              </>
            )}
            <p className="text-[11px] text-slate-400">
              {user.authSource === "ad" ? "Your password is managed by Active Directory; MFA is still enforced here." : "Recovery codes can be used if you lose your authenticator device."}
            </p>
          </div>
        )}
      </SectionCard>

      <Modal
        open={action !== null}
        onOpenChange={(open) => {
          if (!open) { setAction(null); setCode(""); setError(null); }
        }}
        title={action === "disable" ? "Disable two-factor authentication" : "Regenerate recovery codes"}
        description={action === "disable" ? "Enter a current authenticator or recovery code to confirm." : "Enter a current authenticator or recovery code to continue."}
        footer={
          <>
            <Button variant="outline" onClick={() => setAction(null)}>Cancel</Button>
            <Button variant="primary" type="submit" form="otp-action-form" loading={busy}>
              {action === "disable" ? "Disable MFA" : "Regenerate"}
            </Button>
          </>
        }
      >
        <form id="otp-action-form" onSubmit={runAction} className="space-y-3">
          {error ? <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
          <Field label="Authenticator or recovery code">
            <Input autoFocus required value={code} onChange={(event) => setCode(event.target.value)} placeholder="123456 or XXXXX-XXXXX" autoComplete="one-time-code" />
          </Field>
        </form>
      </Modal>
    </>
  );
}
