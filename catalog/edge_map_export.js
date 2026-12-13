/*
 * Exporta os DOIS mapas do site para o PC, lendo o que ja esta carregado na aba (nenhuma requisicao extra).
 * O site bloqueia (403) nuvem e clientes HTTP; um navegador real passa. Por isso a leitura e feita no Edge.
 *
 * Passos:
 *   1. Rode um receptor local em http://127.0.0.1:8799/ que aceite POST e grave cada corpo como uma linha de um .jsonl.
 *   2. No Edge, abra https://www.redecanais.bi/mapa.html e cole o BLOCO A no console. Espere carregar a lista inteira.
 *   3. Abra https://www.redecanais.bi/mapafilmes.html e cole o BLOCO B.
 *   4. python catalog/update_from_map.py <arquivo.jsonl> --stamp-new --write
 *      python catalog/enrich_tmdb.py            (so consulta o TMDB o que for novo)
 *      python catalog/apply_listing_data.py catalog/cache/tmdb.jsonl --write
 *      python catalog/build_pages.py
 */

// ---- BLOCO A (em /mapa.html) ----
(async function () {
  var rows = [].slice.call(document.querySelectorAll('.listagem > div')).map(function (d) {
    var a = d.querySelector('a[href]'), s = d.querySelector('span');
    return [s ? s.textContent : '', a ? a.getAttribute('href') : ''];
  }).filter(function (r) { return /_[0-9a-f]{8,10}\.html$/.test(r[1]); });
  var r = await fetch('http://127.0.0.1:8799/', {method: 'POST', headers: {'Content-Type': 'text/plain'},
    body: JSON.stringify({t: 'mapa', n: rows.length, entries: rows})});
  console.log('mapa.html:', rows.length, 'entradas | receptor', r.status);
})();

// ---- BLOCO B (em /mapafilmes.html) ----
(async function () {
  var s = [].slice.call(document.scripts).map(function (x) { return x.textContent; })
    .filter(function (t) { return /Promise\.resolve/.test(t) && /texto/.test(t); })
    .sort(function (a, b) { return b.length - a.length; })[0];
  var r = await fetch('http://127.0.0.1:8799/', {method: 'POST', headers: {'Content-Type': 'text/plain'},
    body: JSON.stringify({t: 'mapafilmes', len: s.length, script: s})});
  console.log('mapafilmes.html:', s.length, 'caracteres | receptor', r.status);
})();
