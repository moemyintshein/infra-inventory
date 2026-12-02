import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Download, Eye, Pencil, Paperclip, Save, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { api, downloadFile } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDateTime, humanize } from "@/lib/utils";
import { renderMarkdown } from "@/lib/markdown";
import { PageHeader, SectionCard, StatusBadge } from "@/components/shared/common";
import { LoadingState } from "@/components/shared/states";
import { Button, Field, Input, Textarea } from "@/components/ui/primitives";
import { NativeSelect } from "@/components/ui/select";

type AnyRecord = Record<string, unknown>;

interface DocumentDetail {
  id: string;
  title: string;
  category: string;
  content: string;
  tags: string[];
  version: number;
  isPublic: boolean;
  updatedAt: string;
  createdAt: string;
  owner: { id: string; email: string; firstName: string; lastName: string } | null;
  environment: { id: string; name: string } | null;
  relatedAsset: { id: string; hostname: string; displayName: string | null } | null;
  versions: Array<{ id: string; version: number; title: string; changeNote: string | null; createdAt: string; createdBy: { email: string } | null; content: string }>;
  attachments: AnyRecord[];
}

const CATEGORIES = [
  "server_configuration",
  "application_configuration",
  "storage_configuration",
  "network_configuration",
  "troubleshooting",
  "sop",
  "backup_procedure",
  "recovery_procedure",
  "maintenance_procedure",
  "other",
];

export function DocumentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("other");
  const [tags, setTags] = useState("");
  const [content, setContent] = useState("");
  const [changeNote, setChangeNote] = useState("");
  const [uploading, setUploading] = useState(false);

  const document = useQuery({
    queryKey: ["document", id],
    queryFn: () => api.get<{ data: DocumentDetail }>(`/documents/${id}`),
    enabled: Boolean(id),
  });

  const data = document.data?.data;

  useEffect(() => {
    if (data) {
      setTitle(data.title);
      setCategory(data.category);
      setTags(data.tags.join(", "));
      setContent(data.content);
    }
  }, [data]);

  const save = useMutation({
    mutationFn: () =>
      api.patch(`/documents/${id}`, {
        title,
        category,
        tags: tags.split(",").map((tag) => tag.trim()).filter(Boolean),
        content,
        changeNote: changeNote || undefined,
      }),
    onSuccess: async () => {
      toast.success("Document saved — a new version was recorded");
      setEditing(false);
      setChangeNote("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["document", id] }),
        queryClient.invalidateQueries({ queryKey: ["documents"] }),
      ]);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const removeAttachment = useMutation({
    mutationFn: (attachmentId: string) => api.delete(`/documents/${id}/attachments/${attachmentId}`),
    onSuccess: async () => {
      toast.success("Attachment removed");
      await queryClient.invalidateQueries({ queryKey: ["document", id] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const preview = useMemo(() => renderMarkdown(content), [content]);

  const upload = async (file: File) => {
    setUploading(true);
    const form = new FormData();
    form.append("file", file);
    try {
      await api.upload(`/documents/${id}/attachments`, form);
      toast.success("Attachment uploaded");
      await queryClient.invalidateQueries({ queryKey: ["document", id] });
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setUploading(false);
    }
  };

  if (document.isLoading) return <LoadingState label="Loading document…" />;
  if (document.isError || !data) return <div className="surface p-8 text-center text-sm text-slate-600">Document not found.</div>;

  return (
    <div>
      <PageHeader
        title={data.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status="active" label={humanize(data.category)} />
            <span className="text-xs text-slate-500">v{data.version}</span>
            {data.relatedAsset ? (
              <span className="text-xs text-slate-500">
                Linked to{" "}
                <button type="button" className="text-brand-600 hover:underline" onClick={() => navigate(`/assets/${data.relatedAsset!.id}`)}>
                  {data.relatedAsset.displayName ?? data.relatedAsset.hostname}
                </button>
              </span>
            ) : null}
            {data.environment ? <span className="text-xs text-slate-500">{data.environment.name}</span> : null}
          </span>
        }
        breadcrumbs={[{ label: "Documentation", href: "/documentation" }, { label: data.title }]}
        actions={
          <>
            <Button variant="ghost" size="sm" onClick={() => navigate("/documentation")}>
              <ArrowLeft className="h-3.5 w-3.5" /> Back
            </Button>
            {hasPermission("document:write") ? (
              editing ? (
                <Button variant="primary" size="sm" loading={save.isPending} onClick={() => save.mutate()}>
                  <Save className="h-3.5 w-3.5" /> Save version
                </Button>
              ) : (
                <Button variant="primary" size="sm" onClick={() => setEditing(true)}>
                  <Pencil className="h-3.5 w-3.5" /> Edit
                </Button>
              )
            ) : null}
          </>
        }
        meta={
          <>
            <span>Owner: {data.owner?.email ?? "unassigned"}</span>
            <span>·</span>
            <span>Updated {formatDateTime(data.updatedAt)}</span>
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <SectionCard
          title={editing ? "Edit document" : "Document"}
          description={editing ? "Markdown supported. Saving creates a new version." : undefined}
          actions={
            editing ? (
              <Button variant="ghost" size="xs" onClick={() => setEditing(false)}>Cancel</Button>
            ) : (
              <span className="flex items-center gap-1 text-[11px] text-slate-400"><Eye className="h-3 w-3" /> Markdown preview</span>
            )
          }
        >
          {editing ? (
            <div className="space-y-3">
              <Field label="Title"><Input value={title} onChange={(event) => setTitle(event.target.value)} /></Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Category">
                  <NativeSelect value={category} onChange={(event) => setCategory(event.target.value)}>
                    {CATEGORIES.map((value) => <option key={value} value={value}>{humanize(value)}</option>)}
                  </NativeSelect>
                </Field>
                <Field label="Tags" hint="Comma separated"><Input value={tags} onChange={(event) => setTags(event.target.value)} /></Field>
              </div>
              <Field label="Content">
                <Textarea value={content} onChange={(event) => setContent(event.target.value)} rows={18} className="font-mono text-xs leading-5" />
              </Field>
              <Field label="Change note">
                <Input value={changeNote} onChange={(event) => setChangeNote(event.target.value)} placeholder="What changed in this version?" />
              </Field>
            </div>
          ) : (
            <div className="prose-doc max-w-none" dangerouslySetInnerHTML={{ __html: preview || "<p>This document is empty.</p>" }} />
          )}
        </SectionCard>

        <div className="space-y-4">
          <SectionCard title="Metadata">
            <dl className="space-y-2 text-xs">
              <div className="flex justify-between"><dt className="text-slate-400">Created</dt><dd className="text-slate-700">{formatDateTime(data.createdAt)}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-400">Updated</dt><dd className="text-slate-700">{formatDateTime(data.updatedAt)}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-400">Version</dt><dd className="text-slate-700">v{data.version}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-400">Visibility</dt><dd className="text-slate-700">{data.isPublic ? "All signed-in users" : "Owner and administrators"}</dd></div>
            </dl>
            {data.tags.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-1 border-t border-slate-100 pt-2">
                {data.tags.map((tag) => <span key={tag} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">{tag}</span>)}
              </div>
            ) : null}
          </SectionCard>

          <SectionCard title="Attachments" description={`${data.attachments.length} file(s)`}>
            {hasPermission("document:write") ? (
              <label className="mb-2 flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-xs text-slate-500 hover:bg-slate-50">
                <Upload className="h-3.5 w-3.5" /> {uploading ? "Uploading…" : "Upload attachment"}
                <input
                  type="file"
                  className="hidden"
                  disabled={uploading}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void upload(file);
                    event.target.value = "";
                  }}
                />
              </label>
            ) : null}
            <ul className="divide-y divide-slate-100">
              {data.attachments.map((attachment) => (
                <li key={String(attachment.id)} className="flex items-center justify-between gap-2 py-1.5">
                  <button
                    type="button"
                    className="flex min-w-0 items-center gap-1.5 text-left text-xs text-slate-700 hover:text-brand-600"
                    onClick={() => void downloadFile(`/documents/${id}/attachments/${String(attachment.id)}/download`)}
                  >
                    <Paperclip className="h-3 w-3 shrink-0 text-slate-400" />
                    <span className="truncate">{String(attachment.filename)}</span>
                  </button>
                  <div className="flex shrink-0 items-center gap-1">
                    <Download className="h-3 w-3 text-slate-300" />
                    {hasPermission("document:delete") ? (
                      <Button variant="ghost" size="icon-sm" onClick={() => removeAttachment.mutate(String(attachment.id))} aria-label="Remove attachment">
                        <Trash2 className="h-3 w-3 text-slate-400" />
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
              {data.attachments.length === 0 ? <li className="py-4 text-center text-xs text-slate-500">No attachments.</li> : null}
            </ul>
          </SectionCard>

          <SectionCard title="Version history" description={`${data.versions.length} saved version(s)`}>
            <ul className="max-h-64 space-y-2 overflow-y-auto">
              {data.versions.map((version) => (
                <li key={version.id} className="rounded-lg border border-slate-200 px-2 py-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-slate-700">v{version.version}</span>
                    <span className="text-slate-400">{formatDateTime(version.createdAt)}</span>
                  </div>
                  <p className="text-[11px] text-slate-500">{version.changeNote ?? "No change note"}</p>
                  <p className="text-[10px] text-slate-400">by {version.createdBy?.email ?? "system"}</p>
                </li>
              ))}
            </ul>
          </SectionCard>
        </div>
      </div>
    </div>
  );
}
