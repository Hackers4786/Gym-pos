export async function register() {
 if(process.env.NEXT_RUNTIME!=="nodejs"||process.env.NEXT_PHASE==="phase-production-build")return;
 const {existsSync,readdirSync}=await import("node:fs");
 const {resolve}=await import("node:path");
 const root=resolve(process.env.GYM_WHATSAPP_DATA_PATH||".data/whatsapp");
 const globalState=globalThis as typeof globalThis & {pulseWaMonitor?:ReturnType<typeof setInterval>};
 if(globalState.pulseWaMonitor)return;
 function hasSavedLink() {
  const links=resolve(root,"links"),profiles=resolve(root,"sessions");
  const files=existsSync(links)?readdirSync(links):[];
  if(files.some(name=>name.endsWith(".linked")))return true;
  return existsSync(profiles)&&readdirSync(profiles).some(name=>{
   if(!/^session-[a-f0-9-]{36}$/i.test(name))return false;
   return !files.includes(name.slice(8)+".disabled");
  });
 }
 let checking=false;
 async function check() {
  if(checking)return;
  checking=true;
  try {
   if(!hasSavedLink())return;
   const {ensureWhatsAppWorker}=await import("./lib/whatsapp-bridge");
   await ensureWhatsAppWorker();
  } catch {console.warn("WhatsApp worker unavailable. The server will retry.");}
  finally {checking=false;}
 }
 globalState.pulseWaMonitor=setInterval(()=>void check(),30000);
 globalState.pulseWaMonitor.unref();
 await check();
}
