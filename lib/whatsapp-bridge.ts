import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { ipcConfig, selectAlternateWorkerPort } from "./whatsapp-ipc";
import type * as Service from "./whatsapp-web";

const globalState=globalThis as typeof globalThis & {pulseWorkerStart?:Promise<void>};
async function request<T>(op:string,input:Record<string,unknown>={}):Promise<T> {
 const {url,key}=ipcConfig();
 let response:Response;
 try {
  response=await fetch(url+"/"+op,{method:"POST",headers:{authorization:"Bearer "+key,"content-type":"application/json"},
   body:JSON.stringify(input),cache:"no-store",signal:AbortSignal.timeout(op==="send"?240000:60000)});
 } catch {
  if(op==="send")throw new Error("WhatsApp worker disconnected during the send. Check WhatsApp and the outbox before retrying.");
  throw new Error("WhatsApp worker connection failed. Reopen WhatsApp Reminders and reconnect if needed.");
 }
 let data:{result:T;error?:string};
 try{data=await response.json() as {result:T;error?:string};}
 catch{throw new Error("WhatsApp worker returned an invalid response. Check the connection and outbox.");}
 if(!response.ok)throw new Error(data.error||"WhatsApp worker failed.");
 return data.result;
}
type WorkerHealth="healthy"|"occupied"|"unavailable"|"starting";
async function workerHealth():Promise<WorkerHealth> {
 try {
  const {url,key}=ipcConfig();
  const r=await fetch(url+"/health",{method:"POST",headers:{authorization:"Bearer "+key},body:"{}",cache:"no-store",signal:AbortSignal.timeout(2500)});
  if(!r.ok)return "occupied";
  const body=await r.json().catch(()=>null) as {ok?:boolean}|null;
  return body?.ok===true?"healthy":"occupied";
 } catch(e) {
  const cause=e instanceof Error&&"cause" in e?e.cause:null;
  const code=cause&&typeof cause==="object"&&"code" in cause?String(cause.code):"";
  return code==="ECONNREFUSED"?"unavailable":"starting";
 }
}
async function waitForWorker(child?:ReturnType<typeof spawn>) {
 let unavailableChecks=0;
 for(let i=0;i<100;i++) {
  const health=await workerHealth();
  if(health==="healthy")return;
  if(health==="occupied")throw new Error("WhatsApp worker port is used by another service. Set GYM_WHATSAPP_WORKER_PORT to a free local port and restart the POS.");
  if(child&&(child.exitCode!==null||child.signalCode!==null))throw new Error("WhatsApp worker stopped during startup. Check worker.log in the WhatsApp data directory.");
  if(health==="unavailable")unavailableChecks++;else unavailableChecks=0;
  if(unavailableChecks>=12)throw new Error("WhatsApp worker did not start. Check worker.log in the WhatsApp data directory and confirm Node.js 24 is installed.");
  await new Promise(r=>setTimeout(r,1000));
 }
 throw new Error("WhatsApp worker is still starting. Check WhatsApp Reminders again in a moment.");
}
async function ensureWorker() {
 let health=await workerHealth();
 if(health==="healthy")return;
 if(globalState.pulseWorkerStart)return globalState.pulseWorkerStart;
 const start=(async()=>{
  if(health==="starting") {await waitForWorker();return;}
  if(health==="occupied") {
   await selectAlternateWorkerPort(true);health=await workerHealth();
   if(health==="healthy")return;
   if(health==="starting") {await waitForWorker();return;}
   if(health==="occupied")throw new Error("WhatsApp worker port is used by another service. Set GYM_WHATSAPP_WORKER_PORT to a free local port and restart the POS.");
  }
  // Release a browser created by the older in-process integration without unlinking it.
  const legacy=await import("./whatsapp-web");
  await legacy.releaseAllWa();
  const child=spawn(process.execPath,["--experimental-strip-types",resolve(process.cwd(),"scripts/whatsapp-worker.ts")],
   {cwd:process.cwd(),env:process.env,detached:true,windowsHide:true,stdio:"ignore"});
  child.on("error",()=>{});child.unref();
  await waitForWorker(child);
 })();
 globalState.pulseWorkerStart=start;
 try{await start;}finally{if(globalState.pulseWorkerStart===start)delete globalState.pulseWorkerStart;}
}
export const ensureWhatsAppWorker=ensureWorker;
async function call<T>(op:string,input:Record<string,unknown>={}) {
 await ensureWorker();return request<T>(op,input);
}
type Status=ReturnType<typeof Service.waStatus>;
export const waStatus=(gym:string)=>call<Status>("status",{gym});
export const startWa=(gym:string)=>call<Status>("connect",{gym});
export const stopWa=(gym:string)=>call<Status>("stop",{gym});
export const logoutWa=(gym:string)=>call<Status & {remoteUnlinked:boolean}>("logout",{gym});
export const reconnectWa=(gym:string)=>call<Status>("reconnect",{gym});
export const refreshQrWa=(gym:string)=>call<Status>("refresh-qr",{gym});
export const forgetWa=(gym:string)=>call<Status>("forget",{gym});
export const waAttempt=(gym:string,id:string)=>call<ReturnType<typeof Service.waAttempt>>("attempt",{gym,id});
export const clearWaAttempt=(gym:string,id:string)=>call<null>("clear",{gym,id});
export const probeWa=(gym:string,phone?:string)=>call<string>("probe",{gym,phone});
export const sendWa=(gym:string,cycle:string,phone:string,text:string)=>call<Awaited<ReturnType<typeof Service.sendWa>>>("send",{gym,cycle,phone,text});

