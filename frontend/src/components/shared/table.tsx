import * as React from "react";
import { ChevronDown, ChevronUp, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Checkbox, Skeleton } from "@/components/ui/primitives";
import { EmptyState, ErrorState } from "./states";

export interface Column<T> {
  key: string;
  header: string;
  render?: (row: T) => React.ReactNode;
  className?: string;
  headerClassName?: string;
  sortable?: boolean;
  align?: "left" | "right" | "center";
}

export interface SortState {
  field: string;
  direction: "asc" | "desc";
}

interface DataTableProps<T> {
  columns: Array<Column<T>>;
  rows: T[];
  getRowId: (row: T) => string;
  loading?: boolean;
  error?: Error | null;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
  emptyIcon?: React.ComponentType<{ className?: string }>;
  onRowClick?: (row: T) => void;
  selection?: {
    selected: Set<string>;
    onChange: (selected: Set<string>) => void;
    isSelectable?: (row: T) => boolean;
  };
  sort?: SortState | null;
  onSortChange?: (sort: SortState) => void;
  footer?: React.ReactNode;
  minWidth?: string;
}

export function DataTable<T>({
  columns,
  rows,
  getRowId,
  loading,
  error,
  onRetry,
  emptyTitle = "No records found",
  emptyDescription = "Adjust your filters or create a new record.",
  emptyAction,
  emptyIcon,
  onRowClick,
  selection,
  sort,
  onSortChange,
  footer,
  minWidth = "900px",
}: DataTableProps<T>) {
  const selectableRows = selection ? rows.filter((row) => selection.isSelectable?.(row) ?? true) : [];
  const allSelected =
    selection && selectableRows.length > 0 && selectableRows.every((row) => selection.selected.has(getRowId(row)));
  const someSelected = selection && selectableRows.some((row) => selection.selected.has(getRowId(row)));

  const toggleAll = () => {
    if (!selection) return;
    const next = new Set(selection.selected);
    if (allSelected) {
      for (const row of selectableRows) next.delete(getRowId(row));
    } else {
      for (const row of selectableRows) next.add(getRowId(row));
    }
    selection.onChange(next);
  };

  const toggleRow = (id: string) => {
    if (!selection) return;
    const next = new Set(selection.selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    selection.onChange(next);
  };

  if (error) {
    return <ErrorState error={error} onRetry={onRetry} />;
  }

  return (
    <div className="surface overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse" style={{ minWidth }}>
          <thead>
            <tr className="table-header">
              {selection ? (
                <th className="w-10 px-3 py-2.5">
                  <Checkbox
                    checked={allSelected ? true : someSelected ? "indeterminate" : false}
                    onCheckedChange={toggleAll}
                    aria-label="Select all rows"
                  />
                </th>
              ) : null}
              {columns.map((column) => {
                const isSorted = sort?.field === column.key;
                const sortable = column.sortable && onSortChange;
                return (
                  <th
                    key={column.key}
                    className={cn(
                      "px-3 py-2.5 font-semibold",
                      column.align === "right" && "text-right",
                      column.align === "center" && "text-center",
                      column.headerClassName,
                    )}
                  >
                    {sortable ? (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 hover:text-slate-800"
                        onClick={() =>
                          onSortChange({
                            field: column.key,
                            direction: isSorted && sort?.direction === "asc" ? "desc" : "asc",
                          })
                        }
                      >
                        {column.header}
                        {isSorted ? (
                          sort?.direction === "asc" ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )
                        ) : (
                          <ChevronsUpDown className="h-3 w-3 text-slate-300" />
                        )}
                      </button>
                    ) : (
                      column.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: 6 }).map((_, rowIndex) => (
                <tr key={`skeleton-${rowIndex}`}>
                  {selection ? (
                    <td className="px-3 py-3">
                      <Skeleton className="h-4 w-4" />
                    </td>
                  ) : null}
                  {columns.map((column) => (
                    <td key={column.key} className="px-3 py-3">
                      <Skeleton className="h-4 w-full max-w-[180px]" />
                    </td>
                  ))}
                </tr>
              ))
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length + (selection ? 1 : 0)}>
                  <EmptyState
                    title={emptyTitle}
                    description={emptyDescription}
                    action={emptyAction}
                    icon={emptyIcon}
                  />
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                const id = getRowId(row);
                return (
                  <tr
                    key={id}
                    className={cn(
                      "transition-colors hover:bg-slate-50/80",
                      onRowClick && "cursor-pointer",
                      selection?.selected.has(id) && "bg-brand-50/40",
                    )}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                  >
                    {selection ? (
                      <td className="px-3 py-3" onClick={(event) => event.stopPropagation()}>
                        <Checkbox
                          checked={selection.selected.has(id)}
                          onCheckedChange={() => toggleRow(id)}
                          disabled={selection.isSelectable ? !selection.isSelectable(row) : false}
                          aria-label="Select row"
                        />
                      </td>
                    ) : null}
                    {columns.map((column) => (
                      <td
                        key={column.key}
                        className={cn(
                          "table-cell",
                          column.align === "right" && "text-right",
                          column.align === "center" && "text-center",
                          column.className,
                        )}
                      >
                        {column.render ? column.render(row) : String((row as Record<string, unknown>)[column.key] ?? "—")}
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {footer}
    </div>
  );
}

export function TableFooter({
  page,
  pageSize,
  total,
  totalPages,
  onPageChange,
  onPageSizeChange,
  selectionCount,
}: {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  selectionCount?: number;
}) {
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  return (
    <div className="flex flex-col gap-3 border-t border-slate-100 px-4 py-3 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-3">
        <span>
          Showing <span className="font-medium text-slate-700">{from}</span>–<span className="font-medium text-slate-700">{to}</span> of{" "}
          <span className="font-medium text-slate-700">{total}</span>
        </span>
        {selectionCount ? <span className="rounded bg-brand-50 px-2 py-0.5 font-medium text-brand-700">{selectionCount} selected</span> : null}
      </div>
      <div className="flex items-center gap-2">
        {onPageSizeChange ? (
          <select
            className="h-7 rounded-md border border-slate-300 bg-white px-1.5 text-xs"
            value={pageSize}
            onChange={(event) => onPageSizeChange(Number(event.target.value))}
            aria-label="Rows per page"
          >
            {[10, 25, 50, 100].map((size) => (
              <option key={size} value={size}>
                {size} / page
              </option>
            ))}
          </select>
        ) : null}
        <button
          type="button"
          className="rounded-md border border-slate-300 bg-white px-2 py-1 font-medium text-slate-600 disabled:opacity-40"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          Previous
        </button>
        <span className="px-1">
          Page {page} of {totalPages}
        </span>
        <button
          type="button"
          className="rounded-md border border-slate-300 bg-white px-2 py-1 font-medium text-slate-600 disabled:opacity-40"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next
        </button>
      </div>
    </div>
  );
}
