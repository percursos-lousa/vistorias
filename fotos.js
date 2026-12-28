// Redução das fotos no telemóvel, usada pela aplicação e pela página dos serviços.
(function () {
  'use strict';

  var LADO_MAXIMO = 1280;          // píxeis do lado maior de cada foto
  var BYTES_MAXIMOS = 250 * 1024;  // tamanho máximo de cada foto

  function abrirImagem(ficheiro) {
    return new Promise(function (resolve, reject) {
      var u = URL.createObjectURL(ficheiro), im = new Image();
      im.onload = function () { URL.revokeObjectURL(u); resolve(im); };
      im.onerror = function () { URL.revokeObjectURL(u); reject(new Error('imagem')); };
      im.src = u;
    });
  }
  // Reduz a foto; ao refazer a imagem perdem-se também os dados escondidos (localização, aparelho).
  function reduzir(ficheiro) {
    return abrirImagem(ficheiro).then(function (im) {
      var canvas = document.createElement('canvas'), tentativas = [[1, 0.8], [1, 0.7], [1, 0.6], [0.8, 0.6], [0.65, 0.55], [0.5, 0.5]];
      function tentar(i) {
        var k = Math.min(1, LADO_MAXIMO / Math.max(im.width, im.height)) * tentativas[i][0];
        canvas.width = Math.max(1, Math.round(im.width * k));
        canvas.height = Math.max(1, Math.round(im.height * k));
        var c = canvas.getContext('2d');
        c.fillStyle = '#fff';
        c.fillRect(0, 0, canvas.width, canvas.height);
        c.drawImage(im, 0, 0, canvas.width, canvas.height);
        return new Promise(function (r) { canvas.toBlob(r, 'image/jpeg', tentativas[i][1]); }).then(function (b) {
          if (!b) throw new Error('imagem');
          return b.size <= BYTES_MAXIMOS || i === tentativas.length - 1 ? b.arrayBuffer() : tentar(i + 1);
        });
      }
      return tentar(0);
    });
  }

  // Endereço para mostrar uma imagem recebida do servidor em base64.
  function endereco(base64) {
    var b = atob(base64), bytes = new Uint8Array(b.length);
    for (var i = 0; i < b.length; i++) bytes[i] = b.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes]));
  }

  window.Fotos = { reduzir: reduzir, endereco: endereco };
})();
