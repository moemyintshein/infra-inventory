import { useState } from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { downloadFile } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/primitives";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/overlays";

export type ExportFormat = "csv" | "xlsx";

export type ExportQuery = Record<string, string | number | boolean | undefined | null>;

interface ExportMenuProps {
  /** API path that streams the export, e.g. `/export/storage-systems`. */
  path: string;
  /** Active list filters. Pagination keys should be omitted by the caller. */
  query?: ExportQuery;
  /** Menu trigger label, defaults to “Export”. */
  label?: string;
  disabled?: boolean;
}

/** CSV/XLSX download menu shared by every inventory list page. */
export function ExportMenu({ path, query, label = "Export", disabled }: ExportMenuProps) {
  const { hasPermission } = useAuth();
  const [pending, setPending] = useState<ExportFormat | null>(null);

  if (!hasPermission("export:run")) return null;

  const run = async (format: ExportFormat) => {
    setPending(format);
    try {
      await downloadFile(path, { ...query, format });
    } catch (error) {
      toast.error((error as Error).message || "Unable to export");
    } finally {
      setPending(null);
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" disabled={disabled || pending !== null}>
          <Download className="h-3.5 w-3.5" /> {label}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuLabel>Export</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => void run("csv")}>Export CSV</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void run("xlsx")}>Export XLSX</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
