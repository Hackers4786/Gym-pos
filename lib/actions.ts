"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { supabase, configured } from "./supabase/server";
import { ownerContext, loadData, workspaceOwner } from "./data";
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
const cleanError=(e:{message?:string})=>{
 const m=e.message||"";
 if(/duplicate key/i.test(m)) return "This record already exists or has already been recorded.";
 if(/overlap|exceeds|not found|eligible|Already paid|Access denied|Invalid start|Request ID/i.test(m)) return m;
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
  if(kind==="assignment") {
   const v=assignment.parse(input);
   const res=await client.rpc("save_enrollment",{g:gym.id,payload:v});error=res.error;
  } else if(kind==="stopRenewal") {
   const res=await client.rpc("stop_renewal",{g:gym.id,m:id.parse(input)});error=res.error;
  } else if(kind==="member") {
   const v=member.parse(input); const {id:record,...fields}=v;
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

