self.addEventListener("push", (event) => {
  event.waitUntil(Promise.all([
    (async () => {
      let brand = { name: "Studio workspace", logoPath: "" };
      try {
        const response = await fetch("/api/branding", { cache: "no-store" });
        if (response.ok) brand = await response.json();
      } catch {}
      await self.registration.showNotification(brand.name, {
        body: "You have a workspace update.",
        ...(brand.logoPath ? { icon: brand.logoPath } : {}),
        tag: "studio-workspace-update",
      });
    })(),
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      for (const window of windows) window.postMessage({ type: "studio-workspace-update" });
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
