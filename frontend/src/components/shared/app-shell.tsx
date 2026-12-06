import * as React from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  BarChart3,
  Bell,
  BookOpen,
  Box,
  Boxes,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  Database,
  GitFork,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  ListChecks,
  LogOut,
  Menu,
  Monitor,
  Network,
  Plug,
  Plus,
  Radar,
  Search,
  Server,
  Settings,
  ShieldCheck,
  User as UserIcon,
  Wrench,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { cn, initials, relativeTime } from "@/lib/utils";
import { APP_VERSION } from "@infravault/shared";
import { Avatar, AvatarFallback, Button } from "@/components/ui/primitives";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/overlays";
import { CommandSearch } from "./command-search";
import type { SessionUser } from "@/lib/types";

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  permission?: string;
  end?: boolean;
}

const NAV_SECTIONS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: "Overview",
    items: [
      { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { to: "/infrastructure", label: "Infrastructure", icon: Boxes },
    ],
  },
  {
    label: "Inventory",
    items: [
      { to: "/servers", label: "Servers", icon: Server, permission: "asset:read" },
      { to: "/virtual-machines", label: "Virtual Machines", icon: Monitor, permission: "asset:read" },
      { to: "/vmware", label: "VMware", icon: Layers, permission: "vmware:read" },
      { to: "/kubernetes", label: "Kubernetes", icon: Box, permission: "kubernetes:read" },
      { to: "/storage", label: "Storage", icon: Database, permission: "storage:read" },
      { to: "/network", label: "Network", icon: Network, permission: "network:read" },
      { to: "/applications", label: "Applications", icon: LayoutGrid, permission: "application:read" },
      { to: "/services", label: "Services & Ports", icon: Plug, permission: "service:read" },
    ],
  },
  {
    label: "CMDB",
    items: [
      { to: "/relationships", label: "Relationships", icon: GitFork, permission: "relationship:read" },
      { to: "/documentation", label: "Documentation", icon: BookOpen, permission: "document:read" },
      { to: "/maintenance", label: "Maintenance", icon: Wrench, permission: "maintenance:read" },
    ],
  },
  {
    label: "Operations",
    items: [
      { to: "/discovery", label: "Discovery", icon: Radar, permission: "discovery:read" },
      { to: "/data-quality", label: "Data quality", icon: ListChecks, permission: "asset:read" },
      { to: "/reports", label: "Reports", icon: BarChart3, permission: "report:read" },
    ],
  },
  {
    label: "System",
    items: [{ to: "/administration", label: "Administration", icon: Settings, permission: "setting:manage" }],
  },
];

const QUICK_CREATE = [
  { label: "New asset", to: "/assets?new=1", permission: "asset:write" },
  { label: "New application", to: "/applications?new=1", permission: "application:write" },
  { label: "New storage system", to: "/storage?new=1", permission: "storage:write" },
  { label: "New network device", to: "/network?new=1", permission: "network:write" },
  { label: "New document", to: "/documentation?new=1", permission: "document:write" },
  { label: "New maintenance record", to: "/maintenance?new=1", permission: "maintenance:write" },
];

interface NotificationsResponse {
  data: {
    items: Array<{ id: string; title: string; message: string; level: string; isRead: boolean; createdAt: string }>;
    unread: number;
  };
}

export function AppShell() {
  const { user, logout, hasPermission } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = React.useState(() => {
    try {
      return window.localStorage.getItem("infravault.sidebar.collapsed") === "true";
    } catch {
      return false;
    }
  });

  const toggleSidebar = () => {
    setSidebarCollapsed((current) => {
      const next = !current;
      try {
        window.localStorage.setItem("infravault.sidebar.collapsed", String(next));
      } catch {
        // Preference persistence is best-effort.
      }
      return next;
    });
  };

  React.useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  React.useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  const notifications = useQuery({
    queryKey: ["notifications"],
    queryFn: () => api.get<NotificationsResponse>("/notifications", { limit: 12 }),
    refetchInterval: 60_000,
  });

  const markAllRead = async () => {
    await api.post("/notifications/read-all");
    await queryClient.invalidateQueries({ queryKey: ["notifications"] });
  };

  const visibleSections = NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((item) => !item.permission || hasPermission(item.permission)),
  })).filter((section) => section.items.length > 0);

  const sidebar = (compact: boolean) => (
    <div className="flex h-full flex-col bg-white">
      <div className={cn("flex h-14 items-center border-b border-slate-200", compact ? "justify-center px-2" : "gap-2 px-4")}>
        <img src="/logo.png" alt="" className="h-8 w-8 shrink-0" />
        {!compact ? (
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold tracking-tight text-slate-900">Infra Inventory System</p>
          </div>
        ) : null}
        {!compact ? (
          <button
            type="button"
            className="ml-auto rounded p-1 text-slate-400 hover:bg-slate-100 lg:hidden"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      <nav className={cn("flex-1 space-y-4 overflow-y-auto", compact ? "px-1.5 py-3" : "px-2 py-3")}>
        {visibleSections.map((section) => (
          <div key={section.label}>
            {compact ? (
              <div className="mx-1.5 mb-2 h-px bg-slate-100" />
            ) : (
              <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">{section.label}</p>
            )}
            <ul className="space-y-0.5">
              {section.items.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    title={item.label}
                    aria-label={item.label}
                    className={({ isActive }) =>
                      cn(
                        "flex items-center rounded-lg text-sm text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900",
                        compact ? "justify-center px-2 py-2" : "gap-2.5 px-2.5 py-1.5",
                        isActive && "bg-logo-accent font-medium text-white hover:bg-logo-accent hover:text-white",
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <item.icon className={cn("h-4 w-4 shrink-0", isActive ? "text-white" : "text-slate-400")} />
                        {!compact ? <span className="truncate">{item.label}</span> : null}
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className={cn("border-t border-slate-200", compact ? "px-1.5 py-3" : "px-3 py-3")}>
        <div className={cn("flex items-center rounded-lg bg-slate-50", compact ? "justify-center px-1.5 py-2" : "gap-2 px-2.5 py-2")} title="API connected">
          <Activity className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
          {!compact ? (
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-slate-600">API connected</p>
              <p className="text-[10px] text-slate-400">v{APP_VERSION}</p>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50">
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-30 hidden border-r border-slate-200 transition-[width] duration-200 lg:block",
          sidebarCollapsed ? "w-16" : "w-60",
        )}
      >
        {sidebar(sidebarCollapsed)}
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setMobileOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-64 shadow-2xl">{sidebar(false)}</div>
        </div>
      ) : null}

      <div className={cn("transition-[padding] duration-200", sidebarCollapsed ? "lg:pl-16" : "lg:pl-60")}>
        <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6">
          <Button variant="ghost" size="icon-sm" className="lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
            <Menu className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="hidden lg:inline-flex"
            onClick={toggleSidebar}
            aria-label={sidebarCollapsed ? "Show navigation labels" : "Hide navigation labels"}
            aria-expanded={!sidebarCollapsed}
            title={sidebarCollapsed ? "Expand menu" : "Collapse menu"}
          >
            {sidebarCollapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
          </Button>

          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="flex h-8 w-full max-w-md items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-500 hover:border-slate-300 hover:bg-white"
          >
            <Search className="h-3.5 w-3.5" />
            <span className="truncate">Search inventory, IPs, applications…</span>
            <kbd className="ml-auto hidden rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] text-slate-400 sm:block">⌘K</kbd>
          </button>

          <div className="ml-auto flex items-center gap-1.5">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="primary" size="sm" className="gap-1.5">
                  <Plus className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Create</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuLabel>Quick create</DropdownMenuLabel>
                {QUICK_CREATE.filter((item) => hasPermission(item.permission)).map((item) => (
                  <DropdownMenuItem key={item.to} onSelect={() => navigate(item.to)}>
                    <Plus className="h-3.5 w-3.5 text-slate-400" />
                    {item.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            <Popover>
              <PopoverTrigger asChild>
                <Button variant="ghost" size="icon-sm" className="relative" aria-label="Notifications">
                  <Bell className="h-4 w-4" />
                  {notifications.data && notifications.data.data.unread > 0 ? (
                    <span className="absolute right-1 top-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-red-500 px-0.5 text-[9px] font-semibold text-white">
                      {notifications.data.data.unread}
                    </span>
                  ) : null}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-80 p-0">
                <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2">
                  <p className="text-sm font-semibold text-slate-900">Notifications</p>
                  <button
                    type="button"
                    className="text-[11px] text-brand-600 hover:underline"
                    onClick={() => void markAllRead()}
                  >
                    Mark all read
                  </button>
                </div>
                <div className="max-h-80 overflow-y-auto">
                  {notifications.isLoading ? (
                    <p className="px-3 py-6 text-center text-xs text-slate-500">Loading…</p>
                  ) : (notifications.data?.data.items.length ?? 0) === 0 ? (
                    <p className="px-3 py-6 text-center text-xs text-slate-500">You’re all caught up.</p>
                  ) : (
                    notifications.data?.data.items.map((item) => (
                      <div key={item.id} className={cn("border-b border-slate-50 px-3 py-2.5 last:border-0", !item.isRead && "bg-brand-50/40")}>
                        <p className="text-xs font-semibold text-slate-800">{item.title}</p>
                        <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">{item.message}</p>
                        <p className="mt-1 text-[10px] text-slate-400">{relativeTime(item.createdAt)}</p>
                      </div>
                    ))
                  )}
                </div>
              </PopoverContent>
            </Popover>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className="flex items-center gap-1.5 rounded-lg px-1 py-0.5 hover:bg-slate-100">
                  <Avatar className="h-7 w-7">
                    <AvatarFallback>{initials(user?.firstName, user?.lastName, user?.email?.[0])}</AvatarFallback>
                  </Avatar>
                  <ChevronDown className="hidden h-3.5 w-3.5 text-slate-400 sm:block" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <div className="px-2.5 py-1.5">
                  <p className="text-sm font-medium text-slate-900">
                    {user?.firstName} {user?.lastName}
                  </p>
                  <p className="text-xs text-slate-500">{user?.email}</p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {user?.roles.map((role) => (
                      <span key={role.id} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                        {role.name}
                      </span>
                    ))}
                  </div>
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => navigate("/profile")}>
                  <UserIcon className="h-3.5 w-3.5 text-slate-400" /> Profile & security
                </DropdownMenuItem>
                {hasPermission("setting:manage") ? (
                  <DropdownMenuItem onSelect={() => navigate("/administration")}>
                    <Settings className="h-3.5 w-3.5 text-slate-400" /> Administration
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem onSelect={() => navigate("/profile#permissions")}>
                  <ShieldCheck className="h-3.5 w-3.5 text-slate-400" /> Permissions
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  destructive
                  onSelect={() => {
                    void logout().then(() => navigate("/login", { replace: true }));
                  }}
                >
                  <LogOut className="h-3.5 w-3.5" /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1600px] px-4 py-5 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>

      <CommandSearch open={searchOpen} onOpenChange={setSearchOpen} />
    </div>
  );
}

export type { SessionUser };
