self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let data = {
    title: 'Alerta Operacional — Nô Bai 245',
    body: 'Nova atividade crítica no painel administrativo.',
    route: '/',
    tag: 'nobai245-admin-push',
    urgent: true,
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      data = { ...data, ...parsed };
    } catch {
      data.body = event.data.text() || data.body;
    }
  }

  const options = {
    body: data.body,
    icon: '/logo-pwa.png',
    badge: '/logo-pwa.png',
    tag: data.tag,
    renotify: true,
    requireInteraction: true,
    vibrate: data.urgent ? [500, 200, 500, 200, 800] : [250, 120, 250],
    data: {
      route: data.route || '/',
    },
    actions: [
      { action: 'open', title: 'Abrir Painel' },
    ],
  };

  event.waitUntil(
    self.registration.showNotification(`Nô Bai 245 • ${data.title}`, options)
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetRoute = event.notification?.data?.route || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          if ('navigate' in client) {
            client.navigate(targetRoute);
          }
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetRoute);
      }
    })
  );
});