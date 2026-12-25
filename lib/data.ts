import { redirect } from "next/navigation";
import { configured, supabase } from "./supabase/server";
import { dateInZone, cycleDate } from "./domain";
import type { GymData } from "./types";
import { localEnabled } from "./backend-mode";
import { localOwner } from "./local/auth";
import { localLoadData } from "./local/service";
export async function workspaceOwner() {
 if(localEnabled())return localOwner();
 return ownerContext();
}
export async function ownerContext() {
 if(!configured()) redirect("/login");
 const client=await supabase();
 const {data:{user}}=await client.auth.getUser();
 if(!user) redirect("/login");
 const {data:profile,error:profileError}=await client.from("user_profiles").select("role").eq("id",user.id).maybeSingle();
 if(profileError) throw new Error("Apply Supabase migration 005_saas_platform.sql to enable SaaS accounts.");
 if(profile?.role==="super_admin") redirect("/admin");
 if(profile?.role!=="gym_owner") redirect("/login?error=unassigned");
 const {data:gym,error}=await client.from("gyms").select("id,name").eq("owner_id",user.id).limit(1).maybeSingle();
 if(error) throw new Error("Unable to load gym access.");
 if(!gym) redirect("/login?error=unassigned");
 const {data:subscription,error:subscriptionError}=await client.from("gym_subscriptions")
  .select("status,current_period_start,current_period_end,grace_ends_on,subscription_plans(slug,name,monthly_price_pkr,max_members,max_branches,cloud_storage_bytes,attendance_enabled)")
  .eq("gym_id",gym.id).maybeSingle();
 if(subscriptionError) throw new Error("Unable to load gym subscription. Apply the SaaS database migration.");
 if(!subscription) redirect("/billing");
 const rawPlan=subscription.subscription_plans as unknown as GymPlanRow|null;
 if(!rawPlan) throw new Error("The subscription plan is missing. Ask the platform administrator to repair this gym's plan.");
 const plan={...rawPlan,monthly_price_pkr:rawPlan.monthly_price_pkr===null?null:Number(rawPlan.monthly_price_pkr),max_members:Number(rawPlan.max_members),max_branches:Number(rawPlan.max_branches),cloud_storage_bytes:Number(rawPlan.cloud_storage_bytes),attendance_enabled:!!rawPlan.attendance_enabled};
 if(subscription.status!=="active" || (subscription.grace_ends_on && subscription.grace_ends_on<dateInZone(new Date(),"Asia/Karachi"))) redirect("/billing");
 const {data:settings,error:se}=await client.from("gym_settings").select("currency,timezone").eq("gym_id",gym.id).single();
 if(se || !settings) throw new Error("Gym settings are missing. Complete the database setup.");
 const {data:usage}=await client.from("gym_usage").select("cloud_storage_bytes").eq("gym_id",gym.id).maybeSingle();
 return {client,gym:{...gym,...settings,subscription:{status:subscription.status,current_period_start:subscription.current_period_start,current_period_end:subscription.current_period_end,grace_ends_on:subscription.grace_ends_on,plan,cloud_storage_bytes:Number(usage?.cloud_storage_bytes??0)}},user};
}
type GymPlanRow={slug:string;name:string;monthly_price_pkr:number|null;max_members:number;max_branches:number;cloud_storage_bytes:number;attendance_enabled:boolean};
export async function platformAdminContext() {
 if(!configured()) redirect("/login");
 const client=await supabase();
 const {data:{user}}=await client.auth.getUser();
 if(!user) redirect("/login");
 const {data:profile,error}=await client.from("user_profiles").select("role,email,phone").eq("id",user.id).maybeSingle();
 if(error) throw new Error("Apply Supabase migration 005_saas_platform.sql to enable platform administration.");
 if(profile?.role!=="super_admin") redirect("/dashboard");
 return {client,user,profile};
}
export async function loadData():Promise<GymData> {
 if(localEnabled()){const {gym}=await localOwner();return localLoadData(gym);}
 const {client,gym}=await ownerContext();
 const {error:syncError}=await client.rpc("sync_renewals",{g:gym.id});
 if(syncError)throw new Error("Unable to sync renewal schedules. Apply migration 003_recurring_enrollment.sql.");
 async function rows(table:string) {
  const out:unknown[]=[];
  for(let offset=0;;offset+=1000) {
   const {data,error}=await client.from(table).select("*").eq("gym_id",gym.id).order("id").range(offset,offset+999);
   if(error) throw new Error("Unable to load "+table+". Please retry.");
   out.push(...(data??[])); if(!data || data.length<1000) break;
  }
  return out;
 }
 const [members,plans,memberships,payments,attendance,expenses,reminders]=await Promise.all(
  ["members","membership_plans","memberships","payments","attendance","expenses","notification_logs"].map(rows)
 );
 const {data:schedules,error:scheduleError}=await client.from("renewal_schedules").select("member_id,plan_id,anchor_date,duration_months,duration_days,next_index,enabled,paused_reason").eq("gym_id",gym.id);
 if(scheduleError)throw new Error("Unable to load renewal schedules.");
 const renewals=(schedules??[]).map(s=>({...s,next_date:cycleDate(s.anchor_date,s.duration_months,s.duration_days,s.next_index)}));
 return {gym,members,plans,memberships,payments,attendance,expenses,reminders,renewals,today:dateInZone(new Date(),gym.timezone)} as GymData;
}

