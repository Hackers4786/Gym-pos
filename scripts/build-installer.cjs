const { spawnSync } = require("node:child_process");
const { copyFileSync, cpSync, existsSync, mkdirSync, rmSync, writeFileSync } = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const standalone = path.join(root, ".next", "standalone");
const electronApp = path.join(root, "electron-app");
const npmCli = process.env.npm_execpath;
const cacheRoot = path.join(root, "work", "electron-cache");
const buildCacheRoot = path.join(root, "work", "electron-builder-cache");
const localAppDataRoot = path.join(root, "work", "installer-localappdata");
mkdirSync(cacheRoot, { recursive: true });
mkdirSync(buildCacheRoot, { recursive: true });
mkdirSync(localAppDataRoot, { recursive: true });
process.env.ELECTRON_CACHE ||= cacheRoot;
process.env.ELECTRON_BUILDER_CACHE ||= buildCacheRoot;

function run(args, env = process.env) {
  const result = spawnSync(process.execPath, [npmCli, ...args], { cwd: root, env, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}

if (!npmCli) throw new Error("Run this script through npm run build:installer.");
if (process.env.GYM_SKIP_NEXT_BUILD !== "1") run(["run", "build"], { ...process.env, GYM_DESKTOP_BUILD: "1" });
if (!existsSync(path.join(standalone, "server.js"))) throw new Error("Next.js did not create the standalone server.");

const publicDir = path.join(root, "public");
if (existsSync(publicDir)) cpSync(publicDir, path.join(standalone, "public"), { recursive: true, force: true });
cpSync(path.join(root, ".next", "static"), path.join(standalone, ".next", "static"), { recursive: true, force: true });
for (const name of [".env", ".env.local", ".env.production", ".env.production.local"]) {
  rmSync(path.join(standalone, name), { force: true });
}

const copiedWorkerFiles = [
  ["scripts/whatsapp-worker.ts", "scripts/whatsapp-worker.ts"],
  ["lib/whatsapp-ipc.ts", "lib/whatsapp-ipc.ts"],
  ["lib/whatsapp-web.ts", "lib/whatsapp-web.ts"]
];
for (const [source, destination] of copiedWorkerFiles) {
  const sourcePath = path.join(root, source);
  const destinationPath = path.join(standalone, destination);
  mkdirSync(path.dirname(destinationPath), { recursive: true });
  copyFileSync(sourcePath, destinationPath);
}

const rootPackage = require(path.join(root, "package.json"));
mkdirSync(electronApp, { recursive: true });
copyFileSync(path.join(root, "electron", "main.cjs"), path.join(electronApp, "main.cjs"));
copyFileSync(path.join(root, "electron", "preload.cjs"), path.join(electronApp, "preload.cjs"));
writeFileSync(path.join(electronApp, "package.json"), JSON.stringify({
  name: "pulse-gym-pos-desktop",
  version: rootPackage.version,
  private: true,
  description: rootPackage.description,
  author: rootPackage.author,
  main: "main.cjs",
  build: {
    appId: "com.hackershub.gympos",
    productName: "Pulse Gym POS",
    electronVersion: "45.8.2",
    directories: { output: path.join(root, "release") },
    files: ["package.json", "main.cjs", "preload.cjs"],
    npmRebuild: false,
    nodeGypRebuild: false,
    extraResources: [{ from: standalone, to: "desktop-server" }],
    win: { target: [{ target: "dir", arch: ["x64"] }] }
  }
}, null, 2) + "\n");

const builderResult = spawnSync(process.execPath, [path.join(root, "node_modules", "electron-builder", "out", "cli", "cli.js"), "--win", "dir", "--x64"], {
  cwd: electronApp,
  stdio: "inherit",
  env: {
  ...process.env,
  LOCALAPPDATA: localAppDataRoot,
  ELECTRON_CACHE: cacheRoot,
  ELECTRON_BUILDER_CACHE: buildCacheRoot
  }
});
if (builderResult.error) throw builderResult.error;
if (builderResult.status !== 0) process.exit(builderResult.status || 1);

const releaseDir = path.join(root, "release");
const payloadDir = path.join(releaseDir, "installer-payload");
const payloadZip = path.join(payloadDir, "gym-pos.zip");
const setupFile = path.join(releaseDir, `Pulse-Gym-POS-Setup-${rootPackage.version}.exe`);
mkdirSync(payloadDir, { recursive: true });
const sevenZip = path.join(buildCacheRoot, "7zip@1.0.0", "7zip-win-x64-a34pt", "bin", "7za.exe");
const archiveResult = spawnSync(sevenZip, ["a", "-tzip", "-mx=1", "-mmt=on", payloadZip, "."], {
  cwd: path.join(releaseDir, "win-unpacked"),
  stdio: "inherit"
});
if (archiveResult.error) throw archiveResult.error;
if (archiveResult.status !== 0) process.exit(archiveResult.status || 1);

copyFileSync(path.join(root, "installer", "install.ps1"), path.join(payloadDir, "install.ps1"));
copyFileSync(path.join(root, "installer", "uninstall.ps1"), path.join(payloadDir, "uninstall.ps1"));
const compiler = path.join(process.env.SystemRoot || "C:\\Windows", "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");
if (!existsSync(compiler)) throw new Error("The Windows .NET Framework C# compiler was not found; install .NET Framework 4.x to build the setup app.");
try { rmSync(setupFile, { force: true }); } catch {}
const installerResult = spawnSync(compiler, [
  "/nologo", "/target:winexe", "/platform:anycpu", "/optimize+",
  `/out:${setupFile}`,
  `/resource:${payloadZip},GymPosPayload`,
  `/resource:${path.join(payloadDir, "install.ps1")},GymPosInstallScript`,
  `/resource:${path.join(payloadDir, "uninstall.ps1")},GymPosUninstallScript`,
  "/reference:System.Windows.Forms.dll",
  path.join(root, "installer", "Bootstrapper.cs")
], { cwd: payloadDir, stdio: "inherit" });
if (installerResult.error) throw installerResult.error;
if (installerResult.status !== 0) process.exit(installerResult.status || 1);
if (!existsSync(setupFile)) throw new Error("IExpress did not create the Windows setup file.");
console.log(`Windows installer created at ${setupFile}`);
