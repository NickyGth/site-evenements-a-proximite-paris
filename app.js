/* Sortir à Paris : événements à proximité, Paris et petite couronne. */
(function () {
  "use strict";

  // ---------- Configuration ----------
  var API = "https://opendata.paris.fr/api/explore/v2.1/catalog/datasets/que-faire-a-paris-/exports/json";
  var FIELDS = ["id", "url", "title", "lead_text", "date_start", "date_end", "occurrences",
    "date_description", "cover_url", "cover_alt", "address_name", "address_street", "address_zipcode",
    "address_city", "lat_lon", "price_type", "price_detail", "access_link", "access_link_text", "qfap_tags"];
  var DAYS_AHEAD = 40;
  var PAGE = 40;
  var CACHE_KEY = "sap:cache:v2", CACHE_MIN = 30;
  var CENTER = { key: "centre", label: "Paris centre (Châtelet)", lat: 48.8589, lon: 2.3470 };
  var DAY = 86400000;
  // Mode « instantané » (page claude.ai) : données, contours et descriptions fournis comme fichiers du site,
  // sans appel à l'API, sans tuiles ni photos distantes, sans géolocalisation.
  var CONFIG = window.SAP_CONFIG || {};
  var SNAP = CONFIG.snapshot || null;

  var CATS = [
    { key: "music", label: "Concerts", color: "#e63946", re: /concert|musique|jazz|rock|[ée]lectro|chanson|op[ée]ra|classique|rap|gospel|chorale|orchestre|r[ée]cital|dj/ },
    { key: "expo", label: "Expositions", color: "#6a4c93", re: /expo|\barts?\b|art contemporain|photo|design|street|peinture|sculpture|mus[ée]e/ },
    { key: "show", label: "Spectacles", color: "#f4a261", re: /th[ée][âa]tre|spectacle|danse|humour|cirque|stand.?up|marionnette|magie|com[ée]die/ },
    { key: "cinema", label: "Cinéma", color: "#264653", re: /cin[ée]|[ée]crans?\b|projection|film|court.?m[ée]trage/ },
    { key: "kids", label: "Enfants", color: "#2a9d8f", re: /enfant|famille|jeune public|b[ée]b[ée]|kids/ },
    { key: "sport", label: "Sport", color: "#457b9d", re: /sport|course|yoga|bien.?[êe]tre|basket|foot|v[ée]lo|natation|escalade|randonn/ },
    { key: "talk", label: "Conférences", color: "#8d6e63", re: /conf[ée]rence|rencontre|lecture|d[ée]bat|litt[ée]rature|livre|conte|histoire|science/ },
    { key: "outing", label: "Balades", color: "#43aa8b", re: /balade|visite|nature|patrimoine|jardin|promenade|parc/ },
    { key: "workshop", label: "Ateliers", color: "#d4a017", re: /atelier|stage|cours|initiation|loisirs cr[ée]atifs/ },
    { key: "other", label: "Autres", color: "#7a8494", re: /.^/ }
  ];
  var CAT_BY_KEY = {};
  CATS.forEach(function (c) { CAT_BY_KEY[c.key] = c; });

  // ---------- État ----------
  var state = {
    events: [],
    filtered: [],
    shown: PAGE,
    source: "live",
    origin: CENTER,
    me: null,
    selected: null,
    f: { cats: [], date: "all", area: "all", price: "all", sort: "date" }
  };
  var DEFAULT_F = JSON.stringify(state.f);

  // ---------- Utilitaires ----------
  var $ = function (s) { return document.querySelector(s); };
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function slug(s) {
    return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  }
  function store(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* stockage indisponible */ } }
  function load(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function stripHtml(s) {
    var d = new DOMParser().parseFromString(String(s || ""), "text/html");
    return (d.body.textContent || "").replace(/\s+/g, " ").trim();
  }

  // Texte HTML de l'API : les sauts de ligne deviennent des « · ».
  function brText(s) {
    return stripHtml(String(s || "").replace(/<br\s*\/?>|<\/p>|\r?\n/gi, " · "))
      .replace(/(\s*·\s*)+/g, " · ").replace(/^[\s·]+|[\s·]+$/g, "").replace(/\s*:\s*·\s*/g, " : ");
  }

  // Les heures sont manipulées en « heure murale de Paris », encodées comme de l'UTC.
  // L'API indique souvent un décalage +02:00 même en hiver : l'heure affichée fait foi.
  function parseWall(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(String(s || "").trim());
    if (!m) return null;
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
  }
  function nowWall() {
    var p = {};
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23"
    }).formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  }
  function dayStart(t) { return Math.floor(t / DAY) * DAY; }
  var fmtDay = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
  var fmtDayY = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric" });
  var fmtDate = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", day: "numeric", month: "short" });
  var fmtDateY = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
  var fmtLong = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" });
  function yearOf(t) { return new Date(t).getUTCFullYear(); }
  function hm(t) {
    var d = new Date(t), h = d.getUTCHours(), m = d.getUTCMinutes();
    if (h === 0 && m === 0) return "";
    return h + "h" + String(m).padStart(2, "0");
  }
  function dayLabel(t, now) {
    var d = dayStart(t), today = dayStart(now);
    if (d === today) return "Aujourd'hui";
    if (d === today + DAY) return "Demain";
    return yearOf(t) === yearOf(now) ? fmtDay.format(t) : fmtDayY.format(t);
  }
  function dateShort(t, now, forceYear) {
    return (forceYear || yearOf(t) !== yearOf(now)) ? fmtDateY.format(t) : fmtDate.format(t);
  }
  function km(a, b) {
    var R = 6371, r = Math.PI / 180;
    var dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
    var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  function fmtKm(d) {
    if (d < 0.975) return Math.max(50, Math.round(d * 20) * 50) + " m";
    return (d < 9.95 ? d.toFixed(1) : Math.round(d)).toString().replace(".", ",") + " km";
  }

  // ---------- Lieux ----------
  var ARR = window.PLACES.arrondissements, TOWNS = window.PLACES.towns;
  var TOWN_BY_SLUG = {};
  TOWNS.forEach(function (t) { TOWN_BY_SLUG[t.key] = t; });
  var DEPS = { "92": "Hauts-de-Seine", "93": "Seine-Saint-Denis", "94": "Val-de-Marne" };

  function areaOf(zip, city) {
    zip = String(zip || "").trim();
    if (/^75/.test(zip)) {
      var n = zip === "75116" ? 16 : parseInt(zip.slice(3), 10);
      if (n >= 1 && n <= 20) {
        var a = ARR[n - 1];
        return { dep: "75", key: a.key, label: "Paris " + a.label };
      }
      return { dep: "75", key: "75", label: "Paris" };
    }
    var dep = zip.slice(0, 2);
    if (DEPS[dep]) {
      var s = slug(city);
      var town = TOWN_BY_SLUG[s] || TOWNS.filter(function (t) { return s && t.key.indexOf(s) === 0; })[0];
      return { dep: dep, key: town ? town.key : "dep" + dep, label: town ? town.label.replace(/ \/.*/, "") : (city || DEPS[dep]) };
    }
    return null;
  }

  // ---------- Normalisation ----------
  function categoryOf(tags, title) {
    var list = String(tags || "").split(/[;,]/).map(function (t) { return t.trim().toLowerCase(); }).filter(Boolean);
    for (var i = 0; i < list.length; i++) {
      for (var j = 0; j < CATS.length - 1; j++) if (CATS[j].re.test(list[i])) return CATS[j].key;
    }
    var t = String(title || "").toLowerCase();
    for (var k = 0; k < CATS.length - 1; k++) if (CATS[k].re.test(t)) return CATS[k].key;
    return "other";
  }

  function parseSessions(occ, start, end) {
    var out = [];
    String(occ || "").split(";").forEach(function (part) {
      var ab = part.split("_");
      var a = parseWall(ab[0]);
      if (a == null) return;
      var b = parseWall(ab[1]);
      out.push({ start: a, end: b != null && b >= a ? b : a + 2 * 3600000 });
    });
    if (!out.length) {
      var s = parseWall(start), e = parseWall(end);
      if (s != null) out.push({ start: s, end: e != null && e >= s ? e : s + 2 * 3600000 });
    }
    out.sort(function (x, y) { return x.start - y.start; });
    return out;
  }

  function normalize(r) {
    var ll = r.lat_lon;
    var lat = ll && (ll.lat != null ? ll.lat : ll[0]), lon = ll && (ll.lon != null ? ll.lon : ll[1]);
    if (lat == null || lon == null) return null;
    var area = areaOf(r.address_zipcode, r.address_city);
    if (!area) return null;
    var sessions = parseSessions(r.occurrences, r.date_start, r.date_end);
    if (!sessions.length) return null;
    var pt = String(r.price_type || "").toLowerCase();
    return {
      id: String(r.id),
      title: stripHtml(r.title) || "Sans titre",
      lead: stripHtml(r.lead_text),
      descHtml: r.description || "",
      descLoaded: !!r.description || !!r.demo,
      sessions: sessions,
      dateText: brText(r.date_description),
      venue: stripHtml(r.address_name),
      street: stripHtml(r.address_street),
      zip: r.address_zipcode || "",
      city: r.address_city || "",
      area: area,
      lat: +lat, lon: +lon,
      free: pt.indexOf("gratuit") === 0,
      priceCond: pt.indexOf("condition") >= 0,
      priceDetail: brText(r.price_detail),
      cat: categoryOf(r.qfap_tags, r.title),
      tags: String(r.qfap_tags || "").split(";").map(function (s) { return s.trim(); }).filter(Boolean),
      image: !SNAP && /^https:\/\//.test(r.cover_url || "") ? r.cover_url : "",
      imageAlt: r.cover_alt || "",
      url: r.url || "",
      ticket: /^https?:\/\//.test(r.access_link || "") ? r.access_link : "",
      ticketText: stripHtml(r.access_link_text),
      demo: !!r.demo
    };
  }

  // ---------- Chargement des données ----------
  function apiUrl() {
    var deps = ["75", "92", "93", "94"].map(function (d) { return 'startswith(address_zipcode, "' + d + '")'; }).join(" OR ");
    var where = "date_end >= now() AND date_start <= now(days=" + DAYS_AHEAD + ") AND lat_lon IS NOT NULL AND (" + deps + ")";
    var q = new URLSearchParams({
      select: FIELDS.join(","), where: where, order_by: "date_start", limit: "3000", timezone: "Europe/Paris"
    });
    return API + "?" + q.toString();
  }

  // Lit un fichier JSON du site en affichant les octets reçus.
  function fetchJsonProgress(url) {
    return fetch(url).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      if (!res.body || !window.TextDecoder) return res.json();
      var reader = res.body.getReader(), dec = new TextDecoder(), text = "", got = 0;
      return (function pump() {
        return reader.read().then(function (r) {
          if (r.done) { text += dec.decode(); return JSON.parse(text); }
          got += r.value.length;
          text += dec.decode(r.value, { stream: true });
          $("#count").textContent = "Chargement… " + Math.round(got / 1024) + " Ko";
          return pump();
        });
      })();
    });
  }

  function fetchLive() {
    if (SNAP) return fetchJsonProgress(SNAP.events);
    var cached = null;
    try { cached = JSON.parse(sessionStorage.getItem(CACHE_KEY)); } catch (e) { /* rien */ }
    if (cached && Date.now() - cached.t < CACHE_MIN * 60000) return Promise.resolve(cached.data);
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, 20000);
    return fetch(apiUrl(), { signal: ctrl.signal }).then(function (res) {
      clearTimeout(timer);
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    }).then(function (data) {
      if (!Array.isArray(data)) throw new Error("Réponse inattendue");
      try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), data: data })); } catch (e) { /* trop gros */ }
      return data;
    });
  }

  function loadData() {
    $("#list").innerHTML = '<li class="skeleton"></li><li class="skeleton"></li><li class="skeleton"></li>';
    $("#count").textContent = "Chargement…";
    $("#notice").dataset.sticky = "";
    showNotice("");
    var p = state.source === "demo" ? Promise.resolve(window.DEMO_EVENTS) : fetchLive();
    return p.then(function (rows) {
      setEvents(rows);
    }).catch(function (err) {
      console.warn("API Que faire à Paris indisponible :", err);
      setEvents(window.DEMO_EVENTS || []);
      showNotice("Les données en direct de Paris Data sont indisponibles pour le moment. Vous voyez des <strong>données de démonstration</strong> (lieux réels, événements fictifs).");
      $("#notice").dataset.sticky = "1";
    });
  }

  function setEvents(rows) {
    var now = nowWall(), seen = {};
    state.events = rows.map(normalize).filter(function (e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      return e.sessions[e.sessions.length - 1].end > now;
    });
    buildAreaSelect();
    applyFilters();
    openFromHash();
  }

  // ---------- Filtres ----------
  function windowFor(key, now) {
    var today = dayStart(now), dow = new Date(today).getUTCDay();
    switch (key) {
      case "today": return [now, today + DAY];
      case "weekend":
        if (dow === 6) return [now, today + 2 * DAY];
        if (dow === 0) return [now, today + DAY];
        var sat = today + (6 - dow) * DAY;
        return [sat, sat + 2 * DAY];
      case "week": return [now, today + ((8 - dow) % 7 || 7) * DAY];
      case "month":
        var d = new Date(today);
        return [now, Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)];
      default: return [now, Infinity];
    }
  }

  function areaMatch(e, v) {
    if (v === "all") return true;
    if (v === "paris") return e.area.dep === "75";
    if (v === "pc") return e.area.dep !== "75";
    if (/^dep\d\d$/.test(v)) return e.area.dep === v.slice(3);
    return e.area.key === v;
  }

  // Exposition ou événement long : une session de plus de 3 jours, ou des sessions quasi quotidiennes sur plus de 2 semaines.
  function isLong(e) {
    var first = e.sessions[0], last = e.sessions[e.sessions.length - 1];
    if (e.sessions.some(function (s) { return s.end - s.start > 3 * DAY; })) return true;
    return last.end - first.start > 14 * DAY && e.sessions.length >= 6;
  }

  function applyFilters() {
    var f = state.f, now = nowWall(), win = windowFor(f.date, now);
    var cats = f.cats.length ? f.cats : null;
    var out = [];
    state.events.forEach(function (e) {
      if (cats && cats.indexOf(e.cat) < 0) return;
      if (f.price === "free" && !e.free) return;
      if (f.price === "paid" && e.free) return;
      if (!areaMatch(e, f.area)) return;
      var lo = Math.max(win[0], now), upcoming = [], next = null;
      for (var i = 0; i < e.sessions.length; i++) {
        var s = e.sessions[i];
        if (s.end > lo && s.start < win[1]) { upcoming.push(s); if (!next) next = s; }
      }
      if (!next) return;
      e.next = next;
      e.upcomingCount = upcoming.length;
      e.long = isLong(e);
      e.ongoing = e.long && e.sessions[0].start <= now;
      e.dist = km(state.origin, e);
      out.push(e);
    });
    if (f.sort === "distance") {
      out.sort(function (a, b) { return a.dist - b.dist || a.next.start - b.next.start; });
    } else {
      // Les événements ponctuels d'abord, puis les expositions/événements longs déjà en cours (qui finissent bientôt d'abord).
      out.sort(function (a, b) {
        if (a.ongoing !== b.ongoing) return a.ongoing ? 1 : -1;
        if (a.ongoing) return lastEnd(a) - lastEnd(b) || a.dist - b.dist;
        return a.next.start - b.next.start || a.dist - b.dist;
      });
    }
    state.filtered = out;
    state.shown = PAGE;
    store("sap:filters", f);
    syncFilterUi();
    renderList();
    renderMarkers();
  }

  function lastEnd(e) { return e.sessions[e.sessions.length - 1].end; }

  // ---------- Rendu de la liste ----------
  function whenText(e, now) {
    var s = e.next;
    if (e.long) {
      var a = e.sessions[0].start, b = lastEnd(e), multiYear = yearOf(a) !== yearOf(b);
      if (a <= now) return "En cours · jusqu'au " + dateShort(b, now, multiYear);
      return "Du " + dateShort(a, now, multiYear) + " au " + dateShort(b, now, multiYear || yearOf(b) !== yearOf(now));
    }
    var t = dayLabel(s.start, now), h = hm(s.start);
    if (s.start < now && s.end > now) t = "En ce moment";
    else if (h) t += " · " + h;
    if (e.upcomingCount > 1) t += "  (+" + (e.upcomingCount - 1) + " date" + (e.upcomingCount > 2 ? "s" : "") + ")";
    return t;
  }

  function cardHtml(e, now) {
    var c = CAT_BY_KEY[e.cat];
    var thumb = e.image
      ? '<div class="thumb" style="background-image:url(&quot;' + esc(e.image) + '&quot;)" role="img" aria-label="' + esc(e.imageAlt || e.title) + '"></div>'
      : '<div class="thumb none" aria-hidden="true"></div>';
    var price = e.free
      ? '<span class="badge free">' + (e.priceCond ? "Gratuit sous condition" : "Gratuit") + "</span>"
      : '<span class="badge paid">Payant</span>';
    return '<li class="card" tabindex="0" data-id="' + esc(e.id) + '" style="--c:' + c.color + '">' + thumb +
      '<div class="body"><div class="meta-top"><span class="badge cat">' + esc(c.label) + "</span>" + price +
      (e.demo ? '<span class="badge demo">Démo</span>' : "") + "</div>" +
      "<h2>" + esc(e.title) + "</h2>" +
      '<div class="when">' + esc(whenText(e, now)) + "</div>" +
      '<div class="place"><span>' + esc([e.venue, e.area.label].filter(Boolean).join(" · ")) + '</span><span class="dist">' + fmtKm(e.dist) + "</span></div>" +
      "</div></li>";
  }

  function renderList() {
    var list = $("#list"), now = nowWall(), items = state.filtered.slice(0, state.shown);
    var n = state.filtered.length;
    $("#count").textContent = n + " événement" + (n > 1 ? "s" : "") + (state.source === "demo" || (state.events[0] && state.events[0].demo) ? " · démo" : "");
    if (!n) {
      list.innerHTML = '<li class="empty">Aucun événement ne correspond à ces filtres.<br><button type="button" class="link-btn" data-reset>Réinitialiser les filtres</button></li>';
      $("#more").hidden = true;
      return;
    }
    var html = "", headed = false;
    items.forEach(function (e) {
      if (state.f.sort === "date" && e.ongoing && !headed) {
        headed = true;
        html += '<li class="section-head" aria-hidden="false"><h3>Expositions et événements en cours</h3></li>';
      }
      html += cardHtml(e, now);
    });
    list.innerHTML = html;
    $("#more").hidden = state.shown >= n;
    $("#more").textContent = "Voir plus (" + (n - state.shown) + " restants)";
    if (state.selected) markCard(state.selected, false);
  }

  // ---------- Carte ----------
  var map, layer, markers = {}, meMarker = null, originMarker = null;
  function initMap() {
    map = L.map("map", { preferCanvas: true, zoomControl: true, minZoom: SNAP ? 10 : 0, maxZoom: SNAP ? 16 : 19 })
      .setView([state.origin.lat, state.origin.lon], SNAP ? 12 : 13);
    if (SNAP) {
      $("#map").classList.add("no-tiles");
      map.attributionControl.addAttribution("Contours : Ville de Paris, IGN Admin Express");
      fetch(SNAP.geo).then(function (r) { return r.json(); }).then(function (geo) {
        var g = L.geoJSON(geo, {
          interactive: false,
          style: function (f) {
            var paris = f.properties.p;
            return { color: paris ? "#9aa5b8" : "#c3cad6", weight: 1, fillColor: paris ? "#ffffff" : "#eef1f5", fillOpacity: 1 };
          }
        }).addTo(map);
        g.bringToBack();
        L.layerGroup(geo.features.filter(function (f) { return f.properties.n; }).map(function (f) {
          return L.marker([f.properties.y, f.properties.x], {
            interactive: false, keyboard: false,
            icon: L.divIcon({ className: "geo-label" + (f.properties.p ? " paris" : ""), html: esc(f.properties.n), iconSize: null })
          });
        })).addTo(map);
      }).catch(function (err) { console.warn("Contours indisponibles :", err); });
    } else {
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19, subdomains: "abc",
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      }).addTo(map);
    }
    layer = L.layerGroup().addTo(map);
    if ("ResizeObserver" in window) new ResizeObserver(function () { map.invalidateSize(); }).observe($("#map"));
    window.addEventListener("resize", function () { map.invalidateSize(); });
  }

  function styleFor(e, on) {
    var c = CAT_BY_KEY[e.cat].color;
    return { radius: on ? 11 : 7, color: on ? "#111" : "#fff", weight: on ? 3 : 1.5, fillColor: c, fillOpacity: on ? 1 : .85 };
  }

  function renderMarkers() {
    if (!map) return;
    layer.clearLayers();
    markers = {};
    state.filtered.forEach(function (e) {
      var m = L.circleMarker([e.lat, e.lon], styleFor(e, e.id === state.selected));
      m.on("click", function () { select(e.id, { from: "map" }); });
      m.bindPopup(function () {
        return '<div class="popup"><h3>' + esc(e.title) + "</h3><p>" + esc(whenText(e, nowWall())) + "<br>" +
          esc(e.venue || e.area.label) + '</p><button type="button" data-open="' + esc(e.id) + '">Voir le détail</button></div>';
      }, { maxWidth: 260 });
      m.addTo(layer);
      markers[e.id] = m;
    });
    if (state.selected && markers[state.selected]) markers[state.selected].bringToFront();
  }

  function setOriginMarker() {
    if (!map) return;
    if (originMarker) { map.removeLayer(originMarker); originMarker = null; }
    var icon = L.divIcon({ className: "", html: '<div class="me-marker"></div>', iconSize: [16, 16], iconAnchor: [8, 8] });
    originMarker = L.marker([state.origin.lat, state.origin.lon], { icon: icon, interactive: false, keyboard: false, zIndexOffset: 1000 })
      .addTo(map);
  }

  function highlight(id, on) {
    var m = markers[id], e = m && state.filtered.find(function (x) { return x.id === id; });
    if (!m || !e) return;
    m.setStyle(styleFor(e, on || id === state.selected));
    if (on) m.bringToFront();
  }

  function markCard(id, scroll) {
    document.querySelectorAll(".card.selected").forEach(function (el) { el.classList.remove("selected"); });
    var el = document.querySelector('.card[data-id="' + CSS.escape(id) + '"]');
    if (!el) return;
    el.classList.add("selected");
    if (scroll) el.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function select(id, opts) {
    var prev = state.selected;
    state.selected = id;
    if (prev && prev !== id) highlight(prev, false);
    highlight(id, true);
    if (opts && opts.from === "map") {
      var idx = state.filtered.findIndex(function (x) { return x.id === id; });
      if (idx >= state.shown) { state.shown = Math.ceil((idx + 1) / PAGE) * PAGE; renderList(); }
      markCard(id, true);
    } else {
      markCard(id, false);
    }
  }

  function showOnMap(id) {
    var e = state.events.find(function (x) { return x.id === id; });
    if (!e) return;
    setView("map");
    closeDetail();
    // L'événement peut être masqué par les filtres : on l'affiche quand même.
    if (!markers[id]) {
      state.f = JSON.parse(DEFAULT_F);
      state.f.sort = $("#f-sort").value;
      applyFilters();
    }
    select(id, { from: "map" });
    setTimeout(function () {
      map.invalidateSize();
      map.setView([e.lat, e.lon], SNAP ? 14 : 16);
      if (markers[id]) markers[id].openPopup();
    }, 60);
  }

  // ---------- Fiche détail ----------
  var ALLOWED = { P: 1, BR: 1, STRONG: 1, B: 1, EM: 1, I: 1, U: 1, UL: 1, OL: 1, LI: 1, A: 1, H2: 1, H3: 1, H4: 1, H5: 1,
    BLOCKQUOTE: 1, SPAN: 1, DIV: 1, IMG: 1, FIGURE: 1, FIGCAPTION: 1, SMALL: 1, SUP: 1, SUB: 1 };
  function sanitize(html) {
    html = String(html || "");
    // Texte collé avec de simples retours à la ligne : on les conserve.
    if (!/<(p|br|div|li|h\d)\b/i.test(html)) html = html.replace(/\r?\n/g, "<br>");
    var doc = new DOMParser().parseFromString(html, "text/html");
    (function walk(node) {
      Array.prototype.slice.call(node.childNodes).forEach(function (n) {
        if (n.nodeType === 3) return;
        if (n.nodeType !== 1 || !ALLOWED[n.tagName]) {
          if (n.nodeType === 1 && !/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|FORM)$/.test(n.tagName)) {
            walk(n);
            while (n.firstChild) n.parentNode.insertBefore(n.firstChild, n);
          }
          n.parentNode.removeChild(n);
          return;
        }
        var keep = {};
        if (n.tagName === "A" && /^(https?:|mailto:)/i.test(n.getAttribute("href") || "")) keep.href = n.getAttribute("href");
        if (n.tagName === "IMG") {
          if (SNAP || !/^https:\/\//i.test(n.getAttribute("src") || "")) { n.parentNode.removeChild(n); return; }
          keep.src = n.getAttribute("src"); keep.alt = n.getAttribute("alt") || ""; keep.loading = "lazy";
        }
        Array.prototype.slice.call(n.attributes).forEach(function (a) { n.removeAttribute(a.name); });
        Object.keys(keep).forEach(function (k) { n.setAttribute(k, keep[k]); });
        if (n.tagName === "A") { n.setAttribute("target", "_blank"); n.setAttribute("rel", "noopener"); }
        walk(n);
      });
    })(doc.body);
    return doc.body.innerHTML;
  }

  function sessionsHtml(e, now) {
    var up = e.sessions.filter(function (s) { return s.end > now; });
    if (up.length < 2 || isLong(e)) return "";
    var items = up.slice(0, 12).map(function (s) {
      var d = fmtLong.format(s.start), a = hm(s.start), b = hm(s.end);
      var sameDay = dayStart(s.start) === dayStart(s.end);
      var t = a ? (a + (b && sameDay && s.end > s.start ? " – " + b : "")) : "";
      return "<li>" + esc(d.charAt(0).toUpperCase() + d.slice(1)) + (t ? " · " + esc(t) : "") + "</li>";
    }).join("");
    var more = up.length > 12 ? "<li>… et " + (up.length - 12) + " autres dates</li>" : "";
    return '<ul class="sessions">' + items + more + "</ul>";
  }

  function detailHtml(e) {
    var now = nowWall(), c = CAT_BY_KEY[e.cat];
    var full = e.sessions[e.sessions.length - 1];
    var first = e.sessions[0];
    var multiYear = yearOf(first.start) !== yearOf(full.end);
    var range = e.sessions.length > 1 || full.end - first.start > DAY
      ? "Du " + dateShort(first.start, now, multiYear) + " au " + dateShort(full.end, now, true)
      : (function () { var d = fmtLong.format(first.start); return d.charAt(0).toUpperCase() + d.slice(1); })();
    var addr = [e.street, [e.zip, e.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
    var dir = "https://www.google.com/maps/dir/?api=1&destination=" + e.lat + "," + e.lon;
    var price = e.free ? (e.priceCond ? "Gratuit sous condition" : "Gratuit") : "Payant";
    var hero = e.image
      ? '<div class="d-hero" style="background-image:url(&quot;' + esc(e.image) + '&quot;)" role="img" aria-label="' + esc(e.imageAlt || e.title) + '"></div>'
      : '<div class="d-hero none" style="--c:' + c.color + '"></div>';
    return hero + '<div class="d-content">' +
      '<div class="meta-top" style="--c:' + c.color + '"><span class="badge cat">' + esc(c.label) + "</span>" +
      (e.demo ? '<span class="badge demo">Démo</span>' : "") +
      e.tags.slice(0, 4).map(function (t) { return '<span class="badge paid">' + esc(t) + "</span>"; }).join("") + "</div>" +
      '<h2 id="d-title">' + esc(e.title) + "</h2>" +
      (e.lead ? '<p class="d-lead">' + esc(e.lead) + "</p>" : "") +
      '<dl class="facts">' +
      '<div><dt aria-label="Dates">📅</dt><dd>' + esc(range) + (e.dateText ? "<small>" + esc(e.dateText) + "</small>" : "") + sessionsHtml(e, now) + "</dd></div>" +
      '<div><dt aria-label="Lieu">📍</dt><dd><strong>' + esc(e.venue || e.area.label) + "</strong>" + (addr ? "<small>" + esc(addr) + "</small>" : "") +
      "<small>À " + fmtKm(km(state.origin, e)) + " de " + esc(state.origin.label) + "</small></dd></div>" +
      '<div><dt aria-label="Prix">💶</dt><dd>' + esc(price) + (e.priceDetail ? "<small>" + esc(e.priceDetail) + "</small>" : "") + "</dd></div>" +
      "</dl>" +
      '<div class="actions">' +
      (e.ticket ? '<a class="btn primary" href="' + esc(e.ticket) + '" target="_blank" rel="noopener">' + esc(e.ticketText || "Réserver / infos") + "</a>" : "") +
      '<button type="button" class="btn" data-showmap="' + esc(e.id) + '">Voir sur la carte</button>' +
      '<a class="btn" href="' + esc(dir) + '" target="_blank" rel="noopener">Itinéraire</a>' +
      (e.url ? '<a class="btn" href="' + esc(e.url) + '" target="_blank" rel="noopener">Sur paris.fr</a>' : "") +
      "</div>" +
      '<div class="desc" id="d-desc">' + (e.descLoaded ? sanitize(e.descHtml) : '<p class="muted">Chargement de la description…</p>') + "</div>" +
      (e.demo ? '<p class="notice">Événement de démonstration : le lieu existe, mais l\'événement est fictif.</p>' : "") +
      "</div>";
  }

  var lastFocus = null;
  function openDetail(id, push) {
    var e = state.events.find(function (x) { return x.id === id; });
    if (!e) return;
    var dlg = $("#detail");
    lastFocus = document.activeElement;
    $("#d-body").innerHTML = detailHtml(e);
    if (!dlg.open) dlg.showModal();
    dlg.scrollTop = 0;
    select(id);
    if (!e.descLoaded) loadDescription(e);
    if (push !== false && location.hash !== "#e-" + id && /^[\w-]+$/.test(id)) location.hash = "e-" + id;
  }
  var shardCache = {};
  function loadDescription(e) {
    if (!/^[\w-]+$/.test(e.id)) return;
    var p;
    if (SNAP) {
      var n = (parseInt(e.id, 10) || 0) % SNAP.shards;
      p = shardCache[n] || (shardCache[n] = fetch(SNAP.desc + n + ".json").then(function (r) {
        if (!r.ok) { delete shardCache[n]; throw new Error("HTTP " + r.status); }
        return r.json();
      }));
      p = p.then(function (all) { return { results: [{ description: all[e.id] || "" }] }; });
    } else {
      var q = new URLSearchParams({ select: "description", where: 'id = "' + e.id + '"', limit: "1" });
      p = fetch(API.replace(/exports\/json$/, "records") + "?" + q).then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      });
    }
    p.then(function (j) {
      e.descHtml = (j.results && j.results[0] && j.results[0].description) || "";
      e.descLoaded = true;
    }).catch(function () {
      e.descHtml = e.url ? '<p>Description indisponible. <a href="' + esc(e.url) + '">Voir la fiche sur paris.fr</a>.</p>' : "";
    }).then(function () {
      var box = document.getElementById("d-desc");
      if (box && $("#detail").open && state.selected === e.id) box.innerHTML = sanitize(e.descHtml);
    });
  }
  function closeDetail() {
    var dlg = $("#detail");
    if (dlg.open) dlg.close();
  }
  function openFromHash() {
    var m = /^#e-([\w-]+)$/.exec(location.hash);
    if (m) openDetail(m[1], false); else closeDetail();
  }

  // ---------- Position ----------
  function buildOriginSelect() {
    var sel = $("#origin"), html = "";
    if (state.me) html += '<option value="me">📍 Ma position</option>';
    html += '<option value="centre">' + esc(CENTER.label) + "</option>";
    html += '<optgroup label="Paris">' + ARR.map(function (a) { return '<option value="' + a.key + '">Paris ' + a.label + "</option>"; }).join("") + "</optgroup>";
    html += '<optgroup label="Petite couronne">' + TOWNS.map(function (t) { return '<option value="' + t.key + '">' + esc(t.label) + "</option>"; }).join("") + "</optgroup>";
    sel.innerHTML = html;
    sel.value = state.origin.key;
  }
  function originFromKey(k) {
    if (k === "me" && state.me) return state.me;
    var a = ARR.find(function (x) { return x.key === k; });
    if (a) return { key: a.key, label: "Paris " + a.label, lat: a.lat, lon: a.lon };
    var t = TOWNS.find(function (x) { return x.key === k; });
    if (t) return { key: t.key, label: t.label, lat: t.lat, lon: t.lon };
    return CENTER;
  }
  function setOrigin(o, pan) {
    state.origin = o;
    if (o.key !== "me") store("sap:origin", o.key); else store("sap:origin", "me");
    buildOriginSelect();
    setOriginMarker();
    if (pan && map) map.setView([o.lat, o.lon], Math.max(map.getZoom(), SNAP ? 12 : 13));
    if (state.events.length) applyFilters();
  }
  function locate(auto) {
    if (!navigator.geolocation) { if (!auto) showNotice("La géolocalisation n'est pas disponible sur cet appareil. Choisissez un quartier dans « Autour de »."); return; }
    var btn = $("#locate");
    btn.classList.add("busy");
    navigator.geolocation.getCurrentPosition(function (pos) {
      btn.classList.remove("busy");
      var me = { key: "me", label: "votre position", lat: pos.coords.latitude, lon: pos.coords.longitude };
      if (km(me, CENTER) > 30) {
        showNotice("Vous semblez être loin de Paris. Les distances sont calculées depuis " + esc(state.origin.label) + " ; choisissez un quartier dans « Autour de ».");
        return;
      }
      state.me = me;
      showNotice("");
      setOrigin(me, true);
    }, function () {
      btn.classList.remove("busy");
      if (!auto || load("sap:origin") == null) showNotice("Position non disponible. Choisissez un arrondissement ou une commune dans « Autour de » pour calculer les distances.");
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 });
  }

  // ---------- Interface ----------
  function showNotice(html) {
    var n = $("#notice");
    if (!html) { if (!n.dataset.sticky) n.hidden = true; return; }
    n.innerHTML = html; n.hidden = false;
  }

  function buildCats() {
    $("#cats").innerHTML = CATS.map(function (c) {
      return '<button type="button" class="chip" data-cat="' + c.key + '" style="--c:' + c.color + '" aria-pressed="false"><span class="dot"></span>' + esc(c.label) + "</button>";
    }).join("");
  }
  function buildAreaSelect() {
    var present = {};
    state.events.forEach(function (e) { present[e.area.key] = (present[e.area.key] || 0) + 1; });
    var html = '<option value="all">Paris et alentours</option><option value="paris">Tout Paris</option>';
    html += '<optgroup label="Arrondissements">' + ARR.map(function (a) {
      return '<option value="' + a.key + '">Paris ' + a.label + "</option>";
    }).join("") + "</optgroup>";
    html += '<optgroup label="Petite couronne"><option value="pc">Toute la petite couronne</option>' +
      Object.keys(DEPS).map(function (d) { return '<option value="dep' + d + '">' + DEPS[d] + " (" + d + ")</option>"; }).join("") +
      TOWNS.filter(function (t) { return present[t.key]; }).map(function (t) { return '<option value="' + t.key + '">' + esc(t.label) + "</option>"; }).join("") +
      "</optgroup>";
    var sel = $("#f-area");
    sel.innerHTML = html;
    if (!sel.querySelector('option[value="' + CSS.escape(state.f.area) + '"]')) state.f.area = "all";
    sel.value = state.f.area;
  }
  function syncFilterUi() {
    var f = state.f;
    document.querySelectorAll(".chip").forEach(function (b) { b.setAttribute("aria-pressed", String(f.cats.indexOf(b.dataset.cat) >= 0)); });
    $("#f-date").value = f.date; $("#f-area").value = f.area; $("#f-price").value = f.price; $("#f-sort").value = f.sort;
    $("#reset").hidden = JSON.stringify(f) === DEFAULT_F;
  }
  function setView(v) {
    $(".layout").dataset.view = v;
    document.querySelectorAll(".tab").forEach(function (t) {
      var on = t.dataset.view === v;
      t.classList.toggle("active", on); t.setAttribute("aria-pressed", String(on));
    });
    if (v === "map" && map) setTimeout(function () { map.invalidateSize(); }, 30);
  }

  function bind() {
    $("#cats").addEventListener("click", function (ev) {
      var b = ev.target.closest(".chip"); if (!b) return;
      var k = b.dataset.cat, i = state.f.cats.indexOf(k);
      if (i >= 0) state.f.cats.splice(i, 1); else state.f.cats.push(k);
      applyFilters();
    });
    [["#f-date", "date"], ["#f-area", "area"], ["#f-price", "price"], ["#f-sort", "sort"]].forEach(function (p) {
      $(p[0]).addEventListener("change", function (ev) { state.f[p[1]] = ev.target.value; applyFilters(); });
    });
    function reset() { state.f = JSON.parse(DEFAULT_F); applyFilters(); }
    $("#reset").addEventListener("click", reset);
    $("#more").addEventListener("click", function () { state.shown += PAGE; renderList(); });

    var list = $("#list");
    list.addEventListener("click", function (ev) {
      if (ev.target.closest("[data-reset]")) return reset();
      var c = ev.target.closest(".card"); if (c) openDetail(c.dataset.id);
    });
    list.addEventListener("keydown", function (ev) {
      var c = ev.target.closest(".card");
      if (c && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); openDetail(c.dataset.id); }
    });
    list.addEventListener("mouseover", function (ev) {
      var c = ev.target.closest(".card"); if (c) highlight(c.dataset.id, true);
    });
    list.addEventListener("mouseout", function (ev) {
      var c = ev.target.closest(".card");
      if (c && !c.contains(ev.relatedTarget)) highlight(c.dataset.id, false);
    });
    list.addEventListener("focusin", function (ev) { var c = ev.target.closest(".card"); if (c) highlight(c.dataset.id, true); });
    list.addEventListener("focusout", function (ev) { var c = ev.target.closest(".card"); if (c) highlight(c.dataset.id, false); });

    document.addEventListener("click", function (ev) {
      var o = ev.target.closest("[data-open]"); if (o) openDetail(o.dataset.open);
      var s = ev.target.closest("[data-showmap]"); if (s) showOnMap(s.dataset.showmap);
    });
    $("#d-close").addEventListener("click", closeDetail);
    var dlg = $("#detail");
    dlg.addEventListener("click", function (ev) { if (ev.target === dlg) closeDetail(); });
    dlg.addEventListener("close", function () {
      if (/^#e-/.test(location.hash)) {
        try { history.replaceState(null, "", location.pathname + location.search); } catch (err) { location.hash = ""; }
      }
      if (lastFocus && document.body.contains(lastFocus)) lastFocus.focus();
    });
    window.addEventListener("hashchange", openFromHash);

    document.querySelectorAll(".tab").forEach(function (t) { t.addEventListener("click", function () { setView(t.dataset.view); }); });
    $("#origin").addEventListener("change", function (ev) { setOrigin(originFromKey(ev.target.value), true); });
    $("#locate").addEventListener("click", function () { locate(false); });
    $("#source").addEventListener("change", function (ev) {
      state.source = ev.target.value; store("sap:source", state.source);
      loadData();
    });
  }

  // ---------- Démarrage ----------
  function start() {
    var f = load("sap:filters");
    if (f && typeof f === "object") {
      state.f = Object.assign(JSON.parse(DEFAULT_F), f);
      if (!Array.isArray(state.f.cats)) state.f.cats = [];
    }
    state.source = load("sap:source") === "demo" ? "demo" : "live";
    $("#source").value = state.source;
    var savedOrigin = load("sap:origin");
    if (savedOrigin && savedOrigin !== "me") state.origin = originFromKey(savedOrigin);
    if (SNAP) {
      if (savedOrigin == null) showNotice("Choisissez un arrondissement ou une commune dans « Autour de » pour voir les distances depuis chez vous.");
      $("#source").options[0].textContent = "Que faire à Paris ? (instantané du " + SNAP.date + ")";
    }

    buildCats();
    buildOriginSelect();
    bind();
    try { initMap(); setOriginMarker(); } catch (e) { console.warn("Carte indisponible :", e); }
    loadData();
    if (CONFIG.noGeo) $("#locate").hidden = true;
    else if (savedOrigin == null || savedOrigin === "me") locate(true);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
