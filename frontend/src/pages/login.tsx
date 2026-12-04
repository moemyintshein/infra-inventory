import { useState } from "react";
import { useLocation, useNavigate, Navigate } from "react-router-dom";
import { ArrowLeft, KeyRound, Loader2, LockKeyhole, ShieldCheck, Database, Network } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { api } from "@/lib/api";
import { useAuth, type MfaEnrollmentResult } from "@/lib/auth";
import { consumeSessionNotice } from "@/lib/session-idle";
import { Button, Field, Input } from "@/components/ui/primitives";

interface SetupResponse {
  secret: string;
  uri: string;
}

interface SessionResponse {
  user: MfaEnrollmentResult["user"];
  accessToken: string;
  expiresIn: number;
  idleTimeoutMinutes: number;
}

type Stage = "credentials" | "mfa" | "enroll" | "recovery-codes";

export function LoginPage() {
  const { login, applySession, status, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation() as { state?: { from?: string } };
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [stage, setStage] = useState<Stage>("credentials");
  const [challengeToken, setChallengeToken] = useState("");
  const [setup, setSetup] = useState<SetupResponse | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice] = useState<string | null>(() => consumeSessionNotice());
  const [submitting, setSubmitting] = useState(false);

  if (status === "authenticated" && user && !user.mustChangePassword) {
    return <Navigate to={location.state?.from ?? "/dashboard"} replace />;
  }
  if (status === "authenticated" && user?.mustChangePassword) {
    return <Navigate to="/change-password" replace />;
  }

  const finish = () => navigate(location.state?.from ?? "/dashboard", { replace: true });

  const onSubmitCredentials = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const result = await login(email, password);
      if (!("mfaRequired" in result)) {
        finish();
        return;
      }

      setChallengeToken(result.challengeToken);
      if (result.mfaEnrollmentRequired) {
        const setupResponse = await api.post<{ data: SetupResponse }>("/auth/mfa/setup", {
          challengeToken: result.challengeToken,
        });
        setSetup(setupResponse.data);
        setStage("enroll");
      } else {
        setStage("mfa");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Sign-in failed");
    } finally {
      setSubmitting(false);
    }
  };

  const onSubmitMfa = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const response = await api.post<{ data: SessionResponse }>(
        useRecoveryCode ? "/auth/mfa/recovery" : "/auth/mfa/verify",
        { challengeToken, code },
      );
      applySession(response.data);
      finish();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Verification failed");
    } finally {
      setSubmitting(false);
    }
  };

  const onSubmitEnrollment = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const response = await api.post<{ data: SessionResponse & { recoveryCodes: string[] } }>(
        "/auth/mfa/activate",
        { challengeToken, code },
      );
      applySession(response.data);
      setRecoveryCodes(response.data.recoveryCodes);
      setStage("recovery-codes");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to activate two-factor authentication");
    } finally {
      setSubmitting(false);
    }
  };

  const backToSignIn = () => {
    setStage("credentials");
    setChallengeToken("");
    setSetup(null);
    setCode("");
    setError(null);
    setUseRecoveryCode(false);
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-slate-900 p-10 text-white lg:flex">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              "linear-gradient(to right, #fff 1px, transparent 1px), linear-gradient(to bottom, #fff 1px, transparent 1px)",
            backgroundSize: "48px 48px",
          }}
        />
        <div className="relative flex items-center gap-2.5">
          <img src="/logo.png" alt="" className="h-9 w-9 shrink-0" />
          <div>
            <p className="text-lg font-semibold tracking-tight">Infra Inventory System</p>
          </div>
        </div>

        <div className="relative max-w-md">
          <h1 className="text-3xl font-semibold leading-tight tracking-tight">
            One source of truth for your infrastructure.
          </h1>
          <p className="mt-3 text-sm leading-6 text-slate-300">
            Track servers, virtual machines, VMware estates, storage systems, network devices, applications, services and
            ports — with relationships, audit history and discovery in a single system.
          </p>
          <ul className="mt-8 space-y-3 text-sm text-slate-300">
            <li className="flex items-center gap-2.5">
              <Database className="h-4 w-4 text-slate-500" /> Storage capacity and allocation history
            </li>
            <li className="flex items-center gap-2.5">
              <Network className="h-4 w-4 text-slate-500" /> IP address management with subnet validation
            </li>
            <li className="flex items-center gap-2.5">
              <ShieldCheck className="h-4 w-4 text-slate-500" /> Role-based access control and audit trails
            </li>
          </ul>
        </div>

        <p className="relative text-[11px] text-slate-500">Self-hosted · Your data stays on your infrastructure</p>
      </div>

      <div className="flex items-center justify-center bg-slate-50 px-4 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex items-center gap-2 lg:hidden">
            <img src="/logo.png" alt="" className="h-8 w-8 shrink-0" />
            <p className="text-lg font-semibold text-slate-900">Infra Inventory System</p>
          </div>

          <h2 className="text-xl font-semibold tracking-tight text-slate-900">
            {stage === "credentials" ? "Sign in" : stage === "recovery-codes" ? "Save recovery codes" : "Two-factor verification"}
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            {stage === "credentials"
              ? "Use your local account or Active Directory credentials."
              : stage === "mfa"
                ? "Enter the 6-digit code from your authenticator app."
                : stage === "enroll"
                  ? "Scan the QR code with your authenticator app, then enter the code."
                  : "Store these one-time codes somewhere safe. Each code can be used once."}
          </p>

          {notice ? (
            <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {notice}
            </div>
          ) : null}

          {error ? (
            <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div>
          ) : null}

          {stage === "credentials" ? (
            <form onSubmit={onSubmitCredentials} className="mt-6 space-y-4">
              <Field label="Email or domain username" htmlFor="email">
                <Input
                  id="email"
                  name="email"
                  type="text"
                  autoComplete="username"
                  autoFocus
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@example.com or CORP\\username"
                />
              </Field>

              <Field label="Password" htmlFor="password">
                <Input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="••••••••••••"
                />
              </Field>

              <Button type="submit" variant="primary" className="w-full" loading={submitting}>
                {submitting ? "Signing in…" : "Sign in"}
              </Button>
            </form>
          ) : null}

          {stage === "mfa" ? (
            <form onSubmit={onSubmitMfa} className="mt-6 space-y-4">
              <Field label={useRecoveryCode ? "Recovery code" : "Authenticator code"}>
                <Input
                  autoFocus
                  required
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  placeholder={useRecoveryCode ? "XXXXX-XXXXX" : "123456"}
                  inputMode={useRecoveryCode ? "text" : "numeric"}
                  autoComplete="one-time-code"
                />
              </Field>
              <Button type="submit" variant="primary" className="w-full" loading={submitting}>
                Verify
              </Button>
              <button
                type="button"
                className="flex w-full items-center justify-center gap-1 text-xs text-brand-600 hover:underline"
                onClick={() => {
                  setUseRecoveryCode((value) => !value);
                  setCode("");
                  setError(null);
                }}
              >
                {useRecoveryCode ? "Use authenticator code" : "Use a recovery code"}
              </button>
              <button type="button" className="flex w-full items-center justify-center gap-1 text-xs text-slate-500 hover:underline" onClick={backToSignIn}>
                <ArrowLeft className="h-3 w-3" /> Back to sign in
              </button>
            </form>
          ) : null}

          {stage === "enroll" && setup ? (
            <form onSubmit={onSubmitEnrollment} className="mt-6 space-y-4">
              <div className="flex justify-center rounded-xl border border-slate-200 bg-white p-4">
                <QRCodeSVG value={setup.uri} size={184} />
              </div>
              <p className="break-all text-center font-mono text-[11px] text-slate-500">{setup.secret}</p>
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
              <Button type="submit" variant="primary" className="w-full" loading={submitting}>
                Enable two-factor authentication
              </Button>
              <button type="button" className="flex w-full items-center justify-center gap-1 text-xs text-slate-500 hover:underline" onClick={backToSignIn}>
                <ArrowLeft className="h-3 w-3" /> Back to sign in
              </button>
            </form>
          ) : null}

          {stage === "recovery-codes" ? (
            <div className="mt-6 space-y-4">
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-white p-3 font-mono text-xs text-slate-700">
                {recoveryCodes.map((recoveryCode) => <span key={recoveryCode}>{recoveryCode}</span>)}
              </div>
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                These codes will not be shown again. Each code can be used once if you lose access to your authenticator.
              </p>
              <Button type="button" variant="primary" className="w-full" onClick={finish}>
                Continue to dashboard
              </Button>
            </div>
          ) : null}

          {stage === "credentials" ? (
            <div className="mt-6 flex items-start gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-[11px] leading-5 text-slate-500">
              <LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
              <span>
                Access is limited to accounts created by an administrator or provisioned from Active Directory. Repeated
                failed attempts are recorded and may lock the account temporarily.
              </span>
            </div>
          ) : null}
          {status === "loading" ? (
            <p className="mt-4 flex items-center gap-1.5 text-xs text-slate-400">
              <Loader2 className="h-3 w-3 animate-spin" /> Checking existing session…
            </p>
          ) : null}
          {stage === "mfa" ? (
            <p className="mt-4 flex items-center gap-1.5 text-[11px] text-slate-400">
              <KeyRound className="h-3 w-3" /> Your password was accepted. Complete the second factor to continue.
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
