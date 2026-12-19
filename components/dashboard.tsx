"use client";
import NextLink from "next/link";
import { Users, UserRoundCheck, CalendarCheck, TrendingUp, UserRoundX, CircleDollarSign, Clock3, Wallet, ChartNoAxesCombined, ArrowUpRight, Plus, MessageCircle, CalendarDays, CreditCard, ChevronRight } from "lucide-react";
import type { GymData } from "@/lib/types";
import { balance, eligible, memberStatus, metrics, money, shiftDay } from "@/lib/domain";
import RevenueChart from "./revenue-chart";
import { Empty, Pill } from "./ui";
export default function Dashboard({data,open,preview=false}:{data:GymData;open:(kind:string,id?:string)=>void;preview?:boolean}) {
 const Link=({href,children,className}:{href:string;children:React.ReactNode;className?:string})=><NextLink href={(preview?"/preview":"")+href} className={className}>{children}</NextLink>;
 const m=metrics(data), cash=(n:number)=>money(n,data.gym.currency);
 const cards=[
  {label:"Total members",value:m.total,icon:Users,tone:"teal",note:"Registered members"},
  {label:"Active members",value:m.active,icon:UserRoundCheck,tone:"blue",note:"Current memberships"},
  {label:"Today's attendance",value:m.attendance,icon:CalendarCheck,tone:"amber",note:"Check-ins today"},
  {label:"Monthly revenue",value:cash(m.revenue),icon:TrendingUp,tone:"violet",note:"Month to date"}
 ];
 const mini=[["Expired members",m.expired,UserRoundX],["Today's fees",cash(m.todayFees),CircleDollarSign],["Pending fees",cash(m.pending),Clock3],["Monthly expenses",cash(m.expenses),Wallet],["Net profit",cash(m.profit),ChartNoAxesCombined]] as const;
 const exp=data.memberships.filter(c=>c.end_date>=data.today&&c.end_date<=shiftDay(data.today,30)&&!data.members.find(m=>m.id===c.member_id)?.archived_at).sort((a,b)=>a.end_date.localeCompare(b.end_date)).slice(0,4);
 const recent=[...data.members].filter(m=>!m.archived_at).sort((a,b)=>b.created_at.localeCompare(a.created_at)).slice(0,4);
 const payments=[...data.payments].sort((a,b)=>b.created_at.localeCompare(a.created_at)).slice(0,4);
 const reminders=data.memberships.filter(c=>eligible(c,data)).length;
 return <>
 <div className="page-heading"><div><div className="eyebrow">GYM OVERVIEW</div><h1>Dashboard</h1><p>Here’s what’s happening at your gym today.</p></div><button className="primary" onClick={()=>open("member")}><Plus size={18}/> Add member</button></div>
 <div className="stats-grid">{cards.map(({label,value,icon:Icon,tone,note})=><div className="stat-card" key={label}><div className="stat-top"><span className={"stat-icon "+tone}><Icon size={21}/></span><ArrowUpRight size={16} className="subtle"/></div><span className="stat-label">{label}</span><strong className="stat-value">{value}</strong><span className="stat-note">{note}</span></div>)}</div>
 <div className="mini-grid">{mini.map(([label,value,Icon])=><div className="mini-stat" key={label}><Icon size={17}/><div><span>{label}</span><strong>{value}</strong></div></div>)}</div>
 <div className="dashboard-grid"><RevenueChart data={data}/><div className="panel"><div className="panel-head"><div><div className="eyebrow">NEXT 30 DAYS</div><h2>Expiring memberships</h2></div><CalendarDays size={19} className="subtle"/></div>
 {exp.length?exp.map(c=>{const member=data.members.find(m=>m.id===c.member_id);return <div className="list-row" key={c.id}><span className="initial">{member?.name.charAt(0)}</span><div className="row-grow"><strong>{member?.name}</strong><small>{data.plans.find(p=>p.id===c.plan_id)?.name}</small></div><span className="date-tag">{c.end_date}</span></div>;}):<Empty title="No upcoming expirations" text="Memberships expiring in 30 days appear here."/>}
 <Link className="panel-link" href="/members">View members <ChevronRight size={15}/></Link></div></div>
 <div className="dashboard-grid bottom-grid"><div className="panel"><div className="panel-head"><div><div className="eyebrow">MEMBERS</div><h2>Recent registrations</h2></div><Link className="text-link" href="/members">View all <ChevronRight size={15}/></Link></div>
 {recent.length?recent.map(m=><div className="list-row" key={m.id}><span className="initial">{m.name.charAt(0)}</span><div className="row-grow"><strong>{m.name}</strong><small>#{m.member_code} · {m.registered_on}</small></div><Pill value={memberStatus(m.id,data)}/></div>):<Empty title="No registrations yet" text="Add your first member to get started."/>}</div>
 <div className="panel"><div className="panel-head"><div><div className="eyebrow">COLLECTIONS</div><h2>Recent payments</h2></div><Link className="text-link" href="/payments">View all <ChevronRight size={15}/></Link></div>
 {payments.length?payments.map(p=>{const c=data.memberships.find(c=>c.id===p.membership_id);return <div className="list-row" key={p.id}><span className="initial"><CreditCard size={17}/></span><div className="row-grow"><strong>{data.members.find(m=>m.id===c?.member_id)?.name}</strong><small>{p.paid_on} · {p.method}</small></div><b>{cash(Number(p.amount))}</b></div>;}):<Empty title="No payments yet" text="Recorded payments appear here."/>}</div></div>
 <div className="panel history-panel"><div className="panel-head"><div><div className="eyebrow">FOLLOW UP</div><h2>Pending fee reminders</h2></div><Link className="text-link" href="/reminders">View all <ChevronRight size={15}/></Link></div>
 {data.memberships.filter(c=>eligible(c,data)).slice(0,3).map(c=><div className="list-row" key={c.id}><div className="row-grow"><strong>{data.members.find(m=>m.id===c.member_id)?.name}</strong><small>{c.start_date}</small></div><b>{cash(balance(c,data))}</b></div>)}
 {!reminders&&<Empty title="No eligible reminders" text="Consent-based unpaid cycles appear here."/>}</div>
 <div className="panel quick history-panel"><div><div className="eyebrow">WORKSPACE TOOLS</div><h2>Quick actions</h2></div><div className="quick-actions"><button onClick={()=>open("payment")}><CreditCard size={17}/> Record payment</button><Link href="/attendance"><CalendarCheck size={17}/> Attendance</Link><Link href="/reminders"><MessageCircle size={17}/> Fee reminders {reminders>0&&<span className="count">{reminders}</span>}</Link></div></div>
 </>;
}

