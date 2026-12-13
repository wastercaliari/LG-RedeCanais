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
  { id: "com.instantbits.cast.webvideo", name: "Web Caster", icon: "cast" },
  { id: "youtube.leanback.v4", name: "YouTube", icon: "monitor" },
  { id: "netflix", name: "Netflix", icon: "film" },
  { id: "amazon", name: "Prime Video", icon: "circleplay" },
  { id: "com.disney.disneyplus-prod", name: "Disney+", icon: "tv" },
  { id: "com.webos.app.browser", name: "Navegador", icon: "globe" },
  { id: "com.palm.app.settings", name: "Ajustes", icon: "sliders" }
];

var FAV_TAB = "__fav";
var STOP_WORDS = ["de", "do", "da", "dos", "das", "o", "a", "os", "as", "e", "em", "um", "uma", "no", "na", "para", "com", "the", "of", "and", "to", "in", "on"];
var DAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
var MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

var INDEX = null;
var catLabels = {};
var SHOW = 18;                 // quantos títulos aparecem por vez
var activeCategory = "filmes";
var activeGenre = "";
var activeSort = load("mht_sort", "");   // "" = mais recentes no site, "az" = A a Z, "yr" = ano (mais novo primeiro)
var SORTS = [{ id: "", label: "Mais recentes" }, { id: "az", label: "A a Z" }, { id: "yr", label: "Ano, mais novo" }];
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

function showToast(msg, ms) {
  $("toast-text").textContent = msg;
  $("toast").classList.remove("hidden");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { $("toast").classList.add("hidden"); }, ms || 2600);
}

// Atualizar catálogo (botão azul ou tecla D abre a janela de aviso): só na SUA versão do app (precisa de app/localconfig.js).
// A TV lê o mapa do site (1 requisição: o mesmo script traz filmes e séries) e manda ao relé (Cloudflare Worker), que grava no GitHub; o Actions faz o resto.
// shortcut: sem barra de progresso nem retomada, se falhar aperta-se de novo; troque se o envio passar a demorar mais de um minuto.
var LOCAL = window.LOCAL_CONFIG || {};   // { updateUrl: "...", updateKey: "..." }
var updating = false;

function getText(url, cb) {
  var x = new XMLHttpRequest();
  x.open("GET", url);
  x.timeout = 60000;
  x.onload = function () { cb(x.status === 200 ? null : "status " + x.status, x.responseText); };
  x.onerror = x.ontimeout = function () { cb("falha de rede ou CORS", ""); };
  x.send();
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

var UPDATE_EVERY = 7 * 86400000;   // o catálogo desta TV é atualizado de 7 em 7 dias

/* ---- nome da tela inicial (editável) ---- */
var TITLE_KEY = "mht_title", TITLE_DEFAULT = "Minha Home TV";
function getTitle() { var t = load(TITLE_KEY, null); return t === null ? TITLE_DEFAULT : t; }
function renderTitle() {
  var t = getTitle();
  $("brand-text").textContent = t;
  $("brand-btn").classList.toggle("empty", !t);
  document.title = t || TITLE_DEFAULT;
}
function openTitleModal() {
  returnFocusEl = document.activeElement;
  $("title-input").value = getTitle();
  $("title-modal").classList.remove("hidden");
  $("title-input").focus();
}
function closeTitleModal() {
  $("title-modal").classList.add("hidden");
  restoreFocus();
}
function saveTitle(text) {
  store(TITLE_KEY, text.replace(/^\s+|\s+$/g, ""));
  renderTitle();
  closeTitleModal();
}
$("brand-btn").addEventListener("click", openTitleModal);
$("btn-title-save").addEventListener("click", function () { saveTitle($("title-input").value); });
$("btn-title-clear").addEventListener("click", function () { saveTitle(""); });
$("btn-title-close").addEventListener("click", closeTitleModal);
$("title-input").addEventListener("search", function () { saveTitle($("title-input").value); });   // Enter do teclado da TV
renderTitle();

function updateWhen() {
  var ok = load("mht_upd_ok", 0);
  if (!ok) return "Esta TV ainda não atualizou o catálogo.";
  var d = Math.floor((Date.now() - ok) / 86400000);
  return "Última atualização desta TV: " + (d === 0 ? "hoje" : d === 1 ? "há 1 dia" : "há " + d + " dias") + ".";
}

function openUpdateModal() {
  if (!LOCAL.updateUrl) return;   // só na sua cópia do app
  returnFocusEl = document.activeElement;
  $("update-log").textContent = updateWhen();
  $("update-modal").classList.remove("hidden");
  $("btn-update-go").focus();
}

function closeUpdateModal() {
  $("update-modal").classList.add("hidden");
  restoreFocus();
}

// Lê o mapa do site e envia à nuvem. say(msg) mostra o andamento; end(ok, msg) encerra.
function sendCatalog(say, end) {
  say("Lendo o mapa do Rede Canais");
  getText(SITE + "/mapafilmes.html", function (e1, html) {
    if (e1) { end(false, "não consegui ler o mapa (" + e1 + ")"); return; }
    var doc = new DOMParser().parseFromString(html, "text/html"), script = "";
    for (var i = 0; i < doc.scripts.length; i++) {
      var t = doc.scripts[i].textContent;
      if (/Promise\.resolve/.test(t) && /texto/.test(t) && t.length > script.length) script = t;
    }
    if (!script) { end(false, "o mapa veio sem a lista de títulos"); return; }
    say("Mapa lido, enviando para a nuvem");
    gzipB64(JSON.stringify({ t: "mapafilmes", script: script }), function (e2, b64) {
      if (e2) { end(false, e2); return; }
      var x = new XMLHttpRequest();
      x.open("POST", LOCAL.updateUrl);
      x.setRequestHeader("Content-Type", "text/plain");
      x.timeout = 60000;
      x.onload = function () {
        if (x.status === 200) { store("mht_upd_ok", Date.now()); end(true, "o catálogo novo fica no ar em alguns minutos"); }
        else end(false, "a nuvem respondeu " + x.status);
      };
      x.onerror = x.ontimeout = function () { end(false, "o envio não chegou à nuvem"); };
      x.send(JSON.stringify({ key: LOCAL.updateKey, b64: b64 }));
    });
  });
}

// Botão "Atualizar agora" da janela.
function runUpdate() {
  if (updating) return;
  updating = true;
  var go = $("btn-update-go"), lines = [];
  go.disabled = true;
  $("btn-close-update").focus();
  function say(m) { lines.push(m); $("update-log").textContent = lines.join("\n"); }
  sendCatalog(say, function (ok, msg) {
    say(ok ? "Pronto: " + msg + "." : "Não deu certo: " + msg + ".");
    updating = false;
    go.disabled = false;
  });
}

// Envio silencioso, sem janela: roda depois do app carregado, se passaram 7 dias, e só avisa o resultado.
// shortcut: tenta no máximo uma vez por dia; sem rede, o catálogo fica desatualizado até a próxima abertura. Troque por nova tentativa em segundo plano se isso incomodar.
function silentUpdate() {
  if (!LOCAL.updateUrl || updating) return;
  var now = Date.now();
  if (now - load("mht_upd_ok", 0) < UPDATE_EVERY || now - load("mht_upd_asked", 0) < 86400000) return;
  store("mht_upd_asked", now);
  updating = true;
  sendCatalog(function () {}, function (ok, msg) {
    updating = false;
    showToast(ok ? "Catálogo atualizado, os títulos novos chegam em alguns minutos" : "Catálogo desatualizado: " + msg, 6000);
  });
}

$("btn-update-go").addEventListener("click", runUpdate);
$("btn-close-update").addEventListener("click", closeUpdateModal);

function setStatus(msg) { $("status-msg").textContent = msg; }

// minúsculas, sem acento, só letras/números separados por espaço
function norm(s) {
  s = String(s).toLowerCase();
  if (s.normalize) s = s.normalize("NFD").replace(/[̀-ͯ]/g, "");
  return s.replace(/[^a-z0-9]+/g, " ").replace(/^\s+|\s+$/g, "");
}

/* Ícones de linha, um só conjunto: 24x24, traço 1.75 (estilo lucide). */
var ICONS = {
  play: '<polygon points="7 4 19 12 7 20 7 4" fill="currentColor"/>',
  add: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 13l4 4L19 7"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
  cast: '<path d="M2 8V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6"/><path d="M2 12a9 9 0 0 1 8 8"/><path d="M2 16a5 5 0 0 1 4 4"/><path d="M2 20h.01"/>',
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/><polygon points="10 7 15 10 10 13 10 7" fill="currentColor"/>',
  film: '<rect x="2" y="2" width="20" height="20" rx="2.2"/><path d="M7 2v20M17 2v20M2 12h20M2 7h5M2 17h5M17 17h5M17 7h5"/>',
  circleplay: '<circle cx="12" cy="12" r="10"/><polygon points="10 8 16 12 10 16 10 8" fill="currentColor"/>',
  tv: '<rect x="2" y="7" width="20" height="15" rx="2"/><path d="M17 2l-5 5-5-5"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  sliders: '<path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4"/>',
  app: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4"/>',
  cloud: '<path d="M17.5 19H9a7 7 0 1 1 6.7-9h1.8a4.5 4.5 0 1 1 0 9z"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  rain: '<path d="M17.5 14H9a7 7 0 1 1 6.7-9h1.8a4.5 4.5 0 1 1 0 9z"/><path d="M8 17v4M12 17v4M16 17v4"/>'
};
function icon(name) {
  var s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("class", "ic");
  s.setAttribute("aria-hidden", "true");
  s.innerHTML = ICONS[name] || ICONS.app;
  return s;
}
function slot(id, name) { $(id).appendChild(icon(name)); }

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
  $("date").textContent = DAYS[now.getDay()] + ", " + now.getDate() + " de " + MONTHS[now.getMonth()];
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
    showToast("Abrindo " + app.name);
    if (targetUrl) window.open(targetUrl, "_blank");
    return;
  }

  showToast("Abrindo " + app.name);
  lunaCall("luna://com.webos.applicationManager/launch", params, function (res) {
    if (!res || !res.returnValue) {
      setStatus("Não foi possível abrir " + app.name + " (" + (res && res.errorText ? res.errorText : "erro") + ")");
    }
  });
}

/* ---- apps do usuário: adicionar/remover da linha "Meus aplicativos" ---- */
var APPS_KEY = "mht_apps";
var OWN_ID = "com.meu.hometv";
// Apps conhecidos; só aparecem no seletor os que a TV confirma ter instalado (getAppLoadStatus).
// shortcut: lista fixa de IDs conhecidos quando a TV nega listApps; acrescente aqui o que faltar.
var KNOWN_APPS = [
  { id: "com.webos.app.livetv", name: "TV ao vivo" },
  { id: "com.webos.app.hdmi1", name: "HDMI 1" },
  { id: "com.webos.app.hdmi2", name: "HDMI 2" },
  { id: "com.webos.app.hdmi3", name: "HDMI 3" },
  { id: "com.webos.app.hdmi4", name: "HDMI 4" },
  { id: "com.webos.app.externalinput.av1", name: "AV" },
  { id: "com.webos.app.externalinput.component", name: "Componente" },
  { id: "com.webos.app.lgchannels", name: "LG Channels" },
  { id: "com.webos.app.homeconnect", name: "Home Hub" },
  { id: "com.webos.app.tvuserguide", name: "Guia do usuário" },
  { id: "com.apple.appletv", name: "Apple TV" },
  { id: "globoplay", name: "Globoplay" },
  { id: "hbomax", name: "Max" },
  { id: "spotify-beehive", name: "Spotify" },
  { id: "tv.twitch.tv", name: "Twitch" },
  { id: "pluto-tv", name: "Pluto TV" },
  { id: "paramount-plus", name: "Paramount+" },
  { id: "crunchyroll", name: "Crunchyroll" },
  { id: "plex", name: "Plex" },
  { id: "com.limelight.webos", name: "Moonlight" }
];

function getApps() { return load(APPS_KEY, null) || APPS; }
function saveApps(list) { store(APPS_KEY, list); }

function iconFor(app) {
  if (app.icon) return app.icon;
  for (var i = 0; i < APPS.length; i++) if (APPS[i].id === app.id) return APPS[i].icon;
  return "app";
}

function renderApps() {
  var row = $("app-grid");
  row.innerHTML = "";
  getApps().forEach(function (app) {
    var btn = el("button", "app-card focusable");
    btn._app = app;
    btn.appendChild(icon(iconFor(app)));
    btn.appendChild(el("span", "", app.name));
    btn.addEventListener("click", function () { launchApp(app); });
    row.appendChild(btn);
  });
  var add = el("button", "app-card app-add focusable");
  add.appendChild(icon("add"));
  add.appendChild(el("span", "", "Adicionar app"));
  add.addEventListener("click", openAppPicker);
  row.appendChild(add);
}

function removeApp(app) {
  var list = getApps(), idx = 0;
  for (var i = 0; i < list.length; i++) if (list[i].id === app.id) idx = i;
  saveApps(list.filter(function (a) { return a.id !== app.id; }));
  renderApps();
  showToast("Removido: " + app.name);
  var cards = document.querySelectorAll(".app-card");
  cards[Math.min(idx, cards.length - 1)].focus();   // sempre existe o cartão "Adicionar app"
}

// Tenta a lista completa da TV; se ela negar, confere cada app conhecido sem abri-lo.
function installedApps(cb) {
  lunaCall("luna://com.webos.applicationManager/listApps", {}, function (res) {
    if (res && res.returnValue && res.apps && res.apps.length) {
      cb(res.apps.filter(function (a) { return a.visible !== false && !a.noWindow && a.id !== OWN_ID; })
        .map(function (a) { return { id: a.id, name: a.title || a.id }; }), true);
      return;
    }
    var found = [], left = KNOWN_APPS.length;
    KNOWN_APPS.forEach(function (k) {
      lunaCall("luna://com.webos.applicationManager/getAppLoadStatus", { appId: k.id }, function (r) {
        if (r && r.exist) found.push(k);
        left--;
        if (left === 0) cb(found, false);
      });
    });
  });
}

function openAppPicker() {
  returnFocusEl = document.activeElement;
  var list = $("app-picker");
  list.innerHTML = "";
  $("app-picker-sub").textContent = "Procurando apps instalados";
  $("app-modal").classList.remove("hidden");
  $("btn-close-apps").focus();
  installedApps(function (apps, complete) {
    var have = {};
    getApps().forEach(function (a) { have[a.id] = true; });
    var fresh = apps.filter(function (a) { return !have[a.id]; });
    fresh.sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
    $("app-picker-sub").textContent = fresh.length
      ? (complete ? "Apps instalados nesta TV" : "Apps conhecidos que estão instalados nesta TV")
      : "Nenhum app novo encontrado";
    fresh.forEach(function (app) {
      var b = el("button", "ep-btn focusable", app.name);
      b.addEventListener("click", function () { addApp(app); });
      list.appendChild(b);
    });
    var first = list.querySelector(".ep-btn");
    if (first && isOpen("app-modal")) first.focus();
  });
}

function closeAppPicker() {
  $("app-modal").classList.add("hidden");
  restoreFocus();
}

function addApp(app) {
  saveApps(getApps().concat([{ id: app.id, name: app.name }]));
  $("app-modal").classList.add("hidden");
  returnFocusEl = null;
  renderApps();
  showToast("Adicionado: " + app.name);
  var cards = document.querySelectorAll(".app-card");
  for (var i = 0; i < cards.length; i++) { if (cards[i]._app && cards[i]._app.id === app.id) { cards[i].focus(); break; } }
}

$("btn-close-apps").addEventListener("click", closeAppPicker);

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
    showToast("Adicionado à Minha lista: " + item.title);
  } else {
    favs.splice(found, 1);
    showToast("Removido da Minha lista: " + item.title);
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
  var bg = el("canvas", "hero-bg");
  bg.width = 32; bg.height = 48;
  var src = new Image();
  src.onload = function () { try { bg.getContext("2d").drawImage(src, 0, 0, 32, 48); } catch (e) {} };
  src.src = item.poster;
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
  play.appendChild(icon("play"));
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
  heroFavBtn.appendChild(icon(on ? "check" : "add"));
  heroFavBtn.appendChild(document.createTextNode(on ? "Na minha lista" : "Minha lista"));
}

function renderHeroes() {
  var hero = INDEX.hero || {};
  heroMainItem = hero.main ? fromRec(hero.main) : null;

  buildHero($("hero-main"), heroMainItem, {
    wide: true,
    tag: "Em destaque",
    pillClass: "pill-accent",
    playLabel: "Assistir",
    fav: true,
    desc: function (item, v) {
      var why = (INDEX.hero || {}).trend
        ? "Em alta esta semana no TMDB."
        : "Adicionado " + (v.addedText ? "em " + v.addedText : "recentemente") + ": o lançamento mais novo do catálogo.";
      return why +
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
    tag: isLast ? "Continuar assistindo" : "Sugestão do dia",
    pillClass: "pill-blue",
    playLabel: isLast ? "Retomar" : "Assistir",
    fav: false,
    desc: function () { return isLast ? "O último título que você abriu" : "Uma sugestão para hoje"; }
  });
}

/* ------------------------------------------------------------------ abas, gêneros e listas */

/* ------------------------------------------------------------------ menus de tipo e gênero */

function closeMenus() {
  var closed = "";
  ["type", "genre", "sort"].forEach(function (k) {
    var m = $(k + "-menu");
    if (!m.classList.contains("hidden")) {
      m.classList.add("hidden");
      $(k + "-btn").setAttribute("aria-expanded", "false");
      closed = closed || k;
    }
  });
  return closed;   // qual menu estava aberto ("" se nenhum)
}

function openMenuKey() {
  if (!$("type-menu").classList.contains("hidden")) return "type";
  if (!$("genre-menu").classList.contains("hidden")) return "genre";
  if (!$("sort-menu").classList.contains("hidden")) return "sort";
  return "";
}

function toggleMenu(k) {
  var m = $(k + "-menu"), wasOpen = !m.classList.contains("hidden");
  closeMenus();
  if (wasOpen) return;
  m.classList.remove("hidden");
  $(k + "-btn").setAttribute("aria-expanded", "true");
  var sel = m.querySelector('[aria-checked="true"]') || m.querySelector(".menu-item");
  if (sel) sel.focus();
  m.scrollIntoView({ block: "nearest" });
}

function menuItem(text, count, selected) {
  var b = el("button", "menu-item focusable");
  b.setAttribute("role", "menuitemradio");
  b.setAttribute("aria-checked", selected ? "true" : "false");
  b.appendChild(el("span", "menu-text", text));
  if (count !== null && count !== undefined) b.appendChild(el("span", "menu-count", count.toLocaleString("pt-BR")));
  var ck = el("span", "menu-check");
  if (selected) ck.appendChild(icon("check"));
  b.appendChild(ck);
  return b;
}

function renderTabs() {
  var menu = $("type-menu");
  menu.innerHTML = "";
  var label = "";
  function addType(id, text, count) {
    var sel = id === activeCategory && !searchQuery;
    if (sel) label = text;
    var b = menuItem(text, count, sel);
    b.addEventListener("click", function () {
      activeCategory = id;
      searchQuery = "";
      $("search-input").value = "";
      syncSearchClear();
      focusFirstResult = true;
      renderTabs();
      openCurrentList();
      closeMenus();
    });
    menu.appendChild(b);
  }
  INDEX.categories.forEach(function (cat) { addType(cat.id, cat.label, cat.count); });
  addType(FAV_TAB, "Minha lista", getFavs().length);
  $("type-label").textContent = searchQuery ? "Busca" : label;
  renderGenres();
  renderSort();
}

/* Ordem da lista: só vale para a lista de um tipo (a busca vem por relevância). */
function renderSort() {
  var wrap = $("sort-wrap"), menu = $("sort-menu");
  menu.innerHTML = "";
  if (searchQuery || !(INDEX.sorts || []).length) { wrap.classList.add("hidden"); return; }
  wrap.classList.remove("hidden");
  var label = SORTS[0].label;
  if (INDEX.sorts.indexOf(activeSort) === -1) activeSort = "";
  SORTS.forEach(function (s) {
    if (s.id && INDEX.sorts.indexOf(s.id) === -1) return;
    var sel = s.id === activeSort;
    if (sel) label = s.label;
    var b = menuItem(s.label, null, sel);
    b.addEventListener("click", function () {
      activeSort = s.id;
      store("mht_sort", s.id);
      focusFirstResult = true;
      renderSort();
      openCurrentList();
      closeMenus();
    });
    menu.appendChild(b);
  });
  $("sort-label").textContent = label;
}

function sortRows(rows) {
  if (!activeSort) return rows;
  var r = rows.slice();
  if (activeSort === "az") r.sort(function (a, b) {
    var x = norm(a[1]), y = norm(b[1]);
    if (!x !== !y) return x ? -1 : 1;   // sem letra latina ou número (chinês, árabe...) vai por último
    x = x || a[1]; y = y || b[1];
    return x < y ? -1 : x > y ? 1 : 0;
  });
  else r.sort(function (a, b) { return (b[3] || -1) - (a[3] || -1); });   // sem ano por último
  return r;
}

/* Gêneros: menu que combina com o tipo ativo. */
function renderGenres() {
  var wrap = $("genre-wrap"), menu = $("genre-menu");
  menu.innerHTML = "";
  var counts = (INDEX.counts || {})[activeCategory];
  if (!counts || searchQuery || activeCategory === FAV_TAB) { wrap.classList.add("hidden"); return; }
  wrap.classList.remove("hidden");
  if (activeGenre && !counts[activeGenre]) activeGenre = "";

  var label = "Todos";
  function addGenre(id, text, count) {
    var sel = id === activeGenre;
    if (sel) label = text;
    var b = menuItem(text, count, sel);
    b.addEventListener("click", function () {
      activeGenre = id;
      focusFirstResult = true;
      renderGenres();
      openCurrentList();
      closeMenus();
    });
    menu.appendChild(b);
  }
  addGenre("", "Todos", null);
  (INDEX.genres || []).forEach(function (g) {
    if (counts[g.id]) addGenre(g.id, g.label, counts[g.id]);
  });
  $("genre-label").textContent = label;
}

function syncSearchClear() {
  $("search-clear").classList.toggle("hidden", !$("search-input").value);
}

function initChrome() {
  if (LOCAL.updateUrl) $("key-blue").classList.remove("hidden");
  slot("search-ic", "search");
  $("search-clear").appendChild(icon("close"));
  $("type-btn").appendChild(icon("down"));
  $("genre-btn").appendChild(icon("down"));
  $("sort-btn").appendChild(icon("down"));
  $("sort-btn").addEventListener("click", function () { toggleMenu("sort"); });
  $("type-btn").addEventListener("click", function () { toggleMenu("type"); });
  $("genre-btn").addEventListener("click", function () { toggleMenu("genre"); });
  $("search-clear").addEventListener("click", function () {
    var inp = $("search-input");
    inp.value = "";
    inp.dispatchEvent(new Event("input"));
    inp.focus();
  });
}

/* clima do cabeçalho: só aparece se a sua cópia do app (localconfig.js) tiver weather: { city, lat, lon } */
function loadWeather() {
  var w = (window.LOCAL_CONFIG || {}).weather;
  if (!w) return;
  fetchJSON("https://api.open-meteo.com/v1/forecast?latitude=" + w.lat + "&longitude=" + w.lon + "&current=temperature_2m,weather_code", function (d) {
    if (!d || !d.current) return;
    var code = d.current.weather_code, name = "cloud";
    if (code === 0 || code === 1) name = "sun";
    else if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95) name = "rain";
    $("weather-ic").innerHTML = "";
    $("weather-ic").appendChild(icon(name));
    $("weather-temp").textContent = Math.round(d.current.temperature_2m) + "°";
    $("weather-city").textContent = w.city;
    $("weather").classList.remove("hidden");
  });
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
    openList({ kind: "rows", rows: sortRows(getFavs()), empty: "Sua lista está vazia. Foque um título e aperte o botão amarelo (ou F no PC)." });
    return;
  }
  var cat = null;
  INDEX.categories.forEach(function (c) { if (c.id === activeCategory) cat = c; });
  var counts = (INDEX.counts || {})[activeCategory] || {};
  var total = activeGenre ? (counts[activeGenre] || 0) : (cat ? cat.count : 0);
  openList({ kind: "chunks", key: (activeSort ? activeSort + "/" : "") + activeCategory + (activeGenre ? "/" + activeGenre : ""), total: total });
}

// com os filtros no topo, ao escolher um filtro o foco vai para o primeiro resultado
var focusFirstResult = false;

function showMore() {
  var L = listState;
  if (!L || L.busy || (L.retryAt && Date.now() < L.retryAt)) return;
  var want = L.shown + SHOW;

  if (L.rows.length < want && !L.ended) {
    // faltam registros: busca o próximo arquivo da lista
    L.busy = true;
    $("load-status").textContent = "Carregando";
    var n = L.nextFile;
    loadData("l:" + L.key + "/" + n, "l/" + L.key + "/" + n + ".json", function (rows) {
      if (listState !== L) return;
      L.busy = false;
      if (rows === null) {
        L.retryAt = Date.now() + 5000;
        $("load-status").textContent = "Sem conexão com o catálogo, tentando de novo";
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
  var firstBatch = L.shown === 0;
  for (var i = L.shown; i < end; i++) frag.appendChild(makeCard(fromRec(L.rows[i])));
  grid.appendChild(frag);
  L.shown = end;
  if (firstBatch && focusFirstResult) {
    focusFirstResult = false;
    var firstCard = grid.querySelector(".media-card");
    if (firstCard) { firstCard.focus(); ensureVisible(firstCard); }
  }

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
  f.style.background = "linear-gradient(145deg, hsl(" + h + ",18%,20%) 0%, hsl(" + h + ",20%,10%) 100%)";   // mesmo tom, só mais escuro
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
    img.decoding = "async";   // decodifica fora da thread principal
    img.loading = "lazy";     // só baixa quando chega perto da tela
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
  box.appendChild(el("div", "media-more", (isFav(item.id) ? "Na lista · " : "") + "OK abrir · amarelo favoritar"));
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
var lastScrollY = -1;
setInterval(function () {
  if (window.scrollY === lastScrollY) return;   // parado: nada para medir (medir força um cálculo de layout)
  lastScrollY = window.scrollY;
  maybeMore();
  if (!pruneTimer) pruneTimer = setTimeout(pruneImages, 250);
}, 500);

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
  $("load-status").textContent = "Buscando";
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
  showToast("Abrindo em tela cheia");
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
      : "abra a página no navegador para assistir");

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
// o evento "search" só dispara ao confirmar o texto (Enter do teclado da TV); OK com o campo vazio ainda abre o teclado
$("search-input").addEventListener("search", function (e) {
  var value = e.target.value.replace(/^\s+|\s+$/g, "");
  if (!value) return;
  if (searchTimer) clearTimeout(searchTimer);
  searchQuery = value;
  focusFirstResult = true;
  renderTabs();
  openCurrentList();
});
$("search-input").addEventListener("input", function (e) {
  var value = e.target.value;
  syncSearchClear();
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
  if (isOpen("title-modal")) return $("title-modal");
  if (isOpen("update-modal")) return $("update-modal");
  var mk = openMenuKey();
  if (mk) return $(mk + "-menu");
  if (isOpen("app-modal")) return $("app-modal");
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
  if (!$("catalog-grid").contains(node)) {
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

// Navegação por linhas: itens na mesma altura formam uma linha. Esquerda/direita andam dentro da linha;
// cima/baixo vão para a linha vizinha, no item mais alinhado na horizontal. Assim nenhuma linha é pulada.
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

  var items = cands.map(function (c) {
    var r = layoutRect(c);
    return { el: c, x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  items.sort(function (a, b) { return a.y - b.y; });
  var rows = [];
  items.forEach(function (it) {
    var row = rows[rows.length - 1];
    if (row && Math.abs(it.y - row.y) <= 24) row.items.push(it);
    else rows.push({ y: it.y, items: [it] });
  });

  var ri = -1, ci = -1;
  rows.forEach(function (row, i) {
    row.items.sort(function (a, b) { return a.x - b.x; });
    row.items.forEach(function (it, j) { if (it.el === cur) { ri = i; ci = j; } });
  });

  var best = null;
  if (dir === "ArrowLeft" || dir === "ArrowRight") {
    var next = rows[ri].items[ci + (dir === "ArrowRight" ? 1 : -1)];
    if (next) best = next.el;
  } else {
    var near = rows[ri + (dir === "ArrowDown" ? 1 : -1)];
    if (near) {
      var cx = rows[ri].items[ci].x, bd = Infinity;
      near.items.forEach(function (it) {
        var d = Math.abs(it.x - cx);
        if (d < bd) { bd = d; best = it.el; }
      });
    }
  }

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

// "Voltar" de qualquer origem (controle, Esc, botão voltar do mouse): fecha o que está aberto, do mais de cima para o mais de baixo.
var lastBackAt = 0;
function goBack() {
  if (isOpen("title-modal")) { closeTitleModal(); return; }
  if (isOpen("update-modal")) { closeUpdateModal(); return; }
  var mc = closeMenus();
  if (mc) { $(mc + "-btn").focus(); return; }
  if (isOpen("app-modal")) { closeAppPicker(); return; }
  if (isOpen("episode-modal")) { closeModal(); return; }
  var a = document.activeElement;
  if (a && a.tagName === "INPUT") { a.blur(); $("type-btn").focus(); return; }   // fecha o teclado
  // na tela inicial o Voltar não fecha o app: só leva ao topo
  window.scrollTo(0, 0);
  var firstApp = document.querySelector(".app-card");
  if (firstApp) firstApp.focus();
}

document.addEventListener("keydown", function (e) {
  var key = e.key;
  var code = e.keyCode;

  // Voltar do controle (461), Esc ou Backspace fora de campos de texto.
  var isBack = key === "Escape" || code === 461 || (key === "Backspace" && document.activeElement.tagName !== "INPUT");
  if (isBack) {
    lastBackAt = Date.now();
    goBack();
    e.preventDefault();
    return;
  }

  if (code === 406 || ((key === "d" || key === "D") && document.activeElement.tagName !== "INPUT")) { if (!isOpen("update-modal")) openUpdateModal(); e.preventDefault(); return; }

  // Botão amarelo (405) ou F: favoritar o cartão em foco.
  if (code === 405 || ((key === "f" || key === "F") && document.activeElement.tagName !== "INPUT")) {
    var a = document.activeElement;
    if (a && a._app) { removeApp(a._app); e.preventDefault(); return; }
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
  setStatus("Carregando catálogo");
  fetchJSON(DATA_BASE + "index.json?t=" + Math.floor(Date.now() / 300000), function (index) {
    if (!index) {
      setStatus("Sem conexão com o catálogo. Verifique a internet da TV");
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
  setStatus("");
  renderHeroes();
  renderTabs();
  openCurrentList();
  var first = document.querySelector(".app-card");
  if (first) first.focus();
  setTimeout(silentUpdate, 8000);   // depois da tela pronta, sem atrasar a abertura
}

updateClock();
setInterval(updateClock, 15000);
initChrome();
loadWeather();
setInterval(loadWeather, 30 * 60 * 1000);   // a TV fica ligada o dia todo
renderApps();
boot();

// O Voltar do controle (461) não pode fechar o app: o handler acima age sobre ele, e esta entrada extra no
// histórico absorve o "voltar" padrão da TV caso ele ainda chegue a rodar.
document.addEventListener("keyup", function (e) { if (e.keyCode === 461) e.preventDefault(); });
try {
  history.replaceState({ root: 1 }, "");
  history.pushState({ guard: 1 }, "");
  // o botão voltar do mouse (ou Alt+Seta) vira o mesmo "Voltar"; o que a tecla do controle já tratou não é repetido
  window.addEventListener("popstate", function () {
    try { history.pushState({ guard: 1 }, ""); } catch (e) {}
    if (Date.now() - lastBackAt > 400) goBack();
  });
} catch (e) {}
