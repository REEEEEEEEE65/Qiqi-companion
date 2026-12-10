# Qiqi Companion

Eigenständige Windows-Desktop-App auf Basis von Tauri 2, React und TypeScript.

## Automatischer Windows-Build auf GitHub

Der Workflow `.github/workflows/windows-build.yml` startet bei jedem Push auf `main` oder `master` sowie manuell über **Actions → Build Windows EXE → Run workflow**. Er baut den NSIS-Installer (`.exe`) und veröffentlicht ihn als GitHub Actions Artifact **Qiqi-Companion-Windows-Installer**. Das Artifact kann im jeweiligen Workflow-Lauf heruntergeladen werden. Es wird nicht automatisch als öffentliche GitHub-Release veröffentlicht.

## Lokales LLM

Die App verwendet eine OpenAI-kompatible lokale llama.cpp-API auf `http://127.0.0.1:8080`. Im Einstellungsmenü können der Pfad zu `llama-server.exe` und zu einer GGUF-Modelldatei angegeben werden; der Button **Lokale KI starten** startet den Server über Tauri. Die Engine und das GGUF-Modell sind nicht Bestandteil des Installers. Beide müssen lokal vorhanden sein. Ein Modell kann mehrere GB groß sein; für eine RTX 2060 mit 6 GB VRAM ist ein kleines quantisiertes 3B–4B-Q4-Modell ein sinnvoller Ausgangspunkt, ohne garantierte Performance- oder VRAM-Zusage.

Der Systemprompt fordert strukturierte JSON-Antworten mit `reply` und `mood`. Unterstützte Moods: `neutral`, `happy`, `sad`, `angry`, `affectionate`, `thinking`, `tired`, `surprised`, `flirty`.

## Gedächtnis und Beziehung

Chatverlauf, manuell gespeicherte Erinnerungen, einfache automatisch erkannte Nutzer-Fakten und Beziehungswerte werden lokal im WebView-Speicher gespeichert. Erinnerungen können über das Gehirn-Symbol eingesehen und gelöscht werden. Das automatische Erkennen ist absichtlich einfach und ersetzt noch keine semantische Memory-Extraktion oder SQLite-Datenbank. Die Daten sind an das lokale App-Profil/WebView gebunden.

## Reaktionsbilder und Outfit-Konsistenz

Bilder werden lokal in IndexedDB gespeichert und können Mood, Stil (`Chibi` oder `Realistisch`) und Outfit (`Alltag`, `Ausgehen`, `Schlafen`, `Sport`) zugeordnet werden. Im Charakterbereich wird nur ein Bild angezeigt, dessen Mood, Stil und Outfit zur aktuellen Auswahl passen. Fehlt ein passendes Bild, erscheint der neutrale Platzhalter. Für konsistente Darstellung müssen die hochgeladenen Reaktionsbilder derselben Outfit-Kategorie tatsächlich dasselbe Kleidungsset zeigen.

## Lokal entwickeln

Benötigt werden Node.js 20, Rust und die Tauri-Windows-Build-Abhängigkeiten.

```bash
npm install
npm run dev
npm run tauri dev
npm run tauri build
```

## Grenzen dieser Version

- Der GitHub-Workflow erstellt einen Windows-Installer, aber signiert ihn nicht.
- Das LLM läuft lokal; Engine und Modell werden nicht mitgeliefert oder automatisch heruntergeladen.
- Langzeitgedächtnis ist lokal und regelbasiert/benutzerverwaltet, noch kein semantisches Gedächtnis mit Embeddings.
- Beziehungspunkte sind ein erster einfacher Fortschrittsmechanismus, keine psychologisch validierte Simulation.
- Eine feste CPU-/GPU-Prozentgrenze kann nicht garantiert werden.
