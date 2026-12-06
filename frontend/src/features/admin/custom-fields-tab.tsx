import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ListPlus, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { humanize } from "@/lib/utils";
import { Button, Checkbox, Field, Input, Textarea } from "@/components/ui/primitives";
import { ConfirmDialog, Modal } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/select";
import { SectionCard } from "@/components/shared/common";
import type { CustomFieldDefinition, ReferenceItem } from "@/lib/types";

const FIELD_TYPES = ["text", "textarea", "number", "date", "boolean", "select", "multi_select", "url", "email"] as const;

interface DefinitionForm {
  key: string;
  label: string;
  description: string;
  fieldType: CustomFieldDefinition["fieldType"];
  assetTypeId: string;
  options: string;
  isRequired: boolean;
  isSearchable: boolean;
  showInList: boolean;
  sortOrder: string;
  isActive: boolean;
}

const EMPTY: DefinitionForm = {
  key: "",
  label: "",
  description: "",
  fieldType: "text",
  assetTypeId: "",
  options: "",
  isRequired: false,
  isSearchable: true,
  showInList: false,
  sortOrder: "0",
  isActive: true,
};

function slugifyKey(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 50);
}

export function CustomFieldsTab({ canManage }: { canManage: boolean }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<CustomFieldDefinition | null>(null);
  const [form, setForm] = useState<DefinitionForm>(EMPTY);
  const [deleteTarget, setDeleteTarget] = useState<CustomFieldDefinition | null>(null);
  const [error, setError] = useState<string | null>(null);

  const definitions = useQuery({
    queryKey: ["custom-fields", "admin"],
    queryFn: () => api.get<{ data: CustomFieldDefinition[] }>("/custom-fields", { includeInactive: true }),
  });
  const assetTypes = useQuery({
    queryKey: ["reference", "asset-types"],
    queryFn: () => api.get<{ data: ReferenceItem[] }>("/reference/asset-types"),
    staleTime: 5 * 60_000,
  });

  const rows = definitions.data?.data ?? [];
  const useOptions = form.fieldType === "select" || form.fieldType === "multi_select";
  const activeCount = rows.filter((row) => row.isActive).length;

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY);
    setError(null);
    setOpen(true);
  };

  const openEdit = (definition: CustomFieldDefinition) => {
    setEditing(definition);
    setForm({
      key: definition.key,
      label: definition.label,
      description: definition.description ?? "",
      fieldType: definition.fieldType,
      assetTypeId: definition.assetTypeId ?? "",
      options: (definition.options ?? []).join("\n"),
      isRequired: definition.isRequired,
      isSearchable: definition.isSearchable,
      showInList: definition.showInList,
      sortOrder: String(definition.sortOrder),
      isActive: definition.isActive,
    });
    setError(null);
    setOpen(true);
  };

  const save = useMutation({
    mutationFn: () => {
      const payload = {
        key: form.key.trim(),
        label: form.label.trim(),
        description: form.description.trim() || null,
        fieldType: form.fieldType,
        assetTypeId: form.assetTypeId || null,
        options: useOptions
          ? form.options.split("\n").map((option) => option.trim()).filter(Boolean)
          : null,
        isRequired: form.isRequired,
        isSearchable: form.isSearchable,
        showInList: form.showInList,
        sortOrder: Number(form.sortOrder) || 0,
        isActive: form.isActive,
      };
      return editing ? api.patch(`/custom-fields/${editing.id}`, payload) : api.post("/custom-fields", payload);
    },
    onSuccess: async () => {
      toast.success(editing ? "Custom field updated" : "Custom field created");
      setOpen(false);
      setEditing(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["custom-fields"] }),
        queryClient.invalidateQueries({ queryKey: ["assets"] }),
      ]);
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : "Unable to save custom field"),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/custom-fields/${id}`),
    onSuccess: async () => {
      toast.success("Custom field deleted");
      setDeleteTarget(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["custom-fields"] }),
        queryClient.invalidateQueries({ queryKey: ["assets"] }),
      ]);
    },
    onError: (caught: Error) => toast.error(caught.message),
  });

  return (
    <SectionCard
      title="Custom fields"
      description={`${activeCount} active field(s). Values are typed and scoped to an asset type or to all assets.`}
      actions={
        canManage ? (
          <Button variant="outline" size="xs" onClick={openCreate}>
            <Plus className="h-3 w-3" /> New field
          </Button>
        ) : null
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] text-sm">
          <thead>
            <tr className="table-header">
              <th className="px-2.5 py-2 text-left font-semibold">Label</th>
              <th className="px-2.5 py-2 text-left font-semibold">Key</th>
              <th className="px-2.5 py-2 text-left font-semibold">Type</th>
              <th className="px-2.5 py-2 text-left font-semibold">Scope</th>
              <th className="px-2.5 py-2 text-left font-semibold">Flags</th>
              <th className="px-2.5 py-2 text-left font-semibold">Values</th>
              {canManage ? <th className="px-2.5 py-2" /> : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((definition) => (
              <tr key={definition.id}>
                <td className="border-b border-slate-100 px-2.5 py-2 text-xs font-medium text-slate-800">
                  {definition.label}
                  {definition.isRequired ? <span className="ml-1 text-red-500">*</span> : null}
                  {!definition.isActive ? <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">Inactive</span> : null}
                </td>
                <td className="border-b border-slate-100 px-2.5 py-2 font-mono text-[11px] text-slate-500">{definition.key}</td>
                <td className="border-b border-slate-100 px-2.5 py-2 text-xs text-slate-600">{humanize(definition.fieldType)}</td>
                <td className="border-b border-slate-100 px-2.5 py-2 text-xs text-slate-600">{definition.assetType?.name ?? "All assets"}</td>
                <td className="border-b border-slate-100 px-2.5 py-2 text-[11px] text-slate-500">
                  {[definition.showInList ? "list" : null, definition.isSearchable ? "search" : null].filter(Boolean).join(" · ") || "—"}
                </td>
                <td className="border-b border-slate-100 px-2.5 py-2 text-xs text-slate-600">{definition._count?.values ?? 0}</td>
                {canManage ? (
                  <td className="border-b border-slate-100 px-2.5 py-2 text-right">
                    <div className="flex justify-end gap-0.5">
                      <Button variant="ghost" size="icon-sm" onClick={() => openEdit(definition)} aria-label="Edit custom field">
                        <Pencil className="h-3 w-3 text-slate-400" />
                      </Button>
                      <Button variant="ghost" size="icon-sm" onClick={() => setDeleteTarget(definition)} aria-label="Delete custom field">
                        <Trash2 className="h-3 w-3 text-slate-400" />
                      </Button>
                    </div>
                  </td>
                ) : null}
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={canManage ? 7 : 6} className="px-3 py-8 text-center text-xs text-slate-500">
                  <ListPlus className="mx-auto mb-2 h-5 w-5 text-slate-300" />
                  No custom fields yet. Add one to capture metadata specific to your organisation.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <Modal
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setEditing(null);
        }}
        title={editing ? "Edit custom field" : "New custom field"}
        description="Field type and scope cannot change once values have been recorded."
        size="lg"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              size="sm"
              loading={save.isPending}
              disabled={!form.label.trim() || !form.key.trim()}
              onClick={() => {
                setError(null);
                save.mutate();
              }}
            >
              {editing ? "Save changes" : "Create field"}
            </Button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Label" required>
            <Input
              value={form.label}
              maxLength={100}
              onChange={(event) => {
                const label = event.target.value;
                setForm((current) => ({
                  ...current,
                  label,
                  key: editing ? current.key : slugifyKey(label),
                }));
              }}
              placeholder="Service tier"
            />
          </Field>
          <Field label="Key" required hint="Lowercase letters, numbers and underscores.">
            <Input value={form.key} maxLength={50} onChange={(event) => setForm({ ...form, key: event.target.value })} className="font-mono text-xs" placeholder="service_tier" />
          </Field>
          <Field label="Type" required>
            <NativeSelect value={form.fieldType} onChange={(event) => setForm({ ...form, fieldType: event.target.value as DefinitionForm["fieldType"] })}>
              {FIELD_TYPES.map((type) => <option key={type} value={type}>{humanize(type)}</option>)}
            </NativeSelect>
          </Field>
          <Field label="Asset type" hint="Leave empty to apply to every asset.">
            <NativeSelect value={form.assetTypeId} onChange={(event) => setForm({ ...form, assetTypeId: event.target.value })}>
              <option value="">All assets</option>
              {(assetTypes.data?.data ?? []).map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}
            </NativeSelect>
          </Field>
          <Field label="Description" className="sm:col-span-2">
            <Input value={form.description} maxLength={500} onChange={(event) => setForm({ ...form, description: event.target.value })} />
          </Field>
          {useOptions ? (
            <Field label="Options" required hint="One option per line." className="sm:col-span-2">
              <Textarea value={form.options} onChange={(event) => setForm({ ...form, options: event.target.value })} className="min-h-[90px] font-mono text-xs" />
            </Field>
          ) : null}
          <Field label="Sort order">
            <Input type="number" min={0} value={form.sortOrder} onChange={(event) => setForm({ ...form, sortOrder: event.target.value })} />
          </Field>
          <div className="space-y-2 rounded-lg border border-slate-200 p-3 text-xs text-slate-700 sm:col-span-2">
            {([
              ["isRequired", "Required"],
              ["isSearchable", "Include in search"],
              ["showInList", "Show as an asset list column"],
              ["isActive", "Active"],
            ] as const).map(([key, label]) => (
              <label key={key} className="flex cursor-pointer items-center gap-2">
                <Checkbox
                  checked={form[key]}
                  onCheckedChange={(checked) => setForm({ ...form, [key]: checked === true })}
                />
                {label}
              </label>
            ))}
          </div>
          {error ? <p className="text-xs font-medium text-red-600 sm:col-span-2">{error}</p> : null}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(next) => !next && setDeleteTarget(null)}
        title="Delete this custom field?"
        description={
          deleteTarget
            ? `${deleteTarget.label} and its ${deleteTarget._count?.values ?? 0} stored value(s) will be permanently deleted.`
            : ""
        }
        confirmLabel="Delete field"
        destructive
        loading={remove.isPending}
        onConfirm={() => deleteTarget && remove.mutate(deleteTarget.id)}
      />
    </SectionCard>
  );
}
