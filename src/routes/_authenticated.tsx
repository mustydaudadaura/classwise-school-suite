import { createFileRoute, Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import alegacyLogo from "@/assets/alegacy-logo.png.asset.json";
import { useEffect } from "react";
import { useAuth, hasRole } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  LayoutDashboard, Users, BookOpen, FileText, Building2, LogOut,
  GraduationCap, UserCog, Menu, X, Award, CalendarCheck, Wallet, Megaphone, ScrollText, MoonStar,
  UserCheck, Tablet, Activity, LayoutGrid, ScanLine, ClipboardList, CalendarDays, NotebookPen, ChevronRight,
} from "lucide-react";
import { canOpenLink, visibleDepartments } from "@/lib/departments";
import { DEPARTMENT_ICONS } from "@/components/DepartmentIcon";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSchoolAccess } from "@/hooks/useSchoolAccess";
import { selectSchool, type SchoolPermission } from "@/lib/school-access";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Settings2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { StudentSearchTrigger, StudentSearchDialog } from "@/components/StudentSearch";

export const Route = createFileRoute("/_authenticated")({
  component: AuthedLayout,
});

const PAGE_ACCESS: Record<string, SchoolPermission> = { "/staff-attendance": "staffatt.view", "/kiosk": "staffatt.kiosk", "/students": "students.view", "/admissions": "students.view", "/classes": "academics.view", "/academics": "academics.view", "/record-of-work": "academics.view", "/islamic": "academics.view", "/promotion": "promotion.edit", "/results": "results.edit", "/attendance": "attendance.view", "/attendance-register": "attendance.view", "/attendance-scan": "attendance.edit", "/fees": "fees.view", "/announcements": "communication.view", "/report-cards": "results.view", "/report-distribution": "results.view", "/scratch-cards": "settings.edit", "/id-cards": "students.view", "/documents": "students.view", "/users": "users.edit", "/staff": "users.edit", "/settings": "settings.edit" };

const NAV = [
  { group: "Overview", to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, roles: ["super_admin", "school_admin", "teacher", "form_master", "accountant", "student", "parent"] },
  { group: "Overview", to: "/departments", label: "All Departments", icon: LayoutGrid, roles: ["super_admin", "school_admin", "teacher", "form_master", "accountant"] },
  { group: "Overview", to: "/schools", label: "Schools Directory", icon: Building2, roles: ["super_admin"] },
  { group: "Student Affairs", to: "/admissions", label: "Admissions", icon: UserCog, roles: ["super_admin", "school_admin"] },
  { group: "Student Affairs", to: "/students", label: "Students", icon: Users, roles: ["super_admin", "school_admin", "teacher", "form_master"] },
  { group: "Student Affairs", to: "/promotion", label: "Promotion", icon: GraduationCap, roles: ["super_admin", "school_admin"] },
  { group: "Student Affairs", to: "/id-cards", label: "ID Cards", icon: Award, roles: ["super_admin", "school_admin"] },
  { group: "Student Affairs", to: "/documents", label: "Certificates & Reports", icon: ScrollText, roles: ["super_admin", "school_admin"] },
  { group: "Academic Affairs", to: "/classes", label: "Classes & Subjects", icon: BookOpen, roles: ["super_admin", "school_admin", "teacher", "form_master"] },
  { group: "Academic Affairs", to: "/academics", label: "Teaching & Timetable", icon: CalendarCheck, roles: ["super_admin", "school_admin", "teacher", "form_master"] },
  { group: "Academic Affairs", to: "/record-of-work", label: "Weekly Record of Work", icon: NotebookPen, roles: ["super_admin", "school_admin", "teacher", "form_master"] },
  { group: "Academic Affairs", to: "/islamic", label: "Islamic Programmes", icon: MoonStar, roles: ["super_admin", "school_admin", "teacher", "form_master"] },
  { group: "Academic Affairs", to: "/results", label: "Results Entry", icon: FileText, roles: ["super_admin", "school_admin", "teacher", "form_master"] },
  { group: "Academic Affairs", to: "/term-records", label: "Term Records", icon: CalendarCheck, roles: ["super_admin", "school_admin", "teacher", "form_master"] },
  { group: "Academic Affairs", to: "/report-cards", label: "Report Cards", icon: Award, roles: ["super_admin", "school_admin", "teacher", "form_master", "student", "parent"] },
  { group: "Academic Affairs", to: "/report-distribution", label: "Report PDFs & WhatsApp", icon: Award, roles: ["super_admin", "school_admin", "teacher", "form_master"] },
  { group: "Academic Affairs", to: "/scratch-cards", label: "Result Scratch Cards", icon: Award, roles: ["super_admin", "school_admin"] },
  { group: "Attendance", to: "/attendance", label: "Attendance", icon: CalendarCheck, roles: ["super_admin", "school_admin", "teacher", "form_master"] },
  { group: "Attendance", to: "/attendance-scan", label: "Scan ID Cards", icon: ScanLine, roles: ["super_admin", "school_admin", "teacher", "form_master"] },
  { group: "Attendance", to: "/attendance-register", label: "Register Reports", icon: ClipboardList, roles: ["super_admin", "school_admin", "teacher", "form_master"] },
  { group: "Attendance", to: "/calendar", label: "School Calendar", icon: CalendarDays, roles: ["super_admin", "school_admin", "teacher", "form_master"] },
  { group: "Attendance", to: "/staff-attendance", label: "Staff Attendance Portal", icon: UserCheck, roles: ["super_admin", "school_admin", "teacher", "form_master", "accountant"] },
  { group: "Attendance", to: "/kiosk", label: "Attendance Kiosk", icon: Tablet, roles: ["super_admin", "school_admin"] },
  { group: "Finance & Accounts", to: "/fees", label: "Fees & Finances", icon: Wallet, roles: ["super_admin", "school_admin", "accountant"] },
  { group: "Human Resources", to: "/staff", label: "Staff Register", icon: Users, roles: ["super_admin", "school_admin"] },
  { group: "Human Resources", to: "/users", label: "Staff & User Credentials", icon: UserCog, roles: ["super_admin", "school_admin"] },
  { group: "Parents & PTA", to: "/announcements", label: "Announcements", icon: Megaphone, roles: ["super_admin", "school_admin"] },
  { group: "School Setup", to: "/settings", search: { tab: "reports" }, label: "Report Card Design", icon: Award, roles: ["super_admin", "school_admin"] },
  { group: "School Setup", to: "/settings", label: "School Settings", icon: Settings2, roles: ["super_admin", "school_admin"] },
  { group: "School Setup", to: "/diagnostics", label: "System Diagnostics", icon: Activity, roles: ["super_admin"] },
] as const;

function AuthedLayout() {
  const { user, loading, roles, fullName } = useAuth();
  const access = useSchoolAccess();
  // Strictly Super Admin only: School Administrators NEVER see the school switcher
  const canSwitchSchools = hasRole(roles, "super_admin");
  const schools = useQuery({
    queryKey: ["layout-schools"],
    enabled: canSwitchSchools || Boolean(access.schoolId),
    queryFn: async () => (await supabase.from("schools").select("id,name").order("name")).data ?? [],
  });
  const navigate = useNavigate();
  const { location } = useRouterState();
  const [open, setOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  // Which menu folder is open; undefined follows the page being viewed.
  const [folder, setFolder] = useState<string | null | undefined>(undefined);


  useEffect(() => {
    if (!loading && !user) navigate({ to: "/auth", replace: true });
  }, [loading, user, navigate]);

  useEffect(() => {
    if (schools.data && schools.data.length > 0) {
      const exists = schools.data.some((s) => s.id === access.schoolId);
      if (!access.schoolId || !exists) {
        selectSchool(schools.data[0].id);
      }
    }
  }, [schools.data, access.schoolId]);

  const signOut = async () => {
    try {
      await supabase.auth.signOut();
    } catch {
      void 0;
    }
    if (typeof window !== "undefined") {
      localStorage.removeItem("sb-placeholder-auth-token");
      localStorage.removeItem("sb-placeholder-key-auth-token");
      window.dispatchEvent(new Event("eduerp-auth-change"));
    }
    navigate({ to: "/auth", replace: true });
  };

  if (loading || !user) {
    return <div className="flex min-h-screen items-center justify-center text-muted-foreground">Loading…</div>;
  }

  const isSuper = hasRole(roles, "super_admin");
  const visibleNav = NAV.filter((n) => {
    if (n.to === "/dashboard") return true;
    if (n.to === "/schools") return isSuper;
    if (n.to === "/report-cards" && hasRole(roles, "parent", "student")) return true;
    if (isSuper) return true;
    const permission = PAGE_ACCESS[n.to];
    // Custom school roles (Principal, HOD, HR Officer…) open the pages their permissions cover.
    if (permission && access.granted.includes(permission) && access.can(permission)) return true;
    if (n.to === "/departments" && access.granted.length > 0) return true;
    const roleAllowed = (n.roles as readonly string[]).some((r) => roles.includes(r as any));
    if (!roleAllowed) return false;
    return permission ? access.can(permission) : true;
  });
  // The menu is one folder per department (the same list as the dashboard tiles), each holding its pages.
  type FolderItem = { label: string; to: (typeof NAV)[number]["to"]; search?: { tab: "reports" } };
  const isAt = (to: string, tab?: string) =>
    (location.pathname === to || location.pathname.startsWith(`${to}/`)) && ((location.search as { tab?: string }).tab === "reports") === (tab === "reports");
  const deptAccess = { roles, can: access.can, granted: access.granted };
  const folders: { slug: string; title: string; icon: typeof Menu; overview: boolean; items: FolderItem[] }[] = visibleDepartments(deptAccess).map((d) => ({
    slug: d.slug, title: d.short, icon: DEPARTMENT_ICONS[d.slug] ?? FileText, overview: true,
    items: d.links.filter((l) => canOpenLink(l, deptAccess)).map((l) => ({ label: l.label, to: l.to })),
  }));
  const setupNav = visibleNav.filter((n) => n.group === "School Setup");
  if (setupNav.length) folders.push({ slug: "school-setup", title: "School Setup", icon: Settings2, overview: false, items: setupNav.map((n) => ({ label: n.label, to: n.to, ...("search" in n ? { search: n.search } : {}) })) });
  const topNav = visibleNav.filter((n) => (n.group === "Overview" && n.to !== "/departments") || (n.to === "/report-cards" && folders.length === 0));
  const currentFolder = folders.find((f) => location.pathname === `/departments/${f.slug}`)?.slug ?? folders.find((f) => f.items.some((it) => isAt(it.to, it.search?.tab)))?.slug ?? null;
  const openFolder = folder === undefined ? currentFolder : folder;
  const itemClass = (active: boolean) => cn(
    "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition",
    active ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground" : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
  );
  const subClass = (active: boolean) => cn(
    "block rounded-md px-3 py-1.5 text-[0.82rem] leading-snug transition",
    active ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground" : "text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
  );

  const matchedPageAccessKey = Object.keys(PAGE_ACCESS).find(
    (path) => location.pathname === path || location.pathname.startsWith(`${path}/`)
  );
  const permission = matchedPageAccessKey
    ? PAGE_ACCESS[matchedPageAccessKey]
    : location.pathname.startsWith("/report-card/")
    ? "results.view"
    : undefined;
  const isSuperOnlyRoute =
    location.pathname === "/schools" ||
    location.pathname.startsWith("/schools/") ||
    location.pathname === "/diagnostics" ||
    location.pathname.startsWith("/diagnostics/");
  const ownReports =
    (location.pathname === "/report-cards" || location.pathname.startsWith("/report-card/")) &&
    hasRole(roles, "parent", "student");
  const denied =
    (isSuperOnlyRoute && !isSuper) ||
    (!isSuper && Boolean(permission) && !ownReports && !access.can(permission!));


  return (
    <div className="flex min-h-screen bg-background">
      {/* Sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex h-dvh w-64 -translate-x-full flex-col bg-sidebar text-sidebar-foreground transition-transform lg:static lg:h-auto lg:translate-x-0",
          open && "translate-x-0"
        )}
      >
        <div className="flex h-16 items-center justify-between border-b border-sidebar-border px-4">
          <Link to="/dashboard" className="flex items-center gap-2.5">
            <img src={alegacyLogo.url} alt="Alegacy Technologies logo" className="h-9 w-12 rounded-md bg-card object-contain p-0.5" />
            <div className="flex flex-col">
              <span className="font-bold text-sm tracking-tight text-white leading-tight">Alegacy</span>
              <span className="text-[10px] text-sidebar-foreground/60 leading-tight">School Workspace</span>
            </div>
          </Link>
          <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Close menu" onClick={() => setOpen(false)}><X className="h-5 w-5" /></Button>
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto p-3" aria-label="Main menu">
          {topNav.map((n) => {
            const Icon = n.icon;
            return (
              <Link key={n.label} to={n.to} onClick={() => setOpen(false)} className={itemClass(isAt(n.to))}>
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{n.label}</span>
              </Link>
            );
          })}
          {folders.map((f) => {
            const expanded = openFolder === f.slug;
            const Icon = f.icon;
            return (
              <div key={f.slug}>
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setFolder(expanded ? null : f.slug)}
                  className={cn(itemClass(false), "w-full text-left", expanded && "bg-sidebar-accent/40 text-sidebar-foreground")}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{f.title}</span>
                  <ChevronRight className={cn("h-3.5 w-3.5 shrink-0 transition-transform", expanded && "rotate-90")} />
                </button>
                {expanded && (
                  <div className="mb-1 ml-5 space-y-0.5 border-l border-sidebar-border pl-2">
                    {f.overview && (
                      <Link to="/departments/$dept" params={{ dept: f.slug }} onClick={() => setOpen(false)} className={subClass(location.pathname === `/departments/${f.slug}`)}>
                        Overview
                      </Link>
                    )}
                    {f.items.map((it) => (
                      <Link key={it.label} to={it.to} search={it.search} onClick={() => setOpen(false)} className={subClass(isAt(it.to, it.search?.tab))}>
                        {it.label}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
        <div className="shrink-0 border-t border-sidebar-border p-3">
          <div className="mb-2 px-2 text-xs text-sidebar-foreground/70">
            <div className="truncate font-medium text-sidebar-foreground">{fullName || user.email}</div>
            <div className="truncate">{roles.length ? roles.join(", ") : "No role assigned"}</div>
          </div>
          <Button variant="ghost" size="sm" className="w-full justify-start text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground" onClick={signOut}>
            <LogOut className="mr-2 h-4 w-4" /> Sign out
          </Button>
        </div>
      </aside>

      {/* Backdrop */}
      {open && <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setOpen(false)} />}

      {/* Main */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-border bg-card px-4 lg:px-6">
          <div className="flex min-w-0 shrink items-center gap-2">
            <Button variant="ghost" size="icon" className="shrink-0 lg:hidden" aria-label="Open menu" onClick={() => setOpen(true)}>
              <Menu className="h-5 w-5" />
            </Button>
            {canSwitchSchools && schools.data && schools.data.length > 0 ? (
              <Select value={access.schoolId ?? undefined} onValueChange={selectSchool}>
                <SelectTrigger className="w-40 min-w-0 max-w-[42vw] sm:w-60" aria-label="Active school">
                  <SelectValue placeholder="Select a school" />
                </SelectTrigger>
                <SelectContent>
                  {schools.data.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-secondary/80 text-xs font-semibold text-secondary-foreground border border-border">
                <Building2 className="h-3.5 w-3.5 text-primary" />
                <span className="truncate max-w-[200px] sm:max-w-[320px]">
                  {schools.data?.find((s) => s.id === access.schoolId)?.name ?? "Assigned School Workspace"}
                </span>
              </div>
            )}
          </div>

          <div className="mx-1 min-w-0 max-w-md flex-1 sm:mx-2">
            <StudentSearchTrigger onOpen={() => setSearchOpen(true)} />
          </div>

          <div className="text-xs text-muted-foreground hidden md:block shrink-0">
            {new Date().toLocaleDateString("en-NG", { weekday: "short", year: "numeric", month: "short", day: "numeric" })}
          </div>
        </header>
        <main className="flex-1 p-4 lg:p-6">
          {access.loading ? (
            <p className="text-muted-foreground">Loading school access…</p>
          ) : denied ? (
            <div className="space-y-2">
              <h1 className="text-xl font-semibold">Access unavailable</h1>
              <p className="text-muted-foreground">
                {access.schoolId
                  ? "This page is disabled or your account does not have permission."
                  : "Select a school to continue."}
              </p>
            </div>
          ) : (
            <Outlet />
          )}
        </main>
        <StudentSearchDialog open={searchOpen} onOpenChange={setSearchOpen} />
      </div>
    </div>
  );
}
