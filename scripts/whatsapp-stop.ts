import { ipcConfig } from "../lib/whatsapp-ipc.ts";
const {url,key}=ipcConfig();
try {
 const response=await fetch(url+"/shutdown",{method:"POST",headers:{authorization:"Bearer "+key},body:"{}",signal:AbortSignal.timeout(30000)});
 if(!response.ok)throw new Error("Worker did not stop.");
 console.log("WhatsApp worker stopped. The saved linked-device session is preserved.");
} catch(e) {
 console.error(e instanceof Error?e.message:"Worker unavailable.");
 process.exitCode=1;
}
