"use client";
import { useActionState } from "react";
import { login } from "@/lib/actions";
export default function LoginForm({ready}:{ready:boolean}) {
 const [state,action,pending]=useActionState(login,{ok:false,message:""});
 return <form action={action} className="stack"><label>Email<input name="email" type="email" required autoComplete="email"/></label>
 <label>Password<input name="password" type="password" required autoComplete="current-password"/></label>
 {state.message && <div className="notice">{state.message}</div>}
 <button className="primary" disabled={!ready||pending}>{pending?"Signing in…":"Sign in"}</button></form>;
}

