import { z } from "zod";
import { database, transaction, uid, now, audit } from "./core.ts";
import { dateInZone, shiftDay, normalizePhone, cycleDate } from "../domain.ts";
import * as schema from "../validation.ts";
import type { GymData, Result } from "../types";

const cents=(v:number)=>Math.round(v*100);
class RuleError extends Error {}
function requireRule(test:unknown,message:string):asserts test {
 if(!test)throw new RuleError(message);
}
function finishDate(start:string,months:number,days:number) {
 if(days)return shiftDay(start,days-1);
 const [y,m,d]=start.split("-").map(Number);
 const target=new Date(Date.UTC(y,m-1+months,1,12));
 const last=new Date(Date.UTC(target.getUTCFullYear(),target.getUTCMonth()+1,0)).getUTCDate();
 target.setUTCDate(Math.min(d,last));
 return shiftDay(target.toISOString().slice(0,10),-1);
}
export function syncLocalRenewals(g:string,today:string) {
 const db=database();
 if(!db.prepare("SELECT 1 FROM renewal_schedules WHERE gym_id=? AND enabled=1 LIMIT 1").get(g))return;
 transaction(()=>{
  const schedules=db.prepare("SELECT * FROM renewal_schedules WHERE gym_id=? AND enabled=1").all(g);
  const horizon=shiftDay(today,3);
  for(const s of schedules) {
   const member=String(s.member_id),months=Number(s.duration_months),days=Number(s.duration_days),anchor=String(s.anchor_date);
   if(!db.prepare("SELECT 1 FROM members WHERE gym_id=? AND id=? AND archived_at IS NULL").get(g,member))continue;
   let index=Number(s.next_index);
   for(let count=0;count<120;count++) {
    const start=cycleDate(anchor,months,days,index);
    if(start>horizon)break;
    const end=shiftDay(cycleDate(anchor,months,days,index+1),-1);
    const overlap=db.prepare("SELECT start_date FROM memberships WHERE gym_id=? AND member_id=? AND start_date<=? AND end_date>=? LIMIT 1").get(g,member,end,start);
    if(overlap&&overlap.start_date!==start) {
     db.prepare("UPDATE renewal_schedules SET enabled=0,paused_reason=? WHERE gym_id=? AND member_id=?").run("Overlapping membership dates. Assign a new schedule.",g,member);
     break;
    }
    if(!overlap)db.prepare("INSERT INTO memberships VALUES (?,?,?,?,?,?,?,?,?)").run(uid(),g,member,String(s.plan_id),start,end,Number(s.fee_cents),Number(s.discount_cents),now());
    index++;
    db.prepare("UPDATE renewal_schedules SET next_index=? WHERE gym_id=? AND member_id=?").run(index,g,member);
   }
  }
 });
}
export function localLoadData(gym:GymData["gym"]):GymData {
 const db=database(),g=gym.id;
 const today=dateInZone(new Date(),gym.timezone);
 syncLocalRenewals(g,today);
 // SQLite returns rows with null prototypes. React Server Components require
 // plain objects when passing database records to client components.
 const rows=(sql:string)=>db.prepare(sql).all(g).map(row=>({...row}));
 const members=rows("SELECT * FROM members WHERE gym_id=? ORDER BY member_code").map(r=>({...r,whatsapp_consent:!!r.whatsapp_consent}));
 const plans=rows("SELECT id,name,duration_months,duration_days,price_cents/100.0 AS price,description,active FROM plans WHERE gym_id=?").map(r=>({...r,active:!!r.active}));
 const memberships=rows("SELECT id,member_id,plan_id,start_date,end_date,fee_cents/100.0 AS fee,discount_cents/100.0 AS discount,created_at FROM memberships WHERE gym_id=?");
 const payments=rows("SELECT id,membership_id,amount_cents/100.0 AS amount,method,paid_on,reference,created_at,request_id FROM payments WHERE gym_id=?");
 const attendance=rows("SELECT id,member_id,checked_in,checked_out FROM attendance WHERE gym_id=?");
 const expenses=rows("SELECT id,category,amount_cents/100.0 AS amount,expense_date,description FROM expenses WHERE gym_id=?");
 const reminders=rows("SELECT id,membership_id,sent_at FROM reminders WHERE gym_id=?");
 const renewals=rows("SELECT member_id,plan_id,anchor_date,duration_months,duration_days,next_index,enabled,paused_reason FROM renewal_schedules WHERE gym_id=?").map(r=>({...r,enabled:!!r.enabled,next_date:cycleDate(String(r.anchor_date),Number(r.duration_months),Number(r.duration_days),Number(r.next_index))}));
 return {gym,members,plans,memberships,payments,attendance,expenses,reminders,renewals,today} as unknown as GymData;
}
export function localMutate(kind:string,input:unknown,g:string,owner:string):Result {
 try {
  transaction(()=>{
   const db=database();
   const get=(sql:string,...args:(string|number|null)[])=>db.prepare(sql).get(...args);
   const run=(sql:string,...args:(string|number|null)[])=>db.prepare(sql).run(...args);
   const log=(entity:string,op:string,id:string)=>audit(g,owner,entity,op,id);
   requireRule(get("SELECT id FROM owners WHERE id=? AND gym_id=?",owner,g),"Access denied.");
   if(kind==="assignment") {
    const v=schema.assignment.parse(input);
    let memberId=v.member_id;
    if(v.member) {
     memberId=uid();
     const m=v.member;
     const code=Number(get("SELECT coalesce(max(member_code),1000)+1 AS n FROM members WHERE gym_id=?",g)?.n);
     run("INSERT INTO members VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",memberId,g,code,m.name,m.phone,m.whatsapp,Number(m.whatsapp_consent),m.photo_url??null,m.registered_on,null,now(),now());
     log("members","insert",memberId);
    }
    requireRule(memberId&&get("SELECT id FROM members WHERE gym_id=? AND id=? AND archived_at IS NULL",g,memberId),"Member not found.");
    let planId=v.plan_id;
    if(v.custom_plan) {
     const p=v.custom_plan;planId=uid();
     run("INSERT INTO plans VALUES (?,?,?,?,?,?,?,?,?,?)",planId,g,p.name,p.duration_months,p.duration_days,cents(p.price),"Custom membership",1,now(),now());
     log("plans","insert",planId);
    }
    const p=get("SELECT * FROM plans WHERE gym_id=? AND id=? AND active=1",g,planId??null);
    requireRule(p&&planId,"Active plan not found.");
    requireRule(cents(v.discount)<=Number(p.price_cents),"Discount exceeds plan price.");
    const months=Number(p.duration_months),days=Number(p.duration_days);
    const end=shiftDay(cycleDate(v.start_date,months,days,1),-1);
    requireRule(!get("SELECT id FROM memberships WHERE gym_id=? AND member_id=? AND start_date<=? AND end_date>=?",g,memberId,end,v.start_date),"Membership dates overlap an existing billing cycle.");
    const cycle=uid();
    run("INSERT INTO memberships VALUES (?,?,?,?,?,?,?,?,?)",cycle,g,memberId,planId,v.start_date,end,Number(p.price_cents),cents(v.discount),now());
    log("memberships","insert",cycle);
    if(v.repeat) {
     run(`INSERT INTO renewal_schedules VALUES (?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(gym_id,member_id) DO UPDATE SET plan_id=excluded.plan_id,anchor_date=excluded.anchor_date,
      duration_months=excluded.duration_months,duration_days=excluded.duration_days,fee_cents=excluded.fee_cents,
      discount_cents=excluded.discount_cents,next_index=1,enabled=1,paused_reason=NULL`,
      g,memberId,planId,v.start_date,months,days,Number(p.price_cents),cents(v.discount),1,1,null);
    } else run("UPDATE renewal_schedules SET enabled=0,paused_reason=NULL WHERE gym_id=? AND member_id=?",g,memberId);
   } else if(kind==="stopRenewal") {
    const memberId=schema.id.parse(input);
    requireRule(run("UPDATE renewal_schedules SET enabled=0,paused_reason=NULL WHERE gym_id=? AND member_id=?",g,memberId).changes,"Renewal schedule not found.");
    log("renewal_schedules","stop",memberId);
   } else if(kind==="member") {
    const v=schema.member.parse(input),id=v.id??uid();
    if(v.id) {
     const res=run("UPDATE members SET name=?,phone=?,whatsapp=?,whatsapp_consent=?,photo_url=?,registered_on=?,updated_at=? WHERE gym_id=? AND id=? AND archived_at IS NULL",v.name,v.phone,v.whatsapp,Number(v.whatsapp_consent),v.photo_url,v.registered_on,now(),g,id);
     requireRule(res.changes,"Member not found.");
    } else {
     const code=Number(get("SELECT coalesce(max(member_code),1000)+1 AS n FROM members WHERE gym_id=?",g)?.n);
     run("INSERT INTO members VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",id,g,code,v.name,v.phone,v.whatsapp,Number(v.whatsapp_consent),v.photo_url??null,v.registered_on,null,now(),now());
    }
    log("members",v.id?"update":"insert",id);
   } else if(kind==="archive") {
    const id=schema.id.parse(input);
    requireRule(run("UPDATE members SET archived_at=?,updated_at=? WHERE gym_id=? AND id=? AND archived_at IS NULL",now(),now(),g,id).changes,"Member not found.");
    log("members","archive",id);
   } else if(kind==="plan") {
    const v=schema.plan.parse(input),id=v.id??uid();
    if(v.id)requireRule(run("UPDATE plans SET name=?,duration_months=?,duration_days=?,price_cents=?,description=?,active=?,updated_at=? WHERE gym_id=? AND id=?",v.name,v.duration_months,v.duration_days,cents(v.price),v.description,Number(v.active),now(),g,id).changes,"Plan not found.");
    else run("INSERT INTO plans VALUES (?,?,?,?,?,?,?,?,?,?)",id,g,v.name,v.duration_months,v.duration_days,cents(v.price),v.description,Number(v.active),now(),now());
    log("plans",v.id?"update":"insert",id);
   } else if(kind==="membership") {
    const v=schema.membership.parse(input),id=uid();
    requireRule(get("SELECT id FROM members WHERE gym_id=? AND id=? AND archived_at IS NULL",g,v.member_id),"Member not found.");
    const p=get("SELECT * FROM plans WHERE gym_id=? AND id=? AND active=1",g,v.plan_id);
    requireRule(p,"Active plan not found.");
    requireRule(cents(v.discount)<=Number(p.price_cents),"Discount exceeds plan price.");
    const end=finishDate(v.start_date,Number(p.duration_months),Number(p.duration_days));
    requireRule(!get("SELECT id FROM memberships WHERE gym_id=? AND member_id=? AND start_date<=? AND end_date>=?",g,v.member_id,end,v.start_date),"Membership dates overlap an existing billing cycle.");
    run("INSERT INTO memberships VALUES (?,?,?,?,?,?,?,?,?)",id,g,v.member_id,v.plan_id,v.start_date,end,Number(p.price_cents),cents(v.discount),now());
    log("memberships","insert",id);
   } else if(kind==="payment") {
    const v=schema.payment.parse(input),amount=cents(v.amount),ref=v.reference||null;
    const prior=get("SELECT * FROM payments WHERE gym_id=? AND request_id=?",g,v.request_id);
    if(prior) {
     requireRule(prior.membership_id===v.membership_id&&Number(prior.amount_cents)===amount&&prior.method===v.method&&prior.paid_on===v.paid_on&&prior.reference===ref,"Request ID already used.");
     return;
    }
    const c=get("SELECT fee_cents-discount_cents AS due FROM memberships WHERE gym_id=? AND id=?",g,v.membership_id);
    requireRule(c,"Billing cycle not found.");
    const paid=Number(get("SELECT coalesce(sum(amount_cents),0) AS n FROM payments WHERE gym_id=? AND membership_id=?",g,v.membership_id)?.n);
    requireRule(amount<=Number(c.due)-paid,"Amount exceeds outstanding balance.");
    const id=uid();
    run("INSERT INTO payments VALUES (?,?,?,?,?,?,?,?,?)",id,g,v.membership_id,amount,v.method,v.paid_on,ref,v.request_id,now());
    log("payments","insert",id);
   } else if(kind==="reminder") {
    const cycle=schema.id.parse(input);
    const c=get("SELECT c.fee_cents-c.discount_cents AS due,m.whatsapp,m.whatsapp_consent,m.archived_at FROM memberships c JOIN members m ON m.id=c.member_id AND m.gym_id=c.gym_id WHERE c.gym_id=? AND c.id=?",g,cycle);
    requireRule(c&&c.whatsapp_consent&&!c.archived_at&&normalizePhone(String(c.whatsapp??"")),"Member is not eligible.");
    const paid=Number(get("SELECT coalesce(sum(amount_cents),0) AS n FROM payments WHERE gym_id=? AND membership_id=?",g,cycle)?.n);
    requireRule(Number(c.due)>paid,"Already paid.");
    requireRule(!get("SELECT id FROM reminders WHERE gym_id=? AND membership_id=?",g,cycle),"Reminder already recorded.");
    const id=uid();run("INSERT INTO reminders VALUES (?,?,?,?)",id,g,cycle,now());log("reminders","insert",id);
   } else if(kind==="undoReminder") {
    const id=schema.id.parse(input);
    requireRule(run("DELETE FROM reminders WHERE gym_id=? AND id=?",g,id).changes,"Reminder not found.");
    log("reminders","undo",id);
   } else if(kind==="checkin") {
    const member=schema.id.parse(input);
    requireRule(get("SELECT id FROM members WHERE gym_id=? AND id=? AND archived_at IS NULL",g,member),"Member not found.");
    requireRule(!get("SELECT id FROM attendance WHERE gym_id=? AND member_id=? AND checked_out IS NULL",g,member),"Member is already checked in.");
    const id=uid();run("INSERT INTO attendance VALUES (?,?,?,?,?)",id,g,member,now(),null);log("attendance","insert",id);
   } else if(kind==="checkout") {
    const id=schema.id.parse(input);
    requireRule(run("UPDATE attendance SET checked_out=? WHERE gym_id=? AND id=? AND checked_out IS NULL",now(),g,id).changes,"Open check-in not found.");
    log("attendance","update",id);
   } else if(kind==="expense") {
    const v=schema.expense.parse(input),id=v.id??uid();
    if(v.id)requireRule(run("UPDATE expenses SET category=?,amount_cents=?,expense_date=?,description=?,updated_at=? WHERE gym_id=? AND id=?",v.category,cents(v.amount),v.expense_date,v.description,now(),g,id).changes,"Expense not found.");
    else run("INSERT INTO expenses VALUES (?,?,?,?,?,?,?,?)",id,g,v.category,cents(v.amount),v.expense_date,v.description,now(),now());
    log("expenses",v.id?"update":"insert",id);
   } else if(kind==="deleteExpense") {
    const id=schema.id.parse(input);
    requireRule(run("DELETE FROM expenses WHERE gym_id=? AND id=?",g,id).changes,"Expense not found.");log("expenses","delete",id);
   } else if(kind==="settings") {
    const v=schema.settings.parse(input);
    requireRule(run("UPDATE gyms SET name=?,currency=?,timezone=? WHERE id=?",v.name,v.currency,v.timezone,g).changes,"Gym not found.");log("gyms","update",g);
   } else throw new RuleError("Unknown action.");
  });
  return {ok:true,message:"Changes saved successfully."};
 } catch(e) {
  if(e instanceof z.ZodError)return {ok:false,message:e.issues[0]?.message??"Check the form fields."};
  if(e instanceof RuleError)return {ok:false,message:e.message};
  if(e instanceof Error && /UNIQUE constraint failed/i.test(e.message))return {ok:false,message:"This record or reference already exists."};
  console.error("Local database action failed",e instanceof Error?e.message:"Unknown error");
  return {ok:false,message:"The database could not complete this action."};
 }
}

