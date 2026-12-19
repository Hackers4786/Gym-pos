import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createOwner,database } from "../lib/local/core.ts";
import { localMutate,localLoadData,syncLocalRenewals } from "../lib/local/service.ts";
import { cycleDate,paymentQueue,paymentStage } from "../lib/domain.ts";

test("a cached database connection receives the renewal migration",()=>{
 const dir=mkdtempSync(join(tmpdir(),"gym-migration-")),path=join(dir,"old.sqlite");
 const previous=process.env.GYM_DATA_PATH;
 const globalDb=globalThis as typeof globalThis & {pulseDb?:DatabaseSync;pulseDbPath?:string};
 const old=new DatabaseSync(path);
 try {
  process.env.GYM_DATA_PATH=path;globalDb.pulseDb=old;globalDb.pulseDbPath=path;
  assert.equal(database(),old);
  assert.ok(old.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='renewal_schedules'").get());
 } finally {
  old.close();delete globalDb.pulseDb;delete globalDb.pulseDbPath;
  if(previous===undefined)delete process.env.GYM_DATA_PATH;else process.env.GYM_DATA_PATH=previous;
  rmSync(dir,{recursive:true,force:true,maxRetries:3});
 }
});

test("custom enrollment creates anchored renewals three days before billing",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"gym-renewals-"));
 const previous=process.env.GYM_DATA_PATH;
 process.env.GYM_DATA_PATH=join(dir,"test.sqlite");
 try {
  const owner=await createOwner("renew@example.test","a long test password","Test Gym");
  const gym={id:owner.gym,name:"Test Gym",currency:"PKR",timezone:"Asia/Karachi"};
  const write=(kind:string,v:unknown)=>localMutate(kind,v,owner.gym,owner.owner);
  const member={name:"Member",phone:"03001234567",whatsapp:"+923001234567",whatsapp_consent:true,photo_url:"",registered_on:"2030-01-31"};
  const custom_plan={name:"Personal monthly",duration_months:1,duration_days:0,price:6000};
  assert.equal(write("assignment",{member,custom_plan,start_date:"2030-01-31",discount:500,repeat:true}).ok,true);
  let data=localLoadData(gym);
  const memberId=data.members[0].id;
  assert.equal(data.renewals?.[0].next_date,"2030-02-28");
  assert.equal(cycleDate("2030-01-31",1,0,2),"2030-03-31");
  syncLocalRenewals(owner.gym,"2030-02-24");
  assert.equal(localLoadData(gym).memberships.length,1);
  syncLocalRenewals(owner.gym,"2030-02-25");
  syncLocalRenewals(owner.gym,"2030-02-25");
  data=localLoadData(gym);
  const feb=data.memberships.find(c=>c.start_date==="2030-02-28")!;
  assert.ok(feb);
  assert.equal(feb.end_date,"2030-03-30");
  const view={...data,today:"2030-02-25"};
  assert.ok(paymentQueue(view).some(c=>c.id===feb.id));
  assert.equal(paymentStage(feb,view),"Upcoming");
  assert.equal(write("stopRenewal",memberId).ok,true);
  syncLocalRenewals(owner.gym,"2030-03-28");
  assert.equal(localLoadData(gym).memberships.length,2);
  const before=localLoadData(gym);
  assert.equal(write("assignment",{member_id:memberId,custom_plan,start_date:"2030-02-01",discount:0,repeat:true}).ok,false);
  const after=localLoadData(gym);
  assert.equal(after.plans.length,before.plans.length);
  assert.equal(after.memberships.length,before.memberships.length);
 } finally {
  database().close();
  if(previous===undefined)delete process.env.GYM_DATA_PATH;else process.env.GYM_DATA_PATH=previous;
  rmSync(dir,{recursive:true,force:true,maxRetries:3});
 }
});
