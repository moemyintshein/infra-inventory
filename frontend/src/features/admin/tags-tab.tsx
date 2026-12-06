import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Tag as TagIcon, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button, Field, Input, Textarea } from "@/components/ui/primitives";
import { ConfirmDialog, Modal } from "@/components/ui/dialog";
import { SectionCard } from "@/components/shared/common";
import type { Tag } from "@/lib/types";

interface TagForm {
  name: string;
  color: string;
  description: string;
}

const EMPTY: TagForm = { name: "", color: "#2563eb", description: "" };

export function TagsTab({ canManage }: { canManage: boolean }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Tag | null>(null);
  const [form, setForm] = useState<TagForm>(EMPTY);
  const [deleteTarget, setDeleteTarget] = useState<Tag | null>(null);
  const [error, setError] = useState<string | null>(null);

  const tags = useQuery({
    queryKey: ["tags"],
    queryFn: () => api.get<{ data: Tag[] }>("/tags"),
  });

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY);
    setError(null);
    setOpen(true);
  };

  const openEdit = (tag: Tag) => {
    setEditing(tag);
    setForm({ name: tag.name, color: tag.color ?? "#2563eb", description: tag.description ?? "" });
    setError(null);
    setOpen(true);
  };

  const save = useMutation({
    mutationFn: () => {
      const payload = { name: form.name, color: form.color, description: form.description || null };
      return editing ? api.patch(`/tags/${editing.id}`, payload) : api.post("/tags", payload);
    },
    onSuccess: async () => {
      toast.success(editing ? "Tag updated" : "Tag created");
      setOpen(false);
      setEditing(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tags"] }),
        queryClient.invalidateQueries({ queryKey: ["assets"] }),
      ]);
    },
    onError: (caught) => setError(caught instanceof Error ? caught.message : "Unable to save tag"),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/tags/${id}`),
    onSuccess: async () => {
      toast.success("Tag deleted");
      setDeleteTarget(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["tags"] }),
        queryClient.invalidateQueries({ queryKey: ["assets"] }),
      ]);
    },
    onError: (caught: Error) => toast.error(caught.message),
  });

  return (
    <SectionCard
      title="Tags"
      description="Cross-cutting labels for assets, applications, documents and services."
      actions={
        canManage ? (
          <Button variant="outline" size="xs" onClick={openCreate}>
            <Plus className="h-3 w-3" /> New tag
          </Button>
        ) : null
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="table-header">
              <th className="px-2.5 py-2 text-left font-semibold">Tag</th>
              <th className="px-2.5 py-2 text-left font-semibold">Slug</th>
              <th className="px-2.5 py-2 text-left font-semibold">Description</th>
              <th className="px-2.5 py-2 text-left font-semibold">Assignments</th>
              {canManage ? <th className="px-2.5 py-2" /> : null}
            </tr>
          </thead>
          <tbody>
            {(tags.data?.data ?? []).map((tag) => (
              <tr key={tag.id}>
                <td className="border-b border-slate-100 px-2.5 py-2">
                  <span className="inline-flex items-center gap-2 text-xs font-medium text-slate-800">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: tag.color ?? "#94a3b8" }} />
                    {tag.name}
                  </span>
                </td>
                <td className="border-b border-slate-100 px-2.5 py-2 font-mono text-[11px] text-slate-500">{tag.slug}</td>
                <td className="border-b border-slate-100 px-2.5 py-2 text-xs text-slate-600">{tag.description ?? "—"}</td>
                <td className="border-b border-slate-100 px-2.5 py-2 text-xs text-slate-600">{tag.usageCount ?? 0}</td>
                {canManage ? (
                  <td className="border-b border-slate-100 px-2.5 py-2 text-right">
                    <div className="flex justify-end gap-0.5">
                      <Button variant="ghost" size="icon-sm" onClick={() => openEdit(tag)} aria-label="Edit tag">
                        <Pencil className="h-3 w-3 text-slate-400" />
                      </Button>
                      <Button variant="ghost" size="icon-sm" onClick={() => setDeleteTarget(tag)} aria-label="Delete tag">
                        <Trash2 className="h-3 w-3 text-slate-400" />
                      </Button>
                    </div>
                  </td>
                ) : null}
              </tr>
            ))}
            {(tags.data?.data ?? []).length === 0 ? (
              <tr>
                <td colSpan={canManage ? 5 : 4} className="px-3 py-8 text-center text-xs text-slate-500">
                  <TagIcon className="mx-auto mb-2 h-5 w-5 text-slate-300" />
                  No tags yet. Create one to start classifying inventory.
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
        title={editing ? "Edit tag" : "New tag"}
        description="Tag names are unique and case-insensitive."
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              size="sm"
              loading={save.isPending}
              disabled={!form.name.trim()}
              onClick={() => {
                setError(null);
                save.mutate();
              }}
            >
              {editing ? "Save changes" : "Create tag"}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Name" required>
            <Input value={form.name} maxLength={60} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Production" />
          </Field>
          <Field label="Colour">
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={form.color}
                onChange={(event) => setForm({ ...form, color: event.target.value })}
                className="h-9 w-12 cursor-pointer rounded border border-slate-300 bg-white p-1"
                aria-label="Tag colour"
              />
              <Input value={form.color} onChange={(event) => setForm({ ...form, color: event.target.value })} className="font-mono text-xs" />
            </div>
          </Field>
          <Field label="Description" hint="Optional context shown in the tag picker.">
            <Textarea
              value={form.description}
              maxLength={250}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
              className="min-h-[60px]"
            />
          </Field>
          {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(next) => !next && setDeleteTarget(null)}
        title="Delete this tag?"
        description={
          deleteTarget
            ? `${deleteTarget.name} will be removed from all ${deleteTarget.usageCount ?? 0} assignment(s). This cannot be undone.`
            : ""
        }
        confirmLabel="Delete tag"
        destructive
        loading={remove.isPending}
        onConfirm={() => deleteTarget && remove.mutate(deleteTarget.id)}
      />
    </SectionCard>
  );
}
