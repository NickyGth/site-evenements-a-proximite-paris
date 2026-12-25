#!/usr/bin/env python3
"""Construit dist/ : le site en mode « instantané », pour une page claude.ai privée.

Une telle page ne peut ni appeler d'API, ni charger des tuiles ou des photos distantes, ni
utiliser la géolocalisation. Ce script télécharge donc, pour chaque région, les événements,
les descriptions et les contours, les place à côté du site, puis active le mode instantané
dans index.html.

- Paris : « Que faire à Paris ? » (Paris Data) ; arrondissements et petite couronne.
- Normandie : événements publics OpenAgenda (Opendatasoft) à moins de 50 km de Livarot ;
  communes du Calvados, de l'Orne et de l'Eure.

Usage : python3 tools/build_snapshot.py
"""
import json
import math
import re
import shutil
import time
import unicodedata
import urllib.parse
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
SHARDS = 16
DAYS_AHEAD = 40
PARIS = ZoneInfo("Europe/Paris")

EVENTS_API = "https://opendata.paris.fr/api/explore/v2.1/catalog/datasets/que-faire-a-paris-/exports/json"
ARR_API = "https://opendata.paris.fr/api/explore/v2.1/catalog/datasets/arrondissements/exports/geojson"
COMMUNES = "https://raw.githubusercontent.com/gregoiredavid/france-geojson/master/departements/{0}/communes-{0}.geojson"
PARIS_DEPS = ["92-hauts-de-seine", "93-seine-saint-denis", "94-val-de-marne"]
FIELDS = ["id", "url", "title", "lead_text", "description", "date_start", "date_end", "occurrences",
          "date_description", "address_name", "address_street", "address_zipcode", "address_city",
          "lat_lon", "price_type", "price_detail", "access_link", "access_link_text", "qfap_tags"]

OA_API = "https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets/evenements-publics-openagenda/records"
OA_FIELDS = ["uid", "title_fr", "description_fr", "longdescription_fr", "conditions_fr", "keywords_fr", "timings",
             "location_name", "location_address", "location_city", "location_postalcode", "location_coordinates",
             "canonicalurl", "registration", "links", "originagenda_title", "status", "attendancemode"]
LIVAROT = (0.1497, 49.0050)  # lon, lat
RADIUS_KM = 50
NORMANDY_DEPS = ["14-calvados", "61-orne", "27-eure"]

SITE_FILES = ["index.html", "style.css", "app.js", "places.js", "demo-data.js"]
SEARCH_TEXT = ("Agenda des sorties à Paris et en petite couronne, et autour de Livarot en Normandie : concerts, "
               "expositions, spectacles, ateliers. On filtre par catégorie, date, lieu et prix, on place sa position "
               "sur la carte pour voir les distances, et chaque événement a sa fiche détaillée. "
               "Données Que faire à Paris et OpenAgenda.")


def get_json(url, params=None, tries=4):
    if params:
        url += "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": "sortir-a-paris-build"})
    for i in range(tries):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.load(r)
        except Exception:
            if i == tries - 1:
                raise
            time.sleep(4 * (i + 1))


def dump(path, obj):
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def slug(s):
    s = unicodedata.normalize("NFD", s or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def dist_km(lon1, lat1, lon2, lat2):
    r = math.pi / 180
    x = math.sin((lat2 - lat1) * r / 2) ** 2 + math.cos(lat1 * r) * math.cos(lat2 * r) * math.sin((lon2 - lon1) * r / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(x))


def wall(s):
    """Heure murale (heure écrite) d'une date ISO, sans tenir compte du décalage."""
    m = re.match(r"(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?", s or "")
    if not m:
        return None
    y, mo, d, h, mi = (int(x) if x else 0 for x in m.groups())
    return datetime(y, mo, d, h, mi)


def keep_session(i, n, start, end, now, horizon):
    """Séances utiles (fenêtre affichée), plus la première et la dernière (dates de début et de fin)."""
    return i in (0, n - 1) or (start and end and end >= now - timedelta(days=1) and start <= horizon)


def trim_occurrences(occ, now, horizon):
    parts = [p for p in (occ or "").split(";") if p.strip()]
    keep = []
    for i, p in enumerate(parts):
        a, _, b = p.partition("_")
        if keep_session(i, len(parts), wall(a), wall(b) or wall(a), now, horizon):
            keep.append(p)
    return ";".join(keep)


def trim_timings(timings, now, horizon):
    t = json.loads(timings) if isinstance(timings, str) else (timings or [])
    return [{"begin": x.get("begin"), "end": x.get("end")} for i, x in enumerate(t)
            if keep_session(i, len(t), wall(x.get("begin")), wall(x.get("end")) or wall(x.get("begin")), now, horizon)]


def round_coords(c):
    if isinstance(c[0], (int, float)):
        return [round(c[0], 4), round(c[1], 4)]
    return [round_coords(x) for x in c]


def label_point(geom):
    rings = [geom["coordinates"][0]] if geom["type"] == "Polygon" else [p[0] for p in geom["coordinates"]]
    ring = max(rings, key=len)
    xs, ys = [p[0] for p in ring], [p[1] for p in ring]
    return round(sum(xs) / len(xs), 4), round(sum(ys) / len(ys), 4)


def feature(geom, props):
    return {"type": "Feature", "properties": props,
            "geometry": {"type": geom["type"], "coordinates": round_coords(geom["coordinates"])}}


# ---------- Contours ----------
def build_geo_paris():
    places = (ROOT / "places.js").read_text(encoding="utf-8")
    towns = {slug(n.split(" / ")[0]): n.split(" / ")[0] for n in re.findall(r'label: "([^"]+)", dep:', places)}
    feats = []
    for f in get_json(ARR_API, {"select": "c_ar,geom"})["features"]:
        n = int(f["properties"]["c_ar"])
        x, y = label_point(f["geometry"])
        feats.append(feature(f["geometry"], {"p": 1, "n": "1er" if n == 1 else f"{n}e", "x": x, "y": y}))
    for dep in PARIS_DEPS:
        for f in get_json(COMMUNES.format(dep))["features"]:
            x, y = label_point(f["geometry"])
            feats.append(feature(f["geometry"], {"p": 0, "n": towns.get(slug(f["properties"]["nom"]), ""), "x": x, "y": y}))
    return {"type": "FeatureCollection", "features": feats}


def build_geo_normandie():
    places = (ROOT / "places.js").read_text(encoding="utf-8")
    labels = re.findall(r'label: "([^"]+)"', places[places.index("normandie:"):])
    feats = []
    for dep in NORMANDY_DEPS:
        for f in get_json(COMMUNES.format(dep))["features"]:
            x, y = label_point(f["geometry"])
            if dist_km(LIVAROT[0], LIVAROT[1], x, y) > RADIUS_KM + 12:
                continue
            feats.append(feature(f["geometry"], {"p": 0, "n": "", "x": x, "y": y, "s": slug(f["properties"]["nom"])}))
    # Villes de la liste « Autour de » : nom exact d'abord, sinon commune nouvelle (« Livarot-Pays-d'Auge »).
    for label in labels:
        s = slug(label)
        match = next((f for f in feats if f["properties"]["s"] == s), None) or \
            next((f for f in feats if f["properties"]["s"].startswith(s + "-")), None)
        if match:
            match["properties"].update(n=label, p=1)
    for f in feats:
        del f["properties"]["s"]
    return {"type": "FeatureCollection", "features": feats}


# ---------- Événements ----------
def fetch_paris():
    deps = " OR ".join(f'startswith(address_zipcode, "{d}")' for d in ["75", "92", "93", "94"])
    return get_json(EVENTS_API, {
        "select": ",".join(FIELDS),
        "where": f"date_end >= now() AND date_start <= now(days={DAYS_AHEAD}) AND lat_lon IS NOT NULL AND ({deps})",
        "order_by": "date_start", "limit": "5000", "timezone": "Europe/Paris",
    })


def fetch_normandie():
    where = (f"within_distance(location_coordinates, geom'POINT({LIVAROT[0]} {LIVAROT[1]})', {RADIUS_KM}km)"
             f" AND lastdate_end >= now() AND firstdate_begin <= now(days={DAYS_AHEAD})")
    rows, offset = [], 0
    while True:
        page = get_json(OA_API, {"select": ",".join(OA_FIELDS), "where": where, "limit": 100, "offset": offset, "order_by": "uid"})
        rows += page["results"]
        offset += 100
        if offset >= min(page["total_count"], 5000):
            return rows


def write_region(name, events, desc_key, id_key, prep):
    """Écrit data/<name>.json (sans descriptions) et data/desc-<name>/N.json (descriptions par lot)."""
    shards = [{} for _ in range(SHARDS)]
    out = []
    for r in events:
        desc = r.pop(desc_key, None) or ""
        rid = str(r[id_key])
        shards[(int(rid) if rid.isdigit() else 0) % SHARDS][rid] = desc
        prep(r)
        out.append({k: v for k, v in r.items() if v not in (None, "", [])})
    (DIST / "data" / f"desc-{name}").mkdir(parents=True, exist_ok=True)
    dump(DIST / "data" / f"{name}.json", out)
    for i, s in enumerate(shards):
        dump(DIST / "data" / f"desc-{name}" / f"{i}.json", s)
    return len(out)


def main():
    now = datetime.now(PARIS).replace(tzinfo=None)
    horizon = now + timedelta(days=DAYS_AHEAD + 20)
    paris, normandie = fetch_paris(), fetch_normandie()
    if not paris or not normandie:
        raise SystemExit(f"Données incomplètes (Paris {len(paris)}, Normandie {len(normandie)}) : rien n'est construit.")
    geo_paris, geo_norm = build_geo_paris(), build_geo_normandie()

    if DIST.exists():
        shutil.rmtree(DIST)
    (DIST / "data").mkdir(parents=True)

    def prep_paris(r):
        r["occurrences"] = trim_occurrences(r.get("occurrences"), now, horizon)

    def prep_normandie(r):
        r["timings"] = trim_timings(r.get("timings"), now, horizon)
        for k in ("status", "attendancemode", "registration", "links", "keywords_fr"):
            if isinstance(r.get(k), str):
                try:
                    r[k] = json.loads(r[k])
                except ValueError:
                    pass

    n_paris = write_region("paris", paris, "description", "id", prep_paris)
    n_norm = write_region("normandie", normandie, "longdescription_fr", "uid", prep_normandie)
    dump(DIST / "data" / "geo-paris.json", geo_paris)
    dump(DIST / "data" / "geo-normandie.json", geo_norm)

    for name in SITE_FILES:
        shutil.copy2(ROOT / name, DIST / name)
    shutil.copytree(ROOT / "vendor", DIST / "vendor")

    date = now.strftime("%d/%m/%Y à %Hh%M")
    region = lambda n: {"events": f"data/{n}.json", "desc": f"data/desc-{n}/", "geo": f"data/geo-{n}.json"}
    config = {"noGeo": True, "snapshot": {"date": date, "shards": SHARDS, "paris": region("paris"), "normandie": region("normandie")}}
    html = (DIST / "index.html").read_text(encoding="utf-8")
    html = html.replace(", viewport-fit=cover", "")
    html = html.replace("<title>Sortir à Paris</title>",
                        f'<title>Sortir à Paris</title>\n  <meta name="claude:search" content="{SEARCH_TEXT}">')
    html = html.replace('<script src="app.js"></script>',
                        "<script>window.SAP_CONFIG = " + json.dumps(config, ensure_ascii=False) + ";</script>\n"
                        '  <script src="app.js"></script>')
    (DIST / "index.html").write_text(html, encoding="utf-8")

    size = sum(p.stat().st_size for p in DIST.rglob("*") if p.is_file())
    print(f"Paris {n_paris} événements, Normandie {n_norm} événements, instantané du {date}, dist/ = {size // 1024} Ko")


if __name__ == "__main__":
    main()
