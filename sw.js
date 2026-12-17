/* 葙葙小屋 service worker
   index.html 一律 network-first，自動更新機制照常運作，不會被快取卡住舊版。 */
var CACHE = 'fam-shell-v10';
var SHELL = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE)
      .then(function (c) { return c.addAll(SHELL); })
      .then(function () { return self.skipWaiting(); })
      .catch(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        return k === CACHE ? null : caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return; /* Supabase 等外部請求不攔 */

  var isPage = req.mode === 'navigate' || /\/index\.html$/.test(url.pathname) || url.pathname.endsWith('/');
  if (isPage) {
    /* network-first：永遠先拿最新版，離線才用快取 */
    e.respondWith(
      /* cache:'no-store' 繞過 HTTP 快取，Android 才拿得到新版 index */
      fetch(req, { cache: 'no-store' }).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put('./index.html', copy); });
        return res;
      }).catch(function () {
        return caches.match('./index.html');
      })
    );
    return;
  }
  /* 圖標 / manifest：cache-first，背景更新 */
  e.respondWith(
    caches.match(req).then(function (hit) {
      var net = fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
        return res;
      }).catch(function () { return hit; });
      return hit || net;
    })
  );
});

/* 真推播：網站關掉時系統也會跳通知 */
self.addEventListener('push', function (e) {
  var data = {};
  try { data = e.data ? e.data.json() : {}; } catch (err) {
    try { data = { body: e.data ? e.data.text() : '' }; } catch (e2) {}
  }
  var title = data.title || '葙葙小屋';
  var opts = {
    body: data.body || '家人傳了新訊息',
    icon: 'icon-192.png',
    badge: 'icon-192.png',
    tag: data.tag || 'fam-message',
    renotify: true,
    data: { room: data.room || 'family', channel: data.channel || 'wechat', url: data.url || './index.html' }
  };
  e.waitUntil(self.registration.showNotification(title, opts));
});

self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var d = e.notification.data || {};
  var target = d.url || './index.html';
  e.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (c.url.indexOf(self.location.origin) === 0 && 'focus' in c) {
          c.postMessage({ type: 'fam-open-room', room: d.room, channel: d.channel });
          return c.focus();
        }
      }
      if (clients.openWindow) {
        var sep = target.indexOf('?') >= 0 ? '&' : '?';
        return clients.openWindow(target + sep + 'room=' + encodeURIComponent(d.room || 'family')
          + '&channel=' + encodeURIComponent(d.channel || 'wechat'));
      }
    })
  );
});
