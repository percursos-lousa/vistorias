// Página das vistorias: escolher o espaço, registar anomalias, rever e validar.
// Tudo o que é preenchido fica guardado no telemóvel, mesmo que a página se feche.
(function () {
  'use strict';

  var FOTOS_ANOMALIA = 3;
  var MAX_ANOMALIAS = 30;
  var MAX_FOTOS = 50;
  var OUTRO = 'Outro componente';

  var url = (window.VISTORIAS_CONFIG || {}).enderecoServidor || '';
  var PAGINA = location.origin + location.pathname.replace(/[^/]*$/, '');   // para os botões dos emails
  var app = document.getElementById('app');
  var $ = function (id) { return document.getElementById(id); };

  var G = [null,
    { n: 'Ligeira', t: 'Desgaste sem risco. Basta vigiar.' },
    { n: 'Moderada', t: 'Precisa de reparação, mas pode continuar em uso.' },
    { n: 'Grave', t: 'Risco de lesão. Reparar com prioridade.' },
    { n: 'Crítica', t: 'Perigo imediato. Impedir já o uso do equipamento.' }];
  var ESTADOS = ['Em condições de uso', 'Uso condicionado', 'A encerrar'];

  var S = {
    tela: 'carregar', utilizador: null, sessao: null, listas: null,
    v: null,                       // vistoria em curso
    procura: '', fila: [], erro: '', ocupado: false,
    entrada: { email: '', codigo: '', mensagem: '' },
    ultima: null,                  // id da última vistoria validada
    destino: null,                 // ecrã pedido por uma ligação de um email
    // consulta e seguimento
    c: { lista: null, aviso: '', estado: 'Por remeter', espaco: '', mostrar: 30, ref: '', escolhidas: {}, para: '', chave: '', fotos: null, pedido: null },
  };

  // ---------- Utilitários ----------
  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; });
  }
  function plural(n, um, varios) { return n + ' ' + (n === 1 ? um : varios); }
  function minuscula(s) { return s.charAt(0).toLowerCase() + s.slice(1); }
  function novoId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    var b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-');
  }
  function quando(iso) {
    return new Intl.DateTimeFormat('pt-PT', { timeZone: 'Europe/Lisbon', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  }
  var enderecos = {};
  function urlFoto(foto) {
    if (!enderecos[foto.id]) enderecos[foto.id] = URL.createObjectURL(new Blob([foto.dados], { type: 'image/jpeg' }));
    return enderecos[foto.id];
  }
  function largarFotos() {
    Object.keys(enderecos).forEach(function (id) { URL.revokeObjectURL(enderecos[id]); });
    enderecos = {};
  }

  // ---------- Listas ----------
  function espaco() {
    return S.listas.espacos.find(function (e) { return e.nome === S.v.espaco; }) || { nome: S.v.espaco, tipo: '', prazo: true, equipamentos: S.v.equipamentos };
  }
  function grupos(eq) { return S.listas.equipamentos[eq] || []; }
  function tipoDe(eq, comp) {
    var tipo = 'Geral';
    grupos(eq).forEach(function (g) { g.componentes.forEach(function (c) { if (c[0] === comp) tipo = c[1]; }); });
    return tipo;
  }
  // Anomalias possíveis num componente: [[anomalia, trabalho sugerido]]
  function anomaliasDe(eq, comp) {
    var a = S.listas.anomalias;
    return (a[tipoDe(eq, comp)] || a.Geral || []).concat(a.Todos || []);
  }
  function sugestao(f, anomalia) {
    var x = anomaliasDe(f.equipamento, f.componente).find(function (a) { return a[0] === anomalia; });
    return x ? x[1] : '';
  }

  // ---------- Rascunho ----------
  var temporizador = null;
  function gravarRascunho() {
    clearTimeout(temporizador);
    temporizador = null;
    var p = S.v ? Fila.gravar('rascunho', S.v) : Fila.esquecer('rascunho');
    return p.catch(function () {
      S.erro = 'Não foi possível guardar no telemóvel. Verifique o espaço livre.';
      ver();
    });
  }
  function gravarDepois() {
    clearTimeout(temporizador);
    temporizador = setTimeout(gravarRascunho, 400);
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden' && temporizador) gravarRascunho();
  });

  // ---------- Peças dos ecrãs ----------
  function svg(caminho, tamanho) {
    return '<svg width="' + (tamanho || 22) + '" height="' + (tamanho || 22) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + caminho + '</svg>';
  }
  var SETA = '<span class="seta">' + svg('<path d="M9 5l7 7-7 7"/>') + '</span>';
  var ICONES = {
    parque: '<path d="M4 34L11 6H29L36 34M15 6V25M25 6V25M13 26H27"/>',
    teia: '<path d="M20 4L5 35H35ZM20 4V35M15 14.500H25M10 25H30M20 14.500L10 25M20 14.500L30 25"/>',
    campo: '<path d="M4 32V10H36V32M4 17H36M4 24H36M12 10V32M20 10V32M28 10V32"/>',
  };
  function icone(tipo) {
    var k = /campo/i.test(tipo) ? 'campo' : /teia/i.test(tipo) ? 'teia' : 'parque';
    return '<svg width="36" height="36" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONES[k] + '</svg>';
  }
  function topo(titulo, sub, voltar) {
    return '<header class="topo"><div class="lin">'
      + (voltar ? '<button class="volta" data-a="voltar">' + svg('<path d="M15 5l-7 7 7 7"/>') + 'Voltar</button>' : '<span>Câmara Municipal da Lousã</span>')
      + '<img src="logo.png" width="51" height="46" alt="Câmara Municipal da Lousã"></div><h1 tabindex="-1">' + esc(titulo) + '</h1>' + (sub ? '<p>' + esc(sub) + '</p>' : '') + '</header>';
  }
  function nivel(g) {
    return '<span class="nv" aria-hidden="true">' + [1, 2, 3, 4].map(function (i) { return '<i' + (i <= g ? ' class="on"' : '') + '></i>'; }).join('') + '</span>';
  }
  function etiqueta(g) { return '<span class="tag g' + g + '">' + nivel(g) + G[g].n + '</span>'; }
  function opcoes(nome, lista, escolhida) {
    return lista.map(function (x, i) {
      return '<label><input type="radio" name="' + nome + '" id="' + nome + '-' + i + '" value="' + esc(x) + '"' + (x === escolhida ? ' checked' : '') + '><span>' + esc(x) + '</span></label>';
    }).join('');
  }
  function mensagemErro() { return S.erro ? '<p class="erro" role="alert">' + esc(S.erro) + '</p>' : ''; }
  function itens(editar) {
    return S.v.anomalias.map(function (x, i) {
      return '<li class="it"><img src="' + urlFoto(x.fotos[0]) + '" alt="Foto da anomalia ' + (i + 1) + '"><div><h3>' + esc(x.anomalia) + '</h3><p>'
        + esc(x.equipamento) + ', ' + esc(minuscula(x.componente)) + '</p>' + etiqueta(x.gravidade)
        + (editar ? '<div class="ac"><button class="lig" data-a="editar" data-i="' + i + '">Editar</button><button class="lig" data-a="remover" data-i="' + i + '">Remover</button></div>' : '') + '</div></li>';
    }).join('');
  }
  function listaEspacos() {
    var q = S.procura.trim().toLowerCase(), tipos = [];
    S.listas.espacos.forEach(function (e) { if (tipos.indexOf(e.tipo) < 0) tipos.push(e.tipo); });
    return tipos.map(function (t) {
      var x = S.listas.espacos.filter(function (e) { return e.tipo === t && e.nome.toLowerCase().indexOf(q) >= 0; });
      return x.length ? '<h2 class="grupo">' + esc(t) + '</h2>' + x.map(function (e) {
        return '<button class="esp" data-a="abrir" data-i="' + S.listas.espacos.indexOf(e) + '">' + icone(e.tipo) + '<span>' + esc(e.nome) + '</span>' + SETA + '</button>';
      }).join('') : '';
    }).join('') || '<p class="vazio">Nenhum espaço com esse nome.</p>';
  }

  // ---------- Painéis do ecrã inicial ----------
  function situacao(r) {
    if (r.estado === 'recusada') return 'Não foi aceite: ' + r.erro;
    if (!S.sessao) return 'Entre de novo para enviar.';
    if (r.email !== S.sessao.email) return 'Só segue quando entrar quem a fez.';
    if (r.semRede) return 'Sem rede. Segue quando houver ligação.';
    return r.erro || 'A enviar.';
  }
  function paineis() {
    var h = '', porEnviar = S.fila.filter(function (r) { return r.estado !== 'enviada'; });
    if (S.v && S.v.anomalias.length) {
      h += '<section class="painel"><h2>Vistoria por concluir</h2><p>' + esc(S.v.espaco) + ', ' + plural(S.v.anomalias.length, 'anomalia', 'anomalias')
        + '</p><div class="ac"><button class="lig" data-a="continuar">Continuar</button><button class="lig" data-a="descartar">Apagar</button></div></section>';
    }
    if (porEnviar.length) {
      h += '<section class="painel" aria-live="polite"><h2>' + plural(porEnviar.length, 'vistoria por enviar', 'vistorias por enviar') + '</h2><ul>' + porEnviar.map(function (r) {
        return '<li><b>' + esc(r.espaco) + '</b>' + esc(situacao(r)) + '</li>';
      }).join('') + '</ul>' + (S.sessao ? '<button class="lig" data-a="tentar">Tentar enviar agora</button>' : '') + '</section>';
    }
    if (!S.sessao) h += '<section class="painel"><h2>A sessão terminou</h2><p>Pode continuar a registar. Para enviar, entre de novo.</p><button class="lig" data-a="entrarDeNovo">Entrar</button></section>';
    return h;
  }

  // ---------- Ecrãs ----------
  var telas = {
    carregar: function () { return topo('Vistorias') + '<main><p class="vazio">A abrir…</p></main>'; },

    entrar: function () {
      return topo('Vistorias', 'Parques infantis e outros equipamentos', S.listas ? 'inicio' : '') + '<main><div class="bloco"><label class="leg" for="email">O seu email</label>'
        + '<input class="campo" id="email" type="email" autocomplete="email" inputmode="email" autocapitalize="none" spellcheck="false" value="' + esc(S.entrada.email) + '">'
        + '<p class="dica">Vai receber um código para entrar. Só é preciso da primeira vez neste telemóvel.</p>' + mensagemErro() + '</div></main>'
        + '<div class="pe"><button class="bt" data-a="pedirCodigo"' + (S.ocupado ? ' disabled' : '') + '>' + (S.ocupado ? 'A pedir o código…' : 'Receber código') + '</button></div>';
    },

    codigo: function () {
      return topo('Escreva o código', S.entrada.email, 'entrar') + '<main><div class="bloco"><label class="leg" for="codigo">Código de 6 algarismos</label>'
        + '<input class="campo codigo" id="codigo" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" value="' + esc(S.entrada.codigo) + '">'
        + '<p class="dica">' + esc(S.entrada.mensagem) + ' Veja também a pasta do lixo eletrónico.</p>' + mensagemErro() + '</div>'
        + '<button class="lig" data-a="pedirCodigo"' + (S.ocupado ? ' disabled' : '') + '>Pedir outro código</button></main>'
        + '<div class="pe"><button class="bt" data-a="confirmarCodigo"' + (S.ocupado ? ' disabled' : '') + '>' + (S.ocupado ? 'A confirmar…' : 'Entrar') + '</button></div>';
    },

    inicio: function () {
      return topo('Que espaço vai vistoriar?') + '<main>' + mensagemErro() + '<div id="paineis">' + paineis() + '</div>'
        + '<input class="campo" id="procura" type="search" placeholder="Procurar" aria-label="Procurar espaço" value="' + esc(S.procura) + '"><div id="espacos">' + listaEspacos() + '</div>'
        + (S.utilizador ? '<p class="conta">' + esc(S.utilizador.email) + '<br><button class="lig" data-a="sair">Sair deste telemóvel</button></p>' : '') + '</main>'
        + '<div class="pe"><button class="bt" data-a="consultar">Consultar anomalias</button></div>';
    },

    vistoria: function () {
      var n = S.v.anomalias.length;
      return topo(S.v.espaco, 'Vistoria de ' + quando(S.v.iniciadaEm), 'inicio') + '<main>' + mensagemErro() + '<h2 class="leg">Escolha o equipamento</h2>'
        + espaco().equipamentos.map(function (e, i) {
          var q = S.v.anomalias.filter(function (x) { return x.equipamento === e; }).length;
          return '<button class="esp" data-a="equipamento" data-i="' + i + '"><span>' + esc(e) + (q ? '<small>' + plural(q, 'anomalia', 'anomalias') + '</small>' : '') + '</span>' + SETA + '</button>';
        }).join('')
        + '<h2 class="leg sep">' + (n ? plural(n, 'anomalia registada', 'anomalias registadas') : 'Sem anomalias registadas') + '</h2><ul>' + itens(true) + '</ul></main>'
        + '<div class="pe"><button class="bt" data-a="rever">Concluir vistoria</button></div>';
    },

    componente: function () {
      return topo(S.v.equipamento, 'Escolha o componente com a anomalia', 'vistoria') + '<main>' + grupos(S.v.equipamento).map(function (g) {
        return '<h2 class="leg">' + esc(g.grupo) + '</h2><div class="ch cp">' + g.componentes.map(function (c) {
          return '<button data-a="nova" data-c="' + esc(c[0]) + '">' + esc(c[0]) + '</button>';
        }).join('') + '</div>';
      }).join('') + '<div class="ch cp"><button data-a="nova" data-c="' + OUTRO + '">' + OUTRO + '</button></div></main>';
    },

    anomalia: function () {
      var f = S.v.ficha, g = G[f.gravidade], lista = anomaliasDe(f.equipamento, f.componente).map(function (a) { return a[0]; });
      if (f.anomalia && lista.indexOf(f.anomalia) < 0) lista.push(f.anomalia);
      return topo(S.v.editar < 0 ? 'Nova anomalia' : 'Editar anomalia', f.equipamento + ', ' + minuscula(f.componente), 'sim')
        + '<main><fieldset class="bloco"><legend class="leg">Qual é a anomalia?</legend><div class="ch">' + opcoes('anomalia', lista, f.anomalia) + '</div></fieldset>'
        + '<fieldset class="bloco"><legend class="leg">Gravidade</legend><div class="gr">' + [1, 2, 3, 4].map(function (i) {
          return '<label class="g' + i + '"><input type="radio" name="gravidade" id="gravidade-' + i + '" value="' + i + '"' + (f.gravidade === i ? ' checked' : '') + '><span>' + nivel(i) + G[i].n + '</span></label>';
        }).join('') + '</div>' + (g ? '<p class="exp g' + f.gravidade + '">' + g.t + '</p>' : '') + '</fieldset>'
        + '<div class="bloco"><label class="leg" for="trabalhos">Trabalhos necessários</label><textarea id="trabalhos" rows="3" maxlength="600">' + esc(f.trabalhos) + '</textarea><p class="dica">O texto é sugerido pela anomalia. Pode alterá-lo.</p></div>'
        + (espaco().prazo ? '<div class="bloco"><label class="leg" for="prazo">Prazo para reparar (opcional)</label><input class="campo" type="date" id="prazo" value="' + esc(f.prazo) + '"><p class="dica">Preencha na inspeção mensal. Se ficar vazio, não aparece no relatório.</p></div>' : '')
        + '<div class="bloco"><p class="leg">Foto da anomalia</p><div class="fts">' + f.fotos.map(function (x, i) {
          return '<div class="ft"><img src="' + urlFoto(x) + '" alt="Foto ' + (i + 1) + '"><button data-a="semFoto" data-i="' + i + '" aria-label="Remover foto ' + (i + 1) + '">' + svg('<path d="M6 6l12 12M18 6L6 18"/>') + '</button></div>';
        }).join('') + (f.fotos.length < FOTOS_ANOMALIA ? '<label class="mais">' + svg('<path d="M4 8h4l2-3h4l2 3h4v11H4z"/><circle cx="12" cy="13" r="3"/>') + '<span>' + (S.ocupado ? 'A preparar…' : f.fotos.length ? 'Outra foto' : 'Tirar foto') + '</span><input type="file" id="foto" accept="image/*"' + (S.ocupado ? ' disabled' : '') + '></label>' : '')
        + '</div><p class="dica">Não fotografe pessoas.</p></div>' + mensagemErro() + '</main>'
        + '<div class="pe"><button class="bt" data-a="guardar"' + (S.ocupado ? ' disabled' : '') + '>Guardar anomalia</button></div>';
    },

    rever: function () {
      return topo('Rever e validar', S.v.espaco, 'vistoria') + '<main><fieldset class="bloco"><legend class="leg">Estado geral do espaço</legend><div class="ch">' + opcoes('estado', ESTADOS, S.v.estadoGeral)
        + '</div><p class="dica">Sugerido pela gravidade das anomalias. A decisão é sua.</p></fieldset>'
        + '<div class="bloco"><label class="leg" for="observacoes">Observações (opcional)</label><textarea id="observacoes" rows="2" maxlength="1000">' + esc(S.v.observacoes) + '</textarea></div>'
        + '<h2 class="leg">' + (S.v.anomalias.length ? 'Anomalias no relatório' : 'Sem anomalias') + '</h2><ul>' + itens(false) + '</ul>' + mensagemErro() + '</main>'
        + '<div class="pe"><button class="bt" data-a="validar"' + (S.ocupado ? ' disabled' : '') + '>Validar e enviar relatório</button></div>';
    },

    fim: function () {
      var r = S.fila.find(function (x) { return x.id === S.ultima; }) || {}, titulo, texto;
      if (r.estado === 'enviada') {
        titulo = r.emailEnviado ? 'Relatório enviado' : 'Vistoria recebida';
        texto = r.emailEnviado ? 'O relatório seguiu para ' + r.email + ', com o PDF em anexo.' : 'O email ainda não seguiu. Volta a ser tentado automaticamente dentro de uma hora.';
      } else if (r.estado === 'recusada') { titulo = 'Vistoria por enviar'; texto = situacao(r); }
      else if (r.semRede || r.erro || !S.sessao) { titulo = 'Vistoria guardada'; texto = 'Ficou guardada neste telemóvel. ' + situacao(r); }
      else { titulo = 'A enviar…'; texto = 'Pode demorar até um minuto, conforme as fotos. A vistoria já está guardada neste telemóvel.'; }
      return '<div class="fim" role="status"><h1 tabindex="-1">' + titulo + '</h1>' + (r.referencia ? '<p class="ref">' + esc(r.referencia) + '</p>' : '')
        + '<p><b>' + esc(r.espaco) + '</b></p><p>' + esc(texto) + '</p><button class="bt" data-a="recomecar">Nova vistoria</button></div>';
    },
  };

  // ---------- Consulta e seguimento das anomalias ----------
  var ESTADOS_ANOMALIA = ['Por remeter', 'Remetida', 'Resolvida'];
  var miniaturas = {};            // chave -> endereço da imagem, ou '' se não houver
  function chave(x) { return x.ref + '.' + x.n; }
  function nivelDe(x) { return G.findIndex(function (g) { return g && g.n === x.gravidade; }); }
  function filtradas(estados) {
    return (S.c.lista || []).filter(function (x) {
      return estados.indexOf(x.estado) >= 0 && (!S.c.espaco || x.espaco === S.c.espaco) && (!S.c.ref || x.ref === S.c.ref);
    });
  }
  function remetiveis() {
    return filtradas(['Por remeter', 'Remetida']).sort(function (a, b) {
      return ESTADOS_ANOMALIA.indexOf(a.estado) - ESTADOS_ANOMALIA.indexOf(b.estado) || nivelDe(b) - nivelDe(a);
    });
  }
  function miniatura(x) {
    var m = miniaturas[chave(x)];
    return m ? '<img class="mini" src="' + m + '" alt="">' : '<span class="mini" data-mini="' + chave(x) + '"></span>';
  }
  // Pede as imagens pequenas que faltam no ecrã, 10 de cada vez.
  var aPedirMiniaturas = false;
  function pedirMiniaturas() {
    if (aPedirMiniaturas || !S.sessao) return;
    var faltam = Array.prototype.map.call(app.querySelectorAll('[data-mini]'), function (e) { return e.dataset.mini; }).filter(function (c) { return !(c in miniaturas); }).slice(0, 10);
    if (!faltam.length) return;
    aPedirMiniaturas = true;
    Fila.pedir(url, { acao: 'miniaturas', token: S.sessao.token, anomalias: faltam.map(partir) }).then(function (r) {
      aPedirMiniaturas = false;
      if (!r.ok) return;
      faltam.forEach(function (c) {
        miniaturas[c] = r.imagens[c] ? Fotos.endereco(r.imagens[c]) : '';
        var e = app.querySelector('[data-mini="' + c + '"]');
        if (e && miniaturas[c]) {
          var im = document.createElement('img');
          im.className = 'mini'; im.alt = ''; im.src = miniaturas[c];
          e.replaceWith(im);
        }
      });
      pedirMiniaturas();
    });
  }
  function partir(c) { var p = c.split('.'); return { ref: p[0], n: Number(p[1]) }; }
  function escolhidas() { return remetiveis().filter(function (x) { return S.c.escolhidas[chave(x)]; }); }
  function semLista() {
    return '<main><p class="vazio" role="status">' + esc(S.c.aviso || 'A carregar as anomalias…') + '</p>'
      + (S.c.aviso ? (S.sessao ? '<button class="lig" data-a="recarregar">Tentar outra vez</button>' : '<button class="lig" data-a="entrarDeNovo">Entrar</button>') : '') + '</main>';
  }
  function seletorEspacos() {
    var nomes = S.c.lista.map(function (x) { return x.espaco; }).filter(function (x, i, l) { return l.indexOf(x) === i; }).sort();
    return '<select class="campo" id="espaco" aria-label="Espaço"><option value="">Todos os espaços</option>' + nomes.map(function (n) {
      return '<option' + (n === S.c.espaco ? ' selected' : '') + '>' + esc(n) + '</option>';
    }).join('') + '</select>';
  }
  function linhaAnomalia(x) {
    return miniatura(x) + '<span><b>' + esc(x.anomalia) + '</b><small>' + esc(x.equipamento) + ', ' + esc(minuscula(x.componente)) + '</small><small>' + esc(x.espaco) + '</small>'
      + etiqueta(nivelDe(x)) + (x.estado === 'Remetida' ? '<small>Remetida a ' + esc(x.remetidaA) + ', ' + esc(x.remetidaEm.slice(0, 10)) + '</small>' : '')
      + (x.estado === 'Resolvida' ? '<small>Resolvida em ' + esc(x.resolvidaEm.slice(0, 10)) + '</small>' : '') + '</span>';
  }
  function textoBotaoPedido() {
    var n = escolhidas().length;
    return S.ocupado ? 'A preparar o pedido…' : n ? 'Receber pedido com ' + plural(n, 'anomalia', 'anomalias') : 'Escolha as anomalias';
  }

  telas.consulta = function () {
    var h = topo('Anomalias', '', 'sim');
    if (!S.c.lista) return h + semLista();
    var x = filtradas([S.c.estado]);
    return h + '<main>' + mensagemErro() + '<div class="fl">' + ESTADOS_ANOMALIA.map(function (e, i) {
      return '<button data-a="filtrar" data-i="' + i + '" aria-pressed="' + (e === S.c.estado) + '">' + ['Por remeter', 'Remetidas', 'Resolvidas'][i] + '<b>' + filtradas([e]).length + '</b></button>';
    }).join('') + '</div>' + seletorEspacos() + (x.length ? x.slice(0, S.c.mostrar).map(function (a) {
      return '<button class="sel" data-a="detalhe" data-c="' + chave(a) + '">' + linhaAnomalia(a) + '</button>';
    }).join('') : '<p class="vazio">Nenhuma anomalia nesta lista.</p>') + (x.length > S.c.mostrar ? '<button class="lig" data-a="mostrarMais">Mostrar mais</button>' : '') + '</main>'
      + (remetiveis().length ? '<div class="pe"><button class="bt" data-a="escolher">Escolher para remeter</button></div>' : '');
  };

  telas.escolher = function () {
    var h = topo('Escolher anomalias', S.c.ref ? 'Vistoria ' + S.c.ref : S.c.espaco || 'Todos os espaços', 'sim');
    if (!S.c.lista) return h + semLista();
    var x = remetiveis();
    if (!x.length) return h + '<main><p class="vazio">Não há anomalias por resolver' + (S.c.ref ? ' nesta vistoria' : '') + '.</p></main>';
    return h + '<main>' + x.map(function (a) {
      var c = chave(a);
      return '<label class="sel"><input type="checkbox" name="escolha" id="e-' + c + '" value="' + c + '"' + (S.c.escolhidas[c] ? ' checked' : '') + '><span class="cx">' + svg('<path d="M5 12l5 5 9-10"/>', 20) + '</span>' + linhaAnomalia(a) + '</label>';
    }).join('') + '<div class="bloco sep"><label class="leg" for="para">Para quem vai remeter?</label><input class="campo" id="para" type="email" multiple inputmode="email" autocapitalize="none" spellcheck="false" value="' + esc(S.c.para) + '">'
      + '<p class="dica">Email de quem vai despachar. Fica registado na base de dados. O pedido chega ao seu email, para o reencaminhar.</p></div>' + mensagemErro() + '</main>'
      + '<div class="pe"><button class="bt" id="pedir" data-a="remeter"' + (S.ocupado ? ' disabled' : '') + '>' + textoBotaoPedido() + '</button></div>';
  };

  telas.pedido = function () {
    var p = S.c.pedido;
    return '<div class="fim" role="status"><h1 tabindex="-1">Pedido enviado para o seu email</h1><p class="ref">' + esc(p.ref) + '</p><p>Reencaminhe-o para <b>' + esc(p.para) + '</b>. Tem ' + plural(p.n, 'anomalia', 'anomalias')
      + ', cada uma com o botão para informar que está resolvida.</p><button class="bt" data-a="consultar">Consultar anomalias</button></div>';
  };

  telas.detalhe = function () {
    var x = S.c.lista && S.c.lista.find(function (a) { return chave(a) === S.c.chave; });
    if (!x) return topo('Anomalia', '', 'sim') + (S.c.lista ? '<main><p class="vazio">Esta anomalia já não existe no registo.</p></main>' : semLista());
    var f = S.c.fotos;
    var imagens = function (l, alt) { return '<div class="fotos">' + l.map(function (u) { return '<img src="' + u + '" alt="' + alt + '">'; }).join('') + '</div>'; };
    return topo(x.anomalia, x.equipamento + ', ' + minuscula(x.componente), 'sim') + '<main>' + mensagemErro()
      + (f ? imagens(f.fotos, 'Foto da anomalia') : '<p class="dica" role="status">A carregar as fotos…</p>')
      + '<p class="estado">' + x.estado + '</p>' + etiqueta(nivelDe(x)) + '<dl class="dados sep"><dt>Espaço</dt><dd>' + esc(x.espaco) + '</dd><dt>Trabalhos necessários</dt><dd>' + esc(x.trabalhos) + '</dd>'
      + (x.prazo ? '<dt>Prazo para reparar</dt><dd>' + esc(x.prazo) + '</dd>' : '') + '</dl>'
      + '<h2 class="leg">Percurso</h2><ul class="hist"><li><b>Registada</b><span>' + esc(x.registada) + ', na vistoria ' + esc(x.ref) + '</span></li>' + x.historico.map(function (h) {
        return '<li><b>' + esc(h.titulo) + '</b><span>' + esc(h.quando) + (h.texto ? ', ' + esc(h.texto) : '') + '</span></li>';
      }).join('') + '</ul>' + (f && f.resolucao.length ? '<h2 class="leg">Foto da reparação</h2>' + imagens(f.resolucao, 'Foto da reparação') : '')
      + (x.estado === 'Remetida' ? '<div class="bloco sep"><label class="leg" for="novo-destino">Remetida a</label><input class="campo" id="novo-destino" type="email" multiple inputmode="email" autocapitalize="none" spellcheck="false" value="' + esc(x.remetidaA) + '">'
        + '<div class="ac"><button class="lig" data-a="corrigir" data-c="destinatario">Guardar destinatário</button><button class="lig" data-a="corrigir" data-c="anular">Afinal não foi remetida</button></div></div>' : '') + '</main>'
      + (x.estado === 'Resolvida' ? '<div class="pe"><button class="bt s" data-a="corrigir" data-c="reabrir"' + (S.ocupado ? ' disabled' : '') + '>Reabrir anomalia</button></div>' : '');
  };

  function carregarAnomalias() {
    S.c.aviso = '';
    if (!S.sessao) { S.c.aviso = 'A sessão terminou. Entre de novo para consultar.'; return redesenhar(); }
    Fila.pedir(url, { acao: 'anomalias', token: S.sessao.token }).then(function (r) {
      if (r.ok) S.c.lista = r.anomalias;
      else {
        if (r.sessaoTerminada) { S.sessao = null; Fila.esquecer('sessao'); }
        S.c.aviso = r.semRede ? 'Sem rede. Para consultar as anomalias é preciso ligação.' : r.erro || 'Não foi possível carregar.';
      }
      if (['consulta', 'escolher', 'detalhe'].indexOf(S.tela) >= 0) redesenhar();
    });
  }
  // Abre um dos ecrãs do seguimento com a lista atualizada.
  function abrirSeguimento(tela) {
    S.c.lista = null;
    ir(tela);
    carregarAnomalias();
  }
  function abrirDetalhe(c) {
    S.c.chave = c; S.c.fotos = null;
    if (!S.sessao) return;
    Fila.pedir(url, { acao: 'fotos', token: S.sessao.token, anomalia: partir(c) }).then(function (r) {
      if (S.c.chave !== c) return;
      S.c.fotos = r.ok ? { fotos: r.fotos.map(Fotos.endereco), resolucao: r.resolucao.map(Fotos.endereco) } : { fotos: [], resolucao: [] };
      if (S.tela === 'detalhe') redesenhar();
    });
  }
  // Ligações dos emails: ?remeter=VT-2026-0001 ou ?anomalia=VT-2026-0001.2
  function lerDestino() {
    var p = new URLSearchParams(location.search), r = p.get('remeter'), a = p.get('anomalia');
    if (r && /^VT-\d{4}-\d+$/.test(r)) S.destino = { ref: r };
    if (a && /^VT-\d{4}-\d+\.\d+$/.test(a)) S.destino = { chave: a };
    if (location.search) history.replaceState(null, '', location.pathname);
  }
  function abrirDestino() {
    var d = S.destino;
    S.destino = null;
    if (d.ref) { S.c.ref = d.ref; S.c.espaco = ''; S.c.escolhidas = {}; abrirSeguimento('escolher'); }
    else { S.c.ref = ''; abrirDetalhe(d.chave); abrirSeguimento('detalhe'); }
  }

  var DA_VISTORIA = ['inicio', 'vistoria', 'componente', 'anomalia', 'rever'];
  function ver() { app.innerHTML = telas[S.tela](); pedirMiniaturas(); }

  var guardaVoltar = false;       // para o botão «voltar» do telemóvel não fechar a página
  function ir(tela) {
    S.tela = tela; S.erro = '';
    if (S.v && DA_VISTORIA.indexOf(tela) >= 0) S.v.tela = tela;
    ver();
    window.scrollTo(0, 0);
    var h = app.querySelector('h1');
    if (h && h.tabIndex === -1) h.focus({ preventScroll: true });
    if (tela !== 'inicio' && tela !== 'entrar' && !guardaVoltar) { history.pushState({}, ''); guardaVoltar = true; }
  }
  function anterior() {
    if (S.tela === 'anomalia') { S.v.ficha = null; gravarDepois(); return S.v.editar < 0 ? 'componente' : 'vistoria'; }
    return { codigo: 'entrar', entrar: S.listas ? 'inicio' : '', vistoria: 'inicio', componente: 'vistoria', rever: 'vistoria', fim: 'inicio', consulta: 'inicio', escolher: 'consulta', detalhe: 'consulta', pedido: 'consulta' }[S.tela];
  }
  window.addEventListener('popstate', function () {
    guardaVoltar = false;
    if (S.ocupado) { history.pushState({}, ''); guardaVoltar = true; return; }
    recuar();
  });
  function recuar() {
    var a = anterior();
    if (!a) return;
    if (a !== 'consulta') return ir(a);
    S.c.ref = '';
    if (S.c.lista) ir(a); else abrirSeguimento(a);
  }
  // Redesenha sem perder o sítio onde se estava.
  function redesenhar() {
    var id = document.activeElement && document.activeElement.id;
    ver();
    if (id && $(id)) $(id).focus({ preventScroll: true });
  }
  function falhar(mensagem) {
    S.erro = mensagem;
    redesenhar();
    var e = app.querySelector('.erro');
    if (e) e.scrollIntoView({ block: 'center' });
  }

  // ---------- Fotos ----------
  function totalFotos() {
    return S.v.anomalias.reduce(function (n, x, i) { return n + (i === S.v.editar ? 0 : x.fotos.length); }, 0) + (S.v.ficha ? S.v.ficha.fotos.length : 0);
  }
  function juntarFoto(ficheiro) {
    if (totalFotos() >= MAX_FOTOS) return falhar('Cada vistoria pode ter até ' + MAX_FOTOS + ' fotos.');
    var ficha = S.v.ficha;
    S.ocupado = true; S.erro = '';
    ver();
    Fotos.reduzir(ficheiro).then(function (dados) {
      ficha.fotos.push({ id: novoId(), dados: dados });
      S.ocupado = false;
      ver();
      gravarRascunho();
    }, function () {
      S.ocupado = false;
      falhar('Não foi possível abrir esta foto. Tente outra.');
    });
  }

  // ---------- Entrada ----------
  function entrou(r) {
    S.sessao = { token: r.token, email: r.email };
    S.utilizador = { email: r.email, nome: r.nome };
    S.listas = r.listas;
    S.entrada = { email: '', codigo: '', mensagem: '' };
    return Promise.all([Fila.gravar('sessao', S.sessao), Fila.gravar('utilizador', S.utilizador), Fila.gravar('listas', S.listas)]).then(function () {
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
      if (S.destino) abrirDestino(); else ir('inicio');
      enviar(true);
    });
  }
  function pedidoEntrada(objeto, seguinte) {
    if (S.ocupado) return;
    S.ocupado = true; S.erro = '';
    ver();
    Fila.pedir(url, objeto).then(function (r) {
      S.ocupado = false;
      if (r.ok) return seguinte(r);
      falhar(r.semRede ? 'Sem ligação à internet. Para entrar é preciso rede.' : r.erro || 'Não foi possível entrar. Tente outra vez.');
    });
  }
  function atualizarListas() {
    if (!S.sessao || !navigator.onLine) return;
    var token = S.sessao.token;
    Fila.pedir(url, { acao: 'listas', token: token, pagina: PAGINA }).then(function (r) {
      if (!S.sessao || S.sessao.token !== token) return;
      if (r.ok) {
        S.listas = r.listas;
        Fila.gravar('listas', r.listas);
      } else if (r.sessaoTerminada) {
        S.sessao = null;
        Fila.esquecer('sessao');
      } else return;
      if (S.tela === 'inicio') redesenhar();
    });
  }

  // ---------- Envio ----------
  function lerFila() {
    return Promise.all([Fila.listar(), Fila.ler('sessao')]).then(function (x) {
      S.fila = x[0];
      S.sessao = x[1] || null;
      if (S.tela === 'inicio') $('paineis').innerHTML = paineis();
      if (S.tela === 'fim') redesenhar();
    });
  }
  var aEnviar = null, outraVez = false;
  function enviar(forcar) {
    // Se a rede voltar a meio de uma tentativa, tenta de novo quando essa acabar.
    if (aEnviar) { outraVez = outraVez || forcar; return aEnviar; }
    aEnviar = Fila.enviarPendentes(forcar).then(function (restantes) {
      aEnviar = null;
      // No Android, o telemóvel continua a tentar mesmo com a página fechada.
      if (restantes && navigator.serviceWorker) {
        navigator.serviceWorker.ready.then(function (r) { if (r.sync) return r.sync.register('enviar-vistorias'); }).catch(function () {});
      }
      if (outraVez) { outraVez = false; if (restantes) return enviar(true); }
      return lerFila();
    }, function () { aEnviar = null; outraVez = false; });
    return aEnviar;
  }

  // ---------- Ações ----------
  var A = {
    voltar: function () { recuar(); },

    consultar: function () { S.c.ref = ''; S.c.mostrar = 30; abrirSeguimento('consulta'); },
    recarregar: function () { S.c.aviso = ''; ver(); carregarAnomalias(); },
    filtrar: function (i) { S.c.estado = ESTADOS_ANOMALIA[i]; S.c.mostrar = 30; ver(); },
    mostrarMais: function () { S.c.mostrar += 30; ver(); },
    escolher: function () { S.c.escolhidas = {}; ir('escolher'); },
    detalhe: function (i, b) { abrirDetalhe(b.dataset.c); ir('detalhe'); },
    remeter: function () {
      var x = escolhidas(), para = S.c.para.trim();
      if (!x.length) return falhar('Escolha pelo menos uma anomalia.');
      if (x.length > 30) return falhar('Cada pedido pode ter até 30 anomalias.');
      if (!para) return falhar('Indique para quem vai remeter.');
      if (!S.sessao) return falhar('A sessão terminou. Volte ao início e entre de novo.');
      // O mesmo identificador numa nova tentativa evita um pedido em duplicado.
      var conteudo = para + x.map(chave).join();
      if (!S.c.envio || S.c.envio.conteudo !== conteudo) S.c.envio = { id: novoId(), conteudo: conteudo };
      S.ocupado = true; S.erro = '';
      ver();
      Fila.pedir(url, { acao: 'remeter', token: S.sessao.token, id: S.c.envio.id, para: para, anomalias: x.map(function (a) { return { ref: a.ref, n: a.n }; }) }).then(function (r) {
        S.ocupado = false;
        if (!r.ok) return falhar(r.semRede ? 'Sem ligação à internet. Tente outra vez.' : r.erro);
        S.c.pedido = { ref: r.pedido, para: para, n: x.length };
        S.c.envio = null; S.c.escolhidas = {}; S.c.lista = null;
        Fila.gravar('destino', para);
        ir('pedido');
      });
    },
    corrigir: function (i, b) {
      if (S.ocupado || !S.sessao) return;
      var op = b.dataset.c, c = S.c.chave;
      if (op === 'anular' && !confirm('A anomalia volta a «Por remeter». Quer continuar?')) return;
      if (op === 'reabrir' && !confirm('A anomalia volta a ficar por resolver e a foto da reparação é apagada. Quer continuar?')) return;
      var para = op === 'destinatario' ? $('novo-destino').value.trim() : '';
      S.ocupado = true; S.erro = '';
      Fila.pedir(url, { acao: 'corrigir', token: S.sessao.token, anomalia: partir(c), operacao: op, para: para }).then(function (r) {
        S.ocupado = false;
        if (!r.ok) return falhar(r.semRede ? 'Sem ligação à internet. Tente outra vez.' : r.erro);
        S.c.lista = S.c.lista.map(function (x) { return chave(x) === c ? r.anomalia : x; });
        if (op === 'reabrir' && S.c.fotos) S.c.fotos.resolucao = [];
        ver();
        window.scrollTo(0, 0);
      });
    },

    pedirCodigo: function () {
      var email = S.entrada.email.trim();
      if (!/^\S+@\S+\.\S+$/.test(email)) return falhar('Indique o seu email.');
      pedidoEntrada({ acao: 'pedirCodigo', email: email }, function (r) { S.entrada.mensagem = r.mensagem || ''; S.entrada.codigo = ''; ir('codigo'); });
    },
    confirmarCodigo: function () {
      if (!/^\d{6}$/.test(S.entrada.codigo)) return falhar('Escreva os 6 algarismos do código.');
      pedidoEntrada({ acao: 'entrar', email: S.entrada.email.trim(), codigo: S.entrada.codigo, pagina: PAGINA }, entrou);
    },
    entrarDeNovo: function () {
      // Depois de entrar, volta à anomalia ou à vistoria que estava a consultar.
      if (S.tela === 'escolher' && S.c.ref) S.destino = { ref: S.c.ref };
      if (S.tela === 'detalhe') S.destino = { chave: S.c.chave };
      S.entrada.email = S.utilizador ? S.utilizador.email : '';
      ir('entrar');
    },
    sair: function () {
      var pendentes = S.fila.some(function (r) { return r.estado !== 'enviada'; }) || (S.v && S.v.anomalias.length);
      if (!confirm(pendentes ? 'Há vistorias por enviar. Só seguem quando voltar a entrar neste telemóvel. Quer sair?' : 'Quer sair? Para voltar a entrar vai precisar de um novo código.')) return;
      var token = S.sessao && S.sessao.token;
      if (token) Fila.pedir(url, { acao: 'sair', token: token });
      S.sessao = S.utilizador = S.listas = S.c.lista = null; S.c.para = '';
      Promise.all(['sessao', 'utilizador', 'listas', 'destino'].map(Fila.esquecer)).then(function () { ir('entrar'); });
    },
    tentar: function () { enviar(true); },

    abrir: function (i) {
      var e = S.listas.espacos[i];
      if (S.v && S.v.espaco === e.nome) return ir('vistoria');
      if (S.v && S.v.anomalias.length && !confirm('Tem uma vistoria por concluir em ' + S.v.espaco + '. Se abrir outra, as anomalias registadas nela são apagadas. Quer continuar?')) return;
      largarFotos();
      S.v = { id: novoId(), espaco: e.nome, equipamentos: e.equipamentos, iniciadaEm: new Date().toISOString(), anomalias: [], ficha: null, editar: -1, equipamento: '', estadoGeral: '', observacoes: '' };
      ir('vistoria');
      gravarRascunho();
    },
    continuar: function () { ir('vistoria'); },
    descartar: function () {
      if (!confirm('Apagar esta vistoria e as fotos registadas?')) return;
      S.v = null; largarFotos(); gravarRascunho(); ver();
    },
    equipamento: function (i) { S.v.equipamento = espaco().equipamentos[i]; ir('componente'); },
    nova: function (i, b) {
      if (S.v.anomalias.length >= MAX_ANOMALIAS) { ir('vistoria'); return falhar('Cada vistoria pode ter até ' + MAX_ANOMALIAS + ' anomalias. Conclua esta e comece outra.'); }
      S.v.editar = -1;
      S.v.ficha = { equipamento: S.v.equipamento, componente: b.dataset.c, anomalia: '', gravidade: 0, trabalhos: '', prazo: '', fotos: [] };
      ir('anomalia');
      gravarDepois();
    },
    editar: function (i) {
      var x = S.v.anomalias[i];
      S.v.editar = i;
      S.v.ficha = Object.assign({}, x, { fotos: x.fotos.slice() });
      ir('anomalia');
      gravarDepois();
    },
    remover: function (i) {
      if (!confirm('Remover a anomalia «' + S.v.anomalias[i].anomalia + '»?')) return;
      S.v.anomalias.splice(i, 1);
      ver(); gravarRascunho();
    },
    semFoto: function (i) { S.v.ficha.fotos.splice(i, 1); ver(); gravarDepois(); },
    guardar: function () {
      var f = S.v.ficha, falta = [];
      f.trabalhos = f.trabalhos.trim();
      if (!f.anomalia) falta.push('a anomalia');
      if (!f.gravidade) falta.push('a gravidade');
      if (!f.trabalhos) falta.push('os trabalhos necessários');
      if (!f.fotos.length) falta.push('a foto');
      if (falta.length) return falhar('Falta indicar ' + falta.join(', ') + '.');
      if (S.v.editar < 0) S.v.anomalias.push(f); else S.v.anomalias[S.v.editar] = f;
      S.v.ficha = null;
      ir('vistoria');
      gravarRascunho();
    },
    rever: function () {
      S.v.estadoGeral = S.v.anomalias.some(function (x) { return x.gravidade >= 3; }) ? ESTADOS[1] : ESTADOS[0];
      ir('rever');
      gravarDepois();
    },
    validar: function () {
      if (S.ocupado) return;
      S.ocupado = true;
      var v = S.v, fotos = [];
      v.anomalias.forEach(function (x) { x.fotos.forEach(function (f) { fotos.push({ id: f.id, dados: f.dados }); }); });
      var envio = {
        id: v.id, espaco: v.espaco, equipamentos: espaco().equipamentos, estadoGeral: v.estadoGeral, observacoes: v.observacoes.trim(),
        iniciadaEm: v.iniciadaEm, validadaEm: new Date().toISOString(),
        anomalias: v.anomalias.map(function (x) {
          return { equipamento: x.equipamento, componente: x.componente, anomalia: x.anomalia, gravidade: G[x.gravidade].n, trabalhos: x.trabalhos, prazo: x.prazo, fotos: x.fotos.map(function (f) { return f.id; }) };
        }),
      };
      // Primeiro fica guardada no telemóvel; só depois se apaga o rascunho e se envia.
      Fila.juntar(envio, fotos, url, S.utilizador.email).then(function () {
        S.ocupado = false; S.ultima = v.id; S.v = null;
        largarFotos();
        return gravarRascunho().then(lerFila).then(function () { ir('fim'); enviar(true); });
      }).catch(function () {
        S.ocupado = false;
        falhar('Não foi possível guardar no telemóvel. Verifique o espaço livre e tente outra vez.');
      });
    },
    recomecar: function () { ir('inicio'); lerFila(); },
  };

  app.addEventListener('click', function (e) {
    var b = e.target.closest('[data-a]');
    if (b && !b.disabled) A[b.dataset.a](Number(b.dataset.i), b);
  });
  app.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter') return;
    if (e.target.id === 'email') A.pedirCodigo();
    if (e.target.id === 'codigo') A.confirmarCodigo();
  });
  app.addEventListener('input', function (e) {
    var t = e.target;
    if (t.id === 'email') S.entrada.email = t.value;
    if (t.id === 'codigo') { t.value = t.value.replace(/\D/g, ''); S.entrada.codigo = t.value; }
    if (t.id === 'procura') { S.procura = t.value; $('espacos').innerHTML = listaEspacos(); }
    if (t.id === 'para') S.c.para = t.value;
    if (t.id === 'trabalhos') { S.v.ficha.trabalhos = t.value; gravarDepois(); }
    if (t.id === 'prazo') { S.v.ficha.prazo = t.value; gravarDepois(); }
    if (t.id === 'observacoes') { S.v.observacoes = t.value; gravarDepois(); }
  });
  app.addEventListener('change', function (e) {
    var t = e.target, f = S.v && S.v.ficha;
    if (t.name === 'anomalia') {
      // Só troca o texto sugerido se a pessoa não o tiver alterado.
      if (!f.trabalhos || f.trabalhos === sugestao(f, f.anomalia)) f.trabalhos = sugestao(f, t.value);
      f.anomalia = t.value;
      redesenhar(); gravarDepois();
    }
    if (t.name === 'gravidade') { f.gravidade = Number(t.value); redesenhar(); gravarDepois(); }
    if (t.id === 'espaco') { S.c.espaco = t.value; S.c.mostrar = 30; redesenhar(); }
    if (t.name === 'escolha') { S.c.escolhidas[t.value] = t.checked; $('pedir').textContent = textoBotaoPedido(); }
    if (t.name === 'estado') { S.v.estadoGeral = t.value; gravarDepois(); }
    if (t.id === 'foto' && t.files[0]) juntarFoto(t.files[0]);
  });

  window.addEventListener('online', function () { enviar(true); atualizarListas(); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && S.listas) enviar(false);
  });

  // Com a página aberta, volta a tentar de minuto a minuto o que estiver por enviar.
  setInterval(function () {
    if (navigator.onLine && S.fila.some(function (r) { return r.estado === 'pendente'; })) enviar(false);
  }, 60000);

  // ---------- Arranque ----------
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(function () {});
    navigator.serviceWorker.ready.then(function (r) { r.active.postMessage({ tipo: 'completar' }); });
    navigator.serviceWorker.addEventListener('message', function (e) { if (e.data && e.data.tipo === 'fila-atualizada') lerFila(); });
  }
  lerDestino();
  ver();
  Promise.all(['sessao', 'utilizador', 'listas', 'rascunho', 'destino'].map(Fila.ler)).then(function (x) {
    S.sessao = x[0] || null; S.utilizador = x[1] || null; S.listas = x[2] || null; S.v = x[3] || null; S.c.para = x[4] || '';
    if (!S.listas || !S.utilizador) return ir('entrar');
    return lerFila().then(function () {
      // Retoma no ecrã onde ficou (por exemplo, se a câmara fechou a página).
      var tela = S.v && S.v.tela;
      if (tela === 'anomalia' && !S.v.ficha) tela = 'vistoria';
      if (S.destino) abrirDestino();
      else ir(DA_VISTORIA.indexOf(tela) >= 0 ? tela : 'inicio');
      enviar(false);
      atualizarListas();
    });
  }).catch(function () {
    app.innerHTML = topo('Vistorias') + '<main><p class="erro">Este navegador não deixa guardar dados no telemóvel. Abra a página fora do modo privado.</p></main>';
  });
})();
