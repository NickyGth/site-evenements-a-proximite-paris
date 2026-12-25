/* Sortir à Paris / Sortir en Normandie : événements à proximité. */
(function () {
  "use strict";

  // ---------- Configuration ----------
  var DAYS_AHEAD = 40;
  var PAGE = 40;
  var CACHE_MIN = 30;
  var DAY = 86400000;
  // Mode « instantané » (page claude.ai) : données, contours et descriptions fournis comme fichiers du site,
  // sans appel aux API, sans tuiles ni photos distantes, sans géolocalisation.
  var CONFIG = window.SAP_CONFIG || {};
  var SNAP = CONFIG.snapshot || null;
  var P = window.PLACES;

  var CATS = [
    { key: "music", label: "Concerts", color: "#e63946", re: /concert|musique|jazz|rock|[ée]lectro|chanson|op[ée]ra|classique|\brap\b|gospel|chorale|orchestre|r[ée]cital|\bdj\b|\bpop\b/ },
    { key: "expo", label: "Expositions", color: "#6a4c93", re: /expo|\barts?\b|art contemporain|photo|design|street|peinture|sculpture|mus[ée]e/ },
    { key: "show", label: "Spectacles", color: "#f4a261", re: /th[ée][âa]tre|spectacle|danse|humour|cirque|stand.?up|marionnette|magie|com[ée]die/ },
    { key: "cinema", label: "Cinéma", color: "#264653", re: /cin[ée]|[ée]crans?\b|projection|film|court.?m[ée]trage|caf[ée] des images/ },
    { key: "kids", label: "Enfants", color: "#2a9d8f", re: /enfant|famille|jeune public|b[ée]b[ée]|kids/ },
    { key: "sport", label: "Sport", color: "#457b9d", re: /sport|course|yoga|bien.?[êe]tre|basket|foot|v[ée]lo|natation|escalade|randonn|pilates/ },
    { key: "talk", label: "Conférences", color: "#8d6e63", re: /conf[ée]rence|rencontre|lecture|d[ée]bat|litt[ée]rature|livre|conte|histoire|science/ },
    { key: "outing", label: "Balades", color: "#43aa8b", re: /balade|visite|nature|patrimoine|jardin|promenade|parc/ },
    { key: "workshop", label: "Ateliers", color: "#d4a017", re: /atelier|stage|cours|initiation|loisirs cr[ée]atifs/ },
    { key: "other", label: "Autres", color: "#7a8494", re: /.^/ }
  ];
  var CAT_BY_KEY = {};
  CATS.forEach(function (c) { CAT_BY_KEY[c.key] = c; });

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
  function parseJsonField(v) {
    if (v == null || v === "") return null;
    if (typeof v !== "string") return v;
    try { return JSON.parse(v); } catch (e) { return null; }
  }
  // « PONT L EVEQUE » → « Pont L Eveque » (les villes arrivent parfois en capitales)
  function cityCase(s) {
    s = String(s || "").trim();
    if (s !== s.toUpperCase()) return s;
    return s.toLowerCase().replace(/(^|[\s'-])(\S)/g, function (m, a, b) { return a + b.toUpperCase(); });
  }

  // Les heures sont manipulées en « heure murale de Paris », encodées comme de l'UTC.
  // Paris Data indique souvent +02:00 même en hiver : l'heure affichée fait foi.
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
  function categoryOf(tags, title) {
    var list = (Array.isArray(tags) ? tags : String(tags || "").split(/[;,]/))
      .map(function (t) { return String(t).trim().toLowerCase(); }).filter(Boolean);
    for (var i = 0; i < list.length; i++) {
      for (var j = 0; j < CATS.length - 1; j++) if (CATS[j].re.test(list[i])) return CATS[j].key;
    }
    var t = String(title || "").toLowerCase();
    for (var k = 0; k < CATS.length - 1; k++) if (CATS[k].re.test(t)) return CATS[k].key;
    return "other";
  }
  function fetchJson(url, ms) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, ms || 25000);
    return fetch(url, { signal: ctrl.signal }).then(function (res) {
      clearTimeout(timer);
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    });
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
  function cached(key, fn) {
    var c = null;
    try { c = JSON.parse(sessionStorage.getItem(key)); } catch (e) { /* rien */ }
    if (c && Date.now() - c.t < CACHE_MIN * 60000) return Promise.resolve(c.data);
    return fn().then(function (data) {
      try { sessionStorage.setItem(key, JSON.stringify({ t: Date.now(), data: data })); } catch (e) { /* trop gros */ }
      return data;
    });
  }

  // ======================================================================
  // Régions
  // ======================================================================

  // ---------- Paris : « Que faire à Paris ? » (Paris Data) ----------
  var PARIS_API = "https://opendata.paris.fr/api/explore/v2.1/catalog/datasets/que-faire-a-paris-/";
  var PARIS_FIELDS = ["id", "url", "title", "lead_text", "date_start", "date_end", "occurrences",
    "date_description", "cover_url", "cover_alt", "address_name", "address_street", "address_zipcode",
    "address_city", "lat_lon", "price_type", "price_detail", "access_link", "access_link_text", "qfap_tags"];
  var ARR = P.arrondissements, TOWNS = P.towns;
  var TOWN_BY_SLUG = {};
  TOWNS.forEach(function (t) { TOWN_BY_SLUG[t.key] = t; });
  var DEPS = { "92": "Hauts-de-Seine", "93": "Seine-Saint-Denis", "94": "Val-de-Marne" };

  function parisArea(zip, city) {
    zip = String(zip || "").trim();
    if (/^75/.test(zip)) {
      var n = zip === "75116" ? 16 : parseInt(zip.slice(3), 10);
      if (n >= 1 && n <= 20) return { dep: "75", key: ARR[n - 1].key, label: "Paris " + ARR[n - 1].label };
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
  function parisSessions(occ, start, end) {
    var out = [];
    String(occ || "").split(";").forEach(function (part) {
      var ab = part.split("_"), a = parseWall(ab[0]);
      if (a == null) return;
      var b = parseWall(ab[1]);
      out.push({ start: a, end: b != null && b >= a ? b : a + 2 * 3600000 });
    });
    if (!out.length) {
      var s = parseWall(start), e = parseWall(end);
      if (s != null) out.push({ start: s, end: e != null && e >= s ? e : s + 2 * 3600000 });
    }
    return out.sort(function (x, y) { return x.start - y.start; });
  }
  function parisNormalize(r) {
    var ll = r.lat_lon;
    var lat = ll && (ll.lat != null ? ll.lat : ll[0]), lon = ll && (ll.lon != null ? ll.lon : ll[1]);
    if (lat == null || lon == null) return null;
    var area = parisArea(r.address_zipcode, r.address_city);
    if (!area) return null;
    var sessions = parisSessions(r.occurrences, r.date_start, r.date_end);
    if (!sessions.length) return null;
    var pt = String(r.price_type || "").toLowerCase(), free = pt.indexOf("gratuit") === 0;
    return {
      id: String(r.id), rawId: String(r.id),
      title: stripHtml(r.title) || "Sans titre",
      lead: stripHtml(r.lead_text),
      descHtml: r.description || "", descLoaded: !!r.description || !!r.demo,
      sessions: sessions,
      dateText: brText(r.date_description),
      venue: stripHtml(r.address_name), street: stripHtml(r.address_street),
      zip: r.address_zipcode || "", city: r.address_city || "",
      area: area, lat: +lat, lon: +lon,
      free: free, paid: !free, priceCond: pt.indexOf("condition") >= 0,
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
  function parisFetch() {
    var deps = ["75", "92", "93", "94"].map(function (d) { return 'startswith(address_zipcode, "' + d + '")'; }).join(" OR ");
    var q = new URLSearchParams({
      select: PARIS_FIELDS.join(","), order_by: "date_start", limit: "3000", timezone: "Europe/Paris",
      where: "date_end >= now() AND date_start <= now(days=" + DAYS_AHEAD + ") AND lat_lon IS NOT NULL AND (" + deps + ")"
    });
    return cached("sap:cache:v2", function () {
      return fetchJson(PARIS_API + "exports/json?" + q, 25000).then(function (d) {
        if (!Array.isArray(d)) throw new Error("Réponse inattendue");
        return d;
      });
    });
  }
  function parisDescription(id) {
    var q = new URLSearchParams({ select: "description", where: 'id = "' + id + '"', limit: "1" });
    return fetchJson(PARIS_API + "records?" + q).then(function (j) { return (j.results[0] || {}).description || ""; });
  }

  // ---------- Normandie : événements publics OpenAgenda (Opendatasoft) ----------
  var OA_API = "https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets/evenements-publics-openagenda/";
  var OA_FIELDS = ["uid", "title_fr", "description_fr", "conditions_fr", "keywords_fr", "image", "timings",
    "location_name", "location_address", "location_city", "location_postalcode", "location_coordinates",
    "canonicalurl", "registration", "links", "originagenda_title", "status", "attendancemode"];
  var LIVAROT = P.normandie[0];
  var RADIUS_KM = 50;

  function oaWhere() {
    return "within_distance(location_coordinates, geom'POINT(" + LIVAROT.lon + " " + LIVAROT.lat + ")', " + RADIUS_KM + "km)" +
      " AND lastdate_end >= now() AND firstdate_begin <= now(days=" + DAYS_AHEAD + ")";
  }
  function oaNormalize(r) {
    var ll = r.location_coordinates;
    if (!ll || ll.lat == null || ll.lon == null) return null;
    var status = parseJsonField(r.status), mode = parseJsonField(r.attendancemode);
    if (status && status.id === 6) return null; // annulé
    if (mode && mode.id === 2) return null; // en ligne uniquement
    // Les horaires OpenAgenda portent le bon décalage : l'heure écrite est l'heure locale.
    var timings = parseJsonField(r.timings) || [];
    var sessions = timings.map(function (t) {
      var a = parseWall(t.begin), b = parseWall(t.end);
      return a == null ? null : { start: a, end: b != null && b >= a ? b : a + 2 * 3600000 };
    }).filter(Boolean).sort(function (x, y) { return x.start - y.start; });
    if (!sessions.length) return null;
    var kw = parseJsonField(r.keywords_fr) || [];
    if (!Array.isArray(kw)) kw = String(kw).split(/[;,]/);
    var cond = brText(r.conditions_fr);
    var free = /gratuit|entr[ée]e libre|acc[èe]s libre|libre et gratuit|sans frais/i.test(cond);
    var paid = !free && /€|\beuros?\b|tarif|payant|prix/i.test(cond);
    var reg = (parseJsonField(r.registration) || []).filter(function (x) { return x && x.type === "link" && /^https?:\/\//.test(x.value || ""); });
    var links = (parseJsonField(r.links) || []).filter(function (x) { return x && /^https?:\/\//.test(x.link || ""); });
    var city = cityCase(r.location_city);
    var street = String(r.location_address || "").replace(/,\s*France$/i, "").replace(/^\s*,\s*/, "");
    var uid = String(r.uid);
    return {
      id: "no-" + uid, rawId: uid,
      title: stripHtml(r.title_fr) || "Sans titre",
      lead: stripHtml(r.description_fr),
      descHtml: r.longdescription_fr || "", descLoaded: !!r.longdescription_fr,
      sessions: sessions, dateText: "",
      venue: stripHtml(r.location_name), street: street, zip: "", city: "",
      area: { dep: String(r.location_postalcode || "").slice(0, 2), key: slug(city), label: city },
      lat: +ll.lat, lon: +ll.lon,
      free: free, paid: paid, priceCond: false, priceDetail: cond,
      full: !!(status && status.id === 5),
      cat: categoryOf(kw.concat([r.originagenda_title || ""]), r.title_fr),
      tags: kw.slice(0, 4).map(function (s) { return String(s).trim(); }).filter(Boolean),
      image: !SNAP && /^https:\/\//.test(r.image || "") ? r.image : "", imageAlt: "",
      url: /^https:\/\//.test(r.canonicalurl || "") ? r.canonicalurl : "",
      ticket: reg.length ? reg[0].value : (links.length ? links[0].link : ""),
      ticketText: reg.length ? "Réserver" : "Site de l'événement",
      demo: false
    };
  }
  function oaFetch() {
    function page(offset) {
      var q = new URLSearchParams({ select: OA_FIELDS.join(","), where: oaWhere(), limit: "100", offset: String(offset), order_by: "uid" });
      return fetchJson(OA_API + "records?" + q, 30000);
    }
    return cached("sap:cache:oa:v1", function () {
      return page(0).then(function (first) {
        var total = Math.min(first.total_count, 2000), reqs = [];
        for (var o = 100; o < total; o += 100) reqs.push(page(o));
        return Promise.all(reqs).then(function (rest) {
          return rest.reduce(function (all, p) { return all.concat(p.results); }, first.results);
        });
      });
    });
  }
  function oaDescription(uid) {
    var q = new URLSearchParams({ select: "longdescription_fr", where: 'uid = "' + uid + '"', limit: "1" });
    return fetchJson(OA_API + "records?" + q).then(function (j) { return (j.results[0] || {}).longdescription_fr || ""; });
  }

  var REGIONS = {
    paris: {
      key: "paris", title: "Sortir à Paris", tagline: "Ce qui se passe près de vous",
      center: { key: "centre", label: "Paris centre (Châtelet)", lat: 48.8589, lon: 2.3470 },
      zoom: SNAP ? 12 : 13, nearKm: 30, sortDefault: "date",
      origins: [
        { group: "Paris", items: ARR.map(function (a) { return { key: a.key, label: "Paris " + a.label, lat: a.lat, lon: a.lon }; }) },
        { group: "Petite couronne", items: TOWNS }
      ],
      sourceLabel: "Que faire à Paris ? (Paris Data)",
      credits: 'Données : <a href="https://opendata.paris.fr/explore/dataset/que-faire-a-paris-/" target="_blank" rel="noopener">Que faire à Paris ?</a>, Ville de Paris, licence ODbL.',
      geoCredits: "Contours : Ville de Paris ; IGN Admin Express (Licence ouverte).",
      urlLabel: "Sur paris.fr", hasDemo: true,
      fetch: parisFetch, normalize: parisNormalize, description: parisDescription,
      unavailable: "Les données en direct de Paris Data sont indisponibles pour le moment."
    },
    normandie: {
      key: "normandie", title: "Sortir en Normandie", tagline: "À moins de 50 km de Livarot",
      center: { key: LIVAROT.key, label: LIVAROT.label, lat: LIVAROT.lat, lon: LIVAROT.lon },
      zoom: SNAP ? 10 : 10, nearKm: 70, radiusKm: RADIUS_KM, sortDefault: "date",
      origins: [{ group: "Pays d'Auge et alentours", items: P.normandie }],
      sourceLabel: "OpenAgenda (événements publics)",
      credits: 'Données : <a href="https://public.opendatasoft.com/explore/dataset/evenements-publics-openagenda/" target="_blank" rel="noopener">événements publics OpenAgenda</a>, via Opendatasoft. Seuls les événements publiés sur OpenAgenda apparaissent.',
      geoCredits: "Contours : IGN Admin Express (Licence ouverte).",
      urlLabel: "Sur OpenAgenda", hasDemo: false,
      fetch: oaFetch, normalize: oaNormalize, description: oaDescription,
      unavailable: "Les événements OpenAgenda sont indisponibles pour le moment."
    }
  };

  // ---------- État ----------
  var DEFAULT_F = { cats: [], date: "all", area: "all", price: "all", sort: "date" };
  var R = REGIONS.paris;
  var state = {
    events: [], filtered: [], shown: PAGE, source: "live",
    origin: R.center, me: null, selected: null, placing: false,
    f: JSON.parse(JSON.stringify(DEFAULT_F))
  };
  var rowsCache = {};
  // Clés de stockage : celles de Paris restent celles d'origine.
  function K(name) { return R.key === "paris" ? "sap:" + name : "sap:" + name + ":" + R.key; }

  // ======================================================================
  // Filtres
  // ======================================================================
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
    var ring = /^r(\d+)$/.exec(v);
    if (ring) return e.dist <= +ring[1];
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
  function lastEnd(e) { return e.sessions[e.sessions.length - 1].end; }

  function applyFilters() {
    var f = state.f, now = nowWall(), win = windowFor(f.date, now);
    var cats = f.cats.length ? f.cats : null;
    var out = [];
    state.events.forEach(function (e) {
      if (cats && cats.indexOf(e.cat) < 0) return;
      if (f.price === "free" && !e.free) return;
      if (f.price === "paid" && !e.paid) return;
      e.dist = km(state.origin, e);
      if (!areaMatch(e, f.area)) return;
      var lo = Math.max(win[0], now), upcoming = 0, next = null;
      for (var i = 0; i < e.sessions.length; i++) {
        var s = e.sessions[i];
        if (s.end > lo && s.start < win[1]) { upcoming++; if (!next) next = s; }
      }
      if (!next) return;
      e.next = next;
      e.upcomingCount = upcoming;
      e.long = isLong(e);
      e.ongoing = e.long && e.sessions[0].start <= now;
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
    store(K("filters"), f);
    syncFilterUi();
    renderList();
    renderMarkers();
  }

  // ======================================================================
  // Liste
  // ======================================================================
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
  function priceBadge(e) {
    if (e.free) return '<span class="badge free">' + (e.priceCond ? "Gratuit sous condition" : "Gratuit") + "</span>";
    if (e.paid) return '<span class="badge paid">Payant</span>';
    return "";
  }
  function distText(e) {
    return state.origin.key === "me" ? fmtKm(e.dist) + " de vous" : fmtKm(e.dist);
  }
  // Lieu · ville, sans répéter la ville quand le nom du lieu la contient déjà.
  function placeText(e) {
    var v = e.venue, a = e.area.label;
    if (v && a && slug(v).indexOf(slug(a)) >= 0) return v;
    return [v, a].filter(Boolean).join(" · ");
  }
  function cardHtml(e, now) {
    var c = CAT_BY_KEY[e.cat];
    var thumb = e.image
      ? '<div class="thumb" style="background-image:url(&quot;' + esc(e.image) + '&quot;)" role="img" aria-label="' + esc(e.imageAlt || e.title) + '"></div>'
      : '<div class="thumb none" aria-hidden="true"></div>';
    return '<li class="card" tabindex="0" data-id="' + esc(e.id) + '" style="--c:' + c.color + '">' + thumb +
      '<div class="body"><div class="meta-top"><span class="badge cat">' + esc(c.label) + "</span>" + priceBadge(e) +
      (e.full ? '<span class="badge full">Complet</span>' : "") +
      (e.demo ? '<span class="badge demo">Démo</span>' : "") + "</div>" +
      "<h2>" + esc(e.title) + "</h2>" +
      '<div class="when">' + esc(whenText(e, now)) + "</div>" +
      '<div class="place"><span>' + esc(placeText(e)) + '</span><span class="dist">' + esc(distText(e)) + "</span></div>" +
      "</div></li>";
  }
  function renderList() {
    var list = $("#list"), now = nowWall(), items = state.filtered.slice(0, state.shown);
    var n = state.filtered.length;
    $("#count").textContent = n + " événement" + (n > 1 ? "s" : "") + (state.events[0] && state.events[0].demo ? " · démo" : "");
    if (!n) {
      list.innerHTML = '<li class="empty">Aucun événement ne correspond à ces filtres.<br><button type="button" class="link-btn" data-reset>Réinitialiser les filtres</button></li>';
      $("#more").hidden = true;
      return;
    }
    var html = "", headed = false;
    items.forEach(function (e) {
      if (state.f.sort === "date" && e.ongoing && !headed) {
        headed = true;
        html += '<li class="section-head"><h3>Expositions et événements en cours</h3></li>';
      }
      html += cardHtml(e, now);
    });
    list.innerHTML = html;
    $("#more").hidden = state.shown >= n;
    $("#more").textContent = "Voir plus (" + (n - state.shown) + " restants)";
    if (state.selected) markCard(state.selected, false);
  }

  // ======================================================================
  // Carte
  // ======================================================================
  var map, layer, geoLayer = null, markers = {}, originMarker = null;
  function initMap() {
    map = L.map("map", { preferCanvas: true, zoomControl: true, minZoom: SNAP ? 8 : 0, maxZoom: SNAP ? 16 : 19 })
      .setView([state.origin.lat, state.origin.lon], R.zoom);
    if (SNAP) {
      $("#map").classList.add("no-tiles");
    } else {
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19, subdomains: "abc",
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      }).addTo(map);
    }
    layer = L.layerGroup().addTo(map);
    map.on("click", function (ev) { if (state.placing) finishPlacing(ev.latlng); });
    if ("ResizeObserver" in window) new ResizeObserver(function () { map.invalidateSize(); }).observe($("#map"));
    window.addEventListener("resize", function () { map.invalidateSize(); });
  }
  // Fond de la région : contours (mode instantané) et cercle des 50 km en Normandie.
  function setRegionLayers() {
    if (!map) return;
    if (geoLayer) { map.removeLayer(geoLayer); geoLayer = null; }
    var group = L.layerGroup().addTo(map);
    geoLayer = group;
    if (R.radiusKm) {
      L.circle([LIVAROT.lat, LIVAROT.lon], { radius: R.radiusKm * 1000, interactive: false, color: "#1d3557", weight: 1.5, dashArray: "6 6", fill: false }).addTo(group);
    }
    if (SNAP && SNAP[R.key] && SNAP[R.key].geo) {
      var key = R.key;
      fetch(SNAP[key].geo).then(function (r) { return r.json(); }).then(function (geo) {
        if (R.key !== key || geoLayer !== group) return;
        var g = L.geoJSON(geo, {
          interactive: false,
          style: function (f) {
            // Paris : arrondissements en blanc, petite couronne grisée. Normandie : toutes les communes à l'identique.
            var main = key === "paris" ? f.properties.p : 1;
            return { color: main ? "#b4bdcb" : "#c3cad6", weight: key === "paris" ? 1 : .6, fillColor: main ? "#ffffff" : "#eef1f5", fillOpacity: 1 };
          }
        }).addTo(group);
        g.bringToBack();
        geo.features.filter(function (f) { return f.properties.n; }).forEach(function (f) {
          L.marker([f.properties.y, f.properties.x], {
            interactive: false, keyboard: false,
            icon: L.divIcon({ className: "geo-label" + (f.properties.p ? " paris" : ""), html: esc(f.properties.n), iconSize: null })
          }).addTo(group);
        });
      }).catch(function (err) { console.warn("Contours indisponibles :", err); });
    }
    map.attributionControl.removeAttribution(REGIONS.paris.geoCredits).removeAttribution(REGIONS.normandie.geoCredits);
    if (SNAP) map.attributionControl.addAttribution(R.geoCredits);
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
      m.on("click", function (ev) {
        if (state.placing) { L.DomEvent.stop(ev); finishPlacing(ev.latlng); return; }
        select(e.id, { from: "map" });
      });
      m.bindPopup(function () {
        return '<div class="popup"><h3>' + esc(e.title) + "</h3><p>" + esc(whenText(e, nowWall())) + "<br>" +
          esc(e.venue || e.area.label) + " · " + esc(distText(e)) + '</p><button type="button" data-open="' + esc(e.id) + '">Voir le détail</button></div>';
      }, { maxWidth: 260 });
      m.addTo(layer);
      markers[e.id] = m;
    });
    if (state.selected && markers[state.selected]) markers[state.selected].bringToFront();
  }
  function setOriginMarker() {
    if (!map) return;
    if (originMarker) { map.removeLayer(originMarker); originMarker = null; }
    var isMe = state.origin.key === "me";
    var icon = L.divIcon({ className: "", html: '<div class="me-marker' + (isMe ? " me" : "") + '"></div>', iconSize: [16, 16], iconAnchor: [8, 8] });
    originMarker = L.marker([state.origin.lat, state.origin.lon], {
      icon: icon, interactive: isMe, draggable: isMe, keyboard: false, zIndexOffset: 1000,
      title: isMe ? "Votre position (déplaçable)" : ""
    }).addTo(map);
    if (isMe) originMarker.on("dragend", function () { var p = originMarker.getLatLng(); setMe(p.lat, p.lng, false); });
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
      var sort = state.f.sort;
      state.f = JSON.parse(JSON.stringify(DEFAULT_F));
      state.f.sort = sort;
      applyFilters();
    }
    select(id, { from: "map" });
    setTimeout(function () {
      map.invalidateSize();
      map.setView([e.lat, e.lon], SNAP ? 14 : 16);
      if (markers[id]) markers[id].openPopup();
    }, 60);
  }

  // ======================================================================
  // Fiche détail
  // ======================================================================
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
    var first = e.sessions[0], full = e.sessions[e.sessions.length - 1];
    var multiYear = yearOf(first.start) !== yearOf(full.end);
    var range;
    if (e.sessions.length > 1 || full.end - first.start > DAY) {
      range = "Du " + dateShort(first.start, now, multiYear) + " au " + dateShort(full.end, now, true);
    } else {
      var d0 = fmtLong.format(first.start), h0 = hm(first.start), h1 = hm(first.end);
      range = d0.charAt(0).toUpperCase() + d0.slice(1) + (h0 ? " · " + h0 + (h1 && first.end > first.start ? " – " + h1 : "") : "");
    }
    var addr = [e.street, [e.zip, e.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
    var dir = "https://www.google.com/maps/dir/?api=1&destination=" + e.lat + "," + e.lon;
    var price = e.free ? (e.priceCond ? "Gratuit sous condition" : "Gratuit") : e.paid ? "Payant" : "Tarif non précisé";
    var from = state.origin.key === "me" ? "votre position" : state.origin.label;
    var hero = e.image
      ? '<div class="d-hero" style="background-image:url(&quot;' + esc(e.image) + '&quot;)" role="img" aria-label="' + esc(e.imageAlt || e.title) + '"></div>'
      : '<div class="d-hero none" style="--c:' + c.color + '"></div>';
    return hero + '<div class="d-content">' +
      '<div class="meta-top" style="--c:' + c.color + '"><span class="badge cat">' + esc(c.label) + "</span>" +
      (e.full ? '<span class="badge full">Complet</span>' : "") +
      (e.demo ? '<span class="badge demo">Démo</span>' : "") +
      e.tags.slice(0, 4).map(function (t) { return '<span class="badge paid">' + esc(t) + "</span>"; }).join("") + "</div>" +
      '<h2 id="d-title">' + esc(e.title) + "</h2>" +
      (e.lead ? '<p class="d-lead">' + esc(e.lead) + "</p>" : "") +
      '<dl class="facts">' +
      '<div><dt aria-label="Dates">📅</dt><dd>' + esc(range) + (e.dateText ? "<small>" + esc(e.dateText) + "</small>" : "") + sessionsHtml(e, now) + "</dd></div>" +
      '<div><dt aria-label="Lieu">📍</dt><dd><strong>' + esc(e.venue || e.area.label) + "</strong>" + (addr ? "<small>" + esc(addr) + "</small>" : "") +
      '<small class="dist-line">À ' + fmtKm(km(state.origin, e)) + " de " + esc(from) + "</small></dd></div>" +
      '<div><dt aria-label="Prix">💶</dt><dd>' + esc(price) + (e.priceDetail ? "<small>" + esc(e.priceDetail) + "</small>" : "") + "</dd></div>" +
      "</dl>" +
      '<div class="actions">' +
      (e.ticket ? '<a class="btn primary" href="' + esc(e.ticket) + '" target="_blank" rel="noopener">' + esc(e.ticketText || "Réserver / infos") + "</a>" : "") +
      '<button type="button" class="btn" data-showmap="' + esc(e.id) + '">Voir sur la carte</button>' +
      '<a class="btn" href="' + esc(dir) + '" target="_blank" rel="noopener">Itinéraire</a>' +
      (e.url ? '<a class="btn" href="' + esc(e.url) + '" target="_blank" rel="noopener">' + esc(R.urlLabel) + "</a>" : "") +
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
    if (!/^[\w-]+$/.test(e.rawId)) return;
    var p, snap = SNAP && SNAP[R.key];
    if (snap) {
      var n = (parseInt(e.rawId, 10) || 0) % SNAP.shards, ck = R.key + n;
      p = shardCache[ck] || (shardCache[ck] = fetch(snap.desc + n + ".json").then(function (r) {
        if (!r.ok) { delete shardCache[ck]; throw new Error("HTTP " + r.status); }
        return r.json();
      }));
      p = p.then(function (all) { return all[e.rawId] || ""; });
    } else {
      p = R.description(e.rawId);
    }
    p.then(function (html) {
      e.descHtml = html;
      e.descLoaded = true;
    }).catch(function () {
      e.descHtml = e.url ? '<p>Description indisponible. <a href="' + esc(e.url) + '">Voir la fiche complète</a>.</p>' : "";
    }).then(function () {
      var box = document.getElementById("d-desc");
      if (box && $("#detail").open && state.selected === e.id) box.innerHTML = sanitize(e.descHtml);
    });
  }
  function closeDetail() {
    var dlg = $("#detail");
    if (dlg.open) dlg.close();
  }
  function onHash() {
    var h = location.hash, m = /^#e-([\w-]+)$/.exec(h);
    if (h === "#normandie" || h === "#paris") { closeDetail(); setRegion(h.slice(1)); return; }
    if (m) {
      var reg = /^no-/.test(m[1]) ? "normandie" : "paris";
      if (reg !== R.key) { setRegion(reg); return; } // la fiche s'ouvre une fois les données chargées
      openDetail(m[1], false);
    } else closeDetail();
  }

  // ======================================================================
  // Position
  // ======================================================================
  function allOrigins() {
    return R.origins.reduce(function (a, g) { return a.concat(g.items); }, []);
  }
  function buildOriginSelect() {
    var sel = $("#origin"), html = "";
    if (state.me) html += '<option value="me">📍 Ma position</option>';
    if (!allOrigins().some(function (o) { return o.key === R.center.key; })) html += '<option value="' + esc(R.center.key) + '">' + esc(R.center.label) + "</option>";
    R.origins.forEach(function (g) {
      html += '<optgroup label="' + esc(g.group) + '">' + g.items.map(function (o) {
        return '<option value="' + esc(o.key) + '">' + esc(o.label) + "</option>";
      }).join("") + "</optgroup>";
    });
    sel.innerHTML = html;
    sel.value = state.origin.key;
  }
  function originFromKey(k) {
    if (k === "me" && state.me) return state.me;
    var o = allOrigins().find(function (x) { return x.key === k; });
    return o ? { key: o.key, label: o.label, lat: o.lat, lon: o.lon } : R.center;
  }
  function setOrigin(o, pan) {
    state.origin = o;
    store(K("origin"), o.key);
    buildOriginSelect();
    setOriginMarker();
    if (pan && map) map.setView([o.lat, o.lon], Math.max(map.getZoom(), R.zoom));
    if (state.events.length) applyFilters();
  }
  function setMe(lat, lon, pan) {
    state.me = { key: "me", label: "Ma position", lat: lat, lon: lon };
    store(K("me"), { lat: lat, lon: lon });
    showNotice("");
    setOrigin(state.me, pan);
  }
  // Placer sa position en touchant la carte (seule option sur une page claude.ai, sans géolocalisation).
  function startPlacing() {
    if (!map) return;
    state.placing = true;
    setView("map");
    $("#map").classList.add("placing");
    $("#placing").hidden = false;
    if (map.hasLayer(layer)) map.removeLayer(layer);
    map.closePopup();
  }
  function stopPlacing() {
    state.placing = false;
    $("#map").classList.remove("placing");
    $("#placing").hidden = true;
    if (map && !map.hasLayer(layer)) layer.addTo(map);
  }
  function finishPlacing(latlng) {
    stopPlacing();
    setMe(latlng.lat, latlng.lng, false);
  }
  function locate(auto) {
    if (CONFIG.noGeo || !navigator.geolocation) { if (!auto) startPlacing(); return; }
    var btn = $("#locate"), region = R.key;
    btn.classList.add("busy");
    navigator.geolocation.getCurrentPosition(function (pos) {
      btn.classList.remove("busy");
      if (R.key !== region) return;
      var p = { lat: pos.coords.latitude, lon: pos.coords.longitude };
      if (km(p, R.center) > R.nearKm) {
        if (!auto) showNotice("Vous semblez loin de " + esc(R.center.label) + ". Touchez la carte pour placer votre position, ou choisissez un lieu dans « Autour de ».");
        if (!auto) startPlacing();
        return;
      }
      setMe(p.lat, p.lon, true);
    }, function () {
      btn.classList.remove("busy");
      if (!auto) {
        showNotice("Position non disponible : touchez la carte à l'endroit où vous êtes.");
        startPlacing();
      }
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 });
  }

  // ======================================================================
  // Région active
  // ======================================================================
  function renderChrome() {
    document.title = R.title;
    $("#title").textContent = R.title;
    $("#tagline").textContent = R.tagline;
    document.querySelectorAll(".regions a").forEach(function (a) {
      var on = a.getAttribute("href") === "#" + R.key;
      a.classList.toggle("active", on);
      if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    var src = $("#source");
    src.options[0].textContent = R.sourceLabel + (SNAP ? " · instantané du " + SNAP.date : "");
    src.options[1].disabled = !R.hasDemo;
    if (!R.hasDemo) src.value = "live";
    $("#credits").innerHTML = R.credits + " " + (SNAP ? esc(R.geoCredits) + " Instantané du " + esc(SNAP.date) + "." :
      'Fond de carte © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">contributeurs OpenStreetMap</a>.');
  }
  function buildAreaSelect() {
    var html = "";
    if (R.key === "paris") {
      var present = {};
      state.events.forEach(function (e) { present[e.area.key] = 1; });
      html = '<option value="all">Paris et alentours</option><option value="paris">Tout Paris</option>' +
        '<optgroup label="Arrondissements">' + ARR.map(function (a) { return '<option value="' + a.key + '">Paris ' + a.label + "</option>"; }).join("") + "</optgroup>" +
        '<optgroup label="Petite couronne"><option value="pc">Toute la petite couronne</option>' +
        Object.keys(DEPS).map(function (d) { return '<option value="dep' + d + '">' + DEPS[d] + " (" + d + ")</option>"; }).join("") +
        TOWNS.filter(function (t) { return present[t.key]; }).map(function (t) { return '<option value="' + t.key + '">' + esc(t.label) + "</option>"; }).join("") +
        "</optgroup>";
    } else {
      html = '<option value="all">Jusqu\'à 50 km de Livarot</option>' +
        [5, 10, 20, 30].map(function (r) { return '<option value="r' + r + '">Moins de ' + r + " km</option>"; }).join("");
    }
    var sel = $("#f-area");
    sel.innerHTML = html;
    if (!sel.querySelector('option[value="' + CSS.escape(state.f.area) + '"]')) state.f.area = "all";
    sel.value = state.f.area;
  }
  function loadData() {
    var key = R.key;
    $("#list").innerHTML = '<li class="skeleton"></li><li class="skeleton"></li><li class="skeleton"></li>';
    $("#count").textContent = "Chargement…";
    $("#notice").dataset.sticky = "";
    showNotice("");
    var useDemo = state.source === "demo" && R.hasDemo;
    var p;
    if (useDemo) p = Promise.resolve(window.DEMO_EVENTS || []);
    else if (rowsCache[key]) p = Promise.resolve(rowsCache[key]);
    else p = (SNAP && SNAP[key] ? fetchJsonProgress(SNAP[key].events) : R.fetch()).then(function (rows) { rowsCache[key] = rows; return rows; });
    return p.then(function (rows) {
      if (R.key !== key) return;
      setEvents(rows);
      firstVisitHint();
    }).catch(function (err) {
      if (R.key !== key) return;
      console.warn(R.title + " : données indisponibles", err);
      if (R.hasDemo) {
        setEvents(window.DEMO_EVENTS || []);
        showNotice(esc(R.unavailable) + " Vous voyez des <strong>données de démonstration</strong> (lieux réels, événements fictifs).");
      } else {
        setEvents([]);
        showNotice(esc(R.unavailable) + " Réessayez dans quelques minutes.");
      }
      $("#notice").dataset.sticky = "1";
    });
  }
  function firstVisitHint() {
    if (load(K("origin")) != null || state.me) return;
    showNotice(CONFIG.noGeo
      ? "Pour voir les distances depuis chez vous, touchez <strong>📍</strong> puis la carte à l'endroit où vous êtes, ou choisissez un lieu dans « Autour de »."
      : "Touchez <strong>📍</strong> pour utiliser votre position, ou choisissez un lieu dans « Autour de ».");
  }
  function setEvents(rows) {
    var now = nowWall(), seen = {};
    state.events = rows.map(R.normalize).filter(function (e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      return e.sessions[e.sessions.length - 1].end > now;
    });
    buildAreaSelect();
    applyFilters();
    var m = /^#e-([\w-]+)$/.exec(location.hash);
    if (m) openDetail(m[1], false);
  }
  function setRegion(key, initial) {
    if (!REGIONS[key]) key = "paris";
    if (!initial && key === R.key) return;
    if (state.placing) stopPlacing();
    R = REGIONS[key];
    store("sap:region", key);
    state.events = []; state.filtered = []; state.selected = null;
    var f = load(K("filters"));
    state.f = Object.assign(JSON.parse(JSON.stringify(DEFAULT_F)), f && typeof f === "object" ? f : {});
    if (!Array.isArray(state.f.cats)) state.f.cats = [];
    var me = load(K("me"));
    state.me = me && typeof me.lat === "number" ? { key: "me", label: "Ma position", lat: me.lat, lon: me.lon } : null;
    var o = load(K("origin"));
    state.origin = o ? originFromKey(o) : R.center;
    renderChrome();
    buildOriginSelect();
    if (map) {
      layer.clearLayers(); markers = {};
      map.setView([state.origin.lat, state.origin.lon], R.zoom);
      setRegionLayers();
      setOriginMarker();
    }
    loadData();
  }

  // ======================================================================
  // Interface
  // ======================================================================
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
  function syncFilterUi() {
    var f = state.f;
    document.querySelectorAll(".chip").forEach(function (b) { b.setAttribute("aria-pressed", String(f.cats.indexOf(b.dataset.cat) >= 0)); });
    $("#f-date").value = f.date; $("#f-area").value = f.area; $("#f-price").value = f.price; $("#f-sort").value = f.sort;
    $("#reset").hidden = JSON.stringify(f) === JSON.stringify(DEFAULT_F);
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
    function reset() { state.f = JSON.parse(JSON.stringify(DEFAULT_F)); applyFilters(); }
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
    list.addEventListener("mouseover", function (ev) { var c = ev.target.closest(".card"); if (c) highlight(c.dataset.id, true); });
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
        try { history.replaceState(null, "", location.pathname + location.search + "#" + R.key); } catch (err) { location.hash = R.key; }
      }
      if (lastFocus && document.body.contains(lastFocus)) lastFocus.focus();
    });
    window.addEventListener("hashchange", onHash);
    document.querySelectorAll(".regions a").forEach(function (a) {
      a.addEventListener("click", function (ev) {
        ev.preventDefault();
        var key = a.getAttribute("href").slice(1);
        if (location.hash !== "#" + key) location.hash = key; else setRegion(key);
      });
    });

    document.querySelectorAll(".tab").forEach(function (t) { t.addEventListener("click", function () { setView(t.dataset.view); }); });
    $("#origin").addEventListener("change", function (ev) { setOrigin(originFromKey(ev.target.value), true); });
    $("#locate").addEventListener("click", function () { if (state.placing) stopPlacing(); else locate(false); });
    $("#placing-cancel").addEventListener("click", stopPlacing);
    document.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && state.placing) stopPlacing(); });
    $("#source").addEventListener("change", function (ev) {
      state.source = ev.target.value; store("sap:source", state.source);
      loadData();
    });
  }

  // ---------- Démarrage ----------
  function start() {
    state.source = load("sap:source") === "demo" ? "demo" : "live";
    $("#source").value = state.source;
    if (CONFIG.noGeo) $("#locate").setAttribute("aria-label", "Placer ma position sur la carte");
    var h = location.hash;
    var region = h === "#normandie" || /^#e-no-/.test(h) ? "normandie" : h === "#paris" || /^#e-/.test(h) ? "paris" : (load("sap:region") || "paris");
    buildCats();
    bind();
    R = REGIONS[region] || REGIONS.paris;
    try { initMap(); } catch (e) { console.warn("Carte indisponible :", e); }
    setRegion(R.key, true);
    var o = load(K("origin"));
    if (!CONFIG.noGeo && (o == null || o === "me")) locate(true);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
