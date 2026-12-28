// Service worker: guarda a página no telemóvel (para abrir sem rede)
// e envia as vistorias pendentes quando a rede volta (Android/Chrome).
importScripts('fila.js');

var VERSAO = 'vistorias-v2';
var FICHEIROS = [
  './', 'index.html', 'estilos.css', 'app.js', 'fila.js', 'fotos.js', 'config.js',
  'logo.png', 'archivo.woff2', 'icone-192.png', 'icone-512.png', 'manifest.webmanifest',
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSAO).then(function (c) { return c.addAll(FICHEIROS); }).then(function () {
    return self.skipWaiting();
  }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (nomes) {
    return Promise.all(nomes.filter(function (n) { return n.indexOf('vistorias-') === 0 && n !== VERSAO; }).map(function (n) { return caches.delete(n); }));
  }).then(function () { return self.clients.claim(); }));
});

// Ficheiros da própria página: responde logo com a cópia guardada e atualiza-a em segundo plano.
self.addEventListener('fetch', function (e) {
  var pedido = e.request;
  if (pedido.method !== 'GET' || new URL(pedido.url).origin !== self.location.origin) return;
  e.respondWith(caches.open(VERSAO).then(function (cache) {
    return cache.match(pedido, { ignoreSearch: true }).then(function (guardado) {
      var daRede = fetch(pedido).then(function (resposta) {
        if (resposta && resposta.ok) cache.put(new URL(pedido.url).origin + new URL(pedido.url).pathname, resposta.clone());
        return resposta;
      }).catch(function () { return guardado; });
      if (guardado) { e.waitUntil(daRede); return guardado; }
      return daRede.then(function (r) { return r || cache.match('index.html'); });
    });
  }));
});

function avisarPaginas() {
  return self.clients.matchAll({ includeUncontrolled: true }).then(function (lista) {
    lista.forEach(function (c) { c.postMessage({ tipo: 'fila-atualizada' }); });
  });
}

function enviar() {
  return Fila.enviarPendentes(false).then(function (restantes) {
    return avisarPaginas().then(function () { return restantes; });
  });
}

self.addEventListener('sync', function (e) {
  if (e.tag !== 'enviar-vistorias') return;
  e.waitUntil(enviar().then(function (restantes) {
    // Se ainda há vistorias por enviar, o navegador volta a tentar mais tarde.
    if (restantes > 0) throw new Error('Ainda há vistorias por enviar.');
  }));
});

self.addEventListener('message', function (e) {
  if (!e.data) return;
  if (e.data.tipo === 'enviar') e.waitUntil(enviar());
  // Outra aplicação no mesmo endereço (github.io) pode limpar as cópias guardadas: repõe o que faltar.
  if (e.data.tipo === 'completar') {
    e.waitUntil(caches.open(VERSAO).then(function (c) {
      return c.keys().then(function (k) { if (k.length < FICHEIROS.length) return c.addAll(FICHEIROS); });
    }).catch(function () { /* sem rede: fica para a próxima */ }));
  }
});
