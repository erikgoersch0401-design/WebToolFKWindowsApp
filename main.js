"use strict";

const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile, spawn } = require("child_process");
const { app, BrowserWindow, Menu, Notification, dialog, ipcMain, nativeImage, screen, session, shell } = require("electron");

const IS_SMOKE_TEST = process.argv.includes("--smoke-test");
const RENDERER_DIR = path.join(__dirname, "renderer");
const UNPACKED_RENDERER_DIR = RENDERER_DIR.replace("app.asar", "app.asar.unpacked");
const MAIL_SERVICE_DIR = path.join(__dirname, "mail-service").replace("app.asar", "app.asar.unpacked");
const APP_ICON_PNG = path.join(__dirname, "build", "icon.png");
const WEBTOOL_ROOT_CANDIDATE = path.resolve(__dirname, "..", "WebToolFK");
const REPO_SLUG = "erikgoersch0401-design/WebToolFKWindowsApp";
const SETUP_PREFIX = "FitnessKind-Studio-Manager-Setup-";
const PREFERRED_PORT = 47810;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".bin": "application/octet-stream",
  ".wasm": "application/wasm",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".ico": "image/x-icon",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8"
};

let mainWindow = null;
let splashWindow = null;
let staticServer = null;
let staticBaseUrl = "";
let mailServiceChild = null;
let mailServiceState = { running: false, external: false, port: 8765, lastError: "" };
let localHttpErrors = [];
let cachedAppIcon = null;
let splashCreatedAt = 0;
let updateCheckTimer = null;
let lastNotifiedUpdateCommit = "";
let latestUpdateCheckResult = null;

if (!IS_SMOKE_TEST) {
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
  } else {
    app.on("second-instance", () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        if (!mainWindow.isVisible()) mainWindow.show();
        mainWindow.focus();
      } else if (splashWindow && !splashWindow.isDestroyed()) {
        splashWindow.focus();
      }
    });
  }
}

function getWindowIcon() {
  if (cachedAppIcon) return cachedAppIcon;
  try {
    if (fs.existsSync(APP_ICON_PNG)) {
      const img = nativeImage.createFromPath(APP_ICON_PNG);
      if (img && !img.isEmpty()) {
        cachedAppIcon = img;
        return cachedAppIcon;
      }
    }
  } catch (_) {}
  return undefined;
}

function getAppInstallDir() {
  return app.isPackaged ? path.dirname(process.execPath) : __dirname;
}

function getMailDataDir() {
  return path.join(app.getPath("userData"), "mail-data");
}

function getWindowStatePath() {
  return path.join(app.getPath("userData"), "window-state.json");
}

function getWebtoolRootCandidates() {
  const candidates = [WEBTOOL_ROOT_CANDIDATE];
  try {
    candidates.push(path.join(app.getPath("desktop"), "WebToolFK"));
  } catch (_) {}
  return Array.from(new Set(candidates));
}

function getLocalDesktopRepoCandidates() {
  const candidates = [];
  if (!app.isPackaged) candidates.push(__dirname);
  try {
    candidates.push(path.join(app.getPath("desktop"), "WebToolFKWindowsApp"));
  } catch (_) {}
  return Array.from(new Set(candidates));
}

function getResolvedLocalRepoDir() {
  return getLocalDesktopRepoCandidates().find(dir => {
    try { return fs.existsSync(path.join(dir, ".git")) && fs.existsSync(path.join(dir, "package.json")); } catch (_) { return false; }
  }) || "";
}

function getResolvedWebtoolDir() {
  const found = getWebtoolRootCandidates().find(dir => {
    try { return fs.existsSync(dir); } catch (_) { return false; }
  });
  return found || getAppInstallDir();
}

function migrateLegacyUserDataDir() {
  try {
    const newDir = app.getPath("userData");
    const legacyDir = path.join(app.getPath("appData"), "FitnessKind WebTool");
    if (legacyDir === newDir || !fs.existsSync(legacyDir)) return;
    fs.mkdirSync(newDir, { recursive: true });
    for (const fileName of ["cloud-config.local.js", "window-state.json"]) {
      const src = path.join(legacyDir, fileName);
      const dst = path.join(newDir, fileName);
      if (!fs.existsSync(dst) && fs.existsSync(src)) {
        fs.copyFileSync(src, dst);
      }
    }
    const legacyMailDir = path.join(legacyDir, "mail-data");
    const newMailDir = getMailDataDir();
    if (fs.existsSync(legacyMailDir)) {
      fs.mkdirSync(newMailDir, { recursive: true });
      for (const fileName of [".mail-config.json", ".google-tokens.json"]) {
        const src = path.join(legacyMailDir, fileName);
        const dst = path.join(newMailDir, fileName);
        if (!fs.existsSync(dst) && fs.existsSync(src)) {
          fs.copyFileSync(src, dst);
        }
      }
    }
  } catch (_) {}
}

function ensureWritableMailDataMigrated() {
  const mailDataDir = getMailDataDir();
  try {
    fs.mkdirSync(mailDataDir, { recursive: true });
    const legacyMailDir = path.join(app.getPath("appData"), "FitnessKind WebTool", "mail-data");
    const sourceMailDirs = [
      legacyMailDir,
      ...getWebtoolRootCandidates().map(dir => path.join(dir, "mail-service"))
    ];
    for (const neighborMailDir of sourceMailDirs) {
      if (!fs.existsSync(neighborMailDir)) continue;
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
  const userCfg = path.join(app.getPath("userData"), "cloud-config.local.js");
  const legacyCfg = path.join(app.getPath("appData"), "FitnessKind WebTool", "cloud-config.local.js");
  const directCandidates = [
    userCfg,
    legacyCfg,
    path.join(getAppInstallDir(), "cloud-config.local.js"),
    path.join(RENDERER_DIR, "cloud-config.local.js"),
    ...getWebtoolRootCandidates().map(dir => path.join(dir, "app", "cloud-config.local.js"))
  ];
  const found = directCandidates.find(p => {
    try { return fs.existsSync(p); } catch (_) { return false; }
  }) || "";
  if (found && found !== userCfg) {
    try {
      if (!fs.existsSync(userCfg)) {
        fs.mkdirSync(path.dirname(userCfg), { recursive: true });
        fs.copyFileSync(found, userCfg);
      }
    } catch (_) {}
  }
  return found;
}

function getLiveRendererDir() {
  try {
    const dir = path.join(app.getPath("userData"), "live-renderer");
    if (fs.existsSync(path.join(dir, "index.html"))) return dir;
  } catch (_) {}
  return "";
}

function resolveSafeRendererFile(relPath) {
  const cleaned = String(relPath || "").replace(/^\/+/, "");
  const liveDir = getLiveRendererDir();
  const bases = [];
  if (liveDir) bases.push(liveDir);
  if (UNPACKED_RENDERER_DIR !== RENDERER_DIR) bases.push(UNPACKED_RENDERER_DIR);
  bases.push(RENDERER_DIR);

  for (const base of bases) {
    const candidate = path.resolve(base, cleaned);
    if (candidate !== base && !candidate.startsWith(base + path.sep)) {
      return { forbidden: true, filePath: "" };
    }
    try {
      const st = fs.statSync(candidate);
      if (st.isFile()) {
        return { forbidden: false, filePath: candidate, stat: st };
      }
    } catch (_) {}
  }
  return { forbidden: false, filePath: "" };
}

function recordHttpError(method, urlPath, code, detail) {
  if (localHttpErrors.length < 50) {
    localHttpErrors.push({ method, url: urlPath, status: code, detail: detail || "" });
  }
}

function createStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const method = String(req.method || "GET").toUpperCase();
      if (method !== "GET" && method !== "HEAD") {
        res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
        return res.end("Method Not Allowed");
      }

      const rawUrl = String(req.url || "/").split("?")[0];
      let relPath = "/";
      try {
        relPath = decodeURIComponent(rawUrl);
      } catch (_) {
        res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
        return res.end("Bad Request");
      }
      if (relPath === "/") relPath = "/index.html";

      if (relPath === "/cloud-config.local.js") {
        const cfgPath = resolveLocalCloudConfigPath();
        if (cfgPath) {
          try {
            const st = fs.statSync(cfgPath);
            res.writeHead(200, {
              "Content-Type": "application/javascript; charset=utf-8",
              "Content-Length": st.size,
              "Cache-Control": "no-store"
            });
            if (method === "HEAD") return res.end();
            const stream = fs.createReadStream(cfgPath);
            stream.on("error", () => { if (!res.headersSent) res.writeHead(500); res.end(); });
            return stream.pipe(res);
          } catch (_) {}
        }
        const stub = Buffer.from("// Keine lokale cloud-config.local.js hinterlegt.\n", "utf8");
        res.writeHead(200, {
          "Content-Type": "application/javascript; charset=utf-8",
          "Content-Length": stub.length,
          "Cache-Control": "no-store"
        });
        return method === "HEAD" ? res.end() : res.end(stub);
      }

      const resolved = resolveSafeRendererFile(relPath);
      if (resolved.forbidden) {
        recordHttpError(method, rawUrl, 403, "Path traversal blocked");
        res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
        return res.end("Forbidden");
      }
      if (!resolved.filePath || !resolved.stat) {
        recordHttpError(method, rawUrl, 404, "Not found");
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        return res.end("Datei nicht gefunden");
      }

      const filePath = resolved.filePath;
      const totalSize = resolved.stat.size;
      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || "application/octet-stream";
      const rangeHeader = req.headers && req.headers.range ? String(req.headers.range) : "";

      if (rangeHeader) {
        const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
        if (!match) {
          res.writeHead(416, { "Content-Range": `bytes */${totalSize}` });
          return res.end();
        }
        let start = match[1] ? parseInt(match[1], 10) : 0;
        let end = match[2] ? parseInt(match[2], 10) : totalSize - 1;
        if (!match[1] && match[2]) {
          const suffixLen = parseInt(match[2], 10);
          start = Math.max(0, totalSize - suffixLen);
          end = totalSize - 1;
        }
        if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= totalSize) {
          res.writeHead(416, { "Content-Range": `bytes */${totalSize}` });
          return res.end();
        }
        end = Math.min(end, totalSize - 1);
        const chunkSize = (end - start) + 1;
        res.writeHead(206, {
          "Content-Type": contentType,
          "Content-Length": chunkSize,
          "Content-Range": `bytes ${start}-${end}/${totalSize}`,
          "Accept-Ranges": "bytes",
          "Cache-Control": "no-cache"
        });
        if (method === "HEAD") return res.end();
        const stream = fs.createReadStream(filePath, { start, end });
        stream.on("error", err => {
          recordHttpError(method, rawUrl, 500, err && err.message);
          if (!res.headersSent) res.writeHead(500);
          res.end();
        });
        return stream.pipe(res);
      }

      res.writeHead(200, {
        "Content-Type": contentType,
        "Content-Length": totalSize,
        "Accept-Ranges": "bytes",
        "Cache-Control": "no-cache"
      });
      if (method === "HEAD") return res.end();
      const stream = fs.createReadStream(filePath);
      stream.on("error", err => {
        recordHttpError(method, rawUrl, 500, err && err.message);
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
      stream.pipe(res);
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

async function waitUntilPort8765Alive(timeoutMs = 3000) {
  const deadline = Date.now() + Number(timeoutMs || 3000);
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
  const alive = await waitUntilPort8765Alive(3000);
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

function buildCloudConfigFileContent(apiKey) {
  const cfg = {
    apiKey: String(apiKey || "").trim(),
    authDomain: "fitnessapp-c2e81.firebaseapp.com",
    projectId: "fitnessapp-c2e81",
    storageBucket: "fitnessapp-c2e81.firebasestorage.app",
    messagingSenderId: "528142173067",
    appId: "1:528142173067:web:fitnesskind-webapp"
  };
  return "window.FITNESSKIND_CLOUD_CONFIG = " + JSON.stringify(cfg, null, 2) + ";\n";
}

function saveCloudApiKey(rawKey) {
  const clean = String(rawKey || "").trim().replace(/^["']+|["']+$/g, "").trim();
  if (!clean || clean === "YOUR_FIREBASE_WEB_API_KEY" || /[\r\n]/.test(clean)) {
    return { ok: false, error: "Bitte einen gültigen Firebase Web API-Key eingeben." };
  }
  const dstDir = app.getPath("userData");
  fs.mkdirSync(dstDir, { recursive: true });
  const dst = path.join(dstDir, "cloud-config.local.js");
  fs.writeFileSync(dst, buildCloudConfigFileContent(clean), "utf8");
  return { ok: true, path: dst };
}

function execFilePromise(file, args, options = {}) {
  return new Promise(resolve => {
    execFile(file, args, Object.assign({ windowsHide: true, timeout: 60000, maxBuffer: 4 * 1024 * 1024 }, options), (err, stdout, stderr) => {
      resolve({
        ok: !err,
        code: err && typeof err.code === "number" ? err.code : (err ? 1 : 0),
        stdout: String(stdout || ""),
        stderr: String(stderr || "")
      });
    });
  });
}

function resolveGhCli() {
  const candidates = [
    "C:\\Program Files\\GitHub CLI\\gh.exe",
    "C:\\Program Files (x86)\\GitHub CLI\\gh.exe",
    "gh"
  ];
  for (const c of candidates) {
    if (c === "gh" || fs.existsSync(c)) return c;
  }
  return "";
}

function readLocalBuildMeta() {
  let meta = { version: app.getVersion(), commit: "", webtoolCommit: "", builtAt: "" };
  try {
    const raw = fs.readFileSync(path.join(__dirname, "build-meta.json"), "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") meta = Object.assign(meta, parsed);
  } catch (_) {}
  if (!meta.commit) {
    const repoDir = getResolvedLocalRepoDir();
    if (repoDir) {
      try {
        const headRef = fs.readFileSync(path.join(repoDir, ".git", "HEAD"), "utf8").trim();
        if (headRef.startsWith("ref: ")) {
          const refPath = path.join(repoDir, ".git", headRef.slice(5).trim());
          if (fs.existsSync(refPath)) meta.commit = fs.readFileSync(refPath, "utf8").trim();
        } else if (/^[0-9a-f]{40}$/i.test(headRef)) {
          meta.commit = headRef;
        }
      } catch (_) {}
    }
  }
  return meta;
}

async function checkForUpdates() {
  const meta = readLocalBuildMeta();
  const localRepoDir = getResolvedLocalRepoDir();
  const ghExe = resolveGhCli();
  let remoteCommit = "";
  let remoteMessage = "";
  let remoteDate = "";
  let remoteVersion = meta.version || app.getVersion();
  let hasReleaseExe = false;
  let releaseTag = "";

  if (ghExe) {
    const commitRes = await execFilePromise(ghExe, ["api", `repos/${REPO_SLUG}/commits/main`]);
    if (commitRes.ok && commitRes.stdout.trim()) {
      try {
        const cData = JSON.parse(commitRes.stdout);
        remoteCommit = String(cData.sha || "").trim();
        remoteMessage = String((cData.commit && cData.commit.message) || "").split("\n")[0].trim();
        remoteDate = String((cData.commit && cData.commit.committer && cData.commit.committer.date) || "").trim();
      } catch (_) {}
    }
    const pkgRes = await execFilePromise(ghExe, ["api", `repos/${REPO_SLUG}/contents/package.json`]);
    if (pkgRes.ok && pkgRes.stdout.trim()) {
      try {
        const pData = JSON.parse(pkgRes.stdout);
        if (pData && pData.content) {
          const decoded = JSON.parse(Buffer.from(pData.content, "base64").toString("utf8"));
          if (decoded && decoded.version) remoteVersion = String(decoded.version);
        }
      } catch (_) {}
    }
    const relRes = await execFilePromise(ghExe, ["release", "list", "--repo", REPO_SLUG, "--limit", "1", "--json", "tagName"]);
    if (relRes.ok && relRes.stdout.trim()) {
      try {
        const relArr = JSON.parse(relRes.stdout);
        if (Array.isArray(relArr) && relArr[0] && relArr[0].tagName) {
          releaseTag = String(relArr[0].tagName);
          hasReleaseExe = true;
        }
      } catch (_) {}
    }
  }

  if (!remoteCommit && localRepoDir) {
    const lsRes = await execFilePromise("git", ["ls-remote", "origin", "refs/heads/main"], { cwd: localRepoDir });
    if (lsRes.ok && lsRes.stdout.trim()) {
      remoteCommit = lsRes.stdout.trim().split(/\s+/)[0] || "";
    }
  }

  if (!remoteCommit) {
    return {
      ok: false,
      currentVersion: app.getVersion(),
      currentCommit: meta.commit || "",
      error: "GitHub konnte nicht abgefragt werden (gh CLI oder Internet prüfen).",
      releaseUrl: `https://github.com/${REPO_SLUG}`
    };
  }

  let hasUpdate = Boolean(remoteVersion && remoteVersion !== app.getVersion());
  let codeCommitCount = 0;
  if (meta.commit && remoteCommit && meta.commit !== remoteCommit) {
    let codeChanged = true;
    if (ghExe) {
      const cmpRes = await execFilePromise(ghExe, ["api", `repos/${REPO_SLUG}/compare/${meta.commit}...${remoteCommit}`]);
      if (cmpRes.ok && cmpRes.stdout.trim()) {
        try {
          const cmpData = JSON.parse(cmpRes.stdout);
          const files = Array.isArray(cmpData.files) ? cmpData.files : [];
          codeChanged = files.some(f => f && f.filename && !/^(README\.md|\.github\/)/i.test(String(f.filename)));
          const commits = Array.isArray(cmpData.commits) ? cmpData.commits : [];
          codeCommitCount = commits.filter(c => {
            const msg = String((c && c.commit && c.commit.message) || "").split("\n")[0].trim();
            return msg && !/^(docs:\s*update README|Merge\b|Coding Bro)/i.test(msg);
          }).length;
          if (codeChanged && codeCommitCount === 0) {
            codeCommitCount = Number(cmpData.ahead_by) || 1;
          }
        } catch (_) {}
      }
    }
    if (!hasUpdate) hasUpdate = codeChanged;
  }
  const updateCount = hasUpdate ? Math.max(1, codeCommitCount || 1) : 0;
  let checkedAtBerlin = "";
  try {
    checkedAtBerlin = new Date().toLocaleString("de-DE", {
      timeZone: "Europe/Berlin",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    }) + " Uhr (MEZ)";
  } catch (_) {
    checkedAtBerlin = new Date().toISOString();
  }

  return {
    ok: true,
    repo: REPO_SLUG,
    currentVersion: app.getVersion(),
    currentCommit: meta.commit || "",
    currentBuiltAt: meta.builtAt || "",
    remoteVersion,
    remoteCommit,
    remoteShortSha: remoteCommit.slice(0, 7),
    remoteDate,
    remoteMessage,
    hasUpdate,
    updateCount,
    source: ghExe ? "GitHub Releases & Compare API" : "Git Remote",
    checkedAtBerlin,
    hasReleaseExe,
    releaseTag,
    canAutoUpdate: Boolean(localRepoDir || hasReleaseExe),
    localRepoDir,
    releaseUrl: `https://github.com/${REPO_SLUG}`
  };
}

function emitUpdateAvailable(res) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    try { mainWindow.webContents.send("fk-desktop:update-available", res); } catch (_) {}
  }
}

async function runBackgroundUpdateCheck() {
  if (IS_SMOKE_TEST) return;
  try {
    const res = await checkForUpdates();
    if (!res || !res.ok) return;
    latestUpdateCheckResult = res;
    emitUpdateAvailable(res);
    if (res.hasUpdate && res.remoteCommit && res.remoteCommit !== lastNotifiedUpdateCommit) {
      lastNotifiedUpdateCommit = res.remoteCommit;
      const count = Math.max(1, Number(res.updateCount) || 1);
      if (Notification.isSupported()) {
        const n = new Notification({
          title: "FitnessKind Studio Manager – Update verfügbar",
          body: count === 1
            ? `1 neues Update verfügbar (${res.remoteShortSha || res.remoteVersion || "neu"}).`
            : `${count} neue Updates verfügbar (${res.remoteShortSha || res.remoteVersion || "neu"}).`
        });
        n.on("click", () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            if (!mainWindow.isVisible()) mainWindow.show();
            mainWindow.focus();
          }
        });
        n.show();
      }
    }
  } catch (_) {}
}

function emitUpdateProgress(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    try { mainWindow.webContents.send("fk-desktop:update-progress", payload); } catch (_) {}
  }
}

function runStreamingCommand(cmd, args, options = {}, onLine) {
  return new Promise(resolve => {
    const child = spawn(cmd, args, Object.assign({ windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }, options));
    let outBuf = "";
    let errBuf = "";
    let tail = "";
    const pushChunk = (buf, isErr) => {
      const txt = String(buf || "");
      if (isErr) errBuf = (errBuf + txt).slice(-4000);
      else outBuf = (outBuf + txt).slice(-4000);
      tail += txt;
      const lines = tail.split(/\r?\n/);
      tail = lines.pop() || "";
      for (const line of lines) {
        const t = line.trim();
        if (t && typeof onLine === "function") {
          try { onLine(t); } catch (_) {}
        }
      }
    };
    const timer = options.timeout
      ? setTimeout(() => { try { child.kill(); } catch (_) {} }, options.timeout)
      : null;
    child.stdout.on("data", d => pushChunk(d, false));
    child.stderr.on("data", d => pushChunk(d, true));
    child.on("error", err => {
      if (timer) clearTimeout(timer);
      resolve({ ok: false, code: 1, stdout: outBuf, stderr: err ? err.message : "Process error" });
    });
    child.on("exit", code => {
      if (timer) clearTimeout(timer);
      if (tail.trim() && typeof onLine === "function") {
        try { onLine(tail.trim()); } catch (_) {}
      }
      resolve({ ok: code === 0, code: Number(code || 0), stdout: outBuf, stderr: errBuf });
    });
  });
}

async function installAppUpdate() {
  const localRepoDir = getResolvedLocalRepoDir();
  const ghExe = resolveGhCli();
  emitUpdateProgress({ percent: 6, active: true });
  const check = await checkForUpdates();

  if (localRepoDir) {
    let nsisTimer = null;
    try {
      emitUpdateProgress({ percent: 16, active: true });
      const wtDir = getResolvedWebtoolDir();
      if (wtDir && fs.existsSync(path.join(wtDir, ".git"))) {
        const stWt = await execFilePromise("git", ["status", "--porcelain"], { cwd: wtDir });
        if (stWt.ok && !stWt.stdout.trim()) {
          await execFilePromise("git", ["pull", "--ff-only", "origin", "master"], { cwd: wtDir });
        }
      }
      const stRepo = await execFilePromise("git", ["status", "--porcelain"], { cwd: localRepoDir });
      if (stRepo.ok && !stRepo.stdout.trim()) {
        const pullRes = await execFilePromise("git", ["pull", "--ff-only", "origin", "main"], { cwd: localRepoDir });
        if (!pullRes.ok) {
          emitUpdateProgress({ percent: 0, active: false, error: true });
          return {
            ok: false,
            error: "Git-Pull fehlgeschlagen: " + (pullRes.stderr || pullRes.stdout || "Bitte manuell prüfen."),
            fallbackUrl: `https://github.com/${REPO_SLUG}`
          };
        }
      }

      emitUpdateProgress({ percent: 28, active: true });

      const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
      let currentPct = 36;
      emitUpdateProgress({ percent: currentPct, active: true });

      const buildRes = await runStreamingCommand(npmCmd, ["run", "build:win"], {
        cwd: localRepoDir,
        shell: true,
        timeout: 300000
      }, line => {
        if (/executing @electron\/rebuild/i.test(line)) {
          currentPct = Math.max(currentPct, 42);
          emitUpdateProgress({ percent: currentPct, active: true });
        } else if (/packaging\s+platform=win32/i.test(line)) {
          currentPct = Math.max(currentPct, 52);
          emitUpdateProgress({ percent: currentPct, active: true });
        } else if (/updating asar integrity/i.test(line)) {
          currentPct = Math.max(currentPct, 64);
          emitUpdateProgress({ percent: currentPct, active: true });
        } else if (/\[after-pack\]/i.test(line)) {
          currentPct = Math.max(currentPct, 72);
          emitUpdateProgress({ percent: currentPct, active: true });
        } else if (/building\s+target=nsis/i.test(line)) {
          currentPct = Math.max(currentPct, 78);
          let nsisTick = 0;
          emitUpdateProgress({ percent: currentPct, active: true });
          if (!nsisTimer) {
            nsisTimer = setInterval(() => {
              nsisTick++;
              const nextPct = Math.min(94, 78 + nsisTick);
              emitUpdateProgress({ percent: nextPct, active: true });
            }, 2000);
          }
        } else if (/building block map/i.test(line)) {
          if (nsisTimer) { clearInterval(nsisTimer); nsisTimer = null; }
          currentPct = Math.max(currentPct, 96);
          emitUpdateProgress({ percent: currentPct, active: true });
        }
      });

      if (nsisTimer) { clearInterval(nsisTimer); nsisTimer = null; }
      if (!buildRes.ok) {
        emitUpdateProgress({ percent: 0, active: false, error: true });
        return {
          ok: false,
          error: "Build fehlgeschlagen: " + (buildRes.stderr || buildRes.stdout).slice(-280),
          fallbackUrl: `https://github.com/${REPO_SLUG}`
        };
      }
      const distDir = path.join(localRepoDir, "dist");
      const setupFiles = fs.existsSync(distDir)
        ? fs.readdirSync(distDir).filter(f => f.startsWith(SETUP_PREFIX) && f.endsWith(".exe"))
        : [];
      if (setupFiles.length) {
        const setupPath = path.join(distDir, setupFiles.sort().slice(-1)[0]);
        emitUpdateProgress({ percent: 100, active: false, done: true });
        const child = spawn(setupPath, [], { cwd: distDir, detached: true, stdio: "ignore", windowsHide: false });
        child.unref();
        setTimeout(() => app.quit(), 1200);
        return { ok: true, launchedSetup: true, setupPath, message: "Neuer Setup-Installer wurde gestartet – App schließt kurz für die Installation." };
      }
    } finally {
      if (nsisTimer) { clearInterval(nsisTimer); nsisTimer = null; }
    }
  }

  if (ghExe && check && check.hasReleaseExe && check.releaseTag) {
    emitUpdateProgress({ percent: 25, active: true });
    const tmpDir = path.join(os.tmpdir(), "fk-webtool-update");
    fs.mkdirSync(tmpDir, { recursive: true });
    const dlRes = await execFilePromise(ghExe, ["release", "download", check.releaseTag, "--repo", REPO_SLUG, "--pattern", "*Setup*.exe", "--dir", tmpDir, "--clobber"], { timeout: 180000 });
    const exeName = fs.existsSync(tmpDir) ? fs.readdirSync(tmpDir).find(f => /\.exe$/i.test(f)) : "";
    if (dlRes.ok && exeName) {
      const setupPath = path.join(tmpDir, exeName);
      emitUpdateProgress({ percent: 100, active: false, done: true });
      const child = spawn(setupPath, [], { cwd: tmpDir, detached: true, stdio: "ignore", windowsHide: false });
      child.unref();
      setTimeout(() => app.quit(), 1200);
      return { ok: true, launchedSetup: true, setupPath, message: "GitHub-Setup-Installer wurde geladen und gestartet." };
    }
  }

  emitUpdateProgress({ percent: 0, active: false, error: true });
  return {
    ok: false,
    error: "Kein direkter Update-Pfad gefunden – GitHub-Repository wird geöffnet.",
    fallbackUrl: `https://github.com/${REPO_SLUG}`
  };
}

async function importCloudConfig() {
  const res = await dialog.showOpenDialog(mainWindow || undefined, {
    title: "cloud-config.local.js auswählen",
    defaultPath: app.getPath("downloads"),
    filters: [{ name: "JavaScript-Konfiguration (*.js)", extensions: ["js"] }],
    properties: ["openFile"]
  });
  if (res.canceled || !res.filePaths || !res.filePaths[0]) {
    return { ok: false, canceled: true };
  }
  const src = res.filePaths[0];
  try {
    const content = fs.readFileSync(src, "utf8");
    if (!content.includes("FITNESSKIND_CLOUD_CONFIG")) {
      return { ok: false, error: "Die gewählte Datei enthält keine gültige FITNESSKIND_CLOUD_CONFIG." };
    }
    const dstDir = app.getPath("userData");
    fs.mkdirSync(dstDir, { recursive: true });
    const dst = path.join(dstDir, "cloud-config.local.js");
    fs.writeFileSync(dst, content, "utf8");
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.reload();
    }
    return { ok: true, path: dst };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : "Konfiguration konnte nicht importiert werden." };
  }
}

function isAllowedPopupUrl(urlStr) {
  if (!urlStr || urlStr === "about:blank") return true;
  if (staticBaseUrl && urlStr.startsWith(staticBaseUrl)) return true;
  return /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(urlStr) ||
    /^https:\/\/accounts\.google\.com\//i.test(urlStr);
}

function loadWindowState() {
  const fallback = { width: 1440, height: 920, isMaximized: false };
  try {
    const raw = fs.readFileSync(getWindowStatePath(), "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return fallback;
    const width = Math.max(1120, Number(parsed.width) || 1440);
    const height = Math.max(720, Number(parsed.height) || 920);
    const state = { width, height, isMaximized: Boolean(parsed.isMaximized) };
    if (typeof parsed.x === "number" && typeof parsed.y === "number") {
      const center = { x: parsed.x + Math.round(width / 2), y: parsed.y + Math.round(height / 2) };
      const disp = screen.getDisplayNearestPoint(center);
      const wa = disp && disp.workArea;
      if (wa && center.x >= wa.x && center.x <= wa.x + wa.width && center.y >= wa.y && center.y <= wa.y + wa.height) {
        state.x = parsed.x;
        state.y = parsed.y;
      }
    }
    return state;
  } catch (_) {
    return fallback;
  }
}

function saveWindowState(win) {
  if (!win || win.isDestroyed() || IS_SMOKE_TEST) return;
  try {
    const isMax = win.isMaximized();
    const bounds = isMax ? win.getNormalBounds() : win.getBounds();
    const payload = {
      width: Math.max(1120, bounds.width || 1440),
      height: Math.max(720, bounds.height || 920),
      x: bounds.x,
      y: bounds.y,
      isMaximized: isMax
    };
    fs.mkdirSync(app.getPath("userData"), { recursive: true });
    fs.writeFileSync(getWindowStatePath(), JSON.stringify(payload, null, 2), "utf8");
  } catch (_) {}
}

function attachStandardContextMenu(wc) {
  if (!wc || wc.isDestroyed()) return;
  wc.on("context-menu", (_event, params) => {
    const template = [];
    if (params.isEditable) {
      template.push(
        { label: "Ausschneiden", role: "cut", enabled: params.editFlags && params.editFlags.canCut },
        { label: "Kopieren", role: "copy", enabled: params.editFlags && params.editFlags.canCopy },
        { label: "Einfügen", role: "paste", enabled: params.editFlags && params.editFlags.canPaste },
        { type: "separator" },
        { label: "Alles auswählen", role: "selectAll", enabled: params.editFlags && params.editFlags.canSelectAll }
      );
    } else if (params.selectionText && params.selectionText.trim()) {
      template.push(
        { label: "Kopieren", role: "copy" },
        { label: "Alles auswählen", role: "selectAll" }
      );
    } else {
      template.push(
        { label: "Zurück", enabled: wc.canGoBack(), click: () => wc.goBack() },
        { label: "Neu laden", click: () => wc.reload() },
        { type: "separator" },
        { label: "Alles auswählen", role: "selectAll" }
      );
    }
    Menu.buildFromTemplate(template).popup({ window: BrowserWindow.fromWebContents(wc) || undefined });
  });
}

function configurePermissions() {
  const allowedPerms = new Set([
    "media",
    "notifications",
    "clipboard-read",
    "clipboard-sanitized-write",
    "fullscreen",
    "geolocation"
  ]);
  const isTrustedOrigin = origin => {
    if (!origin) return false;
    if (staticBaseUrl && origin.startsWith(staticBaseUrl)) return true;
    return /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(origin);
  };
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    const url = (webContents && webContents.getURL()) || "";
    callback(isTrustedOrigin(url) && allowedPerms.has(permission));
  });
  session.defaultSession.setPermissionCheckHandler((_wc, permission, requestingOrigin) => {
    return isTrustedOrigin(requestingOrigin) && allowedPerms.has(permission);
  });
}

function setSplashStatus(text) {
  if (!splashWindow || splashWindow.isDestroyed()) return;
  try {
    splashWindow.webContents.send("fk-splash:status", String(text || ""));
  } catch (_) {}
}

function setSplashProgress(percent, statusText) {
  if (!splashWindow || splashWindow.isDestroyed()) return;
  try {
    splashWindow.webContents.send("fk-splash:progress", {
      percent: Number(percent || 0),
      statusText: statusText ? String(statusText) : ""
    });
  } catch (_) {}
}

function createSplashWindow() {
  splashCreatedAt = Date.now();
  splashWindow = new BrowserWindow({
    width: 600,
    height: 390,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    movable: false,
    center: true,
    show: true,
    backgroundColor: "#00000000",
    icon: getWindowIcon(),
    webPreferences: {
      preload: path.join(__dirname, "splash-preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  splashWindow.loadFile(path.join(__dirname, "splash.html"), {
    query: { version: app.getVersion() }
  });
  splashWindow.on("closed", () => { splashWindow = null; });
}

function closeSplashWindow() {
  if (splashWindow && !splashWindow.isDestroyed()) {
    try { splashWindow.close(); } catch (_) {}
    splashWindow = null;
  }
}

function buildAppMenu() {
  const template = [
    {
      label: "FitnessKind Studio Manager",
      submenu: [
        {
          label: "Studio Manager (Startscreen)",
          accelerator: "Alt+Home",
          click: () => mainWindow && staticBaseUrl && mainWindow.loadURL(`${staticBaseUrl}/index.html`)
        },
        {
          label: "Member App (Vorschau öffnen)",
          click: () => mainWindow && staticBaseUrl && mainWindow.loadURL(`${staticBaseUrl}/webapp.html`)
        },
        {
          label: "Webseite-Vorschau öffnen",
          click: () => mainWindow && staticBaseUrl && mainWindow.loadURL(`${staticBaseUrl}/webseite.html`)
        },
        { type: "separator" },
        {
          label: "Cloud-Konfiguration importieren (cloud-config.local.js)…",
          click: async () => {
            const res = await importCloudConfig();
            if (res && res.error) {
              dialog.showErrorBox("Cloud-Konfiguration", res.error);
            } else if (res && res.ok && Notification.isSupported()) {
              new Notification({ title: "FitnessKind Studio Manager", body: "cloud-config.local.js wurde importiert." }).show();
            }
          }
        },
        {
          label: "Nach Updates suchen…",
          click: async () => {
            const res = await checkForUpdates();
            if (!res.ok) {
              dialog.showMessageBox(mainWindow || undefined, { type: "warning", title: "App-Updater", message: res.error || "Update-Prüfung fehlgeschlagen." });
              return;
            }
            if (res.hasUpdate) {
              const choice = await dialog.showMessageBox(mainWindow || undefined, {
                type: "info",
                buttons: [res.canAutoUpdate ? "Jetzt aktualisieren" : "Auf GitHub öffnen", "Später"],
                defaultId: 0,
                title: "Update verfügbar",
                message: `Neuer Stand auf GitHub (${res.remoteShortSha || res.remoteVersion}): ${res.remoteMessage || ""}`
              });
              if (choice.response === 0) {
                const inst = await installAppUpdate();
                if (!inst.ok && inst.fallbackUrl) shell.openExternal(inst.fallbackUrl).catch(() => {});
              }
            } else {
              dialog.showMessageBox(mainWindow || undefined, {
                type: "info",
                title: "App-Updater",
                message: `FitnessKind Studio Manager v${res.currentVersion} (${res.remoteShortSha || "aktuell"}) ist auf dem neuesten Stand.`
              });
            }
          }
        },
        { label: "Neu laden", accelerator: "CmdOrCtrl+R", click: () => mainWindow && mainWindow.reload() },
        { type: "separator" },
        { label: "Beenden", accelerator: "Alt+F4", click: () => app.quit() }
      ]
    },
    {
      label: "Bearbeiten",
      submenu: [
        { label: "Rückgängig", role: "undo" },
        { label: "Wiederholen", role: "redo" },
        { type: "separator" },
        { label: "Ausschneiden", role: "cut" },
        { label: "Kopieren", role: "copy" },
        { label: "Einfügen", role: "paste" },
        { label: "Alles auswählen", role: "selectAll" }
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
              new Notification({ title: "FitnessKind Studio Manager", body: "E-Mail-Dienst auf Port 8765 wurde neu gestartet." }).show();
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
        { label: "App-Installationsordner öffnen", click: () => shell.openPath(getAppInstallDir()) },
        { label: "WebTool-Projektordner öffnen", click: () => shell.openPath(getResolvedWebtoolDir()) }
      ]
    },
    {
      label: "Ansicht",
      submenu: [
        { role: "zoomIn", label: "Vergrößern", accelerator: "CmdOrCtrl+Plus" },
        { role: "zoomOut", label: "Verkleinern", accelerator: "CmdOrCtrl+-" },
        { role: "resetZoom", label: "Originalgröße", accelerator: "CmdOrCtrl+0" },
        { type: "separator" },
        { role: "togglefullscreen", label: "Vollbild", accelerator: "F11" },
        { role: "toggleDevTools", label: "Entwicklertools", accelerator: "CmdOrCtrl+Shift+I" }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function showLoadErrorFallback(win, errDesc) {
  if (!win || win.isDestroyed()) return;
  const safeMsg = String(errDesc || "Seite konnte nicht geladen werden.")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const html = `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Ladefehler</title>
  <style>body{margin:0;background:#14141c;color:#fff;font-family:"Segoe UI",system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh}
  .card{max-width:460px;padding:28px;border:1px solid #2e2e3c;border-radius:14px;background:#1c1c26;text-align:center}
  h2{margin:0 0 10px;font-size:20px}p{margin:0 0 18px;color:#b4b4c6;font-size:14px;line-height:1.5}
  button{background:#e50914;color:#fff;border:0;border-radius:8px;padding:10px 20px;font-size:14px;font-weight:600;cursor:pointer}</style></head>
  <body><div class="card"><h2>FitnessKind Studio Manager konnte nicht geladen werden</h2><p>${safeMsg}</p>
  <button onclick="location.href='${staticBaseUrl}/index.html'">Erneut laden</button></div></body></html>`;
  win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
}

function createWindow(options = {}) {
  const saved = loadWindowState();
  const winOpts = {
    width: saved.width,
    height: saved.height,
    minWidth: 1120,
    minHeight: 720,
    show: false,
    title: "FitnessKind Studio Manager",
    icon: getWindowIcon(),
    backgroundColor: "#14141c",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  };
  if (typeof saved.x === "number" && typeof saved.y === "number") {
    winOpts.x = saved.x;
    winOpts.y = saved.y;
  }

  mainWindow = new BrowserWindow(winOpts);
  attachStandardContextMenu(mainWindow.webContents);

  if (!options.smokeTest) {
    let revealDone = false;
    const revealMain = () => {
      if (revealDone || !mainWindow || mainWindow.isDestroyed()) return;
      const remaining = Math.max(0, 2000 - (Date.now() - (splashCreatedAt || Date.now())));
      if (remaining > 0) {
        setTimeout(revealMain, remaining);
        return;
      }
      revealDone = true;
      setSplashProgress(100, "Bereit");
      if (saved.isMaximized) mainWindow.maximize();
      mainWindow.show();
      mainWindow.focus();
      setTimeout(() => closeSplashWindow(), 120);
    };
    mainWindow.once("ready-to-show", revealMain);
    setTimeout(revealMain, 8000);
    mainWindow.webContents.on("did-finish-load", () => {
      if (latestUpdateCheckResult) emitUpdateAvailable(latestUpdateCheckResult);
    });

    let saveTimer = null;
    const scheduleSave = () => {
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(() => saveWindowState(mainWindow), 250);
    };
    mainWindow.on("resize", scheduleSave);
    mainWindow.on("move", scheduleSave);
    mainWindow.on("close", () => saveWindowState(mainWindow));
  }

  mainWindow.webContents.on("did-fail-load", (_ev, errorCode, errorDescription, _url, isMainFrame) => {
    if (!isMainFrame || errorCode === -3 || options.smokeTest) return;
    showLoadErrorFallback(mainWindow, errorDescription);
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedPopupUrl(url)) {
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          width: 1280,
          height: 860,
          icon: getWindowIcon(),
          backgroundColor: "#14141c",
          webPreferences: {
            preload: path.join(__dirname, "preload.js"),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true
          }
        }
      };
    }
    shell.openExternal(url).catch(() => {});
    return { action: "deny" };
  });

  mainWindow.webContents.on("did-create-window", childWin => {
    if (childWin && !childWin.isDestroyed()) {
      attachStandardContextMenu(childWin.webContents);
    }
  });

  mainWindow.on("closed", () => { mainWindow = null; });
  mainWindow.loadURL(`${staticBaseUrl}/index.html`);
  return mainWindow;
}

ipcMain.handle("fk-desktop:version", () => app.getVersion());

ipcMain.handle("fk-desktop:status", () => {
  const meta = readLocalBuildMeta();
  return {
    isNativeDesktop: true,
    appVersion: app.getVersion(),
    currentCommit: meta.commit || "",
    currentBuiltAt: meta.builtAt || "",
    appUrl: staticBaseUrl,
    appDir: getAppInstallDir(),
    userDataDir: app.getPath("userData"),
    mailDataDir: ensureWritableMailDataMigrated(),
    mailServiceDir: MAIL_SERVICE_DIR,
    webtoolDir: getResolvedWebtoolDir(),
    mailService: mailServiceState
  };
});

ipcMain.handle("fk-desktop:restart-mail-service", async () => {
  stopMailServiceChild();
  await new Promise(r => setTimeout(r, 150));
  return await startMailServiceInBackground();
});

ipcMain.handle("fk-desktop:open-folder", async (_ev, target) => {
  const mailDataDir = ensureWritableMailDataMigrated();
  const installDir = getAppInstallDir();
  const folderMap = {
    mail: mailDataDir,
    mailService: MAIL_SERVICE_DIR,
    data: app.getPath("userData"),
    app: installDir,
    webtool: getResolvedWebtoolDir(),
    downloads: app.getPath("downloads")
  };
  const dir = folderMap[target] || installDir;
  try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
  return await shell.openPath(dir);
});

ipcMain.handle("fk-desktop:open-mail-setup-cmd", () => {
  return openMailSetupCmdWindow();
});

ipcMain.handle("fk-desktop:import-cloud-config", async () => {
  return await importCloudConfig();
});

ipcMain.handle("fk-desktop:save-cloud-api-key", (_ev, apiKey) => {
  return saveCloudApiKey(apiKey);
});

ipcMain.handle("fk-desktop:check-updates", async () => {
  const res = await checkForUpdates();
  if (res && res.ok) {
    latestUpdateCheckResult = res;
    emitUpdateAvailable(res);
  }
  return res;
});

ipcMain.handle("fk-desktop:install-update", async () => {
  return await installAppUpdate();
});

ipcMain.handle("fk-desktop:pick-folder", async (_ev, options) => {
  const opts = options && typeof options === "object" ? options : {};
  const res = await dialog.showOpenDialog(mainWindow || undefined, {
    title: String(opts.title || "Ordner auswählen"),
    defaultPath: opts.defaultPath ? String(opts.defaultPath) : getAppInstallDir(),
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

async function runSmokeTest() {
  const consoleErrors = [];
  let finished = false;

  const finalize = async result => {
    if (finished) return;
    finished = true;
    console.log("SMOKE_RESULT: " + JSON.stringify(result));
    stopMailServiceChild();
    if (staticServer) {
      try { staticServer.close(); } catch (_) {}
      staticServer = null;
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      try { mainWindow.destroy(); } catch (_) {}
    }
    app.exit(result.ok ? 0 : 1);
  };

  setTimeout(() => {
    finalize({
      ok: false,
      error: "Smoke test timeout",
      localHttpErrors,
      consoleErrors
    });
  }, 20000);

  const mailPromise = startMailServiceInBackground().catch(() => ({ running: false }));
  createWindow({ smokeTest: true });

  mainWindow.webContents.on("console-message", (_ev, level, message) => {
    if (level >= 3) {
      const msg = String(message || "");
      if (/firebase|gstatic|offline|YOUR_FIREBASE_WEB_API_KEY|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED/i.test(msg)) {
        return;
      }
      if (consoleErrors.length < 25) consoleErrors.push(msg);
    }
  });

  mainWindow.webContents.once("did-finish-load", async () => {
    await new Promise(r => setTimeout(r, 1500));
    await mailPromise;
    const mailAlive = await checkPort8765Alive();
    let probe = { domOk: false, updaterDomOk: false, menuPlacementOk: false, progressBarOk: false, updateCounterOk: false, ipcOk: false, cloudBridgeOk: false, logoLoaded: false };
    try {
      probe = await mainWindow.webContents.executeJavaScript(`
        (function () {
          var logo = document.getElementById("brandLogoHome");
          var sideMenu = document.getElementById("sideMenu");
          var updBtn = document.getElementById("openSystemUpdatePopup");
          var children = sideMenu && sideMenu.querySelector(".side-menu-content")
            ? Array.from(sideMenu.querySelector(".side-menu-content").children)
            : [];
          var helpIdx = children.findIndex(function (el) { return /Hilfe & Informationen/i.test(el.textContent || ""); });
          var updIdx = children.indexOf(updBtn);
          var closeIdx = children.findIndex(function (el) { return el.id === "closeMenu"; });
          return {
            domOk: Boolean(document.getElementById("loginArea") && logo && document.getElementById("switchToWebApp")),
            updaterDomOk: Boolean(
              updBtn &&
              document.getElementById("systemUpdatePopup") &&
              document.getElementById("wtCloudApiKeyInput") &&
              document.getElementById("btnCheckAppUpdates")
            ),
            menuPlacementOk: Boolean(helpIdx >= 0 && updIdx === helpIdx + 1 && closeIdx === updIdx + 1),
            progressBarOk: Boolean(
              document.getElementById("wtUpdaterProgressWrap") &&
              document.getElementById("wtUpdaterProgressBar") &&
              document.getElementById("wtUpdaterWaveCanvas") &&
              !document.getElementById("wtUpdaterProgressPct") &&
              !document.getElementById("wtUpdaterProgressDetail")
            ),
            updateCounterOk: Boolean(
              document.getElementById("wtBurgerUpdateBadge") &&
              document.getElementById("wtMenuUpdateBadge") &&
              document.getElementById("wtUpdateBanner") &&
              document.getElementById("wtUpdateBannerCount")
            ),
            ipcOk: Boolean(
              window.FKDesktop &&
              window.FKDesktop.isNativeDesktop === true &&
              typeof window.FKDesktop.saveCloudApiKey === "function" &&
              typeof window.FKDesktop.checkForUpdates === "function" &&
              typeof window.FKDesktop.onUpdateProgress === "function" &&
              typeof window.FKDesktop.onUpdateAvailable === "function"
            ),
            cloudBridgeOk: typeof window.FKCloud === "object" && typeof window.FKCloud.saveAndConnectApiKey === "function",
            logoLoaded: Boolean(logo && logo.complete && logo.naturalWidth > 0)
          };
        })();
      `);
    } catch (err) {
      probe.evalError = err && err.message ? err.message : String(err);
    }

    const splashAssetOk = fs.existsSync(path.join(__dirname, "build", "splash-emblem.png"));
    const ok = Boolean(
      probe.domOk &&
      probe.updaterDomOk &&
      probe.menuPlacementOk &&
      probe.progressBarOk &&
      probe.updateCounterOk &&
      splashAssetOk &&
      probe.ipcOk &&
      probe.cloudBridgeOk &&
      probe.logoLoaded &&
      mailAlive &&
      localHttpErrors.length === 0
    );

    await finalize({
      ok,
      app: "FitnessKind Studio Manager",
      version: app.getVersion(),
      packaged: app.isPackaged,
      domOk: probe.domOk,
      updaterDomOk: probe.updaterDomOk,
      menuPlacementOk: probe.menuPlacementOk,
      progressBarOk: probe.progressBarOk,
      updateCounterOk: probe.updateCounterOk,
      splashAssetOk,
      ipcOk: probe.ipcOk,
      cloudBridgeOk: probe.cloudBridgeOk,
      logoLoaded: probe.logoLoaded,
      mailServiceRunning: mailAlive,
      httpErrors: localHttpErrors,
      consoleErrors
    });
  });
}

app.whenReady().then(async () => {
  if (process.platform === "win32") {
    app.setAppUserModelId("de.fitnesskind.webtool.desktop");
  }
  configurePermissions();
  migrateLegacyUserDataDir();
  ensureWritableMailDataMigrated();

  if (!IS_SMOKE_TEST) {
    createSplashWindow();
    setSplashProgress(18, "App-Server wird gestartet…");
  }

  const srv = await createStaticServer();
  staticServer = srv.server;
  staticBaseUrl = srv.url;
  buildAppMenu();

  if (IS_SMOKE_TEST) {
    await runSmokeTest();
    return;
  }

  setSplashProgress(52, "Hintergrund-Mail-Dienst wird initialisiert…");
  startMailServiceInBackground().catch(() => {});
  setSplashProgress(80, "Oberfläche wird geladen…");
  createWindow();
  setTimeout(runBackgroundUpdateCheck, 3500);
  updateCheckTimer = setInterval(runBackgroundUpdateCheck, 10 * 60 * 1000);
});

app.on("before-quit", () => {
  if (updateCheckTimer) {
    clearInterval(updateCheckTimer);
    updateCheckTimer = null;
  }
  stopMailServiceChild();
  if (staticServer) {
    try { staticServer.close(); } catch (_) {}
    staticServer = null;
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
