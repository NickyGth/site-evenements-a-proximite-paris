// Données de démonstration : lieux réels, événements fictifs. Les dates sont recalculées à chaque chargement.
(function () {
  function pad(n) { return String(n).padStart(2, "0"); }
  // Date "murale" à Paris, aujourd'hui + offset jours, à l'heure hh:mm
  function wall(offset, hm) {
    var p = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" })
      .format(new Date()).split("-").map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + offset));
    return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()) + "T" + hm + ":00+01:00";
  }
  function addH(iso, h) {
    var hh = Number(iso.slice(11, 13)), mm = iso.slice(14, 16);
    var t = Math.min(23, hh + h);
    return iso.slice(0, 11) + pad(t) + ":" + mm + iso.slice(16);
  }
  // sessions: liste de [offsetJours, "hh:mm", duréeHeures]
  function ev(id, title, cat, venue, street, zip, city, lat, lon, price, priceDetail, lead, sessions, opts) {
    opts = opts || {};
    var occ = sessions.map(function (s) { var a = wall(s[0], s[1]); return a + "_" + addH(a, s[2]); });
    var first, last;
    if (opts.range) { first = wall(opts.range[0], "10:00"); last = wall(opts.range[1], "18:00"); }
    else { first = occ[0].split("_")[0]; last = occ[occ.length - 1].split("_")[1]; }
    return {
      id: "demo-" + id, title: title, qfap_tags: cat, lead_text: lead,
      description: "<p>" + lead + "</p><p>" + (opts.more || "Événement de démonstration : informations fictives, lieu réel. Vérifiez auprès du lieu avant de vous déplacer.") + "</p>",
      date_start: first, date_end: last, occurrences: opts.range ? "" : occ.join(";"),
      date_description: opts.dateText || "",
      address_name: venue, address_street: street, address_zipcode: zip, address_city: city,
      lat_lon: { lat: lat, lon: lon }, price_type: price, price_detail: priceDetail,
      url: "", access_link: "", cover_url: "", demo: true
    };
  }
  window.DEMO_EVENTS = [
    ev(1, "Récital de piano au crépuscule", "Concert;Musique classique", "Philharmonie de Paris", "221 avenue Jean-Jaurès", "75019", "Paris", 48.8918, 2.3937, "payant", "De 15 € à 45 €", "Un programme Chopin et Debussy dans la grande salle Pierre Boulez.", [[0, "20:00", 2], [3, "20:00", 2]]),
    ev(2, "Jazz manouche en terrasse chauffée", "Concert;Jazz", "Le Bistrot du Canal", "85 quai de Valmy", "75010", "Paris", 48.8722, 2.3640, "gratuit", "Entrée libre", "Trois guitares, une contrebasse et les standards de Django.", [[1, "19:30", 3]]),
    ev(3, "Les impressionnistes et la lumière d'hiver", "Exposition;Art", "Musée d'Orsay", "Esplanade Valéry Giscard d'Estaing", "75007", "Paris", 48.8600, 2.3266, "payant", "16 € · gratuit -26 ans (UE)", "Une sélection de paysages enneigés de Monet, Sisley et Pissarro.", [], { range: [-20, 70] }),
    ev(4, "Photographie de rue : Paris 1950", "Exposition;Photographie", "Maison européenne de la photographie", "5/7 rue de Fourcy", "75004", "Paris", 48.8551, 2.3594, "payant", "13 €, tarif réduit 8 €", "Tirages d'époque et planches-contacts des grands humanistes.", [], { range: [-5, 50] }),
    ev(5, "Atelier fresque pour les 6-10 ans", "Atelier;Enfants", "Centre Pompidou", "Place Georges-Pompidou", "75004", "Paris", 48.8606, 2.3522, "payant", "10 € par enfant, sur réservation", "Une heure et demie pour peindre ensemble une grande fresque collective.", [[2, "14:00", 2], [9, "14:00", 2]]),
    ev(6, "Molière en un acte", "Théâtre;Spectacle", "Comédie-Française", "1 place Colette", "75001", "Paris", 48.8634, 2.3363, "payant", "De 13 € à 52 €", "Une mise en scène resserrée et drôle du Médecin malgré lui.", [[0, "20:30", 2], [1, "20:30", 2], [2, "15:00", 2]]),
    ev(7, "Balade commentée du canal Saint-Martin", "Balade;Visite", "Square Frédérick-Lemaître", "Quai de Valmy", "75010", "Paris", 48.8686, 2.3655, "gratuit", "Gratuit, inscription conseillée", "Écluses, passerelles et histoire industrielle du canal.", [[2, "10:30", 2], [6, "10:30", 2]]),
    ev(8, "Ciné-club : classiques du muet", "Cinéma", "Cinémathèque française", "51 rue de Bercy", "75012", "Paris", 48.8373, 2.3826, "payant", "7,50 €", "Projection accompagnée au piano en direct.", [[1, "19:00", 2], [8, "19:00", 2]]),
    ev(9, "Marché de Noël des créateurs", "Marché;Artisanat", "Carreau du Temple", "4 rue Eugène Spuller", "75003", "Paris", 48.8647, 2.3627, "gratuit", "Entrée libre", "Une centaine de créateurs, bijoux, céramique et papeterie.", [[0, "11:00", 8], [1, "11:00", 8]]),
    ev(10, "Yoga au parc", "Sport;Bien-être", "Parc des Buttes-Chaumont", "1 rue Botzaris", "75019", "Paris", 48.8809, 2.3831, "gratuit", "Gratuit, apportez votre tapis", "Une séance douce ouverte à tous les niveaux.", [[3, "10:00", 1], [10, "10:00", 1]]),
    ev(11, "Conférence : l'histoire des égouts de Paris", "Conférence;Histoire", "Musée des égouts de Paris", "Face au 93 quai d'Orsay", "75007", "Paris", 48.8628, 2.3027, "gratuit", "Gratuit dans la limite des places", "De Belgrand à aujourd'hui, ce qui coule sous nos pieds.", [[4, "18:30", 1]]),
    ev(12, "Soirée électro sur péniche", "Concert;Musique électronique", "Petit Bain", "7 port de la Gare", "75013", "Paris", 48.8352, 2.3765, "payant", "12 € en prévente, 15 € sur place", "DJ sets jusqu'à tard au pied de la BnF.", [[2, "22:00", 1]]),
    ev(13, "Contes du soir pour les petits", "Enfants;Lecture", "Bibliothèque Václav Havel", "26 esplanade Nathalie Sarraute", "75018", "Paris", 48.8903, 2.3602, "gratuit", "Gratuit, dès 4 ans", "Histoires d'hiver racontées à la lueur des lampes.", [[1, "16:00", 1], [7, "16:00", 1]]),
    ev(14, "Visite des serres d'Auteuil", "Balade;Nature", "Jardin des serres d'Auteuil", "3 avenue de la Porte d'Auteuil", "75016", "Paris", 48.8464, 2.2522, "gratuit", "Gratuit", "Palmiers, fougères et plantes tropicales à l'abri du froid.", [[5, "14:30", 2]]),
    ev(15, "Spectacle de cirque contemporain", "Cirque;Spectacle", "Le Monfort", "106 rue Brancion", "75015", "Paris", 48.8294, 2.3026, "payant", "De 10 € à 26 €", "Acrobaties aériennes et musique live sous chapiteau.", [[3, "19:30", 2], [4, "19:30", 2]]),
    ev(16, "Dégustation de fromages d'Île-de-France", "Gastronomie;Atelier", "Marché des Enfants Rouges", "39 rue de Bretagne", "75003", "Paris", 48.8628, 2.3618, "payant", "18 € avec un verre", "Brie, coulommiers et explications d'un affineur.", [[5, "11:00", 2]]),
    ev(17, "Open mic de stand-up", "Humour;Spectacle", "Le Paname Art Café", "14 rue de la Fontaine au Roi", "75011", "Paris", 48.8686, 2.3707, "gratuit sous condition", "Gratuit avec une consommation", "Dix humoristes, sept minutes chacun.", [[0, "21:00", 2], [7, "21:00", 2]]),
    ev(18, "Course des Ternes", "Sport;Course", "Place des Ternes", "Place des Ternes", "75017", "Paris", 48.8784, 2.2981, "payant", "Inscription 15 €", "Une boucle de 5 km dans les rues du 17e.", [[9, "09:00", 3]]),
    ev(19, "Exposition : le design scandinave", "Exposition;Design", "Musée des Arts décoratifs", "107 rue de Rivoli", "75001", "Paris", 48.8631, 2.3333, "payant", "15 €", "Mobilier, verre et textiles du milieu du XXe siècle.", [], { range: [-30, 90] }),
    ev(20, "Atelier céramique adultes", "Atelier;Artisanat", "Ateliers de Montmartre", "Rue des Trois Frères", "75018", "Paris", 48.8848, 2.3406, "payant", "35 € matériel compris", "Initiation au tour de potier en petit groupe.", [[6, "18:30", 2]]),
    ev(21, "Concert gospel de Noël", "Concert;Gospel", "Église Saint-Eustache", "2 impasse Saint-Eustache", "75001", "Paris", 48.8634, 2.3451, "payant", "De 20 € à 30 €", "Chœurs et orgue dans l'une des plus belles églises de Paris.", [[0, "20:00", 2]]),
    ev(22, "Festival de courts-métrages", "Cinéma;Festival", "MK2 Bibliothèque", "128-162 avenue de France", "75013", "Paris", 48.8302, 2.3765, "payant", "8 € la séance, pass 25 €", "Une sélection internationale de courts en compétition.", [[11, "18:00", 4], [12, "14:00", 6], [13, "14:00", 6]]),
    ev(23, "Chasse au trésor au Jardin du Luxembourg", "Enfants;Jeu", "Jardin du Luxembourg", "Rue de Médicis", "75006", "Paris", 48.8462, 2.3372, "gratuit", "Gratuit, en famille", "Énigmes à résoudre entre statues et bassins.", [[2, "15:00", 2]]),
    ev(24, "Rencontre littéraire : polars parisiens", "Conférence;Littérature", "Librairie Shakespeare and Company", "37 rue de la Bûcherie", "75005", "Paris", 48.8526, 2.3471, "gratuit", "Entrée libre", "Trois auteurs de romans noirs racontent leur Paris.", [[4, "19:00", 1]]),
    ev(25, "Bal folk au Pavillon", "Danse;Musique", "Pavillon Baltard", "12 avenue Victor Hugo", "94130", "Nogent-sur-Marne", 48.8355, 2.4783, "payant", "8 €", "Bourrées, cercles et scottishs, initiation en début de soirée.", [[5, "20:00", 3]]),
    ev(26, "Exposition d'art urbain", "Exposition;Street art", "Le Cent Quatre", "5 rue Curial", "75019", "Paris", 48.8898, 2.3713, "gratuit", "Entrée libre", "Graffeurs franciliens et grandes toiles murales.", [], { range: [-10, 45] }),
    ev(27, "Concert de musique de chambre", "Concert;Musique classique", "La Seine Musicale", "Île Seguin", "92100", "Boulogne-Billancourt", 48.8226, 2.2308, "payant", "De 10 € à 35 €", "Quatuor à cordes : Beethoven et Ravel.", [[6, "20:00", 2]]),
    ev(28, "Match de basket en famille", "Sport;Basket", "Halle Georges-Carpentier", "81 boulevard Masséna", "75013", "Paris", 48.8203, 2.3683, "payant", "À partir de 10 €", "Championnat de France, animations à la mi-temps.", [[8, "20:00", 2]]),
    ev(29, "Théâtre jeune public : Le Petit Prince", "Théâtre;Enfants", "Nouveau Théâtre de Montreuil", "10 place Jean-Jaurès", "93100", "Montreuil", 48.8619, 2.4416, "payant", "8 € enfant, 12 € adulte", "Une adaptation poétique pour les 5-10 ans.", [[3, "15:00", 1], [10, "15:00", 1]], { more: "Événement fictif à Montreuil, pour tester la petite couronne." }),
    ev(30, "Visite de la basilique et de ses tombeaux", "Visite;Patrimoine", "Basilique cathédrale de Saint-Denis", "1 rue de la Légion d'Honneur", "93200", "Saint-Denis", 48.9356, 2.3598, "payant", "11 €, gratuit -26 ans", "Les gisants des rois de France expliqués par un guide.", [[2, "11:00", 1], [9, "11:00", 1]]),
    ev(31, "Marché aux puces nocturne", "Marché;Brocante", "Marché aux puces de Saint-Ouen", "Rue des Rosiers", "93400", "Saint-Ouen-sur-Seine", 48.9019, 2.3424, "gratuit", "Entrée libre", "Brocanteurs, food trucks et concert en fin de soirée.", [[7, "18:00", 4]]),
    ev(32, "Exposition sciences : le climat", "Exposition;Sciences;Enfants", "Cité des sciences et de l'industrie", "30 avenue Corentin Cariou", "75019", "Paris", 48.8956, 2.3878, "payant", "12 €, réduit 9 €", "Une exposition interactive pour comprendre le réchauffement.", [], { range: [-60, 120] }),
    ev(33, "Lecture musicale au Château de Vincennes", "Lecture;Musique;Patrimoine", "Château de Vincennes", "Avenue de Paris", "94300", "Vincennes", 48.8429, 2.4357, "payant", "9,50 €", "Chroniques médiévales lues par une comédienne, avec luth.", [[12, "17:00", 1]]),
    ev(34, "Initiation à l'escalade", "Sport;Atelier", "Arkose Montreuil", "33 rue du Progrès", "93100", "Montreuil", 48.8601, 2.4291, "payant", "20 € location incluse", "Deux heures de bloc encadrées, dès 12 ans.", [[4, "18:00", 2], [11, "18:00", 2]])
  ];
})();
