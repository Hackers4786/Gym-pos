import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { waStatus, logoutWa, ensureSavedWa } from "../lib/whatsapp-web.ts";

test("explicit logout prevents restoration of a saved link",async()=>{
 const root=mkdtempSync(join(tmpdir(),"gym-wa-test-"));
 const previous=process.env.GYM_WHATSAPP_DATA_PATH;
 process.env.GYM_WHATSAPP_DATA_PATH=root;
 const gym="11111111-1111-4111-8111-111111111111";
 const profile=join(root,"sessions","session-"+gym);
 try {
  mkdirSync(profile,{recursive:true});
  mkdirSync(join(root,"links"),{recursive:true});
  writeFileSync(join(root,"links",gym+".linked"),"1");
  assert.equal(waStatus(gym).linked,true);
  const result=await logoutWa(gym);
  assert.equal(result.linked,false);
  assert.equal(existsSync(profile),false);
  assert.equal(existsSync(join(root,"links",gym+".disabled")),true);
  // A leftover profile must never override an explicit logout.
  mkdirSync(profile,{recursive:true});
  ensureSavedWa(gym);
  assert.equal(waStatus(gym).phase,"idle");
 } finally {
  const state=globalThis as typeof globalThis & {pulseWaDb?:DatabaseSync};
  state.pulseWaDb?.close();delete state.pulseWaDb;
  if(previous===undefined)delete process.env.GYM_WHATSAPP_DATA_PATH;
  else process.env.GYM_WHATSAPP_DATA_PATH=previous;
  rmSync(root,{recursive:true,force:true,maxRetries:3});
 }
});
