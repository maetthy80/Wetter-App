# Wetter

Werbefreie Wetter-App fürs Handy: Stundenvorhersage, Regenradar, Windkarte, Sonne und Mond, Gezeiten, Skiwetter für Österreich, Wetter der Umgebung mit „Wo ist es am schönsten?“ sowie amtliche DWD-Warnungen.
Ohne Server, ohne Konto, ohne Tracking. Orte werden nur auf dem Gerät gespeichert.

## GitHub Pages einschalten
1. Auf github.com dieses Projekt öffnen und oben auf **Settings** klicken.
2. Links auf **Pages** klicken.
3. Unter **Source** „Deploy from a branch“ wählen.
4. Unter **Branch** den Zweig mit der App wählen, daneben **/ (root)**, dann **Save**.
5. Ein bis zwei Minuten warten und die Seite neu laden. Oben steht dann die Adresse der App.

## Auf den Home-Bildschirm legen
- **iPhone:** Adresse in Safari öffnen, Teilen-Symbol, „Zum Home-Bildschirm“, „Hinzufügen“.
- **Android:** Adresse in Chrome öffnen, Menü ⋮, „Zum Startbildschirm hinzufügen“ oder „App installieren“.

## Quellen
Vorhersage: Open-Meteo, Deutscher Wetterdienst oder [MET Norway](https://www.met.no/en) (CC BY 4.0, umgerechnet), wählbar · Ortssuche: [Open-Meteo](https://open-meteo.com/) (CC BY 4.0, Ortsnamen von GeoNames) ·
Warnungen und Radar: [Deutscher Wetterdienst](https://www.dwd.de/) über [Bright Sky](https://brightsky.dev/) ·
Radar im Ausland: [RainViewer](https://www.rainviewer.com/) ·
Gezeiten: gerechnet mit [Neaps](https://github.com/openwatersio/neaps) (MIT, siehe `vendor/neaps/LICENSE`), Pegeldaten [TICON-4](https://doi.org/10.17882/109129)
(Hart-Davis, Dettmering, Seitz 2025, CC BY 4.0, teils CC BY-NC 4.0, gekürzt), NOAA, Kartverket (CC BY 4.0), Canadian Hydrographic Service ·
Skiwetter bei Ausfall von Open-Meteo: [MET Norway](https://www.met.no/en) (CC BY 4.0) und Deutscher Wetterdienst ·
Lawinenstufen: Lawinenwarndienste der österreichischen Bundesländer über [avalanche.report](https://avalanche.report/) (CC BY 4.0, gekürzt) ·
Orte der Umgebungskarte: [GeoNames](https://www.geonames.org/) (CC BY 4.0, Auswahl), deutsche Namen von Natural Earth ·
Skigebiete: [OpenSkiMap](https://openskimap.org/) aus OpenStreetMap (ODbL, `data/ski-at.json` steht unter derselben Lizenz) ·
Karte: © [OpenStreetMap](https://www.openstreetmap.org/copyright)-Mitwirkende ·
Kartenbibliothek: Leaflet (BSD-2, siehe `vendor/leaflet/LICENSE`)
