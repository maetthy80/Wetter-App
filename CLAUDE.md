# Wetter-App

Werbefreie Wetter-App als Web-App (PWA) auf Deutsch, für den Eigenbedarf, optimiert fürs Handy.
Der Nutzer ist kein Entwickler: Erklärungen auf Deutsch, kurz und Schritt für Schritt.

## Technik
- Statische Dateien, relative Pfade, Hosting über GitHub Pages
- Kein Server, keine API-Schlüssel, kein Tracking
- Installierbar auf iPhone und Android, heller und dunkler Modus

## Funktionen V1
1. Aktuelles Wetter und 7-Tage-Übersicht
2. **WICHTIGSTE ANSICHT:** Tag antippen, dann alle Stunden als gut lesbare Liste: Uhrzeit, Symbol,
   Temperatur, Regenwahrscheinlichkeit, Regenmenge, Wind und Böen
3. Regenradar auf Karte mit Zeitregler: letzte Stunde bis +2 Stunden
4. Amtliche DWD-Warnungen für den Ort, oben in der App, mit Stufe, Zeitraum, Beschreibung und
   Verhaltenshinweis
5. Ortssuche, Standort per GPS, mehrere gespeicherte Orte (nur lokal auf dem Gerät)

## Daten
- Vorhersage: https://api.open-meteo.com/v1/forecast
- Ortssuche: https://geocoding-api.open-meteo.com/v1/search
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
- Testen: Zeitzone, Tageswechsel und Lage des Radars auf der Karte.
- Am Ende Schritt für Schritt erklären, wie man GitHub Pages einschaltet und die App auf den
  Home-Bildschirm legt.
