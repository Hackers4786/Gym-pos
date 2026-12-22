"use client";
import { useEffect, useState } from "react";
import { Cloud, CloudUpload, RotateCw } from "lucide-react";

type BackupStatus={connected:boolean;email:string|null;apiUrl:string|null;lastBackupAt:string|null;lastError:string|null};
export default function CloudBackupSettings({gymId}:{gymId:string}) {
 const [apiUrl,setApiUrl]=useState("");
 const [email,setEmail]=useState("");
 const [password,setPassword]=useState("");
 const [status,setStatus]=useState<BackupStatus|null>(null);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState("");
 const [ok,setOk]=useState(false);
 useEffect(()=>{void window.gymDesktop?.backupStatus().then(value=>{setStatus(value);if(value.apiUrl)setApiUrl(value.apiUrl);if(value.email)setEmail(value.email);});},[]);
 async function connect(mode:"register"|"login") {
  if(!window.gymDesktop){setMessage("Cloud backup is available in the installed Windows app.");setOk(false);return;}
  setBusy(true);setMessage("");
  try {
   const result=await window.gymDesktop.connectBackup({apiUrl,email,password,gymId,mode});
   setMessage(result.message);setOk(result.ok);setPassword("");
   setStatus(await window.gymDesktop.backupStatus());
  } catch {setMessage("Cloud backup could not be connected.");setOk(false);}
  finally {setBusy(false);}
 }
 async function backupNow() {
  if(!window.gymDesktop)return;
  setBusy(true);setMessage("");
  try {
   const result=await window.gymDesktop.backupNow();setMessage(result.message);setOk(result.ok);
   setStatus(await window.gymDesktop.backupStatus());
  } catch {setMessage("Backup could not be completed.");setOk(false);}
  finally {setBusy(false);}
 }
 return <section className="panel cloud-backup-panel">
  <div className="panel-head"><div><h2><Cloud size={20}/> Cloud backup</h2><p>Gym records stay in the laptop's SQLite database. Backups upload to MongoDB Atlas through your secure backup API.</p></div></div>
  <div className="backup-status-row"><span className={status?.connected?"backup-connected":"backup-disconnected"}>{status?.connected?"Connected":"Not connected"}</span><span>Last backup {status?.lastBackupAt?new Date(status.lastBackupAt).toLocaleString():"Not yet"}</span></div>
  {status?.lastError&&<div className="notice">{status.lastError}</div>}
  <div className="backup-fields"><label>Backup API address<input value={apiUrl} onChange={event=>setApiUrl(event.target.value)} placeholder="https://your-backup-service.example.com" autoComplete="url"/></label>
   <label>Backup account email<input value={email} onChange={event=>setEmail(event.target.value)} type="email" autoComplete="email"/></label>
   <label>Backup account password<input value={password} onChange={event=>setPassword(event.target.value)} type="password" minLength={12} autoComplete="current-password"/><small>You may use your POS owner email and password.</small></label></div>
  <div className="backup-actions"><button className="primary" disabled={busy||!apiUrl||!email||password.length<12} onClick={()=>void connect("register")}><CloudUpload size={16}/>{busy?"Connecting…":"Create backup account"}</button>
   <button className="secondary" disabled={busy||!apiUrl||!email||password.length<12} onClick={()=>void connect("login")}>Sign in to backup</button>
   {status?.connected&&<button className="secondary" disabled={busy} onClick={()=>void backupNow()}><RotateCw size={16}/>Back up now</button>}</div>
  {message&&<div className={ok?"notice":"notice warning"} role="status">{message}</div>}
  <p className="backup-footnote">The Atlas connection string stays on the backup API server. The POS keeps working offline and uploads changes when internet access is available.</p>
 </section>;
}
