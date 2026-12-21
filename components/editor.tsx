"use client";
import { useState } from "react";
import { mutate, paymentReceipt } from "@/lib/actions";
import { balance, memberStatus, money } from "@/lib/domain";
import type { GymData, Payment } from "@/lib/types";
import { Modal, Pill } from "./ui";
type Props={kind:string;record?:string;data:GymData;close:()=>void;done:(message:string,ok:boolean)=>void;onReceipt:(payment:Payment)=>void};
type MemberHistoryEntry={id:string;sort:number;when:string;type:string;title:string;detail:string;amount?:number;payment?:Payment};
const categories=["Rent","Electricity","Salaries","Equipment","Maintenance","Cleaning","Other"];
function pakistanWhatsapp(value:unknown):string {
 const digits=String(value??"").replace(/\D/g,"");
 const local=digits.startsWith("0092")?digits.slice(4):digits.startsWith("92")?digits.slice(2):digits.startsWith("0")?digits.slice(1):digits;
 return local?"+92"+local:"";
}
function localWhatsapp(value?:string|null) {
 const digits=(value??"").replace(/\D/g,"");
 if(digits.startsWith("0092"))return digits.slice(4);
 if(digits.startsWith("92"))return digits.slice(2);
 if(digits.startsWith("0"))return digits.slice(1);
 return digits;
}
export default function Editor({kind,record,data,close,done,onReceipt}:Props) {
 const m=data.members.find(m=>m.id===record), p=data.plans.find(p=>p.id===record), e=data.expenses.find(e=>e.id===record);
 const [selected,setSelected]=useState(record??""); const [busy,setBusy]=useState(false);
 const [showAllAttendance,setShowAllAttendance]=useState(false);
 const [historyYear,setHistoryYear]=useState("all"); const [historyMonth,setHistoryMonth]=useState("all");
 const [requestId]=useState(()=>crypto.randomUUID());
 const [duration,setDuration]=useState(p?.duration_days?"days":"months");
 const [planMode,setPlanMode]=useState(data.plans.some(p=>p.active)?"existing":"custom");
 const paymentKind=["payment","cashPayment","onlinePayment"].includes(kind);
 const [method,setMethod]=useState(kind==="onlinePayment"?"bank":"cash");
 const assignment=kind==="membership"||(kind==="member"&&!m);
 const cash=(n:number)=>money(n,data.gym.currency);
 const cycles=data.memberships.filter(c=>balance(c,data)>0);
 const chosen=cycles.find(c=>c.id===selected);
 const titles:Record<string,string>={member:m?"Edit member":"Add member",plan:p?"Edit plan":"Create membership plan",membership:"Assign or renew membership",payment:"Record payment",cashPayment:"Receive cash",onlinePayment:"Verify online payment",stopRenewal:"Stop recurring renewal",expense:e?"Edit expense":"Add expense",checkin:"Check in member",settings:"Gym settings",archive:"Delete member",deleteExpense:"Delete expense",reminder:"Confirm reminder sent",undoReminder:"Undo reminder confirmation",profile:"Member profile"};
 async function submit(ev:React.FormEvent<HTMLFormElement>) {
  ev.preventDefault(); if(busy)return;
  const f=Object.fromEntries(new FormData(ev.currentTarget)); const v:Record<string,unknown>={...f};
  const whatsappNumber=pakistanWhatsapp(f.whatsapp);
  if(record && ["member","plan","expense"].includes(kind)) v.id=record;
  if(kind==="member") {v.whatsapp=whatsappNumber;v.whatsapp_consent=f.whatsapp_consent==="on";}
  if(kind==="plan") {v.active=f.active==="on";v.duration_months=duration==="months"?Number(f.duration):0;v.duration_days=duration==="days"?Number(f.duration):0;delete v.duration;}
  if(paymentKind) {v.request_id=requestId;v.verified=f.verified==="on";}
  let operation=paymentKind?"payment":kind;
  let payload:unknown=v;
  if(assignment) {
   operation="assignment";
   payload={
    ...(kind==="member"?{member:{name:f.name,phone:f.phone,whatsapp:whatsappNumber,whatsapp_consent:f.whatsapp_consent==="on",photo_url:f.photo_url,registered_on:f.registered_on}}:{member_id:f.member_id}),
    ...(planMode==="existing"?{plan_id:f.plan_id}:{custom_plan:{name:f.custom_name,price:f.custom_price,duration_months:duration==="months"?Number(f.custom_duration):0,duration_days:duration==="days"?Number(f.custom_duration):0}}),
    start_date:f.start_date,discount:f.discount,repeat:f.repeat==="on"
   };
  }
  const direct=["archive","deleteExpense","reminder","undoReminder","checkin","stopRenewal"].includes(kind);
  setBusy(true);
  try {
   const r=await mutate(operation,direct?(kind==="checkin"?selected:record):payload);
   done(r.message,r.ok);
   if(r.ok) {
    close();
    if(paymentKind) {
     try {const receipt=await paymentReceipt(requestId);if(receipt)onReceipt(receipt);else done("Payment saved. Open its receipt from payment history.",true);}
     catch {done("Payment saved. Open its receipt from payment history.",true);}
    }
   }
  }
  catch {done("Action failed. Please try again.",false);} finally {setBusy(false);}
 }
 const memberOptions=data.members.filter(m=>!m.archived_at).map(m=><option key={m.id} value={m.id}>#{m.member_code} · {m.name}</option>);
 if(kind==="profile" && m) {
  const cyclesFor=data.memberships.filter(c=>c.member_id===m.id).sort((a,b)=>b.start_date.localeCompare(a.start_date));
  const visits=data.attendance.filter(a=>a.member_id===m.id).sort((a,b)=>b.checked_in.localeCompare(a.checked_in));
  const cycleIds=new Set(cyclesFor.map(c=>c.id));
  const paymentsFor=data.payments.filter(p=>cycleIds.has(p.membership_id));
  const remindersFor=data.reminders.filter(r=>cycleIds.has(r.membership_id));
  const dateLabel=(day:string)=>new Intl.DateTimeFormat("en-GB",{dateStyle:"medium",timeZone:"UTC"}).format(new Date(day+"T12:00:00Z"));
  const timeLabel=(instant:string)=>new Intl.DateTimeFormat("en-GB",{dateStyle:"medium",timeStyle:"short",timeZone:data.gym.timezone}).format(new Date(instant));
  const localMonth=(instant:string)=>{
   const parts=new Intl.DateTimeFormat("en-CA",{year:"numeric",month:"2-digit",timeZone:data.gym.timezone}).formatToParts(new Date(instant));
   return `${parts.find(p=>p.type==="year")?.value}-${parts.find(p=>p.type==="month")?.value}`;
  };
  const years=[...new Set(visits.map(v=>localMonth(v.checked_in).slice(0,4)))].sort((a,b)=>b.localeCompare(a));
  const monthNames=["January","February","March","April","May","June","July","August","September","October","November","December"];
  const filteredVisits=visits.filter(v=>{
   const key=localMonth(v.checked_in);
   return (historyYear==="all"||key.slice(0,4)===historyYear)&&(historyMonth==="all"||key.slice(5,7)===historyMonth);
  });
  const history:MemberHistoryEntry[]=[
   {id:"registered",sort:new Date(m.registered_on+"T12:00:00Z").getTime(),when:dateLabel(m.registered_on),type:"Member",title:"Joined the gym",detail:"Member profile created · #"+m.member_code},
   ...cyclesFor.map(c=>({id:"membership:"+c.id,sort:new Date(c.start_date+"T12:00:00Z").getTime(),when:dateLabel(c.start_date),type:"Membership",title:"Membership period",detail:(data.plans.find(p=>p.id===c.plan_id)?.name??"Plan")+" · "+c.start_date+" to "+c.end_date+" · Fee "+cash(c.fee)+(c.discount?" · Discount "+cash(c.discount):"")})),
   ...paymentsFor.map(p=>{const c=cyclesFor.find(c=>c.id===p.membership_id);return {id:"payment:"+p.id,sort:new Date(p.paid_on+"T12:00:00Z").getTime(),when:dateLabel(p.paid_on),type:"Payment",title:"Fee payment received · "+p.method,detail:(c?"Billing period "+c.start_date+" to "+c.end_date:"Membership payment")+(p.reference?" · Reference "+p.reference:""),amount:p.amount,payment:p};}),
   ...remindersFor.map(r=>({id:"reminder:"+r.id,sort:new Date(r.sent_at).getTime(),when:timeLabel(r.sent_at),type:"Reminder",title:"Fee reminder recorded",detail:"Billing period "+(cyclesFor.find(c=>c.id===r.membership_id)?.start_date??"—")})),
   ...(m.archived_at?[{id:"archived",sort:new Date(m.archived_at).getTime(),when:timeLabel(m.archived_at),type:"Member",title:"Member archived",detail:"Membership, payment and attendance history is retained."}]:[])
  ].sort((a,b)=>b.sort-a.sort);
  const outstanding=cyclesFor.reduce((sum,c)=>sum+balance(c,data),0);
  const totalPaid=paymentsFor.reduce((sum,p)=>sum+Number(p.amount),0);
  return <Modal title="Member profile" onClose={close} wide><div className="profile-title"><span className="initial large">{m.name.charAt(0)}</span><div><h2>{m.name}</h2><p>Member #{m.member_code} · Joined {dateLabel(m.registered_on)}</p></div><Pill value={m.archived_at?"Archived":memberStatus(m.id,data)}/></div>
  <div className="profile-stats"><div><small>Membership periods</small><strong>{cyclesFor.length}</strong></div><div><small>Total paid</small><strong>{cash(totalPaid)}</strong></div><div><small>Outstanding</small><strong>{cash(outstanding)}</strong></div><div><small>Gym visits</small><strong>{visits.length}</strong></div></div>
  <div className="detail-grid profile-contact"><div><small>Phone</small><strong>{m.phone}</strong></div><div><small>WhatsApp</small><strong>{m.whatsapp?(m.whatsapp.startsWith("+")?m.whatsapp:"+"+m.whatsapp):"Not provided"}</strong></div><div><small>Reminder consent</small><strong>{m.whatsapp_consent?"Opted in":"Not opted in"}</strong></div><div><small>Member since</small><strong>{dateLabel(m.registered_on)}</strong></div></div>
  <div className="profile-history-head"><div><h3>Recent attendance</h3><p className="muted">Latest {Math.min(visits.length,5)} gym visits.</p></div><span className="record-count">{visits.length} total visits</span></div>
  {visits.length?<div className="profile-history">{visits.slice(0,5).map(a=><article className="history-entry" key={a.id}><div className="history-entry-top"><span className="history-kind">Attendance</span><time>{timeLabel(a.checked_in)}</time></div><strong>Gym visit</strong><p>Checked in · {a.checked_out?"Checked out "+timeLabel(a.checked_out):"Check-out not recorded"}</p></article>)}</div>:<p className="muted">No attendance has been recorded for this member yet.</p>}
  {visits.length>0&&<button type="button" className="secondary attendance-history-toggle" onClick={()=>setShowAllAttendance(v=>!v)}>{showAllAttendance?"Hide all day history":"View all day history"}</button>}
  {showAllAttendance&&<section className="attendance-history" aria-label="Full attendance history"><div className="profile-history-head"><div><h3>Day-wise attendance history</h3><p className="muted">Choose a year and month to review visits.</p></div><span className="record-count">{filteredVisits.length} visits</span></div>
   <div className="attendance-filters"><label>Year<select value={historyYear} onChange={e=>setHistoryYear(e.target.value)}><option value="all">All years</option>{years.map(year=><option key={year} value={year}>{year}</option>)}</select></label><label>Month<select value={historyMonth} onChange={e=>setHistoryMonth(e.target.value)}><option value="all">All months</option>{monthNames.map((month,index)=><option key={month} value={String(index+1).padStart(2,"0")}>{month}</option>)}</select></label></div>
   {filteredVisits.length?<div className="profile-history">{filteredVisits.map(a=><article className="history-entry" key={a.id}><div className="history-entry-top"><span className="history-kind">Attendance</span><time>{timeLabel(a.checked_in)}</time></div><strong>Gym visit</strong><p>Checked in · {a.checked_out?"Checked out "+timeLabel(a.checked_out):"Check-out not recorded"}</p></article>)}</div>:<p className="muted">No attendance visits were recorded for this month and year.</p>}
  </section>}
  <div className="profile-history-head"><div><h3>Membership, payment and reminder history</h3><p className="muted">Recorded activity from the member’s join date onward.</p></div><span className="record-count">{history.length} records</span></div>
  {history.length?<div className="profile-history">{history.map(event=><article className="history-entry" key={event.id}><div className="history-entry-top"><span className="history-kind">{event.type}</span><time>{event.when}</time></div><strong>{event.title}</strong><p>{event.detail}</p>{event.amount!==undefined&&<b>{cash(event.amount)}</b>}{event.payment&&<button className="secondary small history-receipt" onClick={()=>onReceipt(event.payment!)}>View receipt</button>}</article>)}</div>:<p className="muted">No history has been recorded for this member yet.</p>}
  <div className="modal-actions"><button className="secondary" onClick={close}>Close</button></div></Modal>;
 }
 return <Modal title={titles[kind]??kind} onClose={close}><form onSubmit={submit} className="stack">
 {kind==="member"&&<>
 <label>Full name<input name="name" required maxLength={120} defaultValue={m?.name}/></label>
 <div className="form-grid"><label>Phone number<input name="phone" type="tel" required minLength={5} maxLength={40} defaultValue={m?.phone}/></label>
 <label>Registration date<input name="registered_on" type="date" required defaultValue={m?.registered_on??data.today}/></label></div>
 <label>WhatsApp number<div className="phone-prefix-input"><span>+92</span><input name="whatsapp" type="tel" inputMode="numeric" pattern="3[0-9]{9}" maxLength={10} placeholder="3141234567" defaultValue={localWhatsapp(m?.whatsapp)}/></div><small>Enter the 10-digit mobile number starting with 3. The +92 prefix is added automatically.</small></label>
 <label>Profile picture URL (optional)<input name="photo_url" type="url" placeholder="https://…" defaultValue={m?.photo_url??""}/></label>
 {!m&&<div className="notice"><strong>Fingerprint enrollment needs scanner setup.</strong><p>Once the reader’s model and SDK are integrated, the member’s thumb can be enrolled here and matched at check-in.</p></div>}
 <label className="check"><input name="whatsapp_consent" type="checkbox" defaultChecked={m?.whatsapp_consent}/> Member opted in to WhatsApp fee reminders</label></>}
 {kind==="plan"&&<>
 <label>Plan name<input name="name" required maxLength={120} defaultValue={p?.name} placeholder="Monthly membership"/></label>
 <div className="form-grid"><label>Duration<input name="duration" type="number" min="1" max={duration==="months"?120:3660} required defaultValue={p?.duration_days||p?.duration_months||1}/></label>
 <label>Duration unit<select value={duration} onChange={e=>setDuration(e.target.value)}><option value="months">Months</option><option value="days">Days</option></select></label></div>
 <label>Price ({data.gym.currency})<input name="price" type="number" min="0" step=".01" required defaultValue={p?.price}/></label>
 <label>Description<textarea name="description" maxLength={500} defaultValue={p?.description}/></label>
 <label className="check"><input name="active" type="checkbox" defaultChecked={p?.active??true}/> Plan is active</label></>}
 {kind==="membership"&&<>
 <label>Member<select name="member_id" required defaultValue={record??""}><option value="" disabled>Select member</option>{memberOptions}</select></label>
 </>}
 {assignment&&<>
 <h3>Membership and billing</h3>
 <label>Plan type<select value={planMode} onChange={e=>setPlanMode(e.target.value)}><option value="existing" disabled={!data.plans.some(p=>p.active)}>Existing plan</option><option value="custom">Custom plan for this member</option></select></label>
 {planMode==="existing"?<label>Plan<select name="plan_id" required defaultValue=""><option value="" disabled>Select active plan</option>{data.plans.filter(p=>p.active).map(p=><option key={p.id} value={p.id}>{p.name} · {cash(p.price)}</option>)}</select></label>:<>
 <label>Custom plan name<input name="custom_name" required maxLength={100} placeholder="Personal monthly plan"/></label>
 <div className="form-grid"><label>Duration<input name="custom_duration" type="number" min="1" max={duration==="months"?120:3660} defaultValue="1" required/></label>
 <label>Duration unit<select value={duration} onChange={e=>setDuration(e.target.value)}><option value="months">Months</option><option value="days">Days</option></select></label></div>
 <label>Custom fee ({data.gym.currency})<input name="custom_price" type="number" min="0" step=".01" required/></label></>}
 <label>Start date<input name="start_date" type="date" required defaultValue={data.today}/></label>
 <label>Discount amount<input name="discount" type="number" min="0" step=".01" required defaultValue="0"/></label>
 <label className="check"><input name="repeat" type="checkbox" defaultChecked/> Repeat billing at the end of each plan period</label>
 <p className="muted">Upcoming renewals appear in Payments three days before the next start date. Monthly dates follow the original start date.</p></>}
 {paymentKind&&<>
 <label>Billing cycle<select name="membership_id" required value={selected} onChange={e=>setSelected(e.target.value)}><option value="" disabled>Select outstanding cycle</option>
 {cycles.map(c=><option key={c.id} value={c.id}>{data.members.find(m=>m.id===c.member_id)?.name} · {c.start_date} · {cash(balance(c,data))} due</option>)}</select></label>
 <div className="form-grid"><label>Amount ({data.gym.currency})<input key={selected} name="amount" type="number" min=".01" step=".01" required defaultValue={chosen?balance(chosen,data):""}/></label>
 <label>Method<select name="method" value={method} onChange={e=>setMethod(e.target.value)}><option value="cash">Cash</option><option value="bank">Bank transfer</option><option value="online">Manual online</option></select></label></div>
 <label>Payment date<input name="paid_on" type="date" required defaultValue={data.today} max={data.today}/></label>
 <label>Transaction reference (optional)<input name="reference" maxLength={120}/></label>
 {method!=="cash"&&<label className="check"><input name="verified" type="checkbox" required/> I verified that the payment was received.</label>}
 {!cycles.length&&<p className="notice">There are no outstanding billing cycles.</p>}</>}
 {kind==="expense"&&<>
 <label>Category<select name="category" defaultValue={e?.category??"Rent"}>{categories.map(c=><option key={c}>{c}</option>)}</select></label>
 <div className="form-grid"><label>Amount ({data.gym.currency})<input name="amount" type="number" min=".01" step=".01" required defaultValue={e?.amount}/></label>
 <label>Date<input name="expense_date" type="date" required defaultValue={e?.expense_date??data.today}/></label></div>
 <label>Description<textarea name="description" required maxLength={500} defaultValue={e?.description}/></label></>}
 {kind==="checkin"&&<label>Member<select required value={selected} onChange={e=>setSelected(e.target.value)}><option value="" disabled>Select member</option>{memberOptions}</select></label>}
 {kind==="settings"&&<>
 <label>Gym name<input name="name" required maxLength={120} defaultValue={data.gym.name}/></label>
 <label>Currency code<input name="currency" required pattern="[A-Z]{3}" maxLength={3} defaultValue={data.gym.currency}/></label>
 <label>Time zone<input name="timezone" required defaultValue={data.gym.timezone} placeholder="Asia/Karachi"/></label></>}
 {kind==="archive"&&<p>Delete {m?.name} from the member directory? Their financial and attendance records will be retained.</p>}
 {kind==="deleteExpense"&&<p>Delete this expense? This action cannot be undone.</p>}
 {kind==="reminder"&&<p>Did you press Send in WhatsApp? Confirm only after sending the message yourself. This records your confirmation and cannot verify delivery.</p>}
 {kind==="undoReminder"&&<p>Remove this confirmation? The billing cycle will be eligible for a reminder again if its balance and consent still qualify.</p>}
 {kind==="stopRenewal"&&<p>Stop creating future billing cycles for {m?.name??"this member"}? Existing cycles and payments will be kept.</p>}
 <div className="modal-actions"><button type="button" className="secondary" onClick={close}>Cancel</button>
 <button className={["archive","deleteExpense","stopRenewal"].includes(kind)?"danger":"primary"} disabled={busy||(paymentKind&&!cycles.length)||(kind==="checkin"&&!selected)}>{busy?"Saving…":kind==="archive"||kind==="deleteExpense"?"Confirm delete":kind==="stopRenewal"?"Stop renewal":kind==="reminder"?"I sent it in WhatsApp":kind==="undoReminder"?"Undo confirmation":"Save"}</button></div>
 </form></Modal>;
}

