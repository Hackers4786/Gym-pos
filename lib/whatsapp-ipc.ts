import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { randomBytes } from "node:crypto";
export function ipcConfig() {
 const dir=resolve(process.env.GYM_WHATSAPP_DATA_PATH||".data/whatsapp");
 mkdirSync(dir,{recursive:true,mode:0o700});
 const path=resolve(dir,"worker.key");
 try{writeFileSync(path,randomBytes(32).toString("hex"),{flag:"wx",mode:0o600});}
 catch(e){if(!(e instanceof Error&&"code" in e&&e.code==="EEXIST"))throw e;}
 const key=readFileSync(path,"utf8").trim();
 if(!/^[a-f0-9]{64}$/.test(key))throw new Error("Invalid WhatsApp worker key.");
 const port=Number(process.env.GYM_WHATSAPP_WORKER_PORT||38642);
 if(!Number.isInteger(port)||port<1024||port>65535)throw new Error("Invalid WhatsApp worker port.");
 return {key,port,url:"http://127.0.0.1:"+port};
}

