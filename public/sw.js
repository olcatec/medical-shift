// お知らせの受け取りだけを行う。画面のファイルは保存しない（古い版が残るのを防ぐため）
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('push', (e) => {
  let data = {}
  try { data = e.data.json().data ?? {} } catch { /* 中身がなくても、通知は必ず出す */ }
  e.waitUntil(self.registration.showNotification(data.title || 'シフト作成', {
    body: data.body || 'お知らせがあります', icon: '/icon-192.png', badge: '/badge-96.png', lang: 'ja', data: { path: data.path || '/' } }))
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const url = new URL(e.notification.data?.path ?? '/', self.location.origin)
  if (url.origin !== self.location.origin) return
  // 入力の途中かもしれないので、開いている画面は動かさない
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    .then((all) => all.find((c) => c.url === url.href)?.focus() ?? self.clients.openWindow(url.href)))
})
