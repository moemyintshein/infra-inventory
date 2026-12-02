import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Save } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { humanize } from "@/lib/utils";
import { SectionCard } from "@/components/shared/common";
import { Button, Input, Switch } from "@/components/ui/primitives";
import { NativeSelect } from "@/components/ui/select";

interface SettingRow {
  key: string;
  value: unknown;
  description: string | null;
  updatedAt: string | null;
  source: string;
}

const ENUM_OPTIONS: Record<string, string[]> = {
  "assets.uniqueness": ["assetTag", "serialNumber", "hostname", "assetTagOrSerial"],
  "security.otpPolicy": ["off", "optional", "admins", "all"],
};

export function SettingsTab({ canManage }: { canManage: boolean }) {
  const queryClient = useQueryClient();
  const [drafts, setDrafts] = useState<Record<string, unknown>>({});

  const settings = useQuery({ queryKey: ["admin-settings"], queryFn: () => api.get<{ data: SettingRow[] }>("/settings") });

  const save = useMutation({
    mutationFn: ({ key, value }: { key: string; value: unknown }) => api.patch(`/settings/${key}`, { value }),
    onSuccess: async () => {
      toast.success("Setting saved");
      await queryClient.invalidateQueries({ queryKey: ["admin-settings"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  return (
    <div className="space-y-4">
      <SectionCard title="System settings" description="Platform behaviour that applies to every module.">
        <div className="space-y-3">
          {(settings.data?.data ?? []).map((setting) => {
            const value = drafts[setting.key] ?? setting.value;
            const options = ENUM_OPTIONS[setting.key];
            return (
              <div key={setting.key} className="flex flex-col gap-2 rounded-lg border border-slate-200 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="font-mono text-[11px] font-medium text-slate-700">{setting.key}</p>
                  <p className="text-[11px] text-slate-500">{setting.description}</p>
                  <p className="text-[10px] text-slate-400">Source: {setting.source}{setting.updatedAt ? ` · updated ${new Date(setting.updatedAt).toLocaleString()}` : ""}</p>
                </div>
                <div className="flex items-center gap-2">
                  {typeof setting.value === "boolean" ? (
                    <Switch
                      checked={Boolean(value)}
                      disabled={!canManage}
                      onCheckedChange={(checked) => setDrafts((current) => ({ ...current, [setting.key]: checked }))}
                    />
                  ) : options ? (
                    <NativeSelect
                      value={String(value)}
                      disabled={!canManage}
                      onChange={(event) => setDrafts((current) => ({ ...current, [setting.key]: event.target.value }))}
                      className="h-8 w-48 text-xs"
                    >
                      {options.map((option) => <option key={option} value={option}>{humanize(option)}</option>)}
                    </NativeSelect>
                  ) : (
                    <Input
                      type={typeof setting.value === "string" ? "text" : "number"}
                      value={String(value)}
                      disabled={!canManage}
                      onChange={(event) => setDrafts((current) => ({ ...current, [setting.key]: typeof setting.value === "string" ? event.target.value : Number(event.target.value) }))}
                      className="h-8 w-48 text-xs"
                    />
                  )}
                  {canManage ? (
                    <Button
                      variant="outline"
                      size="sm"
                      loading={save.isPending}
                      disabled={drafts[setting.key] === undefined || drafts[setting.key] === setting.value}
                      onClick={() => save.mutate({ key: setting.key, value: drafts[setting.key] })}
                    >
                      <Save className="h-3.5 w-3.5" /> Save
                    </Button>
                  ) : null}
                </div>
              </div>
            );
          })}
          {settings.isLoading ? <p className="py-6 text-center text-xs text-slate-500">Loading settings…</p> : null}
        </div>
      </SectionCard>

      <SectionCard title="Security posture" description="Operational facts about this deployment">
        <ul className="space-y-1.5 text-[11px] leading-5 text-slate-600">
          <li>• JWT access tokens are short lived; refresh tokens rotate with family-wide re-use detection.</li>
          <li>• Active Directory bind credentials and TOTP secrets are encrypted at rest; recovery codes are hashed.</li>
          <li>• MFA challenges are short lived, single-use and attempt-limited.</li>
          <li>• Integration credentials are encrypted with AES-256-GCM and never returned by the API.</li>
          <li>• Login attempts, RBAC changes and CMDB modifications are written to the audit log.</li>
          <li>• Rate limiting applies to the API and sign-in endpoint; repeated failures lock the account.</li>
          <li>• Database schema changes are applied through Prisma migrations, never automatic sync.</li>
        </ul>
      </SectionCard>
    </div>
  );
}
