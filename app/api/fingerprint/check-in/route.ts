import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { verifyFingerprintEvent } from "@/lib/fingerprint";
import { localEnabled } from "@/lib/backend-mode";
import { recordLocalFingerprint } from "@/lib/local/fingerprint";

export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function POST(request:Request) {
 const gym=z.string().uuid().safeParse(process.env.GYM_FINGERPRINT_GYM_ID);
 const secret=process.env.GYM_FINGERPRINT_SECRET??"";
 if(!gym.success||secret.length<32)return Response.json({error:"Scanner integration is not configured."},{status:503});
 const reader=request.body?.getReader();
 if(!reader)return Response.json({error:"Missing body."},{status:400});
 const chunks:Uint8Array[]=[];let size=0;
 try {
  for(;;){const {value,done}=await reader.read();if(done)break;size+=value.length;
   if(size>2048){await reader.cancel();return Response.json({error:"Request too large."},{status:413});}chunks.push(value);}
 } catch {return Response.json({error:"Invalid body."},{status:400});}
 const body=Buffer.concat(chunks).toString("utf8");
 const event=verifyFingerprintEvent(body,request.headers.get("x-gym-signature"),secret);
 if(!event)return Response.json({error:"Invalid or expired signature."},{status:401});
 try {
  let status:string;
  if(localEnabled())status=recordLocalFingerprint(gym.data,event.member_code,event.event_id);
  else {
   const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
   if(!url||!key)return Response.json({error:"Scanner database integration is not configured."},{status:503});
   const client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
   const {data,error}=await client.rpc("fingerprint_checkin",{g:gym.data,code:event.member_code,event_id_in:event.event_id});
   if(error)throw error;
   status=String(data);
  }
  return Response.json({status},{status:status==="member_not_found"?404:200});
 } catch {return Response.json({error:"Unable to record attendance."},{status:500});}
}
