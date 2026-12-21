"use server";
import { z } from "zod";
import { workspaceOwner, loadData } from "./data";
import { eligible, autoReminderEligible, feeReminderText, isDemoWhatsAppNumber, normalizePhone, balance, shiftDay, dateInZone } from "./domain";
import { startWa, stopWa, logoutWa, reconnectWa, refreshQrWa, forgetWa, sendWa, waStatus, clearWaAttempt, waAttempt, probeWa } from "./whatsapp-bridge";
import { revalidatePath } from "next/cache";
import { mutate } from "./actions";
const id=z.string().uuid();
export async function whatsappStatus() {
 const {gym}=await workspaceOwner();
 return waStatus(gym.id);
}
export async function whatsappConnect() {
 const {gym}=await workspaceOwner();
 try{return {ok:true,state:await startWa(gym.id),message:"Connection started."};}
 catch(e){return {ok:false,state:null,message:e instanceof Error?e.message:"Connection failed."};}
}
export async function whatsappDisconnect() {
 const {gym}=await workspaceOwner();
 try{const state=await logoutWa(gym.id);return {ok:true,state,message:state.remoteUnlinked?"Logged out of WhatsApp.":"Local link removed. Remove the linked device on your phone if it remains listed."};}
 catch(e){return {ok:false,state:null,message:e instanceof Error?e.message:"Disconnect failed."};}
}
export async function whatsappCancel() {
 const {gym}=await workspaceOwner();
 try{return {ok:true,state:await stopWa(gym.id),message:"Connection attempt stopped."};}
 catch(e){return {ok:false,state:null,message:e instanceof Error?e.message:"Cancel failed."};}
}
export async function whatsappReconnect() {
 const {gym}=await workspaceOwner();
 try{return {ok:true,state:await reconnectWa(gym.id),message:"Restoring the saved session."};}
 catch(e){return {ok:false,state:null,message:e instanceof Error?e.message:"Reconnect failed."};}
}
export async function whatsappRefreshQr() {
 const {gym}=await workspaceOwner();
 try{return {ok:true,state:await refreshQrWa(gym.id),message:"Requesting a fresh QR."};}
 catch{return {ok:false,state:null,message:"Could not refresh the QR."};}
}
export async function whatsappForget() {
 const {gym}=await workspaceOwner();
 try{return {ok:true,state:await forgetWa(gym.id),message:"Local session removed. Link again with a fresh QR."};}
 catch(e){return {ok:false,state:null,message:e instanceof Error?e.message:"Reset failed."};}
}
export async function whatsappFreshQr() {
 const {gym}=await workspaceOwner();
 try {
  await forgetWa(gym.id);
  return {ok:true,state:await startWa(gym.id),message:"WhatsApp Web is starting. Keep this page open. The QR will appear when it is ready."};
 } catch(e) {return {ok:false,state:null,message:e instanceof Error?e.message:"Could not start a fresh QR."};}
}
export async function whatsappSend(cycle:string,text:string) {
 return sendFee(cycle,text,false);
}
export async function whatsappAutoSend(cycle:string) {
 return sendFee(cycle,undefined,true);
}
export async function whatsappDailySend(cycle:string) {
 const {gym}=await workspaceOwner();
 const parsed=id.safeParse(cycle);
 if(!parsed.success)return {ok:false,message:"Invalid billing cycle."};
 const data=await loadData(),c=data.memberships.find(c=>c.id===parsed.data);
 const m=c&&data.members.find(m=>m.id===c.member_id&&!m.archived_at);
 const phone=m?.whatsapp&&normalizePhone(m.whatsapp);
 if(!c||!m||!m.whatsapp_consent||!phone||balance(c,data)<=0||c.start_date>shiftDay(data.today,3))
  return {ok:false,message:"This payment is not eligible for a reminder."};
 if(isDemoWhatsAppNumber(phone))return {ok:false,message:"Demo numbers cannot receive reminders."};
 try {
  const status=await waStatus(gym.id);
  if(status.phase!=="connected")return {ok:false,message:"Connect WhatsApp in WhatsApp reminders first."};
  if(data.reminders.some(r=>r.membership_id===c.id&&dateInZone(new Date(r.sent_at),data.gym.timezone)===data.today)||
    status.outbox.some(o=>(o.cycle_id===c.id||o.cycle_id.startsWith("daily:"+c.id+":"))&&dateInZone(new Date(o.created_at),data.gym.timezone)===data.today))
   return {ok:false,message:"A reminder was already recorded today."};
  const result=await sendWa(gym.id,"daily:"+c.id+":"+data.today,phone,feeReminderText(c,data));
  if(result.ok&&!data.reminders.some(r=>r.membership_id===c.id)) {
   try{await mutate("reminder",c.id);}catch{}
  }
  revalidatePath("/payments");revalidatePath("/reminders");
  return result;
 } catch(e){return {ok:false,message:e instanceof Error?e.message:"Unable to send."};}
}
async function sendFee(cycle:string,text:string|undefined,automatic:boolean) {
 const {gym}=await workspaceOwner();
 const parsed=z.object({cycle:id}).safeParse({cycle});
 if(!parsed.success)return {ok:false,message:"Enter a valid message."};
 const data=await loadData();
 const c=data.memberships.find(c=>c.id===parsed.data.cycle);
 const m=c&&data.members.find(m=>m.id===c.member_id);
 if(!c||!m||!eligible(c,data)||!m.whatsapp_consent||!m.whatsapp)return {ok:false,message:"This member is not eligible for a fee reminder."};
 if(automatic&&!autoReminderEligible(c,data))return {ok:false,message:"This cycle is not eligible for an automatic reminder."};
 const message=z.string().trim().min(1).max(1024).safeParse(automatic?feeReminderText(c,data):text);
 if(!message.success)return {ok:false,message:"Enter a valid message."};
 const phone=normalizePhone(m.whatsapp);
 if(!phone)return {ok:false,message:"Invalid WhatsApp number."};
 try{
  const result=await sendWa(gym.id,c.id,phone,message.data);
  if(result.ok) {
   try {
    const recorded=await mutate("reminder",c.id);
    revalidatePath("/reminders");
    if(!recorded.ok)return {ok:true,message:"WhatsApp accepted the message. The outbox records the attempt; reminder history could not be updated."};
   } catch {
    return {ok:true,message:"WhatsApp accepted the message. Check the outbox; reminder history could not be updated."};
   }
  }
  return result;
 }
 catch(e){return {ok:false,message:e instanceof Error?e.message:"Unable to send."};}
}
export async function whatsappChat(member:string,text:string,consent:boolean,request:string) {
 const {gym}=await workspaceOwner();
 const parsed=z.object({member:id,text:z.string().trim().min(1).max(1024),request:id,consent:z.literal(true)}).safeParse({member,text,request,consent});
 if(!parsed.success)return {ok:false,message:"Confirm the member agreed to this message."};
 const data=await loadData();
 const m=data.members.find(m=>m.id===parsed.data.member&&!m.archived_at);
 const phone=m?.whatsapp&&normalizePhone(m.whatsapp);
 if(!m||!m.whatsapp_consent||!phone)return {ok:false,message:"This member has no active WhatsApp consent or valid number."};
 try{return await sendWa(gym.id,"chat:"+parsed.data.request,phone,parsed.data.text);}
 catch(e){return {ok:false,message:e instanceof Error?e.message:"Unable to send."};}
}
export async function whatsappClear(idIn:string) {
 const {gym}=await workspaceOwner();
 try{await clearWaAttempt(gym.id,id.parse(idIn));revalidatePath("/reminders");return {ok:true,message:"Attempt cleared."};}
 catch(e){return {ok:false,message:e instanceof Error?e.message:"Unable to clear."};}
}
export async function whatsappInspect(idIn:string) {
 const {gym}=await workspaceOwner();
 const parsed=id.safeParse(idIn);
 if(!parsed.success)return "Invalid attempt.";
 const attempt=await waAttempt(gym.id,parsed.data);
 if(!attempt)return "Attempt not found.";
 const data=await loadData();
 const cycleId=attempt.cycle.startsWith("daily:")?attempt.cycle.split(":")[1]:attempt.cycle;
 const cycle=data.memberships.find(c=>c.id===cycleId);
 const member=cycle&&data.members.find(m=>m.id===cycle.member_id&&!m.archived_at);
 const phone=member?.whatsapp_consent&&member.whatsapp?normalizePhone(member.whatsapp):null;
 return probeWa(gym.id,phone||undefined);
}

