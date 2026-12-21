/* 葙葙小屋 service worker
   index.html 一律 network-first，自動更新機制照常運作，不會被快取卡住舊版。 */
var CACHE = 'fam-shell-v20';
var SHELL = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE)
      .then(function (c) {
        /* 逐個存：圖標還沒上傳(404)也不能拖垮 index.html 的快取 */
        return Promise.all(SHELL.map(function (u) {
          return c.add(u).catch(function () {});
        }));
      })
      .then(function () { return self.skipWaiting(); })
      .catch(function () { return self.skipWaiting(); })
  );
});

var OFFLINE_HTML = '<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8">'
  + '<meta name="viewport" content="width=device-width, initial-scale=1">'
  + '<title>葙葙小屋</title></head>'
  + '<body style="margin:0;background:#faf6f1;color:#3d3330;'
  + 'font-family:-apple-system,sans-serif;display:flex;flex-direction:column;'
  + 'align-items:center;justify-content:center;min-height:100vh;padding:28px;text-align:center">'
  + '<div style="font-size:34px;color:#c98a6b">\u2302</div>'
  + '<div style="font-size:22px;font-weight:700;letter-spacing:.1em;margin:8px 0 6px">'
  + '\u8459\u8459\u5c0f\u5c4b</div>'
  + '<div style="color:#9a8b84;font-size:15px;line-height:1.7">'
  + '\u7db2\u8def\u4e0d\u7a69\uff0c\u5c0f\u5c4b\u9580\u9580\u5361\u4f4f\u4e86\u3002'
  + '<br>\u9ede\u4e0b\u9762\u91cd\u65b0\u6574\u7406\u5c31\u6703\u597d\uff0c'
  + '\u767b\u5165\u548c\u8a2d\u5b9a\u4e0d\u6703\u6d88\u5931\u3002</div>'
  + '<button onclick="location.replace(location.pathname+\'?v=boot&t=\'+Date.now())" '
  + 'style="margin-top:22px;border:0;background:#c98a6b;color:#fff;font-size:17px;'
  + 'font-weight:700;padding:15px 38px;border-radius:999px">'
  + '\u91cd\u65b0\u6574\u7406</button></body></html>';

function offlineResponse() {
  return new Response(OFFLINE_HTML, {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8' }
  });
}

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        return k === CACHE ? null : caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
      .then(function () {
        return self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      }).then(function (list) {
        list.forEach(function (c) { c.postMessage({ type: 'fam-sw-updated' }); });
      })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return; /* Supabase 等外部請求不攔 */
  /* 版本檢查直通網路：攔截的話慢網逾時會回舊快取 index，
     頁面讀到舊版號就誤報「已經是最新版」、自動更新永遠不觸發 */
  if (url.searchParams.has('__vcheck')) return;

  var isPage = req.mode === 'navigate' || /\/index\.html$/.test(url.pathname) || url.pathname.endsWith('/');
  if (isPage) {
    /* network-first：永遠先拿最新版，離線才用快取 */
    e.respondWith(
      /* cache:'no-store' 繞過 HTTP 快取，Android 才拿得到新版 index。
         但網路掛住時不能讓整頁白著等：4.5 秒沒回來就先給快取版，
         背景拿到新版照樣存起來；連快取都沒有就給可見的離線頁。 */
      new Promise(function (resolve) {
        var done = false;
        function finish(r) { if (!done) { done = true; resolve(r); } }
        var timer = setTimeout(function () {
          caches.match('./index.html').then(function (hit) {
            finish(hit || offlineResponse());
          }).catch(function () { finish(offlineResponse()); });
        }, 4500);
        fetch(req, { cache: 'no-store' }).then(function (res) {
          clearTimeout(timer);
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put('./index.html', copy); })
            .catch(function () {});
          finish(res);
        }).catch(function () {
          clearTimeout(timer);
          caches.match('./index.html').then(function (hit) {
            finish(hit || offlineResponse());
          }).catch(function () { finish(offlineResponse()); });
        });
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

/* 瀏覽器換掉訂閱時，用舊鑰匙重訂並通知頁面存回伺服器 */
self.addEventListener('pushsubscriptionchange', function (e) {
  var key = e.oldSubscription && e.oldSubscription.options
    ? e.oldSubscription.options.applicationServerKey : null;
  e.waitUntil(
    self.registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: key || undefined
    }).then(function (sub) {
      return clients.matchAll({ type: 'window', includeUncontrolled: true })
        .then(function (list) {
          list.forEach(function (c) {
            c.postMessage({ type: 'fam-push-resub', sub: sub.toJSON() });
          });
        });
    }).catch(function () {})
  );
});
