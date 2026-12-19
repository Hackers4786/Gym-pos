import test from "node:test";
import assert from "node:assert/strict";
import { normalizePhone, balance, memberStatus, eligible, autoReminderEligible, feeReminderText, reminderLink, metrics, dateInZone } from "../lib/domain.ts";
import type { GymData } from "../lib/types.ts";
const data:GymData={
 gym:{id:"g",name:"Test Gym",currency:"PKR",timezone:"Asia/Karachi"},today:"2026-12-19",
 members:[{id:"m",gym_id:"g",member_code:1,name:"Test Member",phone:"03001234567",whatsapp:"923001234567",whatsapp_consent:true,photo_url:null,registered_on:"2026-12-01",archived_at:null,created_at:"2026-12-01"}],
 plans:[{id:"p",name:"Monthly",duration_months:1,duration_days:0,price:1000,description:"",active:true}],
 memberships:[{id:"c",member_id:"m",plan_id:"p",start_date:"2026-12-01",end_date:"2026-12-31",fee:1000,discount:100,created_at:"2026-12-01"}],
 payments:[{id:"p1",membership_id:"c",amount:400,method:"cash",paid_on:"2026-12-19",reference:null,created_at:"2026-12-19"}],
 attendance:[],expenses:[{id:"e",category:"Rent",amount:100,expense_date:"2026-12-19",description:"Rent"}],reminders:[]
};
test("international number validation",()=>{
 assert.equal(normalizePhone("+92 300 1234567"),"923001234567");
 assert.equal(normalizePhone("00923001234567"),"923001234567");
 assert.equal(normalizePhone("03001234567"),null);
});
test("balances, status and financial totals",()=>{
 assert.equal(balance(data.memberships[0],data),500);
 assert.equal(memberStatus("m",data),"Active");
 assert.equal(metrics(data).profit,300);
 assert.equal(dateInZone(new Date("2026-12-18T20:00:00Z"),"Asia/Karachi"),"2026-12-19");
});
test("reminders require consent, unpaid balance and no previous confirmation",()=>{
 const c=data.memberships[0];
 assert.equal(eligible(c,data),true);
 assert.match(reminderLink(c,data)!,/^https:\/\/wa\.me\/923001234567\?text=/);
 assert.equal(eligible(c,{...data,members:[{...data.members[0],whatsapp_consent:false}]}),false);
 assert.equal(eligible(c,{...data,reminders:[{id:"r",membership_id:"c",sent_at:"2026-12-19"}]}),false);
 assert.equal(eligible(c,{...data,payments:[{...data.payments[0],amount:900}]}),false);
});
test("automatic reminders exclude future cycles and fictional demo numbers",()=>{
 const c=data.memberships[0];
 assert.equal(autoReminderEligible(c,data),true);
 assert.equal(autoReminderEligible({...c,start_date:"2026-12-20"},data),false);
 assert.equal(autoReminderEligible(c,{...data,members:[{...data.members[0],whatsapp:"+12025550110"}]}),false);
 assert.equal(autoReminderEligible(c,{...data,members:[{...data.members[0],whatsapp_consent:false}]}),false);
 assert.match(feeReminderText(c,data),/Test Member.*Test Gym.*500/);
});

