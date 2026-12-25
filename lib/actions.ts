"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { supabase, configured } from "./supabase/server";
import { ownerContext, platformAdminContext, loadData, workspaceOwner } from "./data";
import { id, member, plan, expense, membership, payment, settings, assignment } from "./validation";
import type { Result } from "./types";
import { localEnabled } from "./backend-mode";
import { authenticate, createOwner, ownerExists } from "./local/core";
import { localOwner, setLocalSession, clearLocalSession } from "./local/auth";
import { localMutate } from "./local/service";

export async function login(_prev:Result,form:FormData):Promise<Result> {
 if(!localEnabled()&&!configured()) return {ok:false,message:"Configure Supabase first."};
 const parsed=z.object({email:z.email(),password:z.string().min(1)}).safeParse(Object.fromEntries(form));
 if(!parsed.success) return {ok:false,message:"Enter a valid email and password."};
 if(localEnabled()) {
  const token=await authenticate(parsed.data.email,parsed.data.password);
  if(!token)return {ok:false,message:"Sign-in failed or temporarily locked. Check your credentials."};
  await setLocalSession(token);
  redirect("/dashboard");
 }
 const client=await supabase();
 const {error}=await client.auth.signInWithPassword(parsed.data);
 if(error) return {ok:false,message:"Sign-in failed. Check your credentials."};
 redirect("/dashboard");
}
export async function signupGym(_prev:Result,form:FormData):Promise<Result> {
 if(localEnabled()||!configured())return {ok:false,message:"Gym signup is available on the Supabase SaaS app."};
 const parsed=z.object({
  gym_name:z.string().trim().min(1).max(120),owner_phone:z.string().trim().min(8).max(32),
  email:z.email(),password:z.string().min(12).max(256),confirm:z.string(),
  plan_slug:z.enum(["starter","growth","business"])
 }).refine(v=>v.password===v.confirm,{path:["confirm"],message:"Passwords do not match."}).safeParse(Object.fromEntries(form));
 if(!parsed.success)return {ok:false,message:parsed.error.issues[0]?.message||"Check the signup fields."};
 const {gym_name,owner_phone,email,password,plan_slug}=parsed.data;
 const client=await supabase();
 const {data,error}=await client.auth.signUp({email,password,options:{data:{gym_name,owner_phone,plan_slug}}});
 if(error)return {ok:false,message:/already registered/i.test(error.message)?"This email already has an account. Sign in instead.":"Signup could not be completed. Check the fields and try again."};
 if(data.session)redirect("/billing");
 return {ok:true,message:"Account created. Check your email to confirm it, then sign in to view subscription status."};
}
export async function setupOwner(_prev:Result,form:FormData):Promise<Result> {
 if(!localEnabled())return {ok:false,message:"Owner setup is only available for the local POS."};
 if(ownerExists())return {ok:false,message:"The owner account is already set up. Please sign in."};
 const parsed=z.object({email:z.email(),name:z.string().trim().min(1).max(120),password:z.string().min(12).max(256),confirm:z.string()})
  .refine(v=>v.password===v.confirm,{path:["confirm"],message:"Passwords do not match."}).safeParse(Object.fromEntries(form));
 if(!parsed.success)return {ok:false,message:parsed.error.issues[0]?.message||"Check the setup fields."};
 try {
  await createOwner(parsed.data.email,parsed.data.password,parsed.data.name);
 } catch(e) {
  return {ok:false,message:e instanceof Error?e.message:"Owner setup could not be completed."};
 }
 const token=await authenticate(parsed.data.email,parsed.data.password);
 if(!token)return {ok:false,message:"The account was created. Please sign in with your new password."};
 await setLocalSession(token);
 redirect("/dashboard");
}
export async function logout() {
 if(localEnabled()){await clearLocalSession();redirect("/login");}
 const client=await supabase(); await client.auth.signOut(); redirect("/login");
}
export async function paymentReceipt(request:string) {
 const parsed=id.safeParse(request);
 if(!parsed.success)return null;
 const data=await loadData();
 return data.payments.find(p=>p.request_id===parsed.data)??null;
}
export async function fingerprintSetupStatus() {
 const {gym}=await workspaceOwner();
 const configured=process.env.GYM_FINGERPRINT_GYM_ID===gym.id&&
  (process.env.GYM_FINGERPRINT_SECRET?.length??0)>=32&&
  (localEnabled()||!!process.env.SUPABASE_SERVICE_ROLE_KEY);
 return {configured};
}
export async function adminCreateGym(_prev:Result,form:FormData):Promise<Result> {
 const {client}=await platformAdminContext();
 const parsed=z.object({email:z.email(),name:z.string().trim().min(1).max(120),phone:z.string().trim().min(8).max(32),plan:z.enum(["starter","growth","business"])}).safeParse(Object.fromEntries(form));
 if(!parsed.success)return {ok:false,message:parsed.error.issues[0]?.message||"Check the gym fields."};
 const {data,error}=await client.rpc("admin_create_gym",{owner_email:parsed.data.email,gym_name:parsed.data.name,owner_phone:parsed.data.phone,plan_choice:parsed.data.plan});
 if(error)return {ok:false,message:error.message.includes("Create the owner account first")?"The owner must sign up first, then you can add their gym.":error.message.includes("already has a gym")?"This owner already has a gym.":"Could not create the gym. Check the owner email and database migration."};
 revalidatePath("/admin");
 return {ok:true,message:`Gym created (${String(data).slice(0,8)}…). The subscription is awaiting payment verification.`};
}
export async function adminSetSubscription(_prev:Result,form:FormData):Promise<Result> {
 const {client}=await platformAdminContext();
 const parsed=z.object({gym_id:id,plan:z.enum(["starter","growth","business"]),status:z.enum(["pending_payment","active","suspended","cancelled"]),period_start:z.string().optional(),period_end:z.string().optional(),amount:z.string().optional(),reference:z.string().max(160).optional()}).safeParse(Object.fromEntries(form));
 if(!parsed.success)return {ok:false,message:parsed.error.issues[0]?.message||"Check the subscription fields."};
 const amount=parsed.data.amount?Number(parsed.data.amount):null;
 if(amount!==null&&(!Number.isFinite(amount)||amount<0))return {ok:false,message:"Payment amount must be a non-negative number."};
 const start=parsed.data.period_start||null,end=parsed.data.period_end||null;
 if(parsed.data.status==="active"&&(!start||!end||end<start))return {ok:false,message:"An active subscription needs a valid start and end date."};
 const {error}=await client.rpc("admin_set_subscription",{gym:parsed.data.gym_id,plan_choice:parsed.data.plan,next_status:parsed.data.status,period_start:start,period_end:end,amount_pkr:amount,reference:parsed.data.reference||null});
 if(error)return {ok:false,message:error.message.includes("Access denied")?"Super admin access is required.":"Subscription update failed. Check the gym and billing dates."};
 revalidatePath("/admin");
 return {ok:true,message:parsed.data.status==="active"?"Payment verified. The gym is active through the billing period and four-day grace window.":"Subscription status updated."};
}
const cleanError=(e:{message?:string})=>{
 const m=e.message||"";
 if(/duplicate key/i.test(m)) return "This record already exists or has already been recorded.";
 if(/overlap|exceeds|not found|eligible|Already paid|Access denied|Invalid start|Request ID|Plan member limit|Attendance is not included|Active gym subscription/i.test(m)) return m;
 return "The database could not complete this action. Check your connection and try again.";
};
export async function mutate(kind:string,input:unknown):Promise<Result> {
 if(localEnabled()) {
  const {gym,user}=await localOwner();
  const result=localMutate(kind,input,gym.id,user.id);
  if(result.ok)revalidatePath("/","layout");
  return result;
 }
 const {client,gym}=await ownerContext();
 try {
  let error:{message:string}|null=null;
  if((kind==="checkin"||kind==="checkout")&&!gym.subscription.plan.attendance_enabled)
   return {ok:false,message:"Attendance is included from the Growth plan."};
  if(kind==="assignment") {
   const v=assignment.parse(input);
   const res=await client.rpc("save_enrollment",{g:gym.id,payload:v});error=res.error;
  } else if(kind==="stopRenewal") {
   const res=await client.rpc("stop_renewal",{g:gym.id,m:id.parse(input)});error=res.error;
  } else if(kind==="member") {
   const v=member.parse(input); const {id:record,...fields}=v;
   if(!record) {
    const {count,error:countError}=await client.from("members").select("id",{count:"exact",head:true}).eq("gym_id",gym.id).is("archived_at",null);
    if(countError)return {ok:false,message:"Could not check the member limit."};
    if((count??0)>=gym.subscription.plan.max_members)return {ok:false,message:`Your ${gym.subscription.plan.name} plan allows up to ${gym.subscription.plan.max_members} active members.`};
   }
   const q=record?client.from("members").update(fields).eq("gym_id",gym.id).eq("id",record).is("archived_at",null):client.from("members").insert({...fields,gym_id:gym.id});
   const res=await q.select("id").single(); error=res.error;
  } else if(kind==="archive") {
   const record=id.parse(input);
   const res=await client.from("members").update({archived_at:new Date().toISOString()}).eq("gym_id",gym.id).eq("id",record).select("id").single(); error=res.error;
  } else if(kind==="plan") {
   const v=plan.parse(input); const {id:record,...fields}=v;
   const q=record?client.from("membership_plans").update(fields).eq("gym_id",gym.id).eq("id",record):client.from("membership_plans").insert({...fields,gym_id:gym.id});
   const res=await q.select("id").single(); error=res.error;
  } else if(kind==="membership") {
   const v=membership.parse(input);
   const res=await client.rpc("assign_membership",{g:gym.id,m:v.member_id,p:v.plan_id,s:v.start_date,d:v.discount}); error=res.error;
  } else if(kind==="payment") {
   const v=payment.parse(input);
   const res=await client.rpc("record_payment",{g:gym.id,c:v.membership_id,a:v.amount,method_in:v.method,day_in:v.paid_on,ref_in:v.reference,req:v.request_id}); error=res.error;
  } else if(kind==="reminder") {
   const cycle=id.parse(input); const res=await client.rpc("mark_reminder",{g:gym.id,c:cycle}); error=res.error;
  } else if(kind==="undoReminder") {
   const record=id.parse(input); const res=await client.rpc("undo_reminder",{g:gym.id,r:record}); error=res.error;
  } else if(kind==="checkin") {
   const member_id=id.parse(input);
   const {data:m,error:e}=await client.from("members").select("id").eq("gym_id",gym.id).eq("id",member_id).is("archived_at",null).single();
   if(e||!m) return {ok:false,message:"Member not found."};
   const res=await client.from("attendance").insert({gym_id:gym.id,member_id}).select("id").single(); error=res.error;
  } else if(kind==="checkout") {
   const record=id.parse(input);
   const res=await client.from("attendance").update({checked_out:new Date().toISOString()}).eq("gym_id",gym.id).eq("id",record).is("checked_out",null).select("id").single(); error=res.error;
  } else if(kind==="expense") {
   const v=expense.parse(input); const {id:record,...fields}=v;
   const q=record?client.from("expenses").update(fields).eq("gym_id",gym.id).eq("id",record):client.from("expenses").insert({...fields,gym_id:gym.id});
   const res=await q.select("id").single(); error=res.error;
  } else if(kind==="deleteExpense") {
   const res=await client.from("expenses").delete().eq("gym_id",gym.id).eq("id",id.parse(input)).select("id").single(); error=res.error;
  } else if(kind==="settings") {
   const v=settings.parse(input);
   const res=await client.from("gym_settings").update({currency:v.currency,timezone:v.timezone}).eq("gym_id",gym.id).select("id").single();
   error=res.error;
   if(!error) { const g=await client.from("gyms").update({name:v.name}).eq("id",gym.id).select("id").single(); error=g.error; }
  } else return {ok:false,message:"Unknown action."};
  if(error) return {ok:false,message:cleanError(error)};
  revalidatePath("/","layout");
  return {ok:true,message:"Changes saved successfully."};
 } catch(e) {
  if(e instanceof z.ZodError) return {ok:false,message:e.issues[0]?.message||"Check the form fields."};
  return {ok:false,message:"Unable to complete the action. Please try again."};
 }
}

