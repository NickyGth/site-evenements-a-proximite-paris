#!/usr/bin/env python3
"""Construit dist/ : le site en mode « instantané », pour une page claude.ai privée.

Une telle page ne peut ni appeler l'API Paris Data, ni charger des tuiles ou des photos
distantes, ni utiliser la géolocalisation. Ce script télécharge donc les événements, les
descriptions et les contours (arrondissements, communes de la petite couronne) et les place
à côté du site, puis active le mode instantané dans index.html.

Usage : python3 tools/build_snapshot.py
"""
import json
import re
import shutil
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
DEPS = ["92-hauts-de-seine", "93-seine-saint-denis", "94-val-de-marne"]
FIELDS = ["id", "url", "title", "lead_text", "description", "date_start", "date_end", "occurrences",
          "date_description", "address_name", "address_street", "address_zipcode", "address_city",
          "lat_lon", "price_type", "price_detail", "access_link", "access_link_text", "qfap_tags"]
SITE_FILES = ["index.html", "style.css", "app.js", "places.js", "demo-data.js"]


def get_json(url, params=None):
    if params:
        url += "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": "sortir-a-paris-build"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.load(r)


def slug(s):
    s = unicodedata.normalize("NFD", s or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def wall(s):
    """Heure murale de Paris d'une date ISO (le décalage indiqué par l'API n'est pas fiable)."""
    m = re.match(r"(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?", s or "")
    if not m:
        return None
    y, mo, d, h, mi = (int(x) if x else 0 for x in m.groups())
    return datetime(y, mo, d, h, mi)


def trim_occurrences(occ, now, horizon):
    """Garde les séances utiles (fenêtre affichée) ainsi que la première et la dernière."""
    parts = [p for p in (occ or "").split(";") if p.strip()]
    if len(parts) <= 3:
        return occ or ""
    keep = []
    for i, p in enumerate(parts):
        a, _, b = p.partition("_")
        start, end = wall(a), wall(b) or wall(a)
        if i in (0, len(parts) - 1) or (start and end and end >= now - timedelta(days=1) and start <= horizon):
            keep.append(p)
    return ";".join(keep)


def round_coords(c):
    if isinstance(c[0], (int, float)):
        return [round(c[0], 4), round(c[1], 4)]
    return [round_coords(x) for x in c]


def label_point(geom):
    rings = [geom["coordinates"][0]] if geom["type"] == "Polygon" else [p[0] for p in geom["coordinates"]]
    ring = max(rings, key=len)
    xs, ys = [p[0] for p in ring], [p[1] for p in ring]
    return round(sum(xs) / len(xs), 4), round(sum(ys) / len(ys), 4)


def build_geo():
    places = (ROOT / "places.js").read_text(encoding="utf-8")
    towns = {slug(n.split(" / ")[0]): n.split(" / ")[0] for n in re.findall(r'label: "([^"]+)", dep:', places)}
    feats = []
    arr = get_json(ARR_API, {"select": "c_ar,geom"})
    for f in arr["features"]:
        n = int(f["properties"]["c_ar"])
        g = f["geometry"]
        x, y = label_point(g)
        feats.append({"type": "Feature", "properties": {"p": 1, "n": "1er" if n == 1 else f"{n}e", "x": x, "y": y},
                      "geometry": {"type": g["type"], "coordinates": round_coords(g["coordinates"])}})
    for dep in DEPS:
        for f in get_json(COMMUNES.format(dep))["features"]:
            g = f["geometry"]
            x, y = label_point(g)
            name = towns.get(slug(f["properties"]["nom"]), "")
            feats.append({"type": "Feature", "properties": {"p": 0, "n": name, "x": x, "y": y},
                          "geometry": {"type": g["type"], "coordinates": round_coords(g["coordinates"])}})
    return {"type": "FeatureCollection", "features": feats}


def main():
    now = datetime.now(PARIS).replace(tzinfo=None)
    horizon = now + timedelta(days=DAYS_AHEAD + 20)
    deps = " OR ".join(f'startswith(address_zipcode, "{d}")' for d in ["75", "92", "93", "94"])
    rows = get_json(EVENTS_API, {
        "select": ",".join(FIELDS),
        "where": f"date_end >= now() AND date_start <= now(days={DAYS_AHEAD}) AND lat_lon IS NOT NULL AND ({deps})",
        "order_by": "date_start", "limit": "5000", "timezone": "Europe/Paris",
    })

    if DIST.exists():
        shutil.rmtree(DIST)
    (DIST / "data" / "desc").mkdir(parents=True)

    shards = [{} for _ in range(SHARDS)]
    events = []
    for r in rows:
        desc = r.pop("description", None) or ""
        rid = str(r["id"])
        shards[(int(rid) if rid.isdigit() else 0) % SHARDS][rid] = desc
        r["occurrences"] = trim_occurrences(r.get("occurrences"), now, horizon)
        events.append({k: v for k, v in r.items() if v not in (None, "")})

    def dump(path, obj):
        path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    dump(DIST / "data" / "events.json", events)
    for i, s in enumerate(shards):
        dump(DIST / "data" / "desc" / f"{i}.json", s)
    dump(DIST / "data" / "geo.json", build_geo())

    for name in SITE_FILES:
        shutil.copy2(ROOT / name, DIST / name)
    shutil.copytree(ROOT / "vendor", DIST / "vendor")

    date = now.strftime("%d/%m/%Y à %Hh%M")
    config = {"noGeo": True, "snapshot": {"events": "data/events.json", "desc": "data/desc/", "shards": SHARDS,
                                          "geo": "data/geo.json", "date": date}}
    html = (DIST / "index.html").read_text(encoding="utf-8")
    html = html.replace(", viewport-fit=cover", "")
    html = html.replace("<title>Sortir à Paris</title>",
                        "<title>Sortir à Paris</title>\n  <meta name=\"claude:search\" content=\"Agenda des sorties à Paris "
                        "et en petite couronne : concerts, expositions, spectacles, ateliers. On filtre par catégorie, date, "
                        "quartier et prix, et on voit les événements sur une carte des arrondissements, avec une fiche détaillée "
                        "pour chacun. Données Que faire à Paris.\">")
    html = html.replace('<script src="app.js"></script>',
                        "<script>window.SAP_CONFIG = " + json.dumps(config, ensure_ascii=False) + ";</script>\n"
                        '  <script src="app.js"></script>')
    html = html.replace("Fond de carte © <a href=\"https://www.openstreetmap.org/copyright\" target=\"_blank\" "
                        "rel=\"noopener\">contributeurs OpenStreetMap</a>.",
                        f"Instantané du {date}. Contours : Ville de Paris ; IGN Admin Express (Licence ouverte).")
    (DIST / "index.html").write_text(html, encoding="utf-8")

    size = sum(p.stat().st_size for p in DIST.rglob("*") if p.is_file())
    print(f"{len(events)} événements, instantané du {date}, dist/ = {size // 1024} Ko")


if __name__ == "__main__":
    main()
