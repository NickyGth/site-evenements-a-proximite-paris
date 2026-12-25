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
