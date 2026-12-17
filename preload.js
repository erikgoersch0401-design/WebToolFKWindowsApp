"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("FKDesktop", {
  isNativeDesktop: true,
  appKind: "webtool",
  platform: process.platform,
  getAppVersion: () => ipcRenderer.invoke("fk-desktop:version"),
  getStatus: () => ipcRenderer.invoke("fk-desktop:status"),
  restartMailService: () => ipcRenderer.invoke("fk-desktop:restart-mail-service"),
  openFolder: target => ipcRenderer.invoke("fk-desktop:open-folder", target),
  openMailSetupCmd: () => ipcRenderer.invoke("fk-desktop:open-mail-setup-cmd"),
  importCloudConfig: () => ipcRenderer.invoke("fk-desktop:import-cloud-config"),
  saveCloudApiKey: apiKey => ipcRenderer.invoke("fk-desktop:save-cloud-api-key", apiKey),
  checkForUpdates: () => ipcRenderer.invoke("fk-desktop:check-updates"),
  installAppUpdate: () => ipcRenderer.invoke("fk-desktop:install-update"),
  pickFolder: options => ipcRenderer.invoke("fk-desktop:pick-folder", options),
  notify: (title, body) => ipcRenderer.invoke("fk-desktop:notify", { title, body }),
  openExternal: url => ipcRenderer.invoke("fk-desktop:open-external", url),
  onStatusChanged: cb => {
    if (typeof cb !== "function") return () => {};
    const handler = (_ev, payload) => cb(payload);
    ipcRenderer.on("fk-desktop:status-changed", handler);
    return () => ipcRenderer.removeListener("fk-desktop:status-changed", handler);
  },
  onUpdateProgress: cb => {
    if (typeof cb !== "function") return () => {};
    const handler = (_ev, payload) => cb(payload);
    ipcRenderer.on("fk-desktop:update-progress", handler);
    return () => ipcRenderer.removeListener("fk-desktop:update-progress", handler);
  },
  onUpdateAvailable: cb => {
    if (typeof cb !== "function") return () => {};
    const handler = (_ev, payload) => cb(payload);
    ipcRenderer.on("fk-desktop:update-available", handler);
    return () => ipcRenderer.removeListener("fk-desktop:update-available", handler);
  }
});
