# Qiqi Companion – MVP 0.1.0

Eigenständiges Desktop-Projekt. Enthält Dark-Mode-Chat, separaten Charakterbereich, Mood-Map, die passende Qiqi-Reaktionsbilder auswählt und lokale Chat-Speicherung im WebView-localStorage.

## AI-Anbindung
Die App erwartet einen OpenAI-kompatiblen lokalen Endpunkt, standardmäßig `http://127.0.0.1:8080`, z. B. llama.cpp server. In den Einstellungen können Endpoint und Modellname angepasst werden.

**Wichtig:** llama.cpp-Binärdateien und ein GGUF-Modell sind nicht enthalten. Sie sind plattform-/hardwareabhängig und mehrere GB groß. Diese Version startet daher noch nicht eigenständig eine lokale AI-Engine. Der Chat und die Oberfläche funktionieren bereits, die AI-Antworten erst nach Anschluss eines kompatiblen lokalen Servers.

## Entwicklung / Windows-Build
Zum Bauen werden auf dem Entwicklungs-PC Node.js, Rust und die Tauri-Windows-Build-Abhängigkeiten benötigt. Der spätere Nutzer der fertigen Setup-Datei benötigt diese Werkzeuge nicht.
```bash
npm install
npm run dev
npm run tauri dev
npm run tauri build
```

## Ressourcen
Es gibt keine Hintergrund-Inferenz. Das Modell wird nur beim Senden einer Nachricht angesprochen. Eine garantierte CPU/GPU-Obergrenze von 20–30 % ist nicht möglich; das hängt von Modell, Quantisierung und Tokenrate ab.

## Referenzbilder
Die von dir hochgeladenen Referenzen liegen in `public/assets/qiqi/`. Sie bleiben als Dateien im Projekt. Die Anwendung nutzt aktuell ausgewählte Portrait-/Outfit-Bilder in der Galerie.

## Noch ausstehend
- Einbettung/Sidecar-Start einer passenden llama.cpp-Version
- Modell-Download und Hardwareprofil für RTX 2060 / 6 GB VRAM
- persistente SQLite-Datenbank statt MVP-localStorage
- echte Mood- und Relationship-Engine
- Langzeitgedächtnis mit expliziter Speicherung und Abruf
- Installer-Signierung und Windows-Test

## Mood Map / Reaktionsbilder
Qiqi wird nicht über eine frei durchsuchbare Referenzbild-Galerie dargestellt. Das UI zeigt jeweils genau ein Reaktionsbild passend zur aktuellen Stimmung. Die Zuordnung liegt vorerst in `src/App.tsx` in `moodMap` (Mood -> Bilddatei). Die Stimmungserkennung ist ein einfacher MVP-Heuristik-Fallback; später sollte die lokale AI einen strukturierten Mood-Wert liefern. Die vorhandenen Uploads sind überwiegend neutrale Ansichten/Outfit- und Pose-Referenzen, keine vollständige Sammlung echter Emotions-Reaktionsbilder. Daher verwenden mehrere Mood-Zustände aktuell dieselben Portraitbilder als Platzhalter. Sobald du echte Reaktionsbilder bereitstellst, können wir die Zuordnung 1:1 austauschen.


## Reference images and reaction images
The original character reference images are intentionally **not included** in this distributable ZIP. They are design references only and should not be displayed by the app. The runtime currently uses `public/assets/qiqi/reaction-placeholder.svg` for all mood states. Once dedicated Qiqi reaction images are created, place them in this folder and update the `moodMap` entries in `src/App.tsx` to point to the corresponding files.
