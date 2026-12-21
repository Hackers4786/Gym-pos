import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { ipcConfig } from "../lib/whatsapp-ipc.ts";
import * as wa from "../lib/whatsapp-web.ts";
const {key,port}=ipcConfig();
const logPath=resolve(process.env.GYM_WHATSAPP_DATA_PATH||".data/whatsapp","worker.log");
function log(event:string,error?:unknown) {
 // Never log message bodies, phone numbers, QR codes or session credentials.
 const e=error instanceof Error?error:null;
 const frames=e?.stack?.split("\n").filter(s=>/^\s+at /.test(s)).slice(0,5)??[];
 const code=e&&"code" in e&&typeof e.code==="string"&&/^[A-Z0-9_]+$/.test(e.code)?e.code:null;
 const message=e?.message?.replace(/https?:\/\/\S+/g,"[url]").replace(/\b\d{7,15}\b/g,"[number]").slice(0,320)??null;
 try{appendFileSync(logPath,JSON.stringify({time:new Date().toISOString(),pid:process.pid,event,error:e?.name??null,code,message,frames})+"\n",{mode:0o600});}catch{}
}
wa.setWaTrace((event,error)=>log(event,error));
process.on("uncaughtException",e=>{log("uncaughtException",e);process.exit(1);});
process.on("unhandledRejection",e=>{
 // WhatsApp Web can fail to remove a locked LocalAuth folder after logout on Windows.
 // The disconnected event has already invalidated that connection.
 if(e instanceof Error&&e.stack?.includes("LocalAuth.logout")&&e.stack.includes("whatsapp-web.js")) {
  log("localAuthCleanupFailed",e);return;
 }
 log("unhandledRejection",e);
 wa.markWaWorkerFault();
});
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
let maintenance:ReturnType<typeof setInterval>|undefined;
function authorized(value:string|undefined) {
 const a=Buffer.from(value||""),b=Buffer.from("Bearer "+key);
 return a.length===b.length&&timingSafeEqual(a,b);
}
const server=createServer(async(req,res)=>{
 res.setHeader("Content-Type","application/json");
 res.setHeader("Cache-Control","no-store");
 const reply=(status:number,value:unknown)=>{res.statusCode=status;res.end(JSON.stringify(value));};
 if(req.method!=="POST"||!authorized(req.headers.authorization)){reply(403,{error:"Forbidden"});return;}
 try {
  let body="";
  for await(const chunk of req){body+=String(chunk);if(body.length>8192){reply(413,{error:"Request too large"});return;}}
  const input=JSON.parse(body||"{}") as Record<string,unknown>;
  const op=req.url?.slice(1);
  if(op==="health"){reply(200,{ok:true});return;}
  if(op==="shutdown") {
   await wa.releaseAllWa();if(maintenance)clearInterval(maintenance);reply(200,{ok:true});
   server.close(()=>process.exit(0));return;
  }
  const gym=String(input.gym||"");
  if(!uuid.test(gym)){reply(400,{error:"Invalid gym"});return;}
  let result:unknown;
  switch(op) {
   case "status": wa.ensureSavedWa(gym);result=wa.waStatus(gym);break;
   case "connect": result=wa.startWa(gym);break;
   case "reconnect": result=await wa.reconnectWa(gym);break;
   case "refresh-qr": result=await wa.refreshQrWa(gym);break;
   case "stop": result=await wa.stopWa(gym);break;
   case "logout": result=await wa.logoutWa(gym);break;
   case "forget": result=await wa.forgetWa(gym);break;
   case "attempt":
    if(!uuid.test(String(input.id)))throw new Error("Invalid attempt.");
    result=wa.waAttempt(gym,String(input.id));break;
   case "clear":
    if(!uuid.test(String(input.id)))throw new Error("Invalid attempt.");
    result=wa.clearWaAttempt(gym,String(input.id))??null;break;
   case "probe":
    if(input.phone!==undefined&&!/^[1-9]\d{7,14}$/.test(String(input.phone)))throw new Error("Invalid phone.");
    result=await wa.probeWa(gym,input.phone?String(input.phone):undefined);break;
   case "send":
    if(!(uuid.test(String(input.cycle))||(String(input.cycle).startsWith("chat:")&&uuid.test(String(input.cycle).slice(5)))||
      (String(input.cycle).startsWith("daily:")&&uuid.test(String(input.cycle).slice(6,42))&&/^:\d{4}-\d{2}-\d{2}$/.test(String(input.cycle).slice(42))))||
      !/^[1-9]\d{7,14}$/.test(String(input.phone))||typeof input.text!=="string"||!input.text.trim()||input.text.length>1024)throw new Error("Invalid message.");
    result=await wa.sendWa(gym,String(input.cycle),String(input.phone),input.text);break;
   default: reply(404,{error:"Unknown operation"});return;
  }
  reply(200,{result});
 } catch(e) {reply(400,{error:e instanceof Error?e.message:"Worker operation failed."});}
});
server.on("error",e=>{log("serverError",e);process.exit(1);});
server.listen(port,"127.0.0.1",()=>{
 log("started");wa.recoverInterruptedOutbox();wa.restoreSavedLinks();
 maintenance=setInterval(()=>{try{wa.maintainSavedWa();}catch{log("maintenanceFailed");}},10000);
 maintenance.unref();
});

