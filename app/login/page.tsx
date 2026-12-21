import { configured } from "@/lib/supabase/server";
import { localEnabled } from "@/lib/backend-mode";
import LoginForm from "./form";
import { Dumbbell } from "lucide-react";
import { COMPANY_NAME } from "@/lib/branding";
export default async function Login({searchParams}:{searchParams:Promise<{error?:string}>}) {
 const {error}=await searchParams;
 return <main className="login-screen"><div className="login-card"><div className="brand-mark"><Dumbbell size={23}/></div><div className="eyebrow">GYM WORKSPACE</div><h1>Owner sign in</h1><p className="muted">Access your gym management workspace.</p>
 {!localEnabled()&&!configured() && <div className="notice">Connect Supabase by setting the two variables in .env.local. See the setup guide.</div>}
 {error==="unassigned" && <div className="notice">This account has no gym assigned. Contact the project administrator.</div>}
 <LoginForm ready={localEnabled()||configured()}/><div className="login-company">Powered by <strong>{COMPANY_NAME}</strong></div></div></main>;
}

