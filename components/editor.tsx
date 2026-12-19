"use client";
import { useState } from "react";
import { mutate } from "@/lib/actions";
import { balance, memberStatus, money } from "@/lib/domain";
import type { GymData } from "@/lib/types";
import { Modal, Pill } from "./ui";
type Props={kind:string;record?:string;data:GymData;close:()=>void;done:(message:string,ok:boolean)=>void};
const categories=["Rent","Electricity","Salaries","Equipment","Maintenance","Cleaning","Other"];
export default function Editor({kind,record,data,close,done}:Props) {
 const m=data.members.find(m=>m.id===record), p=data.plans.find(p=>p.id===record), e=data.expenses.find(e=>e.id===record);
 const [selected,setSelected]=useState(record??""); const [busy,setBusy]=useState(false);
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
  if(record && ["member","plan","expense"].includes(kind)) v.id=record;
  if(kind==="member") v.whatsapp_consent=f.whatsapp_consent==="on";
  if(kind==="plan") {v.active=f.active==="on";v.duration_months=duration==="months"?Number(f.duration):0;v.duration_days=duration==="days"?Number(f.duration):0;delete v.duration;}
  if(paymentKind) {v.request_id=requestId;v.verified=f.verified==="on";}
  let operation=paymentKind?"payment":kind;
  let payload:unknown=v;
  if(assignment) {
   operation="assignment";
   payload={
    ...(kind==="member"?{member:{name:f.name,phone:f.phone,whatsapp:f.whatsapp,whatsapp_consent:f.whatsapp_consent==="on",photo_url:f.photo_url,registered_on:f.registered_on}}:{member_id:f.member_id}),
    ...(planMode==="existing"?{plan_id:f.plan_id}:{custom_plan:{name:f.custom_name,price:f.custom_price,duration_months:duration==="months"?Number(f.custom_duration):0,duration_days:duration==="days"?Number(f.custom_duration):0}}),
    start_date:f.start_date,discount:f.discount,repeat:f.repeat==="on"
   };
  }
  const direct=["archive","deleteExpense","reminder","undoReminder","checkin","stopRenewal"].includes(kind);
  setBusy(true);
  try {const r=await mutate(operation,direct?(kind==="checkin"?selected:record):payload);done(r.message,r.ok);if(r.ok)close();}
  catch {done("Action failed. Please try again.",false);} finally {setBusy(false);}
 }
 const memberOptions=data.members.filter(m=>!m.archived_at).map(m=><option key={m.id} value={m.id}>#{m.member_code} · {m.name}</option>);
 if(kind==="profile" && m) {
  const cyclesFor=data.memberships.filter(c=>c.member_id===m.id).sort((a,b)=>b.start_date.localeCompare(a.start_date));
  const visits=data.attendance.filter(a=>a.member_id===m.id).sort((a,b)=>b.checked_in.localeCompare(a.checked_in));
  return <Modal title="Member profile" onClose={close}><div className="profile-title"><span className="initial large">{m.name.charAt(0)}</span><div><h2>{m.name}</h2><p>Member #{m.member_code}</p></div><Pill value={memberStatus(m.id,data)}/></div>
  <div className="detail-grid"><div><small>Phone</small><strong>{m.phone}</strong></div><div><small>WhatsApp</small><strong>{m.whatsapp??"Not provided"}</strong></div><div><small>Consent</small><strong>{m.whatsapp_consent?"Opted in":"Not opted in"}</strong></div><div><small>Registered</small><strong>{m.registered_on}</strong></div><div><small>Outstanding</small><strong>{cash(cyclesFor.reduce((s,c)=>s+balance(c,data),0))}</strong></div></div>
  <h3>Memberships and payments</h3>{cyclesFor.length?cyclesFor.map(c=><div className="list-row" key={c.id}><div className="row-grow"><strong>{data.plans.find(p=>p.id===c.plan_id)?.name}</strong><small>{c.start_date} – {c.end_date}</small><small>{data.payments.filter(p=>p.membership_id===c.id).map(p=>p.paid_on+" · "+cash(p.amount)).join(" / ")||"No payments"}</small></div><b>{cash(balance(c,data))} due</b></div>):<p className="muted">No memberships assigned.</p>}
  <h3>Attendance history</h3>{visits.length?visits.map(a=><div className="list-row" key={a.id}>{new Date(a.checked_in).toLocaleString()} · {a.checked_out?"Checked out":"Checked in"}</div>):<p className="muted">No attendance records.</p>}
  <div className="modal-actions"><button className="secondary" onClick={close}>Close</button></div></Modal>;
 }
 return <Modal title={titles[kind]??kind} onClose={close}><form onSubmit={submit} className="stack">
 {kind==="member"&&<>
 <label>Full name<input name="name" required maxLength={120} defaultValue={m?.name}/></label>
 <div className="form-grid"><label>Phone number<input name="phone" type="tel" required minLength={5} maxLength={40} defaultValue={m?.phone}/></label>
 <label>Registration date<input name="registered_on" type="date" required defaultValue={m?.registered_on??data.today}/></label></div>
 <label>WhatsApp number<input name="whatsapp" type="tel" placeholder="+923001234567" defaultValue={m?.whatsapp??""}/><small>Include the country code.</small></label>
 <label>Profile picture URL (optional)<input name="photo_url" type="url" placeholder="https://…" defaultValue={m?.photo_url??""}/></label>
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

