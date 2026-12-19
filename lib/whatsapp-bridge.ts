import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { ipcConfig } from "./whatsapp-ipc";
import type * as Service from "./whatsapp-web";

const globalState=globalThis as typeof globalThis & {pulseWorkerStart?:Promise<void>};
async function request<T>(op:string,input:Record<string,unknown>={}):Promise<T> {
 const {url,key}=ipcConfig();
 const response=await fetch(url+"/"+op,{method:"POST",headers:{authorization:"Bearer "+key,"content-type":"application/json"},
  body:JSON.stringify(input),cache:"no-store",signal:AbortSignal.timeout(op==="send"?180000:60000)});
 const data=await response.json() as {result:T;error?:string};
 if(!response.ok)throw new Error(data.error||"WhatsApp worker failed.");
 return data.result;
}
async function healthy() {
 try {
  const {url,key}=ipcConfig();
  const r=await fetch(url+"/health",{method:"POST",headers:{authorization:"Bearer "+key},body:"{}",cache:"no-store",signal:AbortSignal.timeout(1500)});
  return r.ok;
 } catch{return false;}
}
async function ensureWorker() {
 if(await healthy())return;
 if(globalState.pulseWorkerStart)return globalState.pulseWorkerStart;
 const start=(async()=>{
  // Release a browser created by the older in-process integration without unlinking it.
  const legacy=await import("./whatsapp-web");
  await legacy.releaseAllWa();
  const child=spawn(process.execPath,["--experimental-strip-types",resolve(process.cwd(),"scripts/whatsapp-worker.ts")],
   {cwd:process.cwd(),env:process.env,detached:true,windowsHide:true,stdio:"ignore"});
  child.on("error",()=>{});child.unref();
  for(let i=0;i<40;i++){
   await new Promise(r=>setTimeout(r,500));
   if(await healthy())return;
  }
  throw new Error("WhatsApp worker did not start. Check Node.js 24 and the worker port.");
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

