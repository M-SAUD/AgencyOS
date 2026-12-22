import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { Link } from "react-router-dom";
import { studioApi } from "@/lib/studio-api";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "./ui/dialog";

type Notice = {
  id: string;
  organization_id: string | null;
  request_id: string | null;
  event_key: string;
  title: string;
  body: string;
  read_at: string | null;
};

export function WorkspaceNotifications() {
  const [items, setItems] = useState<Notice[]>([]);
  const [error, setError] = useState(false);
  const [open, setOpen] = useState(false);
  const [push, setPush] = useState<{
    publicKey: string | null;
    enabled: boolean;
  }>();
  const [pushStatus, setPushStatus] = useState("");
  const [updatingPush, setUpdatingPush] = useState(false);
  const supportsPush =
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window;

  useEffect(() => {
    if (!open || !supportsPush) return;
    let active = true;
    void studioApi<{ publicKey: string | null; enabled: boolean }>("/api/push")
      .then((state) => {
        if (active) setPush(state);
      })
      .catch(() => {
        if (active)
          setPushStatus("Browser notification settings could not load.");
      });
    return () => {
      active = false;
    };
  }, [open, supportsPush]);

  const togglePush = async () => {
    if (!push || updatingPush) return;
    setUpdatingPush(true);
    setPushStatus("");
    try {
      if (push.enabled) {
        await studioApi("/api/push", "DELETE");
        setPush({ ...push, enabled: false });
        setPushStatus("Browser notifications disabled for this session.");
        return;
      }
      if (!push.publicKey) return;
      if ((await Notification.requestPermission()) !== "granted") {
        setPushStatus(
          "Allow notifications in your browser settings to enable them here.",
        );
        return;
      }
      const applicationServerKey = Uint8Array.from(
        atob(push.publicKey.replace(/-/g, "+").replace(/_/g, "/")),
        (character) => character.charCodeAt(0),
      );
      await navigator.serviceWorker.register("/workspace-push.js");
      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      const previousKey = subscription?.options.applicationServerKey;
      const matchesKey =
        previousKey?.byteLength === applicationServerKey.length &&
        new Uint8Array(previousKey).every(
          (value, index) => value === applicationServerKey[index],
        );
      if (subscription && !matchesKey) {
        await subscription.unsubscribe();
        subscription = null;
      }
      subscription ??= await registration.pushManager.subscribe({
        applicationServerKey,
        userVisibleOnly: true,
      });
      await studioApi("/api/push", "PUT", { endpoint: subscription.endpoint });
      setPush({ ...push, enabled: true });
      setPushStatus("Browser notifications enabled for this session.");
    } catch {
      setPushStatus(
        "Unable to change browser notifications. Check your browser settings and try again.",
      );
    } finally {
      setUpdatingPush(false);
    }
  };

  const testPush = async () => {
    if (!push?.enabled || updatingPush) return;
    setUpdatingPush(true);
    setPushStatus("");
    try {
      await studioApi("/api/push/test", "POST");
      setPushStatus(
        "Your browser’s push service accepted the test. Check this device for a workspace notification.",
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (
        message === "browser push subscription expired" ||
        message === "browser push not enabled"
      ) {
        if (message === "browser push subscription expired") {
          try {
            const registration =
              await navigator.serviceWorker.getRegistration();
            const subscription =
              await registration?.pushManager.getSubscription();
            await subscription?.unsubscribe();
          } catch {
            // The server already removed the expired subscription.
          }
        }
        setPush({ ...push, enabled: false });
        setPushStatus("Enable browser notifications again for this session.");
      } else if (message === "browser push test rate limited") {
        setPushStatus("Test limit reached. Try again in 15 minutes.");
      } else {
        setPushStatus(
          "The test could not be sent. Try again or contact the studio.",
        );
      }
    } finally {
      setUpdatingPush(false);
    }
  };

  useEffect(() => {
    let active = true;
    let loading = false;
    const refresh = async () => {
      if (loading || document.visibilityState !== "visible") return;
      loading = true;
      try {
        const data = await studioApi<{ notifications: Notice[] }>(
          "/api/notifications",
        );
        if (active) {
          setItems(data.notifications);
          setError(false);
        }
      } catch {
        if (active) setError(true);
      } finally {
        loading = false;
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 20_000);
    const onPush = (event: MessageEvent) => {
      if (event.data?.type === "studio-workspace-update" || event.data?.type === "zellink-workspace-update") void refresh();
    };
    const onReturnToWorkspace = () => {
      void refresh();
    };
    navigator.serviceWorker?.addEventListener("message", onPush);
    document.addEventListener("visibilitychange", onReturnToWorkspace);
    window.addEventListener("focus", onReturnToWorkspace);
    return () => {
      active = false;
      window.clearInterval(timer);
      navigator.serviceWorker?.removeEventListener("message", onPush);
      document.removeEventListener("visibilitychange", onReturnToWorkspace);
      window.removeEventListener("focus", onReturnToWorkspace);
    };
  }, [open]);

  const markAll = async () => {
    try {
      await studioApi("/api/notifications/read-all", "POST");
      const data = await studioApi<{ notifications: Notice[] }>(
        "/api/notifications",
      );
      setItems(data.notifications);
      setError(false);
    } catch {
      setError(true);
    }
  };
  const markRead = async (id: string) => {
    try {
      await studioApi(`/api/notifications/${id}/read`, "POST");
      setItems((current) =>
        current.map((item) =>
          item.id === id
            ? { ...item, read_at: new Date().toISOString() }
            : item,
        ),
      );
      setError(false);
    } catch {
      setError(true);
    }
  };
  const unread = items.filter((item) => !item.read_at).length;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          aria-label={
            unread ? `Notifications, ${unread} unread` : "Notifications"
          }
        >
          <Bell size={16} />
          {unread > 0 && <span>{unread}</span>}
        </Button>
      </DialogTrigger>
      <DialogContent className="studio-dialog">
        <DialogTitle>Notifications</DialogTitle>
        <DialogDescription>Updates from your workspace.</DialogDescription>
        {(push?.enabled || push?.publicKey) && (
          <Button
            variant="outline"
            disabled={updatingPush}
            onClick={() => void togglePush()}
          >
            {push.enabled
              ? "Disable browser notifications"
              : "Enable browser notifications"}
          </Button>
        )}
        {push?.enabled && push.publicKey && (
          <Button
            variant="outline"
            disabled={updatingPush}
            onClick={() => void testPush()}
          >
            Send test notification
          </Button>
        )}
        {supportsPush && push && !push.publicKey && (
          <p>Browser notifications are awaiting studio setup.</p>
        )}
        {!supportsPush && (
          <p>This browser setup does not support push notifications.</p>
        )}
        {pushStatus && <p role="status">{pushStatus}</p>}
        {error && (
          <p role="alert">
            Could not refresh notifications. Try again shortly.
          </p>
        )}
        {unread > 0 && (
          <Button variant="outline" onClick={() => void markAll()}>
            Mark all read
          </Button>
        )}
        {items.length === 0 && !error && <p>No notifications yet.</p>}
        <ul className="form-grid">
          {items.map((item) => (
            <li key={item.id}>
              <strong>
                {item.title}
                {!item.read_at && " · Unread"}
              </strong>
              <p>{item.body}</p>
              {item.organization_id && item.request_id && (
                <Link
                  onClick={() => {
                    setOpen(false);
                    void markRead(item.id);
                  }}
                  to={`/app/clients/${encodeURIComponent(item.organization_id)}/requests/${encodeURIComponent(item.request_id)}`}
                >
                  Open request
                </Link>
              )}
              {item.organization_id &&
                item.event_key.startsWith("billing:") &&
                Boolean(item.event_key.split(":")[1]) &&
                ["invoice_issued", "payment_recorded"].includes(
                  item.event_key.split(":")[2],
                ) && (
                  <DialogClose asChild>
                    <Link
                      to={`/app/clients/${encodeURIComponent(item.organization_id)}/invoices/${encodeURIComponent(item.event_key.split(":")[1])}`}
                    >
                      Open invoice
                    </Link>
                  </DialogClose>
                )}
              {item.organization_id &&
                item.event_key.startsWith("permission:") && (
                  <DialogClose asChild>
                    <Link
                      onClick={() => void markRead(item.id)}
                      to={`/app/clients/${encodeURIComponent(item.organization_id)}/overview`}
                    >
                      Open workspace
                    </Link>
                  </DialogClose>
                )}
              {!item.read_at && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void markRead(item.id)}
                >
                  Mark as read
                </Button>
              )}
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
