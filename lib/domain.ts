import type { GymData, Membership } from "./types";
export function dateInZone(date:Date, timezone:string):string {
 const parts = new Intl.DateTimeFormat("en-CA",{timeZone:timezone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date);
 const part=(type:string)=>parts.find(p=>p.type===type)?.value ?? "";
 return part("year")+"-"+part("month")+"-"+part("day");
}
export function shiftDay(day:string, amount:number) {
 const d=new Date(day+"T12:00:00Z"); d.setUTCDate(d.getUTCDate()+amount); return d.toISOString().slice(0,10);
}
// Always calculate from the original date so a short month does not move the anchor.
export function cycleDate(anchor:string,months:number,days:number,index:number) {
 if(days)return shiftDay(anchor,days*index);
 const [year,month,day]=anchor.split("-").map(Number);
 const target=new Date(Date.UTC(year,month-1+months*index,1,12));
 const last=new Date(Date.UTC(target.getUTCFullYear(),target.getUTCMonth()+1,0)).getUTCDate();
 target.setUTCDate(Math.min(day,last));
 return target.toISOString().slice(0,10);
}
export function paymentStage(c:Membership,data:GymData):"Upcoming"|"Due"|"Overdue"|"Paid" {
 if(balance(c,data)<=0)return "Paid";
 if(c.start_date<data.today)return "Overdue";
 if(c.start_date===data.today)return "Due";
 return "Upcoming";
}
export function paymentQueue(data:GymData) {
 return data.memberships.filter(c=>data.members.some(m=>m.id===c.member_id&&!m.archived_at)&&
  balance(c,data)>0&&c.start_date<=shiftDay(data.today,3));
}
export function normalizePhone(input:string):string|null {
 const cleaned=input.trim().replace(/[\s().-]/g,"").replace(/^\+/,"").replace(/^00/,"");
 return /^[1-9]\d{7,14}$/.test(cleaned) ? cleaned : null;
}
export function isDemoWhatsAppNumber(input:string|null|undefined):boolean {
 const phone=input?normalizePhone(input):null;
 // Match the intended 555-0100–0199 test range and older seed values with an extra digit.
 return !!phone && (/^120255501\d{2}$/.test(phone)||/^1202555011\d{2}$/.test(phone));
}
export function balance(c:Membership, data:Pick<GymData,"payments">) {
 return Math.max(0,Math.round((Number(c.fee)-Number(c.discount)-data.payments.filter(p=>p.membership_id===c.id).reduce((s,p)=>s+Number(p.amount),0))*100)/100);
}
export function memberStatus(id:string, data:Pick<GymData,"memberships"|"today">):"Active"|"Expired"|"Pending" {
 const cycles=data.memberships.filter(c=>c.member_id===id);
 if(cycles.some(c=>c.start_date<=data.today && c.end_date>=data.today)) return "Active";
 if(cycles.length && cycles.every(c=>c.end_date<data.today)) return "Expired";
 return "Pending";
}
export function money(amount:number,currency:string) {
 return new Intl.NumberFormat("en-US",{style:"currency",currency,maximumFractionDigits:2,minimumFractionDigits:0}).format(amount);
}
export function eligible(c:Membership,data:GymData) {
 const m=data.members.find(m=>m.id===c.member_id && !m.archived_at);
 return !!m && m.whatsapp_consent && !!m.whatsapp && normalizePhone(m.whatsapp)!==null && !isDemoWhatsAppNumber(m.whatsapp) && balance(c,data)>0 && !data.reminders.some(r=>r.membership_id===c.id);
}
export function autoReminderEligible(c:Membership,data:GymData) {
 return c.start_date<=data.today && eligible(c,data);
}
export function feeReminderText(c:Membership,data:GymData) {
 const member=data.members.find(m=>m.id===c.member_id);
 const timing=c.start_date>data.today?" is due on "+c.start_date:" is currently pending";
 return "Hello "+(member?.name??"")+", this is a friendly reminder from "+data.gym.name+" that your membership fee of "+money(balance(c,data),data.gym.currency)+timing+". Please contact us if you have already made the payment. Thank you!";
}
export function reminderLink(c:Membership,data:GymData) {
 if(data.gym.id==="demo") return null;
 const m=data.members.find(m=>m.id===c.member_id);
 if(!m || !eligible(c,data)) return null;
 const msg="Hello "+m.name+", this is a friendly reminder from "+data.gym.name+" that your membership fee of "+money(balance(c,data),data.gym.currency)+" is currently pending. Please contact us if you have already made the payment. Thank you!";
 return "https://wa.me/"+normalizePhone(m.whatsapp!)+ "?text="+encodeURIComponent(msg);
}
export function metrics(data:GymData,from=data.today.slice(0,7)+"-01",to=data.today) {
 const inRange=(d:string)=>d.slice(0,10)>=from && d.slice(0,10)<=to;
 const revenue=data.payments.filter(p=>inRange(p.paid_on)).reduce((s,p)=>s+Number(p.amount),0);
 const expenses=data.expenses.filter(e=>inRange(e.expense_date)).reduce((s,e)=>s+Number(e.amount),0);
 const members=data.members.filter(m=>!m.archived_at);
 return {total:members.length,active:members.filter(m=>memberStatus(m.id,data)==="Active").length,
 expired:members.filter(m=>memberStatus(m.id,data)==="Expired").length,
 attendance:data.attendance.filter(a=>dateInZone(new Date(a.checked_in),data.gym.timezone)===data.today).length,
 todayFees:data.payments.filter(p=>p.paid_on===data.today).reduce((s,p)=>s+Number(p.amount),0),
 revenue,expenses,profit:revenue-expenses,pending:data.memberships.reduce((s,c)=>s+balance(c,data),0)};
}

