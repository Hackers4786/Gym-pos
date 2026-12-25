import { configured } from "@/lib/supabase/server";
import { localEnabled } from "@/lib/backend-mode";
import LoginForm from "./form";
import { Dumbbell } from "lucide-react";
import { COMPANY_NAME } from "@/lib/branding";
import { ownerExists } from "@/lib/local/core";
import SetupOwnerForm from "./setup-form";
import Link from "next/link";
export default async function Login({searchParams}:{searchParams:Promise<{error?:string}>}) {
 const {error}=await searchParams;
 const needsSetup=localEnabled()&&!ownerExists();
 return <main className="login-screen"><div className="login-card"><div className="brand-mark"><Dumbbell size={23}/></div><div className="eyebrow">GYM WORKSPACE</div><h1>Owner sign in</h1><p className="muted">Access your gym management workspace.</p>
 {needsSetup&&<><h2>Set up this gym</h2><p className="muted">Create the owner login for this laptop. Your gym data will stay here.</p><SetupOwnerForm/></>}
 {!localEnabled()&&!configured() && <div className="notice">Connect Supabase by setting the two variables in .env.local. See the setup guide.</div>}
 {error==="unassigned" && <div className="notice">This account has no gym assigned. Contact the project administrator.</div>}
 {!needsSetup&&<LoginForm ready={localEnabled()||configured()}/>} {!localEnabled()&&configured()&&<Link className="auth-signup-button" href="/signup">Sign up as a gym owner</Link>}<div className="login-company">Powered by <strong>{COMPANY_NAME}</strong></div></div></main>;
}

