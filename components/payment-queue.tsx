"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { balance, isDemoWhatsAppNumber, money, paymentQueue, paymentStage, normalizePhone } from "@/lib/domain";
import { whatsappDailySend } from "@/lib/whatsapp-actions";
import type { GymData } from "@/lib/types";
import { Pill, Empty } from "./ui";
import BulkReminders from "./bulk-reminders";

export default function PaymentQueue({data,open,preview=false}:{data:GymData;open:(kind:string,id:string)=>void;preview?:boolean}) {
 const router=useRouter();
 const [tab,setTab]=useState("Outstanding"),[search,setSearch]=useState(""),[busy,setBusy]=useState(""),[notice,setNotice]=useState("");
 useEffect(()=>{
  if(preview)return;
  const refresh=()=>{if(document.visibilityState==="visible")router.refresh();};
  const timer=setInterval(refresh,60000);
  document.addEventListener("visibilitychange",refresh);
  return ()=>{clearInterval(timer);document.removeEventListener("visibilitychange",refresh);};
 },[preview,router]);
 const queue=paymentQueue(data);
 const paid=data.memberships.filter(c=>balance(c,data)===0&&data.payments.some(p=>p.membership_id===c.id));
 const member=(id:string)=>data.members.find(m=>m.id===id);
 const rows=(tab==="Paid"?paid:queue.filter(c=>tab==="Outstanding"||paymentStage(c,data)===tab))
  .filter(c=>(member(c.member_id)?.name??"").toLowerCase().includes(search.toLowerCase()))
  .sort((a,b)=>a.start_date.localeCompare(b.start_date));
 const cash=(n:number)=>money(n,data.gym.currency);
 async function remind(id:string,name:string) {
  if(preview){setNotice("Read-only preview.");return;}
  if(!window.confirm("Send a WhatsApp fee reminder to "+name+" now?"))return;
  setBusy(id);setNotice("");
  try{const r=await whatsappDailySend(id);setNotice(r.message);}
  catch{setNotice("Send status is unknown. Check the WhatsApp outbox before retrying.");}
  finally{setBusy("");}
 }
 return <div className="panel table-panel">
  <div className="table-toolbar"><div className="row-grow"><h2>Payment schedule</h2><p className="muted">Upcoming fees appear three days before the next billing date.</p></div></div>
  <div className="table-toolbar queue-filters">{["Outstanding","Upcoming","Due","Overdue","Paid"].map(t=><button key={t} className={tab===t?"primary small":"secondary small"} onClick={()=>setTab(t)}>{t}</button>)}
   <input aria-label="Search payment schedule" placeholder="Search members…" value={search} onChange={e=>setSearch(e.target.value)}/></div>
  {notice&&<p role="status" className="notice">{notice} <Link href="/reminders">WhatsApp settings</Link></p>}
  {rows.length?<div className="table-scroll"><table><thead><tr><th>Member</th><th>Billing date</th><th>Balance</th><th>Status</th><th>Actions</th></tr></thead>
   <tbody>{rows.map(c=>{const m=member(c.member_id),stage=paymentStage(c,data);return <tr key={c.id}>
    <td><strong>{m?.name??"Member"}</strong></td><td>{c.start_date}</td><td>{cash(balance(c,data))}</td><td><Pill value={stage}/></td>
    <td><div className="row-actions">{stage!=="Paid"&&<>
     <button className="secondary small" onClick={()=>open("cashPayment",c.id)}>Receive cash</button>
     <button className="secondary small" onClick={()=>open("onlinePayment",c.id)}>Verify online</button>
     {m?.whatsapp_consent&&m.whatsapp&&normalizePhone(m.whatsapp)&&!isDemoWhatsAppNumber(m.whatsapp)&&<button className="secondary small" disabled={!!busy} onClick={()=>void remind(c.id,m.name)}>{busy===c.id?"Sending…":"Send reminder"}</button>}
    </>}</div></td></tr>;})}</tbody></table></div>:<Empty title="No payments in this view" text="Change the filter or add a recurring membership."/>}
  <BulkReminders data={data} preview={preview}/>
 </div>;
}
