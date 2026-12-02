import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, FileText, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api, type ListResponse } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate, humanize } from "@/lib/utils";
import { formToPayload } from "@/lib/forms";
import { DataTable, TableFooter, type Column } from "@/components/shared/table";
import { FilterBar, PageHeader, SearchInput } from "@/components/shared/common";
import { Button, Field, Input, Textarea } from "@/components/ui/primitives";
import { Modal, ConfirmDialog } from "@/components/ui/dialog";
import { FilterSelect, NativeSelect } from "@/components/ui/select";
import type { ReferenceItem } from "@/lib/types";

interface DocumentRow {
  id: string;
  title: string;
  category: string;
  tags: string[];
  updatedAt: string;
  version: number;
  owner: { id: string; email: string } | null;
  relatedAsset: { id: string; hostname: string; displayName: string | null } | null;
  environment: { id: string; name: string } | null;
  _count?: { versions: number; attachments: number };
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

export function DocumentationPage() {
  const { hasPermission } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [formOpen, setFormOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DocumentRow | null>(null);
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);

  const assets = useQuery({
    queryKey: ["assets", "lookup"],
    queryFn: () => api.get<{ data: Array<{ id: string; hostname: string; displayName: string | null }> }>("/assets/lookup"),
    enabled: formOpen,
  });
  const environments = useQuery({
    queryKey: ["reference", "environments"],
    queryFn: () => api.get<{ data: ReferenceItem[] }>("/reference/environments"),
    staleTime: 5 * 60_000,
    enabled: formOpen,
  });

  const filters = { page, pageSize, q: q || undefined, category: category === "all" ? undefined : category };
  const documents = useQuery({
    queryKey: ["documents", filters],
    queryFn: () => api.get<ListResponse<DocumentRow>>("/documents", filters),
  });

  useEffect(() => {
    if (searchParams.get("new") === "1" && hasPermission("document:write")) {
      setTitle("");
      setFormOpen(true);
      searchParams.delete("new");
      setSearchParams(searchParams, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const createDocument = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    const payload = formToPayload(event.currentTarget);
    payload.tags = String(payload.tags ?? "")
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean);
    try {
      const response = await api.post<{ data: { id: string } }>("/documents", payload);
      toast.success("Document created");
      await queryClient.invalidateQueries({ queryKey: ["documents"] });
      setFormOpen(false);
      navigate(`/documentation/${response.data.id}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to create the document");
    }
  };

  const deleteDocument = useMutation({
    mutationFn: (id: string) => api.delete(`/documents/${id}`),
    onSuccess: async () => {
      toast.success("Document archived");
      setDeleteTarget(null);
      await queryClient.invalidateQueries({ queryKey: ["documents"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const columns: Array<Column<DocumentRow>> = [
    {
      key: "title",
      header: "Document",
      render: (document) => (
        <div>
          <Link to={`/documentation/${document.id}`} className="font-medium text-slate-900 hover:text-brand-600 hover:underline">
            {document.title}
          </Link>
          <p className="text-[11px] text-slate-400">
            {document.relatedAsset ? `Asset: ${document.relatedAsset.displayName ?? document.relatedAsset.hostname}` : "General documentation"}
          </p>
        </div>
      ),
    },
    { key: "category", header: "Category", render: (document) => <span className="text-xs text-slate-600">{humanize(document.category)}</span> },
    {
      key: "tags",
      header: "Tags",
      render: (document) => (
        <div className="flex flex-wrap gap-1">
          {document.tags.slice(0, 3).map((tag) => (
            <span key={tag} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">{tag}</span>
          ))}
          {document.tags.length > 3 ? <span className="text-[10px] text-slate-400">+{document.tags.length - 3}</span> : null}
        </div>
      ),
    },
    { key: "version", header: "Version", render: (document) => <span className="text-xs text-slate-600">v{document.version}</span> },
    { key: "environment", header: "Environment", render: (document) => <span className="text-xs text-slate-600">{document.environment?.name ?? "—"}</span> },
    { key: "updatedAt", header: "Updated", render: (document) => <span className="text-xs text-slate-500">{formatDate(document.updatedAt, "dd MMM yyyy")}</span> },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (document) =>
        hasPermission("document:delete") ? (
          <div onClick={(event) => event.stopPropagation()}>
            <Button variant="ghost" size="icon-sm" onClick={() => setDeleteTarget(document)} aria-label="Archive document">
              <Trash2 className="h-3.5 w-3.5 text-slate-400" />
            </Button>
          </div>
        ) : null,
    },
  ];

  return (
    <div>
      <PageHeader
        title="Documentation"
        description="Runbooks, configurations and procedures linked to the infrastructure they describe."
        breadcrumbs={[{ label: "CMDB" }, { label: "Documentation" }]}
        actions={
          hasPermission("document:write") ? (
            <Button variant="primary" size="sm" onClick={() => { setTitle(""); setFormOpen(true); }}>
              <Plus className="h-3.5 w-3.5" /> New document
            </Button>
          ) : null
        }
      />

      <FilterBar className="mb-3">
        <SearchInput value={q} onChange={(value) => { setQ(value); setPage(1); }} placeholder="Search title, content or tags…" className="w-full sm:w-72" />
        <FilterSelect value={category} onValueChange={(value) => { setCategory(value); setPage(1); }} placeholder="All categories" options={CATEGORIES.map((value) => ({ value, label: humanize(value) }))} />
      </FilterBar>

      <DataTable
        columns={columns}
        rows={documents.data?.data ?? []}
        getRowId={(document) => document.id}
        loading={documents.isLoading}
        error={documents.error as Error | null}
        onRetry={() => void documents.refetch()}
        onRowClick={(document) => navigate(`/documentation/${document.id}`)}
        emptyTitle="No documentation"
        emptyDescription="Capture runbooks and configuration notes so knowledge stays with the infrastructure."
        emptyIcon={BookOpen}
        emptyAction={hasPermission("document:write") ? <Button variant="primary" size="sm" onClick={() => setFormOpen(true)}><Plus className="h-3.5 w-3.5" /> New document</Button> : undefined}
        footer={
          documents.data?.meta ? (
            <TableFooter page={documents.data.meta.page} pageSize={documents.data.meta.pageSize} total={documents.data.meta.total} totalPages={documents.data.meta.totalPages} onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} />
          ) : null
        }
      />

      <Modal open={formOpen} onOpenChange={setFormOpen} title="New document" description="Create a Markdown document and link it to an asset." footer={<><Button variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button><Button variant="primary" type="submit" form="document-create">Create and edit</Button></>}>
        <form id="document-create" onSubmit={(event) => void createDocument(event)} className="space-y-3">
          {error ? <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
          <Field label="Title" required><Input name="title" required value={title} onChange={(event) => setTitle(event.target.value)} /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Category">
              <NativeSelect name="category" defaultValue="other">
                {CATEGORIES.map((value) => <option key={value} value={value}>{humanize(value)}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Tags" hint="Comma separated"><Input name="tags" placeholder="payroll, recovery" /></Field>
            <Field label="Related asset">
              <NativeSelect name="relatedAssetId" defaultValue={searchParams.get("assetId") ?? ""}>
                <option value="">None</option>
                {(assets.data?.data ?? []).map((asset) => <option key={asset.id} value={asset.id}>{asset.hostname}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Environment">
              <NativeSelect name="environmentId" defaultValue="">
                <option value="">None</option>
                {(environments.data?.data ?? []).map((environment) => <option key={environment.id} value={environment.id}>{environment.name}</option>)}
              </NativeSelect>
            </Field>
          </div>
          <Field label="Initial content">
            <Textarea name="content" rows={6} placeholder="# Overview&#10;&#10;Describe the procedure…" />
          </Field>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Archive this document?"
        description={deleteTarget ? `${deleteTarget.title} will be soft-deleted. Version history is retained.` : ""}
        confirmLabel="Archive document"
        destructive
        loading={deleteDocument.isPending}
        onConfirm={() => deleteTarget && deleteDocument.mutate(deleteTarget.id)}
      />

      <p className="mt-4 flex items-center gap-1.5 text-[11px] text-slate-400">
        <FileText className="h-3 w-3" /> Every save creates a new version so changes can be reviewed and restored.
      </p>
    </div>
  );
}
