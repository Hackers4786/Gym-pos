import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
function workerDirectory() {return resolve(process.env.GYM_WHATSAPP_DATA_PATH||".data/whatsapp");}
export function ipcConfig() {
 const dir=workerDirectory();
 mkdirSync(dir,{recursive:true,mode:0o700});
 const path=resolve(dir,"worker.key");
 try{writeFileSync(path,randomBytes(32).toString("hex"),{flag:"wx",mode:0o600});}
 catch(e){if(!(e instanceof Error&&"code" in e&&e.code==="EEXIST"))throw e;}
 const key=readFileSync(path,"utf8").trim();
 if(!/^[a-f0-9]{64}$/.test(key))throw new Error("Invalid WhatsApp worker key.");
 const portFile=resolve(dir,"worker.port");
 const port=Number(process.env.GYM_WHATSAPP_WORKER_PORT||(existsSync(portFile)?readFileSync(portFile,"utf8").trim():38642));
 if(!Number.isInteger(port)||port<1024||port>65535)throw new Error("Invalid WhatsApp worker port.");
 return {key,port,url:"http://127.0.0.1:"+port};
}
// Keep the selected port with the session so separate installations can coexist.
export async function selectAlternateWorkerPort(force=false) {
 const dir=workerDirectory();mkdirSync(dir,{recursive:true,mode:0o700});
 const file=resolve(dir,"worker.port");
 if(process.env.GYM_WHATSAPP_WORKER_PORT||(!force&&existsSync(file)))return;
 const port=await new Promise<number>((resolvePort,reject)=>{
  const server=createServer();server.once("error",reject);
  server.listen(0,"127.0.0.1",()=>{
   const address=server.address();
   if(!address||typeof address==="string"){server.close();reject(new Error("Could not select a worker port."));return;}
   server.close(error=>error?reject(error):resolvePort(address.port));
  });
 });
 if(force)writeFileSync(file,String(port),{mode:0o600});
 else try{writeFileSync(file,String(port),{flag:"wx",mode:0o600});}
 catch(e){if(!(e instanceof Error&&"code" in e&&e.code==="EEXIST"))throw e;}
}

