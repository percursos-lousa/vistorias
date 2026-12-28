// Armazém no telemóvel (IndexedDB), usado pela página e pelo service worker (sw.js):
//  - «valores»: a sessão, as listas e a vistoria que está a ser preenchida;
//  - «vistorias»: vistorias validadas, à espera de envio ou já enviadas.
// As fotos ficam guardadas como bytes (ArrayBuffer) e são apagadas depois do envio.
(function (global) {
  'use strict';

  var BD = 'vistorias-lousa';
  var MANTER_ENVIADAS = 10;
  var DIAS_ENVIADAS = 30;
  var ESPERA_MAXIMA = 30 * 60 * 1000;

  function abrir() {
    return new Promise(function (resolve, reject) {
      var pedido = indexedDB.open(BD, 1);
      pedido.onupgradeneeded = function () {
        pedido.result.createObjectStore('valores');
        pedido.result.createObjectStore('vistorias', { keyPath: 'id' });
      };
      pedido.onsuccess = function () { resolve(pedido.result); };
      pedido.onerror = function () { reject(pedido.error); };
    });
  }

  // Faz uma operação numa loja e só responde quando ficou mesmo gravada.
  function operacao(loja, modo, fn) {
    return abrir().then(function (bd) {
      return new Promise(function (resolve, reject) {
        var tx = bd.transaction(loja, modo);
        var pedido = fn(tx.objectStore(loja));
        tx.oncomplete = function () { bd.close(); resolve(pedido && pedido.result); };
        tx.onerror = tx.onabort = function () { bd.close(); reject(tx.error || new Error('Não foi possível guardar.')); };
      });
    });
  }

  function ler(chave) { return operacao('valores', 'readonly', function (l) { return l.get(chave); }); }
  function gravar(chave, valor) { return operacao('valores', 'readwrite', function (l) { l.put(valor, chave); }); }
  function esquecer(chave) { return operacao('valores', 'readwrite', function (l) { l.delete(chave); }); }

  function obter(id) { return operacao('vistorias', 'readonly', function (l) { return l.get(id); }); }
  function guardar(reg) { return operacao('vistorias', 'readwrite', function (l) { l.put(reg); }); }
  function apagar(id) { return operacao('vistorias', 'readwrite', function (l) { l.delete(id); }); }
  function listar() {
    return operacao('vistorias', 'readonly', function (l) { return l.getAll(); }).then(function (todas) {
      return (todas || []).sort(function (a, b) { return b.criadaEm < a.criadaEm ? -1 : 1; });
    });
  }

  // vistoria: objeto a enviar; fotos: [{id, dados: ArrayBuffer}]
  function juntar(vistoria, fotos, url, email) {
    var agora = new Date().toISOString();
    return guardar({
      id: vistoria.id, estado: 'pendente', criadaEm: agora, atualizadaEm: agora,
      espaco: vistoria.espaco, email: email, vistoria: vistoria, fotos: fotos, url: url,
      tentativas: 0, proximaTentativa: 0, referencia: '', erro: '',
    });
  }

  function pedir(url, objeto) {
    return fetch(url, { method: 'POST', body: JSON.stringify(objeto), redirect: 'follow', credentials: 'omit' }).then(function (r) {
      return r.json().catch(function () { return { ok: false, temporario: true, erro: 'O servidor não respondeu como esperado.' }; });
    }, function () {
      return { ok: false, temporario: true, semRede: true };
    });
  }

  function paraBase64(buffer) {
    var bytes = new Uint8Array(buffer), partes = [];
    for (var i = 0; i < bytes.length; i += 0x6000) partes.push(String.fromCharCode.apply(null, bytes.subarray(i, i + 0x6000)));
    return btoa(partes.join(''));
  }

  // Envia as fotos que ainda não chegaram, uma a uma, e por fim a vistoria.
  function enviarTudo(reg, token) {
    var porEnviar = reg.fotos.filter(function (f) { return !f.enviada; });
    var cadeia = porEnviar.reduce(function (c, foto) {
      return c.then(function (r) {
        if (!r.ok) return r;
        return pedir(reg.url, { acao: 'foto', token: token, vistoria: reg.id, id: foto.id, dados: paraBase64(foto.dados) }).then(function (r2) {
          if (!r2.ok) return r2;
          foto.enviada = true;
          return guardar(reg).then(function () { return r2; });
        });
      });
    }, Promise.resolve({ ok: true }));
    return cadeia.then(function (r) {
      return r.ok ? pedir(reg.url, { acao: 'vistoria', token: token, vistoria: reg.vistoria }) : r;
    });
  }

  function enviarUma(id, forcar) {
    return Promise.all([obter(id), ler('sessao')]).then(function (x) {
      var reg = x[0], sessao = x[1];
      if (!reg || reg.estado !== 'pendente') return;
      if (!forcar && reg.proximaTentativa > Date.now()) return;
      // Só segue com a sessão de quem fez a vistoria.
      if (!sessao || sessao.email !== reg.email) return;
      return enviarTudo(reg, sessao.token).then(function (r) {
        if (r.fotosEmFalta) {
          reg.fotos.forEach(function (f) { if (r.fotosEmFalta.indexOf(f.id) >= 0) f.enviada = false; });
        }
        reg.atualizadaEm = new Date().toISOString();
        reg.erro = r.erro || '';
        reg.semRede = !!r.semRede;
        if (r.ok) {
          reg.estado = 'enviada';
          reg.referencia = String(r.referencia || '');
          reg.emailEnviado = !!r.emailEnviado;
          delete reg.fotos;
          delete reg.vistoria;
        } else if (r.sessaoTerminada) {
          return guardar(reg).then(function () {
            return ler('sessao').then(function (atual) {
              if (atual && atual.token === sessao.token) return esquecer('sessao');
            });
          });
        } else if (r.temporario) {
          reg.tentativas += 1;
          reg.proximaTentativa = r.semRede || r.fotosEmFalta ? 0 : Date.now() + Math.min(ESPERA_MAXIMA, 30000 * Math.pow(2, reg.tentativas - 1));
        } else {
          reg.estado = 'recusada';
          reg.erro = r.erro || 'A vistoria não foi aceite.';
        }
        return guardar(reg);
      });
    });
  }

  function comBloqueio(fn) {
    return global.navigator && navigator.locks ? navigator.locks.request('vistorias-envio', fn) : fn();
  }

  // Envia as pendentes, da mais antiga para a mais recente. Devolve quantas continuam por enviar.
  function enviarPendentes(forcar) {
    return comBloqueio(function () {
      return listar().then(function (todas) {
        return todas.filter(function (r) { return r.estado === 'pendente'; }).reverse().reduce(function (c, r) {
          return c.then(function () { return enviarUma(r.id, forcar); });
        }, Promise.resolve());
      }).then(limpar).then(listar).then(function (todas) {
        return todas.filter(function (r) { return r.estado === 'pendente'; }).length;
      });
    });
  }

  function limpar() {
    return listar().then(function (todas) {
      var limite = Date.now() - DIAS_ENVIADAS * 86400000;
      return Promise.all(todas.filter(function (r) { return r.estado === 'enviada'; }).filter(function (r, i) {
        return i >= MANTER_ENVIADAS || Date.parse(r.atualizadaEm) < limite;
      }).map(function (r) { return apagar(r.id); }));
    });
  }

  // Volta a pôr na fila uma vistoria recusada.
  function repetir(id) {
    return obter(id).then(function (reg) {
      if (!reg || reg.estado !== 'recusada') return;
      reg.estado = 'pendente'; reg.proximaTentativa = 0; reg.erro = '';
      return guardar(reg);
    });
  }

  global.Fila = {
    ler: ler, gravar: gravar, esquecer: esquecer, pedir: pedir, paraBase64: paraBase64,
    juntar: juntar, listar: listar, obter: obter, repetir: repetir, enviarPendentes: enviarPendentes,
  };
})(self);
