"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MessageCircle, Send, Unplug } from "lucide-react";
import { whatsappStatus, whatsappConnect, whatsappDisconnect, whatsappCancel, whatsappReconnect, whatsappRefreshQr, whatsappFreshQr, whatsappSend, whatsappAutoSend, whatsappChat, whatsappClear, whatsappInspect } from "@/lib/whatsapp-actions";
import { balance, eligible, autoReminderEligible, feeReminderText, isDemoWhatsAppNumber, money, normalizePhone } from "@/lib/domain";
import type { GymData } from "@/lib/types";
type State=Awaited<ReturnType<typeof whatsappStatus>>;
export default function WhatsAppPanel({data,preview=false}:{data:GymData;preview?:boolean}) {
 const router=useRouter();
 const [state,setState]=useState<State|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState("");
 const [risk,setRisk]=useState(false),[mode,setMode]=useState<"fee"|"chat">("fee");
 const [selected,setSelected]=useState(""),[text,setText]=useState(""),[consent,setConsent]=useState(false);
 const [request,setRequest]=useState(()=>crypto.randomUUID());
 const qrRefreshAt=useRef(0);
 const [autoEnabled,setAutoEnabled]=useState(false),[autoRunning,setAutoRunning]=useState(false);
 const autoRef=useRef(false),runningRef=useRef(false),mounted=useRef(false),generation=useRef(0),attempted=useRef(new Set<string>());
 const latest=useRef({data,state});latest.current={data,state};
 const autoKey="pulse-wa-auto-"+data.gym.id;
 useEffect(()=>{
  mounted.current=true;
  if(!preview) {
   const enabled=sessionStorage.getItem(autoKey)==="on";
   autoRef.current=enabled;setAutoEnabled(enabled);
  }
  return ()=>{mounted.current=false;};
 },[autoKey,preview]);
 function setAutomatic(enabled:boolean) {
  generation.current++;
  autoRef.current=enabled;setAutoEnabled(enabled);
  if(enabled)attempted.current.clear();
  if(enabled)sessionStorage.setItem(autoKey,"on");else sessionStorage.removeItem(autoKey);
 }
 const autoCycles=data.memberships.filter(c=>autoReminderEligible(c,data)&&!state?.outbox.some(o=>o.cycle_id===c.id));
 function toggleAutomatic() {
  if(autoRef.current){setAutomatic(false);setNotice("Automatic reminders paused. A message already in progress may still be sent.");return;}
  if(!window.confirm("Enable automatic fee reminders for eligible members with WhatsApp consent? Real messages will be sent when connected while this tab remains open. Check member numbers and consent first."))return;
  setAutomatic(true);setNotice("Automatic reminders enabled for this tab.");
 }
 useEffect(()=>{
  if(preview||!autoEnabled||state?.phase!=="connected")return;
  async function run() {
   if(runningRef.current||!autoRef.current||latest.current.state?.phase!=="connected")return;
   const batch=generation.current;
   runningRef.current=true;setAutoRunning(true);
   try {
    const current=latest.current;
    const candidates=current.data.memberships.filter(c=>autoReminderEligible(c,current.data)&&
     !current.state?.outbox.some(o=>o.cycle_id===c.id)&&!attempted.current.has(c.id));
    for(const cycle of candidates) {
     if(!mounted.current||!autoRef.current||generation.current!==batch||latest.current.state?.phase!=="connected")break;
     attempted.current.add(cycle.id);
     const result=await whatsappAutoSend(cycle.id);
     if(!mounted.current)break;
     setNotice(result.message);
     await refresh();router.refresh();
     if(!result.ok){setAutomatic(false);break;}
     // Space out sends and check the owner’s pause control before the next one.
     await new Promise(resolve=>setTimeout(resolve,15000));
    }
   } catch {
    if(mounted.current){setAutomatic(false);setNotice("Automatic reminders paused. Check the outbox before retrying.");}
   } finally {runningRef.current=false;if(mounted.current)setAutoRunning(false);}
  }
  void run();
  const timer=setInterval(()=>{router.refresh();void run();},30000);
  return ()=>clearInterval(timer);
 },[preview,autoEnabled,state?.phase]); // eslint-disable-line react-hooks/exhaustive-deps
 async function refresh() {try{setState(await whatsappStatus());}catch{setState(null);setNotice("Unable to read WhatsApp status. Retrying…");}}
 useEffect(()=>{if(!preview)void refresh();},[preview]);
 useEffect(()=>{
  if(preview)return;
  const timer=setInterval(()=>void refresh(),state?.phase==="qr"?2000:state?.phase==="connected"||state?.phase==="connecting"?4000:10000);return ()=>clearInterval(timer);
 },[preview,state?.phase]); // eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{
  if(preview||state?.phase!=="qr"||state.qrAgeMs===null||state.qrAgeMs<25000)return;
  if(Date.now()-qrRefreshAt.current<15000)return;
  qrRefreshAt.current=Date.now();
  void whatsappRefreshQr().then(r=>{if(r.state)setState(r.state);if(!r.ok)setNotice(r.message);})
   .catch(()=>setNotice("Could not refresh QR. Try Generate new QR."));
 },[preview,state?.phase,state?.qrAgeMs]);
 const outbox=state?.outbox??[];
 const browserProfileBusy=/browser profile is open in another Chrome or POS process/i.test(state?.message??"");
 const cycles=data.memberships.filter(c=>eligible(c,data)&&!outbox.some(o=>o.cycle_id===c.id));
 const members=data.members.filter(m=>!m.archived_at&&m.whatsapp_consent&&m.whatsapp&&normalizePhone(m.whatsapp)&&!isDemoWhatsAppNumber(m.whatsapp));
 const connected=state?.phase==="connected";
 const validSelection=mode==="fee"?cycles.some(c=>c.id===selected):members.some(m=>m.id===selected);
 function choose(id:string) {
  setSelected(id);setConsent(false);setRequest(crypto.randomUUID());
  const cycle=mode==="fee"?data.memberships.find(c=>c.id===id):undefined;
  const member=cycle?data.members.find(m=>m.id===cycle.member_id):undefined;
  setText(cycle&&member?feeReminderText(cycle,data):"");
 }
 async function connect() {
  setBusy(true);setNotice("");
  try{const r=await whatsappConnect();if(r.state)setState(r.state);setNotice(r.message);}
  catch{setNotice("Connection failed. Check the server.");}finally{setBusy(false);}
 }
 async function disconnect() {
  if(!window.confirm("Log out this WhatsApp linked device and remove its saved local session?"))return;
  setBusy(true);
  try{const r=await whatsappDisconnect();if(r.state)setState(r.state);setNotice(r.message);}
  catch{setNotice("Disconnect failed.");}finally{setBusy(false);}
 }
 async function cancelConnection() {
  setBusy(true);
  try{const r=await whatsappCancel();if(r.state)setState(r.state);setNotice(r.message);}
  catch{setNotice("Could not cancel the connection attempt.");}finally{setBusy(false);}
 }
 async function reconnect() {
  setBusy(true);
  try{const r=await whatsappReconnect();if(r.state)setState(r.state);setNotice(r.message);}
  catch{setNotice("Reconnect failed.");}finally{setBusy(false);}
 }
 async function freshQr() {
  qrRefreshAt.current=Date.now();setBusy(true);
  try{const r=await whatsappRefreshQr();if(r.state)setState(r.state);setNotice(r.message);}
  catch{setNotice("Could not refresh QR.");}finally{setBusy(false);}
 }
 async function resetAndScan() {
  const prompt=state?.linked
   ?"Replace the saved WhatsApp login with a fresh QR? The current saved session will stop being used."
   :"Start a fresh WhatsApp QR link? Keep this page open until it says WhatsApp connected.";
  if(!window.confirm(prompt))return;
  setBusy(true);
  try{const r=await whatsappFreshQr();if(r.state)setState(r.state);setNotice(r.message);}
  catch{setNotice("Could not start a fresh QR.");}finally{setBusy(false);}
 }
 async function send() {
  if(!validSelection||!text.trim()||(mode==="chat"&&!consent))return;
  setBusy(true);setNotice("");
  try {
   const r=mode==="fee"?await whatsappSend(selected,text):await whatsappChat(selected,text,consent,request);
   setNotice(r.message);
   if(r.ok){setSelected("");setText("");setConsent(false);setRequest(crypto.randomUUID());router.refresh();}
   await refresh();
  } catch{setNotice("Send status is unknown. Check the outbox before retrying.");await refresh();}
  finally{setBusy(false);}
 }
 async function clear(id:string) {
  if(!window.confirm("Check WhatsApp first. Clear this failed or unknown attempt only if you are sure it was not sent."))return;
  setBusy(true);
  try{const r=await whatsappClear(id);setNotice(r.message);await refresh();}
  catch{setNotice("Unable to clear the attempt.");}finally{setBusy(false);}
 }
 async function inspect(id:string) {
  setBusy(true);
  try{setNotice(await whatsappInspect(id));}catch{setNotice("Could not check the connection.");}
  finally{setBusy(false);}
 }
 return <div className="panel whatsapp-panel">
 <div className="panel-head"><div><div className="eyebrow">LINKED DEVICE</div><h2>WhatsApp connection</h2></div><MessageCircle size={21} className="subtle"/></div>
 {preview?<p className="muted">Connection is available in the owner workspace.</p>:<>
 <p className="muted">This uses an unofficial WhatsApp Web integration. WhatsApp may restrict the account. Link only an account you own.</p>
 <p className="muted">After this page shows Connected, the saved link stays on this PC across POS restarts. Use Log out WhatsApp only when you want to remove it.</p>
 {connected?<div className="connection-line"><span className="pill active">Connected {state?.number&&"· +"+state.number}</span><button className="secondary small" disabled={busy} onClick={disconnect}><Unplug size={15}/> Log out WhatsApp</button></div>:
 state?.phase==="qr"?<div className="qr-block">
 {state.qr&&state.qrAgeMs!==null&&state.qrAgeMs<25000?<img src={state.qr} alt="WhatsApp linked device QR code" width={300} height={300}/>:<p>Refreshing the QR code…</p>}
 <p>WhatsApp → Linked devices → Link a device, then scan this code. The QR refreshes automatically.</p>
 <div className="connection-line"><button className="secondary" disabled={busy} onClick={freshQr}>Generate new QR</button><button className="secondary" disabled={busy} onClick={cancelConnection}>Cancel connection</button></div></div>:
 state?.phase==="connecting"?<div className="connection-line"><span>{state.linked?"Restoring saved WhatsApp link…":"Starting WhatsApp Web…"}</span><button className="secondary small" disabled={busy} onClick={state.linked?disconnect:cancelConnection}>{state.linked?"Log out WhatsApp":"Cancel"}</button></div>:
 <div className="stack connect-controls">
 {state?.phase==="error"||state?.phase==="disconnected"?<><p className="notice">{state.linked?"Saved login is kept and will reconnect automatically. "+state.message:"No saved WhatsApp login is active. Scan a new QR and keep this page open until it says Connected. "+state.message}</p>{browserProfileBusy?<button className="secondary" disabled={busy} onClick={reconnect}>Retry after closing the other POS process</button>:<>{state.linked&&<button className="secondary" disabled={busy} onClick={reconnect}>Reconnect saved session</button>}<button className="secondary" disabled={busy} onClick={resetAndScan}>Start fresh QR</button></>}{state.linked&&!browserProfileBusy&&<button className="secondary" disabled={busy} onClick={disconnect}>Log out WhatsApp</button>}</>:<>
 <label className="check"><input type="checkbox" checked={risk} onChange={e=>setRisk(e.target.checked)}/> I understand the unofficial connection may put my account at risk.</label>
 <button className="primary" disabled={!risk||busy} onClick={connect}>Connect WhatsApp with QR</button></>}
 </div>}
 {notice&&<p role="status" className="notice">{notice}</p>}
 <div className="compose stack"><h3>Automatic fee reminders</h3>
 <p className="muted">{autoCycles.length} eligible unpaid cycles. Members must have WhatsApp consent and a valid number. Demo numbers are excluded.</p>
 <p className="muted">Keep this reminders page open. Reminders start when WhatsApp connects and pause if a send fails.</p>
 <button className="secondary" onClick={toggleAutomatic}>{autoEnabled?"Pause automatic reminders":"Enable automatic reminders"}</button>
 {autoEnabled&&<span className="pill active">{autoRunning?"Sending reminders…":connected?"Automatic reminders enabled":"Waiting for WhatsApp connection"}</span>}
 </div>
 <div className="compose stack"><h3>Send from POS</h3>
 {!connected&&<p className="muted">You can prepare a message here. Connect WhatsApp to send it.</p>}
 <label>Message type<select value={mode} onChange={e=>{setMode(e.target.value as "fee"|"chat");setSelected("");setText("");setConsent(false);setRequest(crypto.randomUUID());}}><option value="fee">Fee reminder</option><option value="chat">Member message</option></select></label>
 <label>{mode==="fee"?"Billing cycle":"Member"}<select value={selected} onChange={e=>choose(e.target.value)}><option value="">Select {mode==="fee"?"an unpaid cycle":"a member"}</option>
 {mode==="fee"?cycles.map(c=><option key={c.id} value={c.id}>{data.members.find(m=>m.id===c.member_id)?.name} · {c.start_date} · {money(balance(c,data),data.gym.currency)}</option>):
 members.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
 <label>Message<textarea value={text} onChange={e=>setText(e.target.value)} maxLength={1024} rows={4}/></label>
 {mode==="chat"&&<label className="check"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> This member agreed to receive this message.</label>}
 <button className="primary" disabled={!connected||busy||autoRunning||!validSelection||!text.trim()||(mode==="chat"&&!consent)} onClick={send}><Send size={16}/> {busy?"Working…":"Send WhatsApp message"}</button>
 </div>
 {outbox.length>0&&<div className="compose"><h3>WhatsApp outbox</h3>{outbox.map(o=><div className="list-row" key={o.id}><div className="row-grow"><strong>{o.status}</strong><small>{new Date(o.created_at).toLocaleString()}</small>{o.detail&&<small>{o.detail}</small>}{o.status==="unknown"&&<small>Check the chat in WhatsApp before clearing or retrying.</small>}</div>
 {["failed","unknown"].includes(o.status)&&connected&&<button className="secondary small" disabled={busy} onClick={()=>inspect(o.id)}>Diagnose</button>}
 {["failed","unknown"].includes(o.status)&&<button className="secondary small" disabled={busy} onClick={()=>clear(o.id)}>Clear attempt</button>}</div>)}</div>}
 </>}
 </div>;
}

