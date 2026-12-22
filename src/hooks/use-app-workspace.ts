import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { NavigateFunction } from "react-router-dom";
import type { Dashboard, Onboarding, Organization, Project, Request, Session, Task, TeamMember } from "../app-types";
import type { ClientOverviewData } from "../components/client-dashboard";
import { ApiError, api, errorMessage } from "../components/app-utils";

function scopeUnavailable(cause: unknown) {
  return cause instanceof ApiError && [403, 404].includes(cause.status);
}

export function useAppWorkspace({
  routeOrg,
  navigate,
  setLoading,
  setError,
}: {
  routeOrg: string;
  navigate: NavigateFunction;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string>>;
}) {
  const [session, setSession] = useState<Session | null>(null);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [selectedOrgId, setSelectedOrgId] = useState(routeOrg);
  const [projects, setProjects] = useState<Project[]>([]);
  const [requests, setRequests] = useState<Request[]>([]);
  const [onboarding, setOnboarding] = useState<Onboarding | null>(null);
  const [clientOverview, setClientOverview] = useState<ClientOverviewData | null>(null);
  const [workspaceResult, setWorkspaceResult] = useState<{ org: string; state: "ready" | "error" } | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const selectedOrgRef = useRef(selectedOrgId);
  selectedOrgRef.current = selectedOrgId;
  const workspaceRefresh = useRef(0);

  useEffect(() => {
    if (routeOrg && routeOrg !== selectedOrgId) setSelectedOrgId(routeOrg);
  }, [routeOrg, selectedOrgId]);

  const refreshSession = useCallback(async (preferredId?: string) => {
    const current = await api<Session>("/api/auth/session");
    setSession(current);
    if (!current.authenticated || !current.actor) {
      setOrganizations([]);
      setDashboard(null);
      setSelectedOrgId("");
      setProjects([]);
      setRequests([]);
      setTasks([]);
      setMembers([]);
      setOnboarding(null);
      setClientOverview(null);
      return;
    }
    const [orgs, dash] = await Promise.all([
      api<{ organizations: Organization[] }>("/api/organizations"),
      api<{ dashboard: Dashboard }>("/api/dashboard"),
    ]);
    const dashboardOrgs = Array.isArray(dash.dashboard.organizations)
      ? dash.dashboard.organizations
      : [];
    const mergedOrganizations = orgs.organizations.map((org) => ({
      ...(dashboardOrgs.find((item) => item.id === org.id) ?? {}),
      ...org,
    }));
    setOrganizations(mergedOrganizations);
    setDashboard(dash.dashboard);
    setTasks(dash.dashboard.tasks ?? []);
    const nextId =
      preferredId && mergedOrganizations.some((org) => org.id === preferredId)
        ? preferredId
        : selectedOrgRef.current &&
            mergedOrganizations.some((org) => org.id === selectedOrgRef.current)
          ? selectedOrgRef.current
          : (mergedOrganizations[0]?.id ?? "");
    setSelectedOrgId(nextId);
  }, []);

  const actor = session?.actor;
  const refreshOrganization = useCallback(
    async (organizationId = selectedOrgId, requireOnboarding = false) => {
      const refreshId = ++workspaceRefresh.current;
      const isCurrent = () => refreshId === workspaceRefresh.current && organizationId === selectedOrgRef.current;
      if (!organizationId || !actor) {
        setProjects([]);
        setRequests([]);
        setOnboarding(null);
        setClientOverview(null);
        setWorkspaceResult(null);
        return;
      }
      const readRequests = (org: string) => api<{ requests: Request[] }>(`/api/orgs/${org}/requests`)
        .catch((cause: unknown) => {
          if (scopeUnavailable(cause)) return { requests: [], inaccessible: org };
          throw cause;
        });
      const requestPromise =
        actor.globalRole === "pm" || actor.globalRole === "specialist"
          ? Promise.all(organizations.map((org) => readRequests(org.id))).then((items) => ({
              requests: items.flatMap((item) => item.requests),
              inaccessible: items.flatMap((item) => "inaccessible" in item ? [item.inaccessible] : []),
            }))
          : readRequests(organizationId).then((item) => ({
              requests: item.requests,
              inaccessible: "inaccessible" in item ? [item.inaccessible] : [],
            }));
      const memberPromise =
        actor.globalRole === "client" || actor.globalRole === "admin" || actor.globalRole === "super_admin"
          ? api<{ members: TeamMember[] }>(`/api/orgs/${organizationId}/members`)
              .then((result) => { if (isCurrent()) setMembers(result.members); })
              .catch(() => { if (isCurrent()) setMembers([]); })
          : Promise.resolve();
      const tasksPromise =
        actor.globalRole === "pm" || actor.globalRole === "specialist" || actor.globalRole === "admin" || actor.globalRole === "super_admin"
          ? api<{ tasks: Task[] }>("/api/tasks")
              .then((result) => { if (isCurrent()) setTasks(result.tasks); })
              .catch(() => { if (isCurrent()) setTasks([]); })
          : Promise.resolve();
      const clientOverviewPromise = actor.globalRole === "client"
        ? api<ClientOverviewData>(`/api/orgs/${organizationId}/client-overview`).catch(() => null)
        : Promise.resolve(null);
      try {
        const [projectResult, requestResult, onboardingResult, , , clientOverviewResult] = await Promise.all([
          api<{ projects: Project[] }>(`/api/orgs/${organizationId}/projects`).catch((cause: unknown) => {
            if (scopeUnavailable(cause)) return null;
            throw cause;
          }),
          requestPromise,
          api<{ onboarding: Onboarding }>(`/api/orgs/${organizationId}/onboarding`)
            .catch(() => ({ onboarding: null as unknown as Onboarding })),
          memberPromise,
          tasksPromise,
          clientOverviewPromise,
        ]);
        if (!isCurrent()) return;
        if (!projectResult || requestResult.inaccessible.includes(organizationId)) {
          setProjects([]);
          setRequests(requestResult.requests.filter((request) => request.organizationId !== organizationId));
          setMembers([]);
          setOnboarding(null);
          setClientOverview(null);
          setSelectedOrgId("");
          navigate("/app/overview", { replace: true });
          setError("request_access_changed");
          await refreshSession();
          return;
        }
        setRequests(requestResult.requests);
        setProjects(projectResult.projects);
        setOnboarding(onboardingResult.onboarding);
        setClientOverview(clientOverviewResult);
        setError("");
        setWorkspaceResult({ org: organizationId, state: "ready" });
        if (requireOnboarding && !onboardingResult.onboarding) throw new Error("onboarding_refresh_failed");
        if (requestResult.inaccessible.length > 0) await refreshSession();
      } catch (cause) {
        if (!isCurrent()) return;
        setWorkspaceResult({ org: organizationId, state: "error" });
        throw cause;
      }
    },
    [actor, organizations, selectedOrgId, navigate, refreshSession, setError],
  );

  useEffect(() => {
    let live = true;
    void api<Session>("/api/auth/session")
      .then(async (current) => {
        if (!live) return;
        if (!current.authenticated) {
          setSession(current);
          setLoading(false);
          return;
        }
        setSession(current);
        await refreshSession();
        if (live) setLoading(false);
      })
      .catch((cause: unknown) => {
        if (live) {
          setError(errorMessage(cause));
          setLoading(false);
        }
      });
    return () => { live = false; };
  }, [refreshSession, setError, setLoading]);

  useEffect(() => {
    if (!actor || !selectedOrgId) return;
    void refreshOrganization(selectedOrgId).catch((cause: unknown) => setError(errorMessage(cause)));
  }, [actor, selectedOrgId, refreshOrganization, setError]);

  return {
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
    setMembers,
    refreshSession,
    refreshOrganization,
  };
}
