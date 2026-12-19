import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
export function configured() {
 return !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
}
export async function supabase() {
 if(!configured()) throw new Error("Supabase is not configured. Add the environment variables in .env.local.");
 const jar=await cookies();
 return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,{
  cookies:{getAll:()=>jar.getAll(),setAll:(items)=>{try { items.forEach(({name,value,options})=>jar.set(name,value,options)); } catch { /* Server components cannot write cookies. Proxy refreshes them. */ }}}
 });
}

