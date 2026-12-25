import { redirect } from "next/navigation";
import { platformAdminContext } from "@/lib/data";
import { dateInZone } from "@/lib/domain";
import { logout } from "@/lib/actions";
import AdminConsole from "@/components/admin-console";
export const dynamic="force-dynamic";
function addMonth(day:string) { const d=new Date(day+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+30);return d.toISOString().slice(0,10); }
export default async function AdminPage() {
 const {client,user}=await platformAdminContext();
 const today=dateInZone(new Date(),"Asia/Karachi");
 const [gymsRes,profilesRes,subsRes,usageRes,plansRes]=await Promise.all([
  client.from("gyms").select("id,name,owner_id,created_at").order("created_at",{ascending:false}),
  client.from("user_profiles").select("id,email,phone"),
  client.from("gym_subscriptions").select("gym_id,plan_slug,status,current_period_start,current_period_end,grace_ends_on,payment_reference"),
  client.from("gym_usage").select("gym_id,cloud_storage_bytes,storage_measured_at"),
  client.from("subscription_plans").select("slug,name,monthly_price_pkr,max_members,max_branches,cloud_storage_bytes,attendance_enabled").eq("active",true).order("slug")
 ]);
 const failed=[gymsRes,profilesRes,subsRes,usageRes,plansRes].some(r=>r.error);
 if(failed)throw new Error("Unable to load platform accounts. Confirm the SaaS migration and admin role are active.");
 const profiles=new Map((profilesRes.data??[]).map(p=>[p.id,p]));
 const subscriptions=new Map((subsRes.data??[]).map(s=>[s.gym_id,s]));
 const usage=new Map((usageRes.data??[]).map(u=>[u.gym_id,{bytes:Number(u.cloud_storage_bytes),measuredAt:u.storage_measured_at}]));
 const plans=(plansRes.data??[]).map(p=>({...p,monthly_price_pkr:p.monthly_price_pkr===null?null:Number(p.monthly_price_pkr),max_members:Number(p.max_members),cloud_storage_bytes:Number(p.cloud_storage_bytes),attendance_enabled:!!p.attendance_enabled}));
 const gyms=(gymsRes.data??[]).map(g=>{const owner=profiles.get(g.owner_id);const sub=subscriptions.get(g.id);const measured=usage.get(g.id);return {id:g.id,name:g.name,ownerEmail:owner?.email??"Unknown email",ownerPhone:owner?.phone??null,createdAt:g.created_at,status:sub?.status??"pending_payment",planSlug:sub?.plan_slug??"starter",periodStart:sub?.current_period_start??null,periodEnd:sub?.current_period_end??null,graceEndsOn:sub?.grace_ends_on??null,paymentReference:sub?.payment_reference??null,storageBytes:measured?.bytes??0,storageMeasuredAt:measured?.measuredAt??null};});
 const active=gyms.filter(g=>g.status==="active").length;
 const pending=gyms.filter(g=>g.status==="pending_payment").length;
 return <div className="admin-page"><header className="admin-topbar"><div><div className="eyebrow">PLATFORM CONTROL</div><h1>Super admin</h1><p>Signed in as {user.email}</p></div><form action={logout}><button className="secondary">Log out</button></form></header>
  <div className="admin-stats"><div className="stat-card"><small>Total gyms</small><strong>{gyms.length}</strong></div><div className="stat-card"><small>Active subscriptions</small><strong>{active}</strong></div><div className="stat-card"><small>Pending payment</small><strong>{pending}</strong></div></div>
  <AdminConsole plans={plans} gyms={gyms} today={today} nextMonth={addMonth(today)}/>
 </div>;
}
