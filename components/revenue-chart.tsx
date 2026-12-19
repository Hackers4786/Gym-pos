"use client";
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import type { GymData } from "@/lib/types";
import { money, shiftDay } from "@/lib/domain";
import { useState } from "react";
export default function RevenueChart({data}:{data:GymData}) {
 const [period,setPeriod]=useState<"week"|"month">("week");
 const days=Array.from({length:period==="week"?7:30},(_,i)=>shiftDay(data.today,i-(period==="week"?6:29)));
 const points=days.map(d=>({label:new Date(d+"T12:00:00Z").toLocaleDateString("en-US",period==="week"?{weekday:"short",timeZone:"UTC"}:{month:"short",day:"numeric",timeZone:"UTC"}),amount:data.payments.filter(p=>p.paid_on===d).reduce((s,p)=>s+Number(p.amount),0)}));
 return <div className="panel chart-panel"><div className="panel-head"><div><div className="eyebrow">FINANCIAL PERFORMANCE</div><h2>Revenue overview</h2></div>
 <select className="compact-select" value={period} onChange={e=>setPeriod(e.target.value as "week"|"month")} aria-label="Revenue chart period"><option value="week">Last 7 days</option><option value="month">Last 30 days</option></select></div>
 <div className="chart"><ResponsiveContainer width="100%" height="100%"><AreaChart data={points} margin={{top:12,right:12,left:0,bottom:0}}>
 <defs><linearGradient id="revenueFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#0c927d" stopOpacity={0.28}/><stop offset="100%" stopColor="#0c927d" stopOpacity={0.02}/></linearGradient></defs>
 <CartesianGrid vertical={false} stroke="#e7ecee" strokeDasharray="4 4"/><XAxis dataKey="label" axisLine={false} tickLine={false} tick={{fill:"#68798a",fontSize:11}} minTickGap={24}/>
 <YAxis axisLine={false} tickLine={false} tick={{fill:"#68798a",fontSize:11}} width={52} tickFormatter={v=>Intl.NumberFormat("en",{notation:"compact"}).format(v)}/>
 <Tooltip formatter={v=>money(Number(v),data.gym.currency)} contentStyle={{borderRadius:12,border:"1px solid #dce5e8"}}/>
 <Area type="monotone" dataKey="amount" name="Revenue" stroke="#0c927d" strokeWidth={3} fill="url(#revenueFill)" activeDot={{r:5}}/></AreaChart></ResponsiveContainer></div>
 </div>;
}

