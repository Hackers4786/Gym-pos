import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const fingerprintEvent=z.object({event_id:z.string().uuid(),timestamp:z.number().int().positive(),
 member_code:z.number().int().positive().max(Number.MAX_SAFE_INTEGER),result:z.literal("matched")}).strict();
export function verifyFingerprintEvent(body:string,signature:string|null,secret:string,now=Date.now()) {
 if(secret.length<32||!signature||!/^[a-f0-9]{64}$/i.test(signature))return null;
 const expected=createHmac("sha256",secret).update(body).digest();
 if(!timingSafeEqual(expected,Buffer.from(signature,"hex")))return null;
 try {
  const event=fingerprintEvent.parse(JSON.parse(body));
  if(Math.abs(now-event.timestamp)>60000)return null;
  return event;
 } catch {return null;}
}
