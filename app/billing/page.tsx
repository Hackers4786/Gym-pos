import Link from "next/link";
import { redirect } from "next/navigation";
import { configured, supabase } from "@/lib/supabase/server";
import { dateInZone } from "@/lib/domain";
import { COMPANY_NAME } from "@/lib/branding";
export const dynamic="force-dynamic";
const gb=(bytes:number)=>`${(bytes/1073741824).toLocaleString("en-US",{maximumFractionDigits:1})} GB`;
function remaining(from:string,to:string) { return Math.ceil((new Date(to+"T12:00:00Z").getTime()-new Date(from+"T12:00:00Z").getTime())/86400000); }
export default async function BillingPage() {
 if(!configured())redirect("/login");
 const client=await supabase();
 const {data:{user}}=await client.auth.getUser();
 if(!user)redirect("/login");
 const {data:profile,error:profileError}=await client.from("user_profiles").select("role,phone").eq("id",user.id).maybeSingle();
 if(profileError)throw new Error("Apply migration 005_saas_platform.sql before using SaaS billing.");
 if(profile?.role==="super_admin")redirect("/admin");
 const {data:gym}=await client.from("gyms").select("id,name").eq("owner_id",user.id).limit(1).maybeSingle();
 if(!gym)return <main className="login-screen"><section className="login-card"><h1>Gym account not found</h1><p className="muted">Sign out and create the gym account again, or contact the platform administrator.</p><Link className="secondary" href="/login">Back to sign in</Link></section></main>;
 const {data:sub,error}=await client.from("gym_subscriptions").select("plan_slug,status,current_period_start,current_period_end,grace_ends_on,payment_reference,subscription_plans(slug,name,monthly_price_pkr,max_members,max_branches,cloud_storage_bytes,attendance_enabled)").eq("gym_id",gym.id).maybeSingle();
 if(error)throw new Error("Unable to load subscription details. Apply the SaaS migration.");
 if(!sub)return <main className="login-screen"><section className="login-card"><h1>Subscription setup needed</h1><p className="muted">Ask the platform administrator to assign a plan to {gym.name}.</p></section></main>;
 const plan=sub.subscription_plans as unknown as {name:string;monthly_price_pkr:number|null;max_members:number;cloud_storage_bytes:number;attendance_enabled:boolean}|null;
 const {data:usage}=await client.from("gym_usage").select("cloud_storage_bytes,storage_measured_at").eq("gym_id",gym.id).maybeSingle();
 const today=dateInZone(new Date(),"Asia/Karachi");
 const daysToExpiry=sub.current_period_end?remaining(today,sub.current_period_end):null;
 const graceLeft=sub.grace_ends_on?remaining(today,sub.grace_ends_on):null;
 const inGrace=sub.status==="active"&&daysToExpiry!==null&&daysToExpiry<0&&graceLeft!==null&&graceLeft>=0;
 const locked=sub.status!=="active"||(sub.grace_ends_on!==null&&sub.grace_ends_on<today);
 const statusText=locked?(sub.status==="pending_payment"?"Payment pending verification":"Workspace locked"):inGrace?`Grace period · ${graceLeft} day${graceLeft===1?"":"s"} left`:"Active";
 return <main className="billing-screen"><div className="billing-card"><div className="eyebrow">SUBSCRIPTION</div><h1>{gym.name}</h1><p className="muted">Your gym workspace plan and access status.</p>
  <div className={locked?"billing-state locked":inGrace?"billing-state warning":"billing-state"}><strong>{statusText}</strong><span>{locked?"Contact the platform administrator to verify your payment and restore access.":inGrace?"Your gym workspace will pause after the grace period if renewal is not verified.":"Your gym workspace is available."}</span></div>
  <div className="billing-grid"><div><small>Plan</small><strong>{plan?.name??sub.plan_slug}</strong></div><div><small>Owner email</small><strong>{user.email}</strong></div><div><small>Owner phone</small><strong>{profile?.phone??"—"}</strong></div><div><small>Monthly fee</small><strong>{plan?.monthly_price_pkr===null||plan?.monthly_price_pkr===undefined?"Price not configured":`PKR ${Number(plan.monthly_price_pkr).toLocaleString("en-PK")}`}</strong></div><div><small>Member limit</small><strong>{plan?.max_members?.toLocaleString("en-US")??"—"}</strong></div><div><small>Attendance</small><strong>{plan?.attendance_enabled?"Included":"Growth plan or above"}</strong></div><div><small>Cloud backup quota</small><strong>{usage?.storage_measured_at?`${gb(Number(usage.cloud_storage_bytes))} used / ${gb(Number(plan?.cloud_storage_bytes??0))}`:`${gb(Number(plan?.cloud_storage_bytes??0))} included · usage tracking pending`}</strong></div><div><small>Paid through</small><strong>{sub.current_period_end??"Not activated"}</strong></div></div>
  <div className="notice warning"><strong>To renew or activate</strong><p>Send your subscription payment reference to the platform administrator. Access resumes as soon as payment is verified in the admin dashboard.</p></div>
  <Link className="secondary" href="/login">Return to sign in</Link><div className="login-company">Powered by <strong>{COMPANY_NAME}</strong></div>
 </div></main>;
}
