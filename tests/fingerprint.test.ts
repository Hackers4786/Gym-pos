import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verifyFingerprintEvent } from "../lib/fingerprint.ts";
import { createOwner, database } from "../lib/local/core.ts";
import { localMutate, localLoadData } from "../lib/local/service.ts";
import { recordLocalFingerprint } from "../lib/local/fingerprint.ts";

test("scanner events require a fresh valid signature and a matched result",()=>{
 const secret="a".repeat(32),timestamp=Date.now();
 const body=JSON.stringify({event_id:randomUUID(),timestamp,member_code:42,result:"matched"});
 const sign=(s:string)=>createHmac("sha256",secret).update(s).digest("hex");
 assert.equal(verifyFingerprintEvent(body,sign(body),secret,timestamp)?.member_code,42);
 assert.equal(verifyFingerprintEvent(body+" ",sign(body),secret,timestamp),null);
 assert.equal(verifyFingerprintEvent(body,sign(body),secret,timestamp+60001),null);
 const unmatched=body.replace("matched","unmatched");
 assert.equal(verifyFingerprintEvent(unmatched,sign(unmatched),secret,timestamp),null);
});
test("scanner check-in is gym scoped and idempotent",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"pulse-scan-"));process.env.GYM_DATA_PATH=join(dir,"test.sqlite");
 try {
  const a=await createOwner("a@example.test","long test password","A");
  const b=await createOwner("b@example.test","long test password","B");
  assert.equal(localMutate("member",{name:"Member",phone:"1234567",whatsapp:"",whatsapp_consent:false,photo_url:"",registered_on:"2026-12-01"},a.gym,a.owner).ok,true);
  const code=Number(database().prepare("SELECT member_code FROM members WHERE gym_id=?").get(a.gym)?.member_code);
  const event=randomUUID();
  assert.equal(recordLocalFingerprint(b.gym,code,event),"member_not_found");
  assert.equal(recordLocalFingerprint(a.gym,code,event),"checked_in");
  assert.equal(recordLocalFingerprint(a.gym,code,event),"checked_in");
  assert.equal(recordLocalFingerprint(a.gym,code,randomUUID()),"already_checked_in");
  assert.equal(localLoadData({id:a.gym,name:"A",currency:"PKR",timezone:"Asia/Karachi"}).attendance.length,1);
 } finally {database().close();rmSync(dir,{recursive:true,force:true});}
});
