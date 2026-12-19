"use client";
import { useState } from "react";
import { Download, Printer } from "lucide-react";
import { balance, memberStatus, metrics, money, dateInZone } from "@/lib/domain";
import type { GymData } from "@/lib/types";
import { Empty } from "./ui";
export default function Reports({data}:{data:GymData}) {
 const [from,setFrom]=useState(data.today.slice(0,7)+"-01"),[to,setTo]=useState(data.today);
 const [type,setType]=useState("Revenue");
 const valid=!!from&&!!to&&from<=to;
 const inRange=(s:string)=>valid&&s>=from&&s<=to;
 const cash=(n:number)=>money(n,data.gym.currency);
 const m=metrics(data,from,to);
 const name=(id:string)=>data.members.find(m=>m.id===id)?.name??"Unknown";
 const cycle=(id:string)=>data.memberships.find(c=>c.id===id);
 const report:Record<string,{heads:string[];rows:(string|number)[][]}>={
  Revenue:{heads:["Date","Revenue"],rows:[...new Set(data.payments.filter(p=>inRange(p.paid_on)).map(p=>p.paid_on))].sort().map(d=>[d,data.payments.filter(p=>p.paid_on===d).reduce((s,p)=>s+Number(p.amount),0)])},
  "Daily collections":{heads:["Date","Member","Amount"],rows:data.payments.filter(p=>inRange(p.paid_on)).map(p=>[p.paid_on,name(cycle(p.membership_id)?.member_id??""),p.amount])},
  "Pending fees":{heads:["Member","Cycle start","Balance"],rows:data.memberships.filter(c=>inRange(c.start_date)&&balance(c,data)>0).map(c=>[name(c.member_id),c.start_date,balance(c,data)])},
  "Active members":{heads:["Member","Status"],rows:data.members.filter(m=>!m.archived_at&&memberStatus(m.id,data)==="Active"&&inRange(m.registered_on)).map(m=>[m.name,"Active"])},
  "Expired members":{heads:["Member","Status"],rows:data.members.filter(m=>!m.archived_at&&memberStatus(m.id,data)==="Expired"&&inRange(m.registered_on)).map(m=>[m.name,"Expired"])},
  Renewals:{heads:["Member","Start","Expiry"],rows:data.memberships.filter(c=>inRange(c.start_date)&&data.memberships.some(p=>p.member_id===c.member_id&&p.start_date<c.start_date)).map(c=>[name(c.member_id),c.start_date,c.end_date])},
  Attendance:{heads:["Member","Date","Check-in"],rows:data.attendance.filter(a=>inRange(dateInZone(new Date(a.checked_in),data.gym.timezone))).map(a=>[name(a.member_id),dateInZone(new Date(a.checked_in),data.gym.timezone),new Date(a.checked_in).toLocaleString("en-US",{timeZone:data.gym.timezone})])},
  Expenses:{heads:["Date","Category","Amount"],rows:data.expenses.filter(e=>inRange(e.expense_date)).map(e=>[e.expense_date,e.category,e.amount])},
  "Net profit":{heads:["Revenue","Expenses","Net profit"],rows:valid?[[m.revenue,m.expenses,m.profit]]:[]}
 };
 const current=report[type];
 function excel() {
  const escape=(s:string|number)=>String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  const rows=[current.heads,...current.rows].map(row=>"<Row>"+row.map(v=>'<Cell><Data ss:Type="'+(typeof v==="number"?"Number":"String")+'">'+escape(v)+"</Data></Cell>").join("")+"</Row>").join("");
  const xml='<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Report"><Table>'+rows+"</Table></Worksheet></Workbook>";
  const url=URL.createObjectURL(new Blob([xml],{type:"application/vnd.ms-excel"}));const a=document.createElement("a");a.href=url;a.download=type.replace(/\s/g,"-")+".xls";a.click();URL.revokeObjectURL(url);
 }
 return <div className="report-area"><div className="panel report-controls"><label>From<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>To<input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label><label>Report<select value={type} onChange={e=>setType(e.target.value)}>{Object.keys(report).map(k=><option key={k}>{k}</option>)}</select></label>
 <button className="secondary" disabled={!valid} onClick={excel}><Download size={16}/> Excel</button><button className="secondary" disabled={!valid} onClick={()=>window.print()}><Printer size={16}/> Print / PDF</button></div>
 {!valid&&<div className="notice">Choose a valid date range.</div>}
 <div className="stats-grid report-stats">{[["Revenue",m.revenue],["Expenses",m.expenses],["Net profit",m.profit]].map(([l,v])=><div className="stat-card" key={l}><span className="stat-label">{l}</span><strong className="stat-value">{cash(Number(v))}</strong></div>)}</div>
 <div className="panel report-print"><div className="panel-head"><div><div className="eyebrow">{from} – {to}</div><h2>{type}</h2></div></div>
 {current.rows.length?<div className="table-scroll"><table><thead><tr>{current.heads.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{current.rows.map((r,i)=><tr key={i}>{r.map((v,j)=><td key={j}>{v}</td>)}</tr>)}</tbody></table></div>:<Empty title="No report records" text="Try a different date range."/>}</div></div>;
}

