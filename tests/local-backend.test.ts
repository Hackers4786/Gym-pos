import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, existsSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { createOwner, authenticate, sessionOwner, revokeSession, database } from "../lib/local/core.ts";
import { localMutate, localLoadData } from "../lib/local/service.ts";

test("local owner authentication and gym billing lifecycle",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"pulse-test-"));
 process.env.GYM_DATA_PATH=join(dir,"test.sqlite");
 try {
  const a=await createOwner("owner@example.test","a long test password","Test Gym");
  const b=await createOwner("other@example.test","another test password","Other Gym");
  assert.equal(await authenticate("owner@example.test","wrong password"),null);
  const token=await authenticate("owner@example.test","a long test password");
  assert.ok(token);
  const ctx=sessionOwner(token);
  assert.equal(ctx?.gym.id,a.gym);
  assert.ok(ctx);
  const write=(kind:string,input:unknown)=>localMutate(kind,input,a.gym,a.owner);
  assert.equal(write("member",{name:"Test Member",phone:"03001234567",whatsapp:"+923001234567",whatsapp_consent:true,photo_url:"",registered_on:"2026-12-01"}).ok,true);
  assert.equal(write("plan",{name:"Monthly",duration_months:1,duration_days:0,price:1000,description:"",active:true}).ok,true);
  let data=localLoadData(ctx.gym);
  assert.equal(data.members.length,1);
  const member=data.members[0].id,plan=data.plans[0].id;
  assert.equal(write("membership",{member_id:member,plan_id:plan,start_date:"2026-12-01",discount:100}).ok,true);
  assert.equal(write("membership",{member_id:member,plan_id:plan,start_date:"2026-12-10",discount:0}).ok,false);
  data=localLoadData(ctx.gym);
  const cycle=data.memberships[0].id;
  const payment={membership_id:cycle,amount:400,method:"cash",paid_on:"2026-12-19",reference:"",request_id:randomUUID()};
  assert.equal(write("payment",payment).ok,true);
  assert.equal(write("payment",payment).ok,true);
  assert.equal(write("payment",{...payment,amount:600,request_id:randomUUID()}).ok,false);
  assert.equal(localLoadData(ctx.gym).payments.length,1);
  assert.equal(localMutate("payment",payment,b.gym,b.owner).ok,false);
  assert.equal(write("reminder",cycle).ok,true);
  assert.equal(write("reminder",cycle).ok,false);
  const reminder=localLoadData(ctx.gym).reminders[0];
  assert.equal(localMutate("undoReminder",reminder.id,b.gym,b.owner).ok,false);
  assert.equal(write("undoReminder",reminder.id).ok,true);
  assert.equal(write("reminder",cycle).ok,true);
  assert.equal(write("checkin",member).ok,true);
  assert.equal(write("checkin",member).ok,false);
  assert.equal(write("expense",{category:"Rent",amount:200,expense_date:"2026-12-19",description:"Rent"}).ok,true);
  const loaded=localLoadData(ctx.gym);
  for(const rows of [loaded.members,loaded.plans,loaded.memberships,loaded.payments,loaded.attendance,loaded.expenses,loaded.reminders]) {
   for(const row of rows)assert.equal(Object.getPrototypeOf(row),Object.prototype);
  }
  revokeSession(token);
  assert.equal(sessionOwner(token),null);
 } finally {
  database().close();
  for(const file of ["test.sqlite","test.sqlite-wal","test.sqlite-shm"]) {
   const p=join(dir,file);if(existsSync(p))unlinkSync(p);
  }
  rmdirSync(dir);
 }
});

