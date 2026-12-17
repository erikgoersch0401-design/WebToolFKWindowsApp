"use strict";

const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const DESKTOP_ROOT = path.resolve(__dirname, "..");
const SOURCE_ROOT = path.resolve(DESKTOP_ROOT, "..", "WebToolFK");
const SOURCE_APP = path.join(SOURCE_ROOT, "app");
const SOURCE_MAIL = path.join(SOURCE_ROOT, "mail-service");
const TARGET_RENDERER = path.join(DESKTOP_ROOT, "renderer");
const TARGET_MAIL = path.join(DESKTOP_ROOT, "mail-service");

const SKIP_APP_FILES = new Set([
  ".gitignore",
  "cloud-config.local.js",
  "build.gradle.kts",
  "proguard-rules.pro"
]);
const SKIP_APP_DIRS = new Set(["build", "src"]);
const SKIP_MAIL_FILES = new Set([".mail-config.json", ".google-tokens.json"]);

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyTree(srcDir, dstDir, skipFiles, skipDirs) {
  ensureDir(dstDir);
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (skipDirs && skipDirs.has(entry.name)) continue;
      copyTree(path.join(srcDir, entry.name), path.join(dstDir, entry.name), null, null);
    } else if (entry.isFile()) {
      if (skipFiles && skipFiles.has(entry.name)) continue;
      fs.copyFileSync(path.join(srcDir, entry.name), path.join(dstDir, entry.name));
    }
  }
}

function readGitHead(dir) {
  try {
    return execSync("git rev-parse HEAD", { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch (_) {
    return "";
  }
}

function writeBuildMeta() {
  const pkg = JSON.parse(fs.readFileSync(path.join(DESKTOP_ROOT, "package.json"), "utf8"));
  const meta = {
    version: pkg.version || "1.0.0",
    commit: readGitHead(DESKTOP_ROOT),
    webtoolCommit: fs.existsSync(SOURCE_ROOT) ? readGitHead(SOURCE_ROOT) : "",
    builtAt: new Date().toISOString()
  };
  fs.writeFileSync(path.join(DESKTOP_ROOT, "build-meta.json"), JSON.stringify(meta, null, 2) + "\n", "utf8");
}

function main() {
  if (!fs.existsSync(SOURCE_APP)) {
    writeBuildMeta();
    if (fs.existsSync(path.join(TARGET_RENDERER, "index.html"))) {
      console.log("[sync-webtool] ../WebToolFK nicht vorhanden – nutze bereits synchronisierte renderer/-Dateien.");
      return;
    }
    console.error("[sync-webtool] Fehler: Weder ../WebToolFK/app noch renderer/index.html gefunden.");
    process.exit(1);
  }
  ensureDir(TARGET_RENDERER);
  copyTree(SOURCE_APP, TARGET_RENDERER, SKIP_APP_FILES, SKIP_APP_DIRS);

  if (fs.existsSync(SOURCE_MAIL)) {
    ensureDir(TARGET_MAIL);
    for (const entry of fs.readdirSync(SOURCE_MAIL, { withFileTypes: true })) {
      if (entry.isFile() && !SKIP_MAIL_FILES.has(entry.name)) {
        fs.copyFileSync(path.join(SOURCE_MAIL, entry.name), path.join(TARGET_MAIL, entry.name));
      }
    }
  }
  writeBuildMeta();
  console.log("[sync-webtool] WebTool-, Webseite- & Mail-Dienst-Dateien erfolgreich nach renderer/ & mail-service/ synchronisiert (ohne Geheimschluessel).");
}

main();
