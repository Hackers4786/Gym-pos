"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Send } from "lucide-react";
import { dateInZone, isDemoWhatsAppNumber, normalizePhone, paymentQueue } from "@/lib/domain";
import { whatsappDailySend, whatsappStatus } from "@/lib/whatsapp-actions";
import type { GymData } from "@/lib/types";

export default function BulkReminders({data,preview=false}:{data:GymData;preview?:boolean}) {
 const router=useRouter(), stop=useRef(false), active=useRef(false);
 const [running,setRunning]=useState(false),[notice,setNotice]=useState("");
 useEffect(()=>()=>{stop.current=true;},[]);
 const candidates=paymentQueue(data).filter(c=>{
  const m=data.members.find(m=>m.id===c.member_id);
  const phone=m?.whatsapp&&normalizePhone(m.whatsapp);
  return !!m?.whatsapp_consent&&!!phone&&!isDemoWhatsAppNumber(phone)&&
   !data.reminders.some(r=>r.membership_id===c.id&&dateInZone(new Date(r.sent_at),data.gym.timezone)===data.today);
 });
 async function sendAll() {
  if(preview||active.current)return;
  active.current=true;stop.current=false;setRunning(true);setNotice("");
  try {
   const status=await whatsappStatus();
   if(status.phase!=="connected"){setNotice("Connect WhatsApp in WhatsApp Reminders first.");return;}
   const pending=candidates.filter(c=>!status.outbox.some(o=>(o.cycle_id===c.id||o.cycle_id.startsWith("daily:"+c.id+":"))&&dateInZone(new Date(o.created_at),data.gym.timezone)===data.today));
   if(!pending.length){setNotice("Every eligible member already has a send attempt today. Check the outbox before trying again.");return;}
   if(!window.confirm(`Send WhatsApp fee reminders to ${pending.length} eligible billing cycles now? Messages will be sent one at a time.`))return;
   let accepted=0,skipped=0;
   for(const cycle of pending) {
    if(stop.current)break;
    setNotice(`Sending ${accepted+1} of ${pending.length}…`);
    const result=await whatsappDailySend(cycle.id);
    if(!result.ok){
     if("code" in result&&result.code==="recipient_not_found") {
      skipped++;
      const name=data.members.find(m=>m.id===cycle.member_id)?.name??"A member";
      setNotice(`Skipped ${name}: this WhatsApp number is not registered. Continuing with the next member.`);
      continue;
     }
     setNotice(`${accepted} accepted. Sending paused. ${result.message} Check the outbox before retrying.`);return;
    }
    accepted++;
    if(accepted<pending.length)await new Promise(resolve=>setTimeout(resolve,15000));
   }
   setNotice(`${accepted} accepted${skipped?`, ${skipped} skipped because their WhatsApp number is not registered`:""}${stop.current?" before stopping":""}. Check the WhatsApp outbox for delivery status.`);
  } catch {setNotice("Send status may be unknown. Check the WhatsApp outbox before retrying.");}
  finally {active.current=false;setRunning(false);router.refresh();}
 }
 return <div className="bulk-reminders">
  <div><strong>Send reminders in bulk</strong><p className="muted">Eligible unpaid cycles with WhatsApp consent. Unregistered numbers are skipped; other errors pause the batch.</p></div>
  {running?<button className="secondary" onClick={()=>{stop.current=true;setNotice("Stopping after the current send.");}}>Stop sending</button>:
   <button className="primary" disabled={preview||!candidates.length} onClick={()=>void sendAll()}><Send size={16}/> Send reminders to all</button>}
  {notice&&<p role="status" className="notice">{notice}</p>}
 </div>;
}
