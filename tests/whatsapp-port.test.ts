import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ipcConfig, selectAlternateWorkerPort } from "../lib/whatsapp-ipc.ts";

test("a separate WhatsApp data directory can retain an alternate worker port",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"pulse-wa-port-"));
 process.env.GYM_WHATSAPP_DATA_PATH=dir;delete process.env.GYM_WHATSAPP_WORKER_PORT;
 try {
  assert.equal(ipcConfig().port,38642);
  await selectAlternateWorkerPort();
  const port=ipcConfig().port;
  assert.ok(port>=1024&&port!==38642);
  await selectAlternateWorkerPort();assert.equal(ipcConfig().port,port);
  process.env.GYM_WHATSAPP_WORKER_PORT="39001";assert.equal(ipcConfig().port,39001);
 } finally {delete process.env.GYM_WHATSAPP_WORKER_PORT;delete process.env.GYM_WHATSAPP_DATA_PATH;rmSync(dir,{recursive:true,force:true});}
});
