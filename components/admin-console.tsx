"use client";
import { useActionState } from "react";
import { adminCreateGym, adminSetSubscription } from "@/lib/actions";
import type { Result } from "@/lib/types";
type Plan={slug:string;name:string;monthly_price_pkr:number|null;max_members:number;cloud_storage_bytes:number;attendance_enabled:boolean};
type Gym={id:string;name:string;ownerEmail:string;ownerPhone:string|null;createdAt:string;status:string;planSlug:string;periodStart:string|null;periodEnd:string|null;graceEndsOn:string|null;paymentReference:string|null;storageBytes:number;storageMeasuredAt:string|null};
const initial:Result={ok:false,message:""};
const gb=(bytes:number)=>`${(bytes/1073741824).toLocaleString("en-US",{maximumFractionDigits:1})} GB`;
function CreateGym({plans}:{plans:Plan[]}) {
 const [state,action,pending]=useActionState(adminCreateGym,initial);
 return <form action={action} className="admin-create-form"><label>Owner account email<input type="email" name="email" required/></label><label>Gym name<input name="name" required maxLength={120}/></label><label>Owner phone<input name="phone" type="tel" required minLength={8} maxLength={32}/></label><label>Plan<select name="plan" defaultValue="starter">{plans.map(p=><option key={p.slug} value={p.slug}>{p.name}</option>)}</select></label><button className="primary" disabled={pending}>{pending?"Creating…":"Add gym"}</button>{state.message&&<div className={state.ok?"notice success":"notice"} role="status">{state.message}</div>}</form>;
}
function SubscriptionEditor({gym,plans,today,nextMonth}:{gym:Gym;plans:Plan[];today:string;nextMonth:string}) {
 const [state,action,pending]=useActionState(adminSetSubscription,initial);
 return <details className="admin-subscription-editor"><summary>Manage plan / payment</summary><form action={action} className="admin-billing-form">
  <input type="hidden" name="gym_id" value={gym.id}/>
  <label>Plan<select name="plan" defaultValue={gym.planSlug}>{plans.map(p=><option key={p.slug} value={p.slug}>{p.name} · {p.max_members} members · {gb(p.cloud_storage_bytes)}</option>)}</select></label>
  <label>Status<select name="status" defaultValue={gym.status}><option value="pending_payment">Pending payment</option><option value="active">Active / verify payment</option><option value="suspended">Suspended</option><option value="cancelled">Cancelled</option></select></label>
  <label>Billing starts<input type="date" name="period_start" defaultValue={gym.periodStart??today}/></label>
  <label>Paid through<input type="date" name="period_end" defaultValue={gym.periodEnd??nextMonth}/></label>
  <label>Payment amount (PKR)<input type="number" min="0" step="0.01" name="amount"/></label>
  <label>Payment reference<input name="reference" maxLength={160} defaultValue={gym.paymentReference??""}/></label>
  <button className="primary" disabled={pending}>{pending?"Saving…":"Save subscription"}</button>
  {state.message&&<div className={state.ok?"notice success":"notice"} role="status">{state.message}</div>}
 </form></details>;
}
export default function AdminConsole({plans,gyms,today,nextMonth}:{plans:Plan[];gyms:Gym[];today:string;nextMonth:string}) {
 return <>
  <section className="panel admin-panel"><div className="panel-head"><h2>Add gym for a registered owner</h2><p>The owner must create an account first; this form assigns their gym and a pending plan.</p></div><CreateGym plans={plans}/></section>
  <section className="panel admin-panel"><div className="panel-head"><h2>Gym accounts</h2><p>{gyms.length} gym{gyms.length===1?"":"s"} on the platform</p></div>
   {gyms.length?<div className="admin-gym-list">{gyms.map(gym=>{const plan=plans.find(p=>p.slug===gym.planSlug);return <article className="admin-gym-card" key={gym.id}>
    <div className="admin-gym-heading"><div><h3>{gym.name}</h3><p>{gym.ownerEmail} · {gym.ownerPhone??"No phone recorded"}</p></div><span className={`pill ${gym.status}`}>{gym.status.replaceAll("_"," ")}</span></div>
    <div className="admin-gym-meta"><span><small>Plan</small><strong>{plan?.name??gym.planSlug}</strong></span><span><small>Members included</small><strong>{plan?.max_members??"—"}</strong></span><span><small>Cloud quota</small><strong>{gym.storageMeasuredAt?`${gb(gym.storageBytes)} / ${gb(plan?.cloud_storage_bytes??0)}`:`${gb(plan?.cloud_storage_bytes??0)} · usage tracking pending`}</strong></span><span><small>Paid through</small><strong>{gym.periodEnd??"Not activated"}</strong></span><span><small>Owner since</small><strong>{gym.createdAt.slice(0,10)}</strong></span></div>
    <SubscriptionEditor gym={gym} plans={plans} today={today} nextMonth={nextMonth}/>
   </article>;})}</div>:<div className="empty"><strong>No gyms yet</strong><p>New owner signups appear here.</p></div>}
  </section>
 </>;
}
