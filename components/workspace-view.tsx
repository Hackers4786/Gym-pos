"use client";
import { useEffect, useState } from "react";
import { Plus, Search, Pencil, Trash2, Eye, LogOut, MessageCircle, Check, Printer, UserRoundPlus } from "lucide-react";
import { mutate } from "@/lib/actions";
import { balance, eligible, memberStatus, money, reminderLink, dateInZone } from "@/lib/domain";
import type { GymData, Payment } from "@/lib/types";
import Dashboard from "./dashboard";
import Editor from "./editor";
import { Empty, Pill } from "./ui";
import Reports from "./reports";
import WhatsAppPanel from "./whatsapp-panel";
import PaymentQueue from "./payment-queue";
import PaymentReceipt from "./payment-receipt";
import BulkReminders from "./bulk-reminders";
import FingerprintSetup from "./fingerprint-setup";
import CloudBackupSettings from "./cloud-backup-settings";
type Row={id:string;cells:React.ReactNode[]};
export default function WorkspaceView({section,data,preview=false}:{section:string;data:GymData;preview?:boolean}) {
 const [editor,setEditor]=useState<{kind:string;id?:string}|null>(null);
 const [search,setSearch]=useState(""); const [filter,setFilter]=useState("All");
 const [toast,setToast]=useState<{message:string;ok:boolean}|null>(null);
 const [receipt,setReceipt]=useState<Payment|null>(null);
 const [busy,setBusy]=useState(false);
 const [opened,setOpened]=useState<Set<string>>(()=>new Set());
 useEffect(()=>{if(!toast)return;const t=setTimeout(()=>setToast(null),4000);return ()=>clearTimeout(t);},[toast]);
 const open=(kind:string,id?:string)=>{if(preview && kind!=="profile"){setToast({message:"Read-only preview. Connect Supabase to make changes.",ok:false});return;}setEditor({kind,id});};
 const notify=(message:string,ok:boolean)=>setToast({message,ok});
 const cash=(n:number)=>money(Number(n),data.gym.currency);
 const member=(id:string)=>data.members.find(m=>m.id===id);
 const cycle=(id:string)=>data.memberships.find(c=>c.id===id);
 const memberName=(id:string)=>member(id)?.name??"Unknown member";
 async function checkout(id:string) {
  if(preview){notify("Read-only preview. Connect Supabase to make changes.",false);return;}
  setBusy(true);try{const r=await mutate("checkout",id);notify(r.message,r.ok);}catch{notify("Unable to check out.",false);}finally{setBusy(false);}
 }
 const titles:Record<string,[string,string,string?,string?]>={
  members:["Members","Manage members and open their full membership history.","Add member","member"],
  plans:["Membership plans","Configure pricing and membership durations.","Create plan","plan"],
  payments:["Payments","Track collections and issue payment receipts.","Record payment","payment"],
  attendance:["Attendance","Manage check-ins and review visit history.","Check in","checkin"],
  reminders:["WhatsApp reminders","Review eligible fee reminders and track manual sends."],
  expenses:["Expenses","Record and manage gym operating expenses.","Add expense","expense"],
  reports:["Reports & analytics","Explore financial and operational performance."],
  settings:["Settings","Manage your gym workspace preferences.","Edit settings","settings"]
 };
 let headings:string[]=[],rows:Row[]=[],empty="No records found";
 const iconButton=(label:string,Icon:typeof Eye,fn:()=>void)=><button key={label} title={label} aria-label={label} className="icon-button" onClick={fn}><Icon size={16}/></button>;
 const person=(id:string)=><button className="person person-link" onClick={()=>open("profile",id)}><span className="initial">{memberName(id).charAt(0)}</span><strong>{memberName(id)}</strong></button>;
 if(section==="members") {
  headings=["Member","Phone","Plan","Status","Balance","Actions"];
  rows=data.members.filter(m=>(m.name+" "+m.phone+" "+m.member_code).toLowerCase().includes(search.toLowerCase()) && (filter==="Archived"?!!m.archived_at:!m.archived_at&&(filter==="All"||memberStatus(m.id,data)===filter))).map(m=>{
   const cs=data.memberships.filter(c=>c.member_id===m.id).sort((a,b)=>b.start_date.localeCompare(a.start_date));
   const schedule=data.renewals?.find(r=>r.member_id===m.id);
   const renewal=schedule?.enabled?schedule:undefined;
   const nextBilling=cs.filter(c=>c.start_date>data.today).sort((a,b)=>a.start_date.localeCompare(b.start_date))[0]?.start_date??renewal?.next_date;
   return {id:m.id,cells:[person(m.id),m.phone,<span key="p">{data.plans.find(p=>p.id===cs[0]?.plan_id)?.name??"—"}{renewal&&<small className="block">Next billing {nextBilling}</small>}{schedule?.paused_reason&&<small className="block">{schedule.paused_reason}</small>}</span>,<Pill key="s" value={m.archived_at?"Archived":memberStatus(m.id,data)}/>,cash(cs.reduce((s,c)=>s+balance(c,data),0)),
   <div className="row-actions" key="a">{iconButton("View full history",Eye,()=>open("profile",m.id))}{!m.archived_at&&<>{iconButton("Edit member",Pencil,()=>open("member",m.id))}{iconButton("Assign or renew",UserRoundPlus,()=>open("membership",m.id))}
    {renewal&&<button className="secondary small" onClick={()=>open("stopRenewal",m.id)}>Stop renewal</button>}
    {iconButton("Archive member",Trash2,()=>open("archive",m.id))}</>}</div>]};
  });
 } else if(section==="plans") {
  headings=["Plan","Duration","Price","Status","Actions"];
  rows=data.plans.filter(p=>(p.name+" "+p.description).toLowerCase().includes(search.toLowerCase())).map(p=>({id:p.id,cells:[<strong key="n">{p.name}</strong>,p.duration_months?p.duration_months+" months":p.duration_days+" days",cash(p.price),<Pill key="s" value={p.active?"Active":"Inactive"}/>,iconButton("Edit plan",Pencil,()=>open("plan",p.id))]}));
 } else if(section==="payments") {
  headings=["Member","Billing period","Amount","Method","Paid on","Receipt"];
  rows=[...data.payments].sort((a,b)=>b.paid_on.localeCompare(a.paid_on)).filter(p=>memberName(cycle(p.membership_id)?.member_id??"").toLowerCase().includes(search.toLowerCase())).map(p=>({id:p.id,cells:[person(cycle(p.membership_id)?.member_id??""),(cycle(p.membership_id)?.start_date??"")+" – "+(cycle(p.membership_id)?.end_date??""),cash(p.amount),p.method,p.paid_on,iconButton("Print receipt",Printer,()=>setReceipt(p))]}));
 } else if(section==="attendance") {
  headings=["Member","Check-in","Check-out","Action"];
  rows=[...data.attendance].sort((a,b)=>b.checked_in.localeCompare(a.checked_in)).filter(a=>memberName(a.member_id).toLowerCase().includes(search.toLowerCase()) && (filter!=="Today"||dateInZone(new Date(a.checked_in),data.gym.timezone)===data.today)).map(a=>({id:a.id,cells:[person(a.member_id),new Date(a.checked_in).toLocaleString("en-US",{timeZone:data.gym.timezone}),a.checked_out?new Date(a.checked_out).toLocaleString("en-US",{timeZone:data.gym.timezone}):"—",a.checked_out?<Pill key="s" value="Complete"/>:<button key="b" className="secondary small" disabled={busy} onClick={()=>checkout(a.id)}><LogOut size={14}/> Check out</button>]}));
 } else if(section==="expenses") {
  headings=["Category","Description","Date","Amount","Actions"];
  rows=[...data.expenses].sort((a,b)=>b.expense_date.localeCompare(a.expense_date)).filter(e=>(e.category+" "+e.description).toLowerCase().includes(search.toLowerCase())).map(e=>({id:e.id,cells:[e.category,e.description,e.expense_date,cash(e.amount),<div className="row-actions" key="a">{iconButton("Edit expense",Pencil,()=>open("expense",e.id))}{iconButton("Delete expense",Trash2,()=>open("deleteExpense",e.id))}</div>]}));
 } else if(section==="reminders") {
  headings=["Member","Billing cycle","Amount due","WhatsApp","Actions"];
  rows=data.memberships.filter(c=>eligible(c,data)&&memberName(c.member_id).toLowerCase().includes(search.toLowerCase())).map(c=>{
   const href=reminderLink(c,data);
   const whatsappNumber=member(c.member_id)?.whatsapp??"";
   return {id:c.id,cells:[person(c.member_id),c.start_date,cash(balance(c,data)),whatsappNumber?(whatsappNumber.startsWith("+")?whatsappNumber:"+"+whatsappNumber):"—",<div className="row-actions" key="a">
    {href?<a className="secondary small" href={href} target="_blank" rel="noopener noreferrer" onClick={()=>setOpened(prev=>new Set(prev).add(c.id))}><MessageCircle size={15}/> Open WhatsApp</a>:<button className="secondary small" disabled><MessageCircle size={15}/> Open WhatsApp</button>}
    <button className="secondary small" disabled={!opened.has(c.id)||preview} title="Open WhatsApp and send the message manually first" onClick={()=>open("reminder",c.id)}><Check size={15}/> Confirm sent</button>
   </div>]};
  });
 }
 const title=titles[section];
 if(section==="attendance"&&data.gym.subscription&&!data.gym.subscription.plan.attendance_enabled)return <div className="page-heading"><div><div className="eyebrow">GROWTH PLAN FEATURE</div><h1>Attendance</h1><p>Attendance is available with the Growth plan and above.</p></div><section className="panel plan-gate"><h2>Upgrade to Growth</h2><p>Keep your member, payment and billing data. Attendance becomes available when the upgraded subscription is activated.</p><a className="primary" href="/billing">View subscription</a></section></div>;
 return <>
 {section==="dashboard"?<Dashboard data={data} open={open} preview={preview}/>:<>
 <div className="page-heading"><div><div className="eyebrow">GYM WORKSPACE</div><h1>{title?.[0]}</h1><p>{title?.[1]}</p></div>
 {title?.[2]&&<button className="primary" onClick={()=>open(title[3]!)}><Plus size={18}/>{title[2]}</button>}</div>
 {section==="reports"?<Reports data={data}/>:section==="settings"?<><div className="panel"><div className="panel-head"><h2>Workspace details</h2></div><div className="detail-grid"><div><small>Gym name</small><strong>{data.gym.name}</strong></div><div><small>Currency</small><strong>{data.gym.currency}</strong></div><div><small>Time zone</small><strong>{data.gym.timezone}</strong></div><div><small>Gym ID</small><strong>{data.gym.id}</strong></div></div></div><CloudBackupSettings gymId={data.gym.id}/></>:<>
 {section==="reminders"&&<><WhatsAppPanel data={data} preview={preview}/><div className="notice"><strong>Manual click-to-chat option</strong><p>Open WhatsApp, press Send there, then confirm sent here. This app cannot verify delivery for click-to-chat messages.</p></div></>}
 {section==="payments"&&<><PaymentQueue data={data} open={open} preview={preview}/><h2 className="history-heading">Payment history and receipts</h2></>}
 {section==="attendance"&&!preview&&<FingerprintSetup/>}
 <div className="panel table-panel"><div className="table-toolbar"><div className="search"><Search size={18}/><input placeholder="Search records…" value={search} onChange={e=>setSearch(e.target.value)}/></div>
 {section==="members"&&<select value={filter} onChange={e=>setFilter(e.target.value)}>{["All","Active","Expired","Pending","Archived"].map(v=><option key={v}>{v}</option>)}</select>}
 {section==="attendance"&&<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="All">History</option><option value="Today">Today</option></select>}
 <span className="record-count">{rows.length} records</span></div>
 {rows.length?<div className="table-scroll"><table><thead><tr>{headings.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.id}>{r.cells.map((c,i)=><td key={i}>{c}</td>)}</tr>)}</tbody></table></div>:<Empty title={empty} text={section==="reminders"?"No eligible unpaid cycles are waiting for a reminder.":"Add a record or adjust your search to get started."}/>}
 {section==="reminders"&&<BulkReminders data={data} preview={preview}/>}</div>
 {section==="reminders"&&<div className="panel history-panel"><div className="panel-head"><h2>Reminder history</h2></div>
 {data.reminders.length?data.reminders.map(r=>{const c=cycle(r.membership_id);return <div className="list-row" key={r.id}><div className="row-grow"><strong>{c?memberName(c.member_id):"Member"}</strong><small>{c?.start_date}</small></div><span>{new Date(r.sent_at).toLocaleString("en-US",{timeZone:data.gym.timezone})}</span><Pill value="Confirmed"/><button className="secondary small" onClick={()=>open("undoReminder",r.id)}>Undo</button></div>;}):<Empty title="No confirmed reminders" text="Owner-confirmed sends appear here."/>}</div>}
 </>}</>}
 {editor&&<Editor key={editor.kind+(editor.id??"")} kind={editor.kind} record={editor.id} data={data} close={()=>setEditor(null)} done={notify} onReceipt={setReceipt}/>}
 {receipt&&<PaymentReceipt payment={receipt} data={data} close={()=>setReceipt(null)}/>}
 {toast&&<div role="status" className={"toast "+(toast.ok?"success":"failure")}>{toast.message}</div>}
 </>;
}

