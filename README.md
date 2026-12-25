# Sortir à Paris

Événements à proximité à Paris et en petite couronne (données « Que faire à Paris ? », Paris Data).

Site statique, sans build ni backend : servez le dossier avec n'importe quel serveur web, par exemple

    python3 -m http.server 8000

puis ouvrez http://localhost:8000. La géolocalisation demande http(s) (pas file://).

- `index.html`, `style.css` : page et styles (mobile d'abord)
- `app.js` : chargement des données, filtres, liste, carte Leaflet, fiche détail
- `places.js` : centres des arrondissements et communes de la petite couronne
- `demo-data.js` : données de démonstration, utilisées si l'API est indisponible
- `vendor/leaflet` : Leaflet 1.9.4

## Version « instantané » (page claude.ai privée)

Une page claude.ai ne peut ni appeler l'API, ni charger des tuiles ou photos distantes, ni utiliser la
géolocalisation. `tools/build_snapshot.py` construit donc dans `dist/` une version qui embarque un instantané
des événements, leurs descriptions (en 16 fichiers chargés à la demande) et les contours des arrondissements
et communes de la petite couronne (Ville de Paris ; IGN Admin Express, Licence ouverte) à la place du fond de carte :

    python3 tools/build_snapshot.py

Les événements ne se mettent à jour que lorsqu'on reconstruit et republie `dist/`. Le dossier `dist/` n'est pas versionné.
