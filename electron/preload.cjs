const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("gymDesktop", {
  backupStatus: () => ipcRenderer.invoke("backup:status"),
  connectBackup: input => ipcRenderer.invoke("backup:connect", input),
  backupNow: () => ipcRenderer.invoke("backup:now"),
  restoreBackup: input => ipcRenderer.invoke("backup:restore", input)
});
