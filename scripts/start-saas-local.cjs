const { spawn } = require("node:child_process");
const path = require("node:path");

const nextBin = path.join(__dirname, "..", "node_modules", "next", "dist", "bin", "next");
const child = spawn(process.execPath, [nextBin, "dev", "--hostname", "127.0.0.1", ...process.argv.slice(2)], {
  cwd: path.join(__dirname, ".."),
  env: { ...process.env, GYM_BACKEND: "supabase" },
  stdio: "inherit",
});

child.on("error", (error) => {
  console.error("Could not start the SaaS development server:", error.message);
  process.exitCode = 1;
});
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exitCode = code ?? 1;
});
