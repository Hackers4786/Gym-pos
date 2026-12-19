import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { sessionOwner, revokeSession } from "./core";
const cookieName="pulse_owner_session";
export async function localOwner() {
 const jar=await cookies();
 const owner=sessionOwner(jar.get(cookieName)?.value);
 if(!owner)redirect("/login");
 return owner;
}
export async function setLocalSession(token:string) {
 const jar=await cookies();
 revokeSession(jar.get(cookieName)?.value);
 jar.set(cookieName,token,{httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production",path:"/",maxAge:12*60*60});
}
export async function clearLocalSession() {
 const jar=await cookies();
 revokeSession(jar.get(cookieName)?.value);
 jar.delete(cookieName);
}

