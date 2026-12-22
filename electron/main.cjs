const { app, BrowserWindow, dialog, ipcMain, safeStorage } = require("electron");
const { spawn } = require("node:child_process");
const { createServer } = require("node:net");
const { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, statSync, truncateSync, unlinkSync, renameSync, watch } = require("node:fs");
const { DatabaseSync } = require("node:sqlite");
const { createHash, randomUUID } = require("node:crypto");
const { gzipSync, gunzipSync } = require("node:zlib");
const path = require("node:path");

const appDataRoot = path.join(process.env.LOCALAPPDATA || path.join(app.getPath("home"), "AppData", "Local"), "Hackershub", "Gym POS");
app.setPath("userData", appDataRoot);
const logRoot = path.join(appDataRoot, "logs");
const whatsappRoot = path.join(appDataRoot, "whatsapp");
const databaseRoot = path.join(appDataRoot, "data");
const databasePath = path.join(databaseRoot, "gym.sqlite");
const backupConfigPath = path.join(appDataRoot, "backup-config.json");
const backupTokenPath = path.join(appDataRoot, "backup-token.bin");
const backupStatusPath = path.join(appDataRoot, "backup-status.json");
mkdirSync(logRoot, { recursive: true });
mkdirSync(whatsappRoot, { recursive: true });
mkdirSync(databaseRoot, { recursive: true });

process.env.GYM_BACKEND = "local";
process.env.GYM_DATA_PATH = path.join(databaseRoot, "gym.sqlite");
process.env.GYM_WHATSAPP_DATA_PATH = whatsappRoot;
process.env.NODE_ENV = "production";
process.env.NEXT_TELEMETRY_DISABLED = "1";

const serverRoot = app.isPackaged
  ? path.join(process.resourcesPath, "desktop-server")
  : path.resolve(__dirname, "..", ".next", "standalone");
let serverProcess;
let windowRef;
let quitting = false;
let serverPort;
let appOrigin;
let backupSettings;
let backupRunning = false;
let backupTimer;
let backupDebounce;
let dataWatcher;

function logLine(message) {
  const file = path.join(logRoot, "desktop.log");
  try {
    if (existsSync(file) && statSync(file).size > 2 * 1024 * 1024) truncateSync(file, 0);
    appendFileSync(file, `${new Date().toISOString()} ${message}\n`, { encoding: "utf8" });
  } catch {}
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Could not select a local port for Gym POS."));
        return;
      }
      const port = address.port;
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function startServer() {
  const serverFile = path.join(serverRoot, "server.js");
  if (!existsSync(serverFile)) throw new Error(`The local POS server is missing: ${serverFile}`);
  serverPort = await freePort();
  const origin = `http://127.0.0.1:${serverPort}`;
  appOrigin = origin;
  serverProcess = spawn(process.execPath, [serverFile], {
    cwd: serverRoot,
    windowsHide: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", PORT: String(serverPort), HOSTNAME: "127.0.0.1" },
    stdio: ["ignore", "pipe", "pipe"]
  });
  serverProcess.stdout.on("data", chunk => logLine(`server ${String(chunk).trim().slice(0, 1000)}`));
  serverProcess.stderr.on("data", chunk => logLine(`server-error ${String(chunk).trim().slice(0, 1000)}`));
  serverProcess.once("exit", (code, signal) => logLine(`server-exit code=${code} signal=${signal}`));

  for (let attempt = 0; attempt < 120; attempt++) {
    if (serverProcess.exitCode !== null) throw new Error("The local POS server stopped during startup. Check the desktop.log file.");
    try {
      const response = await fetch(`${origin}/login`, { signal: AbortSignal.timeout(2500) });
      if (response.ok || response.status < 500) return origin;
    } catch {}
    await delay(500);
  }
  throw new Error("The local POS server took too long to start. Check the desktop.log file.");
}

function readBackupStatus() {
  try { return JSON.parse(readFileSync(backupStatusPath, "utf8")); }
  catch { return { lastBackupAt: null, lastError: null }; }
}

function writeBackupStatus(patch) {
  const next = { ...readBackupStatus(), ...patch };
  try { writeFileSync(backupStatusPath, JSON.stringify(next), { mode: 0o600 }); } catch {}
  return next;
}

function normalizeBackupUrl(value) {
  if (typeof value !== "string" || value.length > 500) throw new Error("Enter the backup API address.");
  let url;
  try { url = new URL(value.trim()); } catch { throw new Error("The backup API address is invalid."); }
  const local = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) throw new Error("Use the HTTPS address of the backup API.");
  if (url.username || url.password || url.search || url.hash) throw new Error("Enter only the backup API base address.");
  return url.toString().replace(/\/$/, "");
}

function checkIpcSender(event) {
  return !!appOrigin && event.senderFrame?.url?.startsWith(appOrigin + "/");
}

function saveBackupCredentials(apiUrl, email, gymId, token) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error("Windows secure credential storage is unavailable on this account.");
  const config = { apiUrl, email, gymId };
  writeFileSync(backupTokenPath, safeStorage.encryptString(token), { mode: 0o600 });
  writeFileSync(backupConfigPath, JSON.stringify(config), { mode: 0o600 });
  backupSettings = { ...config, token };
}

function loadBackupCredentials() {
  if (!safeStorage.isEncryptionAvailable() || !existsSync(backupConfigPath) || !existsSync(backupTokenPath)) return;
  try {
    const config = JSON.parse(readFileSync(backupConfigPath, "utf8"));
    const token = safeStorage.decryptString(readFileSync(backupTokenPath));
    if (typeof token === "string" && /^[a-f0-9]{64}$/.test(token) && typeof config.apiUrl === "string") {
      backupSettings = { ...config, token };
    }
  } catch (error) { logLine(`backup-credential-read-error ${error instanceof Error ? error.name : "Error"}`); }
}

async function apiAuth(apiUrl, email, password, mode, gymId) {
  const response = await fetch(`${apiUrl}/v1/auth/${mode}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password, ...(mode === "register" ? { gymId } : {}) }),
    signal: AbortSignal.timeout(20000)
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "Cloud backup sign-in failed.");
  if (!/^[a-f0-9]{64}$/.test(body.token || "") || typeof body.gymId !== "string") throw new Error("The backup API returned invalid credentials.");
  return body;
}

async function performCloudBackup() {
  if (backupRunning || !backupSettings?.token || !backupSettings?.apiUrl || !existsSync(databasePath)) return readBackupStatus();
  backupRunning = true;
  const snapshotPath = path.join(databaseRoot, `snapshot-${randomUUID()}.sqlite`);
  try {
    const db = new DatabaseSync(databasePath);
    db.exec("PRAGMA busy_timeout=15000;");
    const gym = db.prepare("SELECT id FROM gyms LIMIT 1").get();
    if (!gym) { db.close(); return writeBackupStatus({ lastError: "Gym setup is not complete yet." }); }
    if (String(gym.id) !== backupSettings.gymId) { db.close(); return writeBackupStatus({ lastError: "Backup account does not match this local gym." }); }
    const escaped = snapshotPath.replace(/'/g, "''");
    try { db.exec(`VACUUM INTO '${escaped}'`); }
    finally { db.close(); }
    const compressed = gzipSync(readFileSync(snapshotPath), { level: 6 });
    const hash = createHash("sha256").update(compressed).digest("hex");
    const response = await fetch(`${backupSettings.apiUrl}/v1/backups`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${backupSettings.token}`,
        "content-type": "application/gzip",
        "x-gym-id": backupSettings.gymId,
        "x-snapshot-sha256": hash
      },
      body: compressed,
      signal: AbortSignal.timeout(180000)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `Cloud backup failed (${response.status}).`);
    return writeBackupStatus({ lastBackupAt: result.createdAt || new Date().toISOString(), lastError: null });
  } catch (error) {
    const message = error instanceof Error ? error.message.replace(/https?:\/\/\S+/g, "backup server").slice(0, 240) : "Cloud backup failed.";
    logLine(`backup-error ${message}`);
    return writeBackupStatus({ lastError: message });
  } finally {
    try { if (existsSync(snapshotPath)) unlinkSync(snapshotPath); } catch {}
    backupRunning = false;
  }
}

function scheduleCloudBackup(delay = 20000) {
  if (!backupSettings?.token || !backupSettings?.apiUrl) return;
  if (backupTimer) clearInterval(backupTimer);
  const first = setTimeout(() => void performCloudBackup(), delay);
  first.unref();
  backupTimer = setInterval(() => void performCloudBackup(), 6 * 60 * 60 * 1000);
  backupTimer.unref();
}

function watchDatabase() {
  if (dataWatcher) dataWatcher.close();
  try {
    dataWatcher = watch(databaseRoot, (_event, fileName) => {
      if (!fileName || !String(fileName).startsWith("gym.sqlite")) return;
      if (!backupSettings?.token) return;
      if (backupDebounce) clearTimeout(backupDebounce);
      backupDebounce = setTimeout(() => void performCloudBackup(), 45000);
      backupDebounce.unref();
    });
    dataWatcher.unref();
  } catch (error) { logLine(`backup-watch-error ${error instanceof Error ? error.name : "Error"}`); }
}

async function restoreCloudBackup(input) {
  const apiUrl = normalizeBackupUrl(input?.apiUrl);
  const email = typeof input?.email === "string" ? input.email.trim().toLowerCase() : "";
  const password = typeof input?.password === "string" ? input.password : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12 || password.length > 256) throw new Error("Enter your cloud backup email and password.");

  const auth = await apiAuth(apiUrl, email, password, "login");
  const response = await fetch(`${apiUrl}/v1/backups/latest`, {
    headers: { authorization: `Bearer ${auth.token}` },
    signal: AbortSignal.timeout(120000)
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || "The latest cloud backup could not be downloaded.");
  }
  const compressed = Buffer.from(await response.arrayBuffer());
  const actualHash = createHash("sha256").update(compressed).digest("hex");
  if (response.headers.get("x-gym-id") !== auth.gymId || response.headers.get("x-snapshot-sha256") !== actualHash) throw new Error("The cloud backup failed its integrity check.");
  const sqlite = gunzipSync(compressed, { maxOutputLength: 512 * 1024 * 1024 });
  const stagePath = path.join(databaseRoot, `restore-${randomUUID()}.sqlite`);
  writeFileSync(stagePath, sqlite, { mode: 0o600 });

  try {
    const restored = new DatabaseSync(stagePath, { readOnly: true });
    try {
      const integrity = restored.prepare("PRAGMA integrity_check").get();
      const gym = restored.prepare("SELECT id FROM gyms LIMIT 1").get();
      const owners = restored.prepare("SELECT COUNT(*) AS count FROM owners").get();
      if (String(integrity?.integrity_check) !== "ok" || String(gym?.id) !== auth.gymId || Number(owners?.count) < 1) throw new Error("The downloaded file is not a valid POS backup for this account.");
    } finally { restored.close(); }

    if (existsSync(databasePath)) {
      const current = new DatabaseSync(databasePath, { readOnly: true });
      let hasOwner = false;
      try {
        hasOwner = !!current.prepare("SELECT 1 FROM owners LIMIT 1").get();
      } finally { current.close(); }
      if (hasOwner) throw new Error("Restore is only available before an owner account is created on this laptop.");
    }

    await stopWhatsAppWorker();
    if (serverProcess && serverProcess.exitCode === null) {
      serverProcess.kill();
      await Promise.race([new Promise(resolve => serverProcess.once("exit", resolve)), delay(3000)]);
      serverProcess = undefined;
    }
    for (const sidecar of [`${databasePath}-wal`, `${databasePath}-shm`]) {
      try { if (existsSync(sidecar)) unlinkSync(sidecar); } catch {}
    }
    if (existsSync(databasePath)) {
      const priorPath = path.join(databaseRoot, `empty-before-restore-${Date.now()}.sqlite`);
      renameSync(databasePath, priorPath);
    }
    renameSync(stagePath, databasePath);
    saveBackupCredentials(apiUrl, email, auth.gymId, auth.token);
    const origin = await startServer();
    watchDatabase();
    scheduleCloudBackup();
    if (windowRef) await windowRef.loadURL(origin + "/login");
    return { ok: true, message: "Cloud backup restored on this laptop.", origin };
  } finally {
    try { if (existsSync(stagePath)) unlinkSync(stagePath); } catch {}
  }
}

ipcMain.handle("backup:status", event => {
  if (!checkIpcSender(event)) return { connected: false, lastBackupAt: null, lastError: "This request did not come from the POS window." };
  const status = readBackupStatus();
  return { connected: !!backupSettings?.token, email: backupSettings?.email || null, apiUrl: backupSettings?.apiUrl || null, lastBackupAt: status.lastBackupAt || null, lastError: status.lastError || null };
});

ipcMain.handle("backup:connect", async (event, input) => {
  if (!checkIpcSender(event)) return { ok: false, message: "This request did not come from the POS window." };
  try {
    const apiUrl = normalizeBackupUrl(input?.apiUrl);
    const email = typeof input?.email === "string" ? input.email.trim().toLowerCase() : "";
    const password = typeof input?.password === "string" ? input.password : "";
    const gymId = typeof input?.gymId === "string" ? input.gymId : "";
    const mode = input?.mode === "register" ? "register" : "login";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12 || password.length > 256) throw new Error("Enter a valid backup email and password of at least 12 characters.");
    if (mode === "register" && !/^[a-f0-9-]{36}$/i.test(gymId)) throw new Error("The local gym ID is invalid.");
    const result = await apiAuth(apiUrl, email, password, mode, gymId);
    if (result.gymId !== gymId) throw new Error("This backup account belongs to a different gym.");
    saveBackupCredentials(apiUrl, email, gymId, result.token);
    writeBackupStatus({ lastError: null });
    scheduleCloudBackup(1000);
    const status = await performCloudBackup();
    return { ok: true, message: status.lastError ? `Backup account connected. ${status.lastError}` : "Cloud backup connected and saved.", status: readBackupStatus() };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Cloud backup could not be connected." };
  }
});

ipcMain.handle("backup:now", async event => {
  if (!checkIpcSender(event)) return { ok: false, message: "This request did not come from the POS window." };
  if (!backupSettings?.token) return { ok: false, message: "Connect cloud backup first." };
  const status = await performCloudBackup();
  return { ok: !status.lastError, message: status.lastError || "Cloud backup is up to date.", status };
});

ipcMain.handle("backup:restore", async (event, input) => {
  if (!checkIpcSender(event)) return { ok: false, message: "This request did not come from the POS window." };
  try { return await restoreCloudBackup(input); }
  catch (error) { return { ok: false, message: error instanceof Error ? error.message : "Cloud backup restore failed." }; }
});

async function createMainWindow(origin) {
  windowRef = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 980,
    minHeight: 680,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: "#f3f6f7",
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  windowRef.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  windowRef.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(origin + "/")) event.preventDefault();
  });
  windowRef.once("ready-to-show", () => windowRef && windowRef.show());
  await windowRef.loadURL(origin + "/login");
  windowRef.on("closed", () => { windowRef = undefined; });
}

async function stopWhatsAppWorker() {
  const keyFile = path.join(whatsappRoot, "worker.key");
  if (!existsSync(keyFile)) return;
  let key;
  let port = 38642;
  try {
    key = readFileSync(keyFile, "utf8").trim();
    const portFile = path.join(whatsappRoot, "worker.port");
    if (existsSync(portFile)) port = Number(readFileSync(portFile, "utf8").trim());
  } catch { return; }
  if (!/^[a-f0-9]{64}$/.test(key) || !Number.isInteger(port) || port < 1024 || port > 65535) return;
  try {
    await fetch(`http://127.0.0.1:${port}/shutdown`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(2500)
    });
  } catch {}
}

async function closeServices() {
  await performCloudBackup();
  await stopWhatsAppWorker();
  if (serverProcess && serverProcess.exitCode === null) {
    serverProcess.kill();
    await Promise.race([new Promise(resolve => serverProcess.once("exit", resolve)), delay(2500)]);
  }
}

const lock = app.requestSingleInstanceLock();
if (!lock) app.quit();
else {
  app.on("second-instance", () => {
    if (windowRef) {
      if (windowRef.isMinimized()) windowRef.restore();
      windowRef.focus();
    }
  });
  app.whenReady().then(async () => {
    try {
      loadBackupCredentials();
      const origin = await startServer();
      await createMainWindow(origin);
      watchDatabase();
      scheduleCloudBackup();
      app.on("activate", () => {
        if (windowRef) windowRef.show();
        else void createMainWindow(origin);
      });
    } catch (error) {
      logLine(`startup-error ${error instanceof Error ? error.message : "unknown"}`);
      dialog.showErrorBox("Pulse Gym POS could not start", error instanceof Error ? error.message : "The local POS could not start.");
      app.quit();
    }
  });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", event => {
    if (quitting) return;
    event.preventDefault();
    quitting = true;
    void closeServices().finally(() => app.exit(0));
  });
}
