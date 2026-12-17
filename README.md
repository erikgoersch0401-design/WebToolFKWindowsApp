# WebToolFK Windows App (`WebToolFKWindowsApp`)

> **Letzter GitHub-Upload:** Zuletzt am **17. Dezember 2026 um 10:26 Uhr (MEZ)** auf GitHub (`origin/main`) hochgeladen – finaler Synchron-Push als **FitnessKind Studio Manager** mit transparentem Splashscreen („FitnessKind · STUDIO MANAGER“), automatischer `%APPDATA%`-Migration, Update-Meldung mit Zahlen-Counter, Energie-Wellen-Ladebalken ohne Zeitlogik und bestandenem gepacktem `--smoke-test`.

> **Automatisierter Monitoring- & WhatsApp-Reminder (10-Minuten-Intervall):**  
> Dieses README sowie die READMEs von [`FitnessKindV6`](https://github.com/erikgoersch0401-design/FitnessKindV6), [`WebToolFK`](https://github.com/erikgoersch0401-design/WebToolFK) und [`WebAppFKWindowsApp`](https://github.com/erikgoersch0401-design/WebAppFKWindowsApp) werden alle **10 Minuten** über GitHub ausgelesen, sodass der KI-Bot alle **10 Minuten** eine Status-Erinnerung per **WhatsApp** senden kann.

Eigenständige **native Windows-Desktop-Anwendung (Electron)** für den **FitnessKind Studio Manager (`WebToolFK`)** – funktional 1:1 identisch zur Browser-Version (`index.html`, Webseite-Editor, Inhalt-Editor Pro inklusive aktualisierter WebApp-Vorschau, Nutzer- & Studioverwaltung, Chat- & E-Mail-Management), ergänzt um native Windows-Steuerung ohne CMD-Zwang.

## So startest du es
- **Richtiger Desktop-Ordner:** Öffne auf deinem PC den Ordner **`WebToolFKWindowsApp`** *(Wichtig: **nicht** den alten Entwurfsordner `FitnessKind-WebTool-Windows` und **nicht** `mail-service\setup-wizard.js` – letzteres ist nur der E-Mail-Konfigurationsassistent).*
- **Option 1 – Richtig auf Windows installieren (empfohlen):** Doppelklick auf **`Setup-Installieren.cmd`** (oder direkt auf **`dist\FitnessKind-Studio-Manager-Setup-1.0.0.exe`**). Damit startet der Standard-Windows-Setup-Assistent. Nach der Installation findest du das Programm **FitnessKind Studio Manager** dauerhaft auf dem **Desktop** und im **Startmenü → FitnessKind**.
- **Option 2 – Direkt ohne Installation starten:** Doppelklick auf **`Start-WebTool-Windows.cmd`** direkt im Ordner **`WebToolFKWindowsApp`** (startet sofort `dist\win-unpacked\FitnessKind Studio Manager.exe`, falls gebaut, bzw. richtet die lokale Laufzeit einmalig ein und hält bei Fehlern sauber an).

## Einmalige Installation & Start unter Windows
### Variante A – Standard Windows Setup-Assistent (empfohlen)
1. **Setup direkt starten:** Doppelklick auf **`Setup-Installieren.cmd`** (oder direkt `dist\FitnessKind-Studio-Manager-Setup-1.0.0.exe` starten, falls bereits gebaut).
2. **Standard-Setup-Bildschirme durchklicken:** Sprache wählen (Deutsch/Englisch), Willkommen-Bildschirm, Lizenz-/Nutzungshinweis annehmen, Installationsordner wählen und Desktop- sowie Startmenü-Verknüpfungen (`FitnessKind Studio Manager`) anlegen.
3. **Automatischer Abschluss & Deinstallation:** Die App startet direkt mit dem transparenten Splashscreen (`splash.html` / `build/splash-emblem.png`), eigenem Windows-Icon (`build\icon.ico`) und lässt sich regulär über **Windows Apps & Features** sauber deinstallieren.
   *(Optional die Datei `cloud-config.local.js` über das App-Menü **FitnessKind Studio Manager → Cloud-Konfiguration importieren…** auswählen oder nach `%APPDATA%\FitnessKind Studio Manager\` legen; bestehende Daten aus `%APPDATA%\FitnessKind WebTool` werden automatisch migriert.)*

### Variante B – Direktstart aus dem Quellordner / GitHub Actions Build
1. **Node.js einmalig installieren:** Mindestens **Node.js 18 LTS / 20 LTS** von `https://nodejs.org/de/download` herunterladen und installieren (falls noch nicht auf dem PC vorhanden).
2. **Repository herunterladen / klonen:**
   ```cmd
   git clone https://github.com/erikgoersch0401-design/WebToolFKWindowsApp.git
   ```
3. **App oder Setup lokal erzeugen:**
   - Doppelklick auf **`Start-WebTool-Windows.cmd`** (prüft Node.js, richtet Electron ein und startet direkt) **oder**
   - **`npm.cmd run build:win`** (erzeugt `dist\FitnessKind-Studio-Manager-Setup-1.0.0.exe`; automatische CI-Builds laufen ebenfalls über `.github/workflows/build-windows-setup.yml`).

## Phase 1: Native Windows-Funktionen (`window.FKDesktop`)
- **Direkte Windows-Ordnerstruktur im UI & Menü:** Im E-Mail-Management sowie oben im Menü **Dienste & Ordner** lassen sich **Mail-Datenordner** (`%APPDATA%\FitnessKind Studio Manager\mail-data`), **Mail-Service-Programmordner**, **App-Datenordner**, **App-Programmordner** und der **WebTool-Projektordner** per Klick direkt im Windows Explorer öffnen.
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
- [x] 2026-12-17 08:16 Produktives Windows-Desktop-Upgrade & Standard-NSIS-Setup abgeschlossen: Multi-Auflösungs-Icon (`build/icon.ico`), NSIS-Assistentengrafiken (`installerSidebar.bmp`, `installerHeader.bmp`, `license.txt`), `Setup-Installieren.cmd`, `rcedit`-`afterPack`-Hook, nativer Startup-Splashscreen (`splash.html`), Single-Instance-Lock, Fensterzustands-Persistenz (`window-state.json`), gepackter Static-Server (`app.asar` + `app.asar.unpacked` mit `HEAD`/`Range 206`), Berechtigungs- & Kontextmenü-Integration, `cloud-config.local.js`-Import-Menü, GitHub-Actions-Workflow (`.github/workflows/build-windows-setup.yml`) sowie erfolgreicher Build (`FitnessKind-WebTool-Setup-1.0.0.exe`) und verifizierter `--smoke-test` der gepackten `.exe` (`ok: true`, `mailServiceRunning: true`, `httpErrors: []`).
- [x] 2026-12-17 08:26 `Start-WebTool-Windows.cmd` gehärtet (direkter Start der gebauten `dist\win-unpacked\FitnessKind WebTool.exe` mit Fallback & Fehler-Pause) und `## So startest du es`-Anleitung inklusive Abgrenzung zu `FitnessKind-WebTool-Windows` und `setup-wizard.js` ganz oben im `README.md` ergänzt.
- [x] 2026-12-17 08:43 Cloud-Key-Problem in installierten Windows-Apps behoben & App-Updater ergänzt: Automatische Migration/Erkennung von `cloud-config.local.js` und `mail-data` auch aus `Desktop\WebToolFK` nach `%APPDATA%`, neue IPC-Methoden `saveCloudApiKey`, `checkForUpdates` (ignoriert reine README-Commits) und `installAppUpdate` in `main.js`/`preload.js`, Burger-Menü **Cloud-Key & App-Updater** + Menüpunkt **Nach Updates suchen…**, `build-meta.json`-Tracking, vollständiger Neu-Build (`FitnessKind-WebTool-Setup-1.0.0.exe`) sowie gepackter Live-Smoke-Test bestanden (`ok: true`, `updaterDomOk: true`, `mailServiceRunning: true`, `httpErrors: []`).
- [x] 2026-12-17 08:53 Einheitliches neues FitnessKind-Desktop- & Setup-Icon (Schild mit Hantel & Glühbirne, synchron zu Android `FitnessKindV6` und `WebAppFKWindowsApp`) in `build\icon.ico`, `build\icon.png`, `build\installerSidebar.bmp` und `build\installerHeader.bmp` eingebunden, `FitnessKind-WebTool-Setup-1.0.0.exe` neu gebaut (`425.686.083` Bytes) und per `--smoke-test` verifiziert (`ok: true`, `updaterDomOk: true`, `mailServiceRunning: true`, `httpErrors: []`).
- [x] 2026-12-17 09:07 Updater-Position im `#sideMenu` direkt unter **Hilfe & Informationen** sowie Echtzeit-Fortschrittsbalken mit Restzeit-Anzeige (`onUpdateProgress` / `fk-desktop:update-progress` in `main.js` & `preload.js`) nachgezogen, `renderer/` per SHA-256 1:1 mit `WebToolFK` synchronisiert, `FitnessKind-WebTool-Setup-1.0.0.exe` neu gebaut (`425.689.262` Bytes) und per gepacktem `--smoke-test` verifiziert (`ok: true`, `domOk: true`, `updaterDomOk: true`, `menuPlacementOk: true`, `progressBarOk: true`, `mailServiceRunning: true`, `httpErrors: []`).
- [x] 2026-12-17 09:58 **Desktop-Name umgesetzt:** Windows-Anwendung, Verknüpfungen, Installer und `%APPDATA%`-Migration (`migrateLegacyUserDataDir()`) auf **FitnessKind Studio Manager** umgestellt.
- [x] 2026-12-17 09:30 Native Startanimation (`splash.html` / `splash-preload.js`, lautlos, ohne Desktop-Vorspann & ohne doppeltes „Studio Manager“) mit Blitz-Zündung, Glühbirnen-Flash, Funken, **FitnessKind** + roter Leuchtlinie + **STUDIOMANAGEMENT** und rotem Energie-Ladebalken umgesetzt; Zeit-/Restzeitlogik im Updater komplett entfernt (`onUpdateProgress`), automatische Update-Prüfung mit Windows-Benachrichtigung, Banner (`#wtUpdateBanner`) und Zahlen-Counter (`updateCount` / `onUpdateAvailable` in `main.js` & `preload.js`) eingebaut, `FitnessKind-WebTool-Setup-1.0.0.exe` neu gebaut (`425.694.047` Bytes) und per `--smoke-test` verifiziert (`ok: true`, `domOk: true`, `updaterDomOk: true`, `menuPlacementOk: true`, `progressBarOk: true`, `updateCounterOk: true`, `mailServiceRunning: true`, `httpErrors: []`).
- [x] 2026-12-17 09:58 Transparenter Splashscreen (`splash.html` / `main.js` mit `transparent: true`, `hasShadow: false`, `backgroundColor: "#00000000"`, freigestelltem `build/splash-emblem.png` ohne Rahmenbox und Untertitel **STUDIO MANAGER**) sowie vollständige Umbenennung auf **FitnessKind Studio Manager** (`package.json`, `Setup-Installieren.cmd`, `Start-WebTool-Windows.cmd`, `.github/workflows/build-windows-setup.yml`, inklusive `migrateLegacyUserDataDir()` aus `%APPDATA%\FitnessKind WebTool`) umgesetzt; `FitnessKind-Studio-Manager-Setup-1.0.0.exe` neu gebaut (`425.848.440` Bytes) und per gepacktem `--smoke-test` verifiziert (`ok: true`, `app: "FitnessKind Studio Manager"`, `domOk: true`, `updaterDomOk: true`, `menuPlacementOk: true`, `progressBarOk: true`, `updateCounterOk: true`, `splashAssetOk: true`, `mailServiceRunning: true`, `httpErrors: []`).
- [x] 2026-12-17 10:26 Finaler GitHub-Push aller vier Repositories (`FitnessKindV6`, `WebToolFK`, `WebToolFKWindowsApp`, `WebAppFKWindowsApp`) sauber verifiziert und synchron mit aktuellem Zeitstempel hochgeladen.
