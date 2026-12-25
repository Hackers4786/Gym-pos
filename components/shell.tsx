"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Activity, LayoutDashboard, Users, Layers3, CreditCard, ClipboardCheck, MessageCircle, Wallet, ChartNoAxesCombined, Settings, LogOut, Menu, X, ChevronDown, Dumbbell } from "lucide-react";
import { logout } from "@/lib/actions";
import { COMPANY_NAME } from "@/lib/branding";
const nav=[
 ["Dashboard","dashboard",LayoutDashboard],["Members","members",Users],["Membership Plans","plans",Layers3],
 ["Payments","payments",CreditCard],["Attendance","attendance",ClipboardCheck],["WhatsApp Reminders","reminders",MessageCircle],
 ["Expenses","expenses",Wallet],["Reports","reports",ChartNoAxesCombined],["Settings","settings",Settings]
] as const;
export default function Shell({children,gymName,email,preview=false,attendanceEnabled=true,planName}:{children:React.ReactNode;gymName:string;email:string;preview?:boolean;attendanceEnabled?:boolean;planName?:string}) {
 const path=usePathname(); const [open,setOpen]=useState(false); const [account,setAccount]=useState(false);
 const visibleNav=nav.filter(n=>n[1]!=="attendance"||attendanceEnabled);
 const current=visibleNav.find(n=>path.endsWith("/"+n[1]))?.[0]??"Dashboard";
 return <div className="app-shell">
 {open&&<button className="scrim" aria-label="Close navigation" onClick={()=>setOpen(false)}/>}
 <aside className={"sidebar "+(open?"visible":"")}>
 <div className="brand"><div className="brand-icon"><Dumbbell size={23} strokeWidth={2.5}/></div><div className="brand-name"><strong title={gymName}>{gymName}</strong><span>GYM WORKSPACE</span></div><button className="mobile-close" onClick={()=>setOpen(false)} aria-label="Close menu"><X size={20}/></button></div>
 <div className="sidebar-label">WORKSPACE</div>
 <nav>{visibleNav.map(([label,slug,Icon])=><Link key={slug} href={(preview?"/preview/":"/")+slug} onClick={()=>setOpen(false)} className={"nav-item "+(path.endsWith("/"+slug)?"selected":"")}><Icon size={19} strokeWidth={1.8}/><span>{label}</span></Link>)}</nav>
 <div className="sidebar-bottom"><div className="workspace-badge"><div className="badge-icon"><Activity size={19}/></div><div><strong>{gymName}</strong><span>{planName?`${planName} plan`:"Owner workspace"}</span></div></div>
 {preview?<Link className="logout" href="/login"><LogOut size={17}/> Owner sign in</Link>:<form action={logout}><button className="logout"><LogOut size={17}/> Log out</button></form>}
 <div className="sidebar-company"><small>POWERED BY</small><strong>{COMPANY_NAME}</strong></div></div>
 </aside>
 <div className="main-area"><header className="topbar"><div className="crumb"><button className="menu-toggle" onClick={()=>setOpen(true)} aria-label="Open menu"><Menu size={21}/></button><span className="crumb-gym">{gymName}</span><span className="crumb-divider">/</span><strong>{current}</strong></div>
 <div className="account-wrap">{preview?<span className="preview-badge">● Local demo preview</span>:<button className="account" onClick={()=>setAccount(!account)} aria-expanded={account}><span className="avatar">O</span><span className="account-text"><strong>Gym Owner</strong><small>Administrator</small></span><ChevronDown size={15}/></button>}
 {account&&<div className="account-menu"><small>{email}</small><form action={logout}><button><LogOut size={15}/> Log out</button></form></div>}</div></header>
 <main className="content">{children}</main><footer className="footer">{gymName} Workspace <span>Powered by {COMPANY_NAME}</span></footer></div></div>;
}

