import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ListPlus } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button, Checkbox, Field, Input, Switch, Textarea } from "@/components/ui/primitives";
import { Modal } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/select";
import { DetailGrid, DetailRow, SectionCard } from "@/components/shared/common";
import type { CustomFieldEntry } from "@/lib/types";

type Value = string | number | boolean | string[];

function initialValue(entry: CustomFieldEntry): Value {
  if (entry.fieldType === "multi_select") return Array.isArray(entry.value) ? entry.value : [];
  if (entry.fieldType === "boolean") return entry.value === true;
  if (entry.value === null || entry.value === undefined) return entry.fieldType === "number" ? "" : "";
  return entry.value as Value;
}

function displayValue(entry: CustomFieldEntry) {
  const value = entry.value;
  if (value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0)) {
    return <span className="text-slate-400">—</span>;
  }
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (entry.fieldType === "url" && typeof value === "string") {
    return (
      <a href={value} target="_blank" rel="noreferrer" className="text-brand-600 hover:underline">
        {value}
      </a>
    );
  }
  if (entry.fieldType === "email" && typeof value === "string") {
    return <a href={`mailto:${value}`} className="text-brand-600 hover:underline">{value}</a>;
  }
  return String(value);
}

export function AssetCustomFieldsCard({
  assetId,
  entries,
  canEdit,
}: {
  assetId: string;
  entries: CustomFieldEntry[];
  canEdit: boolean;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, Value>>({});

  const ordered = useMemo(() => [...entries].sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label)), [entries]);

  useEffect(() => {
    if (!open) return;
    setValues(Object.fromEntries(ordered.map((entry) => [entry.definitionId, initialValue(entry)])));
  }, [open, ordered]);

  const save = useMutation({
    mutationFn: () => {
      const payload: Record<string, unknown> = {};
      for (const entry of ordered) {
        const raw = values[entry.definitionId];
        if (entry.fieldType === "number") {
          payload[entry.definitionId] = raw === "" || raw === null || raw === undefined ? null : Number(raw);
        } else if (entry.fieldType === "boolean") {
          payload[entry.definitionId] = Boolean(raw);
        } else if (entry.fieldType === "multi_select") {
          payload[entry.definitionId] = Array.isArray(raw) ? raw : [];
        } else {
          payload[entry.definitionId] = raw === "" ? null : raw;
        }
      }
      return api.put<{ data: CustomFieldEntry[] }>(`/assets/${assetId}/custom-fields`, { values: payload });
    },
    onSuccess: async () => {
      toast.success("Custom fields updated");
      setOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["asset", assetId] }),
        queryClient.invalidateQueries({ queryKey: ["assets"] }),
      ]);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  return (
    <SectionCard
      title="Custom fields"
      description="Administrator-defined metadata for this asset type."
      actions={
        canEdit && ordered.length > 0 ? (
          <Button variant="outline" size="xs" onClick={() => setOpen(true)}>
            <ListPlus className="h-3 w-3" /> Edit
          </Button>
        ) : null
      }
    >
      {ordered.length === 0 ? (
        <p className="text-xs text-slate-500">No custom fields are configured for this asset type.</p>
      ) : (
        <DetailGrid>
          {ordered.map((entry) => (
            <DetailRow key={entry.definitionId} label={entry.label} value={displayValue(entry)} />
          ))}
        </DetailGrid>
      )}

      <Modal
        open={open}
        onOpenChange={setOpen}
        title="Edit custom fields"
        description="Required fields must be completed before saving."
        size="lg"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
            <Button size="sm" loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {ordered.map((entry) => {
            const value = values[entry.definitionId];
            return (
              <Field
                key={entry.definitionId}
                label={entry.label}
                required={entry.isRequired}
                hint={entry.description ?? undefined}
                className={entry.fieldType === "textarea" ? "sm:col-span-2" : undefined}
              >
                {entry.fieldType === "textarea" ? (
                  <Textarea
                    value={typeof value === "string" ? value : ""}
                    onChange={(event) => setValues((current) => ({ ...current, [entry.definitionId]: event.target.value }))}
                  />
                ) : entry.fieldType === "boolean" ? (
                  <div className="flex h-9 items-center gap-2">
                    <Switch
                      checked={Boolean(value)}
                      onCheckedChange={(checked) => setValues((current) => ({ ...current, [entry.definitionId]: checked }))}
                    />
                    <span className="text-xs text-slate-500">{value ? "Yes" : "No"}</span>
                  </div>
                ) : entry.fieldType === "select" ? (
                  <NativeSelect
                    value={typeof value === "string" ? value : ""}
                    onChange={(event) => setValues((current) => ({ ...current, [entry.definitionId]: event.target.value }))}
                  >
                    <option value="">Not set</option>
                    {entry.options.map((option) => <option key={option} value={option}>{option}</option>)}
                  </NativeSelect>
                ) : entry.fieldType === "multi_select" ? (
                  <div className="space-y-1 rounded-lg border border-slate-200 p-2">
                    {entry.options.map((option) => {
                      const selected = Array.isArray(value) && value.includes(option);
                      return (
                        <label key={option} className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                          <Checkbox
                            checked={selected}
                            onCheckedChange={(checked) =>
                              setValues((current) => {
                                const list = Array.isArray(current[entry.definitionId])
                                  ? (current[entry.definitionId] as string[])
                                  : [];
                                return {
                                  ...current,
                                  [entry.definitionId]: checked === true ? [...list, option] : list.filter((item) => item !== option),
                                };
                              })
                            }
                          />
                          {option}
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <Input
                    type={entry.fieldType === "number" ? "number" : entry.fieldType === "date" ? "date" : entry.fieldType === "url" ? "url" : entry.fieldType === "email" ? "email" : "text"}
                    value={typeof value === "number" || typeof value === "string" ? value : ""}
                    onChange={(event) => setValues((current) => ({ ...current, [entry.definitionId]: event.target.value }))}
                  />
                )}
              </Field>
            );
          })}
        </div>
      </Modal>
    </SectionCard>
  );
}
