import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Eye, FileUp, Paperclip, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api, downloadFile, openFile } from "@/lib/api";
import { formatBytes, formatDateTime } from "@/lib/utils";
import { Button } from "@/components/ui/primitives";
import { ConfirmDialog } from "@/components/ui/dialog";
import { SectionCard } from "@/components/shared/common";

interface Attachment {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  uploadedBy?: { firstName: string; lastName: string; email: string } | null;
}

export function AssetAttachments({ assetId, canWrite }: { assetId: string; canWrite: boolean }) {
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [deleteTarget, setDeleteTarget] = useState<Attachment | null>(null);

  const attachments = useQuery({
    queryKey: ["asset-attachments", assetId],
    queryFn: () => api.get<{ data: Attachment[] }>(`/assets/${assetId}/attachments`),
  });

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["asset-attachments", assetId] }),
      queryClient.invalidateQueries({ queryKey: ["asset", assetId] }),
    ]);
  };

  const upload = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append("file", file);
      return api.upload(`/assets/${assetId}/attachments`, form);
    },
    onSuccess: async () => {
      toast.success("Attachment uploaded");
      await invalidate();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const remove = useMutation({
    mutationFn: (attachment: Attachment) => api.delete(`/assets/${assetId}/attachments/${attachment.id}`),
    onSuccess: async () => {
      toast.success("Attachment deleted");
      setDeleteTarget(null);
      await invalidate();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const rows = attachments.data?.data ?? [];

  return (
    <SectionCard
      title="Attachments"
      description="Purchase invoices, support contracts, diagrams and other files linked to this asset."
      actions={
        canWrite ? (
          <>
            <input
              ref={inputRef}
              type="file"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) upload.mutate(file);
                event.target.value = "";
              }}
            />
            <Button variant="outline" size="xs" loading={upload.isPending} onClick={() => inputRef.current?.click()}>
              <FileUp className="h-3 w-3" /> Upload
            </Button>
          </>
        ) : null
      }
    >
      {rows.length === 0 ? (
        <div className="py-6 text-center">
          <Paperclip className="mx-auto mb-2 h-5 w-5 text-slate-300" />
          <p className="text-xs text-slate-500">No attachments uploaded.</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="table-header">
                <th className="px-2.5 py-2 text-left font-semibold">File</th>
                <th className="px-2.5 py-2 text-left font-semibold">Size</th>
                <th className="px-2.5 py-2 text-left font-semibold">Uploaded</th>
                <th className="px-2.5 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((attachment) => (
                <tr key={attachment.id}>
                  <td className="border-b border-slate-100 px-2.5 py-2">
                    <p className="max-w-[280px] truncate text-xs font-medium text-slate-800">{attachment.filename}</p>
                    <p className="text-[10px] text-slate-400">{attachment.mimeType}</p>
                  </td>
                  <td className="border-b border-slate-100 px-2.5 py-2 text-xs text-slate-600">{formatBytes(attachment.sizeBytes)}</td>
                  <td className="border-b border-slate-100 px-2.5 py-2 text-xs text-slate-500">
                    {formatDateTime(attachment.createdAt)}
                    {attachment.uploadedBy ? <span className="block text-[10px] text-slate-400">{attachment.uploadedBy.email}</span> : null}
                  </td>
                  <td className="border-b border-slate-100 px-2.5 py-2 text-right">
                    <div className="flex justify-end gap-0.5">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Preview attachment"
                        title="Preview"
                        onClick={() => void openFile(`/assets/${assetId}/attachments/${attachment.id}/download`).catch((error: Error) => toast.error(error.message))}
                      >
                        <Eye className="h-3.5 w-3.5 text-slate-400" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Download attachment"
                        title="Download"
                        onClick={() => void downloadFile(`/assets/${assetId}/attachments/${attachment.id}/download`).catch((error: Error) => toast.error(error.message))}
                      >
                        <Download className="h-3.5 w-3.5 text-slate-400" />
                      </Button>
                      {canWrite ? (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Delete attachment"
                          title="Delete"
                          onClick={() => setDeleteTarget(attachment)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-slate-400" />
                        </Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete this attachment?"
        description={deleteTarget ? `${deleteTarget.filename} will be removed permanently.` : ""}
        confirmLabel="Delete"
        destructive
        loading={remove.isPending}
        onConfirm={() => deleteTarget && remove.mutate(deleteTarget)}
      />
    </SectionCard>
  );
}
