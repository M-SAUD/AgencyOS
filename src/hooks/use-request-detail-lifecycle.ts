import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { NavigateFunction } from "react-router-dom";
import type { DetailData, Request, Task } from "../app-types";
import { readRequestDetail } from "../components/request-actions";
import { ApiError, errorMessage } from "../components/app-utils";

type RequestDetail = { request: Request; data: DetailData };

type RequestDetailLifecycleOptions = {
  pathname: string;
  routeOrganizationId: string;
  routeRequestId?: string;
  requests: Request[];
  saving: boolean;
  modalOpen: boolean;
  navigate: NavigateFunction;
  setSaving: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string>>;
  setRequests: Dispatch<SetStateAction<Request[]>>;
  setTasks: Dispatch<SetStateAction<Task[]>>;
  refreshSession: () => Promise<void>;
};

export function useRequestDetailLifecycle({
  pathname,
  routeOrganizationId,
  routeRequestId,
  requests,
  saving,
  modalOpen,
  navigate,
  setSaving,
  setError,
  setRequests,
  setTasks,
  refreshSession,
}: RequestDetailLifecycleOptions) {
  const [detail, setDetail] = useState<RequestDetail | null>(null);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const detailDirty = useRef(false);
  const detailOpener = useRef<HTMLElement | null>(null);
  const restoreDetailFocus = useRef(false);
  const detailLoadSequence = useRef(0);
  const currentPath = useRef(pathname);
  const currentRouteRequestId = useRef(routeRequestId);
  currentPath.current = pathname;
  currentRouteRequestId.current = routeRequestId;

  const onDraftChange = useCallback((dirty: boolean) => {
    detailDirty.current = dirty;
  }, []);

  useEffect(() => {
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!detailDirty.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, []);

  const openRequest = useCallback(async (
    request: Pick<Request, "id" | "organizationId">,
    mode: "open" | "refresh" | "discard" = "open",
  ) => {
    const sequence = ++detailLoadSequence.current;
    const startedPath = currentPath.current;
    if (mode === "open") {
      restoreDetailFocus.current = false;
      const active = document.activeElement;
      detailOpener.current = active instanceof HTMLElement && active !== document.body ? active : null;
    }
    setSaving(true);
    setError("");
    try {
      const loaded = await readRequestDetail(request);
      if (sequence !== detailLoadSequence.current || currentPath.current !== startedPath) return;
      if (mode !== "refresh") detailDirty.current = false;
      if (mode === "discard") setFormKey((current) => current + 1);
      setUpdateAvailable(false);
      const targetPath = `/app/clients/${request.organizationId}/requests/${request.id}`;
      if (pathname !== targetPath) navigate(targetPath);
      setDetail(loaded);
    } catch (cause) {
      if (sequence === detailLoadSequence.current && currentPath.current === startedPath)
        setError(errorMessage(cause));
    } finally {
      if (sequence === detailLoadSequence.current) setSaving(false);
    }
  }, [navigate, pathname, setError, setSaving]);

  useEffect(() => {
    if (routeRequestId && (detail?.request.id !== routeRequestId || detail.request.organizationId !== routeOrganizationId)) {
      if (detail) setDetail(null);
      const request = requests.find((item) => item.id === routeRequestId && item.organizationId === routeOrganizationId);
      if (request) void openRequest(request);
    }
    if (!routeRequestId && detail) {
      detailDirty.current = false;
      setDetail(null);
    }
  }, [detail, openRequest, requests, routeOrganizationId, routeRequestId]);

  const detailRequest = detail?.request;
  useEffect(() => {
    if (!detailRequest || saving || modalOpen) return;
    const controller = new AbortController();
    let fetching = false;
    const refresh = async () => {
      if (fetching || document.visibilityState !== "visible") return;
      fetching = true;
      try {
        const next = await readRequestDetail(detailRequest, controller.signal);
        if (controller.signal.aborted || JSON.stringify(next) === JSON.stringify(detail)) return;
        if (detailDirty.current) {
          setUpdateAvailable(true);
          return;
        }
        setDetail((current) => current?.request === detailRequest ? next : current);
      } catch (cause) {
        if (!controller.signal.aborted && cause instanceof ApiError && [401, 403, 404].includes(cause.status)) {
          setDetail(null);
          setRequests((current) => current.filter((item) => item.id !== detailRequest.id));
          setTasks((current) => current.filter((item) => item.request_id !== detailRequest.id));
          setError("request_access_changed");
          navigate("/app/overview");
          void refreshSession().catch(() => undefined);
        }
      } finally {
        fetching = false;
      }
    };
    const refreshFromPush = (event: MessageEvent) => {
      if (event.data?.type === "studio-workspace-update" || event.data?.type === "zellink-workspace-update") void refresh();
    };
    const onVisible = () => void refresh();
    const timer = window.setInterval(onVisible, 20_000);
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    navigator.serviceWorker?.addEventListener("message", refreshFromPush);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
      navigator.serviceWorker?.removeEventListener("message", refreshFromPush);
    };
  }, [detail, detailRequest, modalOpen, navigate, refreshSession, saving, setError, setRequests, setTasks]);

  const reloadDetail = useCallback(async (mode: "refresh" | "discard" = "refresh") => {
    if (!detail) return;
    const request = requests.find((item) => item.id === detail.request.id) ?? detail.request;
    await openRequest(request, mode);
  }, [detail, openRequest, requests]);

  const closeDetail = useCallback((event?: Event) => {
    if (event?.type === "focusScope.autoFocusOnUnmount") {
      event.preventDefault();
      if (currentRouteRequestId.current && !restoreDetailFocus.current) return;
      if (restoreDetailFocus.current && detailOpener.current?.isConnected) detailOpener.current.focus();
      restoreDetailFocus.current = false;
      detailOpener.current = null;
      return;
    }
    detailDirty.current = false;
    restoreDetailFocus.current = true;
    // Let the route change unmount the dialog before clearing its detail state.
    // Clearing it here makes the route effect briefly reload the same request.
    setUpdateAvailable(false);
  }, []);

  return { detail, updateAvailable, formKey, onDraftChange, openRequest, reloadDetail, closeDetail };
}
