import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { CalendarClock, Clock, LogOut, ShieldCheck, Timer, Menu } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { auth, useCurrentUser, useStoreSelector } from "@/services/store";
import { ROLE_LABELS } from "@/services/auth";
import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  useSidebar,
} from "@/components/ui/sidebar";
import type { Role } from "@/types";
export const ROLE_LABEL = ROLE_LABELS;
const NAV = [
  { to: "/asistencia", label: "Asistencia", icon: Timer },
  { to: "/horas", label: "Horas extras", icon: Clock },
  { to: "/compensaciones", label: "Compensaciones", icon: CalendarClock },
  { to: "/admin", label: "Administración", icon: ShieldCheck },
] as const;

export function AppShell({
  title,
  subtitle,
  roles,
  children,
}: {
  title: string;
  subtitle?: string;
  roles?: Role[];
  children: ReactNode;
}) {
  const user = useCurrentUser();
  const authLoading = useStoreSelector((s) => s.authLoading);
  const dataError = useStoreSelector((s) => s.dataError);
  const dataLoading = useStoreSelector((s) => s.dataLoading);
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { open, openMobile, isMobile, toggleSidebar, setOpenMobile } = useSidebar();
  useEffect(() => {
    if (!authLoading && !user) void navigate({ to: "/" });
  }, [authLoading, user, navigate]);
  useEffect(() => setOpenMobile(false), [pathname, setOpenMobile]);
  if (authLoading)
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-sm text-muted-foreground">Verificando sesión...</p>
      </div>
    );
  if (!user) return null;
  const allowed = !roles || roles.includes(user.role);
  return (
    <div className="flex min-h-screen w-full bg-background">
      <Sidebar collapsible="offcanvas" className="border-r border-border">
        <SidebarHeader className="border-b border-border p-4">
          <span className="font-bold text-primary">Sani Center</span>
          <button
            type="button"
            className="btn-ghost md:hidden"
            onClick={() => setOpenMobile(false)}
          >
            Cerrar menú
          </button>
        </SidebarHeader>
        <SidebarContent className="p-2">
          <nav aria-label="Módulos">
            <SidebarMenu>
              {NAV.filter((n) => n.to !== "/admin" || user.role === "admin").map((n) => (
                <SidebarMenuItem key={n.to}>
                  <SidebarMenuButton asChild isActive={pathname === n.to}>
                    <Link to={n.to} onClick={() => setOpenMobile(false)}>
                      <n.icon className="h-4 w-4" />
                      <span>{n.label}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </nav>
        </SidebarContent>
      </Sidebar>
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 border-b border-border bg-background">
          <div className="flex items-center gap-3 px-4 py-3">
            <button
              type="button"
              className="btn-ghost px-2"
              aria-label="Abrir o cerrar menú"
              aria-expanded={isMobile ? openMobile : open}
              onClick={toggleSidebar}
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="font-bold text-primary">Sani Center</span>
            <div className="ml-auto flex min-w-0 items-center gap-3">
              <div className="min-w-0 text-right leading-tight">
                <div className="truncate text-sm font-medium">{user.name}</div>
                <div className="text-xs text-muted-foreground">{ROLE_LABEL[user.role]}</div>
              </div>
              <button
                className="btn-ghost px-2.5"
                onClick={() => auth.signOut()}
                aria-label="Cerrar sesión"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6">
          <div className="mb-5">
            <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
            {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
          </div>
          {dataError && (
            <p
              role="alert"
              className="mb-4 rounded-lg bg-destructive-soft p-3 text-sm text-destructive"
            >
              {dataError}
            </p>
          )}
          {!allowed ? (
            <Empty text="No tienes acceso a esta sección con tu rol actual." />
          ) : dataError ? (
            <Empty text="No se puede mostrar información completa hasta recuperar la conexión y los permisos." />
          ) : dataLoading ? (
            <p role="status">Cargando datos del módulo…</p>
          ) : (
            children
          )}
        </main>
      </div>
    </div>
  );
}
export function Empty({ text }: { text: string }) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-muted px-4 py-10 text-center text-sm text-muted-foreground">
      {text}
    </div>
  );
}
