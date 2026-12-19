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
 const {data:gym,error}=await client.from("gyms").select("id,name").eq("owner_id",user.id).limit(1).maybeSingle();
 if(error) throw new Error("Unable to load gym access.");
 if(!gym) redirect("/login?error=unassigned");
 const {data:settings,error:se}=await client.from("gym_settings").select("currency,timezone").eq("gym_id",gym.id).single();
 if(se || !settings) throw new Error("Gym settings are missing. Complete the database setup.");
 return {client,gym:{...gym,...settings},user};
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

