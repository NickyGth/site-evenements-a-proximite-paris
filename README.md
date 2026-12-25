# Sortir à Paris · Sortir en Normandie

Événements à proximité, sur une seule page avec un choix de région :

- **Paris** et petite couronne : données « Que faire à Paris ? » (Paris Data) ;
- **Normandie**, dans un rayon de 50 km autour de Livarot (`#normandie`) : événements publics OpenAgenda via Opendatasoft. Seuls les événements publiés sur OpenAgenda apparaissent.

Le bouton 📍 utilise la géolocalisation ; si elle est refusée (ou sur une page claude.ai), on touche la carte pour placer sa position, déplaçable ensuite. Les distances sont alors calculées depuis ce point.

Site statique, sans build ni backend : servez le dossier avec n'importe quel serveur web, par exemple

    python3 -m http.server 8000

puis ouvrez http://localhost:8000. La géolocalisation demande http(s) (pas file://).

- `index.html`, `style.css` : page et styles (mobile d'abord)
- `app.js` : chargement des données, filtres, liste, carte Leaflet, fiche détail
- `places.js` : centres des arrondissements, des communes de la petite couronne et des villes autour de Livarot
- `demo-data.js` : données de démonstration, utilisées si l'API est indisponible
- `vendor/leaflet` : Leaflet 1.9.4

## Version « instantané » (page claude.ai privée)

Une page claude.ai ne peut ni appeler l'API, ni charger des tuiles ou photos distantes, ni utiliser la
géolocalisation. `tools/build_snapshot.py` construit donc dans `dist/` une version qui embarque un instantané
des événements des deux régions, leurs descriptions (en 16 fichiers par région, chargés à la demande) et les contours
(arrondissements et petite couronne ; communes du Calvados, de l'Orne et de l'Eure — Ville de Paris ; IGN Admin Express,
Licence ouverte) à la place du fond de carte :

    python3 tools/build_snapshot.py

Les événements ne se mettent à jour que lorsqu'on reconstruit et republie `dist/`. Le dossier `dist/` n'est pas versionné.
