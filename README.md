# Railway & Logistics Tycoon

Eine 3D-Bahn- und Logistiksimulation im Browser: Gleise frei verlegen, Bahnhöfe bauen, Züge mit echter
Längsdynamik fahren lassen und Waren physisch durch Produktionsketten bewegen.

**Erstes spielbares Ziel (erreicht):** Zwei Diesel-Güterzüge holen selbstständig Kohle an der Zeche ab,
fahren über eine eingleisige Strecke mit Kreuzungsbahnhof (Signale!) zum Kraftwerk und entladen dort.
Das Kraftwerk verbraucht die Kohle, erzeugt Strom, und die Städte im Netz wachsen, wenn sie versorgt sind.

```bash
npm install
npm run dev            # Entwicklungsserver (http://localhost:5173)
npm test               # Headless-Integrationstests der Simulation
npm run build          # Produktions-Build nach dist/
npm run build:single   # Alles in einer HTML-Datei (dist-single/index.html)
```

## Download & Plattformen

| Plattform | Datei | Updates |
|---|---|---|
| **Windows** | `RailwayTycoon-Setup-x.y.z.exe` aus den [Releases](https://github.com/svenrueger2-ship-it/train-sim/releases/latest) | Automatisch über den Launcher |
| **Android** | `RailwayTycoon-x.y.z.apk` aus den [Releases](https://github.com/svenrueger2-ship-it/train-sim/releases/latest) | Hinweis im Hauptmenü, neue APK installiert sich über die alte |
| **Browser** | GitHub Pages (sofern im Repository aktiviert) bzw. `npm run dev` | immer aktuell |

### Windows-App mit Launcher (`electron/`)
* Der **Launcher** zeigt Version, Update-Status mit Fortschrittsbalken, die Versionshinweise der letzten
  Releases und Einstellungen (Vollbild, Grafikqualität, Updates automatisch laden).
* Beim Start prüft er GitHub Releases (`electron-updater`), lädt neue Versionen im Hintergrund und bietet
  **„Neu starten & installieren“** an; sonst wird das Update beim Beenden installiert.
* Das Spiel läuft über ein eigenes `app://`-Protokoll; Speicherstände liegen im Benutzerprofil.
  F11 schaltet Vollbild um, im Menü *Beenden* geht es zurück zum Launcher.
* Der Installer ist nicht code-signiert – Windows SmartScreen zeigt beim ersten Start eine Warnung
  („Weitere Informationen → Trotzdem ausführen“).

### Android-App (Capacitor)
* Touch-Steuerung: 1 Finger verschieben, 2 Finger zoomen/drehen/neigen, Tippen = Klick,
  langes Drücken = Abbrechen. Querformat, Vollbild, reduzierte Grafik (in den Einstellungen änderbar).
* Signatur: siehe [`android-signing/README.md`](android-signing/README.md).

### Neue Version veröffentlichen
```bash
npm version patch --no-git-tag-version   # oder minor / major
git commit -am "Version x.y.z" && git push
```
Der Workflow `.github/workflows/release.yml` testet, baut Installer und APK, hängt sie an ein neues Release
`vX.Y.Z` und veröffentlicht es – die installierten Apps finden das Update danach selbst.
Pushes ohne Versionsänderung bauen nur (Artefakte im Actions-Lauf).

```bash
npm run app        # Windows-/Desktop-App lokal starten (Electron)
npm run dist:win   # Installer lokal bauen (release/)
npm run android:sync && npx cap open android   # Android Studio
```

## Technologie

| Bereich | Wahl | Begründung |
|---|---|---|
| Sprache | TypeScript (strict) | Große Codebasis, sichere Refactorings |
| 3D | three.js (WebGL2) | Ausgereift, Schatten/PBR/Instancing, läuft überall ohne Installation |
| Build | Vite | Schnelle Iteration, Single-File-Build möglich |
| Tests | esbuild + Node | Simulation läuft ohne Browser |

Die Simulation (`src/sim`) importiert **kein** three.js und kein DOM. Sie ist deterministisch
(eigener Seed-RNG, feste Schrittweite 1/30 s) und damit die Grundlage für Server-Simulation, Replays und Multiplayer.

## Projektstruktur

```
src/
  core/            Mathe (Vec3, Bézier, RNG), Simplex-Noise, EventBus
  sim/             ── Simulation (headless) ──
    World.ts       Kern: fester Simulationsschritt, Bau-API, Monatsabschluss, Speichern/Laden
    Scenario.ts    Startszenario (Zeche → Kraftwerk, Städte, weitere Industrien)
    Goals.ts       Kampagnenziele
    world/         Terrain (Höhenfeld, Planierung, Diff-Speicherung)
    rail/          TrackGraph (Knoten/Seiten/Bézier-Segmente, Weichen), TrackBuilder (Planung,
                   Radius/Steigung, Brücken/Tunnel, Kosten), Interlocking (Reservierungen, Signale),
                   Pathfinder (Dijkstra auf gerichteten Segmenten)
    train/         Vehicles (Katalog), Train (Zustand), TrainSystem (Physik, Fahrstraßen, Be-/Entladen)
    economy/       Goods, Storage, IndustryTypes (Rezepte), Industry, Station, Town, Finance
  render/          ── Darstellung (liest nur den Sim-Zustand) ──
    SceneRenderer  Himmel, Sonne/Mond, Tag-Nacht, Jahreszeiten, Wetter, Nebel, Reflexionen
    CameraController  Orbit, Verfolgen, Führerstand, Kamerafahrt, freie First-Person-Kamera
    TerrainView, Vegetation, TrackView, TrainView, WorldView, Particles, Overlay, Labels
    models/        Prozedurale Fahrzeug- und Gebäudemodelle (austauschbar gegen glTF)
  tools/           Bauwerkzeuge (Gleis, Bahnhof, Signal, Abriss, Industrie, Auswahl)
  ui/              HUD, Panels, Zugkauf, Minikarte
  save/            Speicherstände (localStorage, Slots, Autosave, JSON-Import)
  platform/        Plattform-Erkennung, Grafikqualität, Update-Prüfung
electron/          Windows-App: Launcher, Auto-Updater, Spielfenster
  Game.ts          Verbindet Simulation, Rendering, Werkzeuge und UI; Zeitraffer
  main.ts          Hauptmenü, Spielmodi, Einstellungen, Mods
tests/sim.test.ts  Integrationstests (Warenfluss, Kollisionen, Gleisbau, Wenden, Speichern/Laden)
```

## Wichtige Systeme

### Gleisnetz
* Ein **Knoten** hat Position und Tangente und zwei Seiten (+/−). Wer über eine Seite einfährt, verlässt
  den Knoten über die andere. Hängen mehrere Segmente an einer Seite, ist der Knoten eine **Weiche**.
* **Segmente** sind kubische Bézierkurven mit Bogenlängentabelle. Aus der Krümmung folgt die
  Geschwindigkeitsgrenze `v = √(0,8 m/s² · r)`, begrenzt durch die Gleisklasse.
* Der **TrackBuilder** erzeugt tangentenstetige Kurven (Kreisbogen-Näherung), prüft Mindestradius 70 m und
  maximale Steigung 4 %, erkennt Brücken (> 7 m über Gelände, Wasser) und Tunnel (> 10 m darunter),
  planiert die Trasse (Damm/Einschnitt) und berechnet die Kosten. Ein Klick auf ein bestehendes Gleis
  teilt es (de Casteljau) und erzeugt eine Weiche.

### Signale und Fahrstraßen
* Das **Stellwerk** verwaltet Reservierungen für Segmente *und* Knoten.
* Ein Zug fordert seinen Fahrweg blockweise an: bis zum nächsten Signal oder bis zum Ziel, alles oder nichts.
  Ohne Signale ist die ganze Strecke ein Block – Züge können sich nie durchfahren.
* Ist der nächste Block belegt, sucht der Zug eine **Alternativroute** um belegte Abschnitte herum
  (z. B. das zweite Gleis einer Ausweiche). Abschnitte hinter dem Zugschluss werden freigegeben.
* Signalbegriffe (rot/grün) werden aus den Reservierungen abgeleitet.

### Züge
* Längsdynamik: Zugkraft `min(F_Anfahr, P/v)`, Rollwiderstand, Luftwiderstand, Hangabtrieb, Betriebsbremsung.
  Die Geschwindigkeit wird per Bremskurve auf Haltepunkte und Langsamfahrstellen abgesenkt.
* Wagen werden an ihren zwei Drehgestellen auf das Gleis gesetzt – Wagenkästen bilden in Kurven Sehnen,
  Drehgestelle stehen tangential. Am Kopfbahnhof **wendet** der Zug (Lok schiebt dann).
* Fahrplan: Halte mit Lade-/Entladebedingungen (voll laden, verfügbar laden, nicht laden), Warenfilter,
  Mindesthaltezeit. **Auto-Route** wählt automatisch die lukrativste Lieferbeziehung für die Wagentypen.

### Warenwirtschaft (Factorio-Prinzip)
Waren existieren nur in **Lagern**, **Wagen** oder im Produktionsprozess:
Bergwerk-Lager → Förderband → Bahnhofssilo → Wagen (beim Beladen sichtbar) → Bahnhofslager am Ziel →
Förderband → Industrie-Eingangslager → Produktion. Fehlen Rohstoffe, sinkt die Auslastung; ist das
Ausgangslager voll, stoppt die Produktion (Rückstau). Halden und Wagenladungen zeigen die echten Mengen.
Bezahlt wird beim Entladen an einem Bahnhof mit Endabnehmer (Grundpreis + Entfernung, Zeitabschlag).

### Wirtschaft
Monatsbuchhaltung nach Kategorien, Ergebnis je Zug/Ware/Bahnhof, Kredite mit Zinsen, Wartung,
Energiekosten nach Last, Streckenunterhalt. Rohstoffbetriebe steigern ihre Produktion bei guter Anbindung.
Städte wachsen bei zuverlässiger Stromversorgung und schrumpfen bei Ausfall.

## Bedienung

| Aktion | Eingabe |
|---|---|
| Kamera drehen / schwenken / zoomen | rechte Maustaste / mittlere Maustaste (oder Umschalt+rechts) / Mausrad |
| Bewegen, drehen, neigen | WASD/Pfeile, Q/E, R/F |
| Pause | Leertaste |
| Abbrechen / Auswahl aufheben | Esc oder Rechtsklick |
| Gleistyp | 1 Normalspur · 2 elektrifiziert · 3 Schnellfahrstrecke |
| Endhöhe beim Gleisbau | Bild↑/Bild↓ oder [ ] |
| Bahnhof drehen / Gleise / Länge | R / T / L |
| Informationsansichten | F1–F8 |
| Karte vergrößern | M |

## Entwicklungsstand

| Phase | Inhalt | Stand |
|---|---|---|
| 1 Spielbare Basis | Welt, Kamera, Gelände, Gleisbau, Lok, Zugfahrt, Bahnhof | ✅ |
| 2 Logistik | Güterwagen, Be-/Entladen, Lager, Fabriken, Warenströme, Ketten | ✅ (7 Industrietypen) |
| 3 Wirtschaft | Erlöse, Kosten, Transportpreise, Stadtversorgung (Strom), Wachstum | ✅ Basis |
| 4 Bahntechnik | Signale, Weichen, Fahrpläne, mehrere Züge, Routenplanung | ✅ Basis |
| 5 Erweiterte Welt | Häfen, Lkw, Schiffe, KI-Firmen, Personenverkehr | ⏳ nächste Schritte |
| 6 Polish | Grafik, Wetter, Tag/Nacht, Jahreszeiten, Speichern | ✅ teilweise (Sound offen) |

### Geplante nächste Schritte
1. Personenverkehr (Bahnsteige, Fahrgäste, S-Bahn/IC) und Güterbedarf der Städte (Konsumgüter, Lebensmittel).
2. Straßen + Lkw als Zubringer, Häfen mit Schiffen, Pipelines – alle über dasselbe `Storage`-System.
3. KI-Konkurrenten: nutzen dieselbe Bau-API (`planTrack/buildTrack/buyTrain`) und `UI.bestRoute`-Logik.
4. Dynamischer Markt (Preise nach Angebot/Nachfrage) und Lieferverträge.
5. Vorsignale/Einfahr-/Ausfahrsignal-Typen, Prioritäten, Gegengleis-Logik bei Doppelspur.
6. Sound (Fahrgeräusche, Signale, Industrie), Instanced-LOD für sehr große Netze, Web-Worker-Simulation.

## Modding

Im Hauptmenü unter *Modifikationen* lassen sich Kataloge per JSON erweitern
(`goods`, `industries`, `locos`, `wagons` – Struktur wie in `src/sim/economy/Goods.ts`,
`IndustryTypes.ts`, `train/Vehicles.ts`). Neue Industrien nutzen eines der vorhandenen Modelle.
