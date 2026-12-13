/*
 * Coletor que roda DENTRO do navegador (Edge/Chrome) numa aba aberta em https://www.redecanais.bi/
 * Motivo: o site bloqueia (403) o GitHub Actions e clientes HTTP comuns, mas libera um navegador real.
 *
 * Como usar:
 *   1. Rode um receptor local que aceite POST em http://127.0.0.1:8799/ (grava cada corpo JSON como uma linha de
 *      um .jsonl) e responda GET com {"desc1": [["<id>", "/caminho_<id>.html"], ...]} (lista de descricoes a buscar).
 *   2. Abra uma aba em https://www.redecanais.bi/ e cole este arquivo no console (ou via automacao).
 *   3. Depois: python catalog/apply_listing_data.py <coleta.jsonl> --write
 *
 * O site limita requisicoes (HTTP 429 com Retry-After). O coletor espera sozinho e segue; para em 403.
 * Ritmo: ~1 pagina por segundo, uma por vez.
 */
function workerMain() {
  var BASE = 'https://www.redecanais.bi', REC = 'http://127.0.0.1:8799/';
  var S = {state:'idle', done:0, limits:0, errors:0, last:'', cur:'', descDone:0, t0:Date.now()};
  function sleep(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }
  function report(){ postMessage(S); }
  async function post(o){ try { await fetch(REC, {method:'POST', headers:{'Content-Type':'text/plain'}, body: JSON.stringify(o)}); } catch(e) {} }
  async function get(path){
    for(;;){
      var r;
      try { r = await fetch(BASE + path, {credentials:'include'}); }
      catch(e){ S.last = 'net ' + e.message; S.errors++; report(); await sleep(8000); continue; }
      if (r.status === 429){
        var ra = parseInt(r.headers.get('retry-after') || '300', 10);
        S.limits++; S.state = 'wait429'; S.last = '429 espera ' + ra + 's em ' + path; report();
        await sleep((ra + 15) * 1000); S.state = 'running'; continue;
      }
      if (r.status === 403){ S.state = 'stop403'; S.last = '403 em ' + path; report(); throw new Error('403'); }
      return r;
    }
  }
  function cards(html){
    var out = [], parts = html.split('<div class="thumbnail">');
    for (var i = 1; i < parts.length; i++){
      var c = parts[i], h = c.match(/href="([^"]+_([0-9a-f]+)\.html)"/);
      if (!h) continue;
      var im = c.match(/data-echo="([^"]+)"/) || c.match(/<img[^>]+src="([^"]+)"/);
      var tm = c.match(/<time datetime="([^"]+)"/);
      out.push([h[2], im ? im[1] : '', tm ? tm[1] : '']);
    }
    return out;
  }
  function maxPage(html, key){
    var re = new RegExp('browse-' + key + '-videos-(\\d+)-date', 'g'), m, mx = 1;
    while ((m = re.exec(html))) mx = Math.max(mx, parseInt(m[1], 10));
    return mx;
  }
  async function listStep(st, pace){
    var key = st.k, p = st.from || 1, mx = st.to || 0;
    S.cur = key;
    while (!mx || p <= mx){
      var r = await get('/browse-' + key + '-videos-' + p + '-date.html');
      if (r.status === 200){
        var html = await r.text();
        if (!mx) mx = maxPage(html, key);
        await post({t:'page', k:key, p:p, mx:mx, it:cards(html)});
      } else { S.errors++; S.last = 'status ' + r.status + ' ' + key + ' p' + p; if (!mx) break; }
      S.done++; S.page = p; S.max = mx; report();
      p++; await sleep(pace + Math.random() * 400);
    }
  }
  async function descStep(st, pace){
    var plan = await (await fetch(REC)).json(); var list = plan[st.desc] || [];
    S.cur = 'desc:' + st.desc; S.descTotal = list.length;
    for (var i = 0; i < list.length; i++){
      var r = await get(list[i][1]);
      if (r.status === 200){
        var html = await r.text(), m = html.match(/"description":"((?:[^"\\]|\\.)*)"/), d = '';
        try { d = m ? JSON.parse('"' + m[1] + '"') : ''; } catch(e) {}
        await post({t:'desc', id:list[i][0], d:d});
      } else { S.errors++; S.last = 'status ' + r.status + ' ' + list[i][1]; }
      S.descDone++; S.done++; report();
      await sleep(pace + 200 + Math.random() * 500);
    }
  }
  async function run(steps, pace){
    S.state = 'running'; report();
    for (var i = 0; i < steps.length; i++){
      S.step = i;
      if (steps[i].desc) await descStep(steps[i], pace); else await listStep(steps[i], pace);
      await post({__stepdone:i});
    }
    await post({__done:'plano'}); S.state = 'finished'; report();
  }
  onmessage = function(e){ run(e.data.steps, e.data.pace).catch(function(err){ S.last = String(err); report(); }); };
}

// --- Lancamento: ajuste as etapas conforme a necessidade ---------------------------------------------------
var blob = new Blob(['(' + workerMain.toString() + ')()'], {type:'text/javascript'});
window.__w = {s:{state:'starting'}};
window.__worker = new Worker(URL.createObjectURL(blob));
window.__worker.onmessage = function(e){ window.__w.s = e.data; };   // acompanhe com: window.__w.s
var generos = ['fantasia','guerra','historia','cinema-tv','musica','faroeste','ficcao-cientifica','romance','thriller',
               'familia','misterio','animacao','crime','aventura','documentario','terror','acao','comedia','drama'];
var steps = [{k:'filmes', from:1, to:300}]                       // ~2.400 filmes mais novos (capa + data de inclusao)
  .concat(generos.slice(0, 16).map(function (g) { return {k:g}; })) // generos menores, completos
  .concat([{desc:'desc1'}])                                         // descricoes (lista vinda do receptor)
  .concat(generos.slice(16).map(function (g) { return {k:g}; }))
  .concat([{k:'filmes', from:301}, {k:'novelas'}, {k:'animes'}, {k:'desenhos'}, {k:'doramas'}, {k:'series'}]);
window.__worker.postMessage({pace:700, steps:steps});
