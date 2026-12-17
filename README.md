# WebToolFK Windows App (`WebToolFKWindowsApp`)

Eigenständige **native Windows-Desktop-Anwendung (Electron)** für den **FitnessKind Studiomanager (`WebToolFK`)**, die **Webseite-Verwaltung**, den **Inhalt-Editor Pro** und den automatisch im Hintergrund verwalteten **E-Mail-Backup-Dienst** – ohne Browser-Sandbox-Einschränkungen.

## Phase 1: Native Windows-Funktionen (`window.FKDesktop`)
- **Direkte Windows-Ordnerstruktur im UI & Menü:** Im E-Mail-Management (`#umMailDesktopBar`) sowie oben im Menü **Dienste & Ordner** lassen sich **Mail-Datenordner** (`%APPDATA%\FitnessKind WebTool\mail-data`), **Mail-Service-Programmordner**, **App-Datenordner**, **App-Programmordner** und der **WebTool-Projektordner** per Klick direkt im Windows Explorer öffnen.
- **Unsichtbarer Hintergrund-Mail-Dienst:** Startet `mail-service/server.js` automatisch im Hintergrund über die gebündelte Node-Runtime (`ELECTRON_RUN_AS_NODE=1` mit `FK_MAIL_DATA_DIR`), prüft Port `8765`, ermöglicht den **1-Klick-Neustart direkt aus dem WebTool** und beendet den Dienst sauber beim Schließen der App.
- **1-Klick-Start des CMD-Assistenten:** Bei Bedarf kann `Mail-Backup-Setup.cmd` direkt aus dem WebTool heraus im eigenen Windows-Setup-Fenster geöffnet werden.
- **Sichere Trennung von Code & Zugangsdaten:** `cloud-config.local.js`, `.mail-config.json` und `.google-tokens.json` werden per `.gitignore` strikt ausgeschlossen und zur Laufzeit automatisch in `%APPDATA%\FitnessKind WebTool` gespeichert bzw. beim ersten Start einmalig lokal migriert.

## Schnellstart unter Windows
1. Doppelklick auf **`Start-WebTool-Windows.cmd`** (prüft Node.js, installiert beim ersten Start einmalig Electron und startet die Desktop-App).
2. Aktuelle Änderungen aus `..\WebToolFK` übernehmen:
   ```cmd
   npm run sync-web
   ```
3. Fertige `.exe` (NSIS-Installer + Portable) erstellen:
   ```cmd
   npm run build:win
   ```

## Update-Log

- **2026-12-17, ca. 07:30 Uhr CET (Coding Bro):** Coding Bro wertet ab jetzt alle 10 Minuten alle vier FitnessKind-Projekte auf GitHub aus (FitnessKindV6, WebToolFK, WebToolFKWindowsApp, WebAppFKWindowsApp) und gibt Erik eine Zusammenfassung. Ab hier hatte Coding Bro keine neueste Information mehr als die Stände App/WebTool 7-Uhr-Update vom 17.12.2026 und die beiden neu dazugekommenen Windows-Apps. Neue Stände bitte wie bisher mit Zeitstempel hier eintragen, damit die 10-Minuten-Auswertung sie sicher findet.
