import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { humanize } from "@/lib/utils";
import { formToPayload } from "@/lib/forms";
import { Button, Field, Input } from "@/components/ui/primitives";
import { ConfirmDialog, Modal } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/select";
import { SectionCard } from "@/components/shared/common";
import type { ReferenceItem } from "@/lib/types";

type AnyRecord = Record<string, unknown>;

interface FieldConfig {
  name: string;
  label: string;
  type?: "text" | "number" | "color" | "select";
  required?: boolean;
  options?: string[];
  placeholder?: string;
}

interface SectionConfig {
  key: string;
  title: string;
  description: string;
  endpoint: string;
  queryKey: string;
  fields: FieldConfig[];
  columns: Array<{ key: string; label: string; render?: (row: AnyRecord) => string }>;
}

const SECTIONS: SectionConfig[] = [
  {
    key: "asset-types",
    title: "Asset types",
    description: "Categories available when creating assets.",
    endpoint: "/reference/asset-types",
    queryKey: "asset-types",
    fields: [
      { name: "name", label: "Name", required: true },
      { name: "slug", label: "Slug", placeholder: "lowercase_with_underscores" },
      {
        name: "category",
        label: "Category",
        type: "select",
        required: true,
        options: ["physical_server", "virtual_machine", "hypervisor", "vcenter", "datacenter", "cluster", "datastore", "storage_system", "storage_pool", "storage_volume", "network_switch", "firewall", "load_balancer", "router", "backup_appliance", "kubernetes_cluster", "kubernetes_node", "kubernetes_workload", "other"],
      },
      { name: "sortOrder", label: "Sort order", type: "number" },
      { name: "description", label: "Description" },
    ],
    columns: [
      { key: "name", label: "Name" },
      { key: "category", label: "Category", render: (row) => humanize(String(row.category)) },
      { key: "_count.assets", label: "Assets", render: (row) => String((row._count as AnyRecord)?.assets ?? 0) },
    ],
  },
  {
    key: "environments",
    title: "Environments",
    description: "Deployment tiers such as production, UAT and DR.",
    endpoint: "/reference/environments",
    queryKey: "environments",
    fields: [
      { name: "name", label: "Name", required: true },
      { name: "slug", label: "Slug", required: true },
      { name: "color", label: "Colour", type: "color", placeholder: "#64748b" },
      { name: "sortOrder", label: "Sort order", type: "number" },
      { name: "description", label: "Description" },
    ],
    columns: [
      { key: "name", label: "Name" },
      { key: "slug", label: "Slug" },
      { key: "color", label: "Colour" },
      { key: "_count.assets", label: "Assets", render: (row) => String((row._count as AnyRecord)?.assets ?? 0) },
    ],
  },
  {
    key: "locations",
    title: "Locations and racks",
    description: "Sites and racks used for physical placement.",
    endpoint: "/reference/locations",
    queryKey: "locations",
    fields: [
      { name: "name", label: "Name", required: true },
      { name: "code", label: "Code", required: true, placeholder: "DC1" },
      { name: "siteType", label: "Site type", placeholder: "datacenter" },
      { name: "city", label: "City" },
      { name: "country", label: "Country" },
      { name: "address", label: "Address" },
    ],
    columns: [
      { key: "name", label: "Name" },
      { key: "code", label: "Code" },
      { key: "city", label: "City" },
      { key: "racks", label: "Racks", render: (row) => String(((row.racks as AnyRecord[]) ?? []).length) },
    ],
  },
  {
    key: "operating-systems",
    title: "Operating systems",
    description: "Standard OS catalogue used for inventory normalisation.",
    endpoint: "/reference/operating-systems",
    queryKey: "operating-systems",
    fields: [
      { name: "name", label: "Name", required: true, placeholder: "Ubuntu" },
      { name: "version", label: "Version", required: true, placeholder: "24.04 LTS" },
      { name: "family", label: "Family", type: "select", options: ["linux", "windows", "unix", "other"] },
      { name: "vendor", label: "Vendor" },
    ],
    columns: [
      { key: "name", label: "Name" },
      { key: "version", label: "Version" },
      { key: "family", label: "Family", render: (row) => humanize(String(row.family)) },
      { key: "_count.assets", label: "Assets", render: (row) => String((row._count as AnyRecord)?.assets ?? 0) },
    ],
  },
];

export function ReferenceTab({ canManage }: { canManage: boolean }) {
  return (
    <div className="space-y-4">
      {SECTIONS.map((section) => (
        <ReferenceSection key={section.key} section={section} canManage={canManage} />
      ))}
    </div>
  );
}

function ReferenceSection({ section, canManage }: { section: SectionConfig; canManage: boolean }) {
  const queryClient = useQueryClient();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AnyRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AnyRecord | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rows = useQuery({
    queryKey: ["reference", section.queryKey],
    queryFn: () => api.get<{ data: ReferenceItem[] }>(section.endpoint),
  });

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    const payload = formToPayload(event.currentTarget);
    try {
      if (editing) await api.patch(`${section.endpoint}/${String(editing.id)}`, payload);
      else await api.post(section.endpoint, payload);
      toast.success(editing ? "Updated" : "Created");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["reference", section.queryKey] }),
        queryClient.invalidateQueries({ queryKey: ["reference"] }),
      ]);
      setFormOpen(false);
      setEditing(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to save");
    }
  };

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`${section.endpoint}/${id}`),
    onSuccess: async () => {
      toast.success("Deleted");
      setDeleteTarget(null);
      await queryClient.invalidateQueries({ queryKey: ["reference", section.queryKey] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  return (
    <SectionCard
      title={section.title}
      description={section.description}
      actions={
        canManage ? (
          <Button variant="outline" size="xs" onClick={() => { setEditing(null); setFormOpen(true); }}>
            <Plus className="h-3 w-3" /> Add
          </Button>
        ) : null
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-sm">
          <thead>
            <tr className="table-header">
              {section.columns.map((column) => <th key={column.key} className="px-2.5 py-2 font-semibold">{column.label}</th>)}
              {canManage ? <th className="px-2.5 py-2" /> : null}
            </tr>
          </thead>
          <tbody>
            {(rows.data?.data ?? []).map((row) => (
              <tr key={row.id}>
                {section.columns.map((column) => (
                  <td key={column.key} className="border-b border-slate-100 px-2.5 py-2 text-xs text-slate-700">
                    {column.render ? column.render(row as unknown as AnyRecord) : String((row as unknown as AnyRecord)[column.key] ?? "—")}
                  </td>
                ))}
                {canManage ? (
                  <td className="border-b border-slate-100 px-2.5 py-2 text-right">
                    <div className="flex justify-end gap-0.5">
                      <Button variant="ghost" size="icon-sm" onClick={() => { setEditing(row as unknown as AnyRecord); setFormOpen(true); }} aria-label="Edit">
                        <Pencil className="h-3 w-3 text-slate-400" />
                      </Button>
                      <Button variant="ghost" size="icon-sm" onClick={() => setDeleteTarget(row as unknown as AnyRecord)} aria-label="Delete">
                        <Trash2 className="h-3 w-3 text-slate-400" />
                      </Button>
                    </div>
                  </td>
                ) : null}
              </tr>
            ))}
            {(rows.data?.data ?? []).length === 0 ? (
              <tr><td colSpan={section.columns.length + (canManage ? 1 : 0)} className="px-3 py-6 text-center text-xs text-slate-500">No records.</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <Modal open={formOpen} onOpenChange={(open) => { setFormOpen(open); if (!open) { setEditing(null); setError(null); } }} title={`${editing ? "Edit" : "New"} ${section.title.toLowerCase()}`} footer={<><Button variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button><Button variant="primary" type="submit" form={`reference-${section.key}`}>{editing ? "Save" : "Create"}</Button></>}>
        <form id={`reference-${section.key}`} onSubmit={(event) => void save(event)} className="space-y-3">
          {error ? <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            {section.fields.map((field) => (
              <Field key={field.name} label={field.label} required={field.required}>
                {field.type === "select" ? (
                  <NativeSelect name={field.name} defaultValue={String(editing?.[field.name] ?? field.options?.[0] ?? "")}>
                    {(field.options ?? []).map((option) => <option key={option} value={option}>{humanize(option)}</option>)}
                  </NativeSelect>
                ) : (
                  <Input
                    name={field.name}
                    type={field.type === "number" ? "number" : field.type === "color" ? "text" : "text"}
                    required={field.required}
                    defaultValue={String(editing?.[field.name] ?? "")}
                    placeholder={field.placeholder}
                  />
                )}
              </Field>
            ))}
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete this record?"
        description="Records that are still referenced by assets cannot be deleted."
        confirmLabel="Delete"
        destructive
        loading={remove.isPending}
        onConfirm={() => deleteTarget && remove.mutate(String(deleteTarget.id))}
      />
    </SectionCard>
  );
}
