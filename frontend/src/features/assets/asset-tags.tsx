import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Tags } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button, Checkbox } from "@/components/ui/primitives";
import { Modal } from "@/components/ui/dialog";
import { SectionCard } from "@/components/shared/common";
import type { AssetRow, Tag } from "@/lib/types";

export function TagBadge({ tag }: { tag: Tag }) {
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
      style={{
        borderColor: `${tag.color ?? "#cbd5e1"}55`,
        backgroundColor: `${tag.color ?? "#f1f5f9"}18`,
        color: tag.color ?? "#475569",
      }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: tag.color ?? "#94a3b8" }} />
      {tag.name}
    </span>
  );
}

export function EntityTagsCard({
  entityType,
  entityId,
  assigned,
  canEdit,
  invalidateKeys,
}: {
  entityType: "asset" | "application" | "document" | "service";
  entityId: string;
  assigned: Tag[];
  canEdit: boolean;
  invalidateKeys: string[][];
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);

  const tags = useQuery({
    queryKey: ["tags"],
    queryFn: () => api.get<{ data: Tag[] }>("/tags"),
    staleTime: 60_000,
  });

  useEffect(() => {
    if (open) setSelected(assigned.map((tag) => tag.id));
  }, [open, assigned]);

  const save = useMutation({
    mutationFn: () => api.put<{ data: Tag[] }>(`/tags/${entityType}/${entityId}`, { tagIds: selected }),
    onSuccess: async () => {
      toast.success("Tags updated");
      setOpen(false);
      await Promise.all([
        ...invalidateKeys.map((key) => queryClient.invalidateQueries({ queryKey: key })),
        queryClient.invalidateQueries({ queryKey: ["tags"] }),
      ]);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  return (
    <SectionCard
      title="Tags"
      description="Cross-cutting labels for reporting and automation."
      actions={
        canEdit ? (
          <Button variant="outline" size="xs" onClick={() => setOpen(true)}>
            <Tags className="h-3 w-3" /> Edit
          </Button>
        ) : null
      }
    >
      {assigned.length === 0 ? (
        <p className="text-xs text-slate-500">No tags assigned.</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {assigned.map((tag) => (
            <TagBadge key={tag.id} tag={tag} />
          ))}
        </div>
      )}

      <Modal
        open={open}
        onOpenChange={setOpen}
        title="Assign tags"
        description="Tags apply to assets, applications, documents and services."
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
            <Button size="sm" loading={save.isPending} onClick={() => save.mutate()}>Save tags</Button>
          </>
        }
      >
        {(tags.data?.data ?? []).length === 0 ? (
          <p className="text-xs text-slate-500">
            No tags exist yet. Create tags in Administration → Tags.
          </p>
        ) : (
          <div className="grid max-h-80 gap-1 overflow-y-auto sm:grid-cols-2">
            {(tags.data?.data ?? []).map((tag) => (
              <label key={tag.id} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-2 text-xs hover:bg-slate-50">
                <Checkbox
                  checked={selected.includes(tag.id)}
                  onCheckedChange={(checked) =>
                    setSelected((current) =>
                      checked === true ? [...current, tag.id] : current.filter((id) => id !== tag.id),
                    )
                  }
                />
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: tag.color ?? "#94a3b8" }} />
                <span className="truncate font-medium text-slate-700">{tag.name}</span>
                {tag.description ? <span className="ml-auto truncate text-[10px] text-slate-400">{tag.description}</span> : null}
              </label>
            ))}
          </div>
        )}
      </Modal>
    </SectionCard>
  );
}

export function AssetTagsCard({ asset, canEdit }: { asset: AssetRow; canEdit: boolean }) {
  return (
    <EntityTagsCard
      entityType="asset"
      entityId={asset.id}
      assigned={(asset.tags as Tag[] | undefined) ?? []}
      canEdit={canEdit}
      invalidateKeys={[["asset", asset.id], ["assets"]]}
    />
  );
}
