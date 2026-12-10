# Qiqi Companion

Eigenständige Windows-Desktop-App auf Basis von Tauri 2, React und TypeScript.

## Automatischer Windows-Build auf GitHub

Der Workflow `.github/workflows/windows-build.yml` startet bei jedem Push auf `main` oder `master` sowie manuell über **Actions → Build Windows EXE → Run workflow**. Er baut den NSIS-Installer (`.exe`) und veröffentlicht ihn als GitHub Actions Artifact **Qiqi-Companion-Windows-Installer**. Das Artifact kann im jeweiligen Workflow-Lauf heruntergeladen werden. Es wird nicht automatisch als öffentliche GitHub-Release veröffentlicht.

## Lokales LLM

Die App verwendet eine OpenAI-kompatible lokale llama.cpp-API auf `http://127.0.0.1:8080`. Über das Einstellungsmenü kann die App die llama.cpp-Laufzeit und das Qwen3-4B-Q4_K_M-GGUF-Modell herunterladen und den lokalen Server starten. Die Dateien werden im lokalen App-Datenordner gespeichert und sind nicht Bestandteil des Installers. Ein manueller Start ist weiterhin über die optionalen Pfadfelder möglich. Ein Modell kann mehrere GB groß sein; für eine RTX 2060 mit 6 GB VRAM ist ein kleines quantisiertes 3B–4B-Q4-Modell ein sinnvoller Ausgangspunkt, ohne garantierte Performance- oder VRAM-Zusage.

Der Systemprompt fordert strukturierte JSON-Antworten mit `reply` und `mood`. Unterstützte Moods: `neutral`, `happy`, `sad`, `angry`, `affectionate`, `thinking`, `tired`, `surprised`, `flirty`.

## Charaktermenü

Über das Personen-Symbol lässt sich Qiqis Charakter bearbeiten: Name, Alter, Persönlichkeit, Eigenschaften, Gesprächsstil, Vorlieben, Abneigungen, Hintergrundgeschichte, Begrüßung sowie Regler für Flirt, Zuneigung und Eigenständigkeit. Das Profil wird lokal im WebView-Speicher gespeichert und in den Systemprompt des lokalen LLM übernommen.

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
- Das LLM läuft lokal; Engine und Modell werden nicht mitgeliefert, sondern beim Setup heruntergeladen.
- Langzeitgedächtnis ist lokal und regelbasiert/benutzerverwaltet, noch kein semantisches Gedächtnis mit Embeddings.
- Beziehungspunkte sind ein erster einfacher Fortschrittsmechanismus, keine psychologisch validierte Simulation.
- Eine feste CPU-/GPU-Prozentgrenze kann nicht garantiert werden.


## Automatischer LLM-Lebenszyklus

Nach der einmaligen Einrichtung startet Qiqi die lokal gespeicherte llama.cpp-Engine bei jedem App-Start automatisch und prüft den lokalen API-Endpunkt. Beim Beenden der App wird der von Qiqi gestartete llama-server-Prozess beendet. Modell und Laufzeitdateien bleiben gespeichert und werden nicht erneut heruntergeladen.

Die lokale API bindet an `127.0.0.1` (Loopback) und ist damit nicht absichtlich im lokalen Netzwerk freigegeben. Für die Ersteinrichtung lädt die App llama.cpp aus den GitHub-Releases von `ggml-org/llama.cpp` und das GGUF-Modell aus dem Hugging-Face-Repository `Qwen/Qwen3-4B-GGUF`. Die heruntergeladenen Binärdateien werden derzeit nicht durch fest eingetragene SHA-256-Prüfsummen oder eine Authenticode-Signatur verifiziert. Deshalb kann dieses Projekt nicht als garantiert virenfrei zertifiziert werden. Verwende nur offizielle Quellen und prüfe Installer/Downloads mit Windows-Sicherheit.
