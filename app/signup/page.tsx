import Link from "next/link";
import { Dumbbell } from "lucide-react";
import { COMPANY_NAME } from "@/lib/branding";
import { configured } from "@/lib/supabase/server";
import { localEnabled } from "@/lib/backend-mode";
import SignupForm from "./form";
export default function SignupPage() {
 return <main className="login-screen"><div className="login-card"><Link className="auth-brand-link" href="/login"><div className="brand-mark"><Dumbbell size={23}/></div></Link><div className="eyebrow">GYM WORKSPACE</div><h1>Create your gym account</h1><p className="muted">Choose a plan and create the owner login.</p>
  {!localEnabled()&&configured()?<SignupForm/>:<div className="notice">Set GYM_BACKEND=supabase, connect the Supabase project, and run the SaaS setup SQL before signup.</div>}
  <div className="login-company">Powered by <strong>{COMPANY_NAME}</strong></div>
 </div></main>;
}
