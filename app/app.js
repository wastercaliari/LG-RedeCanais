// Se hospedar o catalogo.json no GitHub Pages/Vercel, cole a URL aqui (ex: "https://seuuser.github.io/seu-repo/catalogo.json")
var CATALOG_URL = "data/catalogo.json";

var APPS = [
  { id: "com.instantbits.cast.webvideo", name: "Web Video Caster", color: "#ea580c" },
  { id: "youtube.leanback.v4", name: "YouTube", color: "#dc2626" },
  { id: "netflix", name: "Netflix", color: "#b91c1c" },
  { id: "amazon", name: "Prime Video", color: "#0284c7" },
  { id: "com.disney.disneyplus-prod", name: "Disney+", color: "#1d4ed8" },
  { id: "com.webos.app.browser", name: "Navegador", color: "#2563eb" },
  { id: "com.palm.app.settings", name: "Configurações", color: "#475569" }
];

var catalogData = { categories: [], items: [] };
var activeCategory = "filmes";
var searchQuery = "";
var visibleLimit = 48;
var currentPlaylist = [];
var currentEpIndex = 0;
var upNextTimer = null;

function updateClock() {
  var now = new Date();
  var h = String(now.getHours()).padStart(2, "0");
  var m = String(now.getMinutes()).padStart(2, "0");
  document.getElementById("clock").textContent = h + ":" + m;
}

function setStatus(msg) {
  document.getElementById("status-msg").textContent = msg;
}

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

  if (typeof PalmServiceBridge === "undefined" && targetUrl) {
    window.open(targetUrl, "_blank");
    return;
  }

  setStatus("Abrindo " + app.name + "...");
  lunaCall("luna://com.webos.applicationManager/launch", params, function (res) {
    if (!res || !res.returnValue) {
      setStatus("Não foi possível abrir " + app.name + " (" + (res && res.errorText ? res.errorText : "erro") + ")");
    }
  });
}

function renderApps() {
  var row = document.getElementById("app-grid");
  row.innerHTML = "";
  APPS.forEach(function (app) {
    var btn = document.createElement("button");
    btn.className = "app-card focusable";
    btn.textContent = app.name;
    btn.style.borderTop = "5px solid " + app.color;
    btn.addEventListener("click", function () {
      launchApp(app);
    });
    row.appendChild(btn);
  });
}

function renderTabs() {
  var tabs = document.getElementById("cat-tabs");
  tabs.innerHTML = "";
  catalogData.categories.forEach(function (cat) {
    var btn = document.createElement("button");
    btn.className = "tab-btn focusable" + (cat.id === activeCategory ? " active" : "");
    btn.textContent = cat.label + " (" + cat.count + ")";
    btn.addEventListener("click", function () {
      activeCategory = cat.id;
      visibleLimit = 48;
      renderTabs();
      renderCatalogGrid();
    });
    tabs.appendChild(btn);
  });
}

function renderCatalogGrid() {
  var grid = document.getElementById("catalog-grid");
  grid.innerHTML = "";
  var q = searchQuery.trim().toLowerCase();
  var filtered = catalogData.items.filter(function (item) {
    if (q) return item.title.toLowerCase().indexOf(q) !== -1;
    return item.category === activeCategory;
  });

  var slice = filtered.slice(0, visibleLimit);
  slice.forEach(function (item) {
    var card = document.createElement("button");
    card.className = "media-card focusable";

    if (item.poster) {
      var img = document.createElement("img");
      img.className = "media-poster";
      img.src = item.poster;
      img.alt = item.title;
      img.loading = "lazy";
      card.appendChild(img);
    } else {
      var ph = document.createElement("div");
      ph.className = "media-poster-fallback";
      ph.textContent = item.categoryLabel || "Vídeo";
      card.appendChild(ph);
    }

    var info = document.createElement("div");
    info.className = "media-info";

    var title = document.createElement("div");
    title.className = "media-title";
    title.textContent = item.title;
    info.appendChild(title);

    if (item.isSeries) {
      var badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = item.episodes && item.episodes.length
        ? item.episodes.length + " episódios"
        : "Série / Lista";
      info.appendChild(badge);
    }

    card.appendChild(info);
    card.addEventListener("click", function () {
      onMediaSelect(item);
    });
    grid.appendChild(card);
  });

  var btnMore = document.getElementById("btn-load-more");
  if (filtered.length > visibleLimit) {
    btnMore.classList.remove("hidden");
    btnMore.textContent = "Carregar mais (" + slice.length + " de " + filtered.length + ")";
  } else {
    btnMore.classList.add("hidden");
  }
}

function onMediaSelect(item) {
  if (item.isSeries && item.episodes && item.episodes.length > 0) {
    openEpisodeModal(item);
    return;
  }
  if (item.streamUrl) {
    playPlaylist([{ title: item.title, streamUrl: item.streamUrl, pageUrl: item.pageUrl }], 0);
  } else {
    openEpisodeModal(item);
  }
}

function openEpisodeModal(item) {
  document.getElementById("modal-poster").src = item.poster || "";
  document.getElementById("modal-cat").textContent = item.categoryLabel || item.category;
  document.getElementById("modal-title").textContent = item.title;
  document.getElementById("modal-subtitle").textContent =
    item.episodes && item.episodes.length
      ? "Selecione um episódio para iniciar (troca automática quando houver stream direto)."
      : "Item sem stream direto extraído; clique abaixo para abrir no Navegador.";

  var btnBrowser = document.getElementById("btn-open-browser");
  btnBrowser.onclick = function () {
    launchApp({ id: "com.webos.app.browser", name: "Navegador" }, item.pageUrl);
  };

  var list = document.getElementById("episode-list");
  list.innerHTML = "";
  var eps = item.episodes || [];
  eps.forEach(function (ep, idx) {
    var b = document.createElement("button");
    b.className = "ep-btn focusable";
    b.textContent = ep.label;
    b.addEventListener("click", function () {
      if (ep.streamUrl) {
        closeModal();
        playPlaylist(
          eps.map(function (e) {
            return { title: item.title + " — " + e.label, streamUrl: e.streamUrl, pageUrl: e.pageUrl };
          }),
          idx
        );
      } else {
        launchApp({ id: "com.webos.app.browser", name: "Navegador" }, ep.pageUrl);
      }
    });
    list.appendChild(b);
  });

  document.getElementById("episode-modal").classList.remove("hidden");
  var firstFocus = list.querySelector("button") || btnBrowser;
  firstFocus.focus();
}

function closeModal() {
  document.getElementById("episode-modal").classList.add("hidden");
}

function playPlaylist(list, index) {
  currentPlaylist = list;
  currentEpIndex = index;
  var item = currentPlaylist[currentEpIndex];
  if (!item || !item.streamUrl) return;

  cancelUpNext();
  var overlay = document.getElementById("player-overlay");
  var video = document.getElementById("tv-video");
  document.getElementById("player-title").textContent = item.title;
  overlay.classList.remove("hidden");
  video.src = item.streamUrl;
  video.play().catch(function () {});
}

function cancelUpNext() {
  if (upNextTimer) {
    clearInterval(upNextTimer);
    upNextTimer = null;
  }
  document.getElementById("upnext-banner").classList.add("hidden");
}

function closePlayer() {
  cancelUpNext();
  var video = document.getElementById("tv-video");
  video.pause();
  video.removeAttribute("src");
  video.load();
  document.getElementById("player-overlay").classList.add("hidden");
}

document.getElementById("tv-video").addEventListener("ended", function () {
  if (currentEpIndex + 1 >= currentPlaylist.length) return;
  var nextItem = currentPlaylist[currentEpIndex + 1];
  if (!nextItem || !nextItem.streamUrl) return;

  var secs = 5;
  var banner = document.getElementById("upnext-banner");
  var txt = document.getElementById("upnext-text");
  banner.classList.remove("hidden");
  txt.textContent = "Próximo episódio em " + secs + "s: " + nextItem.title;

  upNextTimer = setInterval(function () {
    secs--;
    if (secs <= 0) {
      playPlaylist(currentPlaylist, currentEpIndex + 1);
    } else {
      txt.textContent = "Próximo episódio em " + secs + "s: " + nextItem.title;
    }
  }, 1000);
});

document.getElementById("btn-close-modal").addEventListener("click", closeModal);
document.getElementById("btn-load-more").addEventListener("click", function () {
  visibleLimit += 48;
  renderCatalogGrid();
});
document.getElementById("search-input").addEventListener("input", function (e) {
  searchQuery = e.target.value;
  visibleLimit = 48;
  renderCatalogGrid();
});
document.getElementById("btn-close-player").addEventListener("click", closePlayer);
document.getElementById("btn-cancel-upnext").addEventListener("click", cancelUpNext);
document.getElementById("btn-prev-ep").addEventListener("click", function () {
  if (currentEpIndex > 0) playPlaylist(currentPlaylist, currentEpIndex - 1);
});
document.getElementById("btn-next-ep").addEventListener("click", function () {
  if (currentEpIndex + 1 < currentPlaylist.length) playPlaylist(currentPlaylist, currentEpIndex + 1);
});

document.addEventListener("keydown", function (e) {
  if (e.key === "Escape" || e.key === "Backspace") {
    if (!document.getElementById("player-overlay").classList.contains("hidden")) {
      closePlayer();
      e.preventDefault();
      return;
    }
    if (!document.getElementById("episode-modal").classList.contains("hidden")) {
      closeModal();
      e.preventDefault();
      return;
    }
  }
  if (!["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"].includes(e.key)) return;
  var scope = !document.getElementById("player-overlay").classList.contains("hidden")
    ? document.getElementById("player-overlay")
    : !document.getElementById("episode-modal").classList.contains("hidden")
    ? document.getElementById("episode-modal")
    : document.querySelector(".screen");
  var items = Array.prototype.slice.call(scope.querySelectorAll(".focusable"));
  if (!items.length) return;
  var idx = items.indexOf(document.activeElement);
  if (idx === -1) {
    items[0].focus();
    e.preventDefault();
    return;
  }
  var delta = (e.key === "ArrowRight" || e.key === "ArrowDown") ? 1 : -1;
  var next = (idx + delta + items.length) % items.length;
  items[next].focus();
  e.preventDefault();
});

function applyCatalog(data) {
  catalogData = data;
  if (data.categories && data.categories.length) {
    activeCategory = data.categories[0].id;
  }
  if (data.updatedAt) {
    var dt = new Date(data.updatedAt);
    document.getElementById("catalog-meta").textContent =
      "Atualizado: " + dt.toLocaleDateString("pt-BR") + " " + dt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  }
  setStatus("Use as setas do controle remoto e OK para abrir.");
  renderTabs();
  renderCatalogGrid();
}

function loadCatalog() {
  fetch(CATALOG_URL)
    .then(function (r) { return r.json(); })
    .then(applyCatalog)
    .catch(function () {
      if (window.CATALOG_DATA) {
        applyCatalog(window.CATALOG_DATA);
      } else {
        setStatus("Catálogo ainda não carregado (rode catalog/update_catalog.py).");
      }
    });
}

updateClock();
setInterval(updateClock, 15000);
renderApps();
loadCatalog();
