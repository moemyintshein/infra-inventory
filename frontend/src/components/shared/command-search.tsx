import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Search, CornerDownLeft, Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import { useDebouncedValue } from "./common";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/search-dialog";
import { StatusBadge } from "./common";
import { cn } from "@/lib/utils";

interface SearchHit {
  id: string;
  title: string;
  subtitle: string;
  href: string;
  badge?: string;
}

interface SearchGroup {
  key: string;
  label: string;
  total: number;
  items: SearchHit[];
}

export function CommandSearch({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [query, setQuery] = useState("");
  const [groups, setGroups] = useState<SearchGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const debounced = useDebouncedValue(query, 250);
  const navigate = useNavigate();

  useEffect(() => {
    if (!open) {
      setQuery("");
      setGroups([]);
      setActiveIndex(0);
    }
  }, [open]);

  useEffect(() => {
    let cancelled = false;
    if (debounced.trim().length < 2) {
      setGroups([]);
      setError(null);
      return;
    }
    setLoading(true);
    api
      .get<{ data: { groups: SearchGroup[]; tookMs: number } }>("/search", { q: debounced.trim(), perGroup: 6 })
      .then((response) => {
        if (!cancelled) {
          setGroups(response.data.groups);
          setActiveIndex(0);
          setError(null);
        }
      })
      .catch((caught: Error) => {
        if (!cancelled) setError(caught.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debounced]);

  const flat = groups.flatMap((group) => group.items);

  const go = (href: string) => {
    onOpenChange(false);
    navigate(href);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle className="sr-only">Global search</DialogTitle>
        <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
          <Search className="h-4 w-4 text-slate-400" />
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setActiveIndex((index) => Math.min(index + 1, flat.length - 1));
              }
              if (event.key === "ArrowUp") {
                event.preventDefault();
                setActiveIndex((index) => Math.max(index - 1, 0));
              }
              if (event.key === "Enter" && flat[activeIndex]) {
                go(flat[activeIndex].href);
              }
            }}
            placeholder="Search assets, IP addresses, applications, ports, documents…"
            className="w-full bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400"
          />
          {loading ? <Loader2 className="h-4 w-4 animate-spin text-slate-400" /> : null}
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2">
          {query.trim().length < 2 ? (
            <p className="px-3 py-6 text-center text-xs text-slate-500">
              Type at least two characters to search across the entire inventory.
            </p>
          ) : error ? (
            <p className="px-3 py-6 text-center text-xs text-red-600">{error}</p>
          ) : !loading && groups.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-slate-500">No matches for “{query}”.</p>
          ) : (
            groups.map((group) => (
              <div key={group.key} className="mb-2">
                <div className="flex items-center justify-between px-2 py-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{group.label}</p>
                  <span className="text-[11px] text-slate-400">{group.total}</span>
                </div>
                {group.items.map((item) => {
                  const index = flat.findIndex((entry) => entry.id === item.id && entry.href === item.href);
                  return (
                    <button
                      key={`${group.key}-${item.id}`}
                      type="button"
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => go(item.href)}
                      className={cn(
                        "flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left",
                        index === activeIndex ? "bg-slate-100" : "hover:bg-slate-50",
                      )}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-slate-900">{item.title}</span>
                        <span className="block truncate text-xs text-slate-500">{item.subtitle}</span>
                      </span>
                      {item.badge ? <StatusBadge status={item.badge} /> : null}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2 text-[11px] text-slate-400">
          <span className="flex items-center gap-1">
            <CornerDownLeft className="h-3 w-3" /> open
          </span>
          <span>↑ ↓ navigate · esc close</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
