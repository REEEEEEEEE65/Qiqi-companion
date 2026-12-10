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


### Download- und Laufzeitdetails (aktualisiert)

Der Windows-Installer prüft bis zu zehn aktuelle offizielle `ggml-org/llama.cpp`-Releases. Er bevorzugt ein Windows-x64-CUDA-12.4-Paket nur dann, wenn auch das passende CUDA-Runtime-Archiv vorhanden ist; andernfalls verwendet er ein offizielles Windows-x64-CPU-Paket. Danach lädt er `ggml-org/Qwen3-1.7B-GGUF` in Q4_K_M herunter.

Startparameter: 8 GPU-Layer und 2048 Kontext-Tokens. Diese Werte begrenzen die GPU-Auslagerung bzw. den Kontext, nicht die GPU-Auslastung in Prozent.

## Neues Charakterverhalten

Das Charaktermenü enthält Regler für Kritikbereitschaft, Sturheit, Sarkasmus, Reizbarkeit und Rückzugsbereitschaft. Die Werte werden lokal unter `qiqi.behavior` gespeichert und in den Systemprompt übernommen. Bei wiederholter direkter Beschimpfung kann Qiqi abhängig von den Einstellungen einen zeitlich begrenzten Rückzug auslösen; dieser kann im Charaktermenü jederzeit manuell beendet werden. Die Erkennung ist bewusst regelbasiert und daher keine zuverlässige semantische Emotionserkennung.


### NSFW-Mood (Horny)

In den Einstellungen kann der NSFW-Modus lokal aktiviert werden. Erst dann wird der zusätzliche Mood `horny` im Reaktionsbild-Manager angeboten und dem lokalen Sprachmodell als erlaubte Stimmung mitgegeben. Beim Deaktivieren wird ein aktiver `horny`-Mood auf `neutral` zurückgesetzt. Der Mood steuert die Reaktionsbild-Zuordnung und die Tonalität; er schaltet keine separaten Modellgewichte oder Inhalte frei.


## Persönlichkeit, Systemzeit und automatisches Langzeitgedächtnis (aktualisiert)
Der stabile Charakterkern liegt getrennt vom konkreten Modell in `src/personality.ts`. Das Modell kann ausgetauscht werden, ohne Charakterprofil und Gedächtnisstruktur neu zu schreiben. Bei jeder Nachricht erhält das Modell das lokale Datum, die lokale Uhrzeit, die Tagesphase, die aktuelle Stimmung, Beziehungswerte und die letzten Gesprächsnachrichten. Die Tagesphase verändert nur den Ton leicht und ersetzt nicht den Charakterkern.

Das Modell kann bis zu zwei neue, kurze und langfristig relevante Erinnerungen pro Antwort im JSON-Feld `memoriesToSave` vorschlagen. Diese werden lokal in `localStorage` gespeichert und im Erinnerungsfenster angezeigt/löschbar. Die Extraktion erfolgt durch das lokale Modell und ist nicht fehlerfrei; Vorschläge sollten gelegentlich geprüft werden. Keine Cloud wird dafür verwendet.

## Modell
Standardmodell ist `Qwen3-4B-Q4_K_M` aus `ggml-org/Qwen3-4B-GGUF` (ungefähr 2,5 GB). Der alte 1.7B-Modellbestand bleibt auf dem Gerät erhalten und wird nicht automatisch gelöscht. Nach erfolgreichem Test kann die alte GGUF-Datei manuell entfernt werden. Startkonfiguration: 20 GPU-Layer und 4096 Kontext-Tokens; abhängig von GPU-Speicher und Treiber kann eine niedrigere GPU-Layer-Zahl nötig sein.

## Downloader
Der Downloader prüft, ob der Server HTTP Byte-Ranges anbietet und versucht dann vier parallele Teil-Downloads. Wenn Range-Downloads nicht funktionieren, fällt er auf einen fortsetzbaren Einzel-Download zurück. Die Fortschrittsanzeige meldet übertragene Daten. Parallele Übertragung hängt von Hugging Face/CDN-Unterstützung und der Verbindung ab und garantiert keine höhere Geschwindigkeit.


## Gesprächsstil und NSFW-Modus (Ergänzung)
Der Persönlichkeitsprompt enthält einen lockeren, jungen Umgangston mit natürlicher deutscher Umgangssprache, ohne das im Charakterprofil festgelegte Alter zu ändern. Der NSFW-Schalter steuert jetzt ausführlichere Prompt-Anweisungen für einvernehmliche erwachsene romantische und erotische Gespräche. Die tatsächliche Umsetzung hängt weiterhin von den Fähigkeiten und eingebauten Grenzen des gewählten Sprachmodells ab; ein Prompt kann Modellverhalten nicht vollständig garantieren.
