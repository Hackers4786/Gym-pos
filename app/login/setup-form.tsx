"use client";
import { useActionState } from "react";
import { useState } from "react";
import { setupOwner } from "@/lib/actions";
export default function SetupOwnerForm() {
 const [state,action,pending]=useActionState(setupOwner,{ok:false,message:""});
 const [restoreUrl,setRestoreUrl]=useState("");const [restoreEmail,setRestoreEmail]=useState("");const [restorePassword,setRestorePassword]=useState("");
 const [restoreBusy,setRestoreBusy]=useState(false);const [restoreMessage,setRestoreMessage]=useState("");
 async function restore() {
  if(!window.gymDesktop){setRestoreMessage("Cloud restore is available in the installed Windows app.");return;}
  setRestoreBusy(true);setRestoreMessage("");
  try {const result=await window.gymDesktop.restoreBackup({apiUrl:restoreUrl,email:restoreEmail,password:restorePassword});if(!result.ok)setRestoreMessage(result.message);}
  catch {setRestoreMessage("Cloud restore could not be completed.");}
  finally {setRestoreBusy(false);}
 }
 return <form action={action} className="stack">
  <label>Gym name<input name="name" required maxLength={120} autoComplete="organization"/></label>
  <label>Owner email<input name="email" type="email" required autoComplete="email"/></label>
  <label>Password<input name="password" type="password" required minLength={12} maxLength={256} autoComplete="new-password"/><small>Use at least 12 characters.</small></label>
  <label>Confirm password<input name="confirm" type="password" required minLength={12} maxLength={256} autoComplete="new-password"/></label>
  {state.message&&<div className="notice">{state.message}</div>}
  <button className="primary" disabled={pending}>{pending?"Setting up…":"Create owner account"}</button>
  <div className="restore-divider"><span>Already have a cloud backup?</span></div>
  <section className="restore-box"><strong>Restore backup to this laptop</strong><p>Enter the backup API address and the cloud backup account credentials from your previous setup.</p>
   <label>Backup API address<input value={restoreUrl} onChange={event=>setRestoreUrl(event.target.value)} placeholder="https://your-backup-service.example.com" autoComplete="url"/></label>
   <label>Backup account email<input type="email" value={restoreEmail} onChange={event=>setRestoreEmail(event.target.value)} autoComplete="email"/></label>
   <label>Backup account password<input type="password" value={restorePassword} onChange={event=>setRestorePassword(event.target.value)} minLength={12} autoComplete="current-password"/></label>
   <button type="button" className="secondary" disabled={restoreBusy||!restoreUrl||!restoreEmail||restorePassword.length<12} onClick={()=>void restore()}>{restoreBusy?"Restoring…":"Restore cloud backup"}</button>
   {restoreMessage&&<div className="notice warning" role="status">{restoreMessage}</div>}
  </section>
 </form>;
}
