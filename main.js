"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { app, BrowserWindow, Menu, Notification, dialog, ipcMain, shell } = require("electron");

const RENDERER_DIR = path.join(__dirname, "renderer");
const MAIL_SERVICE_DIR = path.join(__dirname, "mail-service").replace("app.asar", "app.asar.unpacked");
const WEBTOOL_ROOT_CANDIDATE = path.resolve(__dirname, "..", "WebToolFK");
const PREFERRED_PORT = 47810;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".glb": "model/gltf-binary",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon"
};

let mainWindow = null;
let staticServer = null;
let staticBaseUrl = "";
let mailServiceChild = null;
let mailServiceState = { running: false, external: false, port: 8765, lastError: "" };

function getMailDataDir() {
  return path.join(app.getPath("userData"), "mail-data");
}

function getResolvedWebtoolDir() {
  try {
    if (fs.existsSync(WEBTOOL_ROOT_CANDIDATE)) return WEBTOOL_ROOT_CANDIDATE;
  } catch (_) {}
  return __dirname;
}

function ensureWritableMailDataMigrated() {
  const mailDataDir = getMailDataDir();
  try {
    fs.mkdirSync(mailDataDir, { recursive: true });
    const neighborMailDir = path.join(WEBTOOL_ROOT_CANDIDATE, "mail-service");
    if (fs.existsSync(neighborMailDir)) {
      for (const fileName of [".mail-config.json", ".google-tokens.json"]) {
        const src = path.join(neighborMailDir, fileName);
        const dst = path.join(mailDataDir, fileName);
        if (!fs.existsSync(dst) && fs.existsSync(src)) {
          fs.copyFileSync(src, dst);
        }
      }
    }
  } catch (_) {}
  return mailDataDir;
}

function resolveLocalCloudConfigPath() {
  const candidates = [
    path.join(app.getPath("userData"), "cloud-config.local.js"),
    path.join(RENDERER_DIR, "cloud-config.local.js"),
    path.join(WEBTOOL_ROOT_CANDIDATE, "app", "cloud-config.local.js")
  ];
  return candidates.find(p => {
    try { return fs.existsSync(p); } catch (_) { return false; }
  }) || "";
}

function createStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const rawUrl = String(req.url || "/").split("?")[0];
      let relPath = decodeURIComponent(rawUrl);
      if (relPath === "/") relPath = "/index.html";

      if (relPath === "/cloud-config.local.js") {
        const cfgPath = resolveLocalCloudConfigPath();
        if (cfgPath) {
          res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-store" });
          return fs.createReadStream(cfgPath).pipe(res);
        }
        res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8" });
        return res.end("// Keine lokale cloud-config.local.js hinterlegt.");
      }

      const safePath = path.resolve(RENDERER_DIR, relPath.replace(/^\/+/, ""));
      if (safePath !== RENDERER_DIR && !safePath.startsWith(RENDERER_DIR + path.sep)) {
        res.writeHead(403);
        return res.end("Forbidden");
      }
      fs.stat(safePath, (err, st) => {
        if (err || !st.isFile()) {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          return res.end("Datei nicht gefunden");
        }
        const ext = path.extname(safePath).toLowerCase();
        res.writeHead(200, {
          "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
          "Cache-Control": "no-cache"
        });
        fs.createReadStream(safePath).pipe(res);
      });
    });

    const onError = err => {
      if (err && err.code === "EADDRINUSE") {
        server.listen(0, "127.0.0.1", () => {
          const addr = server.address();
          resolve({ server, url: `http://127.0.0.1:${addr.port}` });
        });
      } else {
        reject(err);
      }
    };
    server.once("error", onError);
    server.listen(PREFERRED_PORT, "127.0.0.1", () => {
      server.removeListener("error", onError);
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function checkPort8765Alive() {
  return new Promise(resolve => {
    const req = http.get("http://127.0.0.1:8765/api/mail/status", { timeout: 900 }, res => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.on("timeout", () => { req.destroy(); resolve(false); });
    req.on("error", () => resolve(false));
  });
}

async function waitUntilPort8765Alive(timeoutMs = 2500) {
  const deadline = Date.now() + Number(timeoutMs || 2500);
  while (Date.now() < deadline) {
    if (await checkPort8765Alive()) return true;
    await new Promise(r => setTimeout(r, 200));
  }
  return await checkPort8765Alive();
}

function emitStatusToRenderer() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("fk-desktop:status-changed", {
      appUrl: staticBaseUrl,
      mailService: mailServiceState
    });
  }
}

async function startMailServiceInBackground() {
  const mailDataDir = ensureWritableMailDataMigrated();
  const alreadyAlive = await checkPort8765Alive();
  if (alreadyAlive) {
    mailServiceState = { running: true, external: true, port: 8765, lastError: "" };
    emitStatusToRenderer();
    return mailServiceState;
  }
  const serverScript = path.join(MAIL_SERVICE_DIR, "server.js");
  if (!fs.existsSync(serverScript)) {
    mailServiceState = { running: false, external: false, port: 8765, lastError: "mail-service/server.js fehlt" };
    emitStatusToRenderer();
    return mailServiceState;
  }
  const child = spawn(process.execPath, [serverScript], {
    cwd: MAIL_SERVICE_DIR,
    windowsHide: true,
    env: Object.assign({}, process.env, {
      ELECTRON_RUN_AS_NODE: "1",
      FK_MAIL_DATA_DIR: mailDataDir
    }),
    stdio: ["ignore", "pipe", "pipe"]
  });
  mailServiceChild = child;
  mailServiceState = { running: false, external: false, port: 8765, lastError: "" };
  child.stderr.on("data", buf => {
    mailServiceState.lastError = String(buf || "").trim().slice(0, 300);
  });
  child.on("exit", code => {
    if (mailServiceChild === child) mailServiceChild = null;
    mailServiceState = {
      running: false,
      external: false,
      port: 8765,
      lastError: code ? `Mail-Dienst beendet (Code ${code})` : mailServiceState.lastError
    };
    emitStatusToRenderer();
  });
  const alive = await waitUntilPort8765Alive(2500);
  if (mailServiceChild === child) {
    mailServiceState = {
      running: alive,
      external: false,
      port: 8765,
      lastError: alive ? "" : mailServiceState.lastError
    };
    emitStatusToRenderer();
  }
  return mailServiceState;
}

function stopMailServiceChild() {
  if (mailServiceChild && !mailServiceChild.killed) {
    try { mailServiceChild.kill(); } catch (_) {}
    mailServiceChild = null;
  }
}

function openMailSetupCmdWindow() {
  const cmdPath = path.join(MAIL_SERVICE_DIR, "Mail-Backup-Setup.cmd");
  if (!fs.existsSync(cmdPath)) {
    return { ok: false, error: "Mail-Backup-Setup.cmd wurde im Mail-Service-Ordner nicht gefunden." };
  }
  const mailDataDir = ensureWritableMailDataMigrated();
  const envCopy = Object.assign({}, process.env, { FK_MAIL_DATA_DIR: mailDataDir });
  delete envCopy.ELECTRON_RUN_AS_NODE;
  const child = spawn("cmd.exe", ["/c", "start", "\"FitnessKind Mail-Setup\"", cmdPath], {
    cwd: MAIL_SERVICE_DIR,
    env: envCopy,
    windowsHide: false,
    detached: true,
    stdio: "ignore"
  });
  child.unref();
  return { ok: true };
}

function isAllowedPopupUrl(urlStr) {
  if (!urlStr || urlStr === "about:blank") return true;
  if (staticBaseUrl && urlStr.startsWith(staticBaseUrl)) return true;
  return /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(urlStr) ||
    /^https:\/\/accounts\.google\.com\//i.test(urlStr);
}

function buildAppMenu() {
  const template = [
    {
      label: "FitnessKind WebTool",
      submenu: [
        { label: "Neu laden", accelerator: "CmdOrCtrl+R", click: () => mainWindow && mainWindow.reload() },
        { type: "separator" },
        { label: "Beenden", accelerator: "Alt+F4", click: () => app.quit() }
      ]
    },
    {
      label: "Dienste & Ordner",
      submenu: [
        {
          label: "E-Mail-Backup-Dienst neu starten",
          click: async () => {
            stopMailServiceChild();
            await new Promise(r => setTimeout(r, 150));
            await startMailServiceInBackground();
            if (Notification.isSupported()) {
              new Notification({ title: "FitnessKind WebTool", body: "E-Mail-Dienst auf Port 8765 wurde neu gestartet." }).show();
            }
          }
        },
        {
          label: "Mail-Backup-Setup (CMD-Assistent) öffnen",
          click: () => { openMailSetupCmdWindow(); }
        },
        {
          label: "Google-Anmeldung lokal starten (8765)",
          click: () => shell.openExternal("http://localhost:8765/oauth/google/start")
        },
        { type: "separator" },
        { label: "Mail-Datenordner öffnen (Konfiguration & Tokens)", click: () => shell.openPath(ensureWritableMailDataMigrated()) },
        { label: "Mail-Service-Programmordner öffnen", click: () => shell.openPath(MAIL_SERVICE_DIR) },
        { label: "App-Datenordner öffnen", click: () => shell.openPath(app.getPath("userData")) },
        { label: "App-Programmordner öffnen", click: () => shell.openPath(__dirname) },
        { label: "WebTool-Projektordner öffnen", click: () => shell.openPath(getResolvedWebtoolDir()) }
      ]
    },
    {
      label: "Ansicht",
      submenu: [
        { role: "togglefullscreen", label: "Vollbild" },
        { role: "toggleDevTools", label: "Entwicklertools" }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1120,
    minHeight: 720,
    title: "FitnessKind WebTool",
    backgroundColor: "#14141c",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  mainWindow.loadURL(`${staticBaseUrl}/index.html`);
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedPopupUrl(url)) {
      return { action: "allow" };
    }
    shell.openExternal(url).catch(() => {});
    return { action: "deny" };
  });
  mainWindow.on("closed", () => { mainWindow = null; });
}

ipcMain.handle("fk-desktop:status", () => ({
  isNativeDesktop: true,
  appUrl: staticBaseUrl,
  appDir: __dirname,
  userDataDir: app.getPath("userData"),
  mailDataDir: ensureWritableMailDataMigrated(),
  mailServiceDir: MAIL_SERVICE_DIR,
  webtoolDir: getResolvedWebtoolDir(),
  mailService: mailServiceState
}));

ipcMain.handle("fk-desktop:restart-mail-service", async () => {
  stopMailServiceChild();
  await new Promise(r => setTimeout(r, 150));
  return await startMailServiceInBackground();
});

ipcMain.handle("fk-desktop:open-folder", async (_ev, target) => {
  const mailDataDir = ensureWritableMailDataMigrated();
  const folderMap = {
    mail: mailDataDir,
    mailService: MAIL_SERVICE_DIR,
    data: app.getPath("userData"),
    app: __dirname,
    webtool: getResolvedWebtoolDir(),
    downloads: app.getPath("downloads")
  };
  const dir = folderMap[target] || __dirname;
  try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
  return await shell.openPath(dir);
});

ipcMain.handle("fk-desktop:open-mail-setup-cmd", () => {
  return openMailSetupCmdWindow();
});

ipcMain.handle("fk-desktop:pick-folder", async (_ev, options) => {
  const opts = options && typeof options === "object" ? options : {};
  const res = await dialog.showOpenDialog(mainWindow || undefined, {
    title: String(opts.title || "Ordner auswählen"),
    defaultPath: opts.defaultPath ? String(opts.defaultPath) : __dirname,
    properties: ["openDirectory"]
  });
  return res.canceled ? "" : (res.filePaths && res.filePaths[0]) || "";
});

ipcMain.handle("fk-desktop:notify", (_ev, payload) => {
  if (Notification.isSupported() && payload && payload.title) {
    new Notification({ title: String(payload.title), body: String(payload.body || "") }).show();
    return true;
  }
  return false;
});

ipcMain.handle("fk-desktop:open-external", async (_ev, url) => {
  if (/^https?:\/\//i.test(String(url || ""))) {
    await shell.openExternal(String(url));
    return true;
  }
  return false;
});

app.whenReady().then(async () => {
  if (process.platform === "win32") {
    app.setAppUserModelId("de.fitnesskind.webtool.desktop");
  }
  ensureWritableMailDataMigrated();
  const srv = await createStaticServer();
  staticServer = srv.server;
  staticBaseUrl = srv.url;
  buildAppMenu();
  createWindow();
  startMailServiceInBackground().catch(() => {});
});

app.on("before-quit", () => {
  stopMailServiceChild();
  if (staticServer) {
    try { staticServer.close(); } catch (_) {}
    staticServer = null;
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
