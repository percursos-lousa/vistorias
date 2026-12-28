// Página dos serviços: informar que uma anomalia está resolvida.
// Abre-se pelo botão do pedido de reparação; a ligação só dá acesso a essa anomalia.
(function () {
  'use strict';

  var url = (window.VISTORIAS_CONFIG || {}).enderecoServidor || '';
  var chave = new URLSearchParams(location.search).get('a') || '';
  var app = document.getElementById('app');
  var $ = function (id) { return document.getElementById(id); };
  var S = { a: null, imagem: '', nome: '', nota: '', foto: null, urlFoto: '', erro: '', ocupado: '', feito: false };
  var GRAVIDADES = { Ligeira: 1, Moderada: 2, Grave: 3, 'Crítica': 4 };

  function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function minuscula(s) { return s.charAt(0).toLowerCase() + s.slice(1); }
  function topo(titulo, sub) {
    return '<header class="topo"><div class="lin"><span>Câmara Municipal da Lousã</span><img src="logo.png" width="51" height="46" alt="Câmara Municipal da Lousã"></div><h1>' + esc(titulo) + '</h1>' + (sub ? '<p>' + esc(sub) + '</p>' : '') + '</header>';
  }
  function resumo() {
    var a = S.a, g = GRAVIDADES[a.gravidade] || 1;
    return (S.imagem ? '<div class="fotos"><img src="' + S.imagem + '" alt="Foto da anomalia"></div>' : '') + '<h2 class="leg">' + esc(a.anomalia) + '</h2><p>' + esc(a.equipamento) + ', ' + esc(minuscula(a.componente)) + '<br>' + esc(a.espaco)
      + '</p><span class="tag g' + g + '">' + esc(a.gravidade) + '</span><dl class="dados sep"><dt>Trabalhos necessários</dt><dd>' + esc(a.trabalhos) + '</dd>' + (a.prazo ? '<dt>Prazo para reparar</dt><dd>' + esc(a.prazo) + '</dd>' : '') + '</dl>';
  }

  function ver() {
    if (S.feito) {
      app.innerHTML = '<div class="fim" role="status"><h1>Obrigado</h1><p>Ficou registado que esta anomalia está resolvida:</p><p><b>' + esc(S.a.anomalia) + '</b><br>' + esc(S.a.equipamento) + ', ' + esc(minuscula(S.a.componente)) + '<br>' + esc(S.a.espaco) + '</p><p>Já pode fechar esta página.</p></div>';
      return;
    }
    if (!S.a) {
      app.innerHTML = topo('Informar que está resolvido') + '<main><p class="vazio" role="status">' + esc(S.erro || 'A abrir…') + '</p>' + (S.erro ? '<button class="lig" data-a="abrir">Tentar outra vez</button>' : '') + '</main>';
      return;
    }
    if (S.a.resolvida) {
      app.innerHTML = topo('Já está resolvida', S.a.pedido && 'Pedido ' + S.a.pedido) + '<main><p class="certo">Esta anomalia foi dada como resolvida em ' + esc(S.a.resolvidaEm) + '. Não é preciso fazer mais nada.</p>' + resumo() + '</main>';
      return;
    }
    app.innerHTML = topo('Informar que está resolvido', S.a.pedido && 'Pedido ' + S.a.pedido) + '<main>' + resumo()
      + '<div class="bloco"><label class="leg" for="nome">O seu nome</label><input class="campo" id="nome" autocomplete="name" maxlength="120" value="' + esc(S.nome) + '"></div>'
      + '<div class="bloco"><label class="leg" for="nota">Nota (opcional)</label><textarea id="nota" rows="2" maxlength="600">' + esc(S.nota) + '</textarea></div>'
      + '<div class="bloco"><p class="leg">Foto da reparação (opcional)</p><div class="fts">' + (S.foto
        ? '<div class="ft"><img src="' + S.urlFoto + '" alt="Foto da reparação"><button data-a="semFoto" aria-label="Remover foto"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>'
        : '<label class="mais"><span>' + (S.ocupado === 'foto' ? 'A preparar…' : 'Juntar foto') + '</span><input type="file" id="foto" accept="image/*"' + (S.ocupado ? ' disabled' : '') + '></label>')
      + '</div><p class="dica">Não fotografe pessoas.</p></div>' + (S.erro ? '<p class="erro" role="alert">' + esc(S.erro) + '</p>' : '') + '</main>'
      + '<div class="pe"><button class="bt" data-a="confirmar"' + (S.ocupado ? ' disabled' : '') + '>' + (S.ocupado === 'envio' ? 'A enviar…' : 'Confirmar que está resolvido') + '</button></div>';
  }
  function falhar(m) {
    S.erro = m;
    ver();
    var e = app.querySelector('.erro');
    if (e) e.scrollIntoView({ block: 'center' });
  }
  function mensagem(r) { return r.semRede ? 'Sem ligação à internet. Tente outra vez.' : r.erro || 'Não foi possível abrir. Tente outra vez.'; }

  var A = {
    abrir: function () {
      S.erro = '';
      ver();
      Fila.pedir(url, { acao: 'verAnomalia', chave: chave }).then(function (r) {
        if (!r.ok) { S.erro = mensagem(r); return ver(); }
        S.a = r;
        if (r.fotos[0]) S.imagem = Fotos.endereco(r.fotos[0]);
        ver();
      });
    },
    semFoto: function () { S.foto = null; ver(); },
    confirmar: function () {
      if (S.ocupado) return;
      if (!S.nome.trim()) { falhar('Escreva o seu nome.'); return $('nome').focus(); }
      S.ocupado = 'envio'; S.erro = '';
      ver();
      Fila.pedir(url, { acao: 'resolver', chave: chave, nome: S.nome.trim(), nota: S.nota.trim(), foto: S.foto ? Fila.paraBase64(S.foto) : '' }).then(function (r) {
        S.ocupado = '';
        if (!r.ok) return falhar(mensagem(r));
        S.feito = true;
        ver();
        window.scrollTo(0, 0);
      });
    },
  };
  app.addEventListener('click', function (e) {
    var b = e.target.closest('[data-a]');
    if (b && !b.disabled) A[b.dataset.a]();
  });
  app.addEventListener('input', function (e) {
    if (e.target.id === 'nome') S.nome = e.target.value;
    if (e.target.id === 'nota') S.nota = e.target.value;
  });
  app.addEventListener('change', function (e) {
    var f = e.target.id === 'foto' && e.target.files[0];
    if (!f) return;
    S.ocupado = 'foto'; S.erro = '';
    ver();
    Fotos.reduzir(f).then(function (dados) {
      S.ocupado = ''; S.foto = dados;
      S.urlFoto = URL.createObjectURL(new Blob([dados], { type: 'image/jpeg' }));
      ver();
    }, function () { S.ocupado = ''; falhar('Não foi possível abrir esta foto. Tente outra.'); });
  });
  A.abrir();
})();
