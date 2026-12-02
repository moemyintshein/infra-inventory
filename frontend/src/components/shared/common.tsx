import * as React from "react";
import { Link } from "react-router-dom";
import { ChevronRight, Search, X } from "lucide-react";
import { cn, humanize } from "@/lib/utils";
import { Badge, Card, CardContent, CardHeader, Input, type BadgeProps } from "@/components/ui/primitives";

export function useDebouncedValue<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = React.useState(value);
  React.useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export interface Breadcrumb {
  label: string;
  href?: string;
}

export function PageHeader({
  title,
  description,
  breadcrumbs,
  actions,
  meta,
  className,
}: {
  title: string;
  description?: React.ReactNode;
  breadcrumbs?: Breadcrumb[];
  actions?: React.ReactNode;
  meta?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mb-5", className)}>
      {breadcrumbs && breadcrumbs.length > 0 ? (
        <nav className="mb-2 flex flex-wrap items-center gap-1 text-xs text-slate-500" aria-label="Breadcrumb">
          {breadcrumbs.map((crumb, index) => (
            <React.Fragment key={`${crumb.label}-${index}`}>
              {index > 0 ? <ChevronRight className="h-3 w-3 text-slate-300" /> : null}
              {crumb.href ? (
                <Link to={crumb.href} className="hover:text-slate-800 hover:underline">
                  {crumb.label}
                </Link>
              ) : (
                <span className={index === breadcrumbs.length - 1 ? "font-medium text-slate-700" : undefined}>{crumb.label}</span>
              )}
            </React.Fragment>
          ))}
        </nav>
      ) : null}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">{title}</h1>
          {description ? <div className="mt-1 text-sm text-slate-500">{description}</div> : null}
          {meta ? <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">{meta}</div> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </div>
  );
}

export function SectionCard({
  title,
  description,
  actions,
  children,
  footer,
  className,
  contentClassName,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  contentClassName?: string;
}) {
  return (
    <Card className={cn("overflow-hidden", className)}>
      <CardHeader className="flex-row items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold text-slate-900">{title}</h3>
          {description ? <p className="mt-0.5 text-xs text-slate-500">{description}</p> : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </CardHeader>
      <div className={cn(contentClassName ?? "p-4")}>{children}</div>
      {footer ? <div className="border-t border-slate-100 px-4 py-3">{footer}</div> : null}
    </Card>
  );
}

export function ChartCard({
  title,
  description,
  actions,
  children,
  height = 260,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  height?: number;
}) {
  return (
    <Card className="overflow-hidden">
      <CardHeader className="flex-row items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          {description ? <p className="mt-0.5 text-xs text-slate-500">{description}</p> : null}
        </div>
        {actions}
      </CardHeader>
      <CardContent>
        <div style={{ height }}>{children}</div>
      </CardContent>
    </Card>
  );
}

export function StatCard({
  label,
  value,
  icon: Icon,
  href,
  hint,
  tone = "default",
}: {
  label: string;
  value: React.ReactNode;
  icon: React.ComponentType<{ className?: string }>;
  href?: string;
  hint?: string;
  tone?: "default" | "blue" | "green" | "amber" | "red";
}) {
  const toneClasses = {
    default: "bg-slate-100 text-slate-600",
    blue: "bg-blue-50 text-blue-600",
    green: "bg-emerald-50 text-emerald-600",
    amber: "bg-amber-50 text-amber-600",
    red: "bg-red-50 text-red-600",
  }[tone];

  const content = (
    <Card className={cn("group h-full p-4 transition-colors", href && "hover:border-slate-300 hover:bg-slate-50/50")}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-500">{label}</p>
          <p className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900">{value}</p>
          {hint ? <p className="mt-1 text-xs text-slate-400">{hint}</p> : null}
        </div>
        <div className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", toneClasses)}>
          <Icon className="h-4 w-4" />
        </div>
      </div>
    </Card>
  );

  return href ? <Link to={href}>{content}</Link> : content;
}

const TONE_BY_STATUS: Record<string, NonNullable<BadgeProps["variant"]>> = {
  active: "green",
  connected: "green",
  running: "green",
  healthy: "green",
  listening: "green",
  success: "green",
  completed: "green",
  created: "green",
  updated: "blue",
  unchanged: "default",
  skipped: "amber",
  stale: "amber",
  error: "red",
  cancelled: "default",
  assigned: "blue",
  up: "green",
  powered_on: "green",
  maintenance: "amber",
  warning: "amber",
  pending: "amber",
  provisioning: "amber",
  partially_completed: "amber",
  partial: "amber",
  inactive: "default",
  stopped: "default",
  unknown: "default",
  disconnected: "default",
  not_responding: "default",
  not_listening: "default",
  disabled: "default",
  available: "outline",
  reserved: "purple",
  dhcp: "blue",
  retired: "default",
  archived: "default",
  decommissioned: "default",
  failed: "red",
  critical: "red",
  down: "red",
  powered_off: "default",
  suspended: "amber",
  high: "amber",
  low: "outline",
  verified: "green",
  inferred: "amber",
};

export function StatusBadge({
  status,
  label,
  className,
  dot = false,
}: {
  status: string | null | undefined;
  label?: string;
  className?: string;
  dot?: boolean;
}) {
  if (!status) return <span className="text-slate-400">—</span>;
  const variant = TONE_BY_STATUS[status] ?? "default";
  return (
    <Badge variant={variant} className={className}>
      {dot ? <span className="h-1.5 w-1.5 rounded-full bg-current" /> : null}
      {label ?? humanize(status)}
    </Badge>
  );
}

export function DetailRow({ label, value, className }: { label: string; value: React.ReactNode; className?: string }) {
  return (
    <div className={cn("grid grid-cols-[minmax(110px,180px)_1fr] gap-3 py-2 text-sm", className)}>
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">{label}</dt>
      <dd className="min-w-0 break-words text-slate-800">{value ?? "—"}</dd>
    </div>
  );
}

export function DetailGrid({ children, className }: { children: React.ReactNode; className?: string }) {
  return <dl className={cn("divide-y divide-slate-100", className)}>{children}</dl>;
}

export function ProgressBar({ value, className }: { value: number; className?: string }) {
  const clamped = Math.max(0, Math.min(100, value));
  const tone = clamped >= 90 ? "bg-red-500" : clamped >= 75 ? "bg-amber-500" : "bg-emerald-500";
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
        <div className={cn("h-full rounded-full", tone)} style={{ width: `${clamped}%` }} />
      </div>
      <span className="w-11 shrink-0 text-right text-xs tabular-nums text-slate-500">{clamped.toFixed(1)}%</span>
    </div>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder = "Search…",
  className,
  autoFocus,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
}) {
  const [local, setLocal] = React.useState(value);
  const debounced = useDebouncedValue(local, 300);

  React.useEffect(() => {
    setLocal(value);
  }, [value]);

  React.useEffect(() => {
    if (debounced !== value) onChange(debounced);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

  return (
    <div className={cn("relative", className)}>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <Input
        value={local}
        autoFocus={autoFocus}
        onChange={(event) => setLocal(event.target.value)}
        placeholder={placeholder}
        className="h-8 pl-8 pr-8 text-xs"
      />
      {local ? (
        <button
          type="button"
          onClick={() => {
            setLocal("");
            onChange("");
          }}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700"
          aria-label="Clear search"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );
}

export function FilterBar({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("flex flex-wrap items-center gap-2", className)}>{children}</div>;
}

export function KpiInline({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{label}</p>
      <p className="mt-0.5 text-sm font-semibold text-slate-900">{value}</p>
    </div>
  );
}
