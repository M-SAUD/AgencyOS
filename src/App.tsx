import { TimeTrackingPage } from "./components/time-tracking-page";
import { SignIn } from "./components/sign-in";
import { RequestForm, ProjectForm, MemberForm, StaffForm, PasswordChange } from "./components/app-forms";
import { Modal } from "./components/app-modal";
import { RequestsView } from "./components/requests-view";
import { ProjectsView } from "./components/projects-view";
import { TeamView } from "./components/team-view";
import { ClientView } from "./components/client-view";
import { PmView } from "./components/pm-view";
import { AdminView } from "./components/admin-view";
export { SpecialistView } from "./components/specialist-view";
import { OnboardingReviewForm } from "./components/onboarding-review";
import { createOnboardingActions } from "./components/onboarding-actions";
import { RequestDetail } from "./components/request-detail";
import { createRequestActions } from "./components/request-actions";
import { useRequestDetailLifecycle } from "./hooks/use-request-detail-lifecycle";
import { ApiError, api, json, PageHeading, CompactEmpty, EmptyState, initials, roleLabel, errorMessage, humanError } from "./components/app-utils";
import { StudioSetup } from "./components/studio-setup";
import type { Task, Integration, StaffMember, ModalState } from "./app-types";
import { OrganizationForm } from "./components/organization-form";
import { createOrganizationAdminActions } from "./components/organization-admin-actions";
import { createWorkspaceActions } from "./components/workspace-actions";
import { useAppWorkspace } from "./hooks/use-app-workspace";
import {
  useEffect,
  useState,
  type FormEvent,
} from "react";
import {
  BriefcaseBusiness,
  Check,
  ClipboardCheck,
  ChevronRight,
  Clock3,
  FileText,
  FolderKanban,
  Layers3,
  LayoutGrid,
  LoaderCircle,
  Mail,
  Search,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { useLocation, useNavigate, Link } from "react-router-dom";
import {
  ReportsPage,
  ProfilePage,
  CompanyPage,
  ProductsPage,
  AgreementsPage,
  InvoicesPage,
  AutomationPage,
  SlackLink,
  AccountRecovery,
  SearchDialog,
  TemplatePage,
} from "./components/studio-pages";
import { MemberPermissions } from "./components/member-permissions";
import { MarketingLeadsPage } from "./components/marketing-leads-page";
import { StudioTeamsPage } from "./components/studio-teams-page";
import { TaskBoard, RequestBoard } from "./components/work-board";
import { WorkspaceNotifications } from "./components/workspace-notifications";
import { trackStudioEvent } from "./lib/analytics";
import { useStudioBrand } from "./lib/studio-brand";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import {
  StudioSidebar,
  type StudioNavigationItem,
} from "@/components/studio-sidebar";
import { Button } from "@/components/ui/button";

function App() {
  const brand = useStudioBrand();
  const location = useLocation(),
    navigate = useNavigate();
  const routeOrg =
    location.pathname.match(/^\/app\/clients\/([^/]+)\//)?.[1] ?? "";
  const routeView = location.pathname.startsWith("/app/clients/")
    ? (location.pathname.split("/")[4] ?? "overview")
    : (location.pathname.split("/")[2] ?? "overview");
  const view = routeView === "settings" ? "settings" : routeView;
  const routeRequestId = location.pathname.match(/^\/app\/clients\/[^/]+\/requests\/([^/]+)\/?$/)?.[1];
  const [searchOpen, setSearchOpen] = useState(false);
  const setView = (next: string, filter?: string) =>
    navigate({
      pathname: routeFor(next),
      search: filter ? `?filter=${encodeURIComponent(filter)}` : "",
    });
  const routeFor = (next: string) =>
    [
      "profile",
      "products",
      "settings",
      "automation",
      "templates",
      "reports",
      "clients",
      "studio-teams",
      "marketing-leads",
      "hours",
    ].includes(next) || (next === "overview" && ["admin", "super_admin"].includes(session?.actor?.globalRole ?? ""))
      ? `/app/${next}`
      : selectedOrgId
        ? `/app/clients/${selectedOrgId}/${next}`
        : `/app/${next}`;

  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [demoAvailable, setDemoAvailable] = useState(false);
  const {
    session,
    setSession,
    organizations,
    setOrganizations,
    dashboard,
    setDashboard,
    selectedOrgId,
    setSelectedOrgId,
    projects,
    setProjects,
    requests,
    setRequests,
    onboarding,
    setOnboarding,
    clientOverview,
    workspaceResult,
    tasks,
    setTasks,
    members,
    refreshSession,
    refreshOrganization,
  } = useAppWorkspace({ routeOrg, navigate, setLoading, setError });
  const [staff, setStaff] = useState<StaffMember[]>([]);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
  const [modal, setModal] = useState<ModalState>(null);
  const actor = session?.actor;
  const selectedOrganization =
    routeOrg && routeOrg !== selectedOrgId ? null : organizations.find((org) => org.id === selectedOrgId) ?? null;

  useEffect(() => {
    if (!actor) return;
    const sections = ["overview", "requests", "projects", "tasks", "team", "company", "profile"] as const;
    trackStudioEvent(actor.id, "workspace_page_viewed", {
      role: actor.globalRole,
      section: sections.includes(view as typeof sections[number]) ? view as typeof sections[number] : "other",
    });
  }, [actor?.id, actor?.globalRole, view]);

  useEffect(() => {
    let live = true;
    void api<{ mode: string; fileUploadsEnabled: boolean }>("/api/health")
      .then((status) => {
        if (!live) return;
        setDemoAvailable(status.mode === "development");
      })
      .catch(() => {
        if (!live) return;
        setDemoAvailable(false);
      });
    return () => {
      live = false;
    };
  }, []);

  const {
    detail,
    updateAvailable: detailUpdate,
    formKey: detailFormKey,
    onDraftChange: onDetailDraftChange,
    openRequest,
    reloadDetail,
    closeDetail,
  } = useRequestDetailLifecycle({
    pathname: location.pathname,
    routeOrganizationId: routeOrg,
    routeRequestId,
    requests,
    saving,
    modalOpen: Boolean(modal),
    navigate,
    setSaving,
    setError,
    setRequests,
    setTasks,
    refreshSession,
  });

  useEffect(() => {
    if (!actor || saving || modal || detail) return;
    let refreshing = false;
    const refresh = async () => {
      if (refreshing || document.visibilityState !== "visible") return;
      refreshing = true;
      try {
        if (selectedOrgId) await refreshOrganization(selectedOrgId);
        else if (actor.globalRole === "specialist" || actor.globalRole === "pm") await refreshSession();
      } catch (cause) {
        if (cause instanceof ApiError && cause.status === 401) await refreshSession().catch(() => undefined);
        // The next scheduled refresh retries transient failures.
      } finally {
        refreshing = false;
      }
    };
    const timer = window.setInterval(() => void refresh(), 20_000);
    const onVisible = () => void refresh();
    const onPush = (event: MessageEvent) => {
      if (event.data?.type === "studio-workspace-update" || event.data?.type === "zellink-workspace-update") void refresh();
    };
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    navigator.serviceWorker?.addEventListener("message", onPush);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
      navigator.serviceWorker?.removeEventListener("message", onPush);
    };
  }, [actor, selectedOrgId, refreshOrganization, refreshSession, saving, modal, detail]);

  useEffect(() => {
    if (
      view !== "team" ||
      (actor?.globalRole !== "admin" && actor?.globalRole !== "super_admin")
    )
      return;
    void api<{ users: StaffMember[] }>("/api/admin/users")
      .then((result) =>
        setStaff(result.users.filter((user) => user.global_role !== "client")),
      )
      .catch((cause: unknown) => setError(errorMessage(cause)));
  }, [view, actor?.globalRole]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 3600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const withBusy = async (action: () => Promise<void>, success?: string) => {
    setSaving(true);
    setError("");
    try {
      await action();
      if (success) setToast(success);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  };

  const signIn = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void withBusy(async () => {
      await api(
        "/api/auth/login",
        json("POST", {
          email: form.get("email"),
          password: form.get("password"),
          factorCode: form.get("factorCode") || undefined,
          turnstileToken: form.get("turnstileToken") || undefined,
        }),
      );
      await refreshSession();
      setLoading(false);
      if (!location.pathname.startsWith("/app")) navigate("/app/overview");
    });
  };

  const signInDemo = async (userId: string) => {
    await withBusy(async () => {
      await api("/api/auth/demo", json("POST", { userId }));
      await refreshSession();
      setLoading(false);
      navigate("/app/overview");
    });
  };

  const logout = () =>
    void withBusy(async () => {
      await api("/api/auth/logout", json("POST"));
      setSession({ authenticated: false });
      setOrganizations([]);
      setSelectedOrgId("");
      setDashboard(null);
      setRequests([]);
      setProjects([]);
      setTasks([]);
      setOnboarding(null);
      closeDetail();
      navigate("/login");
    });

  const { createRequest, transitionRequest, reorderQueuedRequest } = createRequestActions({
    selectedOrgId, actor, requests, withBusy, setToast,
    closeModal: () => setModal(null), refreshOrganization, refreshSession,
  });

  const { createProject, createOrganization, addMember, createStaff, manageStaffAccess, resetStaffPassword } = createWorkspaceActions({
    selectedOrgId, withBusy, setModal, setStaff, refreshOrganization, refreshSession,
  });

  const { updateEntitlement, updateOrganizationStatus, assignPrimaryPm, assignBackupPm, endBackupPm } =
    createOrganizationAdminActions({ withBusy, refreshSession });

  const {
    saveOnboarding, toggleClientChecklistItem, downloadOnboardingFile,
    uploadOnboardingFile, saveOnboardingChecklist, completeOnboarding,
  } = createOnboardingActions({
    selectedOrgId, actor, withBusy, refreshOrganization, refreshAfterSave: () => refreshOrganization(selectedOrgId, true), refreshSession,
    closeModal: () => setModal(null),
    onRefreshFailure: () => setToast("Details saved, but the workspace could not refresh. Reload to see the latest status."),
  });

  const renderView = () => {
    if (!actor) return null;
    if (routeOrg && routeOrg !== selectedOrgId) return <p className="workspace-state" role="status">Loading workspace…</p>;
    if (actor.mustChangePassword)
      return (
        <PasswordChange actor={actor} onDone={() => void refreshSession()} />
      );
    const isAdmin =
      actor.globalRole === "admin" || actor.globalRole === "super_admin";
    if (view === "marketing-leads")
      return isAdmin && brand.marketingEnabled ? <MarketingLeadsPage /> : <EmptyState title="Not available" copy="Marketing leads are not available in this workspace." />;
    if (view === "hours") return actor.globalRole !== "client" ? <TimeTrackingPage key={actor.id + location.search} userId={actor.id} organizations={organizations} /> : <EmptyState title="Access restricted" copy="Timesheets are available to studio staff." />;
    if (view === "profile")
      return <ProfilePage actor={actor} onSaved={refreshSession} />;
    if (view === "studio-teams")
      return actor.globalRole === "pm" || isAdmin ? (
        <StudioTeamsPage actorRole={actor.globalRole as "pm" | "admin" | "super_admin"} api={api} />
      ) : (
        <EmptyState title="Access restricted" copy="Studio team rosters are available to PMs and studio admins." />
      );
    if (view === "products")
      return isAdmin ? (
        <ProductsPage />
      ) : (
        <EmptyState
          title="Access restricted"
          copy="Products are managed by studio admins."
        />
      );
    if (view === "settings")
      return isAdmin ? (
        <CompanyPage scope="studio" studio />
      ) : (
        <CompanyPage key={selectedOrgId} scope={selectedOrgId} studio={false} />
      );
    if (view === "company")
      return <CompanyPage key={selectedOrgId} scope={selectedOrgId} studio={false} />;
    if (view === "agreements")
      return <AgreementsPage key={selectedOrgId} org={selectedOrgId} admin={isAdmin} />;
    if (view === "invoices")
      return <InvoicesPage key={selectedOrgId} org={selectedOrgId} admin={isAdmin} />;
    if (view === "automation")
      return isAdmin ? <AutomationPage key={selectedOrgId} org={selectedOrgId} /> : null;
    if (view === "templates") return isAdmin ? <TemplatePage /> : null;
    if (view === "approvals")
      return (
        <>
          <PageHeading
            title="Approvals"
            copy="Open a request to review its latest brief or deliverable."
          />
          <RequestBoard
            canManage={false}
            onRefresh={refreshOrganization}
            requests={requests.filter((r) =>
              ["brief_ready", "client_review", "internal_review"].includes(
                r.status,
              ),
            )}
            onOpen={(r) => {
              const full = requests.find((i) => i.id === r.id);
              if (full) void openRequest(full);
            }}
          />
        </>
      );
    if (view === "reports") return <ReportsPage />;
    if (view === "tasks" || actor.globalRole === "specialist")
      return (
        <TaskBoard
          tasks={tasks}
          role={actor.globalRole}
          userId={actor.id}
          onRefresh={async () => {
            const result = await api<{ tasks: Task[] }>("/api/tasks");
            setTasks(result.tasks);
            await refreshOrganization();
          }}
          onOpen={(id, organizationId) => void openRequest({ id, organizationId })}
          onTrackTime={(taskId, organizationId) => navigate({ pathname: "/app/hours", search: new URLSearchParams({ taskId, organizationId }).toString() })}
        />
      );
    if (view === "team")
      return (
        <>
          <MemberPermissions key={selectedOrgId} org={selectedOrgId} />
          <TeamView
            actor={actor}
            organization={selectedOrganization}
            members={members}
            staff={staff}
            onAddMember={() =>
              setModal({
                title: "Add a client member",
                description:
                  "Members get their own sign-in and organization access.",
                content: <MemberForm onSubmit={addMember} />,
              })
            }
            onCreateStaff={() => void loadStaffDirectory()}
            onToggleStaff={manageStaffAccess}
            onResetPassword={resetStaffPassword}
          />
        </>
      );
    if (view === "projects")
      return (
        <ProjectsView
          projects={projects}
          requests={requests}
          actor={actor}
          organization={selectedOrganization}
          onCreate={() =>
            setModal({
              title: "Create a project",
              content: <ProjectForm onSubmit={createProject} />,
            })
          }
          onOpen={openRequest}
        />
      );
    if (view === "requests")
      return (
        <RequestsView
          loadState={selectedOrgId ? workspaceResult?.org === selectedOrgId ? workspaceResult.state : "loading" : "ready"}
          onRetry={() => void refreshOrganization().catch((cause: unknown) => setError(errorMessage(cause)))}
          actor={actor}
          organization={selectedOrganization}
          requests={
            actor.globalRole === "pm"
              ? requests.filter(
                  (request) => request.organizationId === selectedOrgId,
                )
              : requests
          }
          projects={projects}
          onCreate={() =>
            setModal({
              title: "New request",
              description:
                "Tell your project manager what you’re working toward.",
              content: (
                <RequestForm
                  organizationId={selectedOrgId}
                  projects={projects}
                  onSubmit={createRequest}
                />
              ),
            })
          }
          onOpen={openRequest}
          onTransition={transitionRequest}
          onRefresh={refreshOrganization}
          onReorder={(requestId, targetIndex, organizationId) =>
            void reorderQueuedRequest(requestId, targetIndex, organizationId)
          }
        />
      );
    if (isAdmin) {
      const adminView = (
        <AdminView
          key={selectedOrganization?.id ?? "no-client"}
          scope={view === "clients" ? "directory" : routeOrg ? "client" : "studio"}
          dashboard={dashboard}
          organizations={organizations}
          organization={selectedOrganization}
          integrations={(dashboard?.integrations ?? []) as Integration[]}
          onCreate={() => void loadStaffAndOpen()}
          onSelect={(id) => {
            setSelectedOrgId(id);
            navigate(`/app/clients/${id}/overview`);
          }}
          onUpdateEntitlement={updateEntitlement}
          onChangeStatus={updateOrganizationStatus}
          onAssignPrimaryPm={assignPrimaryPm}
          onAssignBackupPm={assignBackupPm}
          onEndBackupPm={endBackupPm}
        />
      );
      return view === "overview" && !routeOrg ? (
        <StudioSetup key={actor.id} api={api} onNavigate={setView} onCreateClient={() => void loadStaffAndOpen()} clientCount={organizations.length}>
          {adminView}
        </StudioSetup>
      ) : adminView;
    }
    if (actor.globalRole === "pm")
      return (
        <PmView
          userId={actor.id}
          organizations={organizations}
          requests={requests}
          tasks={tasks}
          onboarding={onboarding}
          onReviewOnboarding={() =>
            setModal({
              kind: "onboarding-review",
              title: "Review onboarding",
              description: selectedOrganization?.name,
              content: null,
            })
          }

          onDownloadOnboardingFile={downloadOnboardingFile}
          onUploadOnboardingFile={uploadOnboardingFile}
          onSelect={setSelectedOrgId}
          onOpen={openRequest}
          onCreateProject={() =>
            setModal({
              title: "Create a project",
              content: <ProjectForm onSubmit={createProject} />,
            })
          }
          onCreateRequest={() =>
            setModal({
              title: "Prepare an initial request",
              content: (
                <RequestForm
                  organizationId={selectedOrgId}
                  projects={projects}
                  onSubmit={createRequest}
                />
              ),
            })
          }
          onTransition={transitionRequest}
        />
      );
    return (
      <ClientView
        loadState={selectedOrgId ? workspaceResult?.org === selectedOrgId ? workspaceResult.state : "loading" : "ready"}
        onRetry={() => void refreshOrganization().catch((cause: unknown) => setError(errorMessage(cause)))}
        organization={selectedOrganization}
        projects={projects}
        requests={requests}
        onboarding={onboarding}
        overview={clientOverview}
        onSaveOnboarding={saveOnboarding}
        onToggleChecklistItem={toggleClientChecklistItem}

        onDownloadOnboardingFile={downloadOnboardingFile}
        onUploadOnboardingFile={uploadOnboardingFile}
        onCreateRequest={() =>
          setModal({
            title: "New request",
            description:
              "Tell your project manager what you’re working toward.",
            content: (
              <RequestForm
                organizationId={selectedOrgId}
                projects={projects}
                onSubmit={createRequest}
              />
            ),
          })
        }
        onOpen={openRequest}
        onSelectView={setView}
        onOpenActivity={(requestId) => {
          const request = requests.find((item) => item.id === requestId);
          if (request) void openRequest(request);
        }}
      />
    );
  };

  async function loadStaffAndOpen() {
    try {
      const [pmResult, specialistResult] = await Promise.all([
        api<{ users: typeof staff }>("/api/admin/users?role=pm"),
        api<{ users: typeof staff }>("/api/admin/users?role=specialist"),
      ]);
      setStaff([...pmResult.users, ...specialistResult.users]);
      setModal({
        title: "Add a client",
        description: "A studio admin stays responsible for the first setup.",
        content: (
          <OrganizationForm
            users={pmResult.users}
            onSubmit={createOrganization}
          />
        ),
      });
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  async function loadStaffDirectory() {
    try {
      const result = await api<{ users: StaffMember[] }>("/api/admin/users");
      setStaff(result.users.filter((user) => user.global_role !== "client"));
    } catch (cause) {
      setError(errorMessage(cause));
      return;
    }
    setModal({
      title: "Create a staff account",
      description:
        "The new team member will choose a personal password on first sign-in.",
      content: (
        <StaffForm role={actor?.globalRole ?? "admin"} onSubmit={createStaff} />
      ),
    });
  }

  if (
    location.pathname === "/accept-invitation" ||
    location.pathname === "/forgot-password"
  )
    return <AccountRecovery />;
  if (loading)
    return (
      <div className="loading-screen">
        <span className="brand-mark">Z</span>
        <LoaderCircle
          className="spin"
          size={22}
          aria-label="Loading workspace"
        />
      </div>
    );
  if (actor && routeOrg && !organizations.some((o) => o.id === routeOrg))
    return (
      <div className="recovery-page">
        <EmptyState
          title="Workspace unavailable"
          copy="This client workspace does not belong to your current access."
          action={
            <Button onClick={() => navigate("/app/overview")}>
              Open my workspace
            </Button>
          }
        />
      </div>
    );
  if (!actor)
    return (
      <SignIn
        onSubmit={signIn}
        onDemo={signInDemo}
        demoAvailable={demoAvailable}
        setDemoAvailable={setDemoAvailable}
        saving={saving}
        error={error}
      />
    );

  const isAdmin =
    actor.globalRole === "admin" || actor.globalRole === "super_admin";
  const navItems: StudioNavigationItem[] = [
    { id: "overview", label: "Overview", icon: LayoutGrid },
    ...(isAdmin
      ? [{ id: "clients", label: "Clients", icon: BriefcaseBusiness }]
      : []),
    ...(actor.globalRole !== "specialist"
      ? [
          {
            id: "requests",
            label: actor.globalRole === "pm" ? "Studio queue" : "Requests",
            icon: FileText,
          },
          { id: "projects", label: "Projects", icon: FolderKanban },
        ]
      : []),
    ...(actor.globalRole !== "client"
      ? [{ id: "tasks", label: "Tasks", icon: ClipboardCheck }, { id: "hours", label: "Hours", icon: Clock3 }]
      : []),
    ...(isAdmin || actor.globalRole === "pm"
      ? [{ id: "studio-teams", label: isAdmin ? "Studio teams" : "My team", icon: Users }]
      : []),
    ...(isAdmin ||
    (actor.globalRole === "client" &&
      (selectedOrganization?.client_role === "owner" ||
        selectedOrganization?.can_manage_members === 1))
      ? [{ id: "team", label: "Team", icon: Users }]
      : []),
    ...(isAdmin
      ? [
          { id: "products", label: "Products", icon: Layers3 },
          { id: "templates", label: "Templates", icon: FileText },
        ]
      : []),
    ...(isAdmin ||
    (actor.globalRole === "client" &&
      (selectedOrganization?.client_role === "owner" ||
        selectedOrganization?.can_manage_billing === 1))
      ? [
          { id: "agreements", label: "Agreements", icon: ShieldCheck },
          { id: "invoices", label: "Invoices", icon: FileText },
        ]
      : []),
    ...(actor.globalRole !== "specialist" ? [{ id: "approvals", label: "Approvals", icon: ClipboardCheck }] : []),
    ...(isAdmin || actor.globalRole === "client" ? [{ id: "company", label: "Company", icon: BriefcaseBusiness }] : []),
    ...(isAdmin
      ? [
          { id: "reports", label: "Reports", icon: LayoutGrid },
          { id: "settings", label: "Studio settings", icon: ShieldCheck },
          { id: "automation", label: "Automation", icon: Clock3 },
          ...(brand.marketingEnabled ? [{ id: "marketing-leads", label: "Marketing leads", icon: Mail }] : []),
        ]
      : []),
    { id: "profile", label: "My profile", icon: Users },
  ].map((item) => ({ ...item, href: routeFor(item.id) }));

  return (
    <SidebarProvider
      className="app-shell studio-app-shell"
      style={{ "--sidebar-width": "12.75rem", "--sidebar-width-icon": "3.25rem" } as React.CSSProperties}
    >
      <StudioSidebar
        navigation={navItems}
        activeView={view}
        organizations={organizations}
        selectedOrganizationId={selectedOrgId}
        showOrganizationPicker={actor.globalRole !== "specialist" && (actor.globalRole !== "client" || organizations.length > 1)}
        actorName={actor.displayName}
        actorInitials={initials(actor.displayName)}
        actorRole={actor.jobTitle || roleLabel(actor.globalRole)}
        avatarUrl={actor.avatarUrl}
        onSelectView={setView}
        onSelectOrganization={(id) => {
          setSelectedOrgId(id);
          navigate(`/app/clients/${id}/overview`);
        }}
        onOpenReleaseNotes={() =>
          setModal({
            title: "Release notes",
            content: (
              <div className="modal-note">
                Email and Slack delivery status is available under Automation.
                Client records and audit history are retained.
              </div>
            ),
          })
        }
        onSignOut={logout}
      />

      <SidebarInset className="content-column">
        <header className="topbar">
          <div className="topbar-leading">
            <SidebarTrigger
              className="menu-toggle"
              aria-label="Toggle navigation"
            />
            <span className="crumb">
              {brand.name} <ChevronRight size={13} />
              <strong>
                {navItems.find((i) => i.id === view)?.label ?? "Overview"}
              </strong>
            </span>
          </div>
          <div className="topbar-actions">
            {selectedOrgId && (!routeOrg || routeOrg === selectedOrgId) && <SlackLink org={selectedOrgId} />}
            <WorkspaceNotifications key={actor.id} />
            <button
              className="search-box"
              type="button"
              aria-label="Search workspace"
              title="Search workspace (Ctrl K)"
              onClick={() => setSearchOpen(true)}
            >
              <Search size={16} />
              <span>Search</span>
              <kbd>Ctrl K</kbd>
            </button>
            <Link
              className="avatar top-avatar"
              to="/app/profile"
              title="My profile"
            >
              {actor.avatarUrl ? (
                <img src={actor.avatarUrl} alt={actor.displayName} />
              ) : (
                initials(actor.displayName)
              )}
            </Link>
          </div>
        </header>
        <div className="main-content">
          {error && (
            <div className="alert alert-error" role="alert">
              <span>
                <strong>We couldn’t finish that action.</strong>{" "}
                {humanError(error)}
              </span>
              <button
                className="icon-button"
                onClick={() => setError("")}
                aria-label="Dismiss error"
              >
                <X size={16} />
              </button>
            </div>
          )}
          {routeOrg && routeRequestId && workspaceResult?.org === routeOrg && workspaceResult.state === "ready" &&
            (detail?.request.id !== routeRequestId || detail.request.organizationId !== routeOrg) && (
              saving ? <div className="workspace-state" role="status">Loading request…</div> :
                <div className="workspace-state" role="alert">
                  <p>Request details could not be loaded. The request may be unavailable or your access may have changed.</p>
                  {requests.some((request) => request.id === routeRequestId && request.organizationId === routeOrg) &&
                    <Button type="button" variant="outline" onClick={() => void openRequest({ id: routeRequestId, organizationId: routeOrg })}>Retry</Button>}
                  <Button type="button" variant="ghost" onClick={() => navigate(`/app/clients/${routeOrg}/requests`)}>Back to requests</Button>
                </div>
            )}
          {renderView()}
          <footer className="page-footer">
            <span>
              {selectedOrganization?.name ?? brand.name}{" "}
              <span className="footer-dot">·</span> {new Date().getFullYear()}
            </span>
          </footer>
        </div>
      </SidebarInset>

      <SearchDialog open={searchOpen} onClose={() => setSearchOpen(false)} />
      {modal && (
        <Modal
          key={modal.title}
          title={modal.title}
          description={modal.description}
          saving={saving}
          onClose={() => {
            modal.onClose?.();
            setModal(null);
          }}
        >
          {error && (
            <div className="form-error" role="alert">
              {humanError(error)}
            </div>
          )}
          {modal.kind === "onboarding-review" ? onboarding ? (
            <OnboardingReviewForm
              onboarding={onboarding}
              saving={saving}
              onSave={saveOnboardingChecklist}
              onComplete={completeOnboarding}
              onDownloadFile={downloadOnboardingFile}
              onUploadFile={uploadOnboardingFile}
            />
          ) : <CompactEmpty title="Onboarding is not available" copy="Refresh the organization record and try again." /> : modal.content}
        </Modal>
      )}
      {detail && location.pathname === `/app/clients/${detail.request.organizationId}/requests/${detail.request.id}` && (
        <RequestDetail
          key={detail.request.id + ":" + detailFormKey}
          actionError={error}
          updateAvailable={detailUpdate}
          onDraftChange={onDetailDraftChange}
          onLoadUpdate={() => void reloadDetail("discard")}
          canSubmit={
            selectedOrganization?.client_role === "owner" ||
            selectedOrganization?.can_submit === 1
          }
          request={detail.request}
          data={detail.data}
          role={actor.globalRole}
          saving={saving}
          onClose={(event?: Event) => {
            if (event?.type === "focusScope.autoFocusOnUnmount") {
              closeDetail(event);
              return;
            }
            const org = detail.request.organizationId;
            closeDetail();
            setModal(null);
            navigate(`/app/clients/${org}/requests`);
          }}
          onRefresh={async () => {
            await refreshOrganization();
            await refreshSession();
            await reloadDetail();
          }}
          onAction={withBusy}
          setToast={setToast}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          <Check size={15} />
          {toast}
        </div>
      )}
      {saving && (
        <div className="busy-indicator" aria-label="Saving">
          <LoaderCircle size={16} className="spin" />
        </div>
      )}
    </SidebarProvider>
  );


}

export default App;
