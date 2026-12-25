"use client";
import Link from "next/link";
import { useActionState } from "react";
import { signupGym } from "@/lib/actions";
export default function SignupForm() {
 const [state,action,pending]=useActionState(signupGym,{ok:false,message:""});
 return <form action={action} className="stack">
  <label>Gym name<input name="gym_name" required maxLength={120} autoComplete="organization"/></label>
  <label>Owner WhatsApp / phone<input name="owner_phone" type="tel" required minLength={8} maxLength={32} defaultValue="+92" autoComplete="tel"/><small>Include country code so subscription notices can reach you.</small></label>
  <label>Plan<select name="plan_slug" defaultValue="starter"><option value="starter">Starter · 100 members · 1 GB</option><option value="growth">Growth · 500 members · 5 GB · Attendance</option><option value="business">Business · 2,000 members · 20 GB · Attendance</option></select></label>
  <label>Email<input name="email" type="email" required autoComplete="email"/></label>
  <label>Password<input name="password" type="password" required minLength={12} maxLength={256} autoComplete="new-password"/><small>Use at least 12 characters.</small></label>
  <label>Confirm password<input name="confirm" type="password" required minLength={12} maxLength={256} autoComplete="new-password"/></label>
  {state.message&&<div className={state.ok?"notice success":"notice"} role="status">{state.message}</div>}
  <button className="primary" disabled={pending}>{pending?"Creating account…":"Create gym account"}</button>
  <p className="auth-switch">Already registered? <Link href="/login">Sign in</Link></p>
 </form>;
}
