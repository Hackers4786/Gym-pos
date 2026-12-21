// Pipe only verified match events from a trusted vendor SDK adapter into this process.
import { createHmac, randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
const secret=process.env.GYM_FINGERPRINT_SECRET??"";
const url=new URL(process.env.GYM_FINGERPRINT_URL??"http://127.0.0.1:3000/api/fingerprint/check-in");
if(secret.length<32||!(url.protocol==="https:"||(url.protocol==="http:"&&["127.0.0.1","localhost"].includes(url.hostname)))) {
 console.error("Set a 32+ character secret and an HTTPS URL (HTTP is allowed on localhost only).");process.exit(1);
}
const lines=createInterface({input:process.stdin,crlfDelay:Infinity});
for await(const line of lines) {
 try {
  const match=JSON.parse(line);
  if(match.result!=="matched"||!Number.isSafeInteger(match.member_code)||match.member_code<1)throw new Error("Invalid match event");
  const body=JSON.stringify({event_id:randomUUID(),timestamp:Date.now(),member_code:match.member_code,result:"matched"});
  const signature=createHmac("sha256",secret).update(body).digest("hex");
  const response=await fetch(url,{method:"POST",headers:{"content-type":"application/json","x-gym-signature":signature},body,signal:AbortSignal.timeout(10000)});
  const result=await response.json();
  if(!response.ok)throw new Error(result.error??"Check-in rejected");
  console.log(result.status);
 } catch(error) {console.error("Fingerprint check-in failed:",error.message);}
}
