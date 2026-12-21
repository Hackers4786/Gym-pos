import WhatsApp from "whatsapp-web.js";
import type { Client } from "whatsapp-web.js";
import QRCode from "qrcode";
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, writeFileSync, unlinkSync, readdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { randomUUID } from "node:crypto";

type Phase="idle"|"connecting"|"qr"|"connected"|"error"|"disconnected";
type Entry={client:Client;phase:Phase;qr:string|null;qrAt:number|null;number:string|null;message:string;busy:boolean};
const state=globalThis as typeof globalThis & {pulseWhatsApp?:Map<string,Entry>;pulseWaDb?:DatabaseSync};
const sessions=state.pulseWhatsApp??=new Map<string,Entry>();
const validGym=(gym:string)=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(gym);
const authRoot=()=>resolve(process.env.GYM_WHATSAPP_DATA_PATH||".data/whatsapp");
const sessionRoot=()=>resolve(process.env.GYM_WHATSAPP_SESSION_PATH||resolve(authRoot(),"sessions"));
function flagPath(gym:string,suffix:string) {return resolve(authRoot(),"links",gym+suffix);}
function unlinkFlag(gym:string,suffix:string) {
 try{unlinkSync(flagPath(gym,suffix));}catch{}
}
function writeFlag(gym:string,suffix:string) {
 mkdirSync(resolve(authRoot(),"links"),{recursive:true,mode:0o700});
 writeFileSync(flagPath(gym,suffix),"1",{mode:0o600});
}
function markLinked(gym:string) {
 writeFlag(gym,".linked");unlinkFlag(gym,".disabled");
}
function disableRestore(gym:string) {
 writeFlag(gym,".disabled");unlinkFlag(gym,".linked");
}
function canRestore(gym:string) {
 if(!validGym(gym)||existsSync(flagPath(gym,".disabled")))return false;
 const profile=resolve(sessionRoot(),"session-"+gym);
 if(!existsSync(profile))return false;
 if(existsSync(flagPath(gym,".linked")))return true;
 // Migrate sessions linked before the persistent-link flag was introduced.
 return !!store().prepare("SELECT 1 FROM outbox WHERE gym_id=? AND status IN ('accepted','sent','delivered','read') LIMIT 1").get(gym);
}
const retries=new Map<string,{at:number;delay:number;running:boolean}>();
type WaTrace=(event:string,error?:unknown)=>void;
export function ensureSavedWa(gym:string) {
 if(!sessions.has(gym)&&canRestore(gym)) {
  trace("restoreSaved");startWa(gym);
 }
}
export function maintainSavedWa() {
 for(const [gym,s] of sessions) {
  if(s.busy||!canRestore(gym))continue;
  if(s.phase==="connected"&&(!s.client.pupBrowser?.connected||s.client.pupPage?.isClosed())) {
   s.phase="disconnected";s.number=null;s.message="Restoring the saved WhatsApp link…";
  }
  if(s.phase==="connected"){retries.delete(gym);continue;}
  if(s.phase!=="disconnected"&&s.phase!=="error")continue;
  const retry=retries.get(gym)??{at:Date.now()+10000,delay:10000,running:false};
  retries.set(gym,retry);
  if(retry.running||Date.now()<retry.at)continue;
  retry.running=true;retry.delay=Math.min(retry.delay*2,120000);retry.at=Date.now()+retry.delay;
  trace("restoreRetry");
  void reconnectWa(gym).catch(()=>trace("restoreRetryFailed")).finally(()=>{retry.running=false;});
 }
}
export function markWaWorkerFault() {
 for(const s of sessions.values()) {
  if(s.phase==="connected"||s.phase==="connecting"||s.phase==="qr") {
   s.phase="disconnected";s.qr=null;s.qrAt=null;s.number=null;
   s.message="WhatsApp worker was interrupted. Check the outbox before retrying.";
  }
 }
}
export function recoverInterruptedOutbox() {
 const now=new Date().toISOString();
 return store().prepare("UPDATE outbox SET status='unknown',failure_detail=?,updated_at=? WHERE status='sending'")
  .run("The WhatsApp worker restarted during a send. Check WhatsApp before retrying.",now);
}
export function restoreSavedLinks() {
 try {
  for(const name of readdirSync(resolve(authRoot(),"links"))) {
   if(name.endsWith(".linked"))ensureSavedWa(name.slice(0,-7));
  }
 } catch { /* No saved links yet. */ }
 try {
  for(const name of readdirSync(sessionRoot())) {
   if(name.startsWith("session-"))ensureSavedWa(name.slice(8));
  }
 } catch { /* No legacy profiles yet. */ }
}
let trace:WaTrace=()=>{};
export function setWaTrace(fn:WaTrace) {trace=fn;}
function store() {
 if(state.pulseWaDb) {ensureColumns(state.pulseWaDb);return state.pulseWaDb;}
 const dir=resolve(process.env.GYM_WHATSAPP_DATA_PATH||".data/whatsapp");
 mkdirSync(dir,{recursive:true,mode:0o700});
 const db=new DatabaseSync(resolve(dir,"outbox.sqlite"));
 db.exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS outbox (id TEXT PRIMARY KEY,gym_id TEXT NOT NULL,cycle_id TEXT NOT NULL,status TEXT NOT NULL,message_id TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,UNIQUE(gym_id,cycle_id));");
 ensureColumns(db);
 state.pulseWaDb=db;return db;
}
function ensureColumns(db:DatabaseSync) {
 const columns=db.prepare("PRAGMA table_info(outbox)").all().map(r=>String(r.name));
 if(!columns.includes("failure_detail"))db.exec("ALTER TABLE outbox ADD COLUMN failure_detail TEXT");
}
function browserPath() {
 const candidates=[process.env.GYM_BROWSER_PATH,process.env.GYM_CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "/usr/bin/google-chrome","/usr/bin/chromium","/usr/bin/chromium-browser"];
 return candidates.find((p):p is string=>!!p&&existsSync(p));
}
async function closeClient(client:Client) {
 const process=client.pupBrowser?.process();
 let timer:ReturnType<typeof setTimeout>|undefined;
 const bounded=new Promise<void>(resolveClose=>{
  timer=setTimeout(()=>{
   if(process&&process.exitCode===null&&process.signalCode===null)try{process.kill();}catch{}
   resolveClose();
  },5000);
  timer.unref();
 });
 try{await Promise.race([client.destroy(),bounded]);}
 catch{if(process&&process.exitCode===null&&process.signalCode===null)try{process.kill();}catch{}}
 finally{if(timer)clearTimeout(timer);}
}
export function waStatus(gym:string) {
 const s=sessions.get(gym);
 if(s?.phase==="connected"&&!s.client.pupBrowser?.connected) {
  s.phase="disconnected";s.number=null;s.message="The linked browser closed. Reconnect the saved session.";
 }
 if(!s?.busy)store().prepare("UPDATE outbox SET status='unknown' WHERE gym_id=? AND status='sending' AND updated_at<?").run(gym,new Date(Date.now()-300000).toISOString());
 const outbox=store().prepare("SELECT id,cycle_id,status,created_at,failure_detail FROM outbox WHERE gym_id=? ORDER BY created_at DESC LIMIT 30").all(gym)
  .map(r=>({id:String(r.id),cycle_id:String(r.cycle_id),status:String(r.status),created_at:String(r.created_at),detail:r.failure_detail?String(r.failure_detail):null}));
 return {phase:s?.phase??"idle",qr:s?.qr??null,qrAgeMs:s?.qrAt?Date.now()-s.qrAt:null,number:s?.number??null,message:s?.message??"",linked:canRestore(gym),outbox};
}
export function startWa(gym:string) {
 const old=sessions.get(gym);
 if(old && ["connecting","qr","connected"].includes(old.phase))return waStatus(gym);
 if(old)return waStatus(gym);
 const executablePath=browserPath();
 if(!executablePath)throw new Error("Chrome or Edge was not found. Set GYM_BROWSER_PATH on the server.");
 if(!/^[a-f0-9-]{36}$/i.test(gym))throw new Error("Invalid gym ID.");
 const dir=resolve(process.env.GYM_WHATSAPP_DATA_PATH||".data/whatsapp");
 mkdirSync(dir,{recursive:true,mode:0o700});
 const browserArgs=process.env.GYM_BROWSER_NO_SANDBOX==="1"?["--no-sandbox","--disable-setuid-sandbox","--disable-dev-shm-usage"]:[];
 const client=new WhatsApp.Client({authStrategy:new WhatsApp.LocalAuth({clientId:gym,dataPath:sessionRoot()}),
  puppeteer:{headless:true,executablePath,args:browserArgs},authTimeoutMs:90000});
 const s:Entry={client,phase:"connecting",qr:null,qrAt:null,number:null,message:"Starting WhatsApp Web…",busy:false};
 sessions.set(gym,s);
 const startupTimer=setTimeout(()=>{
  if(sessions.get(gym)!==s||s.phase!=="connecting")return;
  trace("startupTimeout");
  s.phase="error";s.message="Session restoration timed out. Reset the connection and scan again if needed.";
  void closeClient(client);
 },150000);
 startupTimer.unref();
 let readyTimer:ReturnType<typeof setTimeout>|undefined;
 const clearTimers=()=>{clearTimeout(startupTimer);if(readyTimer)clearTimeout(readyTimer);};
 client.on("qr",async qr=>{
  clearTimers();trace("qr");
  const receivedAt=Date.now();
  if(sessions.get(gym)!==s)return;
  if(canRestore(gym))disableRestore(gym);
  try {
   const image=await QRCode.toDataURL(qr,{width:300,margin:2});
   if(sessions.get(gym)!==s)return;
   s.qr=image;s.qrAt=receivedAt;s.phase="qr";s.message="Scan this QR from WhatsApp Linked devices.";
  } catch {s.phase="error";s.message="Could not generate QR.";}
 });
 client.on("authenticated",()=>{
  if(sessions.get(gym)!==s)return;
  clearTimers();trace("authenticated");
  s.phase="connecting";s.qr=null;s.qrAt=null;s.message="Finishing WhatsApp linking…";
  readyTimer=setTimeout(()=>{
   if(sessions.get(gym)!==s||s.phase!=="connecting")return;
   trace("readyTimeout");s.phase="error";
   s.message="WhatsApp authenticated but did not finish loading. Reconnect or start a fresh QR.";
   void closeClient(client);
  },180000);
  readyTimer.unref();
 });
 client.on("ready",()=>{
  clearTimers();trace("ready");
  if(sessions.get(gym)!==s)return;
  markLinked(gym);retries.delete(gym);
  s.phase="connected";s.qr=null;s.qrAt=null;s.number=client.info?.wid?.user??null;s.message="WhatsApp connected.";
  client.pupBrowser?.once("disconnected",()=>{
   if(sessions.get(gym)!==s)return;
   trace("browserClosed");
   s.phase="disconnected";s.number=null;s.message="The linked browser closed. Restoring the saved link.";
  });
 });
 client.on("auth_failure",()=>{clearTimers();trace("authFailure");if(sessions.get(gym)!==s)return;disableRestore(gym);s.phase="error";s.qr=null;s.message="Authentication failed. Start a fresh QR link.";});
 client.on("disconnected",reason=>{clearTimers();trace("disconnected",new Error(String(reason)));if(sessions.get(gym)!==s)return;
  if(["LOGOUT","UNPAIRED","UNPAIRED_IDLE"].includes(String(reason)))disableRestore(gym);
  s.phase="disconnected";s.qr=null;s.number=null;s.message=canRestore(gym)?"Restoring the saved WhatsApp link…":"WhatsApp disconnected. Link again if needed.";
 });
 client.on("message_ack",(msg,ack)=>{
  const status=ack<0?"failed":ack===1?"sent":ack===2?"delivered":ack>=3?"read":null;
  if(status&&msg.id?._serialized) {
   try{store().prepare("UPDATE outbox SET status=?,updated_at=? WHERE gym_id=? AND message_id=?").run(status,new Date().toISOString(),gym,msg.id._serialized);}catch{}
  }
 });
 void client.initialize().then(()=>{
  if(sessions.get(gym)!==s)void closeClient(client);
 }).catch(e=>{
  clearTimers();trace("initializeFailed",e);
  if(sessions.get(gym)!==s)return;
  s.phase="error";s.qr=null;
  s.message=e instanceof Error&&/browser is already running/i.test(e.message)
   ?"The saved WhatsApp browser profile is open in another Chrome or POS process. Close that process, then reconnect. The saved login is kept."
   :"WhatsApp Web failed to start. Check Chrome and network access.";
  void closeClient(client);
 });
 return waStatus(gym);
}
export async function stopWa(gym:string) {
 const s=sessions.get(gym);
 if(!s)return waStatus(gym);
 if(s.busy)throw new Error("A message is being sent. Try again shortly.");
 sessions.delete(gym);
 await closeClient(s.client);
 return waStatus(gym);
}
export async function logoutWa(gym:string) {
 if(!validGym(gym))throw new Error("Invalid gym ID.");
 const s=sessions.get(gym);
 if(s?.busy)throw new Error("A message is being sent. Try again shortly.");
 disableRestore(gym);
 retries.delete(gym);
 sessions.delete(gym);
 let remoteUnlinked=false;
 if(s) {
  if(s.phase==="connected") {
   try{await s.client.logout();remoteUnlinked=true;}catch{}
  }
  await closeClient(s.client);
 }
 const base=sessionRoot();
 const target=resolve(base,"session-"+gym);
 if(dirname(target)!==base)throw new Error("Invalid session path.");
 await rm(target,{recursive:true,force:true,maxRetries:5});
 return {...waStatus(gym),remoteUnlinked};
}
export async function reconnectWa(gym:string) {
 const s=sessions.get(gym);
 if(s?.busy)throw new Error("A message is being sent. Try again shortly.");
 if(s) {
  s.busy=true;
  try {
   await closeClient(s.client);
   sessions.delete(gym);
  } finally {s.busy=false;}
 }
 return startWa(gym);
}
export async function refreshQrWa(gym:string) {
 const s=sessions.get(gym);
 if(!s||s.phase!=="qr")return waStatus(gym);
 return reconnectWa(gym);
}
export async function releaseAllWa() {
 for(const [gym,s] of sessions) {
  if(s.busy)throw new Error("A WhatsApp message is being sent. Try again shortly.");
  sessions.delete(gym);
  await closeClient(s.client);
 }
}
export async function forgetWa(gym:string) {
 if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(gym))throw new Error("Invalid gym ID.");
 const s=sessions.get(gym);
 if(s?.phase==="connected")throw new Error("Disconnect the linked device first.");
 if(s?.busy)throw new Error("A message is being sent. Try again shortly.");
 disableRestore(gym);
 retries.delete(gym);
 const base=sessionRoot();
 const target=resolve(base,"session-"+gym);
 if(dirname(target)!==base)throw new Error("Invalid session path.");
 await stopWa(gym);
 await rm(target,{recursive:true,force:true,maxRetries:3});
 return waStatus(gym);
}
async function livePage(client:Client) {
 const browser=client.pupBrowser;
 if(!browser||!browser.connected)throw new Error("Browser closed");
 const pages=await browser.pages();
 const candidates=[client.pupPage,...pages].filter(p=>p&&!p.isClosed()&&p.url().startsWith("https://web.whatsapp.com/"));
 for(const page of candidates) {
  if(!page)continue;
  try {
   const ready=await page.evaluate(()=>typeof (window as unknown as {WWebJS?:unknown}).WWebJS!=="undefined");
   if(ready){client.pupPage=page;return page;}
  } catch { /* A replaced WhatsApp tab can leave an old frame detached. */ }
 }
 throw new Error("Detached frame");
}
function frameClosed(e:unknown) {
 return /detached frame|target closed|session closed|browser closed|connection closed|execution context was destroyed|cannot find context|most likely because of a navigation/i.test(String(e));
}
// This is only used before sendMessage is called, so reconnecting cannot duplicate a send.
async function recoverBeforeSend(gym:string,old:Entry) {
 if(sessions.get(gym)!==old)throw new Error("WhatsApp session changed.");
 trace("lookupFrameRecovery");
 await closeClient(old.client);
 sessions.delete(gym);
 startWa(gym);
 const next=sessions.get(gym);
 if(!next)throw new Error("WhatsApp could not reconnect.");
 next.busy=true;
 try {
  const deadline=Date.now()+105000;
  while(Date.now()<deadline&&sessions.get(gym)===next) {
   if(next.phase==="connected")return next;
   if(["qr","error","disconnected"].includes(next.phase))break;
   await new Promise(resolve=>setTimeout(resolve,500));
  }
  throw new Error("WhatsApp reconnection needs attention. Check the connection panel.");
 } catch(e) {next.busy=false;throw e;}
}
export async function sendWa(gym:string,cycle:string,phone:string,text:string) {
 let s=sessions.get(gym);
 if(!s||s.phase!=="connected")throw new Error("Connect WhatsApp first.");
 if(s.busy)throw new Error("Another message is being sent. Try again shortly.");
 const db=store(),id=randomUUID(),time=new Date().toISOString();
 try{db.prepare("INSERT INTO outbox (id,gym_id,cycle_id,status,message_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").run(id,gym,cycle,"sending",null,time,time);}
 catch{throw new Error("A send attempt already exists for this billing cycle. Check the outbox.");}
 s.busy=true;
 const fail=(status:string,detail:string)=>db.prepare("UPDATE outbox SET status=?,failure_detail=?,updated_at=? WHERE id=?").run(status,detail,new Date().toISOString(),id);
 try {
  let recipient:Awaited<ReturnType<Client["getNumberId"]>>;
  try {
   try {
    await livePage(s.client);
    recipient=await s.client.getNumberId(phone);
   } catch(e) {
    if(!frameClosed(e))throw e;
    s=await recoverBeforeSend(gym,s);
    await livePage(s.client);
    recipient=await s.client.getNumberId(phone);
   }
  } catch(e) {
   if(frameClosed(e)&&sessions.get(gym)===s) {
    s.phase="error";s.message="The linked browser stopped responding. Reconnect the saved session.";
   }
   const detail="Number lookup failed before sending. "+safeWaError(e);
   fail("failed",detail);return {ok:false,message:detail};
  }
  if(!recipient?._serialized) {
   const detail="WhatsApp could not resolve this number. Check the country code and registration.";
   fail("failed",detail);return {ok:false,code:"recipient_not_found",message:detail};
  }
  try {
  let sendTimer:ReturnType<typeof setTimeout>|undefined;
  const msg=await Promise.race([
   s.client.sendMessage(recipient._serialized,text,{sendSeen:false}),
   new Promise<never>((_,reject)=>{sendTimer=setTimeout(()=>reject(new Error("WhatsApp send timed out")),90000);}),
  ]).finally(()=>{if(sendTimer)clearTimeout(sendTimer);});
  if(!msg)throw new Error("No message response");
  const status=msg.ack>=3?"read":msg.ack===2?"delivered":msg.ack===1?"sent":"accepted";
  db.prepare("UPDATE outbox SET status=?,message_id=?,updated_at=? WHERE id=?").run(status,msg.id._serialized,new Date().toISOString(),id);
  return {ok:true,message:"WhatsApp accepted the message. Check the outbox for status."};
  } catch(e) {
   // A send may have reached WhatsApp. Leave the attempt unknown for manual review.
   if(frameClosed(e)&&sessions.get(gym)===s) {
    s.phase="error";s.message="The linked browser stopped responding. Check the outbox before reconnecting.";
   } else if(/timeout|timed out/i.test(String(e))&&sessions.get(gym)===s) {
    s.phase="error";s.message="WhatsApp send timed out. Check WhatsApp and the outbox before retrying.";
   }
   const detail="Send status is unknown. Check WhatsApp before retrying. "+safeWaError(e);
   fail("unknown",detail);return {ok:false,message:detail};
  }
 } finally {s.busy=false;}
}
function safeWaError(e:unknown) {
 const message=e instanceof Error?e.message:"";
 const prop=message.match(/Cannot read properties of (undefined|null) \(reading ['"]([a-zA-Z0-9_]+)['"]\)/);
 if(prop)return "WhatsApp Web could not access "+prop[2]+".";
 if(/detached frame|target closed|browser closed|session closed|connection closed/i.test(message))return "The linked browser frame closed. Reconnect the saved session.";
 if(/timeout|timed out/i.test(message))return "WhatsApp Web timed out.";
 if(/not a function|evaluation failed|execution context/i.test(message))return "WhatsApp Web's internal interface failed. Reconnect and check the integration version.";
 return "The WhatsApp Web client reported an error.";
}
export function waAttempt(gym:string,id:string) {
 const row=store().prepare("SELECT cycle_id,status FROM outbox WHERE gym_id=? AND id=?").get(gym,id);
 return row?{cycle:String(row.cycle_id),status:String(row.status)}:null;
}
export async function probeWa(gym:string,phone?:string) {
 const s=sessions.get(gym);
 if(!s||s.phase!=="connected"||!s.client.pupPage||s.client.pupPage.isClosed())return "The linked browser is not connected. Reconnect WhatsApp.";
 try {
  if(phone) {
   await livePage(s.client);
   const recipient=await s.client.getNumberId(phone);
   return recipient?._serialized?"Number lookup passed. No message was sent.":"Number lookup returned no WhatsApp account. No message was sent.";
  }
  const status=await s.client.getState();
  return "WhatsApp Web connection state: "+String(status??"unknown")+". No message was sent.";
 } catch(e) {
  // Lookup errors contain no message body. Remove phone numbers and local paths.
  const raw=typeof e==="object"&&e!==null&&"message" in e?String(e.message):String(e);
  const detail=raw.replace(/\d{5,}/g,"[redacted]").replace(/[A-Za-z]:\\[^\s)]+/g,"[path]").slice(0,260);
  return "Lookup error: "+detail+" No message was sent.";
 }
}
export function clearWaAttempt(gym:string,id:string) {
 const db=store();
 const result=db.prepare("DELETE FROM outbox WHERE gym_id=? AND id=? AND status IN ('failed','unknown')").run(gym,id);
 if(!result.changes)throw new Error("Only failed or unknown attempts can be cleared.");
}

