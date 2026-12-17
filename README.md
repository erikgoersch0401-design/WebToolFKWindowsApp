# WebToolFK Windows App (`WebToolFKWindowsApp`)

> **Letzter GitHub-Upload:** Zuletzt am **17. Dezember 2026 um 07:43 Uhr (MEZ)** auf GitHub (`origin/main`) hochgeladen – 100 % synchron mit `WebToolFK` und dem neuesten Stand von `FitnessKindV6`.

> **Automatisierter Monitoring- & WhatsApp-Reminder (10-Minuten-Intervall):**  
> Dieses README sowie die READMEs von [`FitnessKindV6`](https://github.com/erikgoersch0401-design/FitnessKindV6), [`WebToolFK`](https://github.com/erikgoersch0401-design/WebToolFK) und [`WebAppFKWindowsApp`](https://github.com/erikgoersch0401-design/WebAppFKWindowsApp) werden alle **10 Minuten** über GitHub ausgelesen, sodass der KI-Bot alle **10 Minuten** eine Status-Erinnerung per **WhatsApp** senden kann.

Eigenständige **native Windows-Desktop-Anwendung (Electron)** für den **FitnessKind Studiomanager (`WebToolFK`)** – funktional 1:1 identisch zur Browser-Version (`index.html`, Webseite-Editor, Inhalt-Editor Pro inklusive aktualisierter WebApp-Vorschau, Nutzer- & Studioverwaltung, Chat- & E-Mail-Management), ergänzt um native Windows-Steuerung ohne CMD-Zwang.

## Einmalige Installation & Start unter Windows
1. **Node.js einmalig installieren:** Mindestens **Node.js 18 LTS** von `https://nodejs.org/de/download` herunterladen und installieren (falls noch nicht auf dem PC vorhanden).
2. **Repository herunterladen / klonen:**
   ```cmd
   git clone https://github.com/erikgoersch0401-design/WebToolFKWindowsApp.git
   ```
   *(Optional die Datei `cloud-config.local.js` aus dem WebTool-Projekt nach `%APPDATA%\FitnessKind WebTool\` legen.)*
3. **App starten (automatische Ersteinrichtung):** Doppelklick auf **`Start-WebTool-Windows.cmd`**.
   - Beim ersten Start prüft das Skript automatisch Node.js, lädt einmalig Electron herunter (`npm install`) und öffnet anschließend das **FitnessKind WebTool** direkt als eigene Windows-App.
   - Danach startet die App per Doppelklick sofort ohne Neuinstallation.
4. **Optional – Fertige `.exe` (Installer & Portable) bauen:**
   ```cmd
   npm.cmd run build:win
   ```
   Erzeugt im Ordner `dist\` den Windows-Installer (`FitnessKind-WebTool-Setup-1.0.0.exe`) und eine direkt ausführbare Portable-Version.

## Phase 1: Native Windows-Funktionen (`window.FKDesktop`)
- **Direkte Windows-Ordnerstruktur im UI & Menü:** Im E-Mail-Management sowie oben im Menü **Dienste & Ordner** lassen sich **Mail-Datenordner** (`%APPDATA%\FitnessKind WebTool\mail-data`), **Mail-Service-Programmordner**, **App-Datenordner**, **App-Programmordner** und der **WebTool-Projektordner** per Klick direkt im Windows Explorer öffnen.
- **Unsichtbarer Hintergrund-Mail-Dienst:** Startet `mail-service/server.js` automatisch unsichtbar im Hintergrund über die gebündelte Node-Runtime (`ELECTRON_RUN_AS_NODE=1` mit `FK_MAIL_DATA_DIR`), bietet den **1-Klick-Neustart direkt aus dem WebTool** und beendet den Dienst sauber beim Schließen der App.
- **1-Klick-Start des CMD-Assistenten:** Bei Bedarf öffnet **Setup-Fenster öffnen** den Assistenten `Mail-Backup-Setup.cmd` im eigenen Windows-Setup-Fenster.
- **Sichere Trennung von Code & Zugangsdaten:** `cloud-config.local.js`, `.mail-config.json` und `.google-tokens.json` sind per `.gitignore` strikt ausgeschlossen und werden getrennt im geschützten `%APPDATA%`-Verzeichnis verwaltet.

## Synchronisation mit `WebToolFK`
Nach Updates am Browser-Projekt übernimmt folgender Befehl alle WebTool- und Mail-Dienst-Dateien 1:1 in `renderer/` und `mail-service/`:
```cmd
npm.cmd run sync-web
```

## Update-Log

- **2026-12-17, ca. 07:30 Uhr CET (Coding Bro):** Coding Bro wertet ab jetzt alle 10 Minuten alle vier FitnessKind-Projekte auf GitHub aus (FitnessKindV6, WebToolFK, WebToolFKWindowsApp, WebAppFKWindowsApp) und gibt Erik eine Zusammenfassung. Ab hier hatte Coding Bro keine neueste Information mehr als die Stände App/WebTool 7-Uhr-Update vom 17.12.2026 und die beiden neu dazugekommenen Windows-Apps. Neue Stände bitte wie bisher mit Zeitstempel hier eintragen, damit die 10-Minuten-Auswertung sie sicher findet.
- [x] 2026-12-17 07:43 Merge mit Coding Bro (`0e8225c`) & vollständiger 1:1-Sync mit `WebToolFK` (`webapp.html`, `webapp-experience.js`, `cloud-sync.js`, Phase-1 `window.FKDesktop` Ordner-/Hintergrund-Mail-Steuerung) inklusive einmaliger Windows-Installationsanleitung und 10-Minuten-Monitoring-Regel auf `origin/main` gepusht.
