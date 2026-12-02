self.addEventListener("push", (event) => {
  event.waitUntil(Promise.all([
    self.registration.showNotification("Zellink Studio", {
      body: "You have a workspace update.",
      icon: "/favicon.ico",
      tag: "zellink-workspace-update",
    }),
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      for (const window of windows) window.postMessage({ type: "zellink-workspace-update" });
    }),
  ]));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
    const workspace = windows.find((window) => new URL(window.url).pathname.startsWith("/app/"));
    return workspace ? workspace.focus() : self.clients.openWindow("/app/overview");
  }));
});
