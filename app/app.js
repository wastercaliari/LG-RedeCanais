// Minha Home TV — lógica da tela inicial.
// JS simples (var/function), sem dependências. A TV usa Chrome 132 e aceitaria JS moderno; o estilo simples é escolha, não limite.
//
// Os dados NÃO vêm de um catálogo único: o app carrega só um índice pequeno (data/index.js) e busca as listas,
// os detalhes e a busca em arquivos pequenos, sob demanda, conforme o usuário navega e rola a tela.
// Para servir esses arquivos de um site (ex.: GitHub Pages), troque DATA_BASE pela URL da pasta "data/".

var PAGES_URL = "https://wastercaliari.github.io/LG-RedeCanais/";
// Teste local: http://127.0.0.1:8000/app/index.html?data=../site/ (servidor na raiz do projeto)
var DATA_BASE = (function () {
  var m = location.search.match(/[?&]data=([^&]+)/);
  var dev = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);   // na TV o parametro e ignorado
  return m && dev ? decodeURIComponent(m[1]) : PAGES_URL;
})();
var DATA_VER = ""; // preenchido com o numero da versao do indice (evita cache velho)
var TMDB_IMG = "https://image.tmdb.org/t/p/w342";
var SITE = "https://www.redecanais.bi";
var TOONS = "https://redetoons.cv/br/titles/"; // o id do título lá é o mesmo do TMDB
var TOONS_WATCH = "https://redetoons.cv/br/watch/"; // inicia o filme direto: /br/watch/<id TMDB>?type=movie

var APPS = [
  { id: "com.instantbits.cast.webvideo", name: "Web Video Caster", color: "#f97316" },
  { id: "youtube.leanback.v4", name: "YouTube", color: "#ef4444" },
  { id: "netflix", name: "Netflix", color: "#ef4444" },
  { id: "amazon", name: "Prime Video", color: "#06b6d4" },
  { id: "com.disney.disneyplus-prod", name: "Disney+", color: "#6366f1" },
  { id: "com.webos.app.browser", name: "Navegador", color: "#60a5fa" },
  { id: "com.palm.app.settings", name: "Configurações", color: "#64748b" }
];

var FAV_TAB = "__fav";
var STOP_WORDS = ["de", "do", "da", "dos", "das", "o", "a", "os", "as", "e", "em", "um", "uma", "no", "na", "para", "com", "the", "of", "and", "to", "in", "on"];
var DAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
var MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

var INDEX = null;
var catLabels = {};
var SHOW = 18;                 // quantos títulos aparecem por vez
var activeCategory = "filmes";
var activeGenre = "";
var searchQuery = "";
var listState = null;          // lista atual (ver openList)
var returnFocusEl = null;
var toastTimer = null;
var searchTimer = null;
var heroMainItem = null;
var heroFavBtn = null;

/* ------------------------------------------------------------------ utilidades */

function $(id) { return document.getElementById(id); }
function pad2(n) { return (n < 10 ? "0" : "") + n; }

function el(tag, cls, text) {
  var e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}

function hash(str) {
  var h = 0;
  for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 100000;
  return h;
}

function store(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
}
function load(key, fallback) {
  try {
    var raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) { return fallback; }
}

function showToast(msg) {
  $("toast-text").textContent = msg;
  $("toast").classList.remove("hidden");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { $("toast").classList.add("hidden"); }, 2600);
}

// Atualizar catálogo (botão azul ou tecla D): só na SUA versão do app (precisa de app/localconfig.js).
// A TV lê os 2 mapas do site (2 requisições) e manda ao relé (Cloudflare Worker), que grava no GitHub; o Actions faz o resto.
// shortcut: sem barra de progresso nem retomada; se falhar, aperte de novo.
var LOCAL = window.LOCAL_CONFIG || {};   // { updateUrl: "...", updateKey: "..." }
var updating = false, armedAt = 0;

function getText(url, cb) {
  var x = new XMLHttpRequest();
  x.open("GET", url);
  x.timeout = 60000;
  x.onload = function () { cb(x.status === 200 ? null : "status " + x.status, x.responseText); };
  x.onerror = x.ontimeout = function () { cb("falha de rede ou CORS", ""); };
  x.send();
}

function updateBox(msg) {
  var box = $("probe-box");
  if (!box) {
    box = document.createElement("pre");
    box.id = "probe-box";
    box.style.cssText = "position:fixed;left:4%;right:4%;top:8%;z-index:99;background:#000;color:#0f0;padding:24px;font:24px monospace;white-space:pre-wrap;max-height:80%;overflow:hidden";
    document.body.appendChild(box);
  }
  box.style.display = "block";
  box.textContent = msg;
}

function gzipB64(str, cb) {
  if (!window.CompressionStream) { cb("sem CompressionStream neste navegador"); return; }
  var cs = new CompressionStream("gzip");
  var w = cs.writable.getWriter();
  w.write(new TextEncoder().encode(str));
  w.close();
  new Response(cs.readable).arrayBuffer().then(function (buf) {
    var u = new Uint8Array(buf), s = "";
    for (var i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192));
    cb(null, btoa(s));
  }, function (e) { cb(String(e)); });
}

function updateCatalog() {
  if (updating) return;
  var now = Date.now();
  if (now - armedAt > 10000) {
    armedAt = now;
    updateBox("Atualizar o catalogo?\nIsso faz 2 requisicoes ao Rede Canais" + (LOCAL.updateUrl ? " e envia o resultado." : " (modo teste: nada sera enviado).") + "\n\nAperte azul de novo em ate 10 s. Voltar cancela.");
    return;
  }
  armedAt = 0;
  updating = true;
  var log = "";
  function say(m) { log += m + "\n"; updateBox(log); }
  function fail(m) { updating = false; say("\nERRO: " + m + "\n(Voltar fecha)"); }

  say("1/3 lendo mapafilmes.html ...");
  getText(SITE + "/mapafilmes.html", function (e1, html1) {
    if (e1) { fail("mapafilmes: " + e1); return; }
    var doc1 = new DOMParser().parseFromString(html1, "text/html"), script = "";
    for (var i = 0; i < doc1.scripts.length; i++) {
      var t = doc1.scripts[i].textContent;
      if (/Promise\.resolve/.test(t) && /texto/.test(t) && t.length > script.length) script = t;
    }
    if (!script) { fail("mapafilmes: script do mapa nao encontrado"); return; }
    say("   script do mapa: " + script.length + " caracteres");
    say("2/3 lendo mapa.html ...");
    getText(SITE + "/mapa.html", function (e2, html2) {
      if (e2) { fail("mapa: " + e2); return; }
      var doc2 = new DOMParser().parseFromString(html2, "text/html"), rows = [];
      var divs = doc2.querySelectorAll(".listagem > div");
      for (var j = 0; j < divs.length; j++) {
        var a = divs[j].querySelector("a[href]"), s = divs[j].querySelector("span");
        var href = a ? a.getAttribute("href") : "";
        if (/_[0-9a-f]{8,10}\.html$/.test(href)) rows.push([s ? s.textContent : "", href]);
      }
      say("   entradas do mapa completo: " + rows.length);
      if (!rows.length) { fail("mapa.html veio sem a lista (carregada por JavaScript?). Nada enviado."); return; }
      var payload = JSON.stringify({ t: "mapafilmes", script: script }) + "\n" + JSON.stringify({ t: "mapa", entries: rows });
      say("3/3 compactando ...");
      gzipB64(payload, function (e3, b64) {
        if (e3) { fail(e3); return; }
        say("   " + Math.round(b64.length / 1024) + " KB para enviar");
        if (!LOCAL.updateUrl) { updating = false; say("\nMODO TESTE: sem localconfig.js, nada enviado.\n(Voltar fecha)"); return; }
        var x = new XMLHttpRequest();
        x.open("POST", LOCAL.updateUrl);
        x.setRequestHeader("Content-Type", "text/plain");
        x.timeout = 60000;
        x.onload = function () { updating = false; say("\nresposta " + x.status + ": " + x.responseText + "\n(Voltar fecha)"); };
        x.onerror = x.ontimeout = function () { fail("envio falhou (rede ou CORS)"); };
        x.send(JSON.stringify({ key: LOCAL.updateKey, b64: b64 }));
      });
    });
  });
}

function setStatus(msg) { $("status-msg").textContent = msg; }

// minúsculas, sem acento, só letras/números separados por espaço
function norm(s) {
  s = String(s).toLowerCase();
  if (s.normalize) s = s.normalize("NFD").replace(/[̀-ͯ]/g, "");
  return s.replace(/[^a-z0-9]+/g, " ").replace(/^\s+|\s+$/g, "");
}

function svgIcon(path) {
  var ns = "http://www.w3.org/2000/svg";
  var s = document.createElementNS(ns, "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  var p = document.createElementNS(ns, "path");
  p.setAttribute("d", path);
  s.appendChild(p);
  return s;
}
var ICON_PLAY = "M8 5v14l11-7z";
var ICON_ADD = "M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z";
var ICON_CHECK = "M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z";

/* ------------------------------------------------------------------ títulos (registros compactos) */

// Registro: [id, titulo, capa, ano, adicionado, audio, qualidade, serie, categoria]
function fromRec(r) {
  var poster = r[2] ? (r[2].charAt(0) === "/" ? TMDB_IMG + r[2] : r[2]) : "";
  return {
    id: r[0], title: r[1], poster: poster, year: r[3], added: r[4],
    audio: r[5], quality: r[6], isSeries: !!r[7], category: r[8],
    categoryLabel: catLabels[r[8]] || r[8], _rec: r
  };
}

function view(item) {
  if (item._v) return item._v;
  var v = { addedText: "" };
  if (item.added) {
    var ad = new Date(item.added * 1000);
    v.addedText = pad2(ad.getDate()) + "/" + pad2(ad.getMonth() + 1) + "/" + ad.getFullYear();
  }
  v.badge = item.audio || item.quality || (item.isSeries ? "SÉRIE" : "");
  v.badgeBlue = !!item.audio;
  var parts = [item.categoryLabel];
  if (item.year) parts.push(item.year);
  if (item.quality && item.audio) parts.push(item.quality);
  v.meta = parts.join(" · ");
  item._v = v;
  return v;
}

function bigPoster(url, size) {
  return url ? url.replace("/w342/", "/" + size + "/") : "";
}

/* ------------------------------------------------------------------ carga de arquivos de dados sob demanda */

var dataDone = {};
var dataWait = {};

// Lê um arquivo JSON da internet. Chama cb(objeto) ou cb(null) se falhar (rede, erro HTTP, JSON quebrado).
// É só dado: o conteúdo nunca é executado como código.
function fetchJSON(url, cb) {
  var xhr = new XMLHttpRequest();
  xhr.open("GET", url, true);
  xhr.timeout = 20000;   // conexão pendurada conta como falha
  xhr.onload = function () {
    if (xhr.status !== 200) { cb(null); return; }
    var data;
    try { data = JSON.parse(xhr.responseText); } catch (e) { cb(null); return; }
    cb(data);
  };
  xhr.onerror = xhr.ontimeout = function () { cb(null); };
  xhr.send();
}

function loadData(name, src, cb) {
  if (dataDone.hasOwnProperty(name)) { cb(dataDone[name]); return; }
  if (dataWait[name]) { dataWait[name].push(cb); return; }
  dataWait[name] = [cb];
  fetchJSON(DATA_BASE + src + (DATA_VER ? "?v=" + DATA_VER : ""), function (data) {
    var waiting = dataWait[name];
    delete dataWait[name];
    if (data !== null) dataDone[name] = data;   // falha NÃO é guardada: a próxima tentativa refaz
    waiting.forEach(function (f) { f(data); });
  });
}

/* ------------------------------------------------------------------ relógio */

function updateClock() {
  var now = new Date();
  $("clock").textContent = pad2(now.getHours()) + ":" + pad2(now.getMinutes());
  $("date").textContent = DAYS[now.getDay()] + ", " + now.getDate() + " " + MONTHS[now.getMonth()];
}

/* ------------------------------------------------------------------ luna / apps */

function lunaCall(uri, params, callback) {
  if (typeof PalmServiceBridge === "undefined") {
    if (callback) callback({ returnValue: false, errorText: "Modo PC" });
    return;
  }
  var bridge = new PalmServiceBridge();
  bridge.onservicecallback = function (raw) {
    try {
      if (callback) callback(JSON.parse(raw));
    } catch (e) {
      if (callback) callback({ returnValue: false });
    }
  };
  bridge.call(uri, JSON.stringify(params || {}));
}

function launchApp(app, targetUrl) {
  var params = { id: app.id };
  if (targetUrl) params.params = { target: targetUrl };

  if (typeof PalmServiceBridge === "undefined") {
    showToast("Abrindo " + app.name + "...");
    if (targetUrl) window.open(targetUrl, "_blank");
    return;
  }

  showToast("Abrindo " + app.name + "...");
  lunaCall("luna://com.webos.applicationManager/launch", params, function (res) {
    if (!res || !res.returnValue) {
      setStatus("Não foi possível abrir " + app.name + " (" + (res && res.errorText ? res.errorText : "erro") + ")");
    }
  });
}

function renderApps() {
  var row = $("app-grid");
  row.innerHTML = "";
  APPS.forEach(function (app) {
    var btn = el("button", "app-card focusable", app.name);
    btn.style.setProperty("--app-color", app.color);
    btn.addEventListener("click", function () { launchApp(app); });
    row.appendChild(btn);
  });
}

/* ------------------------------------------------------------------ Minha Lista / histórico (guardados na TV) */

function getFavs() { return load("mht_favs2", []); }
function isFav(id) {
  var f = getFavs();
  for (var i = 0; i < f.length; i++) if (f[i][0] === id) return true;
  return false;
}

function toggleFav(item) {
  var favs = getFavs(), found = -1;
  for (var i = 0; i < favs.length; i++) if (favs[i][0] === item.id) found = i;
  if (found === -1) {
    favs.unshift(item._rec);
    showToast("Adicionado à Minha Lista: " + item.title);
  } else {
    favs.splice(found, 1);
    showToast("Removido da Minha Lista: " + item.title);
  }
  store("mht_favs2", favs);
  renderTabs();
  if (activeCategory === FAV_TAB && !searchQuery) openCurrentList();
  updateHeroFavButton();
  return found === -1;
}

function setLast(item) { store("mht_last2", item._rec); }
function getLast() { var r = load("mht_last2", null); return r ? fromRec(r) : null; }

/* ------------------------------------------------------------------ destaques */

function buildHero(container, item, opts) {
  container.innerHTML = "";
  if (!item) {
    container.appendChild(el("div", "hero-content")).appendChild(el("h2", "hero-title", "Sem destaques ainda"));
    return;
  }
  var v = view(item);
  var bg = el("div", "hero-bg");
  bg.style.backgroundImage = "url(" + item.poster + ")";
  container.appendChild(bg);
  container.appendChild(el("div", "hero-shade"));
  if (opts.wide) container.appendChild(el("div", "hero-shade-x"));

  var poster = el("img", "hero-poster");
  poster.src = bigPoster(item.poster, "w500");
  poster.alt = "";
  container.appendChild(poster);

  var content = el("div", "hero-content");
  var tags = el("div", "hero-tags");
  tags.appendChild(el("span", "pill " + opts.pillClass, opts.tag));
  tags.appendChild(el("span", "hero-tag-meta", v.meta));
  content.appendChild(tags);
  content.appendChild(el("h2", "hero-title", item.title));
  content.appendChild(el("p", "hero-desc", opts.desc(item, v)));

  var actions = el("div", "hero-actions");
  var play = el("button", "btn btn-primary focusable");
  play.appendChild(svgIcon(ICON_PLAY));
  play.appendChild(document.createTextNode(opts.playLabel));
  play.addEventListener("click", function () { onMediaSelect(item); });
  actions.appendChild(play);

  if (opts.fav) {
    var fav = el("button", "btn focusable");
    fav.addEventListener("click", function () { toggleFav(item); });
    actions.appendChild(fav);
    heroFavBtn = fav;
    updateHeroFavButton();
  }
  content.appendChild(actions);
  container.appendChild(content);
}

function updateHeroFavButton() {
  if (!heroFavBtn || !heroMainItem) return;
  var on = isFav(heroMainItem.id);
  heroFavBtn.innerHTML = "";
  heroFavBtn.appendChild(svgIcon(on ? ICON_CHECK : ICON_ADD));
  heroFavBtn.appendChild(document.createTextNode(on ? "Na Minha Lista" : "Minha Lista"));
}

function renderHeroes() {
  var hero = INDEX.hero || {};
  heroMainItem = hero.main ? fromRec(hero.main) : null;

  buildHero($("hero-main"), heroMainItem, {
    wide: true,
    tag: "EM DESTAQUE",
    pillClass: "pill-accent",
    playLabel: "Assistir Agora",
    fav: true,
    desc: function (item, v) {
      return "Adicionado " + (v.addedText ? "em " + v.addedText : "recentemente") + ": o lançamento mais novo do catálogo." +
        (item.audio === "DUB" ? " Dublado." : item.audio === "LEG" ? " Legendado." : "");
    }
  });

  var last = getLast();
  var sideList = hero.side || [];
  var day = Math.floor(Date.now() / 86400000);
  var sideItem = last && last.poster ? last : (sideList.length ? fromRec(sideList[day % sideList.length]) : null);
  var isLast = !!(last && sideItem && sideItem.id === last.id);
  buildHero($("hero-side"), sideItem, {
    wide: false,
    tag: isLast ? "CONTINUAR ASSISTINDO" : "SUGESTÃO DO DIA",
    pillClass: "pill-blue",
    playLabel: isLast ? "Retomar" : "Assistir",
    fav: false,
    desc: function () { return isLast ? "O último título que você abriu." : "Uma sugestão para hoje."; }
  });
}

/* ------------------------------------------------------------------ abas, gêneros e listas */

function renderTabs() {
  var tabs = $("cat-tabs");
  tabs.innerHTML = "";

  function addTab(id, label) {
    var btn = el("button", "tab-btn focusable" + (id === activeCategory && !searchQuery ? " active" : ""), label);
    btn.setAttribute("role", "tab");
    btn.addEventListener("click", function () {
      activeCategory = id;
      searchQuery = "";
      $("search-input").value = "";
      renderTabs();
      openCurrentList();
      var again = $("cat-tabs").querySelector(".tab-btn.active");
      if (again) again.focus();
    });
    tabs.appendChild(btn);
  }

  INDEX.categories.forEach(function (cat) {
    addTab(cat.id, cat.label + " (" + cat.count.toLocaleString("pt-BR") + ")");
  });
  addTab(FAV_TAB, "Minha Lista (" + getFavs().length + ")");
  renderGenres();
}

/* Gêneros: chips de acesso rápido (combinam com a categoria ativa). */
function renderGenres() {
  var box = $("genre-chips");
  box.innerHTML = "";
  var counts = (INDEX.counts || {})[activeCategory];
  if (!counts || searchQuery || activeCategory === FAV_TAB) { box.classList.add("hidden"); return; }
  box.classList.remove("hidden");

  box.appendChild(el("span", "chips-label", "Gêneros"));
  function addChip(id, label) {
    var chip = el("button", "chip focusable" + (id === activeGenre ? " active" : ""), label);
    chip.addEventListener("click", function () {
      activeGenre = id;
      renderGenres();
      openCurrentList();
      var again = $("genre-chips").querySelector(".chip.active");
      if (again) again.focus();
    });
    box.appendChild(chip);
  }
  addChip("", "Todos");
  (INDEX.genres || []).forEach(function (g) {
    if (counts[g.id]) addChip(g.id, g.label + " (" + counts[g.id].toLocaleString("pt-BR") + ")");
  });
  if (activeGenre && !counts[activeGenre]) activeGenre = "";
}

/* Lista atual: { id, kind: "chunks"|"rows", key, total, rows, nextFile, shown, busy, ended } */
var listSeq = 0;

function openList(def) {
  listState = {
    id: ++listSeq, kind: def.kind, key: def.key || "", total: def.total || 0,
    rows: def.rows || [], nextFile: 0, shown: 0, busy: false, ended: def.kind === "rows",
    empty: def.empty || "Nada por aqui ainda."
  };
  $("catalog-grid").innerHTML = "";
  $("load-status").textContent = "";
  showMore();
}

function openCurrentList() {
  if (searchQuery) { runSearch(searchQuery); return; }
  if (activeCategory === FAV_TAB) {
    openList({ kind: "rows", rows: getFavs(), empty: "Sua lista está vazia. Foque um título e aperte o botão amarelo (ou F no PC)." });
    return;
  }
  var cat = null;
  INDEX.categories.forEach(function (c) { if (c.id === activeCategory) cat = c; });
  var counts = (INDEX.counts || {})[activeCategory] || {};
  var total = activeGenre ? (counts[activeGenre] || 0) : (cat ? cat.count : 0);
  openList({ kind: "chunks", key: activeCategory + (activeGenre ? "/" + activeGenre : ""), total: total });
}

function showMore() {
  var L = listState;
  if (!L || L.busy || (L.retryAt && Date.now() < L.retryAt)) return;
  var want = L.shown + SHOW;

  if (L.rows.length < want && !L.ended) {
    // faltam registros: busca o próximo arquivo da lista
    L.busy = true;
    $("load-status").textContent = "Carregando...";
    var n = L.nextFile;
    loadData("l:" + L.key + "/" + n, "l/" + L.key + "/" + n + ".json", function (rows) {
      if (listState !== L) return;
      L.busy = false;
      if (rows === null) {
        L.retryAt = Date.now() + 5000;
        $("load-status").textContent = "Sem conexão com o catálogo. Tentando de novo...";
        setTimeout(function () { if (listState === L) showMore(); }, 5000);
        return;
      }
      L.nextFile = n + 1;
      L.rows = L.rows.concat(rows);
      if (!rows.length || L.rows.length >= L.total) L.ended = true;
      showMore();
    });
    return;
  }

  var end = Math.min(want, L.rows.length);
  var grid = $("catalog-grid");
  if (L.shown === 0 && !L.rows.length) {
    grid.appendChild(el("div", "empty-msg", L.empty));
  }
  var frag = document.createDocumentFragment();
  for (var i = L.shown; i < end; i++) frag.appendChild(makeCard(fromRec(L.rows[i])));
  grid.appendChild(frag);
  L.shown = end;

  var more = L.shown < L.rows.length || !L.ended;
  $("load-status").textContent = more ? "" : (L.rows.length > SHOW ? "Fim da lista · " + L.rows.length.toLocaleString("pt-BR") + " títulos" : "");
  // se a tela ainda não enche (ex.: janela grande), puxa mais
  setTimeout(maybeMore, 50);
}

function nearBottom() {
  var h = document.documentElement.scrollHeight;
  return window.innerHeight + (window.pageYOffset || document.documentElement.scrollTop || 0) > h - 900;
}
function maybeMore() {
  if (listState && !listState.busy && nearBottom() && (listState.shown < listState.rows.length || !listState.ended)) showMore();
}

/* ------------------------------------------------------------------ cartões */

function makeFallback(item) {
  var h = hash(item.title) % 360;
  var f = el("div", "media-fallback");
  f.style.background = "linear-gradient(145deg, hsl(" + h + ",45%,24%) 0%, hsl(" + ((h + 40) % 360) + ",50%,9%) 100%)";
  f.appendChild(el("span", "", item.title.charAt(0).toUpperCase()));
  return f;
}

function makeCard(item) {
  var v = view(item);
  var cell = el("div", "cell");
  var ratio = el("div", "cell-ratio");
  var card = el("button", "media-card focusable");
  card._item = item;

  if (item.poster) {
    var img = el("img", "media-poster");
    img.src = item.poster;
    img.alt = "";
    img.onerror = function () { if (this.parentNode) this.parentNode.replaceChild(makeFallback(item), this); };
    card.appendChild(img);
  } else {
    card.appendChild(makeFallback(item));
  }
  card.appendChild(el("div", "media-shade"));
  if (v.badge) card.appendChild(el("span", "media-badge" + (v.badgeBlue ? " blue" : ""), v.badge));

  var box = el("div", "media-info");
  box.appendChild(el("div", "media-title", item.title));
  box.appendChild(el("div", "media-meta", v.meta));
  box.appendChild(el("div", "media-more", (isFav(item.id) ? "★ Na lista · " : "") + "OK abrir · Amarelo favoritar"));
  card.appendChild(box);

  card.addEventListener("click", function () { onMediaSelect(item); });
  ratio.appendChild(card);
  cell.appendChild(ratio);
  return cell;
}

// Libera a memória das capas que ficaram muito longe da tela (listas longas em TVs com pouca RAM).
var pruneTimer = null;
function pruneImages() {
  pruneTimer = null;
  var cells = $("catalog-grid").children;
  if (cells.length < 60) return;
  var vh = window.innerHeight, margin = 2200;
  for (var i = 0; i < cells.length; i++) {
    var r = cells[i].getBoundingClientRect();
    var img = cells[i].querySelector("img.media-poster");
    if (!img) continue;
    var far = r.bottom < -margin || r.top > vh + margin;
    if (far && img.getAttribute("src")) { img.setAttribute("data-src", img.getAttribute("src")); img.removeAttribute("src"); }
    else if (!far && !img.getAttribute("src") && img.getAttribute("data-src")) { img.setAttribute("src", img.getAttribute("data-src")); }
  }
}
window.addEventListener("scroll", function () {
  maybeMore();
  if (!pruneTimer) pruneTimer = setTimeout(pruneImages, 250);
});
// rede de segurança: alguns navegadores de TV atrasam/perdem eventos de rolagem
setInterval(function () { maybeMore(); if (!pruneTimer) pruneTimer = setTimeout(pruneImages, 250); }, 500);

/* ------------------------------------------------------------------ busca (por prefixo de palavra) */

function runSearch(q) {
  var tokens = norm(q).split(" ").filter(Boolean);
  var key = tokens.filter(function (t) { return t.length >= 2 && STOP_WORDS.indexOf(t) === -1; });
  if (!key.length) key = tokens.filter(function (t) { return t.length >= 2; });
  if (!key.length) {
    openList({ kind: "rows", rows: [], empty: "Digite pelo menos 2 letras para buscar." });
    return;
  }
  var longest = key.sort(function (a, b) { return b.length - a.length; })[0];
  var pre = longest.slice(0, 2);
  if (INDEX.s && INDEX.s.indexOf(pre) === -1) {   // nenhum título tem palavra com esse começo
    openList({ kind: "rows", rows: [], empty: "Nenhum título encontrado para \"" + q + "\"." });
    return;
  }
  var my = ++listSeq;
  listState = null;                                 // para uma lista antiga ainda carregando não escrever na tela
  $("catalog-grid").innerHTML = "";
  $("load-status").textContent = "Buscando...";
  loadData("s:" + pre, "s/" + pre + ".json", function (rows) {
    if (my !== listSeq) return; // outra busca/lista começou
    if (rows === null) {
      openList({ kind: "rows", rows: [], empty: "Sem conexão com o catálogo. Tente de novo em instantes." });
      return;
    }
    var found = rows.filter(function (r) {
      if (!r._n) r._n = norm(r[1]);
      for (var i = 0; i < tokens.length; i++) if (tokens[i].length >= 2 && r._n.indexOf(tokens[i]) === -1) return false;
      return true;
    });
    openList({ kind: "rows", rows: found, empty: "Nenhum título encontrado para \"" + q + "\"." });
  });
}

/* ------------------------------------------------------------------ detalhes, modal e player */

/* Abre uma página do site dentro da própria janela do app (sem barra de endereços, tela cheia).
   O estado da lista é guardado para voltar ao mesmo ponto quando o usuário apertar "Voltar". */
function openInApp(url) {
  if (!url) { showToast("Link da página indisponível"); return; }
  try {
    sessionStorage.setItem("mht_return", JSON.stringify({ cat: activeCategory, genre: activeGenre, q: searchQuery, t: Date.now() }));
  } catch (e) {}
  showToast("Abrindo em tela cheia...");
  setTimeout(function () { window.location.href = url; }, 150);
}

function restoreReturnState() {
  try {
    var raw = sessionStorage.getItem("mht_return");
    if (!raw) return;
    sessionStorage.removeItem("mht_return");
    var st = JSON.parse(raw);
    if (Date.now() - st.t > 6 * 3600 * 1000) return; // estado velho: ignora
    var known = INDEX.categories.some(function (c) { return c.id === st.cat; }) || st.cat === FAV_TAB;
    if (known) activeCategory = st.cat;
    activeGenre = st.genre || "";
    searchQuery = st.q || "";
    if (searchQuery) $("search-input").value = searchQuery;
  } catch (e) {}
}

function rememberFocus() {
  returnFocusEl = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
}
function restoreFocus() {
  if (returnFocusEl && document.body.contains(returnFocusEl)) returnFocusEl.focus();
  returnFocusEl = null;
}

// Link da página, descrição e episódios ficam em arquivos à parte (data/d/<2 primeiros caracteres do id>.js).
function loadDetail(item, cb) {
  if (item._detail) { cb(true); return; }
  loadData("d:" + item.id.slice(0, 2), "d/" + item.id.slice(0, 2) + ".json", function (shard) {
    if (shard === null) { cb(false); return; }
    var d = shard[item.id];
    item.pageUrl = d && d[0] ? SITE + d[0] : "";
    item.description = d ? d[1] : "";
    item.tmdb = d && d[3] ? d[3] : 0;
    item.episodes = d ? d[2].map(function (e) { return { label: e[0], pageUrl: SITE + e[1] }; }) : [];
    item._detail = true;
    cb(true);
  });
}

function onMediaSelect(item) {
  setLast(item);
  rememberFocus();
  loadDetail(item, function (ok) {
    if (!ok) { showToast("Sem conexão com o catálogo. Tente de novo."); return; }
    openEpisodeModal(item);
  });
}

function openEpisodeModal(item) {
  var v = view(item);
  $("modal-poster").src = item.poster || "";
  $("modal-poster").style.visibility = item.poster ? "visible" : "hidden";
  $("modal-cat").textContent = v.meta;
  $("modal-title").textContent = item.title;
  $("modal-subtitle").textContent =
    (v.addedText ? "Adicionado em " + v.addedText + " · " : "") +
    (item.episodes && item.episodes.length
      ? "selecione um episódio para iniciar."
      : "abra a página no Navegador para assistir.");

  var descEl = $("modal-desc");
  descEl.className = "modal-desc" + (item.description ? "" : " muted");
  descEl.textContent = item.description || "Descrição ainda não disponível para este título.";

  // Segunda opção: o RedeToons usa o id do TMDB nos endereços, então dá para abrir o mesmo título lá.
  // O app não sabe se ele existe no outro site; se não existir, a página dele mostra erro e é só voltar.
  var btnToons = $("btn-open-toons");
  if (item.tmdb) {
    btnToons.classList.remove("hidden");
    btnToons.onclick = function () {
      launchApp({ id: "com.webos.app.browser", name: "Navegador" }, TOONS + item.tmdb);
    };
  } else {
    btnToons.classList.add("hidden");
  }
  // Filmes: abre o player do RedeToons direto, dentro da janela do app (sem barra de endereços).
  var btnWatch = $("btn-watch-toons");
  var watchOn = !!(item.tmdb && !item.isSeries);
  if (watchOn) {
    btnWatch.classList.remove("hidden");
    btnWatch.onclick = function () { openInApp(TOONS_WATCH + item.tmdb + "?type=movie"); };
  } else {
    btnWatch.classList.add("hidden");
  }
  $("btn-open-browser").classList.toggle("btn-primary", !watchOn);
  var btnApp = $("btn-open-app");
  btnApp.onclick = function () { openInApp(item.pageUrl); };

  var btnBrowser = $("btn-open-browser");
  btnBrowser.onclick = function () {
    launchApp({ id: "com.webos.app.browser", name: "Navegador" }, item.pageUrl);
  };

  var list = $("episode-list");
  list.innerHTML = "";
  var eps = item.episodes || [];
  eps.forEach(function (ep) {
    var b = el("button", "ep-btn focusable", ep.label);
    b.addEventListener("click", function () { openInApp(ep.pageUrl); });
    list.appendChild(b);
  });

  $("episode-modal").classList.remove("hidden");
  (list.querySelector("button") || (watchOn ? btnWatch : btnBrowser)).focus();
}

function closeModal(keepFocus) {
  $("episode-modal").classList.add("hidden");
  if (!keepFocus) restoreFocus();
}

$("btn-close-modal").addEventListener("click", function () { closeModal(); });
$("search-input").addEventListener("input", function (e) {
  var value = e.target.value;
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(function () {
    searchQuery = value.replace(/^\s+|\s+$/g, "");
    renderTabs();
    openCurrentList();
  }, 300);
});
/* ------------------------------------------------------------------ navegação espacial (controle remoto) */

function isOpen(id) { return !$(id).classList.contains("hidden"); }

function navScope() {
  if (isOpen("episode-modal")) return $("episode-modal");
  return $("screen");
}

// Para cartões do catálogo usamos a célula reservada (16:9), não o cartão expandido.
function layoutRect(node) {
  var base = node.classList.contains("media-card") ? node.parentNode : node;
  return base.getBoundingClientRect();
}

function ensureVisible(node) {
  var scope = navScope();
  if (scope !== $("screen")) return;
  if (!$("catalog-grid").contains(node) && !$("cat-tabs").contains(node) && !$("genre-chips").contains(node) && node.id !== "search-input") {
    window.scrollTo(0, 0);
    return;
  }
  var r = layoutRect(node);
  var need = node.classList.contains("media-card") ? r.width * 16 / 9 : r.height;
  var vh = window.innerHeight;
  var top = 28;
  if (r.top < top) {
    window.scrollBy(0, r.top - top);
  } else if (r.top + need > vh - top) {
    window.scrollBy(0, Math.min(r.top - top, r.top + need - vh + top));
  }
}

function visible(node) {
  return !node.disabled && node.getClientRects().length > 0;
}

function moveFocus(dir) {
  var scope = navScope();
  var cands = Array.prototype.slice.call(scope.querySelectorAll(".focusable")).filter(visible);
  if (!cands.length) return;

  var cur = document.activeElement;
  if (cands.indexOf(cur) === -1) {
    cands[0].focus();
    ensureVisible(cands[0]);
    return;
  }
  var cr = layoutRect(cur);
  var cx = cr.left + cr.width / 2;
  var cy = cr.top + cr.height / 2;
  var best = null;
  var bestScore = Infinity;

  cands.forEach(function (c) {
    if (c === cur) return;
    var r = layoutRect(c);
    var dx = r.left + r.width / 2 - cx;
    var dy = r.top + r.height / 2 - cy;
    var primary, secondary;
    if (dir === "ArrowRight") { if (dx <= 8) return; primary = dx; secondary = Math.abs(dy); }
    else if (dir === "ArrowLeft") { if (dx >= -8) return; primary = -dx; secondary = Math.abs(dy); }
    else if (dir === "ArrowDown") { if (dy <= 8) return; primary = dy; secondary = Math.abs(dx); }
    else { if (dy >= -8) return; primary = -dy; secondary = Math.abs(dx); }
    var score = primary + secondary * 2.5;
    if (score < bestScore) { bestScore = score; best = c; }
  });

  if (best) {
    best.focus();
    ensureVisible(best);
  }
  // chegando perto do fim da lista, já busca os próximos títulos
  if (dir === "ArrowDown" || dir === "ArrowRight") {
    var cells = $("catalog-grid").children.length;
    var idx = -1, cards = $("catalog-grid").querySelectorAll(".media-card");
    for (var i = 0; i < cards.length; i++) if (cards[i] === document.activeElement) idx = i;
    if (idx !== -1 && idx >= cells - 12) showMore();
  }
}

document.addEventListener("keydown", function (e) {
  var key = e.key;
  var code = e.keyCode;

  // Voltar do controle (461), Esc ou Backspace fora de campos de texto.
  var isBack = key === "Escape" || code === 461 || (key === "Backspace" && document.activeElement.tagName !== "INPUT");
  if (isBack) {
    var pb = $("probe-box");
    if (pb && pb.style.display === "block") { pb.style.display = "none"; armedAt = 0; e.preventDefault(); return; }
    if (isOpen("episode-modal")) { closeModal(); e.preventDefault(); return; }
    return;
  }

  if (code === 406 || ((key === "d" || key === "D") && document.activeElement.tagName !== "INPUT")) { updateCatalog(); e.preventDefault(); return; }

  // Botão amarelo (405) ou F: favoritar o cartão em foco.
  if (code === 405 || ((key === "f" || key === "F") && document.activeElement.tagName !== "INPUT")) {
    var a = document.activeElement;
    if (a && a._item) {
      var focusedId = a._item.id;
      toggleFav(a._item);
      var cards = document.querySelectorAll(".media-card");
      for (var i = 0; i < cards.length; i++) { if (cards[i]._item && cards[i]._item.id === focusedId) { cards[i].focus(); break; } }
      e.preventDefault();
    }
    return;
  }

  if (["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"].indexOf(key) === -1) return;

  // Dentro da busca, esquerda/direita movem o cursor enquanto houver texto.
  var act = document.activeElement;
  if (act && act.id === "search-input" && act.value && (key === "ArrowLeft" || key === "ArrowRight")) return;

  moveFocus(key);
  e.preventDefault();
});

/* ------------------------------------------------------------------ carga */

// O índice (pequeno) vem sempre fresco; o resto usa a versão dele para não pegar cache antigo.
function boot() {
  setStatus("Carregando catálogo...");
  fetchJSON(DATA_BASE + "index.json?t=" + Math.floor(Date.now() / 300000), function (index) {
    if (!index) {
      setStatus("Sem conexão com o catálogo. Verifique a internet da TV; tentando de novo...");
      setTimeout(boot, 8000);
      return;
    }
    start(index);
  });
}

function start(index) {
  INDEX = index;
  DATA_VER = String(INDEX.build || "");
  SHOW = INDEX.show || SHOW;
  INDEX.categories.forEach(function (c) { catLabels[c.id] = c.label; });
  if (INDEX.categories.length) activeCategory = INDEX.categories[0].id;
  restoreReturnState();

  if (INDEX.updatedAt) {
    var dt = new Date(INDEX.updatedAt);
    $("catalog-meta").textContent =
      "Catálogo: " + INDEX.total.toLocaleString("pt-BR") + " títulos · atualizado " +
      pad2(dt.getDate()) + "/" + pad2(dt.getMonth() + 1) + " " + pad2(dt.getHours()) + ":" + pad2(dt.getMinutes());
  }
  setStatus("Use as setas do controle remoto e OK para abrir.");
  renderHeroes();
  renderTabs();
  openCurrentList();
  var first = document.querySelector(".app-card");
  if (first) first.focus();
}

updateClock();
setInterval(updateClock, 15000);
renderApps();
boot();
