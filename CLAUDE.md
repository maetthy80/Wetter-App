# Wetter-App

Werbefreie Wetter-App als Web-App (PWA) auf Deutsch, für den Eigenbedarf, optimiert fürs Handy.
Der Nutzer ist kein Entwickler: Erklärungen auf Deutsch, kurz und Schritt für Schritt.

## Technik
- Statische Dateien, relative Pfade, Hosting über GitHub Pages
- Kein Server, keine API-Schlüssel, kein Tracking
- Installierbar auf iPhone und Android, heller und dunkler Modus

## Funktionen V1
1. Aktuelles Wetter und 14-Tage-Übersicht (Wunsch vom 25.12.2026), die zweite Woche nur in vier Tagesabschnitten statt Stunden
2. **WICHTIGSTE ANSICHT:** Tag antippen, dann alle Stunden als gut lesbare Liste: Uhrzeit, Symbol,
   Temperatur, Regenwahrscheinlichkeit, Regenmenge, Wind und Böen
3. Regenradar auf Karte mit Zeitregler: letzte Stunde bis +2 Stunden
   (im Ausland die letzten 2 Stunden bis +1 Stunde, geschätzt)
4. Amtliche DWD-Warnungen für den Ort, oben in der App, mit Stufe, Zeitraum, Beschreibung und
   Verhaltenshinweis
5. Ortssuche, Standort per GPS, mehrere gespeicherte Orte (nur lokal auf dem Gerät)
6. Sonne und Mond (Wunsch vom 25.12.2026): Auf- und Untergang, Sonnenstand, Mondphase; eigene Seite
   `#/sonne`, erreichbar über die Zeile auf der Startseite und die Tagesseite, nicht mehr im Menü (Wunsch vom 30.12.2026)
7. Windkarte (Wunsch vom 25.12.2026): Wind und Böen auf der Karte, Zeitregler bis +48 Stunden
8. Tageskurve über der Stundenliste (mit Wolken in drei Höhen, nicht beim DWD), Zusatzangaben beim Antippen einer Stunde, Vorhersagegenauigkeit (Wunsch vom 25.12.2026)
9. Gezeiten (Wunsch vom 25.12.2026): Hoch- und Niedrigwasser an der Küste, Zeile auf Start- und Tagesseite, eigene Seite `#/gezeiten`;
   dazu Strandwetter (Wunsch vom 01.01.2027), seit 02.01.2027 auf eigener Seite `#/strand` mit eigener Zeile auf der Startseite
10. Skiwetter (Wunsch vom 26.12.2026, zuerst Österreich): Berg und Tal getrennt, Neuschnee, bester Skitag, eigene Seite `#/ski`
11. Umgebung (Wunsch vom 30.12.2026): Karte mit schönem und schlechtem Wetter (50, 150, 300, 500 km, ganzes Land) und „Wo ist es am schönsten?“ mit Rangliste, eigene Seite `#/umgebung` im Menü;
    eigener Standort und Vollbild (`#/umgebung/karte`) auf der Karte (Wunsch vom 31.12.2026)

## Daten
- Vorhersage: https://api.open-meteo.com/v1/forecast
- Ortssuche: https://geocoding-api.open-meteo.com/v1/search
- Vorhersage DWD: https://api.brightsky.dev/weather?lat=..&lon=..&date=..&last_date=..
- Vorhersage MET Norway: https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=..&lon=..&altitude=..
- Warnungen: https://api.brightsky.dev/alerts?lat=..&lon=..
- Radar: https://api.brightsky.dev/radar?lat=..&lon=..&distance=..
- Doku: https://api.brightsky.dev/openapi.json
- Radarwerte sind 0,01 mm pro 5 Minuten. Das Raster ist polarstereografisch: vor dem Überlagern
  der Karte umprojizieren.
- Radarabfragen klein halten.
- Quellen Open-Meteo, DWD und Kartenanbieter in der App nennen.

## Vorgehen
- ZUERST prüfen, ob beide Dienste im Browser von einer fremden Domain abrufbar sind (CORS). Falls
  nicht, oder falls die Umgebung die Domains sperrt: mit Optionen melden, bevor weitergebaut wird.
- Bei Ausfall eines Dienstes eine klare Meldung und das Alter der letzten Daten zeigen.
- Fehlgeschlagene Warnungsabfragen NIE als "keine Warnungen" anzeigen.
- Wenige echte Abrufe beim Entwickeln (Wunsch vom 29.12.2026): mit nachgestellten oder einmal gespeicherten Antworten testen, am Ende höchstens ein kurzer Kontrollaufruf. Nie
  ganze Testläufe gegen die echten Dienste.
- Testen: Zeitzone, Tageswechsel und Lage des Radars auf der Karte.
- Am Ende Schritt für Schritt erklären, wie man GitHub Pages einschaltet und die App auf den
  Home-Bildschirm legt.

## Aufbau und Erkenntnisse
- `js/` Module ohne Build-Schritt, `vendor/leaflet/` lokal eingebunden (1.9.4), `sw.js` hält die App
  selbst offline bereit. Neue Dateien dort in `FILES` eintragen und die Nummer in `CACHE` erhöhen,
  dieselbe Nummer samt Datum in `VERSION` (`js/app.js`), sie steht unten auf der Startseite. Zuletzt `CONTENT` in `sw.js` anpassen, den Wert nennt der Unit-Test.
  Seit Fassung 51 (02.01.2027) startet die App immer zuerst aus dem Speicher und holt neue Fassungen im Hintergrund: Vorher dauerte der Start bei schlechtem Netz gemessen 14 bis 20 Sekunden, jetzt 0,3. Dateien aus `data/` bleiben nach dem ersten Abruf bis zur nächsten Fassung gespeichert.
  Eine im Hintergrund offene App lud sich bis Fassung 36 nie neu (Rückmeldung vom 31.12.2026); seitdem
  sieht sie beim Zurückkehren nach (`applyUpdate`) und lädt neu, aber nicht mitten im Lesen oder Tippen.
- CORS geprüft am 25.12.2026 im Browser: alle Dienste und die OSM-Kacheln sind freigegeben.
- Radar: Ohne `last_date` endet die Antwort nach +1 Stunde. `source` nennt den Messzeitpunkt; Bilder
  danach sind Vorhersage. Ganzzahlige Rasterkoordinaten liegen in der Pixelmitte.
- Bright Sky antwortet außerhalb des DWD-Gebiets mit 404 (Text "not covered" bzw. "outside").
- Open-Meteo: Regen, Wahrscheinlichkeit und Böen gelten für die vergangene Stunde. `js/forecast.js`
  verschiebt sie, damit die Zeile 14:00 für 14 bis 15 Uhr gilt. Zeiten kommen als `unixtime`.
- `Service` ruft `url(place, now)` auf. Funktionen mit anderem zweiten Parameter nie direkt übergeben: `forecastUrl` bekam so vom 25. bis 29.12.2026 die Uhrzeit als Modellnamen, und
  „Automatisch“ fiel überall auf den DWD zurück. Nachgestellte Dienste müssen falsche Anfragen deshalb ablehnen wie die echten (`badModel`).
- Radar im Ausland (Wunsch vom 25.12.2026): `js/radar-abroad.js` nutzt RainViewer (nur private Nutzung, ohne Schlüssel, höchstens
  100 Abfragen je Minute, letzte 2 Stunden, keine Vorhersage). Maßgeblich ist die Reichweite der DWD-Radare (160 km), nicht das
  Raster: Dahinter meldet Bright Sky 0, was fälschlich „trocken“ hieße (etwa Wien). Flächen ohne Radar grau zeigen.
- Radar aktualisieren (Rückmeldung vom 31.12.2026, „aktualisiert sich nicht“): Knopf auf der Karte (`reload`, höchstens alle 15 Sekunden eine Abfrage). Beim Öffnen des Radars und nach über einer Minute im Hintergrund springt
  die Anzeige aufs neueste Bild (`latest`), sonst bliebe ein früher gewähltes Bild stehen. Eine Abfrage, die nach 60 Sekunden nicht fertig ist, gilt in `Service` als hängengeblieben (`STUCK`). RainViewer: ein Bild alle
  10 Minuten, erscheint erst nach etwa 5 Minuten, deshalb im Ausland alle 2 Minuten nachsehen (nur die kleine Liste und neue Bilder).
- Radarvorhersage im Ausland (Rückmeldung vom 31.12.2026, „zeigt nur die Vergangenheit“): RainViewer liefert keine (`nowcast` leer), deshalb schiebt `js/radar-forecast.js` das letzte Bild entlang der Zugrichtung weiter, höchstens
  1 Stunde, ohne zusätzliche Abrufe. Immer als „geschätzt“ kennzeichnen; was von außerhalb des Ausschnitts käme, ist grau und „unbekannt“, NIE „kein Regen“. Geprüft am 31.12.2026 (Übereinstimmung mit späteren Messungen, 3 km Spielraum):
  Ulladulla 66 % nach 30 und 44 % nach 60 Minuten (stehendes Bild: 57 und 39 %), Brisbane 81 und 66 % (78 und 67 %), Kassel 89 % nach 30 Minuten. Nur je eine Wetterlage; nach 60 Minuten kaum besser als
  ein stehendes Bild, deshalb nicht verlängern. `LOCAL` hält die Schauer in Form, mit vollem örtlichem Zug wurden sie langgezogen und aufgebläht.
- Radaranimation: `js/radar-motion.js` schätzt die Zugrichtung und berechnet Zwischenbilder, nur beim
  Abspielen (vier Bilder per B-Spline, sonst pulsiert es alle 5 Minuten). `Tween.draw` ist zeitkritisch:
  Änderungen mit gedrosselter CPU messen. Angehalten muss immer das echte 5-Minuten-Bild zu sehen sein.
- Sonne und Mond rechnet `js/astro.js` auf dem Gerät (Meeus), geprüft gegen PyEphem.
- Windkarte: für Orte in Deutschland ein festes Raster 11 × 15 (etwa alle 70 km) für ganz Deutschland, im Ausland 7 × 7
  (45 km) um den Ort (`windArea`). Jeder Punkt zählt als eigener Abruf (Limit 600 je Minute, 10.000 am Tag je
  Internetanschluss), deshalb höchstens stündlich laden und das Raster nicht verfeinern.
- Aussehen der Windkarte (Wunsch vom 25.12.2026): fließende Linien (`js/wind-flow.js`, Bewegung in `js/wind-particles.js`), weiche Farben mit auslaufendem Rand,
  keine Pfeile. Zahlen bei jedem Zoom im Abstand von rund 60 bis 90 Bildpunkten (`labelSpots`; 94 waren zu weit auseinander), höchstens im Viertel des Rasters. Die Linien laufen nur, solange die Seite zu sehen ist (`leave()`), bei reduzierter Bewegung stehen sie mit Pfeilspitzen.
  Der Filter `#wind-map` in `index.html` trennt Meer und Wald, die im einfachen Grau gleich aussehen. Städte, Grenzen und Küste müssen durch die Farbe hindurch lesbar bleiben (Rückmeldung vom 25.12.2026), deshalb `mix-blend-mode` statt bloßer Deckkraft.
- Quelle der Vorhersage wählbar (Wunsch vom 25.12.2026): Automatisch, Open-Meteo (beste Mischung oder Modell ECMWF, UKMO, ICON, GFS), MET Norway, DWD. Unter dem Menü steht
  immer, was gerade angezeigt wird. Reihenfolge bei „Automatisch“ (Wunsch vom 29.12.2026, `autoOrder`): in Deutschland DWD, Open-Meteo, MET Norway; im Ausland Open-Meteo, MET Norway, DWD.
  Die nächste Quelle springt nur ein, wenn die vorige ausfällt und deren Daten über 3 Stunden alt sind, immer mit sichtbarem Hinweis. Keine DWD-Station in der Nähe ist kein Ausfall.
  Deutschland steht am Ort (`placeArea`), beim eigenen Standort weiß es der Warndienst (`inGermany`). Der DWD reicht nur etwa 10 statt 14 Tage.
- MET Norway (`js/met.js`, Wunsch vom 29.12.2026): `https://api.met.no/weatherapi/locationforecast/2.0/complete` mit Höhe (`altitude`), CORS frei, ohne Schlüssel, CC BY 4.0. Wind kommt in m/s, Böen
  und Regenrisiko fehlen („–“). Nach etwa 2,5 Tagen nur 6-Stunden-Schritte (`coarse`), solche Tage zeigt die App nur in Tagesabschnitten (`hourlyDays`). Antwort beginnt mit der nächsten vollen Stunde.
- Tagessymbol (`dayCode`, `daySymbol` in `js/forecast.js`, Wunsch vom 29.12.2026): gilt für 7 bis 20 Uhr, damit Regen in der Nacht keinen sonnigen Tag verdeckt. Regnet es nur nachts, steht „nachts“
  unter der Menge. Ist mindestens ein Drittel der hellen Stunden freundlich (Code 0 bis 2 zusammengezählt), zeigt
  das Symbol Sonne und Regen bzw. Sonne und Wolken. Gibt es mehr Sonnen- als Regenstunden, steht die Sonne groß vorn (eigene Codes 180 und 185, nur in `dayCode`); Gewitter, Schneeregen und gefrierender Regen am Tag behalten immer ihr eigenes Zeichen.
- Temperaturkurve je Tag in der Tagesliste (`js/course.js`, Wunsch vom 01.01.2027, statt des Balkens von Tiefst- bis Höchstwert): links 0, rechts 24 Uhr, alle Tage im selben Maßstab, Farbe nach Temperatur, darunter die Punkte der Vorhersagegenauigkeit.
- Windzeichen unter dem Wettersymbol (Wunsch vom 31.12.2026, `GUSTS` in `js/weather.js`): Böen ab 30 km/h eine graue Linie (kommt um Ulladulla an 7 von 10 Tagen vor, deshalb unauffällig lassen), ab 45 zwei
  kräftige Linien (60 war dem Nutzer viel zu spät), ab 65 roter Windsack (Sturmböen beim DWD). Überall per viertem Wert von `icon`; das Tagessymbol zählt nur Böen von 7 bis 20 Uhr (`dayGust`).
  MET Norway liefert keine Böen, dort fehlt das Zeichen.
- DWD-Vorhersage (`js/dwd.js`, MOSMIX über Bright Sky `/weather`): gilt für eine Station, gewählt nach
  Entfernung und Höhe (sonst Bergstation für Garmisch). Regenmengen sind
  Mittelwerte (0,2 mm bei 20 % Risiko), daher Regensymbol erst ab 50 % Risiko oder 1 mm.
- Orte sind nach Land und Region gegliedert (`js/places.js`). Alte Einträge haben nur den Text `region`; Land und
  Region werden daraus gelesen, damit Favoriten erhalten bleiben.
- Ortssuche (`js/search.js`, Rückmeldung vom 01.01.2027, „Eden“ in Australien nicht gefunden): Der Dienst kennt nur bloße Ortsnamen und sortiert nicht nach Nähe. Die App holt deshalb 100 Treffer und zeigt zehn, Orte im Land oder in der
  Nähe des gewählten Ortes weiter oben (`rankPlaces`). Ergibt der ganze Text nichts, trennt sie den Zusatz ab: Land (deutsch oder englisch), australischer Staat auch abgekürzt, sonst Region.
- Speicher des Browsers (Prüfung vom 02.01.2027): Ein Ort in Deutschland belegt rund 200 KB (allein die DWD-Antwort 100 KB), iPhones erlauben nur wenige MB. Ist er voll, wirft `write` die ältesten Wetterdaten weg, vorher ließen sich dann keine Orte mehr speichern.
- „Mein Standort“ und „Automatisch“: Ob der Standort in Deutschland liegt, sagt der Warndienst. Fern von Deutschland wartet die App nicht darauf, sonst höchstens 4 Sekunden (vorher 15, wenn Bright Sky hing).
- Luftfeuchtigkeit beim DWD: Die Vorhersage nennt nur den Taupunkt, `js/dwd.js` rechnet sie daraus.
- Orte teilen oder sichern (`js/share.js`, Wunsch vom 02.01.2027): Link `#/orte/CODE` mit allen Orten, aber NIE „Mein Standort“. Gespeichert wird erst nach Antippen, vorhandene Orte bleiben unverändert. Jeder kann so einen Link schreiben, deshalb prüft `decodePlaces` jede Angabe.
  Auf dem iPhone öffnet sich ein Link in Safari statt in der App auf dem Home-Bildschirm, deshalb nimmt auch das Suchfeld den Link an.
- „Mein Standort“ heißt im Ausland nach dem nächsten Ort aus `data/towns/` (`nearestTown`, Wunsch vom 02.01.2027), ab 3 km mit „bei“. In Deutschland nennt der Warndienst die Gemeinde.
- Später eintreffende Angaben zum Ort (Name, Höhe) nur über `amendPlace` speichern, nie die ganze Liste aus dem Arbeitsspeicher: Ist die App doppelt offen, gingen sonst Favoriten verloren (29.12.2026).
- Tagesansicht: Vergangene Stunden sind eingeklappt, damit die Liste trotz Kurve bei „jetzt“ beginnt. Offene Stunden merkt sich
  `openHours`, weil die Ansicht jede Minute neu gezeichnet wird. Beim Wischen in der Kurve nur Linie und Werte tauschen (`pickHour`).
- Gezeiten (`js/tides.js`, `js/tide-view.js`): auf dem Gerät gerechnet, kein Dienst. Pegelkonstanten in `data/tides/` (3.705 Pegel, eine Datei je 5°-Feld,
  Quelle TICON-4 u. a. über @neaps/tide-database, erzeugt mit `tools/build-tides.mjs`), Rechenteil `vendor/neaps` (MIT), nur an der Küste geladen. Ein Teil der
  Pegel steht unter CC BY-NC: nur nicht kommerziell nutzen. Gegen veröffentlichte Zeiten geprüft am 25.12.2026 (Cuxhaven, Norderney, Brisbane): höchstens
  12 Minuten und 0,2 m daneben. Ohne Windeinfluss, der Hinweis auf BSH bzw. BOM muss immer sichtbar bleiben. Pegel gilt bis 15 km, für Orte unter 30 m Höhe
  bis 40 km. Ostsee: Hub unter 0,35 m zählt als „kaum Gezeiten“.
- Strandwetter (`js/sea.js`): `https://marine-api.open-meteo.com/v1/marine`, CORS geprüft am 01.01.2027, ohne Schlüssel, ein Abruf je Ort alle 3 Stunden, nur für Orte am Meer (`atCoast`). Werte enden nach gut 9 Tagen, im Binnenland sind alle leer (kein Ausfall).
  Die Wellen gelten für das offene Wasser vor der Küste, nicht für die Brandung am Strand. Strömung kennt die App nicht, der Hinweis bleibt sichtbar, und eine Einschätzung „sicher zum Baden“ darf es NIE geben.
  An der Ostsee (Pegel ohne Gezeiten) zeigt die Startseite nur die Strandzeile.
  Rückmeldung vom 02.01.2027 (Hyams Beach, Jervis Bay): Die App zeigte 1,0 m, am Strand war es ruhig, der Rechenpunkt liegt gut 5 km entfernt mitten in der Bucht. Deshalb heißt der Wert überall „offenes Meer“ (Wunsch des Nutzers),
  andere Modelle lagen für denselben Punkt bei 1,2 bis 1,7 m. Keinen Strandwert schätzen.
- Wellen am Strand (`js/beachsafe.js`, 02.01.2027): nur ein Link zu BeachSafe (Surf Life Saving Australia, 0,29 m für Hyams Beach), nur wenn der Pegel in Australien liegt (`station.c`). Werte übernehmen geht nicht: kein CORS auf der Strandseite (geprüft am 02.01.2027),
  keine Erlaubnis gefunden; Nutzungsbedingungen auf sls.com.au waren nicht lesbar. Werte erst mit schriftlicher Erlaubnis übernehmen. Der Link führt nach Koordinaten direkt zum nächsten Strand (`beachLink`, Rückmeldung vom 02.01.2027), vorher landete „Mein Standort“ ohne Ortsnamen auf der Startseite.
  `data/beaches-au.json`: Adressen aus der veröffentlichten Seitenliste, Lage aus GeoNames, nicht von BeachSafe (`tools/build-beaches.mjs`), nur auf der Strandseite geladen. 995 von 12.347 Stränden haben eine Lage, sonst Ortsseite (1.323 Orte). Stichprobe mit 12 Stränden: elf unter 1 km, einer 2,4 km neben der Angabe von BeachSafe.
- Strandquellen je Land (`js/beach-sources.js`, Ansicht `js/beach-view.js`, Wunsch vom 02.01.2027): ein Eintrag je Dienst mit `countries` (Land des Pegels, `station.c`), `url`, `parse`. Neues Land: Eintrag ergänzen, Adresse in der CSP
  freigeben, Quelle nennen, Antwort in den Tests nachstellen. Geladen nur auf der Strandseite, gezeigt nur für heute. Bisher: Bojen Australien (bis 100 km, höchstens 6 Stunden alt), Wassertemperatur an Nordseepegeln (bis 25 km, höchstens 3 Stunden),
  NOAA USA (nur vom selben Tag, von mehreren Abschnitten der ungünstigste). Fehlt das Strömungsrisiko oder ist es alt, heißt es „unbekannt“, NIE „gering“. Die Pegelwerte sind Rohdaten (Glückstadt meldete im Januar 23°), deshalb fliegt raus, was über 6° neben dem Modell liegt.
- Deutsche Strände (Wunsch und Prüfung vom 02.01.2027): Strandwetter erscheint an allen 13 geprüften Orten von Borkum bis Heringsdorf, auch an der Ostsee. Wellen „offenes Meer“ gegen zwei BSH-Bojen: Butendiek 1,94 statt 1,88 m, Darßer Schwelle 1,0 statt 1,08 m (je ein Zeitpunkt).
  Bojen des BSH (`https://gdi.bsh.de/52n-sensorthings-webapp/v1.1/`, CORS frei, ohne Schlüssel) waren 22 bis 24 Stunden alt, deshalb nicht in der App. Wassertemperatur: `https://www.pegelonline.wsv.de/webservices/rest-api/v2/stations.json` (CORS frei), acht Pegel an der Nordsee, keiner an der Ostsee.
  Badewasserqualität: Schleswig-Holstein nur als Datei über http (im Browser gesperrt) oder als ältere Kopie, Mecklenburg-Vorpommern hat einen Dienst (geodaten-mv.de, nicht geprüft), Niedersachsen nichts gefunden. Flaggen und Bewachung der DLRG: keine Schnittstelle gefunden.
- Recherche Strandwerte (02.01.2027, Bojen und NOAA inzwischen eingebaut): Einen weltweiten, freien Dienst mit Wellenhöhe je Strand gibt es nach dieser Suche nicht. Aus dem Browser nutzbar (CORS geprüft), ohne Schlüssel: gemessene Wellen von rund 70 australischen Bojen,
  stündlich, CC BY 4.0 (`https://geoserver-123.aodn.org.au/geoserver/ows`, WFS, Ebene `aodn:aodn_wave_nrt_v2_timeseries_map`, mit `cql_filter` auf Gebiet und Zeit 2,5 KB; die nächste zu Hyams Beach liegt 82 km entfernt) und je Küstenabschnitt in den USA (nicht je Strand, lückenhaft: Oahu ohne Werte, Miami mit) Brandung in Fuß, Strömungsrisiko, UV und
  Wassertemperatur als Text (`https://mapservices.weather.noaa.gov/vector/rest/services/outlooks/marine_beachforecast_summary/MapServer/0/query`, NOAA). Nicht nutzbar ohne eigenen Server: Beachwatch NSW (Wasserqualität, CC BY 4.0, kein CORS),
  NSW Nearshore Wave Tool (alle 250 m vor der Küste, CC BY 4.0, aber Anmeldung nötig, kein CORS, am 02.01. „Certificate Expired“), EEA Badegewässer (403). IPMA (Portugal, CORS frei) nennt nur wenige Küstenpunkte.
  Wert „offenes Meer“ gegen 40 Bojen verglichen (ein Zeitpunkt, 02.01.2027): im Mittel 0,27 m daneben, in geschützten Buchten deutlich zu hoch (King George Sound 1,5 statt 0,6 m, Dutton Way 1,1 statt 0,5 m).
- Vorhersagegenauigkeit (`js/accuracy.js`): Streuung der Höchstwerte aus fünf Modellen, ein Abruf je Ort alle 3 Stunden, bei Ausfall
  „unbekannt“. Formel geeicht am 25.12.2026 (53 Stationen in Deutschland, 28 in Australien, 23 Vorhersagen von September bis Dezember
  2026, ECMWF gegen Messwerte): 81 bzw. 78 % der Fälle lagen innerhalb der Angabe, Ziel 80 %. Sommer in Deutschland ist nicht geprüft.
  Regen ab Tag 8 kaum vorhersagbar: erwartete kein Modell Regen, regnete es an 19 bis 27 % der Tage trotzdem.
- Skiwetter (`js/ski.js`, `js/ski-view.js`): ein Abruf mit zwei Höhen (`elevation=Tal,Berg`), stündlich. Open-Meteo rechnet nur die Temperatur auf die Höhe um, daher
  Bergwind und Wolken aus den Luftschichten (900 bis 600 hPa). Schnee aus Niederschlag und Temperatur gerechnet (0,7 cm je mm). Höhen stehen am Ort (`place.ski`),
  die Startseite bietet es in Österreich ab 450 m an. Die Einschätzung „gut/mittel/schlecht“ ist eine Faustregel der App (`rate`). Lift- und Pistenstatus gibt es nicht frei.
  Mit echten Daten geprüft am 29.12.2026 (Sölden, St. Anton). „Berg in Wolken“ ab 90 % Luftfeuchte in Gipfelhöhe, die Wolkenangabe je Luftschicht ist zu niedrig.
- Ersatz für die Ski-Seite (`js/ski-backup.js`, Wunsch vom 26.12.2026): nur wenn Open-Meteo ausfällt und dessen Daten über 3 Stunden alt sind, immer mit sichtbarem Hinweis. Temperatur und
  Niederschlag von MET Norway (`altitude`, stündlich etwa 2,5 Tage, dann 6-Stunden-Schritte), Wind, Böen und Sonne von der passenden DWD-Bergstation. Ohne Station „Wind unbekannt“ und nie „gut“.
  GeoSphere Austria (`nwp-v2-1h-1km`, CORS frei, 61 Stunden, 240 Abrufe je Stunde) hat auch Böen, am 26.12.2026 an vier Bergstationen im Mittel aber schwächere als der DWD, deshalb nicht genutzt.
- Lawinenstufen (`js/avalanche.js`): `https://static.avalanche.report/eaws_bulletins/TAG/TAG-AT-02.json` bis `-08`, CORS geprüft am 26.12.2026, CC BY 4.0 (Quelle nennen). Fehlt etwas,
  heißt es „unbekannt“, NIE „keine Gefahr“; der Link zum amtlichen Bericht bleibt immer sichtbar. Der Bericht für morgen erscheint am späten Nachmittag. Gezeigt wird die höchste Stufe aller
  Regionen des Skigebiets, ab Stufe 4 ist ein Tag nie „gut“. Geprüft am 26.12.2026: alle 226 Gebiete mit Region stimmen mit der amtlichen Gesamtdatei überein.
- Skigebiete: `data/ski-at.json` (229 Gebiete, OpenSkiMap/OpenStreetMap, ODbL; Lawinenregionen eaws-regions, CC0), erzeugt mit `tools/build-ski.mjs`. Die Regionen ändern sich gelegentlich
  zum Saisonbeginn, dann neu erzeugen. Manche Gebiete sind nur als Punkt erfasst, dort gilt ein Umkreis nach Pistenlänge.
- Umgebung (`js/around.js`, `js/around-view.js`): eine Open-Meteo-Abfrage für alle Orte zusammen, aber jeder Ort zählt als eigener Abruf (höchstens 15 bis 31, vorher waren es dem Nutzer zu viele Punkte). Deshalb nur laden, wenn die Seite
  offen ist, 3 Stunden behalten und die Zahl der Orte nicht erhöhen. Die Bewertung (`score`) ist eine Faustregel der App: Sonnenanteil und Trockenheit, Abzug für Kälte, Hitze, Wind; mit Gewitter
  oder Böen ab 45 km/h nie „schön“, mit Sturmböen ab 65 immer „schlecht“ (Wunsch vom 31.12.2026). Es zählen die Stunden von 7 bis 20 Uhr, heute nur die übrigen, ab 18 Uhr beginnt die Auswahl mit morgen. Läuft immer über Open-Meteo, auch wenn sonst der DWD gewählt ist.
- Standort auf Umgebungskarte, Radar und Windkarte (Radar: Rückmeldung vom 31.12.2026, Windkarte: Wunsch vom 01.01.2027; `findMe`, `locate`, `placeMarks` in `js/map.js`): blaue Marke „Du“, getrennt vom gewählten Ort (rot, mit Namen). Ungefragt nur, wenn der Zugriff schon erlaubt ist, und nie gespeichert.
  Liegt er außerhalb des Radarausschnitts (100 km um den Ort), sagt das Radar das und bietet an, zum eigenen Standort zu wechseln.
  Vollbild ist eine eigene Adresse, damit die Zurück-Geste es schließt; die Vollbildfunktion des Browsers gibt es auf dem iPhone nur für Videos.
- Ortsliste der Umgebung: `data/towns/` (GeoNames, CC BY 4.0, deutsche Namen von Natural Earth), eine Datei je 5°-Feld (grob mit Vorsilbe `g` ab 300 km, sonst bis 1 MB) und je Land, erzeugt mit `tools/build-towns.mjs`. Nicht vorab im Offline-Speicher.
  Mit einer echten Antwort geprüft am 31.12.2026 (Ulladulla, 150 km, 21 Orte).
- Warnungen im Ausland (Frage vom 31.12.2026, noch nicht in der App): `https://alerts.kde.org/alert/area?min_lat=..&max_lat=..&min_lon=..&max_lon=..` liefert Kennungen, `/alert/KENNUNG` die amtliche Warnung
  (CAP-XML mit Polygonen), ohne Schlüssel, rund 150 Länder, für Australien die Originale des BOM. Kein CORS (geprüft am 31.12.2026), daher `cloudflare/warnungen.js` als Zwischenstation (Cloudflare Worker, richtet
  der Nutzer ein, einzige Ausnahme von „kein Server“). Regeln: Server verlinken, amtliche Quelle nennen, nichts verändern. Ersetzte Meldungen (`references`) bleiben in der Liste und müssen aussortiert werden.
  Küstenwarnungen gelten auf See, das Gebiet beginnt knapp vor Ulladulla (0,8 km).
  Stand 31.12.2026: Der Nutzer will den Server doch, aber nicht öffentlich, mittelfristig auch die App nur für wenige Freunde. Auf später verschoben, erst beginnen, wenn er es anspricht. Vorschlag: App und Server zusammen
  bei Cloudflare unter eigener Domain, Anmeldung per E-Mail-Code (Cloudflare Access), Alarm per Web Push, vorher Favoriten übertragen, zuletzt Repository privat und Pages aus. Andere Wege geprüft am 31.12.2026: Pirate Weather (laut eigener Doku keine australischen Warnungen), GitHub-Zeitplan
  (Läufe oft stundenlang verspätet), Xweather (CORS frei, BOM dabei, kostenloser Zugang aber nur zum Testen), WMO SWIC (kein CORS, robots sperrt), Queensland (seit Februar 2026 alt), MeteoAlarm (nur Europa, Token). Übrig: KDE
  um CORS bitten, oder OpenWeather One Call (CORS frei, nennt BOM als Quelle, ODbL, 1.000 Abrufe am Tag frei, eigener Schlüssel nötig, der nur auf dem Gerät liegen dürfte; Lieferung für Australien ungeprüft).
- Gestaltung nach den Skills von Emil Kowalski (Wunsch vom 25.12.2026, https://github.com/emilkowalski/skills, MIT): Bedienelemente reagieren
  sofort beim Drücken, Seitenwechsel ohne Animation (zu häufig), Wichtiges zuerst (Quelle der Vorhersage steht unter den Tagen). Nachgeladenes darf
  nichts verschieben. Mit Extremwerten prüfen (−28°, 187 km/h, langer Ortsname). Auf Karten kein Weichzeichner, das kostet Leistung.
- Texte auf ein Minimum (Wunsch vom 01.01.2027, zweimal nachgefragt): KEINE Erklärungen, Legenden oder „Mehr dazu“ am Seitenende, nur Kurzangaben wie „Geladen vor 5 Min.“. Startseite und Orte enden mit einer Zeile „Quellen · Fassung“;
  darin eingeklappt alle Quellen und Lizenzen (`sourcesHtml`, `info()` merkt sich, ob offen). Sicherheitshinweise bleiben, aber in wenigen Worten („Ohne Wind und Sturm“, „Grau: unbekannt“, „Liftstatus unbekannt“, Lawinen).
- Breite im Browsertest gegen die echte Breite prüfen, `innerWidth` wächst mobil beim Überlaufen mit.
- Tests: `node --test tests/unit.test.mjs` und `node tests/browser.cjs` (Playwright), mit einem Teil des Testnamens dahinter laufen nur diese, mit `TEIL=1` bis `3` davor je ein Drittel (alle drei gleichzeitig: rund 30 Sekunden).
